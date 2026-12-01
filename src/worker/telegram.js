// Telegram Bot API client, avatar proxy & sticker/emoji (WebP/WebM/TGS) proxy helpers

export const WEBHOOK_ALLOWED_UPDATES = ['message', 'edited_message', 'callback_query', 'message_reaction'];

export async function tgCall(env, method, payload = {}) {
  if (!env.BOT_TOKEN) {
    throw new Error('BOT_TOKEN is not configured');
  }
  const url = `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const err = new Error(data?.description || `Telegram API error (${res.status})`);
      err.code = data?.error_code || res.status;
      err.response = data;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function tgCallForm(env, method, formData) {
  if (!env.BOT_TOKEN) {
    throw new Error('BOT_TOKEN is not configured');
  }
  const url = `https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const err = new Error(data?.description || `Telegram API error (${res.status})`);
      err.code = data?.error_code || res.status;
      err.response = data;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export function buildMiniAppDirectLink(env, startParam = '') {
  const botUsername = (env.BOT_USERNAME || '').replace(/^@/, '');
  const shortName = (env.APP_SHORT_NAME || '').replace(/^\/+|\/+$/g, '');
  if (!botUsername) return '';
  if (shortName) {
    return startParam
      ? `https://t.me/${botUsername}/${shortName}?startapp=${encodeURIComponent(startParam)}`
      : `https://t.me/${botUsername}/${shortName}`;
  }
  return startParam
    ? `https://t.me/${botUsername}?startapp=${encodeURIComponent(startParam)}`
    : `https://t.me/${botUsername}`;
}

export function buildWebAppUrl(requestOrigin, query = '') {
  const base = requestOrigin.replace(/\/$/, '');
  return query ? `${base}/?${query}` : `${base}/`;
}

/**
 * In private chats Telegram supports `web_app` buttons directly.
 * In groups/supergroups Telegram ONLY allows direct-link `url` buttons for Mini Apps.
 */
export function buildPanelButton(env, requestOrigin, text, options = {}) {
  const { isGroup = false, startParam = '', query = '' } = options;
  if (isGroup) {
    const direct = buildMiniAppDirectLink(env, startParam);
    if (direct) {
      return { text, url: direct };
    }
    const botUsername = (env.BOT_USERNAME || '').replace(/^@/, '');
    if (botUsername) {
      return { text, url: `https://t.me/${botUsername}?start=panel` };
    }
    return { text, url: buildWebAppUrl(requestOrigin, query) };
  }
  return {
    text,
    web_app: { url: buildWebAppUrl(requestOrigin, query) },
  };
}

export function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Extracts Telegram sticker/emoji pack short name from a URL or raw name.
 * Supports:
 *   https://t.me/addstickers/MyPack
 *   https://t.me/addemoji/MyEmojiPack
 *   MyPack
 */
export function parseStickerPackName(input = '') {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/t\.me\/(?:addstickers|addemoji)\/([A-Za-z0-9_]+)/i);
  if (urlMatch) return urlMatch[1];
  const rawMatch = trimmed.match(/^([A-Za-z0-9_]{3,64})$/);
  return rawMatch ? rawMatch[1] : '';
}

export function normalizeStickerObject(sticker = {}) {
  if (!sticker?.file_id) return null;
  let format = 'webp';
  if (sticker.is_animated) format = 'tgs';
  else if (sticker.is_video) format = 'webm';
  return {
    fileId: sticker.file_id,
    thumbFileId: sticker.thumbnail?.file_id || sticker.thumb?.file_id || '',
    format,
    emoji: sticker.emoji || '',
    setName: sticker.set_name || '',
  };
}

/**
 * Securely proxies a Telegram user's profile photo without exposing BOT_TOKEN.
 */
