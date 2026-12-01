import { describe, expect, it } from 'vitest';
import { loadPanelConfig, sanitizeAdminConfig, sanitizePublicConfig, savePanelConfig } from '../src/worker/config.js';
import worker from '../src/worker/index.js';
import { fetchProbeStatus } from '../src/worker/komari.js';
import {
  fetchQuotaSnapshot,
  isValidSecretEnvName,
  loadQuotaKeys,
  normalizeQuotaConfig,
  validateQuotaBaseUrl,
} from '../src/worker/quota.js';

function createMemoryKV() {
  const store = new Map();
  return {
    store,
    async get(key, opts) {
      if (!store.has(key)) return null;
      const raw = store.get(key);
      const wantJson = opts === 'json' || (opts && typeof opts === 'object' && opts.type === 'json');
      return wantJson ? JSON.parse(raw) : raw;
    },
    async put(key, val) {
      store.set(key, String(val));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

async function signInitData(user, botToken, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams();
  params.set('auth_date', String(authDate));
  params.set('user', JSON.stringify(user));
  const entries = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const checkString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const enc = new TextEncoder();
  const secretKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretBytes = await crypto.subtle.sign('HMAC', secretKey, enc.encode(botToken));
  const dataKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', dataKey, enc.encode(checkString));
  const hash = [...new Uint8Array(sigBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  params.set('hash', hash);
  return params.toString();
}

function makeEnv(extra = {}) {
  const kv = createMemoryKV();
  return {
    kv,
    env: {
      BOT_TOKEN: '123456:TEST_BOT_TOKEN_SECRET',
      ADMIN_IDS: '999',
      BOT_USERNAME: 'rose_test_bot',
      TOPIC_MAP: kv,
      ...extra,
    },
  };
}

describe('PR-A: Probe security hardening (env secret isolation, origin-bound mask, cross-origin redirect)', () => {
  it('never writes env.PROBE_API_KEY in plaintext into KV when saving Settings, yet uses it at runtime', async () => {
    const { env, kv } = makeEnv({ PROBE_API_KEY: 'super-secret-env-probe-key' });
    await savePanelConfig(env, {
      probe: {
        provider: 'komari',
        url: 'https://status.rose.test',
        apiKey: '********',
      },
    });

    const rawKv = JSON.parse(await kv.get('config:panel'));
    expect(rawKv.probe.apiKey).toBe('');

    const loaded = await loadPanelConfig(env);
    expect(loaded.probe.apiKey).toBe('');
    const adminView = sanitizeAdminConfig(loaded, env);
    expect(adminView.probe.hasApiKey).toBe(true);
    expect(adminView.probe.keyFromEnv).toBe(true);
    expect(adminView.probe.apiKey).toBe('********');

    let seenAuth = '';
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      seenAuth = opts?.headers?.Authorization || '';
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    try {
      await fetchProbeStatus(env, loaded.probe, { forceRefresh: true, skipCacheWrite: true, includeSlots: false });
      expect(seenAuth).toBe('Bearer super-secret-env-probe-key');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('wipes stored probe.apiKey when probe URL origin changes with masked placeholder, and rejects /api/admin/probe/test', async () => {
    const { env, kv } = makeEnv();
    await savePanelConfig(env, {
      probe: {
        provider: 'komari',
        url: 'https://probe-a.example.com',
        apiKey: 'secret-probe-a',
      },
    });

    // Testing against a different origin with masked placeholder must be rejected (400)
    const adminInit = await signInitData({ id: 999, first_name: 'Rose' }, env.BOT_TOKEN);
    const testRes = await worker.fetch(
      new Request('https://panel.test/api/admin/probe/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Telegram-Init-Data': adminInit,
        },
        body: JSON.stringify({
          provider: 'komari',
          url: 'https://attacker.example.net',
          apiKey: '********',
        }),
      }),
      env
    );
    expect(testRes.status).toBe(400);

    // Saving a different origin with masked placeholder must clear the stored key
    await savePanelConfig(env, {
      probe: {
        provider: 'komari',
        url: 'https://probe-b.example.org',
        apiKey: '********',
      },
    });
    const rawKv = JSON.parse(await kv.get('config:panel'));
    expect(rawKv.probe.apiKey).toBe('');
  });

  it('strips Authorization and Cookie headers when probe fetch follows a cross-origin redirect', async () => {
    const { env } = makeEnv();
    const seenHeadersByHost = {};
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      const parsed = new URL(url);
      seenHeadersByHost[parsed.host] = opts?.headers || {};
      if (parsed.host === 'origin-a.example.com') {
        return new Response('', {
          status: 302,
          headers: { Location: 'https://other-host.example.net/api/nodes' },
        });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    try {
      await fetchProbeStatus(
        env,
        {
          provider: 'json',
          url: 'https://origin-a.example.com/status.json',
          apiKey: 'secret-token-123',
        },
        { forceRefresh: true, skipCacheWrite: true, includeSlots: false }
      );
      expect(seenHeadersByHost['origin-a.example.com']?.Authorization).toBe('Bearer secret-token-123');
      expect(seenHeadersByHost['other-host.example.net']?.Authorization).toBeUndefined();
      expect(seenHeadersByHost['other-host.example.net']?.Cookie).toBeUndefined();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('PR-B: Admin-only API Quota registry, key isolation, SSRF guards & stale cache fallback', () => {
  it('validates SSRF rules and QUOTA_KEY_* secret env naming strictly', () => {
    expect(validateQuotaBaseUrl('https://api.my-gateway.com/v1')).toBe('https://api.my-gateway.com');
    expect(validateQuotaBaseUrl('http://api.my-gateway.com')).toBe('');
    expect(validateQuotaBaseUrl('https://user:pass@api.my-gateway.com')).toBe('');
    expect(validateQuotaBaseUrl('https://127.0.0.1:3000')).toBe('');
    expect(validateQuotaBaseUrl('https://[::1]/api')).toBe('');
    expect(validateQuotaBaseUrl('https://localhost/api')).toBe('');
    expect(validateQuotaBaseUrl('https://new-api/api')).toBe('');
    expect(validateQuotaBaseUrl('https://service.internal')).toBe('');

    expect(isValidSecretEnvName('QUOTA_KEY_FISH')).toBe(true);
    expect(isValidSecretEnvName('QUOTA_KEY_DEEPSEEK_1')).toBe(true);
    expect(isValidSecretEnvName('BOT_TOKEN')).toBe(false);
    expect(isValidSecretEnvName('WEBHOOK_SECRET')).toBe(false);
    expect(isValidSecretEnvName('QUOTA_KEY_lower')).toBe(false);

    const normalized = normalizeQuotaConfig({
      enabled: true,
      placement: 'sites_segment',
      barSegments: 20,
      items: [
        {
          id: 'q1',
          provider: 'fish_audio',
          secretEnvName: 'BOT_TOKEN',
          apiKey: 'should-never-enter-config',
        },
      ],
    });
    expect(normalized.placement).toBe('sites_segment');
    expect(normalized.barSegments).toBe(20);
    expect(normalized.items[0].secretEnvName).toBe('');
    expect(normalized.items[0].apiKey).toBeUndefined();
  });

  it('enforces admin-only auth (403 for guests) and hides quota metadata from guest /api/bootstrap', async () => {
    const { env } = makeEnv();
    await savePanelConfig(env, {
      quota: {
        enabled: true,
        placement: 'sites_bottom',
        barSegments: 10,
        items: [
          {
            id: 'g_llovely',
            name: 'Google 赠金 · llovely',
            provider: 'manual',
            unit: 'JPY',
            manualRemaining: 15921,
            manualTotal: 15921,
            manualUpdatedDate: '2026-12-02',
          },
        ],
      },
    });

    const guestInit = await signInitData({ id: 202, first_name: 'Guest' }, env.BOT_TOKEN);
    const adminInit = await signInitData({ id: 999, first_name: 'Rose' }, env.BOT_TOKEN);

    // Guest /api/bootstrap has zero quota metadata
    const guestBootRes = await worker.fetch(
      new Request('https://panel.test/api/bootstrap', {
        headers: { 'X-Telegram-Init-Data': guestInit },
      }),
      env
    );
    const guestBoot = await guestBootRes.json();
    expect(guestBoot.config.quota).toBeUndefined();
    expect(guestBoot.adminConfig).toBeNull();

    // Guest cannot hit /api/admin/quota or /api/admin/quota/test
    const guestQuotaRes = await worker.fetch(
      new Request('https://panel.test/api/admin/quota', {
        headers: { 'X-Telegram-Init-Data': guestInit },
      }),
      env
    );
    expect(guestQuotaRes.status).toBe(403);

    const guestTestRes = await worker.fetch(
      new Request('https://panel.test/api/admin/quota/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': guestInit },
        body: JSON.stringify({ id: 'g_llovely', provider: 'manual' }),
      }),
      env
    );
    expect(guestTestRes.status).toBe(403);

    // Admin /api/bootstrap gets compact UI hint only (zero upstream fetches during bootstrap!)
    const adminBootRes = await worker.fetch(
      new Request('https://panel.test/api/bootstrap', {
        headers: { 'X-Telegram-Init-Data': adminInit },
      }),
      env
    );
    const adminBoot = await adminBootRes.json();
    expect(adminBoot.config.quota).toMatchObject({
      enabled: true,
      placement: 'sites_bottom',
      barSegments: 10,
      itemCount: 1,
    });
  });

  it('isolates quota keys into quota:keys KV, enforces new_api origin binding, and parses all 5 providers + stale fallback', async () => {
    const { env, kv } = makeEnv({ QUOTA_KEY_DS: 'sk-ds-env-secret' });
    const adminInit = await signInitData({ id: 999, first_name: 'Rose' }, env.BOT_TOKEN);

    // Save 5 items through PUT /api/admin/config
    const putRes = await worker.fetch(
      new Request('https://panel.test/api/admin/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': adminInit },
        body: JSON.stringify({
          quota: {
            enabled: true,
            placement: 'sites_bottom',
            barSegments: 10,
            items: [
              {
                id: 'gcp_llovely',
                name: 'Google 赠金 · llovely',
                provider: 'manual',
                unit: 'JPY',
                manualRemaining: 8756,
                manualTotal: 15921,
                manualUpdatedDate: '2026-12-02',
              },
              {
                id: 'fish_main',
                name: 'Fish Audio',
                provider: 'fish_audio',
                apiKey: 'sk-fish-kv-secret',
              },
              {
                id: 'ds_env',
                name: 'DeepSeek',
                provider: 'deepseek',
                secretEnvName: 'QUOTA_KEY_DS',
              },
              {
                id: 'or_key',
                name: 'OpenRouter',
                provider: 'openrouter',
                apiKey: 'sk-or-kv-secret',
              },
              {
                id: 'newapi_gw',
                name: 'New-API',
                provider: 'new_api',
                url: 'https://gw-a.example.com',
                quotaPerUnit: 500000,
                apiKey: 'sk-newapi-gw-secret',
              },
            ],
          },
        }),
      }),
      env
    );
    expect(putRes.status).toBe(200);
    const putBody = await putRes.json();

    // Verify config:panel NEVER contains any raw quota key or env secret
    const rawPanelKv = await kv.get('config:panel');
    expect(rawPanelKv).not.toContain('sk-fish-kv-secret');
    expect(rawPanelKv).not.toContain('sk-ds-env-secret');
    expect(rawPanelKv).not.toContain('sk-or-kv-secret');
    expect(rawPanelKv).not.toContain('sk-newapi-gw-secret');

    // Verify isolated quota:keys holds KV keys only (not env secret!)
    const storedKeys = await loadQuotaKeys(env);
    expect(storedKeys.fish_main?.key).toBe('sk-fish-kv-secret');
    expect(storedKeys.newapi_gw?.origin).toBe('https://gw-a.example.com');
    expect(storedKeys.ds_env).toBeUndefined();

    // Verify adminConfig masks keys and reports keySource accurately
    const dsAdminItem = putBody.adminConfig.quota.items.find((i) => i.id === 'ds_env');
    expect(dsAdminItem.hasKey).toBe(true);
    expect(dsAdminItem.keySource).toBe('secret');
    expect(dsAdminItem.apiKey).toBe('********');

    // Mock all upstream providers
    let failUpstream = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (failUpstream) {
        return new Response('upstream down', { status: 502 });
      }
      if (url === 'https://api.fish.audio/wallet/self/api-credit') {
        expect(opts.redirect).toBe('manual');
        expect(opts.headers.Authorization).toBe('Bearer sk-fish-kv-secret');
        return new Response(
          JSON.stringify({
            available_credit: '11.0',
            cumulative_top_up: '20.0',
            balance_status: 'ok',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://api.deepseek.com/user/balance') {
        expect(opts.headers.Authorization).toBe('Bearer sk-ds-env-secret');
        return new Response(
          JSON.stringify({
            is_available: true,
            balance_infos: [
              { currency: 'CNY', total_balance: '42.50', granted_balance: '10.00', topped_up_balance: '32.50' },
              { currency: 'USD', total_balance: '5.00', granted_balance: '0', topped_up_balance: '5.00' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://openrouter.ai/api/v1/key') {
        return new Response(
          JSON.stringify({ data: { limit: null, limit_remaining: null, usage: 1.25 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === 'https://gw-a.example.com/api/usage/token') {
        return new Response(
          JSON.stringify({ data: { total_granted: 45000000, total_used: 20250000, total_available: 24750000 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    try {
      const snapRes = await worker.fetch(
        new Request('https://panel.test/api/admin/quota', {
          headers: { 'X-Telegram-Init-Data': adminInit },
        }),
        env
      );
      expect(snapRes.status).toBe(200);
      const snap = await snapRes.json();
      expect(snap.items).toHaveLength(5);

      const gcp = snap.items.find((i) => i.id === 'gcp_llovely');
      expect(gcp.unit).toBe('JPY');
      expect(gcp.pct).toBe(55);
      expect(gcp.sourceNote).toBe('手填 · 2026-12-02');

      const fish = snap.items.find((i) => i.id === 'fish_main');
      expect(fish.unit).toBe('USD');
      expect(fish.remaining).toBe(11);
      expect(fish.pct).toBe(55);

      const ds = snap.items.find((i) => i.id === 'ds_env');
      expect(ds.unit).toBe('CNY');
      expect(ds.remaining).toBe(42.5);
      expect(ds.pct).toBeNull();
      expect(ds.subBalances).toHaveLength(2);

      const or = snap.items.find((i) => i.id === 'or_key');
      expect(or.pct).toBeNull();
      expect(or.total).toBeNull();

      const gw = snap.items.find((i) => i.id === 'newapi_gw');
      expect(gw.remaining).toBe(49.5);
      expect(gw.total).toBe(90);
      expect(gw.pct).toBe(55);
      expect(gw.sourceNote).toBe('网关预算剩余');

      // When upstream fails on force refresh, MUST preserve last good values (stale: true), NEVER return 0!
      failUpstream = true;
      const staleRes = await worker.fetch(
        new Request('https://panel.test/api/admin/quota?force=1', {
          headers: { 'X-Telegram-Init-Data': adminInit },
        }),
        env
      );
      const staleSnap = await staleRes.json();
      const staleFish = staleSnap.items.find((i) => i.id === 'fish_main');
      expect(staleFish.stale).toBe(true);
      expect(staleFish.remaining).toBe(11);
      expect(staleFish.pct).toBe(55);
      expect(staleFish.error).toContain('502');

      // Testing new_api against a changed origin with masked placeholder MUST be rejected (400)
      const changedOriginTest = await worker.fetch(
        new Request('https://panel.test/api/admin/quota/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': adminInit },
          body: JSON.stringify({
            id: 'newapi_gw',
            provider: 'new_api',
            url: 'https://evil-gw.example.net',
            apiKey: '********',
          }),
        }),
        env
      );
      expect(changedOriginTest.status).toBe(400);

      // Redirect response MUST be rejected outright (never leak credentials across redirects)
      globalThis.fetch = async () =>
        new Response('', { status: 302, headers: { Location: 'https://evil.example.net/steal' } });
      const loaded = await loadPanelConfig(env);
      const redirSnap = await fetchQuotaSnapshot(env, {
        enabled: true,
        items: [{ id: 'or_key', name: 'OR', provider: 'openrouter' }],
      }, { forceRefresh: true, skipCacheWrite: true });
      expect(redirSnap.items[0].error).toContain('重定向');
      expect(sanitizePublicConfig(loaded, env, false).quota).toBeUndefined();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
