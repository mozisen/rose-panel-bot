import { describe, expect, it, vi } from 'vitest';
import {
  assessIncomingRisk,
  evaluateSpamEvidence,
  getBlockedSpamOverview,
  hasPhoneNumber,
  normalizeAntiSpamText,
  scanMessageUrls,
} from '../src/worker/antispam.js';
import { handleTelegramUpdate, resolveSpamHold } from '../src/worker/bot.js';
import { savePanelConfig } from '../src/worker/config.js';
import worker from '../src/worker/index.js';
import {
  AI_HOLD_THRESHOLD,
  extractLearningFeatures,
  fitLogisticModel,
  getSpamModelStats,
  predictWithModel,
  recordLearningSample,
  removeLearningSample,
  resetSpamModel,
  resumeSpamModelBreaker,
  scoreMessageWithLocalModel,
} from '../src/worker/spamLearner.js';
import { cleanupExpiredMaps, getStore } from '../src/worker/store/index.js';
import { createD1Shim } from './helpers/d1Shim.js';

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
  const sig = await crypto.subtle.sign('HMAC', dataKey, enc.encode(checkString));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  params.set('hash', hex);
  return params.toString();
}

function mockTg() {
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = vi.fn(async (url, init) => {
    const method = String(url).split('/').pop();
    const body = init?.body ? JSON.parse(init.body) : {};
    calls.push({ method, body });
    if (method === 'createForumTopic') {
      return new Response(JSON.stringify({ ok: true, result: { message_thread_id: 700 + calls.length } }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 900 + calls.length } }), {
      status: 200,
    });
  });
  return {
    calls,
    restore() {
      globalThis.fetch = origFetch;
    },
  };
}

