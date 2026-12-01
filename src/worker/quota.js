// Admin-only API Quota & Balance Adapter Registry (zero impact on /api/bootstrap)
// Security invariants:
// - Keys are NEVER stored inside config:panel; they live in dedicated KV key `quota:keys` or `QUOTA_KEY_*` Worker Secrets.
// - Credentials are NEVER sent over redirects (`redirect: 'manual'`, any 3xx is rejected).
// - Official providers hardcode exact HTTPS origins; `new_api` strictly validates public HTTPS hostnames.
// - Responses are capped at 64 KB with a 5-second timeout.
// - Upstream errors preserve last-known-good cached values (`stale: true`) and never render fake 0 balances.

const QUOTA_KEYS_KV_KEY = 'quota:keys';
const QUOTA_CACHE_KV_KEY = 'quota:cache:v1';

const QUOTA_TIMEOUT_MS = 5000;
const QUOTA_MAX_BYTES = 65536; // 64 KB
const QUOTA_FRESH_TTL_MS = 10 * 60 * 1000; // 10 min
const QUOTA_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 h
const QUOTA_ERROR_COOLDOWN_MS = 60 * 1000; // 60 s failure backoff
const MAX_QUOTA_ITEMS = 12;

export const QUOTA_PROVIDER_IDS = ['manual', 'fish_audio', 'deepseek', 'openrouter', 'new_api'];
export const QUOTA_PLACEMENTS = ['off', 'sites_bottom', 'sites_segment'];
export const QUOTA_UNITS = ['USD', 'JPY', 'CNY', 'credits'];
export const QUOTA_SECRET_ENV_RE = /^QUOTA_KEY_[A-Z0-9_]{1,40}$/;

export const DEFAULT_QUOTA_CONFIG = {
  enabled: false,
  placement: 'sites_bottom', // off | sites_bottom | sites_segment
  defaultCollapsed: true,
  barSegments: 10, // 10 | 20
  title: 'API 额度',
  items: [],
};

const OFFICIAL_ORIGINS = {
  fish_audio: 'https://api.fish.audio',
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai',
};

const PROVIDER_LABELS = {
  manual: '手动记录',
  fish_audio: 'Fish Audio',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  new_api: 'New-API 网关',
};

function isPrivateOrDisallowedHostname(rawHost) {
  const host = String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.localdomain')
  ) {
    return true;
  }
  // Reject IPv4 literals (decimal, octal, hex, short forms) and IPv6 literals
  if (host.includes(':') || /^[\d.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  // Require a public-style dotted hostname (reject single-label internal service names like `new-api`)
  if (!host.includes('.')) {
    return true;
  }
  return false;
}

export function validateQuotaBaseUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  if (isPrivateOrDisallowedHostname(parsed.hostname)) return '';
  return parsed.origin.toLowerCase();
}

export function validateQuotaLinkUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:') return '';
  if (parsed.username || parsed.password) return '';
  if (isPrivateOrDisallowedHostname(parsed.hostname)) return '';
  return parsed.toString().slice(0, 320);
}

export function isValidSecretEnvName(rawName) {
  return QUOTA_SECRET_ENV_RE.test(String(rawName || '').trim());
}

export function resolveItemOrigin(item) {
  const provider = String(item?.provider || 'manual').trim().toLowerCase();
  if (OFFICIAL_ORIGINS[provider]) return OFFICIAL_ORIGINS[provider];
  if (provider === 'new_api') return validateQuotaBaseUrl(item?.url);
  return '';
}

function clampFiniteNumber(val, { min = 0, max = 1e12, allowNull = true } = {}) {
  if (val === null || val === undefined || val === '') {
    return allowNull ? null : min;
  }
  const n = Number(val);
  if (!Number.isFinite(n)) return allowNull ? null : min;
  return Math.min(Math.max(n, min), max);
}

function normalizeDateString(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return '';
}

function sanitizeItemId(rawId, fallbackIdx = 0) {
  const cleaned = String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  if (cleaned) return cleaned;
  return `q_${Date.now().toString(36)}_${fallbackIdx}`;
}