export async function handleAvatarProxy(env, userId) {
  if (!env.BOT_TOKEN || !/^\d+$/.test(String(userId))) {
    return new Response(null, { status: 404 });
  }
  try {
    const photos = await tgCall(env, 'getUserProfilePhotos', {
      user_id: Number(userId),
      limit: 1,
    });
    const sizes = photos?.result?.photos?.[0];
    if (!sizes || sizes.length === 0) {
      return new Response(null, { status: 404 });
    }
    const chosen = sizes[Math.min(1, sizes.length - 1)] || sizes[0];
    const fileInfo = await tgCall(env, 'getFile', { file_id: chosen.file_id });
    const filePath = fileInfo?.result?.file_path;
    if (!filePath) {
      return new Response(null, { status: 404 });
    }
    const imgRes = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${filePath}`);
    if (!imgRes.ok) {
      return new Response(null, { status: 404 });
    }
    return new Response(imgRes.body, {
      status: 200,
      headers: {
        'Content-Type': imgRes.headers.get('Content-Type') || 'image/jpeg',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/**
 * Securely proxies a Telegram Sticker or Custom Emoji by file_id without exposing BOT_TOKEN.
 * Automatically decompresses `.tgs` (gzipped Lottie) into clean JSON for web lottie playback!
 */
export async function handleStickerProxy(env, fileId) {
  const cleanId = decodeURIComponent(String(fileId || '')).trim();
  if (!env.BOT_TOKEN || !/^[A-Za-z0-9_-]{16,180}$/.test(cleanId)) {
    return new Response(null, { status: 404 });
  }
  try {
    const fileInfo = await tgCall(env, 'getFile', { file_id: cleanId });
    const filePath = fileInfo?.result?.file_path;
    if (!filePath) {
      return new Response(null, { status: 404 });
    }
    const res = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${filePath}`);
    if (!res.ok || !res.body) {
      return new Response(null, { status: 404 });
    }

    const lower = filePath.toLowerCase();

    // Telegram animated vector stickers (.tgs) are gzip-compressed Lottie JSON
    if (lower.endsWith('.tgs')) {
      const decompressed = res.body.pipeThrough(new DecompressionStream('gzip'));
      return new Response(decompressed, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=86400, immutable',
        },
      });
    }

    let contentType = res.headers.get('Content-Type') || 'application/octet-stream';
    if (lower.endsWith('.webp')) contentType = 'image/webp';
    else if (lower.endsWith('.webm')) contentType = 'video/webm';
    else if (lower.endsWith('.png')) contentType = 'image/png';
    else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) contentType = 'image/jpeg';

    return new Response(res.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, immutable',
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/**
 * Proxies a private Telegram photo/media file after signature verification.
 */
export async function handleSignedMediaProxy(env, fileId) {
  const cleanId = decodeURIComponent(String(fileId || '')).trim();
  if (!env.BOT_TOKEN || !/^[A-Za-z0-9_-]{16,180}$/.test(cleanId)) {
    return new Response(null, { status: 404 });
  }
  try {
    const fileInfo = await tgCall(env, 'getFile', { file_id: cleanId });
    const filePath = fileInfo?.result?.file_path;
    if (!filePath) return new Response(null, { status: 404 });

    const res = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${filePath}`);
    if (!res.ok || !res.body) return new Response(null, { status: 404 });

    const lower = filePath.toLowerCase();

    // Animated Telegram stickers (.tgs) are gzip-compressed Lottie JSON
    if (lower.endsWith('.tgs')) {
      const decompressed = res.body.pipeThrough(new DecompressionStream('gzip'));
      return new Response(decompressed, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'private, max-age=1800',
        },
      });
    }

    let contentType = res.headers.get('Content-Type') || 'image/jpeg';
    if (lower.endsWith('.png')) contentType = 'image/png';
    else if (lower.endsWith('.webp')) contentType = 'image/webp';
    else if (lower.endsWith('.webm')) contentType = 'video/webm';
    else if (lower.endsWith('.gif')) contentType = 'image/gif';
    else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) contentType = 'image/jpeg';

    return new Response(res.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=1800',
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024;
export const MAX_BANNER_BYTES = 2 * 1024 * 1024;
const MEDIA_FILE_PATH_TTL_MS = 45 * 60 * 1000;
const MAX_MEDIA_FILE_PATH_CACHE = 32;
const wallpaperFilePathCache = new Map();

export function clearWallpaperFilePathCache() {
  wallpaperFilePathCache.clear();
}

function readCachedMediaFilePath(fileId) {
  const entry = wallpaperFilePathCache.get(fileId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    wallpaperFilePathCache.delete(fileId);
    return null;
  }
  // Refresh LRU recency
  wallpaperFilePathCache.delete(fileId);
  wallpaperFilePathCache.set(fileId, entry);
  return entry;
}

function writeCachedMediaFilePath(fileId, filePath) {
  if (wallpaperFilePathCache.has(fileId)) {
    wallpaperFilePathCache.delete(fileId);
  } else if (wallpaperFilePathCache.size >= MAX_MEDIA_FILE_PATH_CACHE) {
    const oldestKey = wallpaperFilePathCache.keys().next().value;
    if (oldestKey !== undefined) {
      wallpaperFilePathCache.delete(oldestKey);
    }
  }
  wallpaperFilePathCache.set(fileId, {
    filePath,
    expiresAt: Date.now() + MEDIA_FILE_PATH_TTL_MS,
  });
}

export function resolveWallpaperMimeType(filePath = '') {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  return '';
}

/**
 * Shared server-owned Telegram static image streamer (`/api/wallpaper`, `/api/banner`)
 * without exposing `file_id` or `BOT_TOKEN`:
 * - Strictly checks `file_path` extension whitelist (jpg/png/webp/avif only; rejects gif/svg/html/other)
 * - Uses Cloudflare Cache API (`caches.default`) ONLY when `?v=` matches stored `updatedAt` so KV lag never locks a stale image
 * - Caches only Telegram `file_path` strings in isolate LRU memory (45 min, max 32 entries), never image bytes.
 */
async function streamServerTelegramImage(env, request, asset, ctx = null, options = {}) {
  const maxBytes = Number(options?.maxBytes) || MAX_WALLPAPER_BYTES;
  const defaultId = String(options?.defaultId || 'wp_primary');
  const isPrivateScope = Boolean(options?.isPrivateScope);

  if (!env?.BOT_TOKEN || asset?.mode !== 'telegram') {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  let reqUrl;
  try {
    reqUrl = new URL(request.url);
  } catch {
    return new Response(null, { status: 400 });
  }

  const files = Array.isArray(asset.files) && asset.files.length > 0
    ? asset.files
    : asset.fileId
      ? [{ id: defaultId, fileId: asset.fileId, updatedAt: Number(asset.updatedAt || 1) }]
      : [];
  const reqId = String(reqUrl.searchParams.get('id') || '').trim().toLowerCase();
  const target = reqId ? files.find((f) => f.id === reqId) : files[0];
  const fileId = String(target?.fileId || '').trim();
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(fileId)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const expectedVer = String(Number(target?.updatedAt || asset.updatedAt || 1));
  const reqVer = String(reqUrl.searchParams.get('v') || '').trim();
  const versionMatches = Boolean(reqVer && reqVer === expectedVer);

  // Prevent cache-busting DoS (`?v=random` forcing repeated Telegram downloads) and protect private-probe wallpapers:
  // - When probe-scoped wallpaper is private, require the exact `?v=<updatedAt>` version (404 on mismatch).
  // - When public, 302 redirect to the canonical `?id=...&v=<updatedAt>` URL with zero Telegram fetches.
  if (!versionMatches) {
    if (isPrivateScope) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    const canonical = new URL(reqUrl.toString());
    if (target?.id && reqId) canonical.searchParams.set('id', target.id);
    canonical.searchParams.set('v', expectedVer);
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${canonical.pathname}${canonical.search}`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const edgeCache = typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  const cacheKey = versionMatches ? new Request(reqUrl.toString(), { method: 'GET' }) : null;
  if (edgeCache && cacheKey) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // Ignore cache lookup failure
    }
  }

  try {
    const cachedEntry = readCachedMediaFilePath(fileId);

    let filePath = cachedEntry?.filePath || '';
    if (!filePath) {
      const fileInfo = await tgCall(env, 'getFile', { file_id: fileId });
      filePath = String(fileInfo?.result?.file_path || '');
      const fileSize = Number(fileInfo?.result?.file_size || 0);
      if (!filePath || (fileSize > 0 && fileSize > maxBytes)) {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      writeCachedMediaFilePath(fileId, filePath);
    }

    const contentType = resolveWallpaperMimeType(filePath);
    if (!contentType) {
      wallpaperFilePathCache.delete(fileId);
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }

    let upstream = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${filePath}`);
    if (!upstream.ok && cachedEntry) {
      // Refresh cached file_path once in case Telegram rotated the download token
      wallpaperFilePathCache.delete(fileId);
      const refreshed = await tgCall(env, 'getFile', { file_id: fileId });
      const freshPath = String(refreshed?.result?.file_path || '');
      if (!freshPath || !resolveWallpaperMimeType(freshPath)) {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
      }
      writeCachedMediaFilePath(fileId, freshPath);
      upstream = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${freshPath}`);
    }
    if (!upstream.ok || !upstream.body) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }

    const declaredLen = Number(upstream.headers.get('Content-Length') || 0);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return new Response(null, { status: 413, headers: { 'Cache-Control': 'no-store' } });
    }

    const response = new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': versionMatches ? 'public, max-age=31536000, immutable' : 'no-store',
        ...(declaredLen > 0 ? { 'Content-Length': String(declaredLen) } : {}),
      },
    });

    if (edgeCache && cacheKey) {
      const putWork = edgeCache.put(cacheKey, response.clone()).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(putWork);
      else await putWork;
    }

    return response;
  } catch {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function handleWallpaperProxy(env, request, wallpaper, ctx = null) {
  return streamServerTelegramImage(env, request, wallpaper, ctx, {
    maxBytes: MAX_WALLPAPER_BYTES,
    defaultId: 'wp_primary',
    isPrivateScope: Boolean(wallpaper?.isPrivateScope),
  });
}

export async function handleBannerProxy(env, request, banner, ctx = null) {
  return streamServerTelegramImage(env, request, banner, ctx, {
    maxBytes: MAX_BANNER_BYTES,
    defaultId: 'bn_primary',
    isPrivateScope: false,
  });
}

const MAX_TG_AUDIO_STREAM_BYTES = 20 * 1024 * 1024;
const MUSIC_FILE_PATH_TTL_MS = 45 * 60 * 1000;
const musicFilePathCache = new Map();

export function clearMusicFilePathCache() {
  musicFilePathCache.clear();
}

export function resolveAudioMimeType(filePath = '', upstreamContentType = '') {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4') || lower.endsWith('.m4b')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.opus')) return 'audio/ogg; codecs=opus';
  if (lower.endsWith('.ogg') || lower.endsWith('.oga')) return 'audio/ogg';
  if (lower.endsWith('.webm')) return 'audio/webm';
  const cleanUpstream = String(upstreamContentType || '').split(';')[0].trim().toLowerCase();
  if (cleanUpstream.startsWith('audio/')) return cleanUpstream;
  return 'audio/mpeg';
}