describe('Smart Anti-Spam Shield: Normalization, URL Risk Scanner & Multi-Family Evidence', () => {
  it('fixes ZWJ compound emoji false positives while catching adversarial ZWJ, Traditional Chinese, Kangxi radicals & emoji-split obfuscation', () => {
    // 1. Compound ZWJ emojis MUST NOT count as zero-width obfuscation
    const emojiNorm = normalizeAntiSpamText('你好呀 🤦‍♂️🤦‍♂️🤦‍♂️ 刚才手滑了 👨‍👩‍👧‍👦');
    expect(emojiNorm.zeroWidthCount).toBe(0);
    const emojiRisk = assessIncomingRisk(
      { text: '你好呀 🤦‍♂️🤦‍♂️🤦‍♂️ 刚才手滑了 👨‍👩‍👧‍👦', from: { first_name: 'Friend' } },
      {}
    );
    expect(emojiRisk.reasons).not.toContain('zero_width_obfuscation');

    // 2. Adversarial ZWJ wedged inside Latin/CJK characters IS caught
    const advZwj = normalizeAntiSpamText('u\u200Ds\u200Dd\u200Dt');
    expect(advZwj.zeroWidthCount).toBeGreaterThanOrEqual(3);
    expect(advZwj.normalized).toBe('usdt');

    // 3. Traditional Chinese folds cleanly to Simplified for keyword & evidence matching
    const trad = normalizeAntiSpamText('🔥 限時5折優惠券！點擊這裏購買廣告 退訂廣告');
    expect(trad.normalized).toContain('限时5折优惠券');
    expect(trad.normalized).toContain('退订广告');
    const tradRisk = assessIncomingRisk(
      { text: '🔥 限時5折優惠券！點擊這裏購買廣告 退訂廣告', from: { first_name: 'Ad' } },
      { blockedKeywords: '购买广告' }
    );
    expect(tradRisk.isBlockedKeyword).toBe(true);
    expect(tradRisk.isObviousSpamAd).toBe(true);

    // 4. Emoji-split CJK (`购💰买💰广💰告 退💰订💰广💰告`) collapses into compact view & flags obfuscation
    const split = normalizeAntiSpamText('购💰买💰广💰告 退💰订💰广💰告');
    expect(split.compact).toContain('购买广告');
    expect(split.compact).toContain('退订广告');
    expect(split.emojiSplitCount).toBeGreaterThanOrEqual(3);
    const splitRisk = assessIncomingRisk(
      { text: '购💰买💰广💰告 退💰订💰广💰告', from: { first_name: 'Ad' } },
      {}
    );
    expect(splitRisk.isObviousSpamAd).toBe(true);
    expect(splitRisk.reasons).toContain('emoji_split_obfuscation');

    // 5. Kangxi radicals fold & increment adversarialConfusableCount
    const kangxi = normalizeAntiSpamText('⾼额返利 ⾨槛低 ⾦币');
    expect(kangxi.normalized).toBe('高额返利 门槛低 金币');
    expect(kangxi.adversarialConfusableCount).toBe(3);
  });

  it('detects obfuscated dot-substitution URLs, inline button URLs, quote URLs & homographs while exempting models/dates/order IDs', () => {
    const scan1 = scanMessageUrls(
      { text: '进来看一下 evil[.]top/promo 和 abc点xyz/go 和 bad(.)top 和 spaced [.] top' },
      ['github.com']
    );
    expect(scan1.hasUnallowedLink).toBe(true);
    expect(scan1.hasDotSubstitution).toBe(true);
    expect(scan1.hasStrongSuspiciousUrl).toBe(true);
    expect(scan1.unallowedUrls.map((u) => u.host)).toEqual(
      expect.arrayContaining(['evil.top', 'abc.xyz', 'bad.top', 'spaced.top'])
    );

    // Inline keyboard button URL and quote text URL are both scanned
    const scan2 = scanMessageUrls(
      {
        text: '点下方按钮',
        reply_markup: { inline_keyboard: [[{ text: '立即领取', url: 'https://bit.ly/promo99' }]] },
      },
      ['github.com']
    );
    expect(scan2.hasUnallowedLink).toBe(true);
    expect(scan2.hasShortLink).toBe(true);

    const scan3 = scanMessageUrls(
      {
        text: '看引用',
        quote: { text: '点击 https://deal.shop/vip' },
      },
      ['github.com']
    );
    expect(scan3.hasUnallowedLink).toBe(true);
    expect(scan3.hasWeakTld).toBe(true);

    // Homograph spoof MUST NEVER match allowDomains
    const spoof = scanMessageUrls({ text: '看 https://gіthub.com/login' }, ['github.com']);
    expect(spoof.hasUnallowedLink).toBe(true);
    expect(spoof.hasStrongSuspiciousUrl).toBe(true);

    // Non-URL lookalikes (emails, private/DNS IPs, models, versions, orders) MUST NOT false-trigger
    const benign = scanMessageUrls(
      {
        text: '联系 john.doe@gmail.com，DNS 用 1.1.1.1 或 192.168.1.1，明天10点VIP，价格100.US，iPhone16.Pro，v2.5.0',
      },
      []
    );
    expect(benign.hasAnyLink).toBe(false);

    // Order numbers MUST NOT trigger phone detection, while real mobile numbers DO
    expect(hasPhoneNumber('我的订单号 202612029988 请帮忙查一下')).toBe(false);
    expect(hasPhoneNumber('订单 2026 1202 9988 发货了吗')).toBe(false);
    expect(hasPhoneNumber('工单 #8877665544 已经提交')).toBe(false);
    expect(hasPhoneNumber('2026-12-01 发的消息')).toBe(false);
    expect(hasPhoneNumber('打电话 138-1234-5678 咨询')).toBe(true);
    expect(hasPhoneNumber('联系我 +86 13912345678')).toBe(true);
  });

  it('prevents false auto-ban on normal ad inquiries, U-disk mentions & anti-fraud warnings while catching multi-family promos', () => {
    // 1. Normal inquiries & everyday mentions MUST NOT auto-ban!
    for (const safeText of [
      '你好，请问承接购买广告吗？',
      '有人群发广告，麻烦处理一下',
      '请问接代发广告吗',
      '我的黑U盘坏了，方便的话打我电话 138-1234-5678',
      '刚才被 @scammer88 骗了，他让我走公群担保',
    ]) {
      const ev = evaluateSpamEvidence({ text: safeText, from: { first_name: 'Human' } }, {});
      expect(ev.isHardAdBlast, safeText).toBe(false);
    }

    // 2. Anti-fraud warning negation guard
    const warning = evaluateSpamEvidence(
      { text: '防诈骗提醒：刚才有人发退订广告这种群发消息，别点那个骗子', from: { first_name: 'Friend' } },
      {}
    );
    expect(warning.isAntiFraudNegated).toBe(true);
    expect(warning.isHardAdBlast).toBe(false);
    expect(warning.isPromoSpam).toBe(false);

    // 3. Multi-family promo with weak TLD -> silent promo hold (NOT permanent auto-ban if no hard ad footer)
    const promo = evaluateSpamEvidence(
      { text: '限时折扣优惠券来了，看看 https://shop.xyz/deal', from: { first_name: 'Promo' } },
      {}
    );
    expect(promo.isPromoSpam).toBe(true);
    expect(promo.isHardAdBlast).toBe(false);
  });
});

