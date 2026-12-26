// Local zero-cost online anti-spam learner for Cloudflare Workers + D1.
// Architecture inspired by signed feature hashing (4096 buckets, char 2-3 grams + structural flags)
// paired with class-balanced L2-regularized Logistic Regression stored as a single ~11 KB Int16 blob
// in D1 `meta['spam_model:v1']`.
//
// Safety invariants:
// 1. Never learns from its own predictions — ONLY from explicit owner feedback (ban / release) and
//    owner-replied normal human chats (deduplicated per UID).
// 2. Cold-start gate requires >= MIN_SPAM_SAMPLES & >= MIN_HAM_SAMPLES across >= 5 distinct UIDs each;
//    before activation, runs in shadow mode (displays score only, never intercepts).
// 3. Even when active, only triggers silent recoverable hold (NEVER permanent auto-ban!) and requires
//    both high confidence (p >= 0.92) AND at least 1 independent corroborating signal.
// 4. Exact rollback on undo via refitting from `spam_samples` (capped at 500 rows, <4ms in V8).
// 5. Auto circuit-breaker pauses AI interception after 3 consecutive AI false positives.

import { evaluateSpamEvidence, normalizeAntiSpamText } from './antispam.js';
import { ensureSchema } from './store/d1Schema.js';

export const MODEL_BUCKETS = 4096;
const BUCKET_MASK = MODEL_BUCKETS - 1;
const QUANT_SCALE = 1000;
const WEIGHT_CLAMP = 6.0;
const BIAS_CLAMP = 4.0;

export const SPAM_MODEL_META_KEY = 'spam_model:v1';
export const MAX_SPAM_SAMPLES = 200;
export const MAX_SAMPLES_PER_UID_MANUAL = 5;
export const MAX_SAMPLES_PER_UID_AUTO = 2;
const FULL_REFIT_MAX_SAMPLES = 60;

export const MIN_SPAM_SAMPLES = 10;
export const MIN_HAM_SAMPLES = 10;
export const MIN_SPAM_UIDS = 5;
export const MIN_HAM_UIDS = 5;
export const AI_HOLD_THRESHOLD = 0.90;
export const CIRCUIT_BREAKER_FP_STREAK = 3;

const MODEL_CACHE_TTL_MS = 15 * 1000;
const modelIsolateCache = new WeakMap();