export function normalizeQuotaConfig(rawQuota) {
  const src = rawQuota && typeof rawQuota === 'object' ? rawQuota : {};
  const placement = QUOTA_PLACEMENTS.includes(src.placement)
    ? src.placement
    : DEFAULT_QUOTA_CONFIG.placement;
  const enabled = Boolean(src.enabled) && placement !== 'off';
  const defaultCollapsed = src.defaultCollapsed !== false;
  const barSegments = Number(src.barSegments) === 20 ? 20 : 10;
  const title = String(src.title ?? DEFAULT_QUOTA_CONFIG.title).trim().slice(0, 28) || 'API 额度';

  const seenIds = new Set();
  const rawItems = Array.isArray(src.items) ? src.items.slice(0, MAX_QUOTA_ITEMS) : [];
  const items = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object') continue;
    let id = sanitizeItemId(item.id, i);
    while (seenIds.has(id)) {
      id = `${id.slice(0, 27)}_${i}`;
    }
    seenIds.add(id);

    const provider = QUOTA_PROVIDER_IDS.includes(String(item.provider || '').toLowerCase())
      ? String(item.provider).toLowerCase()
      : 'manual';
    const name =
      String(item.name || PROVIDER_LABELS[provider] || 'API 额度')
        .trim()
        .slice(0, 40) || PROVIDER_LABELS[provider];
    const unit = QUOTA_UNITS.includes(String(item.unit || '').trim())
      ? String(item.unit).trim()
      : provider === 'manual'
        ? 'JPY'
        : 'USD';
    const secretEnvName = isValidSecretEnvName(item.secretEnvName)
      ? String(item.secretEnvName).trim()
      : '';
    const url = provider === 'new_api' ? validateQuotaBaseUrl(item.url) : '';
    const linkUrl = validateQuotaLinkUrl(item.linkUrl);
    const manualRemaining = clampFiniteNumber(item.manualRemaining, { min: 0, max: 1e12, allowNull: true });
    const manualTotal = clampFiniteNumber(item.manualTotal, { min: 0, max: 1e12, allowNull: true });
    const manualUpdatedDate = normalizeDateString(item.manualUpdatedDate);
    const lowThresholdPct = clampFiniteNumber(item.lowThresholdPct, { min: 1, max: 95, allowNull: false }) || 20;
    const quotaPerUnit = clampFiniteNumber(item.quotaPerUnit, { min: 1, max: 1e9, allowNull: false }) || 500000;

    // Never allow apiKey to leak into config:panel!
    items.push({
      id,
      name,
      provider,
      enabled: item.enabled !== false,
      url,
      linkUrl,
      secretEnvName,
      unit,
      manualRemaining,
      manualTotal,
      manualUpdatedDate,
      lowThresholdPct,
      quotaPerUnit,
    });
  }

  return {
    enabled,
    placement: enabled ? (placement === 'off' ? 'sites_bottom' : placement) : 'off',
    defaultCollapsed,
    barSegments,
    title,
    items,
  };
}