describe('First-Message Link Silent Hold, Edit-Guard Allowlist, Recovery & Local Online Learner (D1)', () => {
  it('silently holds stranger 1st-message external link (even with verification off), respects allowDomains on edit_guard, and supports release/trust/ban/undo via API', async () => {
    const kv = createMemoryKV();
    const db = createD1Shim();
    const botToken = '123456:SMART_HOLD';
    const env = {
      BOT_TOKEN: botToken,
      WEBHOOK_SECRET: 'sec_smart',
      ADMIN_IDS: '10001',
      SUPERGROUP_ID: '-100777888',
      TOPIC_MAP: kv,
      DB: db,
    };
    await savePanelConfig(env, {
      pmBot: {
        verificationMode: 'off',
        probation: { enabled: true, allowDomains: ['github.com'] },
        smartFilter: { enabled: true, blockFirstLink: true, aiLearning: true },
      },
    });

    const tg = mockTg();
    try {
      // 1. Stranger sends first message with obfuscated external link (with verification OFF -> no probation key exists!)
      await handleTelegramUpdate(
        {
          message: {
            message_id: 501,
            from: { id: 60001, first_name: 'LinkStranger', username: 'link_guy' },
            chat: { id: 60001, type: 'private' },
            text: '你好，看下我的站 evil[.]top/demo',
          },
        },
        env,
        'https://panel.test'
      );

      // Completely silent: ZERO messages sent to sender or group, ZERO topic created, NOT banned!
      expect(tg.calls).toHaveLength(0);
      expect(await kv.get('banned:60001')).toBeNull();

      // Visible in GET /api/admin/blocked-logs with recoverable flag & full text
      const adminInit = await signInitData({ id: 10001, first_name: 'Owner' }, botToken);
      const guestInit = await signInitData({ id: 99999, first_name: 'Guest' }, botToken);

      const logsRes = await worker.fetch(
        new Request('https://panel.test/api/admin/blocked-logs', {
          headers: { 'X-Telegram-Init-Data': adminInit },
        }),
        env
      );
      expect(logsRes.status).toBe(200);
      const logsBody = await logsRes.json();
      expect(logsBody.today).toBe(1);
      expect(logsBody.logs).toHaveLength(1);
      const holdItem = logsBody.logs[0];
      expect(holdItem.reason).toBe('first_link');
      expect(holdItem.uid).toBe('60001');
      expect(holdItem.recoverable).toBe(true);
      expect(holdItem.aiScore).toBeNull(); // Must be null (never coerced to 0 / "AI 0%") when no model exists!
      expect(holdItem.fullText).toContain('evil[.]top/demo');
      expect(logsBody.modelStats.d1Bound).toBe(true);
      expect(logsBody.modelStats.active).toBe(false);

      // Flood guard: 5 rapid repeated first-link messages from same UID stay throttled to 1 hold row
      for (let f = 1; f <= 5; f += 1) {
        await handleTelegramUpdate(
          {
            message: {
              message_id: 550 + f,
              from: { id: 60001, first_name: 'LinkStranger', username: 'link_guy' },
              chat: { id: 60001, type: 'private' },
              text: `重复刷屏外链 evil[.]top/spam-${f}`,
            },
          },
          env,
          'https://panel.test'
        );
      }
      expect(tg.calls).toHaveLength(0);
      const afterFlood = await getBlockedSpamOverview(env);
      expect(afterFlood.logs.filter((l) => l.uid === '60001')).toHaveLength(1);

      // Malformed % encoding in resolve path returns clean HTTP 400 (never 500)
      const badEncRes = await worker.fetch(
        new Request('https://panel.test/api/admin/blocked-logs/%E0%A4%A/resolve', {
          method: 'POST',
          headers: { 'X-Telegram-Init-Data': adminInit, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'release' }),
        }),
        env
      );
      expect(badEncRes.status).toBe(400);

      // Non-admin cannot resolve holds or access spam-model APIs
      const guestResolve = await worker.fetch(
        new Request(`https://panel.test/api/admin/blocked-logs/${encodeURIComponent(holdItem.id)}/resolve`, {
          method: 'POST',
          headers: { 'X-Telegram-Init-Data': guestInit, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'release' }),
        }),
        env
      );
      expect(guestResolve.status).toBe(403);

      // 2. Concurrent double-tap on "误拦·放行并信任" delivers EXACTLY ONCE (atomic CAS guard!)
      const [relRes1, relRes2] = await Promise.all([
        worker.fetch(
          new Request(`https://panel.test/api/admin/blocked-logs/${encodeURIComponent(holdItem.id)}/resolve`, {
            method: 'POST',
            headers: { 'X-Telegram-Init-Data': adminInit, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'release_trust', learn: true }),
          }),
          env
        ),
        worker.fetch(
          new Request(`https://panel.test/api/admin/blocked-logs/${encodeURIComponent(holdItem.id)}/resolve`, {
            method: 'POST',
            headers: { 'X-Telegram-Init-Data': adminInit, 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'release_trust', learn: true }),
          }),
          env
        ),
      ]);
      expect(relRes1.status).toBe(200);
      expect(relRes2.status).toBe(200);
      const [relData1, relData2] = await Promise.all([relRes1.json(), relRes2.json()]);
      expect([relData1.delivered, relData2.delivered].filter(Boolean)).toHaveLength(1);
      const winner = relData1.delivered ? relData1 : relData2;
      expect(winner.trusted).toBe(true);
      expect(winner.learnedLabel).toBe('ham');
      expect(winner.modelStats.hamCount).toBe(1);
      expect(await kv.get('verified:60001')).toBe('trusted');
      expect(tg.calls.filter((c) => c.method === 'copyMessage' && c.body.message_id === 501)).toHaveLength(1);

      // Second tap is idempotent (no duplicate copyMessage!)
      const copyCountBefore = tg.calls.filter((c) => c.method === 'copyMessage').length;
      const relAgain = await worker.fetch(
        new Request(`https://panel.test/api/admin/blocked-logs/${encodeURIComponent(holdItem.id)}/resolve`, {
          method: 'POST',
          headers: { 'X-Telegram-Init-Data': adminInit, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'release', learn: true }),
        }),
        env
      );
      const relAgainData = await relAgain.json();
      expect(relAgainData.alreadyReleased).toBe(true);
      expect(tg.calls.filter((c) => c.method === 'copyMessage').length).toBe(copyCountBefore);

      // 3. Whitelisted link on 1st message passes cleanly, and editing in a whitelisted link does NOT trigger edit_guard!
      tg.calls.length = 0;
      await handleTelegramUpdate(
        {
          message: {
            message_id: 502,
            from: { id: 60002, first_name: 'DevUser' },
            chat: { id: 60002, type: 'private' },
            text: '给你看个项目 https://github.com/mango0114/rose-panel-bot',
          },
        },
        env,
        'https://panel.test'
      );
      expect(tg.calls.some((c) => c.method === 'copyMessage' && c.body.message_id === 502)).toBe(true);

      tg.calls.length = 0;
      await handleTelegramUpdate(
        {
          edited_message: {
            message_id: 502,
            from: { id: 60002, first_name: 'DevUser' },
            chat: { id: 60002, type: 'private' },
            text: '补充一下文档链接 https://docs.github.com/en/actions',
          },
        },
        env,
        'https://panel.test'
      );
      expect(tg.calls).toHaveLength(0);
      const afterEditOverview = await getBlockedSpamOverview(env);
      expect(afterEditOverview.logs.some((l) => l.uid === '60002' && l.reason === 'edit_guard')).toBe(false);

      // 4. Established visitor (admin_msg_count > 0) is NEVER auto-banned even on heuristic ad_blast phrase!
      await getStore(env).putVisitor('60003', {
        userId: '60003',
        first_name: 'OldFriend',
        msg_count: 10,
        visitor_msg_count: 6,
        admin_msg_count: 4,
      });
      await handleTelegramUpdate(
        {
          message: {
            message_id: 503,
            from: { id: 60003, first_name: 'OldFriend' },
            chat: { id: 60003, type: 'private' },
            text: '哈哈给你看我今天收到的奇葩垃圾消息：退订广告 百万usdt',
          },
        },
        env,
        'https://panel.test'
      );
      expect(await kv.get('banned:60003')).toBeNull();
      expect(tg.calls.some((c) => c.method === 'copyMessage' && c.body.message_id === 503)).toBe(true);

      // 5. Promo hold -> Ban & Learn -> Undo cleanly unbans and removes learned sample!
      tg.calls.length = 0;
      await handleTelegramUpdate(
        {
          message: {
            message_id: 504,
            from: { id: 60004, first_name: 'Seller' },
            chat: { id: 60004, type: 'private' },
            text: '限时折扣优惠券，立即领取专属福利，私聊领取',
          },
        },
        env,
        'https://panel.test'
      );
      expect(tg.calls).toHaveLength(0);
      const promoLogs = await getBlockedSpamOverview(env);
      const promoHold = promoLogs.logs.find((l) => l.uid === '60004' && l.reason === 'promo_spam');
      expect(promoHold).toBeTruthy();

      const banRes = await resolveSpamHold(env, 'https://panel.test', promoHold.id, 'ban', { learn: true });
      expect(banRes.banned).toBe(true);
      expect(banRes.learnedLabel).toBe('spam');
      expect(banRes.modelStats.spamCount).toBe(1);
      expect(await kv.get('banned:60004')).toBe('1');

      const undoRes = await resolveSpamHold(env, 'https://panel.test', promoHold.id, 'undo');
      expect(undoRes.banned).toBe(false);
      expect(undoRes.status).toBe('held');
      expect(undoRes.modelStats.spamCount).toBe(0);
      expect(await kv.get('banned:60004')).toBeNull();

      // 6. 30-day retention cleanup removes expired spam_holds while keeping fresh holds
      const oldTs = Date.now() - 31 * 86400 * 1000;
      await db
        .prepare(
          `INSERT INTO spam_holds (id, uid, chat_id, pm_message_id, name, username, reason, detail, full_text, preview, status, learned_label, created_at)
           VALUES ('hold_expired_1', '69999', '69999', 1, 'Old', '', 'first_link', 'a.xyz', 'old link', 'old link', 'held', '', ?)`
        )
        .bind(oldTs)
        .run();
      await cleanupExpiredMaps(env, Date.now());
      const expiredCheck = await db.prepare(`SELECT id FROM spam_holds WHERE id = 'hold_expired_1'`).first();
      expect(expiredCheck).toBeNull();
      const freshCheck = await db.prepare(`SELECT id FROM spam_holds WHERE id = ?`).bind(promoHold.id).first();
      expect(freshCheck).toBeTruthy();
    } finally {
      tg.restore();
    }
  });

  it('trains local Logistic learner with cold-start gate, intercepts high-confidence corroborated spam without auto-banning, and trips circuit breaker after 3 consecutive AI false positives', async () => {
    const kv = createMemoryKV();
    const db = createD1Shim();
    const env = {
      BOT_TOKEN: '123456:AI_LEARN',
      WEBHOOK_SECRET: 'sec_ai',
      ADMIN_IDS: '10001',
      SUPERGROUP_ID: '-100555666',
      TOPIC_MAP: kv,
      DB: db,
    };
    await savePanelConfig(env, {
      pmBot: {
        verificationMode: 'off',
        smartFilter: { enabled: true, blockFirstLink: false, aiLearning: true },
      },
    });

    // Seed 9 spam + 9 ham (below MIN=10 cold-start gate -> model must stay inactive!)
    const spamTexts = [
      '专业海外机场专线高速稳定节点月付十元加电报频道体验',
      '高速海外机场专线晚高峰不卡顿低延迟独享节点私信试用',
      '跨境海外机场专线稳定高速全平台客户端节点月付优惠',
      '最新高速机场节点专线解锁流媒体稳定不掉线私聊获取',
      '海外高速机场专线节点包年特惠全天稳定低延迟试用',
      '稳定机场节点专线高速解锁流媒体包月低价欢迎试用',
      '极速海外机场节点专线不限速稳定低延迟联系获取测试',
      '高端机场专线节点全天候高速稳定解锁流媒体联系试用',
      '独家高速机场专线节点超低延迟月付便宜欢迎联系测试',
      '精选海外机场专线节点高速稳定全解锁支持试用欢迎咨询',
    ];
    const hamTexts = [
      '你好，看到你分享的面板项目很喜欢，想请教一下部署配置问题',
      '嗨，请问博客友链怎么交换呀？我也做了一个技术记录小站',
      '早上好，你之前推荐的那首歌太好听了，循环了一整个上午',
      '你好呀，刚试用了你的探针主题，界面配色特别舒服，来点个赞',
      '打扰一下，想问问 Cloudflare Workers 绑定 D1 数据库的注意事项',
      '你好，我在 NodeSeek 上看到你的帖子过来打个招呼，祝开发顺利',
      '请问名片顶部的三联横幅图片建议裁成什么比例比较清晰呢？',
      '你好，刚部署完机器人一切正常，感谢开源这么好用的项目！',
      '哈喽，周末有空吗？上次讨论的那个前端动画效果我复现出来了',
      '你好，想反馈一个小建议，访客搜索支持按日期筛选特别方便',
    ];

    for (let i = 0; i < 9; i += 1) {
      await recordLearningSample(env, {
        uid: String(80000 + i),
        text: spamTexts[i],
        label: 1,
        source: 'manual_ban',
      });
      await recordLearningSample(env, {
        uid: String(81000 + i),
        text: hamTexts[i],
        label: 0,
        source: 'owner_replied',
      });
    }

    const beforeGate = await getSpamModelStats(env);
    expect(beforeGate.spamCount).toBe(9);
    expect(beforeGate.hamCount).toBe(9);
    expect(beforeGate.active).toBe(false);

    // Add 10th spam & 10th ham -> crosses MIN=10 samples & >=5 distinct UIDs -> model activates!
    await recordLearningSample(env, {
      uid: '80009',
      text: spamTexts[9],
      label: 1,
      source: 'manual_ban',
    });
    await recordLearningSample(env, {
      uid: '81009',
      text: hamTexts[9],
      label: 0,
      source: 'owner_replied',
    });

    const afterGate = await getSpamModelStats(env);
    expect(afterGate.active).toBe(true);
    expect(afterGate.spamCount).toBe(10);
    expect(afterGate.hamCount).toBe(10);

    // Unseen airport-promo spam WITH corroborating signal (@mention) -> held silently as `ai_spam`, NEVER auto-banned!
    const tg = mockTg();
    try {
      await handleTelegramUpdate(
        {
          message: {
            message_id: 601,
            from: { id: 85001, first_name: 'AirportBot' },
            chat: { id: 85001, type: 'private' },
            text: '海外高速机场专线节点稳定低延迟解锁流媒体找 @fast_node_shop 测试',
          },
        },
        env,
        'https://panel.test'
      );
      expect(tg.calls).toHaveLength(0);
      expect(await kv.get('banned:85001')).toBeNull();
      const overview = await getBlockedSpamOverview(env);
      const aiHold = overview.logs.find((l) => l.uid === '85001' && l.reason === 'ai_spam');
      expect(aiHold).toBeTruthy();
      expect(aiHold.aiScore).toBeGreaterThanOrEqual(AI_HOLD_THRESHOLD);

      // Normal human message passes untouched!
      await handleTelegramUpdate(
        {
          message: {
            message_id: 602,
            from: { id: 85002, first_name: 'NiceVisitor' },
            chat: { id: 85002, type: 'private' },
            text: '你好，我在论坛看到你的开源项目，想请教一下主题配置怎么改？',
          },
        },
        env,
        'https://panel.test'
      );
      expect(tg.calls.some((c) => c.method === 'copyMessage' && c.body.message_id === 602)).toBe(true);

      // Circuit breaker: 3 consecutive AI false positives auto-pause AI auto-hold!
      for (let k = 1; k <= 3; k += 1) {
        await recordLearningSample(env, {
          uid: String(86000 + k),
          text: `正常误拦测试消息样本 ${k} 机场高速节点讨论`,
          label: 0,
          source: 'manual_release',
          previousReason: 'ai_spam',
        });
      }
      const tripped = await getSpamModelStats(env);
      expect(tripped.pausedByBreaker).toBe(true);
      expect(tripped.active).toBe(false);

      // Resume restores active state cleanly
      const resumed = await resumeSpamModelBreaker(env);
      expect(resumed.ok).toBe(true);
      expect(resumed.stats.pausedByBreaker).toBe(false);
      expect(resumed.stats.active).toBe(true);

      // Reset wipes everything back to 0
      const wiped = await resetSpamModel(env);
      expect(wiped.ok).toBe(true);
      expect(wiped.stats.spamCount).toBe(0);
      expect(wiped.stats.hamCount).toBe(0);
      expect(wiped.stats.active).toBe(false);
    } finally {
      tg.restore();
    }
  });

  it('pure fitLogisticModel & predictWithModel achieve crisp separation and abstain on sparse features', () => {
    const samples = [];
    for (let i = 0; i < 10; i += 1) {
      samples.push({
        uid: `s${i}`,
        label: 1,
        weight: 1.5,
        features: extractLearningFeatures(`高额返利私信领取稳赚不赔合约喊单 ${i}`),
      });
      samples.push({
        uid: `h${i}`,
        label: 0,
        weight: 1.0,
        features: extractLearningFeatures(`你好请问博客友链怎么申请感谢开源分享 ${i}`),
      });
    }
    const model = fitLogisticModel(samples);
    expect(model.active).toBe(true);

    const spamPred = predictWithModel(model, extractLearningFeatures('私信领取高额返利合约喊单'));
    const hamPred = predictWithModel(model, extractLearningFeatures('你好想申请博客友链感谢开源'));
    const sparsePred = predictWithModel(model, []);

    expect(spamPred.abstained).toBe(false);
    expect(spamPred.prob).toBeGreaterThan(0.85);
    expect(hamPred.abstained).toBe(false);
    expect(hamPred.prob).toBeLessThan(0.2);
    expect(sparsePred.abstained).toBe(true);
  });

  it('bounds incremental SGD bias drift under imbalanced spam bursts and preserves undo rollback', async () => {
    const db = createD1Shim();
    const env = { DB: db };
    // Seed 64 balanced baseline samples so totalExisting > FULL_REFIT_MAX_SAMPLES (60) triggers O(k) incremental SGD
    for (let i = 0; i < 32; i += 1) {
      await recordLearningSample(env, {
        uid: `base_s_${i}`,
        text: `USDT合约带单私信加电报稳赚日结分红 ${i} https://vip${i}.top`,
        label: 1,
        source: 'manual_ban',
      });
      await recordLearningSample(env, {
        uid: `base_h_${i}`,
        text: `你好请问GitHub仓库怎么配置Cloudflare部署感谢开源 ${i}`,
        label: 0,
        source: 'owner_replied',
      });
    }

    // Inject an imbalanced 40-spam burst with 0 new ham samples
    let lastHash = '';
    for (let j = 0; j < 40; j += 1) {
      const r = await recordLearningSample(env, {
        uid: `burst_s_${j}`,
        text: `高薪兼职代刷返利点击 https://cash${j}.xyz 私信 @promo${j}`,
        label: 1,
        source: 'manual_ban',
      });
      if (j === 39) lastHash = r.sampleHash;
    }

    const row = await db.prepare(`SELECT value FROM meta WHERE key = 'spam_model:v1'`).first();
    const stored = JSON.parse(row.value);
    expect(Math.abs(stored.bias)).toBeLessThanOrEqual(2.5);

    const benignCheck = await scoreMessageWithLocalModel(env, {
      text: '你好请问Cloudflare部署仓库配置文档哪里看',
    });
    expect(benignCheck.shouldHold).toBe(false);
    expect(benignCheck.prob).toBeLessThan(0.6);

    const undone = await removeLearningSample(env, { sampleHash: lastHash });
    expect(undone.ok).toBe(true);
  });
});