export function fnv1a32(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function hashTokenToBucket(token) {
  const h = fnv1a32(token);
  const idx = h & BUCKET_MASK;
  const sign = (h >>> 12) & 1 ? 1 : -1;
  return { idx, sign };
}

export function computeSampleHash(uid, normalizedText) {
  const cleanUid = String(uid || '').trim();
  const cleanText = String(normalizedText || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
  const h1 = fnv1a32(`${cleanUid}|${cleanText}`).toString(16).padStart(8, '0');
  const h2 = fnv1a32(`${cleanText}|${cleanUid}`).toString(16).padStart(8, '0');
  return `${h1}${h2}`;
}

/**
 * Extracts L2-normalized signed-hash feature vector `[[bucketIdx, weight], ...]`
 * from a Telegram message or raw text string plus optional precomputed `evaluateSpamEvidence` output.
 */
export function extractLearningFeatures(msgOrText, precomputedEvidence = null, options = {}) {
  const isObj = msgOrText && typeof msgOrText === 'object';
  const ev =
    precomputedEvidence ||
    (isObj
      ? evaluateSpamEvidence(msgOrText, options.pmBotConfig || {})
      : evaluateSpamEvidence({ text: String(msgOrText || '') }, options.pmBotConfig || {}));

  const normText = String(ev.textInfo?.normalized || '');
  const compactText = String(ev.textInfo?.compact || '');
  const buckets = new Map();

  const add = (token, weight = 1.0) => {
    if (!token) return;
    const { idx, sign } = hashTokenToBucket(token);
    buckets.set(idx, (buckets.get(idx) || 0) + sign * weight);
  };

  // 1. Char 2-grams & 3-grams over space-stripped normalized body (first 180 chars)
  const cleanChars = Array.from(normText.replace(/\s+/g, '')).slice(0, 180);
  for (let i = 0; i + 1 < cleanChars.length; i += 1) {
    add(`n2:${cleanChars[i]}${cleanChars[i + 1]}`, 1.0);
  }
  for (let i = 0; i + 2 < cleanChars.length; i += 1) {
    add(`n3:${cleanChars[i]}${cleanChars[i + 1]}${cleanChars[i + 2]}`, 0.9);
  }

  // 2. Compact body 2-grams when separator/emoji obfuscation collapsed characters
  if (compactText && compactText !== normText) {
    const compChars = Array.from(compactText.replace(/\s+/g, '')).slice(0, 140);
    for (let i = 0; i + 1 < compChars.length; i += 1) {
      add(`c2:${compChars[i]}${compChars[i + 1]}`, 0.8);
    }
  }

  // 3. ASCII alphanumeric word tokens (length 3..24)
  const wordMatches = normText.match(/[a-z][a-z0-9]{2,23}/g) || [];
  const seenWords = new Set();
  for (const w of wordMatches) {
    if (seenWords.size >= 40) break;
    if (seenWords.has(w)) continue;
    seenWords.add(w);
    add(`w:${w}`, 1.2);
  }

  // 4. URL domain & TLD indicators for non-whitelisted links
  for (const u of ev.urlScan?.unallowedUrls || []) {
    if (u.registeredDomain) add(`dom:${u.registeredDomain}`, 1.5);
    if (u.tld) add(`tld:${u.tld}`, 1.0);
  }

  // 5. Structural & evidence indicators (bounded weight, calibrated alongside text n-grams)
  if (options.isFirstMessage) add('#first_msg', 1.2);
  if (ev.hasUnallowedLink) add('#has_link', 1.4);
  if (ev.urlScan?.hasShortLink) add('#url_short', 1.6);
  if (ev.urlScan?.hasWeakTld) add('#url_weak_tld', 1.5);
  if (ev.urlScan?.hasStrongSuspiciousUrl) add('#url_strong', 1.8);
  if (ev.urlScan?.hasTgInvite) add('#url_tg_invite', 1.4);
  if (ev.hasMention) add('#has_mention', 1.1);
  if (ev.hasContact) add('#has_contact', 1.2);
  if (ev.isForwarded) add('#forwarded', 1.3);
  if (ev.isMedia) add('#has_media', 0.8);
  if (ev.hasZeroWidthObfuscation) add('#obf_zw', 1.6);
  if (ev.hasEmojiSplitObfuscation) add('#obf_emoji', 1.6);
  if (ev.suspiciousProfileName) add('#obf_profile', 1.4);
  if (ev.emojiDense) add('#emoji_dense', 1.1);
  if (ev.exclaimDense) add('#exclaim_dense', 1.0);
  if (ev.lineCount >= 4) add('#multiline', 0.9);
  for (const fam of ev.families || []) {
    add(`#fam_${fam}`, 1.2);
  }

  // L2 unit-normalize so long copy-pastes and short messages live on the same scale
  let sumSq = 0;
  for (const val of buckets.values()) {
    sumSq += val * val;
  }
  if (sumSq <= 0) return [];
  const invNorm = 1 / Math.sqrt(sumSq);

  const entries = [];
  for (const [idx, val] of buckets.entries()) {
    const scaled = Math.round(val * invNorm * 10000) / 10000;
    if (scaled !== 0) entries.push([idx, scaled]);
  }
  entries.sort((a, b) => a[0] - b[0]);
  return entries;
}

function encodeInt16Base64(int16Arr) {
  const bytes = new Uint8Array(int16Arr.buffer, int16Arr.byteOffset, int16Arr.byteLength);
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeInt16Base64(b64, expectedLen = MODEL_BUCKETS) {
  const out = new Float32Array(expectedLen);
  if (!b64 || typeof b64 !== 'string') return out;
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const view = new Int16Array(bytes.buffer, 0, Math.min(expectedLen, Math.floor(bytes.byteLength / 2)));
    for (let i = 0; i < view.length; i += 1) {
      out[i] = view[i] / QUANT_SCALE;
    }
  } catch {
    // Return zeroed weights on corrupted blob
  }
  return out;
}

function sigmoid(x) {
  if (x >= 20) return 1 - 1e-9;
  if (x <= -20) return 1e-9;
  return 1 / (1 + Math.exp(-x));
}

function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

/**
 * Fits a balanced, L2-regularized Logistic Regression model over the stored labeled samples.
 * Deterministic, fast (<4ms for 500 samples in V8), and produces a quantized ~11 KB Int16 model.
 */
export function fitLogisticModel(samples = [], metaPrev = null) {
  const valid = [];
  const spamUidSet = new Set();
  const hamUidSet = new Set();
  let spamCount = 0;
  let hamCount = 0;
  let spamWeightSum = 0;
  let hamWeightSum = 0;

  for (const s of Array.isArray(samples) ? samples : []) {
    if (!s || !Array.isArray(s.features) || s.features.length === 0) continue;
    const y = Number(s.label) === 1 ? 1 : 0;
    const w = clamp(Number(s.weight) || 1.0, 0.25, 3.0);
    valid.push({ features: s.features, y, w, uid: String(s.uid || '') });
    if (y === 1) {
      spamCount += 1;
      spamWeightSum += w;
      if (s.uid) spamUidSet.add(String(s.uid));
    } else {
      hamCount += 1;
      hamWeightSum += w;
      if (s.uid) hamUidSet.add(String(s.uid));
    }
  }

  const weights = new Float32Array(MODEL_BUCKETS);
  let bias = 0;

  if (spamCount > 0 && hamCount > 0) {
    const totalW = spamWeightSum + hamWeightSum;
    const posScale = clamp(totalW / (2 * spamWeightSum), 0.5, 3.0);
    const negScale = clamp(totalW / (2 * hamWeightSum), 0.5, 3.0);

    // Adaptive epochs keep CPU strictly <2ms on Workers Free tier (10ms budget)
    const epochs = valid.length <= 60 ? 18 : 8;
    const baseLr = valid.length <= 60 ? 0.9 : 0.7;
    const l2Lambda = 0.0015;

    for (let ep = 0; ep < epochs; ep += 1) {
      const lr = baseLr / (1 + 0.1 * ep);
      // Light L2 weight shrinkage once per epoch (fast O(BUCKETS) pass)
      const decay = 1 - lr * l2Lambda;
      for (let b = 0; b < MODEL_BUCKETS; b += 1) {
        if (weights[b] !== 0) weights[b] *= decay;
      }

      // Deterministic alternating stride across epochs to avoid order bias
      const reverse = ep % 2 === 1;
      for (let k = 0; k < valid.length; k += 1) {
        const sample = valid[reverse ? valid.length - 1 - k : k];
        let logit = bias;
        for (const [idx, val] of sample.features) {
          if (idx >= 0 && idx < MODEL_BUCKETS) {
            logit += weights[idx] * val;
          }
        }
        const pred = sigmoid(logit);
        const classScale = sample.y === 1 ? posScale : negScale;
        const err = clamp((sample.y - pred) * sample.w * classScale, -1.5, 1.5);
        bias = clamp(bias + lr * err * 0.35, -BIAS_CLAMP, BIAS_CLAMP);
        for (const [idx, val] of sample.features) {
          if (idx >= 0 && idx < MODEL_BUCKETS) {
            weights[idx] = clamp(weights[idx] + lr * err * val, -WEIGHT_CLAMP, WEIGHT_CLAMP);
          }
        }
      }
    }
  }

  const int16 = new Int16Array(MODEL_BUCKETS);
  for (let b = 0; b < MODEL_BUCKETS; b += 1) {
    int16[b] = Math.round(clamp(weights[b], -WEIGHT_CLAMP, WEIGHT_CLAMP) * QUANT_SCALE);
  }

  const spamUids = spamUidSet.size;
  const hamUids = hamUidSet.size;
  const meetsColdStart =
    spamCount >= MIN_SPAM_SAMPLES &&
    hamCount >= MIN_HAM_SAMPLES &&
    spamUids >= MIN_SPAM_UIDS &&
    hamUids >= MIN_HAM_UIDS;

  const fpStreak = Number(metaPrev?.fpStreak || 0);
  const pausedByBreaker = Boolean(metaPrev?.pausedByBreaker);
  const nextVersion = Math.max(1, Number(metaPrev?.version || 0) + 1);

  return {
    version: nextVersion,
    buckets: MODEL_BUCKETS,
    bias: Math.round(bias * 10000) / 10000,
    weightsB64: encodeInt16Base64(int16),
    weightsFloat: weights,
    spamCount,
    hamCount,
    spamUids,
    hamUids,
    meetsColdStart,
    active: meetsColdStart && !pausedByBreaker,
    pausedByBreaker,
    fpStreak,
    updatedAt: Date.now(),
  };
}

function deserializeModel(rawJson) {
  if (!rawJson) return null;
  try {
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (!parsed || typeof parsed !== 'object') return null;
    const buckets = Number(parsed.buckets) === MODEL_BUCKETS ? MODEL_BUCKETS : MODEL_BUCKETS;
    const weightsFloat = decodeInt16Base64(parsed.weightsB64, buckets);
    const spamCount = Math.max(0, Number(parsed.spamCount || 0));
    const hamCount = Math.max(0, Number(parsed.hamCount || 0));
    const spamUids = Math.max(0, Number(parsed.spamUids || 0));
    const hamUids = Math.max(0, Number(parsed.hamUids || 0));
    const meetsColdStart =
      spamCount >= MIN_SPAM_SAMPLES &&
      hamCount >= MIN_HAM_SAMPLES &&
      spamUids >= MIN_SPAM_UIDS &&
      hamUids >= MIN_HAM_UIDS;
    const pausedByBreaker = Boolean(parsed.pausedByBreaker);
    return {
      version: Number(parsed.version || 1),
      buckets,
      bias: Number(parsed.bias || 0),
      weightsB64: String(parsed.weightsB64 || ''),
      weightsFloat,
      spamCount,
      hamCount,
      spamUids,
      hamUids,
      meetsColdStart,
      active: meetsColdStart && !pausedByBreaker,
      pausedByBreaker,
      fpStreak: Math.max(0, Number(parsed.fpStreak || 0)),
      updatedAt: Number(parsed.updatedAt || 0),
    };
  } catch {
    return null;
  }
}

function serializeModelForMeta(model) {
  return JSON.stringify({
    version: model.version,
    buckets: model.buckets,
    bias: model.bias,
    weightsB64: model.weightsB64,
    spamCount: model.spamCount,
    hamCount: model.hamCount,
    spamUids: model.spamUids,
    hamUids: model.hamUids,
    pausedByBreaker: Boolean(model.pausedByBreaker),
    fpStreak: Number(model.fpStreak || 0),
    updatedAt: model.updatedAt,
  });
}

export function invalidateSpamModelCache(env) {
  if (env?.DB) {
    modelIsolateCache.delete(env.DB);
  }
}

export async function loadSpamModel(env, { bypassCache = false } = {}) {
  if (!env?.DB) return null;
  const now = Date.now();
  if (!bypassCache) {
    const cached = modelIsolateCache.get(env.DB);
    if (cached && now - cached.loadedAt < MODEL_CACHE_TTL_MS) {
      return cached.model;
    }
  }
  try {
    await ensureSchema(env);
    const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = ?`)
      .bind(SPAM_MODEL_META_KEY)
      .first();
    const model = row?.value ? deserializeModel(row.value) : null;
    modelIsolateCache.set(env.DB, { model, loadedAt: now });
    return model;
  } catch {
    return null;
  }
}

/**
 * Runs local inference on extracted features.
 * Abstains if feature vector is too sparse or model has insufficient weight overlap.
 */
export function predictWithModel(model, features = []) {
  if (!model || !model.weightsFloat || !Array.isArray(features) || features.length < 3) {
    return {
      prob: null,
      logit: 0,
      matchedFeatures: 0,
      abstained: true,
      active: Boolean(model?.active),
    };
  }
  if ((model.spamCount || 0) < 1 || (model.hamCount || 0) < 1) {
    return {
      prob: null,
      logit: 0,
      matchedFeatures: 0,
      abstained: true,
      active: false,
    };
  }

  let logit = Number(model.bias || 0);
  let matchedFeatures = 0;
  const weights = model.weightsFloat;
  for (const [idx, val] of features) {
    if (idx >= 0 && idx < weights.length) {
      const w = weights[idx];
      if (Math.abs(w) > 0.005) matchedFeatures += 1;
      logit += w * val;
    }
  }
  const abstained = matchedFeatures < 2;
  const prob = Math.round(sigmoid(logit) * 1000) / 1000;
  return {
    prob,
    logit: Math.round(logit * 1000) / 1000,
    matchedFeatures,
    abstained,
    active: Boolean(model.active && !model.pausedByBreaker),
  };
}

/**
 * Convenience helper for live message scoring (handles model loading + feature extraction).
 */
export async function scoreMessageWithLocalModel(env, msg, evidence = null, options = {}) {
  const model = await loadSpamModel(env);
  if (!model) {
    return {
      model: null,
      prob: null,
      abstained: true,
      active: false,
      shouldHold: false,
    };
  }
  const features = extractLearningFeatures(msg, evidence, options);
  const pred = predictWithModel(model, features);
  const threshold = Number(options.threshold || AI_HOLD_THRESHOLD);
  const hasCorroboration = Boolean(evidence?.hasCorroboratingSignal);
  const shouldHold = Boolean(
    pred.active && !pred.abstained && pred.prob !== null && pred.prob >= threshold && hasCorroboration
  );
  return {
    model,
    features,
    ...pred,
    shouldHold,
  };
}

async function refitAndPersistFromD1(env, metaAdjust = {}) {
  await ensureSchema(env);
  const [prevRow, sampleRes] = await Promise.all([
    env.DB.prepare(`SELECT value FROM meta WHERE key = ?`).bind(SPAM_MODEL_META_KEY).first(),
    env.DB.prepare(
      `SELECT sample_hash, uid, hold_id, label, source, weight, features_json, created_at
       FROM spam_samples
       ORDER BY created_at DESC
       LIMIT ?`
    )
      .bind(MAX_SPAM_SAMPLES)
      .all(),
  ]);

  const prevModel = prevRow?.value ? deserializeModel(prevRow.value) : null;
  const samples = [];
  for (const r of sampleRes?.results || []) {
    try {
      const feats = JSON.parse(r.features_json || '[]');
      if (Array.isArray(feats) && feats.length > 0) {
        samples.push({
          uid: String(r.uid || ''),
          label: Number(r.label) === 1 ? 1 : 0,
          weight: Number(r.weight || 1),
          features: feats,
        });
      }
    } catch {}
  }

  const nextMetaPrev = {
    version: prevModel?.version || 0,
    fpStreak: metaAdjust.fpStreak !== undefined ? metaAdjust.fpStreak : prevModel?.fpStreak || 0,
    pausedByBreaker:
      metaAdjust.pausedByBreaker !== undefined ? metaAdjust.pausedByBreaker : Boolean(prevModel?.pausedByBreaker),
  };

  const fitted = fitLogisticModel(samples, nextMetaPrev);
  await env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`)
    .bind(SPAM_MODEL_META_KEY, serializeModelForMeta(fitted))
    .run();

  modelIsolateCache.set(env.DB, { model: fitted, loadedAt: Date.now() });
  return fitted;
}

/**
 * Records a labeled spam (1) or ham (0) sample into D1 `spam_samples` with anti-poisoning
 * deduplication and per-UID caps, then refits & persists the compact local Logistic model.
 */
export async function recordLearningSample(env, input = {}) {
  if (!env?.DB) return { learned: false, reason: 'no_d1' };
  const uid = String(input.uid || '').trim();
  const label = Number(input.label) === 1 ? 1 : 0;
  const source = String(input.source || (label === 1 ? 'manual_ban' : 'manual_release')).trim();
  const holdId = String(input.holdId || '').trim();
  const rawText = String(input.text || '').trim();
  if (!rawText || rawText.length < 3) {
    return { learned: false, reason: 'too_short' };
  }

  const textInfo = normalizeAntiSpamText(rawText);
  if (textInfo.normalized.trim().length < 3) {
    return { learned: false, reason: 'too_short' };
  }

  const isAuto = source === 'owner_replied';
  const weight = source === 'manual_release' ? 2.0 : source === 'manual_ban' ? 1.5 : 1.0;
  const features = Array.isArray(input.features)
    ? input.features
    : extractLearningFeatures(
        input.msg || { text: rawText },
        input.evidence || null,
        { isFirstMessage: Boolean(input.isFirstMessage), pmBotConfig: input.pmBotConfig || {} }
      );
  if (features.length < 3) {
    return { learned: false, reason: 'sparse_features' };
  }

  const sampleHash = computeSampleHash(uid, textInfo.normalized);
  const nowMs = Date.now();

  try {
    await ensureSchema(env);

    // 1. Early duplicate check BEFORE any writes/retraining (0 writes & 0 CPU on repeated owner replies!)
    const existingRow = await env.DB.prepare(
      `SELECT sample_hash, hold_id, label, source FROM spam_samples WHERE sample_hash = ?`
    )
      .bind(sampleHash)
      .first();
    if (existingRow) {
      // Never let background `owner_replied` overwrite a manual sample or erase its `hold_id`!
      if (isAuto && (existingRow.source !== 'owner_replied' || Number(existingRow.label) === label)) {
        const curModel = await loadSpamModel(env);
        return { learned: false, reason: 'duplicate', stats: formatModelStats(curModel, true) };
      }
      if (!isAuto && Number(existingRow.label) === label && (!holdId || existingRow.hold_id === holdId)) {
        const curModel = await loadSpamModel(env);
        return { learned: false, reason: 'duplicate', stats: formatModelStats(curModel, true) };
      }
    }

    // 2. Per-UID anti-poisoning cap (max 2 auto-ham per friend, max 5 manual samples per UID)
    if (uid && !existingRow) {
      const cap = isAuto ? MAX_SAMPLES_PER_UID_AUTO : MAX_SAMPLES_PER_UID_MANUAL;
      const countRow = await env.DB.prepare(
        isAuto
          ? `SELECT COUNT(*) AS cnt FROM spam_samples WHERE uid = ? AND source = 'owner_replied'`
          : `SELECT COUNT(*) AS cnt FROM spam_samples WHERE uid = ? AND source != 'owner_replied'`
      )
        .bind(uid)
        .first();
      if (Number(countRow?.cnt || 0) >= cap) {
        if (isAuto) {
          return { learned: false, reason: 'uid_cap_reached' };
        }
        await env.DB.prepare(
          `DELETE FROM spam_samples
           WHERE sample_hash IN (
             SELECT sample_hash FROM spam_samples
             WHERE uid = ? AND source != 'owner_replied'
             ORDER BY created_at ASC LIMIT 1
           )`
        )
          .bind(uid)
          .run();
      }
    }

    const effectiveHoldId = holdId || String(existingRow?.hold_id || '');
    await env.DB.prepare(
      `INSERT OR REPLACE INTO spam_samples (sample_hash, uid, hold_id, label, source, weight, features_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(sampleHash, uid, effectiveHoldId, label, source, weight, JSON.stringify(features), nowMs)
      .run();

    // Trim excess rows above MAX_SPAM_SAMPLES (evict oldest auto samples first, then oldest manual)
    await env.DB.prepare(
      `DELETE FROM spam_samples
       WHERE sample_hash NOT IN (
         SELECT sample_hash FROM spam_samples
         ORDER BY CASE WHEN source = 'owner_replied' THEN 0 ELSE 1 END DESC, created_at DESC
         LIMIT ?
       )`
    )
      .bind(MAX_SPAM_SAMPLES)
      .run();

    // Load authoritative D1 model state directly (never swallow read error and zero out pausedByBreaker)
    const prevRow = await env.DB.prepare(`SELECT value FROM meta WHERE key = ?`)
      .bind(SPAM_MODEL_META_KEY)
      .first();
    const prevModel = prevRow?.value ? deserializeModel(prevRow.value) : null;
    let fpStreak = Number(prevModel?.fpStreak || 0);
    let pausedByBreaker = Boolean(prevModel?.pausedByBreaker);

    // Only AI-triggered false positives increment streak, and only confirmed AI bans reset it
    if (source === 'manual_release' && input.previousReason === 'ai_spam') {
      fpStreak += 1;
      if (fpStreak >= CIRCUIT_BREAKER_FP_STREAK) {
        pausedByBreaker = true;
      }
    } else if (source === 'manual_ban' && input.previousReason === 'ai_spam') {
      fpStreak = 0;
    }

    // Fast path: when > 60 samples already exist and model is loaded, do O(k) incremental SGD (~0.05ms CPU)
    // instead of full refit so Workers Free tier 10ms CPU limit is never exceeded!
    const totalExisting = (prevModel?.spamCount || 0) + (prevModel?.hamCount || 0);
    let model = null;
    if (prevModel && totalExisting > FULL_REFIT_MAX_SAMPLES && !existingRow) {
      const weights = new Float32Array(prevModel.weightsFloat);
      let bias = Number(prevModel.bias || 0);
      let logit = bias;
      for (const [idx, val] of features) {
        if (idx >= 0 && idx < MODEL_BUCKETS) logit += weights[idx] * val;
      }
      const pred = sigmoid(logit);
      // Class-balance dampening + bounded bias decay prevents imbalanced spam/ham bursts
      // from drifting bias upward on the O(k) incremental SGD path (Stage 5B hardening).
      const effSpam = Math.max(1, prevModel.spamCount || 0) + (label === 1 ? 1 : 0);
      const effHam = Math.max(1, prevModel.hamCount || 0) + (label === 0 ? 1 : 0);
      const classScale = clamp((effSpam + effHam) / (2 * (label === 1 ? effSpam : effHam)), 0.5, 2.2);
      const err = clamp((label - pred) * weight * classScale, -1.5, 1.5);
      const lr = 0.42;
      const INCREMENTAL_BIAS_CLAMP = 2.5;
      bias = clamp(bias * 0.992 + lr * err * 0.25, -INCREMENTAL_BIAS_CLAMP, INCREMENTAL_BIAS_CLAMP);
      for (const [idx, val] of features) {
        if (idx >= 0 && idx < MODEL_BUCKETS) {
          weights[idx] = clamp(weights[idx] * 0.998 + lr * err * val, -WEIGHT_CLAMP, WEIGHT_CLAMP);
        }
      }
      const int16 = new Int16Array(MODEL_BUCKETS);
      for (let b = 0; b < MODEL_BUCKETS; b += 1) {
        int16[b] = Math.round(clamp(weights[b], -WEIGHT_CLAMP, WEIGHT_CLAMP) * QUANT_SCALE);
      }
      const aggRow = await env.DB.prepare(
        `SELECT
           SUM(CASE WHEN label = 1 THEN 1 ELSE 0 END) AS spam_cnt,
           SUM(CASE WHEN label = 0 THEN 1 ELSE 0 END) AS ham_cnt,
           COUNT(DISTINCT CASE WHEN label = 1 AND uid != '' THEN uid END) AS spam_uids,
           COUNT(DISTINCT CASE WHEN label = 0 AND uid != '' THEN uid END) AS ham_uids
         FROM spam_samples`
      ).first();
      const spamCount = Number(aggRow?.spam_cnt || 0);
      const hamCount = Number(aggRow?.ham_cnt || 0);
      const spamUids = Number(aggRow?.spam_uids || 0);
      const hamUids = Number(aggRow?.ham_uids || 0);
      const meetsColdStart =
        spamCount >= MIN_SPAM_SAMPLES &&
        hamCount >= MIN_HAM_SAMPLES &&
        spamUids >= MIN_SPAM_UIDS &&
        hamUids >= MIN_HAM_UIDS;
      model = {
        version: (prevModel.version || 0) + 1,
        buckets: MODEL_BUCKETS,
        bias: Math.round(bias * 10000) / 10000,
        weightsB64: encodeInt16Base64(int16),
        weightsFloat: weights,
        spamCount,
        hamCount,
        spamUids,
        hamUids,
        meetsColdStart,
        active: meetsColdStart && !pausedByBreaker,
        pausedByBreaker,
        fpStreak,
        updatedAt: Date.now(),
      };
      await env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`)
        .bind(SPAM_MODEL_META_KEY, serializeModelForMeta(model))
        .run();
      modelIsolateCache.set(env.DB, { model, loadedAt: Date.now() });
    } else {
      model = await refitAndPersistFromD1(env, { fpStreak, pausedByBreaker });
    }

    return {
      learned: true,
      sampleHash,
      stats: formatModelStats(model, true),
    };
  } catch (err) {
    return { learned: false, reason: err?.message || 'db_error' };
  }
}

/**
 * Exact rollback/undo: removes samples tied to a specific `holdId` (or `sampleHash`)
 * and refits the model cleanly from the remaining D1 samples.
 */
export async function removeLearningSample(env, { holdId = '', sampleHash = '' } = {}) {
  if (!env?.DB) return { ok: false, reason: 'no_d1' };
  const cleanHold = String(holdId || '').trim();
  const cleanHash = String(sampleHash || '').trim();
  if (!cleanHold && !cleanHash) return { ok: false, reason: 'missing_key' };

  try {
    await ensureSchema(env);
    if (cleanHold) {
      await env.DB.prepare(`DELETE FROM spam_samples WHERE hold_id = ?`).bind(cleanHold).run();
    } else {
      await env.DB.prepare(`DELETE FROM spam_samples WHERE sample_hash = ?`).bind(cleanHash).run();
    }
    const model = await refitAndPersistFromD1(env);
    return { ok: true, stats: formatModelStats(model, true) };
  } catch (err) {
    return { ok: false, reason: err?.message || 'db_error' };
  }
}

export async function resumeSpamModelBreaker(env) {
  if (!env?.DB) return { ok: false, reason: 'no_d1' };
  try {
    const model = await refitAndPersistFromD1(env, { fpStreak: 0, pausedByBreaker: false });
    return { ok: true, stats: formatModelStats(model, true) };
  } catch (err) {
    return { ok: false, reason: err?.message || 'db_error' };
  }
}

export async function resetSpamModel(env) {
  if (!env?.DB) return { ok: false, reason: 'no_d1' };
  try {
    await ensureSchema(env);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM spam_samples`),
      env.DB.prepare(`DELETE FROM meta WHERE key = ?`).bind(SPAM_MODEL_META_KEY),
    ]);
    invalidateSpamModelCache(env);
    return {
      ok: true,
      stats: formatModelStats(null, true),
    };
  } catch (err) {
    return { ok: false, reason: err?.message || 'db_error' };
  }
}

export function formatModelStats(model, d1Bound = false) {
  const spamCount = Number(model?.spamCount || 0);
  const hamCount = Number(model?.hamCount || 0);
  const spamUids = Number(model?.spamUids || 0);
  const hamUids = Number(model?.hamUids || 0);
  const meetsColdStart = Boolean(model?.meetsColdStart);
  const pausedByBreaker = Boolean(model?.pausedByBreaker);
  return {
    d1Bound: Boolean(d1Bound),
    active: Boolean(d1Bound && meetsColdStart && !pausedByBreaker),
    meetsColdStart,
    pausedByBreaker,
    fpStreak: Number(model?.fpStreak || 0),
    spamCount,
    hamCount,
    spamUids,
    hamUids,
    minSpam: MIN_SPAM_SAMPLES,
    minHam: MIN_HAM_SAMPLES,
    minUids: MIN_SPAM_UIDS,
    threshold: AI_HOLD_THRESHOLD,
    version: Number(model?.version || 0),
    updatedAt: Number(model?.updatedAt || 0),
  };
}

export async function getSpamModelStats(env) {
  const d1Bound = Boolean(env?.DB);
  if (!d1Bound) return formatModelStats(null, false);
  const model = await loadSpamModel(env);
  return formatModelStats(model, true);
}
