// Main Cloudflare Worker Entrypoint for RosePanel Bot

import { BRAND_NAME } from '../../web/src/lib/brand.js';
import { normalizeLanguage } from '../../web/src/lib/language.js';
import { getThemePresetMeta, normalizeDockStyle, normalizeThemePreset } from '../../web/src/lib/themes.js';
import { runProbeAlerts } from './alerts.js';
import { handleApiRequest } from './api.js';
import { parseAdminIds, verifyTelegramInitData } from './auth.js';
import {
  WEBHOOK_UPDATES_REV,
  WEBHOOK_UPDATES_REV_KEY,
  claimVerifyOnce,
  completeTurnstileVerification,
  completeWebAppVerification,
  handleCurveVerifyFailure,
  handleTelegramUpdate,
  syncTelegramBotSurface,
} from './bot.js';
import { loadPanelConfig, resolveSupergroupId, safeGetJSON, safePutJSON, savePanelConfig } from './config.js';
import {
  CURVE_MAX_REFRESHES,
  generateCurveChallenge,
  renderCurveVerifyPage,
  validateCurveSubmission,
} from './curveCaptcha.js';
import { serveEmbeddedAsset } from './embedded-assets.js';
import { cleanupExpiredMaps, shouldRunDailyCleanup } from './store/index.js';
import { WEBHOOK_ALLOWED_UPDATES, escapeHtml, tgCall } from './telegram.js';
import { renderTurnstileVerifyPage, verifyTurnstileToken } from './turnstile.js';

export { WEBHOOK_ALLOWED_UPDATES };

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function handleSetup(request, env, url) {
  if (!env.WEBHOOK_SECRET) {
    return jsonResponse(
      { ok: false, error: 'WEBHOOK_SECRET is not configured. Add it as a Secret first, then open /setup?secret=YOUR_WEBHOOK_SECRET' },
      500
    );
  }
  const provided = url.searchParams.get('secret') || '';
  if (!timingSafeEqualStr(provided, env.WEBHOOK_SECRET)) {
    return jsonResponse({ ok: false, error: 'Invalid setup secret. Pass ?secret=YOUR_WEBHOOK_SECRET' }, 403);
  }

  if (!env.BOT_TOKEN) {
    return jsonResponse({ ok: false, error: 'BOT_TOKEN secret is not configured' }, 500);
  }

  const origin = url.origin;
  const webhookUrl = `${origin}/webhook`;
  const config = await loadPanelConfig(env);

  const results = {};

  // 1. Register Webhook (with secret_token header validation, edited_message guard & message_reaction sync)
  const webhookPayload = {
    url: webhookUrl,
    allowed_updates: WEBHOOK_ALLOWED_UPDATES,
  };
  if (env.WEBHOOK_SECRET) {
    webhookPayload.secret_token = env.WEBHOOK_SECRET;
  }
  results.setWebhook = await tgCall(env, 'setWebhook', webhookPayload);
  if (env.TOPIC_MAP) {
    await env.TOPIC_MAP.put(WEBHOOK_UPDATES_REV_KEY, WEBHOOK_UPDATES_REV).catch(() => {});
  }

  // 2. Sync commands, pre-Start description, cached @username & bottom-left menu button
  if (/^https:\/\//i.test(origin) && config.siteOrigin !== origin && env.TOPIC_MAP) {
    await savePanelConfig(env, { siteOrigin: origin }).catch(() => {});
  }
  const synced = await syncTelegramBotSurface(env, origin, config);
  Object.assign(results, synced.results || {});

  return jsonResponse({
    ok: true,
    webhookUrl,
    miniAppUrl: `${origin}/`,
    results,
  });
}

function serializeSafeInlineJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function resolveOgImageUrl(config, requestOrigin = '') {
  const profile = config?.profile || {};
  const avatarMode = profile.avatarMode || (profile.avatarUrl ? 'custom' : 'bot');
  if (avatarMode === 'custom') {
    const raw = String(profile.avatarUrl || '').trim();
    return /^https:\/\/[^\s"'<>]+$/i.test(raw) ? raw : '';
  }
  const cleanOrigin = String(requestOrigin || '').trim().replace(/\/+$/, '');
  if (!cleanOrigin) return '';
  // Both 'owner' and 'bot' modes use the existing privacy-safe /api/avatar/owner proxy,
  // which strictly follows server-stored config.profile.avatarMode without leaking owner UID.
  return `${cleanOrigin}/api/avatar/owner`;
}

async function injectSplashIntoHtml(response, env, requestOrigin = '') {
  const ct = response.headers.get('content-type') || '';
  if (!ct.includes('text/html') || !response.ok) return response;
  try {
    const config = await loadPanelConfig(env);
    const displayName = String(config.profile?.displayName || '').trim() || BRAND_NAME;
    const rawTagline = String(config.profile?.tagline || '').replace(/\s+/g, ' ').trim();
    const taglineChars = Array.from(rawTagline);
    const description = taglineChars.length > 160 ? `${taglineChars.slice(0, 159).join('')}…` : rawTagline;
    const ogImage = resolveOgImageUrl(config, requestOrigin);

    const themePreset = normalizeThemePreset(config.ui?.themePreset);
    const dockStyle = normalizeDockStyle(config.ui?.dockStyle);
    const language = normalizeLanguage(config.ui?.language);
    const themeMeta = getThemePresetMeta(themePreset);

    const splashPayload = {
      displayName,
      style: config.profile?.splash?.style || 'emblem',
      text: config.profile?.splash?.text || '正在打开个人面板…',
      emoji: config.profile?.splash?.emoji || '🌹',
      themePreset,
      dockStyle,
      language,
      emblem: {
        type: config.profile?.emblem?.type || 'builtin',
        variant: config.profile?.emblem?.variant || 'owner',
        fileId: config.profile?.emblem?.fileId || '',
        format: config.profile?.emblem?.format || 'webp',
        url: config.profile?.emblem?.url || '',
      },
    };

    const titleText = displayName === BRAND_NAME ? BRAND_NAME : `${displayName} · ${BRAND_NAME}`;
    const titleTag = `<title>${escapeHtml(titleText)}</title>`;
    const ogTags = [
      `<meta property="og:site_name" content="${escapeHtml(BRAND_NAME)}" />`,
      `<meta property="og:type" content="profile" />`,
      `<meta property="og:title" content="${escapeHtml(displayName)}" />`,
      ...(description ? [`<meta property="og:description" content="${escapeHtml(description)}" />`] : []),
      ...(ogImage ? [`<meta property="og:image" content="${escapeHtml(ogImage)}" />`] : []),
      `<meta name="twitter:card" content="summary" />`,
    ].join('\n    ');

    const html = await response.text();
    let injected = html;
    if (/<meta\s+name="theme-color"\s+content="[^"]*"\s*\/?>/i.test(injected)) {
      injected = injected.replace(
        /<meta\s+name="theme-color"\s+content="[^"]*"\s*\/?>/i,
        () =>
          `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${themeMeta.lightBg}" />\n    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="${themeMeta.darkBg}" />`
      );
    }
    if (/<title>[\s\S]*?<\/title>/i.test(injected)) {
      injected = injected.replace(/<title>[\s\S]*?<\/title>/i, () => titleTag);
    } else if (injected.includes('</head>')) {
      injected = injected.replace('</head>', () => `    ${titleTag}\n  </head>`);
    }

    const headBlock = `    ${ogTags}\n    <script>window.__ROSE_SPLASH__=${serializeSafeInlineJson(splashPayload)};document.documentElement.setAttribute('data-palette',${JSON.stringify(themePreset)});document.documentElement.setAttribute('data-dock',${JSON.stringify(dockStyle)});</script>\n  </head>`;
    if (injected.includes('</head>')) {
      injected = injected.replace('</head>', () => headBlock);
    }

    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-cache');
    headers.delete('content-length');
    return new Response(injected, { status: response.status, headers });
  } catch {
    return response;
  }
}

async function verifyWebAppCaller(request, env, state) {
  if (!env?.BOT_TOKEN) return { ok: true };
  const initData = request.headers.get('X-Telegram-Init-Data') || '';
  if (!initData) {
    return { ok: false, status: 401, error: '请从 Telegram 对话内点击验证按钮打开此页面' };
  }
  const auth = await verifyTelegramInitData(initData, env.BOT_TOKEN, 3600);
  if (!auth.ok || !auth.user?.id) {
    return { ok: false, status: 401, error: 'Telegram 身份校验失败，请重新点击验证按钮' };
  }
  if (String(auth.user.id) !== String(state.userId)) {
    return { ok: false, status: 403, error: '仅限本人完成本次验证' };
  }
  return { ok: true, user: auth.user };
}