function getCachedMusicFileMeta(fileId) {
  const entry = musicFilePathCache.get(fileId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    musicFilePathCache.delete(fileId);
    return null;
  }
  return entry;
}

function setCachedMusicFileMeta(fileId, filePath, fileSize = 0) {
  if (musicFilePathCache.size >= 64) {
    const oldestKey = musicFilePathCache.keys().next().value;
    if (oldestKey) musicFilePathCache.delete(oldestKey);
  }
  musicFilePathCache.set(fileId, {
    filePath,
    fileSize: Number(fileSize) || 0,
    expiresAt: Date.now() + MUSIC_FILE_PATH_TTL_MS,
  });
}

async function resolveTelegramAudioFileMeta(env, fileId, { bypassCache = false } = {}) {
  if (!bypassCache) {
    const cached = getCachedMusicFileMeta(fileId);
    if (cached) return { ok: true, filePath: cached.filePath, fileSize: cached.fileSize };
  }
  let fileInfo;
  try {
    fileInfo = await tgCall(env, 'getFile', { file_id: fileId });
  } catch (err) {
    const desc = String(err?.message || err?.response?.description || '');
    if (/file is too big|too large/i.test(desc)) {
      return { ok: false, status: 413, code: 'FILE_TOO_LARGE', error: '该曲目超过 20MB 试听上限，请点「私聊听」收听原音质' };
    }
    return { ok: false, status: 404, code: 'NOT_FOUND', error: '音频文件暂不可用' };
  }
  if (!fileInfo?.ok) {
    const desc = String(fileInfo?.description || '');
    if (/file is too big|too large/i.test(desc)) {
      return { ok: false, status: 413, code: 'FILE_TOO_LARGE', error: '该曲目超过 20MB 试听上限，请点「私聊听」收听原音质' };
    }
    return { ok: false, status: 404, code: 'NOT_FOUND', error: '音频文件暂不可用' };
  }
  const filePath = String(fileInfo.result?.file_path || '').trim();
  const fileSize = Number(fileInfo.result?.file_size) || 0;
  if (!filePath) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: '音频文件路径不可用' };
  }
  if (fileSize > MAX_TG_AUDIO_STREAM_BYTES) {
    return { ok: false, status: 413, code: 'FILE_TOO_LARGE', error: '该曲目超过 20MB 试听上限，请点「私聊听」收听原音质' };
  }
  setCachedMusicFileMeta(fileId, filePath, fileSize);
  return { ok: true, filePath, fileSize };
}

