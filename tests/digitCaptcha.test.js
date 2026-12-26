import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DIGIT_CAPTCHA_H,
  DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS,
  DIGIT_CAPTCHA_W,
  generateDigitCaptcha,
  normalizeDigitCaptchaAnswer,
} from '../src/worker/digitCaptcha.js';
import { savePanelConfig } from '../src/worker/config.js';
import { handleTelegramUpdate } from '../src/worker/bot.js';
import { getBlockedSpamOverview } from '../src/worker/antispam.js';

function createMemoryKV() {
  const map = new Map();
  return {
    async get(key, options = 'text') {
      if (!map.has(key)) return null;
      const val = map.get(key);
      const wantJson = options === 'json' || (options && typeof options === 'object' && options.type === 'json');
      if (wantJson) {
        try {
          return JSON.parse(val);
        } catch {
          return null;
        }
      }
      return val;
    },
    async put(key, value) {
      map.set(key, String(value));
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = '' } = {}) {
      const keys = [];
      for (const name of map.keys()) {
        if (name.startsWith(prefix)) keys.push({ name });
      }
      return { keys, list_complete: true };
    },
    _map: map,
  };
}

function mockTelegramFetch() {
  const calls = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const method = String(url).split('/').pop();
    let body = {};
    let isForm = false;
    let photoSize = 0;
    if (init?.body instanceof FormData) {
      isForm = true;
      for (const [k, v] of init.body.entries()) {
        if (v && typeof v === 'object' && typeof v.arrayBuffer === 'function') {
          photoSize = v.size;
          body[k] = `[Blob:${v.type}:${v.size}]`;
        } else {
          body[k] = v;
        }
      }
    } else if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = { raw: init.body };
      }
    }
    calls.push({ method, body, isForm, photoSize });
    return new Response(
      JSON.stringify({
        ok: true,
        result: { message_id: 700 + calls.length },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });
  return { calls, spy };
}