function renderVerifyNoticePage(title, message, status = 410) {
  const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(title)}</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:#faf4f5;color:#1e1619;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif}.card{max-width:340px;width:100%;background:#fff;border-radius:22px;padding:24px 20px;text-align:center;border:1px solid rgba(163,41,82,.12);box-shadow:0 10px 28px rgba(140,38,72,.08)}h1{margin:0 0 8px;font-size:18px}p{margin:0;font-size:13px;color:#6f5f66;line-height:1.55}</style></head><body><div class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></div></body></html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Health check endpoint
    if (url.pathname === '/health') {
      const supergroupId = await resolveSupergroupId(env);
      return jsonResponse({
        ok: true,
        service: 'rose-panel-bot',
        hasToken: Boolean(env.BOT_TOKEN),
        hasKv: Boolean(env.TOPIC_MAP),
        hasD1: Boolean(env.DB),
        hasSupergroup: Boolean(supergroupId),
      });
    }

    // One-click Webhook & Menu Button setup
    if (url.pathname === '/setup') {
      try {
        return await handleSetup(request, env, url);
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 500);
      }
    }

    // Strict WebApp verification page: Self-Hosted Broken-Curve Drag (`curve_drag`) OR Cloudflare Turnstile
    if (url.pathname === '/verify' && request.method === 'GET') {
      const vid = url.searchParams.get('vid') || '';
      if (!vid) {
        return renderVerifyNoticePage('验证链接无效', '缺少验证参数，请回到私聊重新发送消息触发验证。', 400);
      }
      const state = await safeGetJSON(env.TOPIC_MAP, `chal:${vid}`, null);
      if (!state) {
        return renderVerifyNoticePage('验证链接已过期', '请回到私聊重新发送消息，或点 /start 触发新验证。', 410);
      }

      if (state.mode === 'curve_drag') {
        const existingCurve = await safeGetJSON(env.TOPIC_MAP, `curve:${vid}`, null);
        const baseRefreshes = existingCurve
          ? Number(existingCurve.refreshCount || 0)
          : Number(state.refreshCount || 0);
        const currentReopens = existingCurve ? Number(existingCurve.reopenCount || 0) : 0;
        const isReopen = Boolean(existingCurve);
        if (isReopen && currentReopens >= CURVE_MAX_REFRESHES) {
          return renderVerifyNoticePage('打开次数已达上限', '请回到私聊稍后再试，或发送 /start 重新触发验证。', 429);
        }
        const config = await loadPanelConfig(env);
        const maxFails = Math.max(1, Number(config.pmBot.maxVerifyFailures || 2));
        const nextReopens = isReopen ? currentReopens + 1 : 0;
        const generated = await generateCurveChallenge();
        // Store puzzle secret & refresh counters in dedicated `curve:<vid>` key so page loads
        // and refreshes NEVER rewrite `chal:<vid>` or race with failure increments.
        await safePutJSON(
          env.TOPIC_MAP,
          `curve:${vid}`,
          { secret: generated.secret, refreshCount: baseRefreshes, reopenCount: nextReopens },
          { expirationTtl: 300 }
        );
        if (state.userId) {
          await env.TOPIC_MAP.put(`user_challenge:${state.userId}`, vid, { expirationTtl: 300 }).catch(() => {});
        }
        return renderCurveVerifyPage({
          verifyId: vid,
          puzzle: generated.client,
          attemptsLeft: Math.max(1, maxFails - (Number(state.failures) || 0)),
          refreshesLeft: Math.max(0, CURVE_MAX_REFRESHES - baseRefreshes),
          verifiedDays: Math.max(1, Number(config.pmBot.verifiedDays || 30)),
          escalated: Boolean(state.escalated),
        });
      }

      if (state.mode !== 'turnstile' || !env.TURNSTILE_SITE_KEY) {
        return renderVerifyNoticePage('Turnstile 未配置', 'Turnstile verification is not configured or link expired.', 400);
      }
      return renderTurnstileVerifyPage(env.TURNSTILE_SITE_KEY, vid);
    }

    // Refresh curve puzzle (writes ONLY `curve:<vid>`, rotates nonce without touching `chal:<vid>` or failures)
    if (url.pathname === '/verify-refresh' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: '无效请求' }, 400);
      }
      const vid = String(body?.verifyId || '');
      if (!vid) {
        return jsonResponse({ ok: false, error: '验证参数缺失' }, 400);
      }
      const state = await safeGetJSON(env.TOPIC_MAP, `chal:${vid}`, null);
      if (!state || state.mode !== 'curve_drag') {
        return jsonResponse({ ok: false, error: '验证会话已过期，请回到私聊重试' }, 410);
      }
      const caller = await verifyWebAppCaller(request, env, state);
      if (!caller.ok) {
        return jsonResponse({ ok: false, error: caller.error }, caller.status);
      }
      const curveState = await safeGetJSON(env.TOPIC_MAP, `curve:${vid}`, null);
      const currentRefreshes = curveState
        ? Number(curveState.refreshCount || 0)
        : Number(state.refreshCount || 0);
      if (currentRefreshes >= CURVE_MAX_REFRESHES) {
        return jsonResponse({ ok: false, error: '已达换题次数上限，请完成当前曲线验证' }, 429);
      }
      const generated = await generateCurveChallenge();
      const nextRefreshes = currentRefreshes + 1;
      await safePutJSON(
        env.TOPIC_MAP,
        `curve:${vid}`,
        {
          secret: generated.secret,
          refreshCount: nextRefreshes,
          reopenCount: Number(curveState?.reopenCount || 0),
        },
        { expirationTtl: 300 }
      );
      if (state.userId) {
        await env.TOPIC_MAP.put(`user_challenge:${state.userId}`, vid, { expirationTtl: 300 }).catch(() => {});
      }
      return jsonResponse({
        ok: true,
        puzzle: generated.client,
        refreshesLeft: Math.max(0, CURVE_MAX_REFRESHES - nextRefreshes),
      });
    }

    // One-way fallback: Turnstile widget failed to load (network / region / invalid site key)
    // -> switch the SAME challenge to self-hosted curve_drag. Failures, pending messages and
    // escalation flag are preserved, so this can never be used to reset or skip verification.
    if (url.pathname === '/verify-fallback' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: '无效请求' }, 400);
      }
      const vid = String(body?.verifyId || '');
      if (!vid) {
        return jsonResponse({ ok: false, error: '验证参数缺失' }, 400);
      }
      const state = await safeGetJSON(env.TOPIC_MAP, `chal:${vid}`, null);
      if (!state) {
        return jsonResponse({ ok: false, error: '验证会话已过期，请回到私聊重新发送消息' }, 410);
      }
      const caller = await verifyWebAppCaller(request, env, state);
      if (!caller.ok) {
        return jsonResponse({ ok: false, error: caller.error }, caller.status);
      }
      if (state.mode === 'curve_drag') {
        return jsonResponse({ ok: true, mode: 'curve_drag' });
      }
      if (state.mode !== 'turnstile') {
        return jsonResponse({ ok: false, error: '当前验证模式不支持切换' }, 400);
      }
      const errorCode = String(body?.errorCode || '').replace(/[^\w.-]/g, '').slice(0, 32);
      await safePutJSON(
        env.TOPIC_MAP,
        `chal:${vid}`,
        { ...state, mode: 'curve_drag', turnstileFallback: errorCode || 'unknown' },
        { expirationTtl: 300 }
      );
      if (state.userId) {
        await env.TOPIC_MAP.put(`user_challenge:${state.userId}`, vid, { expirationTtl: 300 }).catch(() => {});
      }
      return jsonResponse({ ok: true, mode: 'curve_drag' });
    }

    // Strict WebApp verification submit (Curve Drag OR Cloudflare Turnstile)
    if (url.pathname === '/verify-submit' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: '无效请求' }, 400);
      }
      const vid = String(body?.verifyId || '');
      if (!vid) {
        return jsonResponse({ ok: false, error: '验证参数缺失' }, 400);
      }
      const state = await safeGetJSON(env.TOPIC_MAP, `chal:${vid}`, null);
      if (!state) {
        return jsonResponse({ ok: false, error: '验证会话已过期，请回到私聊重新发送消息' }, 410);
      }

      const caller = await verifyWebAppCaller(request, env, state);
      if (!caller.ok) {
        return jsonResponse({ ok: false, error: caller.error }, caller.status);
      }

      // Self-hosted broken-curve drag-to-connect verification
      if (state.mode === 'curve_drag') {
        const curveState = await safeGetJSON(env.TOPIC_MAP, `curve:${vid}`, null);
        const secret = curveState?.secret || null;
        const puzzleNonce = String(body?.puzzleNonce || '');
        const expectedNonce = String(secret?.nonce || '');
        if (!puzzleNonce || !expectedNonce || !timingSafeEqualStr(puzzleNonce, expectedNonce)) {
          return jsonResponse({ ok: false, error: '题目已刷新，请使用当前曲线重新拖动' }, 409);
        }
        const nonceClaimed = await claimVerifyOnce(env, `vclaim:nonce:${puzzleNonce}`, 600);
        if (!nonceClaimed) {
          return jsonResponse({ ok: false, error: '该题目已核验过，请等待新曲线刷新' }, 409);
        }

        const check = validateCurveSubmission(secret, body);
        if (!check.ok) {
          const config = await loadPanelConfig(env);
          const failRes = await handleCurveVerifyFailure(env, vid, state, curveState, config, check.error);
          return jsonResponse({ ok: false, ...failRes }, 403);
        }

        const result = await completeWebAppVerification(env, url.origin, vid, { method: 'curve_drag' });
        if (!result.ok) {
          return jsonResponse({ ok: false, error: result.error || '验证会话已过期' }, 410);
        }
        return jsonResponse({ ok: true });
      }

      // Cloudflare Turnstile server-side token verification (strictly require mode === 'turnstile')
      if (state.mode !== 'turnstile') {
        return jsonResponse({ ok: false, error: '当前验证模式不匹配，请回到私聊重新验证' }, 400);
      }
      const token = String(body?.token || '');
      if (!token || !env.TURNSTILE_SECRET) {
        return jsonResponse({ ok: false, error: '验证参数缺失' }, 400);
      }
      const remoteIp = request.headers.get('CF-Connecting-IP') || '';
      const check = await verifyTurnstileToken(env.TURNSTILE_SECRET, token, remoteIp);
      if (!check.success) {
        return jsonResponse({ ok: false, error: 'Cloudflare 人机核验未通过，请重试' }, 403);
      }
      const result = await completeTurnstileVerification(env, url.origin, vid);
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error || '验证会话已过期' }, 410);
      }
      return jsonResponse({ ok: true });
    }

    // Telegram Bot Webhook: supports BOTH `/webhook` and legacy root `POST /`
    // for zero-downtime upgrade from telegram_private_chatbot.
    if ((url.pathname === '/webhook' || url.pathname === '/') && request.method === 'POST') {
      // Always verify the secret token on BOTH paths so legacy root `POST /`
      // can never be abused as an unauthenticated side door for forged updates.
      if (env.WEBHOOK_SECRET) {
        const tokenHeader = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
        if (!timingSafeEqualStr(tokenHeader, env.WEBHOOK_SECRET)) {
          return new Response('Unauthorized', { status: 401 });
        }
      }

      let update;
      try {
        update = await request.json();
      } catch {
        return new Response('Bad Request', { status: 400 });
      }

      if (!update || typeof update !== 'object') {
        return new Response('OK', { status: 200 });
      }

      const work = handleTelegramUpdate(update, env, url.origin).catch((err) => {
        console.error('Webhook handling error:', err);
      });
      if (ctx?.waitUntil) {
        ctx.waitUntil(work);
      } else {
        await work;
      }
      return new Response('OK', { status: 200 });
    }

    // Mini App API routes
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApiRequest(request, env, url, ctx);
      } catch (err) {
        console.error('API error:', err);
        return jsonResponse({ ok: false, error: err.message || 'Internal Server Error' }, 500);
      }
    }

    // Static Mini App frontend served via Cloudflare Workers Assets binding
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return injectSplashIntoHtml(assetRes, env, url.origin);
      }
      return assetRes;
    }

    // Fallback: embedded static assets (used for single-module Cloudflare API uploads)
    const embedded = serveEmbeddedAsset(url.pathname);
    if (embedded) {
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return injectSplashIntoHtml(embedded, env, url.origin);
      }
      return embedded;
    }

    return new Response('Not Found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    const scheduledTime = event?.scheduledTime ?? Date.now();
    const tasks = [
      runProbeAlerts(env, scheduledTime).catch((err) => {
        console.error('Probe alerts cron error:', err);
      }),
    ];
    if (env?.DB && shouldRunDailyCleanup(scheduledTime)) {
      tasks.push(
        (async () => {
          const cfg = env.TOPIC_MAP ? await loadPanelConfig(env).catch(() => null) : null;
          const retentionDays = Number(cfg?.pmBot?.chatRetentionDays || 0);
          return cleanupExpiredMaps(env, scheduledTime, { retentionDays });
        })().catch((err) => {
          console.error('D1 daily cleanup cron error:', err);
        })
      );
    }
    const work = Promise.all(tasks);
    if (ctx?.waitUntil) {
      ctx.waitUntil(work);
    } else {
      await work;
    }
  },
};
