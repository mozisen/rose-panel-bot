// Mini App REST API router (/api/*)

import { sendTestProbeAlert } from './alerts.js';
import {
  getBlockedSpamCount,
  getBlockedSpamOverview,
  getBlockedSpamToday,
  getBlockedUniqueCount,
} from './antispam.js';
import { authenticateRequest, parseAdminIds, signMediaToken, verifyMediaToken } from './auth.js';
import {
  WEBHOOK_UPDATES_REV,
  WEBHOOK_UPDATES_REV_KEY,
  checkRateLimit,
  ensureAdminCommandsSynced,
  ensureWebhookReactionSubscription,
  initiateChatFromMiniApp,
  resolveBotUsername,
  resolveSpamHold,
  reviewPendingVisitor,
  sendAdminDirectVisitorReply,
  sendMusicTrackToUser,
  syncTelegramBotSurface,
} from './bot.js';
import { getSpamModelStats, resetSpamModel, resumeSpamModelBreaker } from './spamLearner.js';
import { getLeaderboard, getMemberTicket, performCheckin } from './checkin.js';
import {
  BADGE_CATALOG,
  LEVELS,
  isSameUrlOrigin,
  loadBannerConfigFast,
  loadPanelConfig,
  loadWallpaperConfigFast,
  sanitizeAdminConfig,
  sanitizePublicConfig,
  savePanelConfig,
} from './config.js';
import { fetchProbeStatus, summarizeNodes } from './komari.js';
import { decorateAdminQuotaConfig, fetchQuotaSnapshot, testSingleQuotaItem } from './quota.js';
import { isOwnerUnreachable, resolveInboxMode } from './inbox.js';

async function buildAdminConfigResponse(cfg, env, inboxStatus = {}) {
  const sanitized = sanitizeAdminConfig(cfg, env, inboxStatus);
  sanitized.quota = await decorateAdminQuotaConfig(cfg.quota, env);
  return sanitized;
}
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_HISTORY_PAGE_LIMIT,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_QUERY_LEN,
  getStorageStatus,
  getStore,
  migrateVisitorsBatch,
} from './store/index.js';
import { checkLatestRelease, syncForkWithUpstream } from './updater.js';
import { APP_VERSION } from './version.js';
import { getVisitStats, recordMonthlyVisit } from './visitStats.js';
import {
  handleAvatarProxy,
  handleBannerProxy,
  handleMusicStreamProxy,
  handleSignedMediaProxy,
  handleStickerProxy,
  handleWallpaperProxy,
  normalizeStickerObject,
  parseStickerPackName,
  tgCall,
} from './telegram.js';
import {
  applyVisitorAction,
  clearVisitorHistory,
  getVisitorDetail,
  getVisitorHistory,
  getVisitorOverview,
  listVisitors,
  markAllVisitorsRead,
  recallAdminVisitorMessage,
  searchVisitorMessages,
} from './visitors.js';

function parseStrictPositiveIntParam(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return { present: false, valid: true, value: null };
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    return { present: true, valid: false, value: null };
  }
  const n = Number(str);
  if (!Number.isSafeInteger(n) || n <= 0) {
    return { present: true, valid: false, value: null };
  }
  return { present: true, valid: true, value: n };
}

function parseDateBoundaryParam(raw, isEnd = false) {
  if (raw === null || raw === undefined || raw === '') {
    return { present: false, valid: true, value: null };
  }
  const str = String(raw).trim();
  if (/^\d+$/.test(str)) {
    const n = Number(str);
    return Number.isSafeInteger(n) && n > 0
      ? { present: true, valid: true, value: n }
      : { present: true, valid: false, value: null };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const iso = isEnd ? `${str}T23:59:59.999Z` : `${str}T00:00:00.000Z`;
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) && parsed > 0
      ? { present: true, valid: true, value: Math.trunc(parsed) }
      : { present: true, valid: false, value: null };
  }
  const parsed = Date.parse(str);
  return Number.isFinite(parsed) && parsed > 0
    ? { present: true, valid: true, value: Math.trunc(parsed) }
    : { present: true, valid: false, value: null };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

const MUSIC_STREAM_TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12h matches client boot cache lifetime

async function attachSignedMusicStreamUrls(publicConfig, env) {
  const tracks = publicConfig?.music?.tracks;
  if (!env?.BOT_TOKEN || !publicConfig?.music?.enabled || !Array.isArray(tracks) || tracks.length === 0) {
    return publicConfig;
  }
  const signedTracks = await Promise.all(
    tracks.map(async (track) => {
      const cleanId = String(track?.id || '').trim().toLowerCase();
      if (!cleanId) return track;
      const tok = await signMediaToken(`music:${cleanId}`, env.BOT_TOKEN, MUSIC_STREAM_TOKEN_TTL_SECONDS);
      return {
        ...track,
        streamUrl: `/api/music/stream/${encodeURIComponent(cleanId)}?exp=${tok.exp}&sig=${tok.sig}`,
      };
    })
  );
  return {
    ...publicConfig,
    music: {
      ...publicConfig.music,
      tracks: signedTracks,
    },
  };
}

async function loadAdminInboxStatus(env) {
  const inboxMode = await resolveInboxMode(env);
  const [ownerUnreachable, webhookRev] = await Promise.all([
    inboxMode === 'dm' ? isOwnerUnreachable(env) : Promise.resolve(false),
    env.BOT_TOKEN && !env.WEBHOOK_SECRET && env.TOPIC_MAP
      ? env.TOPIC_MAP.get(WEBHOOK_UPDATES_REV_KEY).catch(() => null)
      : Promise.resolve(WEBHOOK_UPDATES_REV),
  ]);
  const webhookNeedsResync = Boolean(
    env.BOT_TOKEN && !env.WEBHOOK_SECRET && webhookRev !== WEBHOOK_UPDATES_REV
  );
  return { inboxMode, ownerUnreachable, webhookNeedsResync };
}

function collectConfiguredStickerFileIds(cfg) {
  const allowed = new Set();
  const add = (id) => {
    const clean = String(id || '').trim();
    if (clean) allowed.add(clean);
  };
  add(cfg?.profile?.emblem?.fileId);
  add(cfg?.profile?.emblem?.thumbFileId);
  for (const st of cfg?.profile?.emblem?.savedStickers || []) {
    add(st?.fileId);
    add(st?.thumbFileId);
  }
  for (const st of cfg?.profile?.savedStickers || []) {
    add(st?.fileId);
    add(st?.thumbFileId);
  }
  for (const ch of cfg?.pmBot?.stickerChallenges || []) {
    add(ch?.fileId);
    add(ch?.thumbFileId);
  }
  return allowed;
}