/**
 * Streams an owner-curated Telegram audio track to Mini App <audio> elements with
 * HTTP Range / 206 Partial Content passthrough and iOS-safe MIME normalization.
 * BOT_TOKEN and raw Telegram file_id never leave the Worker.
 */
export async function handleMusicStreamProxy(request, env, track) {
  const fileId = String(track?.fileId || '').trim();
  if (!env?.BOT_TOKEN || !/^[A-Za-z0-9_-]{16,256}$/.test(fileId)) {
    return new Response(JSON.stringify({ ok: false, code: 'NOT_FOUND', error: '音频不可用' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const method = String(request?.method || 'GET').toUpperCase() === 'HEAD' ? 'HEAD' : 'GET';
  const rawRange = request?.headers?.get?.('Range') || '';
  const safeRange = /^bytes=(\d+-\d*|-\d+)$/i.test(rawRange.trim()) ? rawRange.trim() : '';

  try {
    let resolved = await resolveTelegramAudioFileMeta(env, fileId, { bypassCache: false });
    if (!resolved.ok) {
      const errHeaders = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      };
      if (resolved.code) errHeaders['X-Audio-Reason'] = resolved.code;
      return new Response(
        method === 'HEAD' ? null : JSON.stringify({ ok: false, code: resolved.code, error: resolved.error }),
        {
          status: resolved.status || 404,
          headers: errHeaders,
        }
      );
    }

    // Answer HEAD directly from getFile metadata so clients never hit a 405 from Telegram file CDN
    if (method === 'HEAD') {
      const headHeaders = new Headers();
      headHeaders.set('Content-Type', resolveAudioMimeType(resolved.filePath, ''));
      headHeaders.set('Accept-Ranges', 'bytes');
      if (resolved.fileSize > 0) {
        headHeaders.set('Content-Length', String(resolved.fileSize));
      }
      headHeaders.set('Cache-Control', 'private, max-age=1800');
      headHeaders.set('X-Content-Type-Options', 'nosniff');
      return new Response(null, { status: 200, headers: headHeaders });
    }

    const fetchUpstream = (filePath) => {
      const upstreamHeaders = {};
      if (safeRange) upstreamHeaders.Range = safeRange;
      return fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${filePath}`, {
        method,
        headers: upstreamHeaders,
      });
    };

    let upstream = await fetchUpstream(resolved.filePath);
    if ((upstream.status === 404 || upstream.status === 410) && getCachedMusicFileMeta(fileId)) {
      musicFilePathCache.delete(fileId);
      resolved = await resolveTelegramAudioFileMeta(env, fileId, { bypassCache: true });
      if (!resolved.ok) {
        return new Response(JSON.stringify({ ok: false, code: resolved.code, error: resolved.error }), {
          status: resolved.status || 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      upstream = await fetchUpstream(resolved.filePath);
    }

    if (!upstream.ok && upstream.status !== 206 && upstream.status !== 416) {
      return new Response(JSON.stringify({ ok: false, code: 'UPSTREAM_ERROR', error: '音频流拉取失败' }), {
        status: upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const outHeaders = new Headers();
    outHeaders.set('Content-Type', resolveAudioMimeType(resolved.filePath, upstream.headers.get('Content-Type')));
    outHeaders.set('Accept-Ranges', 'bytes');
    outHeaders.set('Cache-Control', 'private, max-age=1800');
    outHeaders.set('X-Content-Type-Options', 'nosniff');

    const contentRange = upstream.headers.get('Content-Range');
    if (contentRange) outHeaders.set('Content-Range', contentRange);
    const contentLength = upstream.headers.get('Content-Length');
    if (contentLength) outHeaders.set('Content-Length', contentLength);
    else if (upstream.status === 200 && resolved.fileSize > 0) {
      outHeaders.set('Content-Length', String(resolved.fileSize));
    }

    return new Response(method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, code: 'STREAM_ERROR', error: '音频流连接异常' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}