async function safeGetKvJson(kv, key, fallback = null) {
  if (!kv) return fallback;
  try {
    const raw = await kv.get(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function safePutKvJson(kv, key, value, options = undefined) {
  if (!kv) return false;
  try {
    await kv.put(key, JSON.stringify(value), options);
    return true;
  } catch {
    return false;
  }
}

export async function loadQuotaKeys(env) {
  const raw = await safeGetKvJson(env?.TOPIC_MAP, QUOTA_KEYS_KV_KEY, {});
  return raw && typeof raw === 'object' ? raw : {};
}

/**
 * Synchronizes `quota:keys` KV store from incoming raw quota items.
 * - Matches strictly by `item.id` (never by array index).
 * - Preserves an existing stored key on masked `'********'` ONLY if origin did not change.
 * - Purges keys for deleted items or items cleared to `''`.
 */
export async function syncQuotaKeysFromIncoming(env, prevItems = [], rawIncomingItems = []) {
  const existingKeys = await loadQuotaKeys(env);
  const prevById = new Map((Array.isArray(prevItems) ? prevItems : []).map((it) => [it.id, it]));
  const nextKeys = {};
  const normalized = normalizeQuotaConfig({ enabled: true, items: rawIncomingItems }).items;
  const rawById = new Map();
  if (Array.isArray(rawIncomingItems)) {
    rawIncomingItems.forEach((raw, idx) => {
      if (raw && typeof raw === 'object') {
        rawById.set(sanitizeItemId(raw.id, idx), raw);
      }
    });
  }

  for (const item of normalized) {
    if (item.provider === 'manual') continue;
    const rawItem = rawById.get(item.id);
    const incomingApiKey = rawItem?.apiKey;
    const prevRecord = existingKeys[item.id];
    const prevItem = prevById.get(item.id);
    const nextOrigin = resolveItemOrigin(item);
    const prevOrigin = prevRecord?.origin || (prevItem ? resolveItemOrigin(prevItem) : '');
    const originChanged = Boolean(prevOrigin && nextOrigin && prevOrigin !== nextOrigin);

    if (incomingApiKey === undefined || incomingApiKey === '********') {
      if (prevRecord?.key && !originChanged && (!nextOrigin || !prevOrigin || nextOrigin === prevOrigin)) {
        nextKeys[item.id] = { key: prevRecord.key, origin: nextOrigin || prevOrigin };
      }
    } else {
      const trimmed = String(incomingApiKey || '').trim().slice(0, 512);
      if (trimmed) {
        nextKeys[item.id] = { key: trimmed, origin: nextOrigin };
      }
    }
  }

  await safePutKvJson(env?.TOPIC_MAP, QUOTA_KEYS_KV_KEY, nextKeys);
  return nextKeys;
}

export async function decorateAdminQuotaConfig(quotaConfig, env = {}) {
  const normalized = normalizeQuotaConfig(quotaConfig);
  const storedKeys = await loadQuotaKeys(env);
  return {
    ...normalized,
    items: normalized.items.map((item) => {
      const envHasKey = Boolean(item.secretEnvName && env && String(env[item.secretEnvName] || '').trim());
      const kvRecord = storedKeys[item.id];
      const expectedOrigin = resolveItemOrigin(item);
      const kvOriginOk = !kvRecord?.origin || !expectedOrigin || kvRecord.origin === expectedOrigin;
      const kvHasKey = Boolean(kvRecord?.key && kvOriginOk);
      const hasKey = item.provider === 'manual' ? false : envHasKey || kvHasKey;
      return {
        ...item,
        hasKey,
        keySource: envHasKey ? 'secret' : kvHasKey ? 'kv' : 'none',
        apiKey: hasKey ? '********' : '',
      };
    }),
  };
}

export function sanitizeAdminPublicQuotaHint(quotaConfig, isAdmin = false) {
  if (!isAdmin) return undefined;
  const normalized = normalizeQuotaConfig(quotaConfig);
  const activeCount = normalized.items.filter((it) => it.enabled !== false).length;
  return {
    enabled: normalized.enabled,
    placement: normalized.placement,
    defaultCollapsed: normalized.defaultCollapsed,
    barSegments: normalized.barSegments,
    title: normalized.title,
    itemCount: activeCount,
  };
}

function resolveRuntimeApiKey(env, item, storedKeys, explicitApiKey = undefined) {
  if (item.provider === 'manual') return { key: '', error: '' };
  if (explicitApiKey !== undefined && explicitApiKey !== '********') {
    const clean = String(explicitApiKey || '').trim();
    return clean ? { key: clean, error: '' } : { key: '', error: '请先填写 API Key' };
  }
  if (item.secretEnvName && isValidSecretEnvName(item.secretEnvName)) {
    const envVal = String(env?.[item.secretEnvName] || '').trim();
    if (envVal) return { key: envVal, error: '' };
  }
  const kvRecord = storedKeys?.[item.id];
  const expectedOrigin = resolveItemOrigin(item);
  if (kvRecord?.key) {
    if (item.provider === 'new_api' && kvRecord.origin && expectedOrigin && kvRecord.origin !== expectedOrigin) {
      return { key: '', error: '网关域名已变更，请重新填写令牌' };
    }
    return { key: kvRecord.key, error: '' };
  }
  if (item.secretEnvName) {
    return { key: '', error: `环境变量 ${item.secretEnvName} 未配置` };
  }
  return { key: '', error: '尚未配置 API Key / Secret' };
}

async function fetchQuotaJsonStrict(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUOTA_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      redirect: 'manual',
      signal: controller.signal,
    });

    if (res.status >= 300 && res.status < 400) {
      throw new Error(`上游返回重定向 (HTTP ${res.status})，为防止凭据泄露已拒绝跟随`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`鉴权失败 (HTTP ${res.status})，请检查 Key 权限`);
    }
    if (!res.ok) {
      throw new Error(`上游请求失败 (HTTP ${res.status})`);
    }

    const declaredLen = Number(res.headers?.get?.('content-length') || 0);
    if (Number.isFinite(declaredLen) && declaredLen > QUOTA_MAX_BYTES) {
      throw new Error('响应体积超过 64KB 限制');
    }
    const rawText = await res.text();
    if (new TextEncoder().encode(rawText).byteLength > QUOTA_MAX_BYTES) {
      throw new Error('响应体积超过 64KB 限制');
    }
    return JSON.parse(rawText);
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('查询超时（超过 5 秒）');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function computePct(remaining, total) {
  if (remaining === null || remaining === undefined) return null;
  if (total === null || total === undefined || !Number.isFinite(Number(total)) || Number(total) <= 0) {
    return null;
  }
  const pct = (Number(remaining) / Number(total)) * 100;
  if (!Number.isFinite(pct)) return null;
  return Math.min(Math.max(Math.round(pct * 10) / 10, 0), 100);
}

function classifyStatus(pct, remaining, lowThresholdPct = 20) {
  if (pct !== null) {
    if (pct <= Math.min(10, lowThresholdPct / 2)) return 'danger';
    if (pct <= lowThresholdPct) return 'low';
    return 'ok';
  }
  if (remaining !== null && Number.isFinite(Number(remaining)) && Number(remaining) <= 0) {
    return 'danger';
  }
  return 'ok';
}

function roundMoney(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10000) / 10000;
}

const ADAPTERS = {
  manual: async (item) => {
    const remaining = clampFiniteNumber(item.manualRemaining, { min: 0, max: 1e12, allowNull: true });
    const total = clampFiniteNumber(item.manualTotal, { min: 0, max: 1e12, allowNull: true });
    const used =
      remaining !== null && total !== null && total >= remaining ? roundMoney(total - remaining) : null;
    const pct = computePct(remaining, total);
    const updatedTag = item.manualUpdatedDate ? `手填 · ${item.manualUpdatedDate}` : '手动记录';
    return {
      unit: item.unit || 'JPY',
      remaining: roundMoney(remaining),
      total: roundMoney(total),
      used,
      pct,
      scope: 'manual',
      sourceNote: updatedTag,
      status: classifyStatus(pct, remaining, item.lowThresholdPct),
      subBalances: [],
    };
  },

  fish_audio: async (item, apiKey) => {
    const data = await fetchQuotaJsonStrict(`${OFFICIAL_ORIGINS.fish_audio}/wallet/self/api-credit`, {
      Authorization: `Bearer ${apiKey}`,
    });
    const available = clampFiniteNumber(data?.available_credit ?? data?.credit, {
      min: 0,
      max: 1e12,
      allowNull: true,
    });
    const cumulativeTopUp = clampFiniteNumber(data?.cumulative_top_up, {
      min: 0,
      max: 1e12,
      allowNull: true,
    });
    const total = cumulativeTopUp !== null && cumulativeTopUp > 0 ? Math.max(cumulativeTopUp, available || 0) : null;
    const used = total !== null && available !== null ? roundMoney(Math.max(0, total - available)) : null;
    const pct = computePct(available, total);
    const statusLabel =
      data?.balance_status === 'zero' && (available === 0 || available === null)
        ? 'Fish 官方实时（当前免费档/0余额）'
        : 'Fish 官方实时';
    return {
      unit: 'USD',
      remaining: roundMoney(available),
      total: roundMoney(total),
      used,
      pct,
      scope: 'account',
      sourceNote: statusLabel,
      status: classifyStatus(pct, available, item.lowThresholdPct),
      subBalances: [],
    };
  },

  deepseek: async (item, apiKey) => {
    const data = await fetchQuotaJsonStrict(`${OFFICIAL_ORIGINS.deepseek}/user/balance`, {
      Authorization: `Bearer ${apiKey}`,
    });
    const infos = Array.isArray(data?.balance_infos) ? data.balance_infos : [];
    const subBalances = infos.map((info) => {
      const currency = String(info?.currency || 'CNY').toUpperCase();
      const totalBal = clampFiniteNumber(info?.total_balance, { min: 0, max: 1e12, allowNull: true });
      const granted = clampFiniteNumber(info?.granted_balance, { min: 0, max: 1e12, allowNull: true });
      const toppedUp = clampFiniteNumber(info?.topped_up_balance, { min: 0, max: 1e12, allowNull: true });
      return {
        unit: QUOTA_UNITS.includes(currency) ? currency : currency.slice(0, 8),
        remaining: roundMoney(totalBal),
        granted: roundMoney(granted),
        toppedUp: roundMoney(toppedUp),
      };
    });
    const primary = subBalances.find((b) => (b.remaining || 0) > 0) || subBalances[0] || { unit: 'CNY', remaining: 0 };
    return {
      unit: primary.unit || 'CNY',
      remaining: primary.remaining,
      total: null,
      used: null,
      pct: null,
      scope: 'account',
      sourceNote: 'DeepSeek 官方实时',
      status: data?.is_available === false ? 'danger' : classifyStatus(null, primary.remaining, item.lowThresholdPct),
      subBalances: subBalances.length > 1 ? subBalances : [],
    };
  },

  openrouter: async (item, apiKey) => {
    const payload = await fetchQuotaJsonStrict(`${OFFICIAL_ORIGINS.openrouter}/api/v1/key`, {
      Authorization: `Bearer ${apiKey}`,
    });
    const info = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
    const limit = clampFiniteNumber(info?.limit, { min: 0, max: 1e12, allowNull: true });
    const limitRemaining = clampFiniteNumber(info?.limit_remaining, { min: 0, max: 1e12, allowNull: true });
    const usage = clampFiniteNumber(info?.usage, { min: 0, max: 1e12, allowNull: true });
    const remaining =
      limitRemaining !== null
        ? limitRemaining
        : limit !== null && usage !== null
          ? Math.max(0, limit - usage)
          : null;
    const pct = computePct(remaining, limit);
    return {
      unit: 'USD',
      remaining: roundMoney(remaining),
      total: roundMoney(limit),
      used: roundMoney(usage),
      pct,
      scope: 'key',
      sourceNote: limit === null ? 'OpenRouter Key（无独立限额）' : 'OpenRouter Key 限额',
      status: classifyStatus(pct, remaining, item.lowThresholdPct),
      subBalances: [],
    };
  },

  new_api: async (item, apiKey) => {
    const origin = validateQuotaBaseUrl(item.url);
    if (!origin) {
      throw new Error('网关地址无效：仅支持公网 HTTPS 域名');
    }
    const payload = await fetchQuotaJsonStrict(`${origin}/api/usage/token`, {
      Authorization: `Bearer ${apiKey}`,
    });
    const info = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
    const ratio = Number(item.quotaPerUnit) > 0 ? Number(item.quotaPerUnit) : 500000;
    const unlimited = Boolean(info?.unlimited_quota);
    const totalRaw = clampFiniteNumber(info?.total_granted ?? info?.total_available, {
      min: 0,
      max: 1e15,
      allowNull: true,
    });
    const usedRaw = clampFiniteNumber(info?.total_used, { min: 0, max: 1e15, allowNull: true });
    const availRaw = clampFiniteNumber(info?.total_available, { min: 0, max: 1e15, allowNull: true });

    const total = unlimited || totalRaw === null ? null : roundMoney(totalRaw / ratio);
    const used = usedRaw === null ? null : roundMoney(usedRaw / ratio);
    const remaining = unlimited
      ? null
      : availRaw !== null
        ? roundMoney(availRaw / ratio)
        : total !== null && used !== null
          ? roundMoney(Math.max(0, total - used))
          : null;
    const pct = computePct(remaining, total);
    return {
      unit: item.unit || 'USD',
      remaining,
      total,
      used,
      pct,
      scope: 'gateway',
      sourceNote: unlimited ? '网关预算（不限额）' : '网关预算剩余',
      status: classifyStatus(pct, remaining, item.lowThresholdPct),
      subBalances: [],
    };
  },
};

function buildBaseResult(item, nowIso) {
  return {
    id: item.id,
    name: item.name,
    provider: item.provider,
    providerLabel: PROVIDER_LABELS[item.provider] || item.provider,
    status: 'error',
    unit: item.unit || 'USD',
    remaining: null,
    total: null,
    used: null,
    pct: null,
    scope: item.provider === 'manual' ? 'manual' : item.provider === 'new_api' ? 'gateway' : 'account',
    sourceNote: '',
    linkUrl: item.linkUrl || '',
    fetchedAt: nowIso,
    stale: false,
    error: '',
    subBalances: [],
  };
}

async function fetchSingleItemLive(env, item, storedKeys, explicitApiKey = undefined) {
  const nowIso = new Date().toISOString();
  const base = buildBaseResult(item, nowIso);
  const adapter = ADAPTERS[item.provider];
  if (!adapter) {
    return { ok: false, result: { ...base, error: `不支持的适配器：${item.provider}` } };
  }
  const { key, error: keyErr } = resolveRuntimeApiKey(env, item, storedKeys, explicitApiKey);
  if (keyErr) {
    return { ok: false, result: { ...base, error: keyErr } };
  }
  try {
    const parsed = await adapter(item, key);
    return {
      ok: true,
      result: {
        ...base,
        ...parsed,
        fetchedAt: nowIso,
        stale: false,
        error: '',
      },
    };
  } catch (err) {
    return {
      ok: false,
      result: {
        ...base,
        error: String(err?.message || '查询失败').slice(0, 140),
      },
    };
  }
}

export async function fetchQuotaSnapshot(env, rawQuotaConfig, options = {}) {
  const forceRefresh = Boolean(options.forceRefresh);
  const config = normalizeQuotaConfig(rawQuotaConfig);
  const enabledItems = config.items.filter((it) => it.enabled !== false);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (enabledItems.length === 0) {
    return {
      ok: true,
      enabled: config.enabled,
      placement: config.placement,
      defaultCollapsed: config.defaultCollapsed,
      barSegments: config.barSegments,
      title: config.title,
      items: [],
      summary: { totalCount: 0, lowCount: 0, errorCount: 0 },
      cached: false,
      fetchedAt: nowIso,
    };
  }

  const [storedKeys, cacheMapRaw] = await Promise.all([
    loadQuotaKeys(env),
    safeGetKvJson(env?.TOPIC_MAP, QUOTA_CACHE_KV_KEY, {}),
  ]);
  const cacheMap = cacheMapRaw && typeof cacheMapRaw === 'object' ? { ...cacheMapRaw } : {};

  let anyFreshFetch = false;
  let anyCacheWriteNeeded = false;

  const settled = await Promise.allSettled(
    enabledItems.map(async (item) => {
      // Manual items compute immediately from config without external I/O or stale cache
      if (item.provider === 'manual') {
        const { result } = await fetchSingleItemLive(env, item, storedKeys);
        return result;
      }

      const prevEntry = cacheMap[item.id];
      const prevGood = prevEntry?.lastGood || null;
      const prevGoodAge = prevGood?.fetchedAt ? nowMs - Date.parse(prevGood.fetchedAt) : Infinity;
      const prevErrAge = prevEntry?.lastErrorAt ? nowMs - Number(prevEntry.lastErrorAt) : Infinity;

      // Return fresh cached value within 10-min TTL
      if (!forceRefresh && prevGood && prevGoodAge >= 0 && prevGoodAge < QUOTA_FRESH_TTL_MS) {
        return {
          ...prevGood,
          name: item.name,
          linkUrl: item.linkUrl || '',
          stale: false,
          error: '',
        };
      }

      // Error cooldown: avoid hammering a broken upstream on every expand within 60s
      if (!forceRefresh && prevEntry?.lastError && prevErrAge >= 0 && prevErrAge < QUOTA_ERROR_COOLDOWN_MS) {
        if (prevGood && prevGoodAge < QUOTA_STALE_MAX_AGE_MS) {
          return {
            ...prevGood,
            name: item.name,
            linkUrl: item.linkUrl || '',
            stale: true,
            error: prevEntry.lastError,
          };
        }
        return {
          ...buildBaseResult(item, nowIso),
          error: prevEntry.lastError,
        };
      }

      anyFreshFetch = true;
      const { ok, result } = await fetchSingleItemLive(env, item, storedKeys);
      anyCacheWriteNeeded = true;

      if (ok) {
        cacheMap[item.id] = {
          lastGood: result,
          lastError: '',
          lastErrorAt: 0,
        };
        return result;
      }

      // Preserve last-known-good balance up to 24h on transient upstream error (never show fake 0!)
      cacheMap[item.id] = {
        lastGood: prevGood && prevGoodAge < QUOTA_STALE_MAX_AGE_MS ? prevGood : null,
        lastError: result.error,
        lastErrorAt: nowMs,
      };
      if (prevGood && prevGoodAge < QUOTA_STALE_MAX_AGE_MS) {
        return {
          ...prevGood,
          name: item.name,
          linkUrl: item.linkUrl || '',
          stale: true,
          error: result.error,
        };
      }
      return result;
    })
  );

  // Prune stale cache entries for removed items
  const activeIdSet = new Set(config.items.map((it) => it.id));
  for (const cachedId of Object.keys(cacheMap)) {
    if (!activeIdSet.has(cachedId)) {
      delete cacheMap[cachedId];
      anyCacheWriteNeeded = true;
    }
  }

  if (anyCacheWriteNeeded && !options.skipCacheWrite) {
    await safePutKvJson(env?.TOPIC_MAP, QUOTA_CACHE_KV_KEY, cacheMap, {
      expirationTtl: 86400,
    });
  }

  const items = settled.map((s, idx) =>
    s.status === 'fulfilled'
      ? s.value
      : {
          ...buildBaseResult(enabledItems[idx], nowIso),
          error: String(s.reason?.message || '查询异常').slice(0, 120),
        }
  );

  const lowCount = items.filter((it) => it.status === 'low' || it.status === 'danger').length;
  const errorCount = items.filter((it) => it.status === 'error' || Boolean(it.error)).length;

  return {
    ok: true,
    enabled: config.enabled,
    placement: config.placement,
    defaultCollapsed: config.defaultCollapsed,
    barSegments: config.barSegments,
    title: config.title,
    items,
    summary: {
      totalCount: items.length,
      lowCount,
      errorCount,
    },
    cached: !anyFreshFetch,
    fetchedAt: nowIso,
  };
}

export async function testSingleQuotaItem(env, rawQuotaConfig, rawItem) {
  if (!rawItem || typeof rawItem !== 'object') {
    return { ok: false, error: '缺少待测试的条目配置' };
  }
  const normalizedItem = normalizeQuotaConfig({ enabled: true, items: [rawItem] }).items[0];
  if (!normalizedItem) {
    return { ok: false, error: '条目配置格式无效' };
  }

  const storedKeys = await loadQuotaKeys(env);
  const prevRecord = storedKeys[normalizedItem.id];
  const nextOrigin = resolveItemOrigin(normalizedItem);

  if (
    normalizedItem.provider === 'new_api' &&
    rawItem.apiKey === '********' &&
    prevRecord?.origin &&
    nextOrigin &&
    prevRecord.origin !== nextOrigin
  ) {
    return { ok: false, error: '更换网关域名后不能沿用旧令牌，请重新填写令牌再测试' };
  }

  const explicitApiKey =
    rawItem.apiKey !== undefined && rawItem.apiKey !== '********' ? String(rawItem.apiKey) : undefined;
  const { ok, result } = await fetchSingleItemLive(env, normalizedItem, storedKeys, explicitApiKey);
  return {
    ok,
    item: result,
    ...(ok ? {} : { error: result.error }),
  };
}