export async function handleApiRequest(request, env, url, ctx = null) {
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Server-owned Telegram wallpaper proxy (zero URL file_id parameter; skips D1 music query; edge-cached when ?v= matches)
  if (path === '/api/wallpaper' && method === 'GET') {
    const wallpaper = await loadWallpaperConfigFast(env);
    return handleWallpaperProxy(env, request, wallpaper, ctx);
  }

  // Server-owned Telegram profile banner proxy (independent of wallpaper/probe privacy scope; <= 2 MB)
  if (path === '/api/banner' && method === 'GET') {
    const banner = await loadBannerConfigFast(env);
    return handleBannerProxy(env, request, banner, ctx);
  }

  // Privacy-safe owner/bot card avatar proxy (never leaks numeric owner UID or BOT_TOKEN)
  // Strictly obeys server-stored config.profile.avatarMode; ignores any client query override.
  if (path === '/api/avatar/owner' && method === 'GET') {
    const cfg = await loadPanelConfig(env);
    const botUid = String(env.BOT_TOKEN || '').split(':')[0];
    if (cfg.profile.avatarMode === 'owner') {
      const ownerUid = Array.from(parseAdminIds(env))[0] || '';
      if (ownerUid) {
        const ownerRes = await handleAvatarProxy(env, ownerUid);
        if (ownerRes.ok) return ownerRes;
      }
    }
    return handleAvatarProxy(env, botUid);
  }

  // Avatar proxy: strictly limited to known visitors, check-in members, bot UID, or owner when avatarMode === 'owner'
  // (prevents anonymous Telegram UID scraping and protects owner avatar privacy when set to bot/custom).
  const avatarMatch = path.match(/^\/api\/avatar\/(\d+)$/);
  if (avatarMatch && method === 'GET') {
    const targetUid = avatarMatch[1];
    const botUid = String(env.BOT_TOKEN || '').split(':')[0];
    const adminIds = parseAdminIds(env);
    if (targetUid === botUid) {
      return handleAvatarProxy(env, targetUid);
    }
    if (adminIds.has(targetUid)) {
      const cfg = await loadPanelConfig(env);
      if (cfg.profile.avatarMode !== 'owner') {
        return new Response('Avatar not found', { status: 404 });
      }
      return handleAvatarProxy(env, targetUid);
    }
    const [knownVisitor, knownMember] = await Promise.all([
      env?.TOPIC_MAP || env?.DB ? getStore(env).getVisitor(targetUid).catch(() => null) : null,
      env?.TOPIC_MAP ? env.TOPIC_MAP.get(`checkin:user:${targetUid}`).catch(() => null) : null,
    ]);
    if (!knownVisitor && !knownMember) {
      return new Response('Avatar not found', { status: 404 });
    }
    return handleAvatarProxy(env, targetUid);
  }

  // Telegram Sticker / Custom Emoji proxy: ONLY allows saved panel/quiz stickers OR short-lived admin preview signatures
  // (prevents unauthenticated proxying of arbitrary private chat photo file_ids).
  const stickerMatch = path.match(/^\/api\/sticker\/([^/]+)$/);
  if (stickerMatch && method === 'GET') {
    let fileId = '';
    try {
      fileId = decodeURIComponent(stickerMatch[1]);
    } catch {
      return json({ ok: false, error: 'Invalid sticker identifier' }, 400);
    }
    const exp = url.searchParams.get('exp');
    const sig = url.searchParams.get('sig');
    let allowed = false;
    if (exp && sig && env.BOT_TOKEN) {
      allowed = await verifyMediaToken(`sticker:${fileId}`, exp, sig, env.BOT_TOKEN);
    }
    if (!allowed) {
      const cfg = await loadPanelConfig(env);
      allowed = collectConfiguredStickerFileIds(cfg).has(fileId);
    }
    if (!allowed) {
      return json({ ok: false, error: 'Unauthorized sticker fileId' }, 403);
    }
    return handleStickerProxy(env, fileId);
  }

  // HMAC-signed private media proxy for visitor chat photos (admin-issued short-lived token)
  const mediaMatch = path.match(/^\/api\/media\/([^/]+)$/);
  if (mediaMatch && method === 'GET') {
    const fileId = decodeURIComponent(mediaMatch[1]);
    const exp = url.searchParams.get('exp');
    const sig = url.searchParams.get('sig');
    const valid = await verifyMediaToken(fileId, exp, sig, env.BOT_TOKEN);
    if (!valid) {
      return json({ ok: false, error: 'Invalid or expired media signature' }, 403);
    }
    return handleSignedMediaProxy(env, fileId);
  }

  // HMAC-signed audio streaming proxy for in-panel Mini Player (Range/206 passthrough, hides BOT_TOKEN & file_id)
  const musicStreamMatch = path.match(/^\/api\/music\/stream\/([a-z0-9_]{4,24})$/i);
  if (musicStreamMatch && (method === 'GET' || method === 'HEAD')) {
    const trackId = musicStreamMatch[1].toLowerCase();
    const exp = url.searchParams.get('exp');
    const sig = url.searchParams.get('sig');
    const valid = await verifyMediaToken(`music:${trackId}`, exp, sig, env.BOT_TOKEN);
    if (!valid) {
      return json({ ok: false, code: 'INVALID_SIGNATURE', error: 'Invalid or expired audio stream signature' }, 403);
    }
    const streamCfg = await loadPanelConfig(env);
    if (streamCfg.music?.enabled === false) {
      return json({ ok: false, code: 'NOT_FOUND', error: '歌单已关闭' }, 404);
    }
    const targetTrack = (streamCfg.music?.tracks || []).find(
      (t) => String(t.id || '').toLowerCase() === trackId
    );
    if (!targetTrack?.fileId) {
      return json({ ok: false, code: 'NOT_FOUND', error: '未找到该曲目' }, 404);
    }
    return handleMusicStreamProxy(request, env, targetTrack);
  }

  // Authenticate all other API endpoints via Telegram initData HMAC-SHA256
  const auth = await authenticateRequest(request, env, tgCall);
  if (!auth.ok) {
    return json({ ok: false, error: auth.error || 'Unauthorized' }, auth.status || 401);
  }

  // GET /api/admin/search — D1-only full-history message search.
  // Handled BEFORE `loadPanelConfig(env)` so KV mode rejects with 400 and ZERO KV reads.
  if (path === '/api/admin/search' && method === 'GET') {
    if (!auth.isAdmin) {
      return json({ ok: false, error: '仅管理员有权访问此接口' }, 403);
    }
    if (!env.DB) {
      return json(
        { ok: false, mode: 'kv', d1Bound: false, error: '聊天记录搜索仅在绑定 D1 数据库后可用' },
        400
      );
    }

    const q = String(url.searchParams.get('q') || '').trim();
    if (!q) {
      return json({ ok: false, error: '请输入要搜索的关键词' }, 400);
    }
    if (q.length > MAX_SEARCH_QUERY_LEN) {
      return json({ ok: false, error: `搜索关键词不能超过 ${MAX_SEARCH_QUERY_LEN} 个字符` }, 400);
    }

    const rawUid = String(url.searchParams.get('uid') || '').trim();
    if (rawUid && !/^\d+$/.test(rawUid)) {
      return json({ ok: false, error: '无效的访客 UID 参数' }, 400);
    }

    const fromParam = parseDateBoundaryParam(url.searchParams.get('from'), false);
    if (!fromParam.valid) {
      return json({ ok: false, error: '无效的开始时间参数 from' }, 400);
    }
    const toParam = parseDateBoundaryParam(url.searchParams.get('to'), true);
    if (!toParam.valid) {
      return json({ ok: false, error: '无效的结束时间参数 to' }, 400);
    }
    if (fromParam.value && toParam.value && fromParam.value > toParam.value) {
      return json({ ok: false, error: '开始时间不能晚于结束时间' }, 400);
    }

    const limitParam = parseStrictPositiveIntParam(url.searchParams.get('limit'));
    if (!limitParam.valid) {
      return json({ ok: false, error: '无效的 limit 参数' }, 400);
    }
    const beforeParam = parseStrictPositiveIntParam(url.searchParams.get('before'));
    if (!beforeParam.valid) {
      return json({ ok: false, error: '无效的 before 游标参数' }, 400);
    }
    const beforeIdParam = parseStrictPositiveIntParam(url.searchParams.get('beforeId'));
    if (!beforeIdParam.valid) {
      return json({ ok: false, error: '无效的 beforeId 游标参数' }, 400);
    }
    if (beforeIdParam.present && !beforeParam.present) {
      return json({ ok: false, error: '使用 beforeId 游标时必须同时传入 before 时间戳' }, 400);
    }

    const result = await searchVisitorMessages(env, {
      q,
      uid: rawUid,
      from: fromParam.value,
      to: toParam.value,
      limit: limitParam.value ? Math.min(limitParam.value, MAX_SEARCH_LIMIT) : DEFAULT_SEARCH_LIMIT,
      before: beforeParam.value,
      beforeId: beforeIdParam.value,
    });
    return json({
      ok: true,
      d1Bound: true,
      query: q,
      items: result.items,
      hasMore: result.hasMore,
      nextCursor: result.nextCursor,
    });
  }

  const config = await loadPanelConfig(env);

  // GET /api/bootstrap
  if (path === '/api/bootstrap' && method === 'GET') {
    // Count unique Telegram visitors per month in the background (excludes admins, previews, and anonymous web visits).
    if (auth.user?.id && !auth.isAdmin && !auth.isPreview) {
      const visitWork = recordMonthlyVisit(env, auth.user.id, config);
      if (ctx?.waitUntil) {
        ctx.waitUntil(visitWork);
      } else {
        await visitWork;
      }
    }

    let checkin = null;
    if (config.community.enableCheckin && auth.user) {
      checkin = await getMemberTicket(env, auth.user, config.community);
    }

    let visitorSummary = null;
    let recentVisitors = [];
    let blockedSpamCount = 0;
    let blockedToday = 0;
    let blockedUniqueUsers = 0;
    let blockedUniqueUsersCapped = false;
    let pendingReviewCount = 0;
    let awaitingReplyCount = 0;
    let inboxStatus = null;
    let visitStats = null;
    if (auth.isAdmin) {
      const [overview, spamCount, todaySpamCount, uniqueBlocked, status, monthlyStats] = await Promise.all([
        getVisitorOverview(env),
        getBlockedSpamCount(env),
        getBlockedSpamToday(env, config),
        getBlockedUniqueCount(env),
        loadAdminInboxStatus(env),
        getVisitStats(env, config),
      ]);
      visitorSummary = overview.stats;
      recentVisitors = overview.recent;
      blockedSpamCount = spamCount;
      blockedToday = todaySpamCount;
      blockedUniqueUsers = Number(uniqueBlocked?.uniqueUsers || 0);
      blockedUniqueUsersCapped = Boolean(uniqueBlocked?.capped);
      pendingReviewCount = Number(overview.stats?.pendingReview || 0);
      awaitingReplyCount = Number(overview.stats?.awaitingReply || 0);
      inboxStatus = status;
      visitStats = monthlyStats;
    } else if (config.profile?.showVisitCounter === true) {
      visitStats = await getVisitStats(env, config, new Date(), { includeLastMonth: false });
    }

    const publicConfig = await attachSignedMusicStreamUrls(
      sanitizePublicConfig(config, env, auth.isAdmin, url.origin, visitStats),
      env
    );

    return json({
      ok: true,
      user: auth.user,
      isAdmin: auth.isAdmin,
      isPreview: auth.isPreview,
      startParam: auth.startParam,
      config: publicConfig,
      adminConfig: auth.isAdmin ? await buildAdminConfigResponse(config, env, inboxStatus) : null,
      checkin,
      levels: LEVELS,
      badges: BADGE_CATALOG,
      visitorSummary,
      recentVisitors,
      blockedSpamCount,
      ...(auth.isAdmin
        ? {
            visitStats,
            blockedToday,
            blockedUniqueUsers,
            blockedUniqueUsersCapped,
            pendingReviewCount,
            awaitingReplyCount,
          }
        : {}),
      appVersion: auth.isAdmin ? APP_VERSION : undefined,
    });
  }

  // POST /api/chat/start — wakes up private verification or chat prompt when user taps `[发私信]` inside Mini App
  if (path === '/api/chat/start' && method === 'POST') {
    if (!auth.user?.id) {
      return json({ ok: true, needsDeepLink: true });
    }
    const body = await readJsonBody(request);
    const source = typeof body?.source === 'string' ? body.source : '';
    const chatRes = await initiateChatFromMiniApp(env, url.origin, auth.user, config, { source });
    return json({ ok: true, ...chatRes });
  }

  // POST /api/music/play — delivers an owner-curated playlist track via Telegram sendAudio (zero CF egress, fileId stays server-side)
  if (path === '/api/music/play' && method === 'POST') {
    const body = await readJsonBody(request);
    const trackId = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!trackId) {
      return json({ ok: false, error: '缺少曲目 ID' }, 400);
    }
    const playRes = await sendMusicTrackToUser(env, url.origin, auth.user?.id || '', trackId, config, {
      isAdmin: auth.isAdmin,
      fromStart: false,
    });
    if (!playRes.ok) {
      return json(
        {
          ok: false,
          error: playRes.error || '发送音频失败',
          ...(playRes.sourceUrl ? { sourceUrl: playRes.sourceUrl } : {}),
        },
        playRes.status || 400
      );
    }
    return json(playRes);
  }

  // POST /api/checkin
  if (path === '/api/checkin' && method === 'POST') {
    if (!config.community.enableCheckin) {
      return json({ ok: false, error: '当前未开启群签到积分功能' }, 403);
    }
    if (!auth.user) {
      return json({ ok: false, error: '请在 Telegram 内打开小程序以进行签到' }, 401);
    }
    const result = await performCheckin(env, auth.user, config.community);
    return json({ ok: true, ...result });
  }

  // GET /api/checkin/leaderboard
  if (path === '/api/checkin/leaderboard' && method === 'GET') {
    if (!config.community.enableCheckin) {
      return json({ ok: false, error: '当前未开启群签到积分功能' }, 403);
    }
    const board = await getLeaderboard(env, 30);
    return json({ ok: true, ...board });
  }

  // GET /api/probe
  if (path === '/api/probe' && method === 'GET') {
    if (config.probe.visibility === 'private' && !auth.isAdmin) {
      return json({ ok: false, error: '探针已设为仅站长可见' }, 403);
    }
    const force = url.searchParams.get('force') === '1' && auth.isAdmin;
    const probeData = await fetchProbeStatus(env, config.probe, { forceRefresh: force, includeSlots: true });
    // Post-cache per-request filtering so admin & public visitors never poison the shared probe cache:
    // - Always hide Komari `hidden: true` nodes from non-admins
    // - Strip `billing` (price / expiry / remaining value) unless owner OR explicitly set to public
    const showBilling = auth.isAdmin || config.probe.billingVisibility === 'public';
    const rawNodes = Array.isArray(probeData.nodes) ? probeData.nodes : [];
    let removedHidden = false;
    const filteredNodes = [];
    for (const node of rawNodes) {
      if (!auth.isAdmin && node?.hidden === true) {
        removedHidden = true;
        continue;
      }
      const { hidden: _hidden, billing, ...rest } = node;
      filteredNodes.push(showBilling && billing ? { ...rest, billing } : rest);
    }
    const summary = removedHidden ? summarizeNodes(filteredNodes) : probeData.summary;
    return json({ ok: true, ...probeData, summary, nodes: filteredNodes });
  }

  // --- Admin-only endpoints ---
  if (path.startsWith('/api/admin/')) {
    if (!auth.isAdmin) {
      return json({ ok: false, error: '仅管理员有权访问此接口' }, 403);
    }

    // GET /api/admin/visitors
    if (path === '/api/admin/visitors' && method === 'GET') {
      const search = url.searchParams.get('q') || '';
      const filter = url.searchParams.get('filter') || 'all';
      const [data, blockedSpamCount, blockedToday, uniqueBlocked, visitStats] = await Promise.all([
        listVisitors(env, { search, filter, limit: 80 }),
        getBlockedSpamCount(env),
        getBlockedSpamToday(env, config),
        getBlockedUniqueCount(env),
        getVisitStats(env, config),
      ]);
      return json({
        ok: true,
        ...data,
        blockedSpamCount,
        blockedToday,
        blockedUniqueUsers: Number(uniqueBlocked?.uniqueUsers || 0),
        blockedUniqueUsersCapped: Boolean(uniqueBlocked?.capped),
        visitStats,
      });
    }

    // GET /api/admin/blocked-logs — recent intercepted events (D1 spam_holds + blocked_logs) & local AI stats
    if (path === '/api/admin/blocked-logs' && method === 'GET') {
      const [overview, modelStats] = await Promise.all([
        getBlockedSpamOverview(env, config, new Date(), { limit: env.DB ? 50 : 20 }),
        getSpamModelStats(env),
      ]);
      const uniqueUids = Array.from(
        new Set((overview.logs || []).map((l) => l.uid).filter((u) => /^\d+$/.test(u)))
      );
      const store = env?.TOPIC_MAP || env?.DB ? getStore(env) : null;
      const statusMap = new Map();
      if (uniqueUids.length > 0) {
        await Promise.all(
          uniqueUids.map(async (uid) => {
            const [rec, bannedRaw] = await Promise.all([
              store ? store.getVisitor(uid).catch(() => null) : null,
              env?.TOPIC_MAP ? env.TOPIC_MAP.get(`banned:${uid}`).catch(() => null) : null,
            ]);
            const fallbackName = [rec?.first_name, rec?.last_name].filter(Boolean).join(' ').trim();
            statusMap.set(uid, {
              hasProfile: Boolean(rec),
              banned: bannedRaw === '1',
              fallbackName,
              fallbackUsername: String(rec?.username || '').replace(/^@+/, ''),
            });
          })
        );
      }
      const enrichedLogs = (overview.logs || []).map((item) => {
        const st = item.uid ? statusMap.get(item.uid) : null;
        return {
          ...item,
          name: item.name || st?.fallbackName || '',
          username: item.username || st?.fallbackUsername || '',
          hasProfile: Boolean(st?.hasProfile),
          banned: Boolean(st?.banned),
        };
      });
      return json({
        ok: true,
        total: overview.total,
        today: overview.today,
        uniqueUsers: overview.uniqueUsers,
        uniqueUsersCapped: Boolean(overview.uniqueUsersCapped),
        logs: enrichedLogs,
        modelStats,
      });
    }

    // POST /api/admin/blocked-logs/:id/resolve — release (and optionally learn ham/trust), ban+learn spam, or undo
    const resolveHoldMatch = path.match(/^\/api\/admin\/blocked-logs\/([^/]+)\/resolve$/);
    if (resolveHoldMatch && method === 'POST') {
      let holdId = '';
      try {
        holdId = decodeURIComponent(resolveHoldMatch[1]);
      } catch {
        return json({ ok: false, error: '无效的拦截记录 ID 编码' }, 400);
      }
      const body = await readJsonBody(request);
      const action = String(body?.action || '').trim();
      if (!['release', 'release_trust', 'ban', 'undo'].includes(action)) {
        return json({ ok: false, error: '无效的处理动作（仅支持 release / release_trust / ban / undo）' }, 400);
      }
      try {
        const result = await resolveSpamHold(env, url.origin, holdId, action, {
          learn: body?.learn !== false,
          config,
        });
        return json(result);
      } catch (err) {
        return json({ ok: false, error: err?.message || '处理拦截记录失败' }, 400);
      }
    }

    // GET /api/admin/spam-model — local online anti-spam model stats
    if (path === '/api/admin/spam-model' && method === 'GET') {
      const stats = await getSpamModelStats(env);
      return json({ ok: true, stats });
    }

    // POST /api/admin/spam-model/reset — wipe learned samples & weights
    if (path === '/api/admin/spam-model/reset' && method === 'POST') {
      const res = await resetSpamModel(env);
      return json(res, res.ok ? 200 : 400);
    }

    // POST /api/admin/spam-model/resume — resume after false-positive circuit breaker pause
    if (path === '/api/admin/spam-model/resume' && method === 'POST') {
      const res = await resumeSpamModelBreaker(env);
      return json(res, res.ok ? 200 : 400);
    }

    // POST /api/admin/visitors/mark-all-read — batch clear all awaitingReply markers
    if (path === '/api/admin/visitors/mark-all-read' && method === 'POST') {
      const res = await markAllVisitorsRead(env);
      return json({ ok: true, ...res });
    }

    // GET /api/admin/visitors/:userId
    const visitorMatch = path.match(/^\/api\/admin\/visitors\/(\d+)$/);
    if (visitorMatch && method === 'GET') {
      const detail = await getVisitorDetail(env, visitorMatch[1]);
      if (!detail) return json({ ok: false, error: '未找到该访客记录' }, 404);
      return json({ ok: true, visitor: detail });
    }

    // GET /api/admin/visitors/:userId/history — archived messages, photos (with signed URLs) & links
    // Supports D1 cursor pagination (`before`/`beforeId`, `after`/`afterId`), search jump (`around=<msgId>`),
    // and `messagesOnly=1` to skip re-signing photos/links on pagination scrolls.
    const historyMatch = path.match(/^\/api\/admin\/visitors\/(\d+)\/history$/);
    if (historyMatch && method === 'GET') {
      const uid = historyMatch[1];
      const limitParam = parseStrictPositiveIntParam(url.searchParams.get('limit'));
      if (!limitParam.valid) return json({ ok: false, error: '无效的 limit 参数' }, 400);
      const beforeParam = parseStrictPositiveIntParam(url.searchParams.get('before'));
      if (!beforeParam.valid) return json({ ok: false, error: '无效的 before 游标参数' }, 400);
      const beforeIdParam = parseStrictPositiveIntParam(url.searchParams.get('beforeId'));
      if (!beforeIdParam.valid) return json({ ok: false, error: '无效的 beforeId 游标参数' }, 400);
      if (beforeIdParam.present && !beforeParam.present) {
        return json({ ok: false, error: '使用 beforeId 游标时必须同时传入 before 时间戳' }, 400);
      }
      const afterParam = parseStrictPositiveIntParam(url.searchParams.get('after'));
      if (!afterParam.valid) return json({ ok: false, error: '无效的 after 游标参数' }, 400);
      const afterIdParam = parseStrictPositiveIntParam(url.searchParams.get('afterId'));
      if (!afterIdParam.valid) return json({ ok: false, error: '无效的 afterId 游标参数' }, 400);
      if (afterIdParam.present && !afterParam.present) {
        return json({ ok: false, error: '使用 afterId 游标时必须同时传入 after 时间戳' }, 400);
      }

      const around = String(url.searchParams.get('around') || '').trim().slice(0, 128);
      const activeModes = [Boolean(around), beforeParam.present, afterParam.present].filter(Boolean).length;
      if (activeModes > 1) {
        return json({ ok: false, error: 'before、after、around 分页参数不能同时使用' }, 400);
      }
      const messagesOnly = url.searchParams.get('messagesOnly') === '1';
      const limit = limitParam.value ? Math.min(limitParam.value, MAX_HISTORY_PAGE_LIMIT) : 60;

      const [detail, history] = await Promise.all([
        getVisitorDetail(env, uid),
        getVisitorHistory(env, uid, {
          limit,
          before: beforeParam.value,
          beforeId: beforeIdParam.value,
          after: afterParam.value,
          afterId: afterIdParam.value,
          around,
          messagesOnly,
        }),
      ]);
      if (!detail) return json({ ok: false, error: '未找到该访客记录' }, 404);

      const signPhotoIds = async (fileId, thumbIdInput) => {
        if (!fileId || !env.BOT_TOKEN) return { url: '', thumbUrl: '' };
        const fullToken = await signMediaToken(fileId, env.BOT_TOKEN, 1800);
        const thumbId = thumbIdInput || fileId;
        const thumbToken =
          thumbId === fileId ? fullToken : await signMediaToken(thumbId, env.BOT_TOKEN, 1800);
        return {
          url: `/api/media/${encodeURIComponent(fileId)}?exp=${fullToken.exp}&sig=${fullToken.sig}`,
          thumbUrl: `/api/media/${encodeURIComponent(thumbId)}?exp=${thumbToken.exp}&sig=${thumbToken.sig}`,
        };
      };

      const [signedPhotos, signedMessages] = await Promise.all([
        messagesOnly
          ? Promise.resolve([])
          : Promise.all(
              (history.photos || []).map(async (p) => {
                const urls = await signPhotoIds(p.fileId, p.thumbFileId);
                return {
                  id: p.id,
                  caption: p.caption || '',
                  sender: p.sender || 'visitor',
                  at: p.at,
                  url: urls.url,
                  thumbUrl: urls.thumbUrl,
                };
              })
            ),
        Promise.all(
          (history.messages || []).map(async (m) => {
            const [urls, stickerSigned] = await Promise.all([
              m.photoFileId ? signPhotoIds(m.photoFileId, m.thumbFileId) : Promise.resolve({ url: '', thumbUrl: '' }),
              m.stickerFileId && env.BOT_TOKEN
                ? signMediaToken(m.stickerFileId, env.BOT_TOKEN, 1800).then(
                    (tok) => `/api/media/${encodeURIComponent(m.stickerFileId)}?exp=${tok.exp}&sig=${tok.sig}`
                  )
                : Promise.resolve(''),
            ]);
            return {
              id: m.id,
              sender: m.sender || 'visitor',
              text: m.text || '',
              mediaTag: m.mediaTag || '',
              pmMessageId: m.pmMessageId || null,
              at: m.at,
              photoUrl: urls.url,
              thumbUrl: urls.thumbUrl,
              ...(stickerSigned
                ? { stickerUrl: stickerSigned, stickerFormat: m.stickerFormat || 'webp' }
                : {}),
              ...(m.visitorReaction ? { visitorReaction: m.visitorReaction } : {}),
              ...(m.ownerReaction ? { ownerReaction: m.ownerReaction } : {}),
            };
          })
        ),
      ]);

      return json({
        ok: true,
        visitor: detail,
        photos: signedPhotos,
        links: messagesOnly ? [] : history.links,
        messages: signedMessages,
        d1Bound: Boolean(env.DB),
        hasMore: Boolean(history.hasMore),
        hasNewer: Boolean(history.hasNewer),
        oldestCursor: history.oldestCursor || null,
        newestCursor: history.newestCursor || null,
        ...(history.aroundFound !== undefined ? { aroundFound: Boolean(history.aroundFound) } : {}),
      });
    }

    // POST /api/admin/visitors/:userId/reply — send direct text or photo reply from inside Mini App
    const replyMatch = path.match(/^\/api\/admin\/visitors\/(\d+)\/reply$/);
    if (replyMatch && method === 'POST') {
      const uid = replyMatch[1];
      const existingVisitor = await getVisitorDetail(env, uid);
      if (!existingVisitor) return json({ ok: false, error: '未找到该访客记录' }, 404);

      const ct = String(request.headers.get('content-type') || '').toLowerCase();
      // Reject oversized uploads before buffering the multipart body (10 MB photo + form overhead)
      const declaredLen = Number(request.headers.get('content-length') || 0);
      if (declaredLen > 11 * 1024 * 1024) {
        return json({ ok: false, error: '单张图片大小需在 10 MB 以内' }, 413);
      }
      let text = '';
      let photoFile = null;

      if (ct.includes('multipart/form-data')) {
        try {
          const form = await request.formData();
          text = String(form.get('text') || form.get('caption') || '').trim();
          const f = form.get('photo');
          if (f && typeof f === 'object' && typeof f.arrayBuffer === 'function' && Number(f.size) > 0) {
            photoFile = f;
          }
        } catch {
          return json({ ok: false, error: '无法解析上传的图片表单' }, 400);
        }
      } else {
        const body = await readJsonBody(request);
        text = String(body?.text || '').trim();
      }

      try {
        const sent = await sendAdminDirectVisitorReply(env, url.origin, uid, { text, photoFile }, {
          waitUntil: ctx?.waitUntil ? (p) => ctx.waitUntil(p) : undefined,
        });
        let signedMessage = sent.message;
        if (signedMessage?.photoFileId && env.BOT_TOKEN) {
          const fullToken = await signMediaToken(signedMessage.photoFileId, env.BOT_TOKEN, 1800);
          const thumbId = signedMessage.thumbFileId || signedMessage.photoFileId;
          const thumbToken =
            thumbId === signedMessage.photoFileId
              ? fullToken
              : await signMediaToken(thumbId, env.BOT_TOKEN, 1800);
          signedMessage = {
            ...signedMessage,
            photoUrl: `/api/media/${encodeURIComponent(signedMessage.photoFileId)}?exp=${fullToken.exp}&sig=${fullToken.sig}`,
            thumbUrl: `/api/media/${encodeURIComponent(thumbId)}?exp=${thumbToken.exp}&sig=${thumbToken.sig}`,
          };
        }
        return json({ ok: true, visitor: sent.visitor, message: signedMessage });
      } catch (err) {
        return json({ ok: false, error: err.message || '发送失败' }, 400);
      }
    }

    // POST /api/admin/visitors/:userId/recall — recall a sent admin message from inside Mini App chat
    const recallMatch = path.match(/^\/api\/admin\/visitors\/(\d+)\/recall$/);
    if (recallMatch && method === 'POST') {
      const body = await readJsonBody(request);
      const pmMessageId = Number(body?.pmMessageId);
      // Never fall back to "most recent admin reply": a missing/garbled id must not recall the wrong message.
      if (!Number.isSafeInteger(pmMessageId) || pmMessageId <= 0) {
        return json({ ok: false, error: '缺少有效的 pmMessageId' }, 400);
      }
      const res = await recallAdminVisitorMessage(env, recallMatch[1], null, tgCall, pmMessageId);
      if (!res.ok) return json({ ok: false, error: res.error }, 400);
      return json({ ok: true, deletedPmMessageId: res.deletedPmMessageId });
    }

    // POST /api/admin/visitors/:userId/clear — clear archive or full topic + <48h PM history
    const clearMatch = path.match(/^\/api\/admin\/visitors\/(\d+)\/clear$/);
    if (clearMatch && method === 'POST') {
      const body = await readJsonBody(request);
      const mode = body?.mode === 'full' ? 'full' : 'archive';
      try {
        const result = await clearVisitorHistory(env, clearMatch[1], mode, tgCall);
        return json({ ok: true, mode, ...result });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    }

    // POST /api/admin/visitors/:userId/review — approve or ban held probation messages
    const reviewMatch = path.match(/^\/api\/admin\/visitors\/(\d+)\/review$/);
    if (reviewMatch && method === 'POST') {
      const body = await readJsonBody(request);
      const action = body?.action;
      if (action !== 'approve' && action !== 'ban') {
        return json({ ok: false, error: '无效的审核操作（仅支持 approve 或 ban）' }, 400);
      }
      try {
        const result = await reviewPendingVisitor(env, url.origin, reviewMatch[1], action, config);
        return json({ ok: true, ...result });
      } catch (err) {
        return json({ ok: false, error: err.message || '审核操作失败' }, 400);
      }
    }

    // POST /api/admin/visitors/:userId/action
    const actionMatch = path.match(/^\/api\/admin\/visitors\/(\d+)\/action$/);
    if (actionMatch && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body?.action) return json({ ok: false, error: '缺少 action 参数' }, 400);
      try {
        const visitor = await applyVisitorAction(env, actionMatch[1], body.action, body);
        if (body.notifyUser && env.BOT_TOKEN) {
          if (body.action === 'close') {
            await tgCall(env, 'sendMessage', {
              chat_id: Number(actionMatch[1]),
              text: '🔒 当前对话已由站长关闭，感谢您的联系。',
            }).catch(() => {});
          } else if (body.action === 'open') {
            await tgCall(env, 'sendMessage', {
              chat_id: Number(actionMatch[1]),
              text: '🔓 站长已重新开启对话，您可以继续发送消息。',
            }).catch(() => {});
          }
        }
        return json({ ok: true, visitor });
      } catch (err) {
        return json({ ok: false, error: err.message }, 400);
      }
    }

    // POST /api/admin/sites/toggle — instant public/private toggle for a single site
    if (path === '/api/admin/sites/toggle' && method === 'POST') {
      const body = await readJsonBody(request);
      const siteId = String(body?.id || '');
      if (!siteId) return json({ ok: false, error: '缺少站点 ID' }, 400);

      let found = false;
      const nextSites = config.sites.map((s) => {
        if (String(s.id) !== siteId) return s;
        found = true;
        const nextVis =
          body.visibility === 'private' || body.visibility === 'public'
            ? body.visibility
            : s.visibility === 'private'
              ? 'public'
              : 'private';
        return { ...s, visibility: nextVis };
      });
      if (!found) return json({ ok: false, error: '未找到该站点' }, 404);

      const [saved, inboxStatus, visitStats] = await Promise.all([
        savePanelConfig(env, { sites: nextSites }),
        loadAdminInboxStatus(env),
        config.profile?.showVisitCounter ? getVisitStats(env, config, new Date(), { includeLastMonth: false }) : Promise.resolve(null),
      ]);
      return json({
        ok: true,
        config: await attachSignedMusicStreamUrls(
          sanitizePublicConfig(saved, env, true, url.origin, visitStats),
          env
        ),
        adminConfig: await buildAdminConfigResponse(saved, env, inboxStatus),
      });
    }

    // POST /api/admin/stickers/pack — fetch a Telegram Sticker or Custom Emoji pack by URL or name
    if (path === '/api/admin/stickers/pack' && method === 'POST') {
      const body = await readJsonBody(request);
      const packName = parseStickerPackName(body?.input || body?.name || '');
      if (!packName) {
        return json(
          { ok: false, error: '请输入有效的 Telegram 贴纸包/表情包链接（如 https://t.me/addstickers/... 或 https://t.me/addemoji/...）' },
          400
        );
      }
      try {
        const res = await tgCall(env, 'getStickerSet', { name: packName });
        const set = res?.result;
        const rawStickers = (set?.stickers || [])
          .slice(0, 60)
          .map(normalizeStickerObject)
          .filter(Boolean);
        const stickers = await Promise.all(
          rawStickers.map(async (st) => {
            if (!env.BOT_TOKEN) return st;
            const previewFid = st.thumbFileId || st.fileId;
            const [thumbTok, fullTok] = await Promise.all([
              previewFid ? signMediaToken(`sticker:${previewFid}`, env.BOT_TOKEN, 3600) : null,
              st.fileId && st.fileId !== previewFid
                ? signMediaToken(`sticker:${st.fileId}`, env.BOT_TOKEN, 3600)
                : null,
            ]);
            const previewUrl = thumbTok
              ? `/api/sticker/${encodeURIComponent(previewFid)}?exp=${thumbTok.exp}&sig=${thumbTok.sig}`
              : '';
            const fullPreviewUrl = fullTok
              ? `/api/sticker/${encodeURIComponent(st.fileId)}?exp=${fullTok.exp}&sig=${fullTok.sig}`
              : previewUrl;
            return { ...st, previewUrl, fullPreviewUrl };
          })
        );
        return json({
          ok: true,
          name: set?.name || packName,
          title: set?.title || packName,
          stickerType: set?.sticker_type || 'regular',
          total: set?.stickers?.length || stickers.length,
          stickers,
        });
      } catch (err) {
        return json({ ok: false, error: `拉取贴纸包失败：${err.message}` }, 400);
      }
    }

    // GET /api/admin/config
    if (path === '/api/admin/config' && method === 'GET') {
      const inboxStatus = await loadAdminInboxStatus(env);
      return json({ ok: true, config: await buildAdminConfigResponse(config, env, inboxStatus) });
    }

    // POST /api/admin/status — 1-tap scene status & auto-reply quick switch from profile card
    if (path === '/api/admin/status' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return json({ ok: false, error: '无效的状态参数' }, 400);
      }
      const profilePatch = {};
      if (typeof body.statusTone === 'string') profilePatch.statusTone = body.statusTone;
      if (typeof body.statusText === 'string') profilePatch.statusText = body.statusText;
      if (typeof body.statusSticker === 'string') profilePatch.statusSticker = body.statusSticker;

      const pmBotPatch = {};
      if (typeof body.statusAutoReplyEnabled === 'boolean') {
        pmBotPatch.statusAutoReplyEnabled = body.statusAutoReplyEnabled;
      }
      if (typeof body.statusAutoReplyText === 'string') {
        pmBotPatch.statusAutoReplyText = body.statusAutoReplyText;
      }

      const patch = {
        ...(Object.keys(profilePatch).length > 0 ? { profile: profilePatch } : {}),
        ...(Object.keys(pmBotPatch).length > 0 ? { pmBot: pmBotPatch } : {}),
      };
      if (Object.keys(patch).length > 0) {
        await savePanelConfig(env, patch);
      }
      const [latestCfg, inboxStatus] = await Promise.all([
        loadPanelConfig(env),
        loadAdminInboxStatus(env),
      ]);
      const visitStats = latestCfg.profile?.showVisitCounter
        ? await getVisitStats(env, latestCfg, new Date(), { includeLastMonth: false })
        : null;
      return json({
        ok: true,
        config: await attachSignedMusicStreamUrls(
          sanitizePublicConfig(latestCfg, env, true, url.origin, visitStats),
          env
        ),
        adminConfig: await buildAdminConfigResponse(latestCfg, env, inboxStatus),
      });
    }

    // POST /api/admin/comment — 1-tap witty comment-reply signature quick update from profile card
    if (path === '/api/admin/comment' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return json({ ok: false, error: '无效的评论签名参数' }, 400);
      }
      const commentPatch = {};
      if (typeof body.enabled === 'boolean') commentPatch.enabled = body.enabled;
      if (typeof body.name === 'string') commentPatch.name = body.name;
      if (typeof body.replyName === 'string') commentPatch.replyName = body.replyName;
      if (typeof body.meta === 'string') commentPatch.meta = body.meta;
      if (typeof body.replyMeta === 'string') commentPatch.replyMeta = body.replyMeta;
      if (typeof body.showAuthorTag === 'boolean') commentPatch.showAuthorTag = body.showAuthorTag;
      if (body.top && typeof body.top === 'object' && !Array.isArray(body.top)) {
        commentPatch.top = {
          ...(typeof body.top.text === 'string' ? { text: body.top.text } : {}),
          ...(body.top.likes !== undefined ? { likes: body.top.likes } : {}),
        };
      }
      if (body.reply && typeof body.reply === 'object' && !Array.isArray(body.reply)) {
        commentPatch.reply = {
          ...(typeof body.reply.text === 'string' ? { text: body.reply.text } : {}),
          ...(body.reply.likes !== undefined ? { likes: body.reply.likes } : {}),
        };
      }

      if (Object.keys(commentPatch).length > 0) {
        await savePanelConfig(env, { ui: { comment: commentPatch } });
      }
      const [latestCfg, inboxStatus] = await Promise.all([
        loadPanelConfig(env),
        loadAdminInboxStatus(env),
      ]);
      const visitStats = latestCfg.profile?.showVisitCounter
        ? await getVisitStats(env, latestCfg, new Date(), { includeLastMonth: false })
        : null;
      return json({
        ok: true,
        config: await attachSignedMusicStreamUrls(
          sanitizePublicConfig(latestCfg, env, true, url.origin, visitStats),
          env
        ),
        adminConfig: await buildAdminConfigResponse(latestCfg, env, inboxStatus),
      });
    }

    // PUT /api/admin/config
    if (path === '/api/admin/config' && method === 'PUT') {
      const body = await readJsonBody(request);
      if (!body || typeof body !== 'object') {
        return json({ ok: false, error: '无效的配置内容' }, 400);
      }
      const prevSurfaceSig = JSON.stringify({
        wt: config.pmBot?.welcomeText,
        sd: config.pmBot?.syncBotDescription,
        mb: config.pmBot?.showChatMenuButton,
        ck: config.community?.enableCheckin,
        bu: Boolean(env.BOT_USERNAME || config.botUsername),
      });
      // Cache @username & HTTPS siteOrigin in the same write as the owner's settings
      if (env.BOT_TOKEN && !env.BOT_USERNAME && !config.botUsername) {
        const uname = await resolveBotUsername(env, config);
        if (uname) body.botUsername = uname;
      }
      // Only fill siteOrigin when it is still unknown. Saving from a Workers Builds preview URL or the
      // workers.dev host must not replace the canonical domain (previews share production KV);
      // /setup is the explicit place that (re)sets it.
      if (/^https:\/\//i.test(url.origin) && !config.siteOrigin) {
        body.siteOrigin = url.origin;
      }
      // Never accept client-supplied Telegram fileId / fileUniqueId / sourceUrl on playlist tracks;
      // savePanelConfig restores server-owned fields by matching existing track IDs and preserves
      // any newly forwarded tracks newer than `baseAt`.
      if (body.music && typeof body.music === 'object') {
        const sanitizedMusic = {
          ...(body.music.enabled !== undefined ? { enabled: body.music.enabled } : {}),
          ...(body.music.title !== undefined ? { title: body.music.title } : {}),
        };
        if (Array.isArray(body.music.tracks)) {
          sanitizedMusic.tracks = body.music.tracks
            .filter((t) => t && typeof t === 'object')
            .map((t) => ({
              id: t.id,
              ...(t.title !== undefined ? { title: t.title } : {}),
              ...(t.performer !== undefined ? { performer: t.performer } : {}),
            }));
          const rawBaseAt = Number(body.music.baseAt);
          if (Number.isFinite(rawBaseAt) && rawBaseAt > 0) {
            sanitizedMusic.baseAt = Math.trunc(rawBaseAt);
          }
        }
        body.music = sanitizedMusic;
      }
      const saved = await savePanelConfig(env, body);
      const nextSurfaceSig = JSON.stringify({
        wt: saved.pmBot?.welcomeText,
        sd: saved.pmBot?.syncBotDescription,
        mb: saved.pmBot?.showChatMenuButton,
        ck: saved.community?.enableCheckin,
        bu: Boolean(env.BOT_USERNAME || saved.botUsername),
      });

      // Sync Telegram description, menu button & commands when Bot-surface fields changed;
      // otherwise run one-time admin slash-command menu sync & reaction Webhook upgrade.
      if (env.BOT_TOKEN && /^https:\/\//i.test(url.origin)) {
        const bgWork =
          prevSurfaceSig !== nextSurfaceSig
            ? syncTelegramBotSurface(env, url.origin, saved, { persistUsername: false }).catch(() => {})
            : Promise.all([
                ensureAdminCommandsSynced(env, saved).catch(() => {}),
                env.WEBHOOK_SECRET ? ensureWebhookReactionSubscription(env).catch(() => {}) : null,
              ]);
        if (bgWork) {
          if (ctx?.waitUntil) {
            ctx.waitUntil(bgWork);
          } else {
            await bgWork;
          }
        }
      }
      const [latestCfg, inboxStatus] = await Promise.all([
        loadPanelConfig(env),
        loadAdminInboxStatus(env),
      ]);
      const visitStats = latestCfg.profile?.showVisitCounter
        ? await getVisitStats(env, latestCfg, new Date(), { includeLastMonth: false })
        : null;
      return json({
        ok: true,
        config: await attachSignedMusicStreamUrls(
          sanitizePublicConfig(latestCfg, env, true, url.origin, visitStats),
          env
        ),
        adminConfig: await buildAdminConfigResponse(latestCfg, env, inboxStatus),
      });
    }

    // POST /api/admin/probe/test
    if (path === '/api/admin/probe/test' && method === 'POST') {
      const body = await readJsonBody(request);
      const nextUrl = body?.url !== undefined ? body.url : config.probe.url;
      const originChanged =
        Boolean(config.probe.url) &&
        Boolean(nextUrl) &&
        !isSameUrlOrigin(config.probe.url, nextUrl);
      if (originChanged && body?.apiKey === '********') {
        return json({ ok: false, error: '更换探针域名后不能沿用旧密钥，请重新填写或清空 API Key 再测试' }, 400);
      }
      const explicitKeyProvided = body?.apiKey !== undefined && body?.apiKey !== '********';
      const testProbeConfig = {
        ...config.probe,
        ...(body || {}),
        apiKey: explicitKeyProvided
          ? String(body.apiKey || '').trim()
          : originChanged
            ? ''
            : config.probe.apiKey,
        _skipEnvKeyFallback: originChanged || explicitKeyProvided,
      };
      if (!String(testProbeConfig.url || '').trim() && !testProbeConfig.demoMode) {
        return json({ ok: false, error: '请先填写探针地址再测试连接' }, 400);
      }
      const result = await fetchProbeStatus(env, testProbeConfig, {
        forceRefresh: true,
        skipCacheWrite: true,
        includeSlots: false,
      });
      return json({ ok: !result.error, ...result }, result.error ? 400 : 200);
    }

    // POST /api/admin/probe/alert-test — send a test probe alert via the active inbox mode (3/min)
    if (path === '/api/admin/probe/alert-test' && method === 'POST') {
      const uid = String(auth.user?.id || 'admin');
      if (!(await checkRateLimit(env, `rl:alert_test:${uid}`, 3, 60))) {
        return json({ ok: false, error: '发送过于频繁，每分钟最多测试 3 次' }, 429);
      }
      const result = await sendTestProbeAlert(env, url.origin, config);
      return json(result, result.ok ? 200 : 400);
    }

    // GET /api/admin/quota — admin-only lazy-loaded API quota & balance snapshot (10m KV cache, 24h stale fallback)
    if (path === '/api/admin/quota' && method === 'GET') {
      const forceRefresh = url.searchParams.get('force') === '1';
      if (forceRefresh) {
        const uid = String(auth.user?.id || 'admin');
        if (!(await checkRateLimit(env, `rl:quota_refresh:${uid}`, 6, 60))) {
          return json({ ok: false, error: '刷新过于频繁，请稍后再试（每分钟最多 6 次）' }, 429);
        }
      }
      const snapshot = await fetchQuotaSnapshot(env, config.quota, { forceRefresh });
      return json(snapshot, 200);
    }

    // POST /api/admin/quota/test — admin-only single-item connection test (no cache write, origin-bound)
    if (path === '/api/admin/quota/test' && method === 'POST') {
      const uid = String(auth.user?.id || 'admin');
      if (!(await checkRateLimit(env, `rl:quota_test:${uid}`, 10, 60))) {
        return json({ ok: false, error: '测试过于频繁，请稍后再试' }, 429);
      }
      const body = await readJsonBody(request);
      const result = await testSingleQuotaItem(env, config.quota, body);
      return json(result, result.ok ? 200 : 400);
    }

    // GET /api/admin/update/check — Scheme A: check latest GitHub release (KV-cached 6h)
    if (path === '/api/admin/update/check' && method === 'GET') {
      const forceRefresh = url.searchParams.get('force') === '1';
      const result = await checkLatestRelease(env, { forceRefresh });
      return json(result, result.ok ? 200 : 502);
    }

    // POST /api/admin/update/sync — Scheme B (Optional): sync owner's Fork with upstream via GitHub API
    if (path === '/api/admin/update/sync' && method === 'POST') {
      const body = await readJsonBody(request);
      const rawBodyToken = body?.githubToken;
      const resolvedToken =
        rawBodyToken === '********' || rawBodyToken === undefined
          ? config.updater?.githubToken || env.GITHUB_UPDATE_TOKEN || ''
          : String(rawBodyToken || '').trim() || env.GITHUB_UPDATE_TOKEN || '';
      const syncConfig = {
        ...config.updater,
        ...(body || {}),
        githubToken: resolvedToken,
      };
      const result = await syncForkWithUpstream(env, syncConfig);
      return json(result, result.status || (result.ok ? 200 : 400));
    }

    // GET /api/admin/storage — D1 / KV active storage mode & visitor migration progress
    if (path === '/api/admin/storage' && method === 'GET') {
      const status = await getStorageStatus(env);
      return json(status, 200);
    }

    // POST /api/admin/storage/migrate — migrate one small batch of visitors from KV to D1
    if (path === '/api/admin/storage/migrate' && method === 'POST') {
      const body = await readJsonBody(request);
      const batchSize = body?.batchSize !== undefined ? Number(body.batchSize) : undefined;
      const result = await migrateVisitorsBatch(env, { batchSize });
      return json(result, result.ok ? 200 : 400);
    }
  }

  return json({ ok: false, error: 'Not Found' }, 404);
}
