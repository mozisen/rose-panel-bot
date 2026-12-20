// Cloudflare Turnstile strict verification page (/verify) & server-side siteverify (/verify-submit)

import { escapeHtml } from './telegram.js';

export function renderTurnstileVerifyPage(siteKey, verifyId) {
  const safeKey = escapeHtml(siteKey || '');
  const safeVid = escapeHtml(verifyId || '');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>人机安全验证 · RosePanel</title>
  <script src="https://telegram.org/js/telegram-web-app.js" async></script>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer onerror="window.__tsLoadFailed = true"></script>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: #faf4f5;
      color: #1e1619;
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #141012; color: #f7eef1; }
      .card { background: #1f181b !important; border-color: rgba(255,224,235,0.08) !important; }
      .sub { color: #b9a6ae !important; }
    }
    .card {
      width: 100%;
      max-width: 380px;
      background: #ffffff;
      border-radius: 24px;
      border: 1px solid rgba(163, 41, 82, 0.1);
      box-shadow: 0 10px 32px rgba(140, 38, 72, 0.08);
      padding: 26px 22px;
      text-align: center;
    }
    .icon { font-size: 38px; margin-bottom: 10px; }
    h1 { margin: 0 0 8px; font-size: 19px; font-weight: 700; }
    .sub { margin: 0 0 20px; font-size: 13px; color: #6f5f66; line-height: 1.5; }
    .widget-wrap { display: flex; justify-content: center; min-height: 70px; margin-bottom: 16px; }
    .status {
      font-size: 13px;
      font-weight: 600;
      min-height: 22px;
      color: #a32952;
    }
    .status.ok { color: #16935d; }
    .status.err { color: #d43448; }
    .fallback { display: none; margin-top: 14px; }
    .fallback.show { display: block; }
    .fallback-btn {
      width: 100%;
      border: 0;
      border-radius: 14px;
      padding: 12px 14px;
      font-size: 14px;
      font-weight: 700;
      color: #fff;
      background: #a32952;
      cursor: pointer;
    }
    .fallback-btn:disabled { opacity: 0.6; cursor: default; }
    .fallback-tip { margin: 8px 0 0; font-size: 12px; color: #8a7880; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">🛡️</div>
    <h1>Cloudflare 人机安全验证</h1>
    <p class="sub">请完成下方人机核验，通过后您的私聊消息将自动送达，30 天内无需重复验证。</p>
    <div class="widget-wrap">
      <div class="cf-turnstile" data-sitekey="${safeKey}" data-callback="onTurnstileSuccess" data-error-callback="onTurnstileError"></div>
    </div>
    <div id="status" class="status">正在加载安全验证组件…</div>
    <div id="fallback" class="fallback">
      <button id="fallback-btn" class="fallback-btn" type="button">〰️ 改用拖拽验证</button>
      <p class="fallback-tip">Cloudflare 验证加载不出来？可改用曲线拖拽完成验证，效果相同。</p>
    </div>
  </div>
  <script>
    function getTg() { return (window.Telegram && window.Telegram.WebApp) || null; }
    function initTg() {
      const tg = getTg();
      if (tg) { try { tg.ready(); tg.expand(); } catch {} }
    }
    function getInitData() {
      const tg = getTg();
      if (tg && typeof tg.initData === 'string' && tg.initData) return tg.initData;
      try {
        const hash = (window.location.hash || '').replace(/^#/, '');
        return new URLSearchParams(hash).get('tgWebAppData') || '';
      } catch {
        return '';
      }
    }
    initTg();
    window.addEventListener('load', initTg);
    const statusEl = document.getElementById('status');
    const fallbackEl = document.getElementById('fallback');
    const fallbackBtn = document.getElementById('fallback-btn');
    let solved = false;
    let lastErrorCode = '';
    function showFallback() {
      if (!solved) fallbackEl.className = 'fallback show';
    }
    window.onTurnstileError = function(code) {
      lastErrorCode = String(code || '');
      statusEl.className = 'status err';
      statusEl.textContent = '验证组件加载失败' + (lastErrorCode ? '（' + lastErrorCode + '）' : '') + '，可改用下方拖拽验证。';
      showFallback();
      return true;
    };
    // Script blocked entirely (no error-callback fires) or widget stuck: offer fallback after a short wait
    setTimeout(function() {
      if (window.__tsLoadFailed || !window.turnstile) {
        lastErrorCode = lastErrorCode || 'script_load';
        statusEl.className = 'status err';
        statusEl.textContent = '验证组件加载失败，可改用下方拖拽验证。';
      }
      showFallback();
    }, 8000);
    fallbackBtn.addEventListener('click', async function() {
      fallbackBtn.disabled = true;
      statusEl.className = 'status';
      statusEl.textContent = '正在切换到拖拽验证…';
      try {
        const res = await fetch('/verify-fallback', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Init-Data': getInitData(),
          },
          body: JSON.stringify({ verifyId: '${safeVid}', errorCode: lastErrorCode })
        });
        const data = await res.json().catch(function() { return {}; });
        if (res.ok && data.ok) {
          window.location.replace('/verify?vid=' + encodeURIComponent('${safeVid}') + (window.location.hash || ''));
          return;
        }
        statusEl.className = 'status err';
        statusEl.textContent = '❌ ' + (data.error || '切换失败，请回到私聊重试');
      } catch (e) {
        statusEl.className = 'status err';
        statusEl.textContent = '❌ 网络异常，请稍后再试';
      }
      fallbackBtn.disabled = false;
    });
    window.onTurnstileSuccess = async function(token) {
      solved = true;
      fallbackEl.className = 'fallback';
      statusEl.className = 'status';
      statusEl.textContent = '正在核验，请稍候…';
      try {
        const res = await fetch('/verify-submit', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Telegram-Init-Data': getInitData(),
          },
          body: JSON.stringify({ verifyId: '${safeVid}', token })
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          statusEl.className = 'status ok';
          statusEl.textContent = '✅ 验证通过！消息已自动送达，正在返回聊天…';
          setTimeout(() => { const tg = getTg(); if (tg && tg.close) tg.close(); }, 1100);
        } else {
          statusEl.className = 'status err';
          statusEl.textContent = '❌ ' + (data.error || '验证失败，请刷新重试');
        }
      } catch (e) {
        statusEl.className = 'status err';
        statusEl.textContent = '❌ 网络异常，请稍后再试';
      }
    };
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function verifyTurnstileToken(secret, token, remoteIp = '') {
  if (!secret || !token) return { success: false, error: 'Missing Turnstile credentials or token' };
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (remoteIp) body.set('remoteip', remoteIp);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({ success: false }));
  return {
    success: Boolean(data?.success),
    errorCodes: data?.['error-codes'] || [],
  };
}