describe('Self-hosted Image Digit CAPTCHA (image_code)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('generates a valid 640x200 indexed PNG with 5 target digits and 3 decoy digits', async () => {
    const res = await generateDigitCaptcha({ debug: true });
    expect(res.width).toBe(DIGIT_CAPTCHA_W);
    expect(res.height).toBe(DIGIT_CAPTCHA_H);
    expect(res.code).toMatch(/^\d{5}$/);
    expect(res.slots).toHaveLength(8);
    expect(res.slots.filter((s) => s.isTarget)).toHaveLength(5);
    expect(res.slots.filter((s) => !s.isTarget)).toHaveLength(3);
    expect(
      res.slots
        .filter((s) => s.isTarget)
        .map((s) => s.digit)
        .join('')
    ).toBe(res.code);

    // Check PNG signature (89 50 4E 47 0D 0A 1A 0A) & IHDR dimensions
    expect(res.pngBytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(res.pngBytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const dv = new DataView(res.pngBytes.buffer, res.pngBytes.byteOffset, res.pngBytes.byteLength);
    expect(dv.getUint32(16, false)).toBe(640);
    expect(dv.getUint32(20, false)).toBe(200);
    expect(res.pngBytes.length).toBeGreaterThan(2000);
    expect(res.pngBytes.length).toBeLessThan(30000);
  });

  it('normalizes ASCII, spaced, and full-width digit answers while ignoring regular chat messages', () => {
    expect(normalizeDigitCaptchaAnswer('01624')).toBe('01624');
    expect(normalizeDigitCaptchaAnswer(' 0 1 6 2 4 ')).toBe('01624');
    expect(normalizeDigitCaptchaAnswer('０１６２４')).toBe('01624');
    expect(normalizeDigitCaptchaAnswer('０ 1-6 2 4')).toBe('01624');
    expect(normalizeDigitCaptchaAnswer('你好 01624')).toBeNull();
    expect(normalizeDigitCaptchaAnswer('在吗？')).toBeNull();
    expect(normalizeDigitCaptchaAnswer('')).toBeNull();
    expect(normalizeDigitCaptchaAnswer('1234567890123')).toBeNull();
  });

  it('persists image_code verificationMode in panel config', async () => {
    const kv = createMemoryKV();
    const env = { TOPIC_MAP: kv, ADMIN_IDS: '10001' };
    const saved = await savePanelConfig(env, {
      pmBot: { verificationMode: 'image_code', enableCasCheck: false },
    });
    expect(saved.pmBot.verificationMode).toBe('image_code');
    expect(saved.pmBot.enableVerification).toBe(true);
  });

  it('runs full chat-based image_code flow: sendPhoto, 15s cooldown, pending queue, wrong retry, refresh button, and verification', async () => {
    const kv = createMemoryKV();
    const env = {
      TOPIC_MAP: kv,
      BOT_TOKEN: '123456:IMAGE_CODE_TEST',
      ADMIN_IDS: '10001',
    };
    await savePanelConfig(env, {
      pmBot: {
        verificationMode: 'image_code',
        maxVerifyFailures: 3,
        cooldownMinutes: 10,
        enableCasCheck: false,
      },
    });

    const { calls } = mockTelegramFetch();
    const visitor = { id: 88001, first_name: 'Alice', username: 'alice_test' };

    // 1. Visitor sends /start -> receives PNG captcha photo via FormData sendPhoto
    await handleTelegramUpdate(
      { message: { message_id: 1, chat: { id: 88001, type: 'private' }, from: visitor, text: '/start' } },
      env,
      'https://panel.test'
    );

    const firstPhoto = calls.find((c) => c.method === 'sendPhoto');
    expect(firstPhoto).toBeTruthy();
    expect(firstPhoto.isForm).toBe(true);
    expect(firstPhoto.photoSize).toBeGreaterThan(2000);
    expect(firstPhoto.body.caption).toContain('5 个深蓝色大数字');

    const chalId = await kv.get('user_challenge:88001');
    expect(chalId).toBeTruthy();
    const state1 = JSON.parse(await kv.get(`chal:${chalId}`));
    expect(state1.mode).toBe('image_code');
    expect(state1.code).toMatch(/^\d{5}$/);

    // 2. Re-sending /start immediately (< 15s) respects refresh cooldown and does NOT send a new photo
    const photoCountBefore = calls.filter((c) => c.method === 'sendPhoto').length;
    await handleTelegramUpdate(
      { message: { message_id: 2, chat: { id: 88001, type: 'private' }, from: visitor, text: '/start' } },
      env,
      'https://panel.test'
    );
    expect(calls.filter((c) => c.method === 'sendPhoto').length).toBe(photoCountBefore);
    expect(calls[calls.length - 1].body.text).toContain('换图');

    // 3. Sending normal chat text queues it into pending and reminds user (without burning failure attempts)
    await handleTelegramUpdate(
      { message: { message_id: 3, chat: { id: 88001, type: 'private' }, from: visitor, text: '你好，想交流技术' } },
      env,
      'https://panel.test'
    );
    const stateAfterChat = JSON.parse(await kv.get(`chal:${chalId}`));
    expect(stateAfterChat.failures).toBe(0);
    expect(stateAfterChat.pending).toHaveLength(1);
    expect(stateAfterChat.pending[0].text).toBe('你好，想交流技术');

    // 4. Sending wrong 5 digits increments failures and sends a brand-new captcha photo
    const wrongCode = stateAfterChat.code === '00000' ? '99999' : '00000';
    await handleTelegramUpdate(
      { message: { message_id: 4, chat: { id: 88001, type: 'private' }, from: visitor, text: wrongCode } },
      env,
      'https://panel.test'
    );
    const stateAfterWrong = JSON.parse(await kv.get(`chal:${chalId}`));
    expect(stateAfterWrong.failures).toBe(1);
    expect(calls.filter((c) => c.method === 'sendPhoto').length).toBe(photoCountBefore + 1);
    expect(calls.some((c) => c.method === 'deleteMessage')).toBe(true);

    // 5. Inline refresh button before 15s is blocked; after 15s refreshes photo & preserves failures/pending
    await handleTelegramUpdate(
      {
        callback_query: {
          id: 'cq_ref_early',
          from: visitor,
          message: { message_id: stateAfterWrong.challengeMessageId, chat: { id: 88001, type: 'private' } },
          data: `v:${chalId}:refresh`,
        },
      },
      env,
      'https://panel.test'
    );
    expect(calls.find((c) => c.method === 'answerCallbackQuery' && c.body.callback_query_id === 'cq_ref_early').body.text).toContain('等待');

    // Age issuedAt by > 15s and tap refresh button again
    stateAfterWrong.issuedAt = Date.now() - DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS - 1000;
    await kv.put(`chal:${chalId}`, JSON.stringify(stateAfterWrong));

    const photoCountBeforeRef = calls.filter((c) => c.method === 'sendPhoto').length;
    await handleTelegramUpdate(
      {
        callback_query: {
          id: 'cq_ref_ok',
          from: visitor,
          message: { message_id: stateAfterWrong.challengeMessageId, chat: { id: 88001, type: 'private' } },
          data: `v:${chalId}:refresh`,
        },
      },
      env,
      'https://panel.test'
    );
    expect(calls.filter((c) => c.method === 'sendPhoto').length).toBe(photoCountBeforeRef + 1);
    const stateAfterRef = JSON.parse(await kv.get(`chal:${chalId}`));
    expect(stateAfterRef.failures).toBe(1);
    expect(stateAfterRef.refreshCount).toBe(1);
    expect(stateAfterRef.pending).toHaveLength(1);

    // 6. Entering the correct code (with full-width digits & spaces) verifies user and flushes ONLY the queued chat message
    const fullWidthSpaced = stateAfterRef.code
      .split('')
      .map((d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0))
      .join(' ');
    const callIdxBeforeVerify = calls.length;
    await handleTelegramUpdate(
      { message: { message_id: 5, chat: { id: 88001, type: 'private' }, from: visitor, text: fullWidthSpaced } },
      env,
      'https://panel.test'
    );

    expect(await kv.get('verified:88001')).toBe('image_code:v1');
    expect(await kv.get(`chal:${chalId}`)).toBeNull();
    expect(await kv.get('user_challenge:88001')).toBeNull();

    const postVerifyCalls = calls.slice(callIdxBeforeVerify);
    // Owner (10001) receives the queued message, NOT the 5-digit captcha answer
    const deliveredToOwner = postVerifyCalls.filter(
      (c) => String(c.body?.chat_id) === '10001'
    );
    expect(deliveredToOwner.length).toBeGreaterThan(0);
    const allOwnerTexts = deliveredToOwner.map((c) => `${c.body.text || ''}${c.body.caption || ''}`).join('\n');
    expect(allOwnerTexts).not.toContain(fullWidthSpaced);
  });

  it('locks visitor into cooldown and logs image_code_fail after reaching maxVerifyFailures', async () => {
    const kv = createMemoryKV();
    const env = {
      TOPIC_MAP: kv,
      BOT_TOKEN: '123456:IMAGE_CODE_LOCK',
      ADMIN_IDS: '10001',
    };
    await savePanelConfig(env, {
      pmBot: {
        verificationMode: 'image_code',
        maxVerifyFailures: 2,
        cooldownMinutes: 10,
        enableCasCheck: false,
      },
    });

    const { calls } = mockTelegramFetch();
    const visitor = { id: 88002, first_name: 'BotSpam' };

    await handleTelegramUpdate(
      { message: { message_id: 10, chat: { id: 88002, type: 'private' }, from: visitor, text: '/start' } },
      env,
      'https://panel.test'
    );
    const chalId = await kv.get('user_challenge:88002');
    const st1 = JSON.parse(await kv.get(`chal:${chalId}`));

    // Fail #1
    const w1 = st1.code === '11111' ? '22222' : '11111';
    await handleTelegramUpdate(
      { message: { message_id: 11, chat: { id: 88002, type: 'private' }, from: visitor, text: w1 } },
      env,
      'https://panel.test'
    );
    const st2 = JSON.parse(await kv.get(`chal:${chalId}`));
    expect(st2.failures).toBe(1);

    // Ensure issuedAt differs slightly if running within the same millisecond so attempt #2 gets its own lock slot
    if (st2.issuedAt === st1.issuedAt) {
      st2.issuedAt = st1.issuedAt + 1;
      await kv.put(`chal:${chalId}`, JSON.stringify(st2));
    }

    // Fail #2 -> triggers lockout
    const w2 = st2.code === '33333' ? '44444' : '33333';
    await handleTelegramUpdate(
      { message: { message_id: 12, chat: { id: 88002, type: 'private' }, from: visitor, text: w2 } },
      env,
      'https://panel.test'
    );

    expect(await kv.get('verified:88002')).toBeNull();
    expect(await kv.get('verify_cool:88002')).toBe('1');
    expect(await kv.get(`chal:${chalId}`)).toBeNull();
    expect(calls.some((c) => c.method === 'sendMessage' && String(c.body?.text || '').includes('验证失败次数过多'))).toBe(true);

    const overview = await getBlockedSpamOverview(env);
    expect(overview.logs.some((entry) => entry.reason === 'image_code_fail' && String(entry.uid) === '88002')).toBe(true);
  });
});
