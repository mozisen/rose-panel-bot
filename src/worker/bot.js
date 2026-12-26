// Telegram Webhook Handler:
// 1. Bidirectional Anti-Spam PM Bot with Forum Topics (compatible with telegram_private_chatbot)
// 2. 3-Mode Verification: Emoji Odd-One-Out/Pick (0-latency) | Local Quiz | Cloudflare Turnstile Strict Mode + Cooldown
// 3. Topic Visitor Info Card + Direct Mini App Profile, Photos/Links Archive & Moderation Buttons
// 4. Group & Private Personal Panel + Optional Check-in / Points / Leaderboard Commands
// 5. Admin /setbadge & /resetbadge for capturing Telegram Stickers / Custom Emojis as Ticket Emblem

import {
  assessIncomingRisk,
  assessProbationRisk,
  checkCasBlacklist,
  claimSpamHoldForRelease,
  evaluateSpamEvidence,
  formatProbationReasons,
  getSpamHoldById,
  recordBlockedSpam,
  recordSpamHold,
  updateSpamHoldStatus,
} from './antispam.js';
import {
  recordLearningSample,
  removeLearningSample,
  scoreMessageWithLocalModel,
} from './spamLearner.js';
import { isUserAdmin, parseAdminIds } from './auth.js';
import { getLeaderboard, getMemberTicket, performCheckin } from './checkin.js';
import {
  MAX_MUSIC_TRACKS,
  clearBoundSupergroupId,
  loadPanelConfig,
  normalizeMusicSourceUrl,
  removeMusicTrack,
  resolveSupergroupId,
  safeGetJSON,
  safePutJSON,
  saveBoundSupergroupId,
  savePanelConfig,
  upsertMusicTrack,
} from './config.js';
import {
  clearOwnerUnreachable,
  deliverVisitorMessage,
  getOwnerChatId,
  lookupDmMessageEntry,
  lookupDmMessageMap,
  previewTextOfMessage,
  resolveInboxMode,
  saveDmMessageMap,
} from './inbox.js';
import {
  MAX_BANNER_BYTES,
  MAX_WALLPAPER_BYTES,
  WEBHOOK_ALLOWED_UPDATES,
  buildPanelButton,
  escapeHtml,
  normalizeStickerObject,
  parseStickerPackName,
  tgCall,
  tgCallForm,
} from './telegram.js';
import {
  addPendingReviewMessage,
  applyVisitorAction,
  attachTopicMirror,
  clearPendingReviewMessages,
  filterFreshPendingReview,
  findLatestVisitorTopicMessage,
  formatDisplayName,
  formatSourceLabel,
  getVisitorDetail,
  invalidateVisitorSummaryCache,
  markVisitorRead,
  normalizeSourceParam,
  recallAdminVisitorMessage,
  recordVisitorExchange,
  rememberPendingSource,
  updateVisitorMessageReaction,
  upsertVisitorProfile,
} from './visitors.js';
import { TOPIC_MSG_MAP_PREFIX, TOPIC_MSG_MAP_TTL_SECONDS, getStore } from './store/index.js';
import { claimInIsolate, generateCurveChallenge } from './curveCaptcha.js';
import {
  DIGIT_CAPTCHA_MAX_REFRESHES,
  DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS,
  DIGIT_CAPTCHA_TTL_SEC,
  generateDigitCaptcha,
  normalizeDigitCaptchaAnswer,
} from './digitCaptcha.js';

export { TOPIC_MSG_MAP_PREFIX, TOPIC_MSG_MAP_TTL_SECONDS };
export const WEBHOOK_UPDATES_REV_KEY = 'webhook:updates_rev';

/**
 * Single source of truth for Telegram Bot command menus across /setup, config sync, and /bind.
 * Redundant aliases (/me) and infrequent moderation commands (/reset, /open, /unbind) stay
 * callable as commands without cluttering the slash-command picker.
 */
export function buildBotCommandSets(cfg = {}) {
  const enableCheckin = Boolean(cfg?.community?.enableCheckin);
  const privateCommands = [
    { command: 'start', description: '开始联系主人 / 人机验证' },
    { command: 'panel', description: '打开个人面板小程序' },
  ];
  const groupCommands = [{ command: 'panel', description: '打开个人面板小程序' }];
  if (enableCheckin) {
    privateCommands.push({ command: 'checkin', description: '每日签到领积分' });
    groupCommands.push(
      { command: 'checkin', description: '群内每日签到领积分' },
      { command: 'rank', description: '查看群积分排行榜' }
    );
  }
  const adminPrivateCommands = [
    ...privateCommands,
    { command: 'set', description: '设动态贴纸徽章（跟贴纸链接或直接发贴纸）' },
    { command: 'settop', description: '设名片顶部图片签名横幅（回复图片或直接发图）' },
    { command: 'setbg', description: '设面板背景壁纸（回复图片或直接发图）' },
    { command: 'add', description: '添加表情包看图验证题（发贴纸再贴题目）' },
    { command: 'resetbadge', description: '恢复默认玫瑰票根徽章' },
    { command: 'cancel', description: '取消当前录入' },
  ];
  const supergroupAdminCommands = [
    { command: 'info', description: '查看当前话题访客资料与媒体统计' },
    { command: 'del', description: '撤回发给访客的上一条或引用消息' },
    { command: 'ban', description: '拉黑当前话题访客' },
    { command: 'unban', description: '解除拉黑' },
    { command: 'trust', description: '设为永久信任（免验证）' },
    { command: 'close', description: '结束当前对话' },
    { command: 'panel', description: '打开个人面板小程序' },
  ];
  return { privateCommands, groupCommands, adminPrivateCommands, supergroupAdminCommands };
}
export const WEBHOOK_UPDATES_REV = '1';
export const BOT_COMMANDS_REV = '2';
export const BOT_COMMANDS_REV_KEY = 'bot:commands_rev';
export const VISITOR_REACTION_LIMIT_PER_MIN = 10;
export const PROBATION_NOTIFY_COOLDOWN_SECONDS = 600;

const LOCAL_QUESTIONS = [
  { q: '冰融化后会变成什么？', ok: '水', bad: ['石头', '木头', '火'] },
  { q: '正常人有几只眼睛？', ok: '2', bad: ['1', '3', '4'] },
  { q: '以下哪个属于水果？', ok: '香蕉', bad: ['白菜', '猪肉', '大米'] },
  { q: '1 加 2 等于几？', ok: '3', bad: ['2', '4', '5'] },
  { q: '5 减 2 等于几？', ok: '3', bad: ['1', '2', '4'] },
  { q: '2 乘以 3 等于几？', ok: '6', bad: ['4', '5', '7'] },
  { q: '10 加 5 等于几？', ok: '15', bad: ['10', '12', '20'] },
  { q: '星期一的后面是星期几？', ok: '星期二', bad: ['星期日', '星期五', '星期三'] },
  { q: '鱼通常生活在哪里？', ok: '水里', bad: ['树上', '土里', '火里'] },
  { q: '太阳从哪个方向升起？', ok: '东方', bad: ['西方', '南方', '北方'] },
  { q: '晴朗的天空通常是什么颜色？', ok: '蓝色', bad: ['绿色', '红色', '紫色'] },
  { q: '我们用什么器官听声音？', ok: '耳朵', bad: ['眼睛', '鼻子', '嘴巴'] },
];

const EMOJI_ITEMS = [
  { icon: '🍓', label: '草莓' },
  { icon: '🍉', label: '西瓜' },
  { icon: '🍊', label: '橘子' },
  { icon: '🍌', label: '香蕉' },
  { icon: '🍇', label: '葡萄' },
  { icon: '🌹', label: '玫瑰花' },
  { icon: '🌻', label: '向日葵' },
  { icon: '🐱', label: '小猫' },
  { icon: '🐶', label: '小狗' },
  { icon: '🐼', label: '熊猫' },
  { icon: '🚀', label: '火箭' },
  { icon: '✈️', label: '飞机' },
  { icon: '🌙', label: '月亮' },
  { icon: '⭐', label: '星星' },
  { icon: '☂️', label: '雨伞' },
  { icon: '🎁', label: '礼物盒' },
  { icon: '🎧', label: '耳机' },
  { icon: '🍰', label: '蛋糕' },
];

const ODD_ONE_PAIRS = [
  ['🌸', '🌵'],
  ['🌕', '🌙'],
  ['🍎', '🍌'],
  ['🐱', '🐼'],
  ['💙', '💗'],
  ['🍀', '🍁'],
  ['⭐', '☁️'],
  ['🍩', '🍉'],
  ['🚀', '☂️'],
];

function randomInt(max) {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

function randomId(len = 10) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const HONEYPOT_BUTTON_TEXT = '🚫 防脚本陷阱 · 点此直接锁定';

/**
 * Generates an inline-button anti-spam challenge for either `emoji` (odd-one-out / semantic pick, 3x3)
 * or `quiz` (local commonsense 2x2).
 */
export function generateInlineChallenge(mode = 'emoji', verifyId = 'test', enableHoneypot = true, step = 0) {
  const stepSuffix = Number(step) > 0 ? `:${Math.trunc(Number(step))}` : '';
  const withTrap = (rows) =>
    enableHoneypot
      ? [...rows, [{ text: HONEYPOT_BUTTON_TEXT, callback_data: `v:${verifyId}:trap${stepSuffix}` }]]
      : rows;

  if (mode === 'quiz') {
    const q = LOCAL_QUESTIONS[randomInt(LOCAL_QUESTIONS.length)];
    const options = shuffle([q.ok, ...q.bad]);
    const correctIndex = options.indexOf(q.ok);
    const keyboard = withTrap([
      options.slice(0, 2).map((opt, idx) => ({ text: opt, callback_data: `v:${verifyId}:${idx}${stepSuffix}` })),
      options.slice(2, 4).map((opt, idx) => ({ text: opt, callback_data: `v:${verifyId}:${idx + 2}${stepSuffix}` })),
    ]);
    return {
      correctIndex,
      promptHtml: `🛡️ <b>首次联系需要简单人机验证</b>\n\n请问：<b>${escapeHtml(q.q)}</b>\n\n<i>验证通过后 30 天内免验证，消息将自动送达。</i>`,
      keyboard,
    };
  }

  // Default: `emoji` mode — randomly alternates between Odd-One-Out (3x3) and Semantic Emoji Pick (3x3)
  const useOddOneOut = randomInt(2) === 0;
  if (useOddOneOut) {
    const [common, odd] = ODD_ONE_PAIRS[randomInt(ODD_ONE_PAIRS.length)];
    const correctIndex = randomInt(9);
    const cells = Array.from({ length: 9 }, (_, i) => (i === correctIndex ? odd : common));
    const keyboard = withTrap(
      [0, 3, 6].map((rowStart) =>
        cells.slice(rowStart, rowStart + 3).map((icon, offset) => ({
          text: icon,
          callback_data: `v:${verifyId}:${rowStart + offset}${stepSuffix}`,
        }))
      )
    );
    return {
      correctIndex,
      promptHtml: `🎯 <b>极速人机验证（找不同）</b>\n\n请点击下方 <b>唯一不同</b> 的那个图标 👇\n\n<i>0 延迟秒过 · 通过后 30 天内免验证。</i>`,
      keyboard,
    };
  }

  const picked = shuffle(EMOJI_ITEMS).slice(0, 9);
  const correctIndex = randomInt(9);
  const target = picked[correctIndex];
  const keyboard = withTrap(
    [0, 3, 6].map((rowStart) =>
      picked.slice(rowStart, rowStart + 3).map((item, offset) => ({
        text: item.icon,
        callback_data: `v:${verifyId}:${rowStart + offset}${stepSuffix}`,
      }))
    )
  );
  return {
    correctIndex,
    promptHtml: `🎯 <b>极速人机验证（图标点选）</b>\n\n请点击下方表示「<b>${escapeHtml(target.label)}</b>」的图标 👇\n\n<i>0 延迟秒过 · 通过后 30 天内免验证。</i>`,
    keyboard,
  };
}

/**
 * Parses admin quiz line flexibly:
 * Supports `|` / `｜`, multi-line (`\n`), commas/slashes (`,`, `，`, `/`, `、`),
 * OR plain spaces (`题目 正确答案 错1 错2 错3`)!
 */
export function parseStickerQuizInput(raw = '') {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;

  let parts = [];
  if (/[|｜]/.test(cleaned)) {
    parts = cleaned.split(/[|｜]+/);
  } else if (/\r?\n/.test(cleaned)) {
    parts = cleaned.split(/\r?\n+/);
  } else if (/[,，/、;；]/.test(cleaned)) {
    parts = cleaned.split(/[,，/、;；]+/);
  } else {
    parts = cleaned.split(/\s+/);
  }

  parts = parts.map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) return null;

  const [question, answer, ...wrong] = parts;
  const uniqueWrong = Array.from(new Set(wrong.filter((w) => w && w !== answer))).slice(0, 3);
  if (!question || !answer || uniqueWrong.length === 0) return null;
  return {
    question: question.slice(0, 120),
    answer: answer.slice(0, 40),
    wrong: uniqueWrong.map((w) => w.slice(0, 40)),
  };
}

/**
 * Generates a custom Telegram Sticker Quiz challenge using the admin's collected stickers.
 */
export function generateStickerChallenge(
  stickerChallenges = [],
  verifyId = 'test',
  enableHoneypot = true,
  excludeId = '',
  step = 0
) {
  const valid = (stickerChallenges || []).filter(
    (c) => c?.fileId && c?.question && c?.answer && Array.isArray(c.wrong) && c.wrong.length > 0
  );
  if (valid.length === 0) return null;

  const pool = valid.length > 1 && excludeId ? valid.filter((c) => c.id !== excludeId) : valid;
  const chosen = pool[randomInt(pool.length)] || valid[0];
  const options = shuffle([chosen.answer, ...chosen.wrong.slice(0, 3)]);
  const correctIndex = options.indexOf(chosen.answer);
  const stepSuffix = Number(step) > 0 ? `:${Math.trunc(Number(step))}` : '';

  const rows = [];
  for (let i = 0; i < options.length; i += 2) {
    rows.push(
      options.slice(i, i + 2).map((opt, offset) => ({
        text: opt,
        callback_data: `v:${verifyId}:${i + offset}${stepSuffix}`,
      }))
    );
  }
  if (enableHoneypot) {
    rows.push([{ text: HONEYPOT_BUTTON_TEXT, callback_data: `v:${verifyId}:trap${stepSuffix}` }]);
  }

  return {
    challengeId: chosen.id || chosen.fileId,
    fileId: chosen.fileId,
    correctIndex,
    promptHtml: `🎭 <b>趣味表情包人机验证</b>\n\n看上面的表情包，回答：<b>${escapeHtml(chosen.question)}</b>\n\n<i>通过后 30 天内免验证，消息将自动送达。</i>`,
    keyboard: rows,
  };
}

function extractCommand(text = '') {
  const trimmed = String(text || '').trim();
  if (!trimmed.startsWith('/')) return null;
  const firstToken = trimmed.split(/\s+/)[0];
  const [cmdPart, mention] = firstToken.slice(1).split('@');
  const args = trimmed.slice(firstToken.length).trim();
  return { cmd: cmdPart.toLowerCase(), mention: (mention || '').toLowerCase(), args };
}

function serializePendingMessage(msg) {
  return {
    chatId: msg.chat.id,
    messageId: msg.message_id,
    preview: previewTextOfMessage(msg),
    text: msg.text || '',
    caption: msg.caption || '',
    entities: msg.entities || [],
    caption_entities: msg.caption_entities || [],
    photo: msg.photo || null,
    document: msg.document || null,
  };
}

export function buildVisitorCardText(detail, { linkName = true } = {}) {
  const statusMap = {
    banned: '🚫 已拉黑',
    trusted: '⭐ 永久信任',
    verified: '✅ 已验证',
    closed: '🔒 已结单',
    pending: '⏳ 待验证',
  };
  const safeUid = /^\d+$/.test(String(detail.userId || '')) ? String(detail.userId) : '';
  const displayNameHtml =
    linkName && safeUid
      ? `<a href="tg://user?id=${safeUid}"><b>${escapeHtml(detail.displayName)}</b></a>`
      : `<b>${escapeHtml(detail.displayName)}</b>`;
  const lines = [
    `👤 <b>访客资料卡</b>`,
    `━━━━━━━━━━━━━━━━`,
    `• 昵称：${displayNameHtml}`,
    `• 用户名：${detail.username ? `@${escapeHtml(detail.username)}` : '<i>未设置</i>'}`,
    `• UID：<code>${escapeHtml(String(detail.userId))}</code>`,
    `• 状态：${statusMap[detail.status] || detail.status}`,
    `• 聊天统计：共 <b>${detail.msg_count || 0}</b> 条（对方 ${detail.visitor_msg_count || 0} · 我 ${detail.admin_msg_count || 0}）`,
    `• 归档媒体：🖼️ ${detail.photo_count || 0} 图 · 🔗 ${detail.link_count || 0} 链`,
  ];
  if (detail.source) {
    lines.push(`• 来源：${escapeHtml(formatSourceLabel(detail.source))}`);
  }
  if (detail.note) {
    lines.push(`• 备注：${escapeHtml(detail.note)}`);
  }
  return lines.join('\n');
}

const TG_CAPTION_LIMIT = 1024;
const CARD_NOTE_CAPTION_MAX = 300;

// Telegram counts caption length on the parsed (visible) text, not the raw HTML.
function visibleTextLength(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|lt|gt|quot);/g, '_').length;
}

// Returns an HTML caption that fits Telegram's 1024-char limit, or null if it cannot fit.
export function buildVisitorCardCaption(detail) {
  const full = buildVisitorCardText(detail);
  if (visibleTextLength(full) <= TG_CAPTION_LIMIT) return full;

  const note = String(detail.note || '');
  if (note.length > CARD_NOTE_CAPTION_MAX) {
    const trimmed = buildVisitorCardText({ ...detail, note: `${note.slice(0, CARD_NOTE_CAPTION_MAX)}…` });
    if (visibleTextLength(trimmed) <= TG_CAPTION_LIMIT) return trimmed;
  }

  const withoutNote = buildVisitorCardText({ ...detail, note: '' });
  return visibleTextLength(withoutNote) <= TG_CAPTION_LIMIT ? withoutNote : null;
}

async function fetchVisitorAvatarFileId(env, userId) {
  const numericUid = Number(userId);
  if (!Number.isFinite(numericUid) || numericUid <= 0) return null;
  try {
    const photos = await tgCall(env, 'getUserProfilePhotos', {
      user_id: numericUid,
      limit: 1,
    });
    const sizes = photos?.result?.photos?.[0];
    if (!Array.isArray(sizes) || sizes.length === 0) return null;
    // Telegram returns photo sizes sorted from smallest to largest
    return sizes[sizes.length - 1]?.file_id || null;
  } catch {
    return null;
  }
}

async function sendVisitorCardMessage(env, chatId, threadId, requestOrigin, detail, config = null) {
  const text = buildVisitorCardText(detail);
  const isGroup = threadId !== null && threadId !== undefined;
  const threadPart = isGroup ? { message_thread_id: threadId } : {};
  const replyMarkup = buildVisitorModerationKeyboard(env, requestOrigin, detail, { isGroup });
  const cfg = config || (await loadPanelConfig(env));
  const wantPhoto = Boolean(cfg?.pmBot?.showVisitorAvatarInCard);

  const caption = wantPhoto ? buildVisitorCardCaption(detail) : null;
  if (caption) {
    const fileId = await fetchVisitorAvatarFileId(env, detail.userId);
    if (fileId) {
      try {
        return await tgCall(env, 'sendPhoto', {
          chat_id: chatId,
          ...threadPart,
          photo: fileId,
          caption,
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        });
      } catch {
        // Gracefully fall back to compact text card if sendPhoto fails
      }
    }
  }

  try {
    return await tgCall(env, 'sendMessage', {
      chat_id: chatId,
      ...threadPart,
      text,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    });
  } catch (err) {
    // Only fall back to plain-name card on Telegram 400 entity/mention/privacy rejections
    // (never resend on timeout, 429, 5xx, or `thread not found` so we never duplicate cards).
    const isMentionOrEntityError =
      Number(err?.code) === 400 &&
      /can't parse entities|entity|mention|user_privacy|privacy_restricted|user_id_invalid|user not found|peer_id_invalid/i.test(
        String(err?.message || '')
      );
    const fallbackText = isMentionOrEntityError ? buildVisitorCardText(detail, { linkName: false }) : text;
    if (isMentionOrEntityError && fallbackText !== text) {
      return tgCall(env, 'sendMessage', {
        chat_id: chatId,
        ...threadPart,
        text: fallbackText,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
    }
    throw err;
  }
}

function buildVisitorModerationKeyboard(env, requestOrigin, detail, { isGroup = true } = {}) {
  const uid = detail.userId;
  const profileBtn = buildPanelButton(
    env,
    requestOrigin,
    '🎫 查看完整资料卡 / 管理面板',
    isGroup
      ? { isGroup: true, startParam: `visitor_${uid}` }
      : { isGroup: false, query: `tab=visitors&uid=${encodeURIComponent(uid)}` }
  );

  const row2 = [
    detail.isBanned
      ? { text: '✅ 解除拉黑', callback_data: `mod:unban:${uid}` }
      : { text: '🚫 拉黑', callback_data: `mod:ban:${uid}` },
    detail.isTrusted
      ? { text: '🔄 重置验证', callback_data: `mod:reset:${uid}` }
      : { text: '⭐ 永久信任', callback_data: `mod:trust:${uid}` },
    detail.isClosed
      ? { text: '🔓 恢复对话', callback_data: `mod:open:${uid}` }
      : { text: '🔒 结单', callback_data: `mod:close:${uid}` },
  ];

  return { inline_keyboard: [[profileBtn], row2] };
}

export async function checkRateLimit(env, key, limit = 40, windowSec = 60, nowMs = Date.now()) {
  if (!env?.DB && !env?.TOPIC_MAP) return true;
  try {
    return await getStore(env).checkRateLimit(key, limit, windowSec, nowMs);
  } catch {
    // Fail-open on transient D1/KV errors so rate-limit outages never silently drop visitor messages
    return true;
  }
}

async function extractStickersFromMessage(env, msg) {
  const sources = [msg, msg.reply_to_message].filter(Boolean);

  for (const src of sources) {
    if (src.sticker?.file_id) {
      const normalized = normalizeStickerObject(src.sticker);
      if (normalized) return { stickers: [normalized], sourceLabel: 'TG 贴纸' };
    }
  }

  for (const src of sources) {
    const entities = [...(src.entities || []), ...(src.caption_entities || [])];
    const customIds = entities
      .filter((e) => e.type === 'custom_emoji' && e.custom_emoji_id)
      .map((e) => e.custom_emoji_id);
    if (customIds.length > 0) {
      const res = await tgCall(env, 'getCustomEmojiStickers', {
        custom_emoji_ids: customIds.slice(0, 12),
      });
      const stickers = (res?.result || []).map(normalizeStickerObject).filter(Boolean);
      if (stickers.length > 0) {
        return { stickers, sourceLabel: 'TG 收藏自定义表情' };
      }
    }
  }

  const rawText = String(msg.text || msg.caption || '').trim();
  const parsedCmd = extractCommand(rawText);
  const candidate = parsedCmd ? parsedCmd.args : rawText;
  const packName = parseStickerPackName(candidate);
  if (packName) {
    const res = await tgCall(env, 'getStickerSet', { name: packName });
    const set = res?.result;
    const stickers = (set?.stickers || []).slice(0, 12).map(normalizeStickerObject).filter(Boolean);
    if (stickers.length > 0) {
      return { stickers, sourceLabel: `贴纸包「${set?.title || packName}」` };
    }
  }

  return null;
}

const ALLOWED_WALLPAPER_DOC_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function extractWallpaperFromMessage(msg) {
  const candidates = [msg, msg?.reply_to_message].filter(Boolean);
  for (const target of candidates) {
    if (Array.isArray(target.photo) && target.photo.length > 0) {
      const largest = target.photo[target.photo.length - 1];
      if (largest?.file_id) {
        return {
          fileId: String(largest.file_id),
          fileSize: Number(largest.file_size || 0),
          isPhoto: true,
        };
      }
    }
    if (target.animation || target.video || target.sticker) {
      return {
        error: '壁纸暂不支持动图 / 视频 / 贴纸，请发送静态图片（推荐直接发照片，或 ≤ 8 MB 的 JPG/PNG/WebP/AVIF 原图）。',
      };
    }
    if (target.document?.file_id) {
      const mime = String(target.document.mime_type || '').toLowerCase().trim();
      const fileName = String(target.document.file_name || '').toLowerCase();
      const validExt = /\.(?:jpe?g|png|webp|avif)$/i.test(fileName);
      if (!ALLOWED_WALLPAPER_DOC_MIMES.has(mime) && !(mime === '' && validExt)) {
        return {
          error: '仅支持静态图片格式（JPG / PNG / WebP / AVIF），不支持动图、SVG 或其他文件。',
        };
      }
      const size = Number(target.document.file_size || 0);
      if (size > MAX_WALLPAPER_BYTES) {
        return {
          error: '图片文件超过 8 MB（手机端解码超大 5K 原图易发热掉帧）。建议直接以普通「照片」方式发送，或压缩为 2K WebP 后再发。',
        };
      }
      return {
        fileId: String(target.document.file_id),
        fileSize: size,
        isPhoto: false,
      };
    }
  }
  return null;
}

async function applyCapturedWallpaper(env, requestOrigin, chatId, captured, config) {
  const updatedAt = Date.now();
  const randId = `wp_${Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0')}`;
  const existingFiles = Array.isArray(config?.ui?.wallpaper?.files) ? config.ui.wallpaper.files : [];
  const nextFiles = [
    { id: randId, fileId: captured.fileId, updatedAt },
    ...existingFiles.filter((f) => f?.fileId && f.fileId !== captured.fileId),
  ].slice(0, 12);

  const saved = await savePanelConfig(
    env,
    {
      ui: {
        wallpaper: {
          mode: 'telegram',
          fileId: captured.fileId,
          files: nextFiles,
          updatedAt,
        },
      },
    },
    { allowServerWallpaper: true }
  );
  const count = saved.ui?.wallpaper?.files?.length || 1;
  const scopeLabel = saved.ui?.wallpaper?.scope === 'all' ? '全站页面' : '仅探针页（首屏零拖慢）';
  const galleryHint =
    count > 1
      ? `\n• 壁纸图库：共 <b>${count} 张</b>（每次打开自动随机轮换，发 <code>/setbg clear</code> 可清空）`
      : `\n• 💡 再发 <code>/setbg</code> 可继续追加多张壁纸（最多 12 张，自动随机轮换）`;
  const sizeHint =
    !captured.isPhoto && captured.fileSize > 4 * 1024 * 1024
      ? '\n\n💡 <i>提示：这张原图体积较大，若在手机端觉得加载偏慢，可改用普通「照片」发送或转成 2K WebP。</i>'
      : '';
  await tgCall(env, 'sendMessage', {
    chat_id: chatId,
    text: `🖼️ <b>自定义壁纸已生效！</b>\n\n• 当前范围：<b>${scopeLabel}</b>${galleryHint}\n• 可在小程序 <b>⚙️ 设置 → 名片与外观</b> 中切换全站/仅探针，或微调模糊度与遮罩浓度。${sizeHint}`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[buildPanelButton(env, requestOrigin, '⚙️ 打开设置微调壁纸', { isGroup: false, query: 'settings=profile' })]],
    },
  });
}

function pickOptimalBannerPhoto(photos = []) {
  const valid = photos.filter((p) => p?.file_id);
  if (valid.length === 0) return null;
  const sorted = [...valid].sort((a, b) => Number(a.width || 0) - Number(b.width || 0));
  return sorted.find((p) => Number(p.width || 0) >= 1280) || sorted[sorted.length - 1];
}

function extractBannerFromMessage(msg) {
  const candidates = [msg, msg?.reply_to_message].filter(Boolean);
  for (const target of candidates) {
    if (Array.isArray(target.photo) && target.photo.length > 0) {
      const chosen = pickOptimalBannerPhoto(target.photo);
      if (chosen?.file_id) {
        return {
          fileId: String(chosen.file_id),
          fileSize: Number(chosen.file_size || 0),
          width: Number(chosen.width || 0),
          height: Number(chosen.height || 0),
          isPhoto: true,
        };
      }
    }
    if (target.animation || target.video || target.sticker) {
      return {
        error: '签名横幅暂不支持动图 / 视频 / 贴纸，请发送静态图片（推荐直接发普通照片，或 ≤ 2 MB 的 JPG/PNG/WebP/AVIF 原图）。',
      };
    }
    if (target.document?.file_id) {
      const mime = String(target.document.mime_type || '').toLowerCase().trim();
      const fileName = String(target.document.file_name || '').toLowerCase();
      const validExt = /\.(?:jpe?g|png|webp|avif)$/i.test(fileName);
      if (!ALLOWED_WALLPAPER_DOC_MIMES.has(mime) && !(mime === '' && validExt)) {
        return {
          error: '仅支持静态图片格式（JPG / PNG / WebP / AVIF），不支持动图、SVG 或其他文件。',
        };
      }
      const size = Number(target.document.file_size || 0);
      if (size > MAX_BANNER_BYTES) {
        return {
          error: '签名横幅位于首屏，原图文件限制 ≤ 2 MB。建议直接以普通「照片」发送（Telegram 会自动优化为高清省流图），或压缩为 WebP 后再发。',
        };
      }
      return {
        fileId: String(target.document.file_id),
        fileSize: size,
        width: 0,
        height: 0,
        isPhoto: false,
      };
    }
  }
  return null;
}

async function applyCapturedBanner(env, requestOrigin, chatId, captured) {
  const updatedAt = Date.now();
  const randId = `bn_${Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0')}`;
  const width = Number(captured.width || 0);
  const height = Number(captured.height || 0);
  const ratio = width > 0 && height > 0 ? Number((width / height).toFixed(3)) : 0;
  const nextFiles = [
    {
      id: randId,
      fileId: captured.fileId,
      width,
      height,
      fx: 50,
      fy: 30,
      updatedAt,
    },
  ];

  await savePanelConfig(
    env,
    {
      ui: {
        banner: {
          mode: 'telegram',
          fileId: captured.fileId,
          files: nextFiles,
          fx: 50,
          fy: 30,
          ratio,
          updatedAt,
        },
      },
    },
    { allowServerBanner: true }
  );

  await tgCall(env, 'sendMessage', {
    chat_id: chatId,
    text: [
      `🎀 <b>名片顶部图片签名栏已生效！</b>`,
      ``,
      `• 已自动按人像友好焦点（偏上防裁头）适配外屏、分屏与宽屏比例。`,
      `• 可在小程序 <b>⚙️ 设置 → 名片与外观</b> 里轻点图片微调焦点位置，或发 <code>/settop clear</code> 关闭。`,
    ].join('\n'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[buildPanelButton(env, requestOrigin, '⚙️ 打开设置调整焦点', { isGroup: false, query: 'settings=banner' })]],
    },
  });
}

async function applyCapturedStickersAsBadge(env, requestOrigin, chatId, captured, config) {
  const primary = captured.stickers[0];
  const existingSaved = Array.isArray(config.profile?.emblem?.savedStickers)
    ? config.profile.emblem.savedStickers
    : [];

  const mergedSaved = [...captured.stickers, ...existingSaved].filter(
    (item, idx, arr) => item?.fileId && arr.findIndex((x) => x.fileId === item.fileId) === idx
  );

  await savePanelConfig(env, {
    profile: {
      emblem: {
        type: 'tg_sticker',
        fileId: primary.fileId,
        format: primary.format,
        emoji: primary.emoji || '',
        setName: primary.setName || '',
        savedStickers: mergedSaved.slice(0, 30),
      },
    },
  });

  const formatLabel =
    primary.format === 'tgs'
      ? '动态矢量 (.tgs)'
      : primary.format === 'webm'
        ? '动态视频 (.webm)'
        : '高清静态 (.webp)';

  const extraTip =
    captured.stickers.length > 1
      ? `\n同时已将本次捕获的 <b>${captured.stickers.length}</b> 枚徽章加入你的「收藏徽章库」，随时可在小程序设置里一键切换！`
      : '\n已自动加入你的「收藏徽章库」，可在小程序设置里随时切换。';

  await tgCall(env, 'sendMessage', {
    chat_id: chatId,
    text: `✨ <b>票根徽章已更新！</b>\n\n• 来源：${escapeHtml(captured.sourceLabel)}\n• 格式：${formatLabel}${extraTip}`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[buildPanelButton(env, requestOrigin, '🎫 立即打开面板预览效果', { isGroup: false })]],
    },
  });
}

async function ensureVisitorTopic(env, requestOrigin, tgUser, preview = '') {
  const supergroupId = await resolveSupergroupId(env);
  if (!supergroupId) {
    throw new Error('No Forum Supergroup bound');
  }

  const uid = String(tgUser.id);
  const existing = await getStore(env).getVisitor(uid);

  if (existing?.thread_id) {
    // Avoid rewriting `thread:{id}` on every incoming message (saves 1 KV write per visitor PM)
    const threadKey = `thread:${existing.thread_id}`;
    const mappedUid = await env.TOPIC_MAP.get(threadKey);
    if (mappedUid !== uid) {
      await env.TOPIC_MAP.put(threadKey, uid);
    }
    return { threadId: existing.thread_id, isNew: false };
  }

  const baseName = formatDisplayName({ ...tgUser, userId: uid }).slice(0, 32);
  const title = `${baseName} [${uid}]`.slice(0, 120);
  const created = await tgCall(env, 'createForumTopic', {
    chat_id: supergroupId,
    name: title,
    icon_color: 16478047, // 0xFB6F5F soft coral-rose topic icon color
  });

  const threadId = created.result.message_thread_id;
  const savedProfile = await upsertVisitorProfile(env, tgUser, {
    threadId,
    closed: false,
    lastPreview: preview,
  });
  await env.TOPIC_MAP.put(`thread:${threadId}`, uid);

  const detail = await getVisitorDetail(env, uid, supergroupId, savedProfile || undefined);
  if (detail) {
    await sendVisitorCardMessage(env, supergroupId, threadId, requestOrigin, detail);
  }

  return { threadId, isNew: true };
}

export function matchKeywordReply(text, rules = []) {
  const raw = String(text || '').trim();
  if (!raw || !Array.isArray(rules) || rules.length === 0) return null;
  const rawLower = raw.toLowerCase();

  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    const reply = String(rule.reply || '').trim();
    if (!reply) continue;
    const tokens = String(rule.keywords || '')
      .split(/[,，\n|]/)
      .map((k) => k.trim())
      .filter(Boolean);
    if (tokens.length === 0) continue;

    const isExact = rule.matchMode === 'exact';
    const matchedKeyword = tokens.find((kw) => {
      const kwLower = kw.toLowerCase();
      return isExact ? rawLower === kwLower : rawLower.includes(kwLower);
    });
    if (matchedKeyword) {
      return { rule: { ...rule, reply }, matchedKeyword };
    }
  }
  return null;
}

async function forwardMessageToTopic(env, requestOrigin, msg, knownPreview = undefined) {
  const supergroupId = await resolveSupergroupId(env);
  if (!supergroupId) return null;

  const user = msg.from;
  const uid = String(user.id);
  const preview = knownPreview !== undefined ? knownPreview : previewTextOfMessage(msg);

  let { threadId } = await ensureVisitorTopic(env, requestOrigin, user, preview);
  let copied = null;
  try {
    copied = await tgCall(env, 'copyMessage', {
      chat_id: supergroupId,
      message_thread_id: threadId,
      from_chat_id: msg.chat.id,
      message_id: msg.message_id,
    });
  } catch (err) {
    if (/thread not found|topic_deleted|message thread not found/i.test(String(err.message))) {
      const store = getStore(env);
      const rec = (await store.getVisitor(uid)) || { userId: uid };
      delete rec.thread_id;
      await store.putVisitor(uid, rec);
      await env.TOPIC_MAP.delete(`thread:${threadId}`);
      ({ threadId } = await ensureVisitorTopic(env, requestOrigin, user, preview));
      copied = await tgCall(env, 'copyMessage', {
        chat_id: supergroupId,
        message_thread_id: threadId,
        from_chat_id: msg.chat.id,
        message_id: msg.message_id,
      });
    } else {
      throw err;
    }
  }

  const topicMsgId = copied?.result?.message_id || null;
  const visitorPmId = Number(msg?.message_id);
  if (topicMsgId && (env.TOPIC_MAP || env.DB) && Number.isInteger(visitorPmId) && visitorPmId > 0) {
    // Reverse lookup for topic reactions (`message_reaction` does not carry `message_thread_id`).
    // Only visitor copies are written here; admin replies & panel mirrors are intentionally excluded.
    await getStore(env).putTopicMap(supergroupId, topicMsgId, uid, visitorPmId).catch(() => {});
  }

  return { supergroupId, threadId, topicMsgId };
}

async function processVisitorMessage(env, requestOrigin, msg, config = null) {
  if (msg.from?.is_bot) return;
  const cfg = config || (await loadPanelConfig(env));
  const pmBot = cfg.pmBot || {};
  // Replayed pending messages carry a placeholder preview (e.g. "[图片]") in `text`; match keywords
  // only against what the visitor actually typed.
  const msgText = String(msg.keywordText ?? (msg.text || msg.caption || '')).trim();
  const matched = msgText ? matchKeywordReply(msgText, pmBot.keywordReplies) : null;

  // 1. Keyword rule matched -> send tailored reply (and optionally deliver to admin inbox)
  if (matched) {
    let delivered = null;
    if (matched.rule.forwardToAdmin !== false) {
      delivered = await deliverVisitorMessage(env, requestOrigin, msg, {
        forwardToTopic: forwardMessageToTopic,
      });
    }
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      allow_sending_without_reply: true,
      text: matched.rule.reply,
    }).catch(() => {});

    if (delivered?.mode === 'topic' && delivered.supergroupId && delivered.threadId) {
      await tgCall(env, 'sendMessage', {
        chat_id: delivered.supergroupId,
        message_thread_id: delivered.threadId,
        text: `🤖 <i>已触发关键词自动回复（${escapeHtml(matched.matchedKeyword)}）</i>`,
        parse_mode: 'HTML',
        disable_notification: true,
      }).catch(() => {});
    } else if (delivered?.mode === 'dm' && delivered.delivered && delivered.ownerChatId) {
      const sentNote = await tgCall(env, 'sendMessage', {
        chat_id: delivered.ownerChatId,
        text: `🤖 <i>已触发关键词自动回复（${escapeHtml(matched.matchedKeyword)}）</i>`,
        parse_mode: 'HTML',
        disable_notification: true,
      }).catch(() => null);
      if (sentNote?.result?.message_id && msg.from?.id) {
        await saveDmMessageMap(env, sentNote.result.message_id, String(msg.from.id)).catch(() => {});
      }
    }
    return;
  }

  // 2. Normal visitor message -> deliver to active inbox (topic or owner DM)
  await deliverVisitorMessage(env, requestOrigin, msg, {
    forwardToTopic: forwardMessageToTopic,
  });

  // 3. Optional auto-reply with per-visitor KV cooldown (prevents spamming repeated receipts)
  // Temporary scene status auto-reply takes precedence when enabled, leaving permanent Settings auto-reply untouched.
  const statusAutoText = String(pmBot.statusAutoReplyText || '').trim();
  const generalAutoText = String(pmBot.autoReplyText || '').trim();
  const autoText =
    pmBot.statusAutoReplyEnabled && statusAutoText
      ? statusAutoText
      : pmBot.autoReplyEnabled && generalAutoText
        ? generalAutoText
        : '';
  if (autoText && msg.from?.id) {
    const uid = String(msg.from.id);
    const cdKey = `autoreply_cd:${uid}`;
    const inCooldown = env.TOPIC_MAP ? await env.TOPIC_MAP.get(cdKey) : null;
    if (!inCooldown) {
      const cdMinutes = Math.min(Math.max(Number(pmBot.autoReplyCooldownMinutes) || 30, 1), 1440);
      if (env.TOPIC_MAP) {
        await env.TOPIC_MAP.put(cdKey, '1', { expirationTtl: cdMinutes * 60 });
      }
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        reply_to_message_id: msg.message_id,
        allow_sending_without_reply: true,
        text: autoText,
      }).catch(() => {});
    }
  }
}

const REVIEW_LINK_SPLIT_RE =
  /((?:https?:\/\/|t\.me\/|telegram\.me\/|wa\.me\/)[^\s<>"'`\u4e00-\u9fa5，。！？；：】）)]+|\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:com|net|org|io|co|me|cc|tv|xyz|top|vip|shop|app|dev|cn|hk|tw|jp|uk|de|ru|ai|gg|ly|to|la|info|biz|site|online|club|pro|link|click)(?:\/[^\s<>"'`\u4e00-\u9fa5，。！？；：】）)]*)?)/gi;

function buildReviewPreview(msg = {}) {
  const text = String(msg.text || msg.caption || '').trim();
  if (text) return text.slice(0, 300);
  if (msg.photo) return '[图片]';
  if (msg.video) return '[视频]';
  if (msg.voice) return '[语音]';
  if (msg.animation) return '[动画]';
  if (msg.sticker) return `[贴纸 ${msg.sticker.emoji || ''}]`.trim();
  if (msg.document) return `[文件 ${msg.document.file_name || ''}]`.trim();
  return '[消息]';
}

export function formatSafeReviewPreviewHtml(preview = '') {
  const input = String(preview || '');
  if (!input) return '';
  let out = '';
  let lastIndex = 0;
  REVIEW_LINK_SPLIT_RE.lastIndex = 0;
  let m;
  while ((m = REVIEW_LINK_SPLIT_RE.exec(input)) !== null) {
    if (m.index > lastIndex) {
      out += escapeHtml(input.slice(lastIndex, m.index));
    }
    out += `<code>${escapeHtml(m[0])}</code>`;
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < input.length) {
    out += escapeHtml(input.slice(lastIndex));
  }
  return out;
}

/**
 * Starts the new-visitor probation window when a visitor passes human verification.
 * Admins, permanently trusted visitors, and disabled probation are skipped.
 */
export async function startVisitorProbation(env, userId, config = null, options = {}) {
  if (!env?.TOPIC_MAP) return null;
  const uid = String(userId || '').trim();
  if (!/^\d+$/.test(uid)) return null;
  const cfg = config || (await loadPanelConfig(env));
  const prob = cfg?.pmBot?.probation;
  if (prob?.enabled === false) return null;
  if (await isUserAdmin(env, uid, tgCall)) return null;
  const prevVerified =
    options.prevVerified !== undefined ? options.prevVerified : await env.TOPIC_MAP.get(`verified:${uid}`);
  if (prevVerified === 'trusted') return null;

  const maxMessages = Math.min(Math.max(Math.round(Number(prob?.maxMessages) || 3), 1), 20);
  const hours = Math.min(Math.max(Math.round(Number(prob?.hours) || 24), 1), 168);
  const ttlSeconds = hours * 3600;
  const state = { left: maxMessages, until: Date.now() + ttlSeconds * 1000 };
  await safePutJSON(env.TOPIC_MAP, `probation:${uid}`, state, { expirationTtl: ttlSeconds });
  return state;
}

async function sendPendingReviewNotice(env, requestOrigin, tgUser, preview, reasons = []) {
  const uid = String(tgUser?.id || '').trim();
  if (!env?.TOPIC_MAP || !/^\d+$/.test(uid)) return { notified: false };

  const cdKey = `rv_notify_cd:${uid}`;
  const alreadyNotified = await env.TOPIC_MAP.get(cdKey);
  if (alreadyNotified) {
    return { notified: false, deduplicated: true };
  }

  const supergroupId = await resolveSupergroupId(env);
  const mode = await resolveInboxMode(env, supergroupId);
  if (mode === 'off') {
    return { notified: false, mode: 'off' };
  }

  const displayName = formatDisplayName({ ...tgUser, userId: uid });
  const reasonText = formatProbationReasons(reasons);
  const lines = [
    '🛡️ <b>新访客消息待审核</b>',
    ...(mode === 'dm' ? [`访客：${escapeHtml(displayName)} · <code>${escapeHtml(uid)}</code>`] : []),
    `原因：${escapeHtml(reasonText)}`,
    `内容：${formatSafeReviewPreviewHtml(preview)}`,
  ];
  const replyMarkup = {
    inline_keyboard: [
      [
        { text: '✅ 放行', callback_data: `rv:ok:${uid}` },
        { text: '🚫 拉黑', callback_data: `rv:ban:${uid}` },
      ],
    ],
  };

  await env.TOPIC_MAP.put(cdKey, '1', { expirationTtl: PROBATION_NOTIFY_COOLDOWN_SECONDS });

  if (mode === 'topic') {
    let { threadId } = await ensureVisitorTopic(env, requestOrigin, tgUser, '');
    const payload = {
      chat_id: supergroupId,
      message_thread_id: threadId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_notification: true,
      link_preview_options: { is_disabled: true },
      reply_markup: replyMarkup,
    };
    try {
      await tgCall(env, 'sendMessage', payload);
    } catch (err) {
      if (/thread not found|topic_deleted|message thread not found/i.test(String(err.message))) {
        const store = getStore(env);
        const rec = (await store.getVisitor(uid)) || { userId: uid };
        delete rec.thread_id;
        await store.putVisitor(uid, rec);
        await env.TOPIC_MAP.delete(`thread:${threadId}`);
        ({ threadId } = await ensureVisitorTopic(env, requestOrigin, tgUser, ''));
        await tgCall(env, 'sendMessage', { ...payload, message_thread_id: threadId });
      } else {
        throw err;
      }
    }
    return { notified: true, mode: 'topic', threadId };
  }

  const ownerId = getOwnerChatId(env);
  if (!ownerId) return { notified: false, mode: 'off' };
  const sent = await tgCall(env, 'sendMessage', {
    chat_id: Number(ownerId),
    text: lines.join('\n'),
    parse_mode: 'HTML',
    disable_notification: true,
    link_preview_options: { is_disabled: true },
    reply_markup: replyMarkup,
  });
  if (sent?.result?.message_id) {
    await saveDmMessageMap(env, sent.result.message_id, uid).catch(() => {});
  }
  return { notified: true, mode: 'dm', messageId: sent?.result?.message_id || null };
}

/**
 * Best-effort automatic ham collection when the owner replies to a visitor (D1-only, capped per UID).
 * Gives the local online learner real human conversation samples without requiring manual labeling.
 */
async function learnHamFromRepliedVisitor(env, targetUid, config = null) {
  if (!env?.DB || !targetUid) return;
  const uid = String(targetUid).trim();
  if (!/^\d+$/.test(uid)) return;
  const cfg = config || (await loadPanelConfig(env).catch(() => null));
  if (cfg?.pmBot?.smartFilter?.aiLearning === false) return;
  try {
    const row = await env.DB.prepare(
      `SELECT text FROM messages
       WHERE uid = ? AND sender = 'visitor' AND length(text) >= 4
       ORDER BY created_at DESC LIMIT 1`
    )
      .bind(uid)
      .first();
    const text = String(row?.text || '').trim();
    if (!text) return;
    const risk = assessIncomingRisk({ text }, cfg?.pmBot || {});
    if (risk.isBlockedKeyword || risk.isObviousSpamAd || risk.isPromoSpam) return;
    await recordLearningSample(env, {
      uid,
      text,
      label: 0,
      source: 'owner_replied',
      pmBotConfig: cfg?.pmBot || {},
    });
  } catch {
    // Non-blocking best-effort learning
  }
}

/**
 * Evaluates smart anti-spam silent interception for strangers (`admin_msg_count === 0 && !isTrusted`):
 *  1. `first_link`: first message containing any non-whitelisted URL (including dot-substituted URLs)
 *  2. `promo_spam`: multi-family commercial promo/sales signals
 *  3. `ai_spam`: D1 local online Logistic model (only when cold-start met, p >= 0.92, AND corroborated)
 *
 * Completely silent (zero sender reply, zero notification group ping, zero topic created, NEVER auto-bans).
 * Persisted as a 30-day recoverable hold surfaced directly inside Mini App 「拦截记录」.
 */
async function checkAndApplySmartHold(env, msg, config, { risk = null, rec = null, isTrusted = false } = {}) {
  if (!msg?.from?.id || msg.from.is_bot || isTrusted) return null;
  const sf = config?.pmBot?.smartFilter || {};
  if (sf.enabled === false && sf.blockFirstLink === false) return null;

  const isStranger = Number(rec?.admin_msg_count || 0) === 0;
  if (!isStranger) return null;

  const isFirstMessage = Number(rec?.visitor_msg_count || rec?.msg_count || 0) === 0;
  const ev = risk?.evidence || evaluateSpamEvidence(msg, config?.pmBot || {});
  const fullText = ev.surfaces?.combinedText || String(msg.text || msg.caption || '');
  const preview = buildReviewPreview(msg);

  let aiRes = { prob: null, shouldHold: false };
  if (env?.DB && sf.aiLearning !== false) {
    aiRes = await scoreMessageWithLocalModel(env, msg, ev, {
      isFirstMessage,
      pmBotConfig: config?.pmBot || {},
    }).catch(() => ({ prob: null, shouldHold: false }));
  }

  let holdReason = '';
  let holdDetail = '';
  let holdSignals = ev.families || [];

  if (sf.blockFirstLink !== false && isFirstMessage && ev.hasUnallowedLink) {
    holdReason = 'first_link';
    const primary = ev.urlScan?.primaryUnallowedUrl;
    const domLabel = primary?.registeredDomain || primary?.host || '外链';
    const riskTag = primary?.reasons?.[0] && primary.reasons[0] !== '外部链接' ? ` · ${primary.reasons[0]}` : '';
    holdDetail = `${domLabel}${riskTag}`;
  } else if (sf.enabled !== false && ev.isPromoSpam) {
    holdReason = 'promo_spam';
    holdDetail = ev.promoSignal || '多族推销特征';
  } else if (sf.enabled !== false && sf.aiLearning !== false && aiRes.shouldHold) {
    holdReason = 'ai_spam';
    const pct = Math.round((aiRes.prob || 0) * 100);
    holdDetail = `AI ${pct}%${ev.corroborationLabel ? ` · ${ev.corroborationLabel}` : ''}`;
    holdSignals = [...holdSignals, 'ai_model'];
  }

  if (!holdReason) return null;

  // Persist hold best-effort; even if storage fails transiently, still return `{ held: true }`
  // so intercepted spam is NEVER forwarded through to the owner.
  const held = await recordSpamHold(env, config, {
    user: msg.from,
    chatId: msg.chat?.id ?? msg.from.id,
    pmMessageId: msg.message_id || 0,
    reason: holdReason,
    detail: holdDetail,
    fullText,
    preview,
    aiScore: aiRes.prob,
    signals: holdSignals,
  }).catch(() => null);
  return { held: true, reason: holdReason, hold: held };
}

/**
 * Resolves a silently intercepted hold from Mini App 「拦截记录」:
 *  - `release` / `release_trust`: atomically claims hold (`held -> releasing`), replays original message
 *    to owner (with text fallback + profile count update), rolls back to `held` if delivery fails,
 *    unbans & clears probation, optionally permanently trusts visitor, and teaches local model `ham`.
 *  - `ban`: bans UID (propagating real errors) and teaches local model `spam`.
 *  - `undo`: removes learned sample & refits model cleanly; unbans if reverting a ban.
 */
export async function resolveSpamHold(env, requestOrigin, holdId, action, options = {}) {
  const cleanId = String(holdId || '').trim();
  if (!cleanId) throw new Error('缺少拦截记录 ID');
  if (!['release', 'release_trust', 'ban', 'undo'].includes(action)) {
    throw new Error('无效的操作类型');
  }

  const hold = await getSpamHoldById(env, cleanId);
  if (!hold) throw new Error('未找到该拦截记录');

  const uid = String(hold.uid || '').trim();
  const cfg = options.config || (await loadPanelConfig(env).catch(() => null));
  const aiLearningEnabled = cfg?.pmBot?.smartFilter?.aiLearning !== false;
  const learn = options.learn !== false && aiLearningEnabled;

  if (action === 'undo') {
    let modelStats = null;
    if (env?.DB) {
      const removed = await removeLearningSample(env, { holdId: hold.id });
      modelStats = removed?.stats || null;
    }
    let nextStatus = hold.status === 'released' ? 'released' : 'held';
    if (hold.status === 'banned' && /^\d+$/.test(uid)) {
      await applyVisitorAction(env, uid, 'unban');
      nextStatus = 'held';
    }
    await updateSpamHoldStatus(env, hold.id, { status: nextStatus, learnedLabel: '' });
    return {
      ok: true,
      action: 'undo',
      status: nextStatus,
      learnedLabel: '',
      banned: false,
      modelStats,
    };
  }

  if (action === 'ban') {
    if (/^\d+$/.test(uid)) {
      await applyVisitorAction(env, uid, 'ban');
    }
    const wantLearn = learn && Boolean(env?.DB) && Boolean(hold.fullText);
    let learnRes = null;
    if (wantLearn) {
      learnRes = await recordLearningSample(env, {
        uid,
        text: hold.fullText,
        label: 1,
        source: 'manual_ban',
        holdId: hold.id,
        previousReason: hold.reason,
        pmBotConfig: cfg?.pmBot || {},
      });
    }
    const learnedLabel = learnRes?.learned ? 'spam' : '';
    await updateSpamHoldStatus(env, hold.id, { status: 'banned', learnedLabel });
    return {
      ok: true,
      action: 'ban',
      status: 'banned',
      learnedLabel,
      banned: true,
      learned: Boolean(learnRes?.learned),
      modelStats: learnRes?.stats || null,
    };
  }

  // `release` or `release_trust`
  if (hold.status === 'released' || hold.status === 'releasing') {
    return {
      ok: true,
      action,
      alreadyReleased: true,
      delivered: false,
      status: hold.status,
      learnedLabel: hold.learnedLabel || '',
      banned: false,
      trusted: action === 'release_trust',
      learned: false,
      modelStats: null,
    };
  }

  // Atomic CAS claim prevents concurrent double-taps from double-delivering the same message
  const claimed = await claimSpamHoldForRelease(env, hold.id);
  if (!claimed) {
    return {
      ok: true,
      action,
      alreadyReleased: true,
      delivered: false,
      status: 'released',
      learnedLabel: hold.learnedLabel || '',
      banned: false,
      trusted: false,
      learned: false,
      modelStats: null,
    };
  }

  let delivered = false;
  if (/^\d+$/.test(uid)) {
    const rec = await getStore(env).getVisitor(uid).catch(() => null);
    const fromUser = {
      id: Number(uid),
      first_name: hold.name || rec?.first_name || '',
      last_name: rec?.last_name || '',
      username: hold.username || rec?.username || '',
      language_code: rec?.language_code || '',
    };
    const syntheticMsg = {
      from: fromUser,
      chat: { id: Number(hold.chatId || uid) },
      message_id: Number(hold.pmMessageId || 0),
      text: hold.fullText || hold.preview || '',
    };

    if (syntheticMsg.message_id > 0) {
      const res = await deliverVisitorMessage(env, requestOrigin, syntheticMsg, {
        forwardToTopic: forwardMessageToTopic,
      }).catch(() => ({ delivered: false }));
      delivered = Boolean(res?.delivered);
    }

    // Fallback: if Telegram original message expired or was deleted, deliver full text cleanly into owner inbox
    // and increment visitor_msg_count so the next message won't loop back into `first_link`.
    if (!delivered && hold.fullText) {
      const supergroupId = await resolveSupergroupId(env);
      const mode = await resolveInboxMode(env, supergroupId);
      const fallbackText = `📩 <b>已从拦截记录放行消息</b>\n访客：${escapeHtml(formatDisplayName({ ...fromUser, userId: uid }))} (<code>${escapeHtml(uid)}</code>)\n\n${escapeHtml(hold.fullText)}`;
      if (mode === 'topic' && supergroupId) {
        const { threadId } = await ensureVisitorTopic(env, requestOrigin, fromUser, hold.preview || '').catch(() => ({}));
        if (threadId) {
          const sent = await tgCall(env, 'sendMessage', {
            chat_id: supergroupId,
            message_thread_id: threadId,
            text: fallbackText,
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
          }).catch(() => null);
          if (sent?.ok) {
            delivered = true;
            await upsertVisitorProfile(env, fromUser, {
              incrementMsg: true,
              lastPreview: hold.preview || hold.fullText.slice(0, 100),
              threadId,
            }).catch(() => {});
          }
        }
      } else if (mode === 'dm') {
        const ownerId = getOwnerChatId(env);
        if (ownerId) {
          const sent = await tgCall(env, 'sendMessage', {
            chat_id: Number(ownerId),
            text: fallbackText,
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true },
          }).catch(() => null);
          if (sent?.result?.message_id) {
            await saveDmMessageMap(env, sent.result.message_id, uid).catch(() => {});
            delivered = true;
            await upsertVisitorProfile(env, fromUser, {
              incrementMsg: true,
              lastPreview: hold.preview || hold.fullText.slice(0, 100),
            }).catch(() => {});
          }
        }
      }
    }
  }

  if (!delivered) {
    // Roll back claim so the owner can retry after fixing inbox/bot settings
    await updateSpamHoldStatus(env, hold.id, { status: 'held', learnedLabel: hold.learnedLabel || '' }).catch(() => {});
    throw new Error('消息补发失败（可能尚未绑定通知群或机器人未启动），记录已保留可稍后重试');
  }

  if (/^\d+$/.test(uid) && env?.TOPIC_MAP) {
    await env.TOPIC_MAP.delete(`banned:${uid}`).catch(() => {});
    await env.TOPIC_MAP.delete(`probation:${uid}`).catch(() => {});
    if (action === 'release_trust') {
      await env.TOPIC_MAP.put(`verified:${uid}`, 'trusted').catch(() => {});
    }
    await invalidateVisitorSummaryCache(env).catch(() => {});
  }

  let learnRes = null;
  if (learn && env?.DB && hold.fullText) {
    learnRes = await recordLearningSample(env, {
      uid,
      text: hold.fullText,
      label: 0,
      source: 'manual_release',
      holdId: hold.id,
      previousReason: hold.reason,
      pmBotConfig: cfg?.pmBot || {},
    });
  }
  const learnedLabel = learnRes?.learned ? 'ham' : '';
  await updateSpamHoldStatus(env, hold.id, { status: 'released', learnedLabel });

  return {
    ok: true,
    action,
    alreadyReleased: false,
    delivered: true,
    status: 'released',
    learnedLabel,
    banned: false,
    trusted: action === 'release_trust',
    learned: Boolean(learnRes?.learned),
    modelStats: learnRes?.stats || null,
  };
}

/**
 * Checks whether an incoming verified visitor message falls inside active probation.
 * Returns `true` when the message is held for admin review (caller MUST NOT forward).
 */
async function checkAndApplyProbation(env, requestOrigin, msg, config = null) {
  if (!env?.TOPIC_MAP || !msg?.from?.id || msg.from.is_bot) return false;
  const cfg = config || (await loadPanelConfig(env));
  if (cfg?.pmBot?.probation?.enabled === false) return false;

  const uid = String(msg.from.id);
  const probKey = `probation:${uid}`;
  const prob = await safeGetJSON(env.TOPIC_MAP, probKey, null);
  if (!prob) return false;

  const now = Date.now();
  const left = Number(prob.left);
  const until = Number(prob.until);
  if (!(left > 0) || (until > 0 && now >= until)) {
    await env.TOPIC_MAP.delete(probKey);
    return false;
  }

  const check = assessProbationRisk(msg, cfg.pmBot);
  if (check.isSuspicious) {
    const preview = buildReviewPreview(msg);
    await addPendingReviewMessage(env, msg.from, {
      pmMessageId: msg.message_id,
      chatId: msg.chat?.id ?? msg.from.id,
      preview,
      reasons: check.reasons,
      at: now,
    });
    // Default quiet mode: keep held probation messages inside Mini App "访客 → 待审核" only,
    // without creating garbage topics or forwarding ad copy to the notification group.
    if (cfg?.pmBot?.probation?.notifyInChat === true) {
      await sendPendingReviewNotice(env, requestOrigin, msg.from, preview, check.reasons).catch(() => {});
    }
    return true;
  }

  const nextLeft = left - 1;
  if (nextLeft <= 0 || (until > 0 && now >= until)) {
    await env.TOPIC_MAP.delete(probKey);
  } else {
    const remSec =
      until > 0
        ? Math.max(60, Math.ceil((until - now) / 1000))
        : Math.max(1, Number(cfg.pmBot?.probation?.hours || 24)) * 3600;
    await safePutJSON(env.TOPIC_MAP, probKey, { left: nextLeft, until }, { expirationTtl: remSec });
  }
  return false;
}

/**
 * Shared admin review handler used by both Telegram `rv:` callback buttons and
 * Mini App `POST /api/admin/visitors/:uid/review`.
 */
export async function reviewPendingVisitor(env, requestOrigin, targetUid, action, config = null) {
  const uid = String(targetUid || '').trim();
  if (!env?.TOPIC_MAP || !/^\d+$/.test(uid)) {
    throw new Error('无效的访客 UID');
  }
  if (action !== 'approve' && action !== 'ban') {
    throw new Error('无效的审核操作');
  }

  const cfg = config || (await loadPanelConfig(env));
  const rec = await getStore(env).getVisitor(uid);
  const pending = filterFreshPendingReview(rec?.pendingReview || []);

  if (pending.length === 0) {
    // Clean up any stale/expired pendingReview entries silently
    if (Array.isArray(rec?.pendingReview) && rec.pendingReview.length > 0) {
      await clearPendingReviewMessages(env, uid);
    }
    const visitor = await getVisitorDetail(env, uid);
    return { ok: true, alreadyHandled: true, action, deliveredCount: 0, visitor };
  }

  // Clear pending queue & probation first so concurrent button taps never double-deliver
  await clearPendingReviewMessages(env, uid);
  await env.TOPIC_MAP.delete(`probation:${uid}`);
  await env.TOPIC_MAP.delete(`rv_notify_cd:${uid}`);

  if (action === 'ban') {
    const visitor = await applyVisitorAction(env, uid, 'ban');
    const latestPending = pending[pending.length - 1];
    await recordBlockedSpam(env, cfg, {
      reason: 'probation_ban',
      uid,
      name: [rec?.first_name, rec?.last_name].filter(Boolean).join(' '),
      username: rec?.username || '',
      preview: latestPending?.preview || '',
    });
    if (env?.DB && cfg?.pmBot?.smartFilter?.aiLearning !== false && latestPending?.preview) {
      await recordLearningSample(env, {
        uid,
        text: latestPending.preview,
        label: 1,
        source: 'manual_ban',
        pmBotConfig: cfg?.pmBot || {},
      }).catch(() => {});
    }
    return { ok: true, alreadyHandled: false, action: 'ban', deliveredCount: 0, visitor };
  }

  const fromUser = {
    id: Number(uid),
    first_name: rec?.first_name || '',
    last_name: rec?.last_name || '',
    username: rec?.username || '',
    language_code: rec?.language_code || '',
  };

  let deliveredCount = 0;
  for (const item of pending) {
    const delivered = await deliverVisitorMessage(
      env,
      requestOrigin,
      {
        from: fromUser,
        chat: { id: Number(item.chatId || uid) },
        message_id: Number(item.pmMessageId),
        text: item.preview || '',
      },
      { forwardToTopic: forwardMessageToTopic }
    ).catch(() => ({ delivered: false }));
    if (delivered?.delivered) deliveredCount += 1;
  }

  if (env?.DB && cfg?.pmBot?.smartFilter?.aiLearning !== false && pending[0]?.preview) {
    await recordLearningSample(env, {
      uid,
      text: pending[0].preview,
      label: 0,
      source: 'manual_release',
      pmBotConfig: cfg?.pmBot || {},
    }).catch(() => {});
  }

  const visitor = await getVisitorDetail(env, uid);
  return { ok: true, alreadyHandled: false, action: 'approve', deliveredCount, visitor };
}

async function flushPendingMessages(env, requestOrigin, state, config = null) {
  const pending = Array.isArray(state.pending) ? state.pending : [];
  const cfg = config || (await loadPanelConfig(env));
  const uid = String(state?.user?.id || state?.userId || '');
  const skipProbation =
    !uid ||
    (await isUserAdmin(env, uid, tgCall)) ||
    (await env.TOPIC_MAP?.get(`verified:${uid}`)) === 'trusted';
  const rec = uid ? await getStore(env).getVisitor(uid).catch(() => null) : null;
  for (const item of pending) {
    const replayedMsg = {
      from: state.user,
      chat: { id: item.chatId },
      message_id: item.messageId,
      text: item.text || item.preview || '',
      keywordText: item.text || item.caption || '',
      caption: item.caption || '',
      entities: item.entities || [],
      caption_entities: item.caption_entities || [],
      photo: item.photo || null,
      document: item.document || null,
    };
    if (!skipProbation) {
      const replayRisk = assessIncomingRisk(replayedMsg, cfg.pmBot);
      const isEstablished = Number(rec?.admin_msg_count || 0) > 0;
      if (replayRisk.isBlockedKeyword || (replayRisk.isObviousSpamAd && !isEstablished)) {
        if (uid && env?.TOPIC_MAP) {
          await env.TOPIC_MAP.put(`banned:${uid}`, '1').catch(() => {});
        }
        await recordBlockedSpam(env, cfg, {
          reason: replayRisk.isBlockedKeyword ? 'keyword' : 'ad_blast',
          user: replayedMsg.from,
          detail: replayRisk.matchedKeyword || replayRisk.adBlastSignal || '',
          preview: replayedMsg.text || replayedMsg.caption || '',
        }).catch(() => {});
        return;
      }
      const smartHeld = await checkAndApplySmartHold(env, replayedMsg, cfg, {
        risk: replayRisk,
        rec,
        isTrusted: false,
      }).catch(() => null);
      if (smartHeld?.held) continue;
      const held = await checkAndApplyProbation(env, requestOrigin, replayedMsg, cfg).catch(() => false);
      if (held) continue;
    }
    await processVisitorMessage(env, requestOrigin, replayedMsg, cfg).catch(() => {});
  }
}

/**
 * Atomically claims a single-use verification key (nonce or session completion).
 * - On D1 (`env.DB` bound): uses SQLite atomic `INSERT ... ON CONFLICT DO UPDATE ... RETURNING count` (`limit = 1`),
 *   giving strict cross-isolate single-use guarantees.
 * - On KV-only deployments: combines synchronous in-isolate burst protection with KV rate-limit writes (best-effort
 *   across isolates due to Workers KV eventual consistency; bind D1 for strict cross-isolate atomicity).
 */
export async function claimVerifyOnce(env, claimKey, ttlSec = 600) {
  const cleanKey = String(claimKey || '').trim();
  if (!cleanKey) return false;
  const scopeObj = env?.DB || env?.TOPIC_MAP || null;
  if (!claimInIsolate(cleanKey, ttlSec * 1000, Date.now(), scopeObj)) {
    return false;
  }
  const store = getStore(env);
  if (store?.checkRateLimit) {
    return await store.checkRateLimit(cleanKey, 1, ttlSec);
  }
  return true;
}

/**
 * Completes a WebApp strict verification session (Cloudflare Turnstile or self-hosted curve drag)
 * from `/verify-submit`. Writes `verified:<uid>` (idempotent) before taking the atomic single-use
 * completion claim so a partial KV failure never traps a user as "alreadyCompleted", while racing
 * double-submits can never replay pending messages twice.
 */
export async function completeWebAppVerification(env, requestOrigin, verifyId, options = {}) {
  const state = await safeGetJSON(env.TOPIC_MAP, `chal:${verifyId}`, null);
  if (!state) {
    return { ok: false, error: '验证会话已过期，请重新发送消息' };
  }

  const method = options.method === 'curve_drag' || state.mode === 'curve_drag' ? 'curve_drag' : 'turnstile';
  const methodLabel = method === 'curve_drag' ? '曲线缺口人机验证' : 'Cloudflare 人机验证';
  const verifiedValue = method === 'curve_drag' ? 'curve_drag:v1' : 'turnstile:v1';

  const config = await loadPanelConfig(env);
  const ttlDays = Math.max(1, Number(config.pmBot.verifiedDays || 30));
  const hasPending = Array.isArray(state.pending) && state.pending.length > 0;
  const doneText = hasPending
    ? `✅ <b>${methodLabel}已通过！</b>您的消息已自动送达给主人，请耐心等待回复（也可继续直接打字补充）🌸`
    : `✅ <b>${methodLabel}已通过！</b>\n\n现在您可以直接在下方输入框打字（或发图片 / 语音）给主人留言啦 🌸`;
  const doneMarkup =
    !hasPending && config.pmBot.showPanelButtonInWelcome !== false
      ? { inline_keyboard: [[buildPanelButton(env, requestOrigin, '✨ 查看个人面板', { isGroup: false })]] }
      : undefined;

  const prevVerified = await env.TOPIC_MAP.get(`verified:${state.userId}`);
  if (prevVerified !== 'trusted') {
    await env.TOPIC_MAP.put(`verified:${state.userId}`, verifiedValue, { expirationTtl: ttlDays * 86400 });
    await startVisitorProbation(env, state.userId, config, { prevVerified });
    await invalidateVisitorSummaryCache(env).catch(() => {});
  }
  await env.TOPIC_MAP.delete(`needs_verify:${state.userId}`);
  await env.TOPIC_MAP.delete(`verify_cool:${state.userId}`);
  await env.TOPIC_MAP.delete(`verify_cool_hint:${state.userId}`);

  // Take atomic completion claim ONLY after visitor is safely marked verified, right before
  // deleting challenge state and replaying pending messages exactly once.
  const claimed = await claimVerifyOnce(env, `vclaim:done:${verifyId}`, 600);
  if (!claimed) {
    return { ok: true, alreadyCompleted: true };
  }

  await env.TOPIC_MAP.delete(`chal:${verifyId}`);
  await env.TOPIC_MAP.delete(`curve:${verifyId}`);
  await env.TOPIC_MAP.delete(`user_challenge:${state.userId}`);

  if (state.challengeChatId && state.challengeMessageId) {
    await tgCall(env, 'editMessageText', {
      chat_id: state.challengeChatId,
      message_id: state.challengeMessageId,
      text: doneText,
      parse_mode: 'HTML',
      ...(doneMarkup ? { reply_markup: doneMarkup } : {}),
    }).catch(() => {});
  } else if (state.user?.id) {
    await tgCall(env, 'sendMessage', {
      chat_id: Number(state.user.id),
      text: doneText,
      parse_mode: 'HTML',
      ...(doneMarkup ? { reply_markup: doneMarkup } : {}),
    }).catch(() => {});
  }

  await flushPendingMessages(env, requestOrigin, state, config);
  return { ok: true };
}

/**
 * Backward-compatible alias for Cloudflare Turnstile completion.
 */
export async function completeTurnstileVerification(env, requestOrigin, verifyId) {
  return completeWebAppVerification(env, requestOrigin, verifyId, { method: 'turnstile' });
}

/**
 * Handles a failed self-hosted curve-drag submission:
 * - Enforces atomic per-user failure tracking (`vfail:<uid>` via `store.checkRateLimit`) so concurrent
 *   refreshes or `/start` retries can never reset the failure budget.
 * - Writes new puzzle secret ONLY into dedicated `curve:<vid>` and keeps `user_challenge:<uid>` TTL in sync.
 */
export async function handleCurveVerifyFailure(env, verifyId, state, curveState, config, errorMessage = '') {
  const maxFails = Math.max(1, Number(config?.pmBot?.maxVerifyFailures || 2));
  const cooldownMins = Math.max(1, Number(config?.pmBot?.cooldownMinutes || 10));
  const nextFails = (Number(state?.failures) || 0) + 1;

  let atomicBudgetOk = true;
  if (maxFails <= 1) {
    atomicBudgetOk = false;
  } else {
    const store = getStore(env);
    if (store?.checkRateLimit) {
      atomicBudgetOk = await store.checkRateLimit(`vfail:${state.userId}`, maxFails - 1, cooldownMins * 60);
    }
  }

  if (!atomicBudgetOk || nextFails >= maxFails) {
    await env.TOPIC_MAP.put(`verify_cool:${state.userId}`, '1', { expirationTtl: cooldownMins * 60 });
    await env.TOPIC_MAP.delete(`verify_cool_hint:${state.userId}`);
    await env.TOPIC_MAP.delete(`chal:${verifyId}`);
    await env.TOPIC_MAP.delete(`curve:${verifyId}`);
    await env.TOPIC_MAP.delete(`user_challenge:${state.userId}`);
    await recordBlockedSpam(env, config, {
      reason: 'curve_fail',
      uid: state.userId,
      user: state.user,
      detail: `${maxFails}x`,
      preview: state.pending?.[0]?.preview || '',
    });

    if (state.challengeChatId && state.challengeMessageId) {
      await tgCall(env, 'editMessageText', {
        chat_id: state.challengeChatId,
        message_id: state.challengeMessageId,
        text: `⏳ <b>验证失败次数过多</b>，请于 ${cooldownMins} 分钟后再试。`,
        parse_mode: 'HTML',
      }).catch(() => {});
    }

    return {
      locked: true,
      attemptsLeft: 0,
      cooldownMinutes: cooldownMins,
      error: `连续验证失败 ${maxFails} 次，已进入 ${cooldownMins} 分钟冷却，请稍后再试`,
    };
  }

  const next = await generateCurveChallenge();
  const nextCurveState = {
    secret: next.secret,
    refreshCount: Number(curveState?.refreshCount ?? state?.refreshCount ?? 0),
    reopenCount: Number(curveState?.reopenCount || 0),
  };
  await safePutJSON(env.TOPIC_MAP, `curve:${verifyId}`, nextCurveState, { expirationTtl: 300 });
  await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, { ...state, failures: nextFails }, { expirationTtl: 300 });
  await env.TOPIC_MAP.put(`user_challenge:${state.userId}`, verifyId, { expirationTtl: 300 }).catch(() => {});

  return {
    locked: false,
    attemptsLeft: Math.max(1, maxFails - nextFails),
    nextPuzzle: next.client,
    error: errorMessage || '位置差了一点点，已换一道新曲线，请重试',
  };
}

function buildDigitCaptchaCaption({ welcomeHeaderHtml = '', prefixHtml = '' } = {}) {
  const core = [
    '🔢 <b>请从左到右输入 5 个深蓝色大数字，跳过灰色小数字。</b>',
    '',
    '<i>2 分钟内有效，15 秒后可发 /start 或点下方按钮换图。</i>',
  ].join('\n');
  const full = `${welcomeHeaderHtml}${prefixHtml}${core}`;
  if (visibleTextLength(full) <= TG_CAPTION_LIMIT) return full;
  return `${prefixHtml}${core}`;
}

async function sendDigitCaptchaPhoto(env, chatId, pngBytes, captionHtml, verifyId) {
  const fd = new FormData();
  fd.append('chat_id', String(chatId));
  fd.append('photo', new Blob([pngBytes], { type: 'image/png' }), 'captcha.png');
  fd.append('caption', captionHtml);
  fd.append('parse_mode', 'HTML');
  fd.append(
    'reply_markup',
    JSON.stringify({
      inline_keyboard: [[{ text: '🔄 换一张图片', callback_data: `v:${verifyId}:refresh` }]],
    })
  );
  return tgCallForm(env, 'sendPhoto', fd);
}

/**
 * Handles a visitor's text digit submission against an active `image_code` challenge.
 * Enforces atomic completion (`vclaim:done`) and atomic failure budgets (`vfail:<uid>`).
 */
async function handleDigitCaptchaSubmission(env, requestOrigin, msg, config, verifyId, state, candidate) {
  const nowMs = Date.now();
  const uid = String(state.userId);

  // Atomic per-image attempt lock defeats parallel burst guessing against the same captcha image
  const tryClaimed = await claimVerifyOnce(
    env,
    `vclaim:imgtry:${verifyId}:${Number(state.failures || 0)}:${Number(state.issuedAt || 0)}`,
    60
  );
  if (!tryClaimed) {
    return;
  }

  if (candidate === String(state.code || '')) {
    const ttlDays = Math.max(1, Number(config.pmBot.verifiedDays || 30));
    const prevVerified = await env.TOPIC_MAP.get(`verified:${uid}`);
    if (prevVerified !== 'trusted') {
      await env.TOPIC_MAP.put(`verified:${uid}`, 'image_code:v1', {
        expirationTtl: ttlDays * 86400,
      });
      await startVisitorProbation(env, uid, config, { prevVerified });
      await invalidateVisitorSummaryCache(env).catch(() => {});
    }
    await env.TOPIC_MAP.delete(`needs_verify:${uid}`);
    await env.TOPIC_MAP.delete(`verify_cool:${uid}`);
    await env.TOPIC_MAP.delete(`verify_cool_hint:${uid}`);

    const doneClaimed = await claimVerifyOnce(env, `vclaim:done:${verifyId}`, 600);
    if (!doneClaimed) {
      return;
    }

    await env.TOPIC_MAP.delete(`chal:${verifyId}`);
    await env.TOPIC_MAP.delete(`user_challenge:${uid}`);

    if (state.challengeChatId && state.challengeMessageId) {
      await tgCall(env, 'editMessageReplyMarkup', {
        chat_id: state.challengeChatId,
        message_id: state.challengeMessageId,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {});
    }

    const hasPending = Array.isArray(state.pending) && state.pending.length > 0;
    const doneText = hasPending
      ? '✅ <b>图形验证码已通过！</b>您的消息已自动送达给主人，请耐心等待回复（也可继续直接打字补充）🌸'
      : '✅ <b>图形验证码已通过！</b>\n\n现在您可以直接在下方输入框打字（或发图片 / 语音）给主人留言啦 🌸';
    const doneMarkup =
      !hasPending && config.pmBot.showPanelButtonInWelcome !== false
        ? { inline_keyboard: [[buildPanelButton(env, requestOrigin, '✨ 查看个人面板', { isGroup: false })]] }
        : undefined;

    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      text: doneText,
      parse_mode: 'HTML',
      ...(doneMarkup ? { reply_markup: doneMarkup } : {}),
    }).catch(() => {});

    await flushPendingMessages(env, requestOrigin, state, config);
    return;
  }

  // Wrong digit sequence -> consume failure budget & issue a fresh image (or lock out)
  const maxFails = Math.max(1, Number(config.pmBot.maxVerifyFailures || 2));
  const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
  const nextFails = (Number(state.failures) || 0) + 1;

  let atomicBudgetOk = true;
  if (maxFails <= 1) {
    atomicBudgetOk = false;
  } else {
    const store = getStore(env);
    if (store?.checkRateLimit) {
      atomicBudgetOk = await store.checkRateLimit(`vfail:${uid}`, maxFails - 1, cooldownMins * 60);
    }
  }

  if (!atomicBudgetOk || nextFails >= maxFails) {
    await env.TOPIC_MAP.put(`verify_cool:${uid}`, '1', { expirationTtl: cooldownMins * 60 });
    await env.TOPIC_MAP.delete(`verify_cool_hint:${uid}`);
    await env.TOPIC_MAP.delete(`chal:${verifyId}`);
    await env.TOPIC_MAP.delete(`user_challenge:${uid}`);
    await recordBlockedSpam(env, config, {
      reason: 'image_code_fail',
      uid,
      user: msg.from || state.user,
      detail: `${maxFails}x`,
      preview: state.pending?.[0]?.preview || '',
    });
    if (state.challengeChatId && state.challengeMessageId) {
      await tgCall(env, 'editMessageReplyMarkup', {
        chat_id: state.challengeChatId,
        message_id: state.challengeMessageId,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {});
    }
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      text: `⏳ <b>验证失败次数过多</b>，请于 ${cooldownMins} 分钟后再试。`,
      parse_mode: 'HTML',
    }).catch(() => {});
    return;
  }

  // Still has attempts remaining -> delete old photo and send a brand-new captcha image
  const remaining = Math.max(1, maxFails - nextFails);
  const nextCap = await generateDigitCaptcha();
  if (state.challengeChatId && state.challengeMessageId) {
    await tgCall(env, 'deleteMessage', {
      chat_id: state.challengeChatId,
      message_id: state.challengeMessageId,
    }).catch(() => {});
  }
  const caption = buildDigitCaptchaCaption({
    prefixHtml: `❌ 输入有误，已换一张新图（还剩 <b>${remaining}</b> 次机会）。\n\n`,
  });
  const sent = await sendDigitCaptchaPhoto(env, msg.chat.id, nextCap.pngBytes, caption, verifyId);
  const nextState = {
    ...state,
    code: nextCap.code,
    failures: nextFails,
    issuedAt: nowMs,
    expiresAt: nowMs + DIGIT_CAPTCHA_TTL_SEC * 1000,
    challengeChatId: msg.chat.id,
    challengeMessageId: sent?.result?.message_id || null,
  };
  await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, nextState, { expirationTtl: DIGIT_CAPTCHA_TTL_SEC });
  await env.TOPIC_MAP.put(`user_challenge:${uid}`, verifyId, { expirationTtl: DIGIT_CAPTCHA_TTL_SEC });
}

async function startVerificationChallenge(env, requestOrigin, msg, config, risk = null, options = {}) {
  const { fromStart = false, refreshExisting = false } = options;
  const uid = String(msg.from.id);
  const nowMs = Date.now();

  // Check cooldown lock (after repeated failed attempts or honeypot trigger)
  const inCooldown = await env.TOPIC_MAP.get(`verify_cool:${uid}`);
  if (inCooldown) {
    const hinted = await env.TOPIC_MAP.get(`verify_cool_hint:${uid}`);
    if (!hinted) {
      const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
      await env.TOPIC_MAP.put(`verify_cool_hint:${uid}`, '1', { expirationTtl: cooldownMins * 60 });
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: '⏳ 人机验证仍在冷却中，请稍等几分钟后再发送消息重新验证。',
      }).catch(() => {});
    }
    return;
  }

  // Carried over when a challenge is refreshed via /start or the Mini App PM button, so re-issuing a
  // challenge can never reset the failure counter (which would allow unlimited guessing) or drop queued messages.
  let carriedFailures = 0;
  let carriedRefreshes = 0;
  let carriedPending = [];
  let carriedEscalation = false;
  let carriedTurnstileFallback = '';
  let expiredImageCodeNotice = false;
  const existingChalId = await env.TOPIC_MAP.get(`user_challenge:${uid}`);
  if (existingChalId) {
    const existingState = await safeGetJSON(env.TOPIC_MAP, `chal:${existingChalId}`, null);
    if (existingState && existingState.mode === 'image_code') {
      const isExpired = Number(existingState.expiresAt || 0) > 0 && nowMs >= Number(existingState.expiresAt);
      if (!isExpired && (fromStart || refreshExisting)) {
        const elapsedMs = nowMs - Number(existingState.issuedAt || 0);
        if (elapsedMs < DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS) {
          const waitSec = Math.max(1, Math.ceil((DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS - elapsedMs) / 1000));
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: `⏳ 请等待 ${waitSec} 秒后再发 /start 换图，或直接输入上方图片中的 5 个深蓝色大数字。`,
          }).catch(() => {});
          return;
        }
        if (Number(existingState.refreshCount || 0) >= DIGIT_CAPTCHA_MAX_REFRESHES) {
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: '🔢 已达本次换图上限，请直接输入上方图片中的 5 个深蓝色大数字（跳过灰色小数字）。',
          }).catch(() => {});
          return;
        }
      } else if (!isExpired && !fromStart && !refreshExisting) {
        // Pure-text numeric message counts as a verification attempt (never queued as chat message)
        const hasMedia = Boolean(msg.photo || msg.document || msg.video || msg.sticker || msg.audio || msg.voice);
        const candidate = !hasMedia ? normalizeDigitCaptchaAnswer(msg.text || '') : null;
        if (candidate !== null) {
          await handleDigitCaptchaSubmission(env, requestOrigin, msg, config, existingChalId, existingState, candidate);
          return;
        }
        // Regular chat message while image captcha is active -> queue (up to 3) & remind user
        if (!risk?.isHighRisk) {
          const pending = Array.isArray(existingState.pending) ? existingState.pending : [];
          if (pending.length < 3) {
            pending.push(serializePendingMessage(msg));
            existingState.pending = pending;
            const remainSec = Math.max(60, Math.ceil((Number(existingState.expiresAt || nowMs) - nowMs) / 1000));
            await safePutJSON(env.TOPIC_MAP, `chal:${existingChalId}`, existingState, { expirationTtl: remainSec });
          }
        }
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: '🔢 请先从左到右输入上方图片中的 5 个深蓝色大数字（跳过灰色小数字），通过后会自动送达您的消息。',
        });
        return;
      } else if (isExpired) {
        expiredImageCodeNotice = true;
      }
    } else if (existingState && !fromStart && !refreshExisting) {
      // Do not queue suspicious forwarded/link ad payloads before verification
      if (!risk?.isHighRisk) {
        const pending = Array.isArray(existingState.pending) ? existingState.pending : [];
        if (pending.length < 3) {
          pending.push(serializePendingMessage(msg));
          existingState.pending = pending;
          await safePutJSON(env.TOPIC_MAP, `chal:${existingChalId}`, existingState, { expirationTtl: 300 });
        }
      }
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: '🛡️ 请先点击上方验证按钮完成人机核验，通过后会自动送达您的消息。',
      });
      return;
    }
    if (existingState) {
      carriedFailures = Number(existingState.failures) || 0;
      const existingCurve =
        existingState.mode === 'curve_drag'
          ? await safeGetJSON(env.TOPIC_MAP, `curve:${existingChalId}`, null)
          : null;
      carriedRefreshes = Math.max(
        Number(existingCurve?.refreshCount || 0),
        Number(existingState.refreshCount || 0)
      );
      if (existingState.mode === 'image_code') {
        carriedRefreshes = expiredImageCodeNotice ? 0 : carriedRefreshes + 1;
      }
      // A visitor already escalated to strict verification must not downgrade by re-sending /start
      carriedEscalation = Boolean(existingState.escalated);
      // Visitor whose Turnstile widget failed and fell back to curve_drag must not be sent back to Turnstile
      carriedTurnstileFallback = existingState.turnstileFallback || '';
      carriedPending = Array.isArray(existingState.pending) ? existingState.pending.slice(0, 3) : [];
      await env.TOPIC_MAP.delete(`chal:${existingChalId}`);
      await env.TOPIC_MAP.delete(`curve:${existingChalId}`);
      if (existingState.welcomePhotoMessageId && existingState.challengeChatId) {
        await tgCall(env, 'deleteMessage', {
          chat_id: existingState.challengeChatId,
          message_id: existingState.welcomePhotoMessageId,
        }).catch(() => {});
      }
      if (existingState.stickerMessageId && existingState.challengeChatId) {
        await tgCall(env, 'deleteMessage', {
          chat_id: existingState.challengeChatId,
          message_id: existingState.stickerMessageId,
        }).catch(() => {});
      }
      if (existingState.challengeMessageId && existingState.challengeChatId) {
        await tgCall(env, 'deleteMessage', {
          chat_id: existingState.challengeChatId,
          message_id: existingState.challengeMessageId,
        }).catch(() => {});
      }
    }
  }

  const desiredMode = config.pmBot.verificationMode || 'emoji';
  const turnstileReady = Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
  const hasStickerBank =
    Array.isArray(config.pmBot.stickerChallenges) && config.pmBot.stickerChallenges.length > 0;
  // Smart escalation upgrades high-risk spam to Turnstile when keys exist,
  // or to zero-key self-hosted curve_drag when Turnstile keys are absent.
  const escalateTo = turnstileReady ? 'turnstile' : 'curve_drag';
  const shouldEscalate = Boolean(
    carriedEscalation || (config.pmBot.smartEscalation !== false && risk?.isHighRisk)
  );
  let mode = shouldEscalate ? escalateTo : desiredMode;
  if (mode === 'turnstile' && (!turnstileReady || carriedTurnstileFallback)) mode = 'curve_drag';
  if (mode === 'sticker_quiz' && !hasStickerBank) mode = 'emoji';
  const verifyId = randomId(12);

  // Never pre-queue `/start` commands or high-risk ad payloads
  const initialPending = [
    ...carriedPending,
    ...(fromStart || risk?.isHighRisk ? [] : [serializePendingMessage(msg)]),
  ].slice(0, 3);

  // Optional owner welcome header/photo when triggered from `/start` or Mini App PM button
  let welcomeHeaderHtml = '';
  let welcomePhotoMessageId = null;
  if (fromStart && config.pmBot.enableStartWelcome !== false) {
    const rawWelcome = String(config.pmBot.welcomeText || '').trim().slice(0, 500);
    const welcomeImg = String(config.pmBot.welcomeImageUrl || '').trim();
    const titleHtml = `🌸 <b>${escapeHtml(config.profile.displayName || 'RosePanel')}</b>`;
    if (welcomeImg) {
      const sentPhoto = await tgCall(env, 'sendPhoto', {
        chat_id: msg.chat.id,
        photo: welcomeImg,
        caption: rawWelcome ? `${titleHtml}\n\n${escapeHtml(rawWelcome)}` : titleHtml,
        parse_mode: 'HTML',
      }).catch(() => null);
      welcomePhotoMessageId = sentPhoto?.result?.message_id || null;
      if (!sentPhoto && rawWelcome) {
        welcomeHeaderHtml = `${titleHtml}\n${escapeHtml(rawWelcome)}\n━━━━━━━━━━━━━━━━\n`;
      }
    } else if (rawWelcome) {
      welcomeHeaderHtml = `${titleHtml}\n${escapeHtml(rawWelcome)}\n━━━━━━━━━━━━━━━━\n`;
    }
  }

  const baseState = {
    mode,
    userId: uid,
    failures: carriedFailures,
    escalated: shouldEscalate,
    ...(carriedTurnstileFallback ? { turnstileFallback: carriedTurnstileFallback } : {}),
    challengeChatId: msg.chat.id,
    welcomePhotoMessageId,
    user: {
      id: msg.from.id,
      first_name: msg.from.first_name || '',
      last_name: msg.from.last_name || '',
      username: msg.from.username || '',
      language_code: msg.from.language_code || '',
    },
    pending: initialPending,
  };

  // Strict WebApp Verification: Cloudflare Turnstile OR Self-Hosted Broken-Curve Drag (`curve_drag`)
  // Puzzle PNGs for `curve_drag` are generated lazily when `/verify` loads so webhooks stay instant.
  if (mode === 'turnstile' || mode === 'curve_drag') {
    const verifyUrl = `${requestOrigin.replace(/\/$/, '')}/verify?vid=${encodeURIComponent(verifyId)}`;
    const isCurve = mode === 'curve_drag';
    const providerName = isCurve ? '曲线缺口拖拽验证' : 'Cloudflare 人机核验';
    const coreNotice = shouldEscalate
      ? risk?.isMedia
        ? `🛡️ <b>安全验证（拦截首条图片/媒体）</b>\n\n为防广告海报骚扰，首次联系请先完成${providerName}，通过后再发送图片或消息。`
        : `🛡️ <b>安全验证（触发智能风控升级）</b>\n\n检测到消息含转发/外链或异常特征，请先完成${providerName}，通过后重新发送正常消息即可联系站长。`
      : fromStart
        ? isCurve
          ? '〰️ <b>首次联系请先完成曲线补全验证</b>\n\n点击下方按钮拖动补全缺口曲线后，即可直接在输入框打字给主人发消息。'
          : '🛡️ <b>首次联系请先完成人机验证</b>\n\n点击下方按钮完成核验后，即可直接在输入框打字给主人发消息。'
        : isCurve
          ? '〰️ <b>安全验证（曲线缺口拖拽）</b>\n\n请点击下方按钮拖动补全缺口曲线，验证通过后您的消息将自动送达。'
          : '🛡️ <b>安全验证（严格模式）</b>\n\n请点击下方按钮完成 Cloudflare 人机核验，验证通过后您的消息将自动送达。';
    const btnText = isCurve ? '〰️ 点击拖动补全曲线验证' : '🛡️ 点击完成人机验证';
    const sent = await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      text: `${welcomeHeaderHtml}${coreNotice}`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: btnText, web_app: { url: verifyUrl } }]],
      },
    });
    baseState.challengeMessageId = sent?.result?.message_id || null;
    if (isCurve) {
      baseState.refreshCount = carriedRefreshes;
    }
    await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, baseState, { expirationTtl: 300 });
    await env.TOPIC_MAP.put(`user_challenge:${uid}`, verifyId, { expirationTtl: 300 });
    return;
  }

  // Self-Hosted Image Digit Captcha Mode (`image_code`): 5 large dark-blue digits + 3 small gray distractors
  if (mode === 'image_code') {
    const cap = await generateDigitCaptcha();
    const prefixHtml = expiredImageCodeNotice
      ? '⏰ 上一张验证码已过期，已为您发送新图片。\n\n'
      : '';
    const captionHtml = buildDigitCaptchaCaption({ welcomeHeaderHtml, prefixHtml });
    try {
      const sentPhoto = await sendDigitCaptchaPhoto(env, msg.chat.id, cap.pngBytes, captionHtml, verifyId);
      baseState.code = cap.code;
      baseState.issuedAt = nowMs;
      baseState.expiresAt = nowMs + DIGIT_CAPTCHA_TTL_SEC * 1000;
      baseState.refreshCount = carriedRefreshes;
      baseState.challengeMessageId = sentPhoto?.result?.message_id || null;
      await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, baseState, { expirationTtl: DIGIT_CAPTCHA_TTL_SEC });
      await env.TOPIC_MAP.put(`user_challenge:${uid}`, verifyId, { expirationTtl: DIGIT_CAPTCHA_TTL_SEC });
      return;
    } catch {
      // Gracefully fall back to zero-latency Emoji mode if sendPhoto fails transiently
      baseState.mode = 'emoji';
    }
  }

  // Custom Telegram Sticker Quiz Mode (`sticker_quiz`)
  if (mode === 'sticker_quiz') {
    const chal = generateStickerChallenge(
      config.pmBot.stickerChallenges,
      verifyId,
      config.pmBot.enableHoneypot !== false
    );
    if (chal) {
      let stickerMsgId = null;
      try {
        const sentSticker = await tgCall(env, 'sendSticker', {
          chat_id: msg.chat.id,
          sticker: chal.fileId,
        });
        stickerMsgId = sentSticker?.result?.message_id || null;
      } catch {
        // If sticker send fails, seamlessly fall back to Emoji mode below
        stickerMsgId = null;
      }
      if (stickerMsgId) {
        baseState.correctIndex = chal.correctIndex;
        baseState.stickerChallengeId = chal.challengeId;
        baseState.stickerMessageId = stickerMsgId;
        const sentChal = await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          reply_to_message_id: stickerMsgId,
          text: `${welcomeHeaderHtml}${chal.promptHtml}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: chal.keyboard },
        });
        baseState.challengeMessageId = sentChal?.result?.message_id || null;
        await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, baseState, { expirationTtl: 300 });
        await env.TOPIC_MAP.put(`user_challenge:${uid}`, verifyId, { expirationTtl: 300 });
        return;
      }
    }
    baseState.mode = 'emoji';
  }

  // Zero-latency Inline Mode (`emoji` or `quiz`) with optional Honeypot trap button
  const chal = generateInlineChallenge(baseState.mode, verifyId, config.pmBot.enableHoneypot !== false);
  baseState.correctIndex = chal.correctIndex;

  const sentInline = await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    text: `${welcomeHeaderHtml}${chal.promptHtml}`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: chal.keyboard },
  });
  baseState.challengeMessageId = sentInline?.result?.message_id || null;
  await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, baseState, { expirationTtl: 300 });
  await env.TOPIC_MAP.put(`user_challenge:${uid}`, verifyId, { expirationTtl: 300 });
}

async function handlePrivatePanelCommand(
  env,
  requestOrigin,
  msg,
  config,
  { isStart = false, canChatNow = false } = {}
) {
  const isAdmin = await isUserAdmin(env, msg.from.id, tgCall);
  const rawWelcome = String(config.pmBot.welcomeText ?? '').trim();
  const welcome = rawWelcome || (isStart ? '' : '欢迎使用个人面板！');
  const includePanelBtn = !isStart || config.pmBot.showPanelButtonInWelcome !== false;

  const rows = [];
  if (includePanelBtn) {
    rows.push([buildPanelButton(env, requestOrigin, '✨ 打开个人面板小程序', { isGroup: false })]);
    if (!isStart && isAdmin) {
      rows.push([
        buildPanelButton(env, requestOrigin, '👤 访客管理与拉黑后台', {
          isGroup: false,
          query: 'tab=visitors',
        }),
      ]);
    }
  }

  const header = `🌸 <b>${escapeHtml(config.profile.displayName)}</b>`;
  const parts = [header];
  if (welcome) parts.push(escapeHtml(welcome));
  if (isStart && canChatNow) {
    parts.push('💬 <i>您已完成验证，直接在下方输入框打字即可给主人发消息。</i>');
  }
  const text = parts.join('\n\n');
  const replyMarkup = rows.length > 0 ? { inline_keyboard: rows } : undefined;

  const welcomeImg = isStart ? String(config.pmBot.welcomeImageUrl || '').trim() : '';
  if (welcomeImg && text.length <= 950) {
    const sentPhoto = await tgCall(env, 'sendPhoto', {
      chat_id: msg.chat.id,
      photo: welcomeImg,
      caption: text,
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    }).catch(() => null);
    if (sentPhoto) return;
  }

  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    text,
    parse_mode: 'HTML',
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function handleGroupPanelCommand(env, requestOrigin, msg, config) {
  const isGroup = msg.chat.type !== 'private';
  if (config.community.enableCheckin) {
    const ticket = await getMemberTicket(env, msg.from, config.community);
    const nextHint = ticket.level.next
      ? `距 Lv.${ticket.level.next.level} ${ticket.level.next.title} 还差 ${ticket.level.remainingXp} ${config.community.currencyName}`
      : '已达到最高等级 👑';
    const text = [
      `🎫 <b>${escapeHtml(ticket.displayName)} 的${escapeHtml(config.community.groupTitle || '个人票根')}</b>`,
      `━━━━━━━━━━━━━━━━`,
      `• 等级：<b>Lv.${ticket.level.current.level} ${escapeHtml(ticket.level.current.title)}</b>`,
      `• ${escapeHtml(config.community.currencyName)}：<b>${ticket.points}</b>  |  连续签到：<b>${ticket.streak} 天</b>`,
      `• 徽章：${ticket.unlockedBadgeCount} / ${ticket.totalBadgeCount}  |  今日：${ticket.checkedInToday ? '✅ 已签' : '🌸 未签'}`,
      `• <i>${escapeHtml(nextHint)}</i>`,
    ].join('\n');

    const buttons = [
      [
        buildPanelButton(env, requestOrigin, '🎫 打开完整个人面板', {
          isGroup,
          startParam: 'profile',
        }),
      ],
    ];
    if (!ticket.checkedInToday) {
      buttons.push([{ text: '🌸 立即签到领积分', callback_data: 'grp:checkin' }]);
    }
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      text,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buttons },
    });
    return;
  }

  const text = [
    `🌸 <b>${escapeHtml(config.profile.displayName)}</b> · <i>${escapeHtml(config.profile.statusText)}</i>`,
    `${escapeHtml(config.profile.tagline)}`,
  ].join('\n\n');

  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    reply_to_message_id: msg.message_id,
    text,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [buildPanelButton(env, requestOrigin, '✨ 打开个人面板（小站 / 探针）', { isGroup })],
      ],
    },
  });
}

async function handleCheckinCommand(env, requestOrigin, msg, config) {
  if (!config.community.enableCheckin) {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      text: 'ℹ️ 当前站点处于「极简个人名片模式」，未开启群签到功能（管理员可在小程序设置中一键开启）。',
    });
    return;
  }

  const isGroup = msg.chat.type !== 'private';
  const res = await performCheckin(env, msg.from, config.community);
  const currency = escapeHtml(config.community.currencyName || '积分');

  let text;
  if (res.alreadyCheckedIn) {
    text = `✅ <b>${escapeHtml(res.ticket.displayName)}</b> 今日已经签过到啦！\n当前 <b>Lv.${res.ticket.level.current.level} ${escapeHtml(res.ticket.level.current.title)}</b> · ${currency} <b>${res.ticket.points}</b> · 连签 <b>${res.ticket.streak} 天</b>`;
  } else {
    const badgeLine =
      res.newlyUnlocked.length > 0
        ? `\n🏆 解锁新徽章：${res.newlyUnlocked.map((b) => `${b.icon} ${escapeHtml(b.name)}`).join('、')}`
        : '';
    text = `🌸 <b>${escapeHtml(res.ticket.displayName)}</b> 签到成功！<b>+${res.gained} ${currency}</b>\n连续签到 <b>${res.ticket.streak} 天</b> · 当前 <b>Lv.${res.ticket.level.current.level} ${escapeHtml(res.ticket.level.current.title)}</b>（共 ${res.ticket.points} ${currency}）${badgeLine}`;
  }

  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    reply_to_message_id: msg.message_id,
    text,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[buildPanelButton(env, requestOrigin, '🎫 查看我的票根与徽章墙', { isGroup })]],
    },
  });
}

async function handleRankCommand(env, requestOrigin, msg, config) {
  if (!config.community.enableCheckin) return;
  const isGroup = msg.chat.type !== 'private';
  const board = await getLeaderboard(env, 10);
  const currency = escapeHtml(config.community.currencyName || '积分');
  const medals = ['🥇', '🥈', '🥉'];
  const lines =
    board.items.length === 0
      ? ['暂时还没有人签到，发送 /checkin 成为第一位打卡成员吧 🌸']
      : board.items.map((item, idx) => {
          const rankIcon = medals[idx] || `${idx + 1}.`;
          return `${rankIcon} <b>${escapeHtml(item.displayName)}</b> — Lv.${item.level} · <b>${item.points}</b> ${currency}（连签 ${item.streak} 天）`;
        });

  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    reply_to_message_id: msg.message_id,
    text: `🏆 <b>积分排行榜 TOP 10</b>\n━━━━━━━━━━━━━━━━\n${lines.join('\n')}`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[buildPanelButton(env, requestOrigin, '✨ 打开面板查看完整榜单', { isGroup })]],
    },
  });
}

const VISITOR_ACTION_MAP = {
  ban: { action: 'ban', reply: '🚫 已拉黑该用户，其后续消息将被静默忽略。' },
  unban: { action: 'unban', reply: '✅ 已解除拉黑，恢复消息接收。' },
  trust: { action: 'trust', reply: '⭐ 已设为永久信任，免除人机验证。' },
  reset: { action: 'reset', reply: '🔄 已重置验证状态，用户下次发消息需重新验证。' },
  close: {
    action: 'close',
    reply: '🔒 已关闭本次对话。',
    notifyUser: '🔒 当前对话已由站长关闭，感谢您的联系。',
  },
  open: {
    action: 'open',
    reply: '🔓 已重新开启对话。',
    notifyUser: '🔓 站长已重新开启对话，您可以继续发送消息。',
  },
};

/**
 * Shared visitor moderation / recall / info command handler used by both
 * Forum Topic mode (`ctx.mode === 'topic'`) and Bot DM push mode (`ctx.mode === 'dm'`).
 * Returns `true` if `cmd` was handled, `false` otherwise.
 */
async function runVisitorCommand(env, origin, targetUid, cmd, ctx) {
  const isTopic = ctx.mode === 'topic';
  const threadPart = isTopic && ctx.threadId ? { message_thread_id: ctx.threadId } : {};

  if (cmd === 'del' || cmd === 'recall') {
    const recallRes = isTopic
      ? await recallAdminVisitorMessage(env, targetUid, ctx.replyToMessageId || null, tgCall)
      : await recallAdminVisitorMessage(env, targetUid, null, tgCall, null, {
          replyToDmMsgId: ctx.replyToMessageId || null,
        });
    await tgCall(env, 'sendMessage', {
      chat_id: ctx.chatId,
      ...threadPart,
      reply_to_message_id: ctx.messageId,
      text: recallRes.ok ? '🗑️ 已撤回发给访客的该条私聊消息。' : `⚠️ ${recallRes.error}`,
    }).catch(() => {});
    return true;
  }

  if (cmd === 'info') {
    const detail = await getVisitorDetail(env, targetUid);
    if (detail) {
      const sent = await sendVisitorCardMessage(
        env,
        ctx.chatId,
        isTopic ? ctx.threadId : null,
        origin,
        detail,
        ctx.config
      );
      if (!isTopic && sent?.result?.message_id) {
        await saveDmMessageMap(env, sent.result.message_id, targetUid).catch(() => {});
      }
    }
    return true;
  }

  const actionCfg = VISITOR_ACTION_MAP[cmd];
  if (!actionCfg) return false;

  const detail = await applyVisitorAction(env, targetUid, actionCfg.action);
  const sent = await tgCall(env, 'sendMessage', {
    chat_id: ctx.chatId,
    ...threadPart,
    text: actionCfg.reply,
    reply_markup: buildVisitorModerationKeyboard(env, origin, detail, { isGroup: isTopic }),
  });
  if (!isTopic && sent?.result?.message_id) {
    await saveDmMessageMap(env, sent.result.message_id, targetUid).catch(() => {});
  }
  if (actionCfg.notifyUser) {
    await tgCall(env, 'sendMessage', { chat_id: Number(targetUid), text: actionCfg.notifyUser }).catch(() => {});
  }
  return true;
}

const DM_VISITOR_COMMANDS_HINT = '/del /ban /unban /trust /reset /close /open /info';

/**
 * In DM push mode only the owner (first ADMIN_IDS UID) receives pushes and can reply.
 * Other admins get a one-time (24h) notice instead of having their messages routed anywhere.
 */
async function notifyCoAdminInDmMode(env, msg) {
  const uid = String(msg.from.id);
  if (env.TOPIC_MAP) {
    const hintKey = `hint:dm_coadmin:${uid}`;
    if (await env.TOPIC_MAP.get(hintKey)) return;
    await env.TOPIC_MAP.put(hintKey, '1', { expirationTtl: 86400 });
  }
  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    reply_to_message_id: msg.message_id,
    text: '💡 当前为 Bot 私聊推送模式，只有主人（ADMIN_IDS 中的第一个 UID）能在这里收到推送并回复访客。多人协作请绑定话题群（/bind），或在面板「访客」里回复。',
  }).catch(() => {});
}

/**
 * Handles owner replies and moderation commands in private chat when running in DM push mode.
 * Never guesses a recipient when the owner did not quote a mapped push message.
 */
async function handleOwnerDmReply(env, requestOrigin, msg, config, parsed) {
  const uid = String(msg.from.id);
  const replyToId = msg.reply_to_message?.message_id || null;
  const targetUid = replyToId ? await lookupDmMessageMap(env, replyToId) : '';

  if (!targetUid) {
    if (parsed && (parsed.cmd === 'del' || parsed.cmd === 'recall')) {
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        reply_to_message_id: msg.message_id,
        text: '⚠️ 未找到该条消息对应的私聊记录（仅支持撤回站长发出的近期消息）',
      }).catch(() => {});
      return;
    }

    if (env.TOPIC_MAP) {
      const hintKey = `hint:dm_reply:${uid}`;
      const hinted = await env.TOPIC_MAP.get(hintKey);
      if (!hinted) {
        await env.TOPIC_MAP.put(hintKey, '1', { expirationTtl: 86400 });
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          reply_to_message_id: msg.message_id,
          text: '💡 请引用回复某条推送，消息才会发给访客。',
        }).catch(() => {});
      }
    }
    return;
  }

  if (parsed) {
    const handled = await runVisitorCommand(env, requestOrigin, targetUid, parsed.cmd, {
      mode: 'dm',
      chatId: msg.chat.id,
      threadId: null,
      messageId: msg.message_id,
      replyToMessageId: replyToId,
      config,
    });
    if (handled) return;

    // Unknown or mistyped command: never send the raw command text to the visitor
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      text: `⚠️ 未识别的命令 /${parsed.cmd}，消息没有发给访客。\n引用推送时可用：${DM_VISITOR_COMMANDS_HINT}`,
    }).catch(() => {});
    return;
  }

  try {
    const copied = await tgCall(env, 'copyMessage', {
      chat_id: Number(targetUid),
      from_chat_id: msg.chat.id,
      message_id: msg.message_id,
    });
    await saveDmMessageMap(env, msg.message_id, targetUid).catch(() => {});
    await recordVisitorExchange(env, targetUid, msg, {
      sender: 'admin',
      pmMessageId: copied?.result?.message_id || null,
      topicMsgId: null,
      dmMsgId: msg.message_id,
      incrementCount: true,
      preview: previewTextOfMessage(msg),
    }).catch(() => {});
    await learnHamFromRepliedVisitor(env, targetUid, config);
  } catch (err) {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      text: `⚠️ 回复发送失败（对方可能已停用机器人）：${err.message}`,
    }).catch(() => {});
  }
}

async function handleAdminSupergroupMessage(env, requestOrigin, msg, config) {
  const isAdmin = await isUserAdmin(env, msg.from.id, tgCall);
  if (!isAdmin) return;

  const threadId = msg.message_thread_id;
  const parsed = extractCommand(msg.text || '');

  if (parsed?.cmd === 'panel' || parsed?.cmd === 'me') {
    await handleGroupPanelCommand(env, requestOrigin, msg, config);
    return;
  }
  if (parsed?.cmd === 'unbind') {
    await clearBoundSupergroupId(env);
    const fallbackEnvId = String(env.SUPERGROUP_ID || '').trim();
    const extraNote = fallbackEnvId
      ? `\n\n<i>提示：检测到环境变量中仍配置了 SUPERGROUP_ID (<code>${escapeHtml(fallbackEnvId)}</code>)，如需彻底解绑请同步删除该环境变量。</i>`
      : '\n\n<i>如需重新绑定，在任意已开启「话题」的群里发送 <code>/bind</code> 即可。</i>';
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      message_thread_id: threadId,
      text: `🔓 <b>已解除通知群动态绑定</b>${extraNote}`,
      parse_mode: 'HTML',
    });
    return;
  }
  if (parsed?.cmd === 'bind') {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      message_thread_id: threadId,
      text: `✅ 当前群已经是你的私聊通知群啦（群 ID：<code>${escapeHtml(String(msg.chat.id))}</code>），无需重复绑定。`,
      parse_mode: 'HTML',
    });
    return;
  }
  if (parsed?.cmd === 'cleanup') {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      message_thread_id: threadId,
      text: '✨ 提示：现在可以直接打开小程序「访客管理」Tab 直观查看并管理所有访客！',
      reply_markup: {
        inline_keyboard: [
          [buildPanelButton(env, requestOrigin, '👤 打开访客管理面板', { isGroup: true, startParam: 'visitors' })],
        ],
      },
    });
    return;
  }

  if (!threadId) {
    if (!parsed && env.TOPIC_MAP) {
      const hintKey = `hint:general_reply:${msg.chat.id}`;
      const hinted = await env.TOPIC_MAP.get(hintKey);
      if (!hinted) {
        await env.TOPIC_MAP.put(hintKey, '1', { expirationTtl: 86400 });
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          reply_to_message_id: msg.message_id,
          text: '💡 这里是通知群公共区，消息不会转发给访客哦～请点进对应访客的「独立话题」内直接回复。',
        }).catch(() => {});
      }
    }
    return;
  }
  const targetUid = await env.TOPIC_MAP.get(`thread:${threadId}`);
  if (!targetUid) {
    if (!parsed && threadId === 1 && env.TOPIC_MAP) {
      const hintKey = `hint:general_reply:${msg.chat.id}`;
      const hinted = await env.TOPIC_MAP.get(hintKey);
      if (!hinted) {
        await env.TOPIC_MAP.put(hintKey, '1', { expirationTtl: 86400 });
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          message_thread_id: threadId,
          reply_to_message_id: msg.message_id,
          text: '💡 这里是通知群总话题 (General)，消息不会转发给访客哦～请点进对应访客的「独立话题」内直接回复。',
        }).catch(() => {});
      }
    }
    return;
  }

  if (parsed) {
    // In Telegram Forum Topics, an unquoted message still carries `reply_to_message` pointing to
    // the topic creation service message (`message_id === threadId`). Treat that as no explicit quote
    // so `/del` cleanly falls back to recalling the latest reply.
    const rawReply = msg.reply_to_message;
    const isImplicitTopicRoot =
      Boolean(rawReply?.forum_topic_created) ||
      (rawReply?.message_id != null && Number(rawReply.message_id) === Number(threadId));
    const explicitReplyToId = rawReply && !isImplicitTopicRoot ? rawReply.message_id : null;
    const handled = await runVisitorCommand(env, requestOrigin, targetUid, parsed.cmd, {
      mode: 'topic',
      chatId: msg.chat.id,
      threadId,
      messageId: msg.message_id,
      replyToMessageId: explicitReplyToId,
      config,
    });
    if (handled) return;
  }

  // Forward admin reply back to the visitor
  try {
    const copied = await tgCall(env, 'copyMessage', {
      chat_id: Number(targetUid),
      from_chat_id: msg.chat.id,
      message_id: msg.message_id,
    });
    await recordVisitorExchange(env, targetUid, msg, {
      sender: 'admin',
      pmMessageId: copied?.result?.message_id || null,
      topicChatId: msg.chat.id,
      incrementCount: true,
      preview: previewTextOfMessage(msg),
    }).catch(() => {});
    await learnHamFromRepliedVisitor(env, targetUid, config);
  } catch (err) {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      message_thread_id: threadId,
      text: `⚠️ 回复发送失败（对方可能已停用机器人）：${err.message}`,
    });
  }
}

async function handleCallbackQuery(env, requestOrigin, cq, config) {
  const data = String(cq.data || '');

  // 1. Verification inline button (Emoji, Quiz, or Sticker Quiz): v:<verifyId>:<choiceIdx>[:<step>]
  if (data.startsWith('v:')) {
    const [, verifyId, idxStr, stepStr] = data.split(':');
    const state = await safeGetJSON(env.TOPIC_MAP, `chal:${verifyId}`, null);
    if (!state) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '验证已过期，请重新发送消息触发新验证。',
        show_alert: true,
      });
      return;
    }
    if (String(cq.from.id) !== String(state.userId)) {
      await tgCall(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: '仅限本人点击', show_alert: true });
      return;
    }

    // Image Digit Captcha refresh button: v:<verifyId>:refresh (15s cooldown, max 5 refreshes)
    if (idxStr === 'refresh' && state.mode === 'image_code') {
      const nowMs = Date.now();
      if (Number(state.expiresAt || 0) > 0 && nowMs >= Number(state.expiresAt)) {
        await tgCall(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '⏰ 验证码已过期，请发送 /start 获取新图片。',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      const elapsedMs = nowMs - Number(state.issuedAt || 0);
      if (elapsedMs < DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS) {
        const waitSec = Math.max(1, Math.ceil((DIGIT_CAPTCHA_REFRESH_COOLDOWN_MS - elapsedMs) / 1000));
        await tgCall(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `⏳ 请等待 ${waitSec} 秒后再换图`,
        }).catch(() => {});
        return;
      }
      const nextRefreshCount = Number(state.refreshCount || 0) + 1;
      if (nextRefreshCount > DIGIT_CAPTCHA_MAX_REFRESHES) {
        await tgCall(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '已达本次换图上限，请直接输入图中深蓝色大数字。',
          show_alert: true,
        }).catch(() => {});
        return;
      }
      const refreshClaimed = await claimVerifyOnce(env, `vclaim:imgref:${verifyId}:${nextRefreshCount}`, 60);
      if (!refreshClaimed) {
        await tgCall(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '正在换图，请稍候…',
        }).catch(() => {});
        return;
      }
      const nextCap = await generateDigitCaptcha();
      const chatId = cq.message?.chat?.id || state.challengeChatId;
      const caption = buildDigitCaptchaCaption();
      const sent = await sendDigitCaptchaPhoto(env, chatId, nextCap.pngBytes, caption, verifyId);
      if (state.challengeMessageId && chatId) {
        await tgCall(env, 'deleteMessage', {
          chat_id: chatId,
          message_id: state.challengeMessageId,
        }).catch(() => {});
      }
      const updatedState = {
        ...state,
        code: nextCap.code,
        issuedAt: nowMs,
        expiresAt: nowMs + DIGIT_CAPTCHA_TTL_SEC * 1000,
        refreshCount: nextRefreshCount,
        challengeChatId: chatId,
        challengeMessageId: sent?.result?.message_id || null,
      };
      await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, updatedState, { expirationTtl: DIGIT_CAPTCHA_TTL_SEC });
      await env.TOPIC_MAP.put(`user_challenge:${state.userId}`, verifyId, { expirationTtl: DIGIT_CAPTCHA_TTL_SEC });
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '🔄 已更换新验证码图片',
      }).catch(() => {});
      return;
    }

    const currentStep = Math.max(0, Math.trunc(Number(state.step || 0)));
    const callbackStep = stepStr !== undefined ? Number(stepStr) : 0;
    if (!Number.isInteger(callbackStep) || callbackStep !== currentStep) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '题目已刷新，请点击最新选项。',
      }).catch(() => {});
      return;
    }

    // Atomic per-step tap lock defeats concurrent 9-button blast scripts and double-tap races
    const tapClaimed = await claimVerifyOnce(env, `vclaim:tap:${verifyId}:${callbackStep}`, 600);
    if (!tapClaimed) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '正在处理中，请稍候…',
      }).catch(() => {});
      return;
    }

    // Layer 3: Honeypot trap button — defaults to temporary cooldown so misclicking humans are never permanently lost;
    // admins who prefer strict permanent blocking can switch `pmBot.honeypotAction` to `'ban'`.
    if (idxStr === 'trap') {
      const trapAction = config.pmBot.honeypotAction === 'ban' ? 'ban' : 'cooldown';
      const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
      await env.TOPIC_MAP.delete(`chal:${verifyId}`);
      await env.TOPIC_MAP.delete(`user_challenge:${state.userId}`);
      await recordBlockedSpam(env, config, {
        reason: 'honeypot',
        uid: state.userId,
        user: cq.from || state.user,
        detail: trapAction,
        preview: state.pending?.[0]?.preview || '',
      });
      if (state.stickerMessageId && cq.message?.chat?.id) {
        await tgCall(env, 'deleteMessage', {
          chat_id: cq.message.chat.id,
          message_id: state.stickerMessageId,
        }).catch(() => {});
      }

      if (trapAction === 'ban') {
        await env.TOPIC_MAP.put(`banned:${state.userId}`, '1');
        await upsertVisitorProfile(env, cq.from, {
          incrementMsg: false,
          lastPreview: '[触发蜜罐陷阱 · 已自动拉黑]',
        }).catch(() => {});
        await invalidateVisitorSummaryCache(env).catch(() => {});
        await tgCall(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: '🚫 触发防脚本陷阱，已拒绝访问。',
          show_alert: true,
        }).catch(() => {});
        await tgCall(env, 'editMessageText', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          text: '🚫 <b>验证未通过</b>：触发防脚本陷阱按钮，如系误触请联系站长解除拉黑。',
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }

      await env.TOPIC_MAP.put(`verify_cool:${state.userId}`, '1', { expirationTtl: cooldownMins * 60 });
      await env.TOPIC_MAP.delete(`verify_cool_hint:${state.userId}`);
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: `⏳ 误触防脚本陷阱按钮，已锁定 ${cooldownMins} 分钟，稍后再发消息即可重新验证。`,
        show_alert: true,
      }).catch(() => {});
      await tgCall(env, 'editMessageText', {
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        text: `⏳ <b>误触防脚本陷阱按钮</b>，验证已暂时锁定，请于 <b>${cooldownMins} 分钟</b>后重新发送消息完成人机验证。`,
        parse_mode: 'HTML',
      }).catch(() => {});
      return;
    }

    if (Number(idxStr) !== Number(state.correctIndex)) {
      const maxFails = Math.max(1, Number(config.pmBot.maxVerifyFailures || 2));
      const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
      const nextFails = (Number(state.failures) || 0) + 1;

      let atomicBudgetOk = true;
      if (maxFails <= 1) {
        atomicBudgetOk = false;
      } else {
        const store = getStore(env);
        if (store?.checkRateLimit) {
          atomicBudgetOk = await store.checkRateLimit(`vfail:${state.userId}`, maxFails - 1, cooldownMins * 60);
        }
      }

      if (!atomicBudgetOk || nextFails >= maxFails) {
        await env.TOPIC_MAP.put(`verify_cool:${state.userId}`, '1', { expirationTtl: cooldownMins * 60 });
        await env.TOPIC_MAP.delete(`verify_cool_hint:${state.userId}`);
        await env.TOPIC_MAP.delete(`chal:${verifyId}`);
        await env.TOPIC_MAP.delete(`user_challenge:${state.userId}`);
        await recordBlockedSpam(env, config, {
          reason: 'verify_fail',
          uid: state.userId,
          user: cq.from || state.user,
          detail: state.mode || 'emoji',
          preview: state.pending?.[0]?.preview || '',
        });
        if (state.stickerMessageId && cq.message?.chat?.id) {
          await tgCall(env, 'deleteMessage', {
            chat_id: cq.message.chat.id,
            message_id: state.stickerMessageId,
          }).catch(() => {});
        }

        await tgCall(env, 'answerCallbackQuery', {
          callback_query_id: cq.id,
          text: `❌ 连续答错 ${maxFails} 次，已进入 ${cooldownMins} 分钟冷却。`,
          show_alert: true,
        });
        await tgCall(env, 'editMessageText', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          text: `⏳ <b>验证失败次数过多</b>，请于 ${cooldownMins} 分钟后再试。`,
          parse_mode: 'HTML',
        }).catch(() => {});
        return;
      }

      // 1st mistake -> reshuffle brand new challenge with incremented step nonce to defeat stale replays!
      const nextStep = currentStep + 1;
      let refreshed;
      if (state.mode === 'sticker_quiz') {
        const nextStickerChal = generateStickerChallenge(
          config.pmBot.stickerChallenges,
          verifyId,
          config.pmBot.enableHoneypot !== false,
          state.stickerChallengeId || '',
          nextStep
        );
        if (nextStickerChal) {
          if (
            nextStickerChal.challengeId !== state.stickerChallengeId &&
            cq.message?.chat?.id
          ) {
            if (state.stickerMessageId) {
              await tgCall(env, 'deleteMessage', {
                chat_id: cq.message.chat.id,
                message_id: state.stickerMessageId,
              }).catch(() => {});
            }
            const sentNewSticker = await tgCall(env, 'sendSticker', {
              chat_id: cq.message.chat.id,
              sticker: nextStickerChal.fileId,
            }).catch(() => null);
            state.stickerMessageId = sentNewSticker?.result?.message_id || null;
            state.stickerChallengeId = nextStickerChal.challengeId;
          }
          refreshed = nextStickerChal;
        }
      }
      if (!refreshed) {
        refreshed = generateInlineChallenge(
          state.mode === 'quiz' ? 'quiz' : 'emoji',
          verifyId,
          config.pmBot.enableHoneypot !== false,
          nextStep
        );
      }
      state.failures = nextFails;
      state.step = nextStep;
      state.correctIndex = refreshed.correctIndex;
      await safePutJSON(env.TOPIC_MAP, `chal:${verifyId}`, state, { expirationTtl: 300 });
      await env.TOPIC_MAP.put(`user_challenge:${state.userId}`, verifyId, { expirationTtl: 300 }).catch(() => {});

      const remaining = maxFails - nextFails;
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: `❌ 选错了，已换新题！还剩 ${remaining} 次机会`,
        show_alert: true,
      }).catch(() => {});
      await tgCall(env, 'editMessageText', {
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        text: `${refreshed.promptHtml}\n⚠️ <i>上次回答有误，还剩 ${remaining} 次机会。</i>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: refreshed.keyboard },
      }).catch(() => {});
      return;
    }

    const ttlDays = Math.max(1, Number(config.pmBot.verifiedDays || 30));
    const prevVerified = await env.TOPIC_MAP.get(`verified:${state.userId}`);
    if (prevVerified !== 'trusted') {
      await env.TOPIC_MAP.put(`verified:${state.userId}`, `${state.mode || 'emoji'}:v1`, {
        expirationTtl: ttlDays * 86400,
      });
      await startVisitorProbation(env, state.userId, config, { prevVerified });
      await invalidateVisitorSummaryCache(env).catch(() => {});
    }
    await env.TOPIC_MAP.delete(`needs_verify:${state.userId}`);
    await env.TOPIC_MAP.delete(`verify_cool:${state.userId}`);
    await env.TOPIC_MAP.delete(`verify_cool_hint:${state.userId}`);

    // Atomic completion claim guarantees pending messages can never be replayed twice
    const doneClaimed = await claimVerifyOnce(env, `vclaim:done:${verifyId}`, 600);
    if (!doneClaimed) {
      await tgCall(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: '✅ 验证已通过 🌸' }).catch(() => {});
      return;
    }

    await env.TOPIC_MAP.delete(`chal:${verifyId}`);
    await env.TOPIC_MAP.delete(`user_challenge:${state.userId}`);
    if (state.stickerMessageId && cq.message?.chat?.id) {
      await tgCall(env, 'deleteMessage', {
        chat_id: cq.message.chat.id,
        message_id: state.stickerMessageId,
      }).catch(() => {});
    }

    await tgCall(env, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: '✅ 验证通过！现在可以发消息啦 🌸',
    }).catch(() => {});
    const hasPending = Array.isArray(state.pending) && state.pending.length > 0;
    const doneText = hasPending
      ? '✅ <b>人机验证已通过！</b>您的消息已自动送达给主人，请耐心等待回复（也可继续直接打字补充）🌸'
      : '✅ <b>人机验证已通过！</b>\n\n现在您可以直接在下方输入框打字（或发图片 / 语音）给主人留言啦 🌸';
    const doneMarkup =
      !hasPending && config.pmBot.showPanelButtonInWelcome !== false
        ? { inline_keyboard: [[buildPanelButton(env, requestOrigin, '✨ 查看个人面板', { isGroup: false })]] }
        : undefined;
    await tgCall(env, 'editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: doneText,
      parse_mode: 'HTML',
      ...(doneMarkup ? { reply_markup: doneMarkup } : {}),
    }).catch(() => {});

    await flushPendingMessages(env, requestOrigin, state, config);
    return;
  }

  // 2. Group quick check-in button
  if (data === 'grp:checkin') {
    if (!config.community.enableCheckin) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '当前未开启签到功能',
        show_alert: true,
      });
      return;
    }
    const res = await performCheckin(env, cq.from, config.community);
    const cur = config.community.currencyName || '积分';
    const alertText = res.alreadyCheckedIn
      ? `今日已签过啦！当前 ${res.ticket.points} ${cur}，连签 ${res.ticket.streak} 天`
      : `🌸 签到成功 +${res.gained} ${cur}！连签 ${res.ticket.streak} 天（Lv.${res.ticket.level.current.level} ${res.ticket.level.current.title}）`;
    await tgCall(env, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: alertText,
      show_alert: true,
    });
    return;
  }

  // 3. Admin quick moderation buttons inside Supergroup Topic: mod:<action>:<uid>
  if (data.startsWith('mod:')) {
    const isAdmin = await isUserAdmin(env, cq.from.id, tgCall);
    if (!isAdmin) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '仅管理员可执行此操作',
        show_alert: true,
      });
      return;
    }
    const [, action, uid] = data.split(':');
    const detail = await applyVisitorAction(env, uid, action);
    if (action === 'close') {
      await tgCall(env, 'sendMessage', {
        chat_id: Number(uid),
        text: '🔒 当前对话已由站长关闭，感谢您的联系。',
      }).catch(() => {});
    } else if (action === 'open') {
      await tgCall(env, 'sendMessage', {
        chat_id: Number(uid),
        text: '🔓 站长已重新开启对话，您可以继续发送消息。',
      }).catch(() => {});
    }
    const toastLabels = {
      ban: '🚫 已拉黑该访客',
      unban: '✅ 已解除拉黑',
      trust: '⭐ 已设为永久信任',
      reset: '🔄 已重置人机验证',
      close: '🔒 已结单关闭对话',
      open: '🔓 已恢复对话',
    };
    await tgCall(env, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: toastLabels[action] || '操作成功',
    });
    if (cq.message) {
      const isGroupChat = cq.message.chat?.type !== 'private';
      const replyMarkup = buildVisitorModerationKeyboard(env, requestOrigin, detail, { isGroup: isGroupChat });
      const isMediaCard = Array.isArray(cq.message.photo) && cq.message.photo.length > 0;
      if (isMediaCard) {
        const caption = buildVisitorCardCaption(detail);
        const editedCaption = caption
          ? await tgCall(env, 'editMessageCaption', {
              chat_id: cq.message.chat.id,
              message_id: cq.message.message_id,
              caption,
              parse_mode: 'HTML',
              reply_markup: replyMarkup,
            }).then(
              () => true,
              () => false
            )
          : false;
        if (!editedCaption) {
          // Caption too long or edit rejected: at least refresh the moderation buttons
          await tgCall(env, 'editMessageReplyMarkup', {
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            reply_markup: replyMarkup,
          }).catch(() => {});
        }
      } else {
        await tgCall(env, 'editMessageText', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          text: buildVisitorCardText(detail),
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        }).catch(() => {});
      }
    }
    return;
  }

  // 3b. Admin probation review buttons: rv:ok:<uid> / rv:ban:<uid>
  if (data.startsWith('rv:')) {
    const isAdmin = await isUserAdmin(env, cq.from.id, tgCall);
    if (!isAdmin) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '仅管理员可执行此操作',
        show_alert: true,
      });
      return;
    }
    const [, op, uid] = data.split(':');
    const action = op === 'ok' ? 'approve' : op === 'ban' ? 'ban' : '';
    if (!action || !/^\d+$/.test(uid || '')) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '参数无效',
      }).catch(() => {});
      return;
    }
    const res = await reviewPendingVisitor(env, requestOrigin, uid, action, config);
    if (res.alreadyHandled) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '已处理',
      }).catch(() => {});
      if (cq.message) {
        await tgCall(env, 'editMessageReplyMarkup', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => {});
      }
      return;
    }
    const doneLabel = action === 'approve' ? '✅ 已放行' : '🚫 已拉黑';
    await tgCall(env, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: doneLabel,
    }).catch(() => {});
    if (cq.message) {
      await tgCall(env, 'editMessageText', {
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        text: doneLabel,
      }).catch(() => {});
    }
    return;
  }

  // 4. Admin quick-enable sticker quiz mode button: cfg:mode:sticker_quiz
  if (data === 'cfg:mode:sticker_quiz') {
    const isAdmin = await isUserAdmin(env, cq.from.id, tgCall);
    if (!isAdmin) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '仅管理员可操作',
        show_alert: true,
      });
      return;
    }
    await savePanelConfig(env, {
      pmBot: { verificationMode: 'sticker_quiz', enableVerification: true },
    });
    await tgCall(env, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: '🎭 已切换为「表情包看图猜题」验证模式！',
      show_alert: true,
    });
    return;
  }

  // 5. Admin quick-remove playlist track button: mus:rm:<trackId>
  if (data.startsWith('mus:rm:')) {
    const canManageMusic = await isMusicOwner(env, cq.from.id);
    if (!canManageMusic) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '仅站长本人可执行此操作',
        show_alert: true,
      });
      return;
    }
    const trackId = data.slice('mus:rm:'.length).trim().toLowerCase();
    const removed = await removeMusicTrack(env, trackId);
    if (!removed) {
      await tgCall(env, 'answerCallbackQuery', {
        callback_query_id: cq.id,
        text: '该曲目已不在歌单中',
      }).catch(() => {});
      if (cq.message) {
        await tgCall(env, 'editMessageReplyMarkup', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => {});
      }
      return;
    }
    await tgCall(env, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      text: '🗑️ 已从面板歌单移出',
    }).catch(() => {});
    if (cq.message) {
      await tgCall(env, 'editMessageText', {
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        text: `🗑️ <b>已从面板歌单移出</b>：${escapeHtml(removed.title)}`,
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    return;
  }
}

/**
 * One-click Forum Supergroup binding (`/bind`) so new deployers never need to hunt for `-100...` group IDs.
 * Security:
 *  - If ADMIN_IDS is configured: strictly restricted to ADMIN_IDS.
 *  - Else if a supergroup is already bound: restricted to admins of the existing bound group (prevents hijacking).
 *  - Else (brand-new deploy): restricted to the group `creator` (群主).
 */
async function handleBindInboxCommand(env, requestOrigin, msg) {
  const uid = String(msg.from.id);
  const chatId = String(msg.chat.id);
  const configuredAdmins = parseAdminIds(env);
  const existingBound = await resolveSupergroupId(env);

  let authorized = false;
  if (configuredAdmins.size > 0) {
    authorized = configuredAdmins.has(uid);
  } else if (existingBound && existingBound !== chatId) {
    authorized = await isUserAdmin(env, msg.from.id, tgCall);
  } else {
    try {
      const memberRes = await tgCall(env, 'getChatMember', {
        chat_id: msg.chat.id,
        user_id: msg.from.id,
      });
      authorized = memberRes?.result?.status === 'creator';
    } catch {
      authorized = false;
    }
  }

  if (!authorized) {
    return;
  }

  if (msg.chat.type !== 'supergroup') {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      text: [
        `⚠️ <b>还差一步：请先开启群「话题 (Topics)」功能</b>`,
        ``,
        `1. 点击本群名称 → <b>编辑</b> → 打开 <b>话题 (Topics)</b>（开启后会自动升级为超级群）；`,
        `2. 将机器人设为管理员，勾选 <b>管理话题</b> 与 <b>删除消息</b>；`,
        `3. 回到群里再发一次 <code>/bind</code> 即可秒绑定！`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  let chatInfo = null;
  try {
    chatInfo = (await tgCall(env, 'getChat', { chat_id: msg.chat.id }))?.result;
  } catch {
    chatInfo = null;
  }

  if (!chatInfo?.is_forum) {
    await tgCall(env, 'sendMessage', {
      chat_id: msg.chat.id,
      reply_to_message_id: msg.message_id,
      text: `⚠️ 当前群尚未开启 <b>「话题 (Topics)」</b>。\n请先在群设置中打开「话题」，然后重新发送 <code>/bind</code>！`,
      parse_mode: 'HTML',
    });
    return;
  }

  // Verify the bot itself is admin with can_manage_topics
  try {
    const me = (await tgCall(env, 'getMe', {}))?.result;
    if (me?.id) {
      const botMember = (
        await tgCall(env, 'getChatMember', {
          chat_id: msg.chat.id,
          user_id: me.id,
        })
      )?.result;
      const isBotAdmin = botMember?.status === 'administrator' || botMember?.status === 'creator';
      if (!isBotAdmin || botMember?.can_manage_topics === false) {
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          reply_to_message_id: msg.message_id,
          text: `⚠️ 请先把机器人设为本群 <b>管理员</b>，并勾选 <b>「管理话题」</b>（建议同时勾选「删除消息」），再发一次 <code>/bind</code>！`,
          parse_mode: 'HTML',
        });
        return;
      }
    }
  } catch {
    // Proceed gracefully if bot info check fails transiently
  }

  await saveBoundSupergroupId(env, chatId);

  // Automatically register topic moderation commands in this group & admin commands in binder's private chat
  const bindCfg = await loadPanelConfig(env).catch(() => ({}));
  const { supergroupAdminCommands, adminPrivateCommands } = buildBotCommandSets(bindCfg);
  await Promise.all([
    tgCall(env, 'setMyCommands', {
      commands: supergroupAdminCommands,
      scope: { type: 'chat_administrators', chat_id: Number(chatId) },
    }).catch(() => {}),
    tgCall(env, 'setMyCommands', {
      commands: adminPrivateCommands,
      scope: { type: 'chat', chat_id: Number(uid) },
    }).catch(() => {}),
  ]);

  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    message_thread_id: msg.message_thread_id,
    text: [
      `🎉 <b>私聊通知群绑定成功！</b>`,
      ``,
      `• 群名称：<b>${escapeHtml(chatInfo?.title || msg.chat.title || '通知群')}</b>`,
      `• 群 ID：<code>${escapeHtml(chatId)}</code>（已自动保存到云端，无需手动填环境变量）`,
      ``,
      `现在别人给机器人发私信，通过人机验证后就会自动在本群为 TA 创建独立话题，你在对应话题里直接回复即可双向沟通 🌸`,
    ].join('\n'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[buildPanelButton(env, requestOrigin, '✨ 打开个人面板', { isGroup: true })]],
    },
  });
}

function extractReactionChoice(newReaction = []) {
  const list = Array.isArray(newReaction) ? newReaction : [];
  let lastEmoji = '';
  let hasNonStandard = false;
  for (const item of list) {
    if (item?.type === 'emoji' && typeof item.emoji === 'string' && item.emoji) {
      lastEmoji = item.emoji;
    } else if (item?.type === 'custom_emoji' || item?.type === 'paid') {
      hasNonStandard = true;
    }
  }
  return {
    syncEmoji: lastEmoji,
    panelReaction: lastEmoji || (hasNonStandard ? '✨' : ''),
  };
}

/**
 * Synchronizes Telegram emoji reactions bidirectionally between visitor private chat and
 * admin inbox (Forum Topic or Bot DM push), and records them in `history:{uid}.messages`.
 * Never guesses unknown message IDs; swallows all `setMessageReaction` errors silently.
 */
export async function handleMessageReaction(env, reaction) {
  try {
    if ((!env?.TOPIC_MAP && !env?.DB) || !env?.BOT_TOKEN || !reaction?.chat?.id) return;
    if (reaction.user?.is_bot) return;

    const messageId = Number(reaction.message_id);
    if (!Number.isInteger(messageId) || messageId <= 0) return;

    const chatType = reaction.chat.type;
    const chatIdStr = String(reaction.chat.id);
    const { syncEmoji, panelReaction } = extractReactionChoice(reaction.new_reaction);
    const tgReactionPayload = syncEmoji ? [{ type: 'emoji', emoji: syncEmoji }] : [];

    const supergroupId = await resolveSupergroupId(env);
    const inboxMode = await resolveInboxMode(env, supergroupId);
    const ownerId = getOwnerChatId(env);

    // Direction A & Direction B (DM mode): private chat reactions
    if (chatType === 'private') {
      // Direction B (DM mode): owner reacting to a copied visitor message in Bot DM
      if (inboxMode === 'dm' && ownerId && chatIdStr === ownerId) {
        if (reaction.user?.id && String(reaction.user.id) !== ownerId) return;
        const dmEntry = await lookupDmMessageEntry(env, messageId);
        // Legacy plain-uid `dmmap`, header cards, and owner replies have no `pmMessageId` -> skip safely
        if (!dmEntry?.uid || !dmEntry.pmMessageId) return;

        await tgCall(env, 'setMessageReaction', {
          chat_id: Number(dmEntry.uid),
          message_id: dmEntry.pmMessageId,
          reaction: tgReactionPayload,
        }).catch(() => {});
        await updateVisitorMessageReaction(env, dmEntry.uid, dmEntry.pmMessageId, 'owner', panelReaction).catch(
          () => {}
        );
        if (panelReaction) {
          await markVisitorRead(env, dmEntry.uid).catch(() => {});
        }
        return;
      }

      // Direction A: visitor reacting in private chat with the bot
      if (inboxMode === 'off') return;
      const actorUid = reaction.user?.id ? String(reaction.user.id) : chatIdStr;
      if (await isUserAdmin(env, actorUid, tgCall)) return;
      if (env.TOPIC_MAP && (await env.TOPIC_MAP.get(`banned:${chatIdStr}`)) === '1') return;
      // Each synced reaction costs a Telegram call and a history write; cap toggling so a visitor
      // can't burn the KV free-tier write quota by flipping reactions on and off.
      if (!(await checkRateLimit(env, `rl:react:${chatIdStr}`, VISITOR_REACTION_LIMIT_PER_MIN, 60))) return;

      const matched = await getStore(env).findPmEntry(chatIdStr, messageId);
      if (!matched) return; // Never guess message mapping

      let targetChatId = '';
      let targetMsgId = 0;

      // Topic message IDs only count while the group they were recorded in is still bound
      const sameGroup = Boolean(supergroupId) && String(matched.topicChatId || '') === String(supergroupId);
      if (matched.sender === 'admin') {
        if (sameGroup && Number(matched.topicMsgId) > 0) {
          targetChatId = supergroupId;
          targetMsgId = Number(matched.topicMsgId);
        } else if (ownerId && Number(matched.dmMsgId) > 0) {
          targetChatId = ownerId;
          targetMsgId = Number(matched.dmMsgId);
        }
      } else if (matched.sender === 'visitor') {
        if (inboxMode === 'topic' && sameGroup && Number(matched.topicCopyId) > 0) {
          targetChatId = supergroupId;
          targetMsgId = Number(matched.topicCopyId);
        } else if (inboxMode === 'dm' && ownerId && Number(matched.dmCopyId) > 0) {
          targetChatId = ownerId;
          targetMsgId = Number(matched.dmCopyId);
        }
      }

      // No known counterpart on the owner's side (panel-only reply in DM mode, legacy entry, or a
      // topic from a previously bound group): skip the mirror, but still show it in the panel.
      if (targetChatId && Number.isInteger(targetMsgId) && targetMsgId > 0) {
        await tgCall(env, 'setMessageReaction', {
          chat_id: Number(targetChatId),
          message_id: targetMsgId,
          reaction: tgReactionPayload,
        }).catch(() => {});
      }
      await updateVisitorMessageReaction(env, chatIdStr, messageId, 'visitor', panelReaction).catch(() => {});
      return;
    }

    // Direction B (Topic mode): admin reacting to a copied visitor message in the bound supergroup
    if (
      (chatType === 'supergroup' || chatType === 'group') &&
      supergroupId &&
      chatIdStr === String(supergroupId)
    ) {
      if (!reaction.user?.id) return;
      if (!(await isUserAdmin(env, reaction.user.id, tgCall))) return;

      const mapping = await getStore(env).getTopicMap(supergroupId, messageId);
      // Message IDs are per chat: a mapping written for a previously bound group must never be
      // applied to the same ID in the current group (it would react on an unrelated visitor's message).
      if (!mapping?.uid || !mapping.pmMessageId) return;
      const targetUid = mapping.uid;
      const targetPmId = mapping.pmMessageId;

      await tgCall(env, 'setMessageReaction', {
        chat_id: Number(targetUid),
        message_id: targetPmId,
        reaction: tgReactionPayload,
      }).catch(() => {});
      await updateVisitorMessageReaction(env, targetUid, targetPmId, 'owner', panelReaction).catch(() => {});
      if (panelReaction) {
        await markVisitorRead(env, targetUid).catch(() => {});
      }
    }
  } catch {
    // Reaction sync is strictly best-effort and must never disrupt webhook handling
  }
}

export async function handleTelegramUpdate(update, env, requestOrigin) {
  if (update.message_reaction) {
    await handleMessageReaction(env, update.message_reaction);
    return;
  }

  const config = await loadPanelConfig(env);

  if (update.callback_query) {
    await handleCallbackQuery(env, requestOrigin, update.callback_query, config);
    return;
  }

  // Layer 4: Guard against "send clean text then edit into spam ad" bypass
  if (update.edited_message && update.edited_message.chat?.type === 'private' && update.edited_message.from && !update.edited_message.from.is_bot) {
    const edited = update.edited_message;
    const uid = String(edited.from.id);
    const isAdmin = await isUserAdmin(env, edited.from.id, tgCall);
    const verified = await env.TOPIC_MAP.get(`verified:${uid}`);
    const isBanned = (await env.TOPIC_MAP.get(`banned:${uid}`)) === '1';

    if (!isAdmin && !isBanned && verified !== 'trusted') {
      const risk = assessIncomingRisk(edited, config.pmBot);
      const editRec = await getStore(env).getVisitor(uid).catch(() => null);
      const isEstablished = Number(editRec?.admin_msg_count || 0) > 0;
      const shouldBanAdBlast = risk.isObviousSpamAd && !isEstablished;
      if (
        risk.isBlockedKeyword ||
        shouldBanAdBlast ||
        risk.hasUnallowedLink ||
        risk.reasons.includes('zero_width_obfuscation') ||
        risk.reasons.includes('emoji_split_obfuscation')
      ) {
        if (shouldBanAdBlast) {
          await env.TOPIC_MAP.put(`banned:${uid}`, '1').catch(() => {});
        }
        await recordBlockedSpam(env, config, {
          reason: shouldBanAdBlast ? 'ad_blast' : 'edit_guard',
          user: edited.from,
          detail: risk.matchedKeyword || risk.adBlastSignal || (risk.hasUnallowedLink ? 'link' : 'obfuscation'),
          preview: edited.text || edited.caption || '',
        });
        if (shouldBanAdBlast) return;
        const activeGroupId = await resolveSupergroupId(env);
        const detail = await getVisitorDetail(env, uid, activeGroupId);
        if (detail?.thread_id && activeGroupId) {
          await tgCall(env, 'sendMessage', {
            chat_id: activeGroupId,
            message_thread_id: detail.thread_id,
            text: `⚠️ <b>拦截到编辑偷改广告行为</b>\n访客编辑了历史消息并插入可疑内容（<code>${escapeHtml(risk.reasons.join(', '))}</code>），已自动拦截。`,
            parse_mode: 'HTML',
            reply_markup: buildVisitorModerationKeyboard(env, requestOrigin, detail),
          }).catch(() => {});
        } else if (detail && (await resolveInboxMode(env, activeGroupId)) === 'dm') {
          const ownerId = getOwnerChatId(env);
          if (ownerId) {
            const sentAlert = await tgCall(env, 'sendMessage', {
              chat_id: Number(ownerId),
              text: `⚠️ <b>拦截到编辑偷改广告行为</b>\n访客 ${escapeHtml(detail.displayName)} (<code>${escapeHtml(uid)}</code>) 编辑了历史消息并插入可疑内容（<code>${escapeHtml(risk.reasons.join(', '))}</code>），已自动拦截。`,
              parse_mode: 'HTML',
              reply_markup: buildVisitorModerationKeyboard(env, requestOrigin, detail, { isGroup: false }),
            }).catch(() => null);
            if (sentAlert?.result?.message_id) {
              await saveDmMessageMap(env, sentAlert.result.message_id, uid).catch(() => {});
            }
          }
        }
      }
    }
    return;
  }

  const msg = update.message;
  if (!msg || !msg.from || msg.from.is_bot) return;

  const chatType = msg.chat?.type;
  const chatId = String(msg.chat?.id || '');
  const supergroupId = await resolveSupergroupId(env);

  // A. Admin Supergroup Topics handling
  if (supergroupId && chatId === supergroupId) {
    await handleAdminSupergroupMessage(env, requestOrigin, msg, config);
    return;
  }

  // B. Other Groups / Supergroups (One-click /bind + Community Panel & Check-in)
  if (chatType === 'group' || chatType === 'supergroup') {
    const parsed = extractCommand(msg.text || '');
    if (!parsed) return;
    const myBot = (env.BOT_USERNAME || config.botUsername || '').replace(/^@/, '').toLowerCase();
    if (parsed.mention && myBot && parsed.mention !== myBot) return;

    if (parsed.cmd === 'bind') {
      await handleBindInboxCommand(env, requestOrigin, msg);
    } else if (parsed.cmd === 'panel' || parsed.cmd === 'me' || parsed.cmd === 'start') {
      await handleGroupPanelCommand(env, requestOrigin, msg, config);
    } else if (parsed.cmd === 'checkin' || parsed.cmd === 'sign') {
      await handleCheckinCommand(env, requestOrigin, msg, config);
    } else if (parsed.cmd === 'rank' || parsed.cmd === 'top') {
      await handleRankCommand(env, requestOrigin, msg, config);
    }
    return;
  }

  // C. Private Chat
  if (chatType === 'private') {
    const uid = String(msg.from.id);
    const parsed = extractCommand(msg.text || '');
    const captionParsed = !parsed ? extractCommand(msg.caption || '') : null;
    const isAdmin = await isUserAdmin(env, msg.from.id, tgCall);
    const inboxMode = await resolveInboxMode(env, supergroupId);

    // Admin custom profile banner command (`/settop`, alias `/setbanner`, `/settop clear|off`, or photo with caption)
    // Evaluated BEFORE DM-push reply relay & music capture so `/settop` is never forwarded to visitors.
    const isBannerCmd = (p) => p?.cmd === 'settop' || p?.cmd === 'setbanner';
    const setBannerCmd = isBannerCmd(parsed) ? parsed : isBannerCmd(captionParsed) ? captionParsed : null;
    if (isAdmin && setBannerCmd) {
      const arg = String(setBannerCmd.args || '').trim().toLowerCase();
      if (arg === 'clear' || arg === 'off' || arg === 'reset') {
        await env.TOPIC_MAP.delete(`await_banner:${uid}`);
        await savePanelConfig(
          env,
          { ui: { banner: { mode: 'off', clearFile: true } } },
          { allowServerBanner: true }
        );
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: '🎀 已关闭并清除名片顶部图片签名栏，恢复经典票根样式！',
          reply_markup: {
            inline_keyboard: [[buildPanelButton(env, requestOrigin, '🎫 打开面板查看', { isGroup: false })]],
          },
        });
        return;
      }

      const extracted = extractBannerFromMessage(msg);
      if (extracted?.error) {
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `⚠️ ${extracted.error}`,
        });
        return;
      }
      if (extracted?.fileId) {
        await env.TOPIC_MAP.delete(`await_banner:${uid}`);
        await applyCapturedBanner(env, requestOrigin, msg.chat.id, extracted);
        return;
      }

      await env.TOPIC_MAP.delete(`await_badge:${uid}`);
      await env.TOPIC_MAP.delete(`await_verify_quiz:${uid}`);
      await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
      await env.TOPIC_MAP.put(`await_banner:${uid}`, '1', { expirationTtl: 300 });
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: [
          `🎀 <b>设置名片顶部图片签名横幅（5 分钟内有效）</b>`,
          ``,
          `请直接发送一张 <b>横幅/三联拼图照片</b> 给我（推荐直接发普通照片，首屏加载最快、画质清晰）；`,
          `也支持发送 <b>≤ 2 MB</b> 的 JPG / PNG / WebP / AVIF 原图文件。`,
          ``,
          `<i>💡 也可回复任意图片发 <code>/settop</code>，或发 <code>/settop clear</code> 关闭，<code>/cancel</code> 取消。</i>`,
        ].join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }

    // Admin custom wallpaper command (`/setbg`, `/setbg clear|off`, or photo with caption `/setbg`)
    // Evaluated BEFORE DM-push reply relay & music capture so `/setbg` is never forwarded to visitors.
    const setBgCmd = parsed?.cmd === 'setbg' ? parsed : captionParsed?.cmd === 'setbg' ? captionParsed : null;
    if (isAdmin && setBgCmd) {
      const arg = String(setBgCmd.args || '').trim().toLowerCase();
      if (arg === 'clear' || arg === 'off' || arg === 'reset') {
        await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
        await savePanelConfig(
          env,
          { ui: { wallpaper: { mode: 'off', clearFile: true } } },
          { allowServerWallpaper: true }
        );
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: '🖼️ 已关闭并清除已上传的面板壁纸！',
          reply_markup: {
            inline_keyboard: [[buildPanelButton(env, requestOrigin, '🎫 打开面板查看', { isGroup: false })]],
          },
        });
        return;
      }

      const extracted = extractWallpaperFromMessage(msg);
      if (extracted?.error) {
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `⚠️ ${extracted.error}`,
        });
        return;
      }
      if (extracted?.fileId) {
        await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
        await applyCapturedWallpaper(env, requestOrigin, msg.chat.id, extracted, config);
        return;
      }

      await env.TOPIC_MAP.delete(`await_badge:${uid}`);
      await env.TOPIC_MAP.delete(`await_verify_quiz:${uid}`);
      await env.TOPIC_MAP.delete(`await_banner:${uid}`);
      await env.TOPIC_MAP.put(`await_wallpaper:${uid}`, '1', { expirationTtl: 300 });
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: [
          `🖼️ <b>设置面板自定义壁纸（5 分钟内有效）</b>`,
          ``,
          `请直接发送一张 <b>普通照片</b> 给我（推荐，Telegram 会自动压成高清省流图，手机滑起来最丝滑）；`,
          `也支持发送 <b>≤ 8 MB</b> 的 JPG / PNG / WebP / AVIF 原图文件。`,
          ``,
          `<i>💡 也可回复任意图片发 <code>/setbg</code>，或发 <code>/setbg clear</code> 清除壁纸，<code>/cancel</code> 取消。</i>`,
        ].join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }

    // Admin badge capture commands (/set or /setbadge, /resetbadge)
    if (isAdmin && (parsed?.cmd === 'set' || parsed?.cmd === 'setbadge')) {
      await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
      await env.TOPIC_MAP.delete(`await_banner:${uid}`);
      await env.TOPIC_MAP.delete(`await_verify_quiz:${uid}`);
      try {
        const captured = await extractStickersFromMessage(env, msg);
        if (captured) {
          await env.TOPIC_MAP.delete(`await_badge:${uid}`);
          await applyCapturedStickersAsBadge(env, requestOrigin, msg.chat.id, captured, config);
          return;
        }
      } catch (err) {
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `⚠️ 读取贴纸/表情失败：${err.message}`,
        });
        return;
      }

      await env.TOPIC_MAP.put(`await_badge:${uid}`, '1', { expirationTtl: 300 });
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: [
          `✨ <b>设置票根动态贴纸徽章（5 分钟内有效）</b>`,
          ``,
          `请直接发送以下任意一种内容给我：`,
          `1. 贴纸包 / 表情包链接（如 <code>https://t.me/addstickers/...</code>）`,
          `2. 任意一张 <b>Telegram 贴纸</b>（静态/动态均可）`,
          `3. 你收藏的 <b>TG 自定义表情（Custom Emoji）</b>`,
          ``,
          `<i>也可以直接一步发：<code>/set https://t.me/addstickers/贴纸包名</code></i>`,
          `<i>💡 设名片顶部图片横幅请用 <code>/settop</code>，设背景壁纸请用 <code>/setbg</code>。</i>`,
        ].join('\n'),
        parse_mode: 'HTML',
      });
      return;
    }

    if (isAdmin && parsed?.cmd === 'resetbadge') {
      await env.TOPIC_MAP.delete(`await_badge:${uid}`);
      await savePanelConfig(env, {
        profile: { emblem: { type: 'builtin', variant: 'owner' } },
      });
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: '🌸 已恢复默认的玫瑰矢量徽章！',
        reply_markup: {
          inline_keyboard: [[buildPanelButton(env, requestOrigin, '🎫 打开个人面板查看', { isGroup: false })]],
        },
      });
      return;
    }

    if (isAdmin && parsed?.cmd === 'cancel') {
      await env.TOPIC_MAP.delete(`await_badge:${uid}`);
      await env.TOPIC_MAP.delete(`await_verify_quiz:${uid}`);
      await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
      await env.TOPIC_MAP.delete(`await_banner:${uid}`);
      await tgCall(env, 'sendMessage', { chat_id: msg.chat.id, text: '已取消当前录入流程。' });
      return;
    }

    // Admin 2-step custom sticker quiz builder (/add or /addverify)
    if (isAdmin && (parsed?.cmd === 'add' || parsed?.cmd === 'addverify')) {
      await env.TOPIC_MAP.delete(`await_badge:${uid}`);
      await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
      await env.TOPIC_MAP.delete(`await_banner:${uid}`);
      // 1-step shortcut: replying to a sticker with `/add 问题 | 正确 | 错1 | 错2 | 错3`
      let targetSticker = msg.reply_to_message?.sticker
        ? normalizeStickerObject(msg.reply_to_message.sticker)
        : null;
      let quizArgs = parsed.args || '';

      // Also support `/add https://t.me/addstickers/xxx 问题 | 正确 | 错1 | 错2 | 错3`
      if (!targetSticker && quizArgs) {
        const firstToken = quizArgs.split(/\s+/)[0];
        const packName = parseStickerPackName(firstToken);
        if (packName) {
          try {
            const setRes = await tgCall(env, 'getStickerSet', { name: packName });
            const firstSticker = setRes?.result?.stickers?.[0];
            if (firstSticker) {
              targetSticker = normalizeStickerObject(firstSticker);
              quizArgs = quizArgs.slice(firstToken.length).trim();
            }
          } catch {
            // Fall through to normal flow
          }
        }
      }

      const inlineQuiz = quizArgs ? parseStickerQuizInput(quizArgs) : null;

      if (targetSticker && inlineQuiz) {
        const list = Array.isArray(config.pmBot.stickerChallenges)
          ? [...config.pmBot.stickerChallenges]
          : [];
        list.unshift({
          id: `sq_${Date.now()}`,
          ...targetSticker,
          ...inlineQuiz,
        });
        await savePanelConfig(env, { pmBot: { stickerChallenges: list.slice(0, 40) } });
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `🎭 <b>表情包验证题已录入！</b>（当前题库共 ${list.length} 题）\n\n• 题目：${escapeHtml(inlineQuiz.question)}\n• 正确答案：✅ ${escapeHtml(inlineQuiz.answer)}\n• 干扰项：${inlineQuiz.wrong.map(escapeHtml).join(' / ')}`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🎭 立即启用「表情包看图猜题」模式', callback_data: 'cfg:mode:sticker_quiz' }],
              [buildPanelButton(env, requestOrigin, '⚙️ 打开小程序管理题库', { isGroup: false, query: 'settings=modes' })],
            ],
          },
        });
        return;
      }

      if (targetSticker) {
        await safePutJSON(
          env.TOPIC_MAP,
          `await_verify_quiz:${uid}`,
          { step: 'question', sticker: targetSticker },
          { expirationTtl: 300 }
        );
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `✨ 已选中该贴纸！请直接发送题目和选项（用<b>空格</b>、换行、逗号或 <code>|</code> 隔开均可，<b>第 1 个选项为正确答案</b>）：\n\n<code>这个画面在干嘛？ 坐在木凳上晃腿 霸王龙写微积分 外星人修飞船 电饭煲考驾照</code>\n\n<i>发送 /cancel 可取消。</i>`,
          parse_mode: 'HTML',
        });
        return;
      }

      await safePutJSON(env.TOPIC_MAP, `await_verify_quiz:${uid}`, { step: 'sticker' }, { expirationTtl: 300 });
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: `🎭 <b>添加表情包看图验证题（第 1/2 步）</b>\n\n请直接发送一张你收藏的 <b>Telegram 贴纸</b>（静态/动态均可）给我！\n\n<i>下一步直接用空格隔开发送「问题 正确答案 错1 错2 错3」即可；发 /cancel 取消。</i>`,
        parse_mode: 'HTML',
      });
      return;
    }

    if (isAdmin && !parsed) {
      // Handle 2-step /addverify capture flow
      const quizSession = await safeGetJSON(env.TOPIC_MAP, `await_verify_quiz:${uid}`, null);
      if (quizSession?.step === 'sticker') {
        const captured = msg.sticker ? normalizeStickerObject(msg.sticker) : null;
        if (!captured) {
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: '请发送一张 Telegram 贴纸（或发送 /cancel 取消）。',
          });
          return;
        }
        await safePutJSON(
          env.TOPIC_MAP,
          `await_verify_quiz:${uid}`,
          { step: 'question', sticker: captured },
          { expirationTtl: 300 }
        );
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `✨ 收到表情包！<b>第 2/2 步</b>：请发给我题目和选项（用<b>空格</b>、换行、逗号或 <code>|</code> 隔开都行，<b>第 1 个选项是正确答案</b>）：\n\n<code>这个表情是什么情绪？ 惊讶 开心 生气 困了</code>\n\n<i>发 /cancel 可取消。</i>`,
          parse_mode: 'HTML',
        });
        return;
      }

      if (quizSession?.step === 'question' && quizSession.sticker) {
        const parsedQuiz = parseStickerQuizInput(msg.text || '');
        if (!parsedQuiz) {
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: '格式还差一点哦，请用空格或换行分隔：<code>题目 正确答案 错误项1 错误项2 错误项3</code>（至少需要 1 个正确项和 1 个错误项）。',
            parse_mode: 'HTML',
          });
          return;
        }
        await env.TOPIC_MAP.delete(`await_verify_quiz:${uid}`);
        const list = Array.isArray(config.pmBot.stickerChallenges)
          ? [...config.pmBot.stickerChallenges]
          : [];
        list.unshift({
          id: `sq_${Date.now()}`,
          ...quizSession.sticker,
          ...parsedQuiz,
        });
        await savePanelConfig(env, { pmBot: { stickerChallenges: list.slice(0, 40) } });
        await tgCall(env, 'sendMessage', {
          chat_id: msg.chat.id,
          text: `🎉 <b>表情包验证题录入成功！</b>（当前题库共 <b>${list.length}</b> 题）\n\n• 题目：${escapeHtml(parsedQuiz.question)}\n• 正确答案：✅ ${escapeHtml(parsedQuiz.answer)}\n• 干扰项：${parsedQuiz.wrong.map(escapeHtml).join(' / ')}\n\n<i>想继续录下一题随时发 /add 即可！</i>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🎭 立即启用「表情包看图猜题」模式', callback_data: 'cfg:mode:sticker_quiz' }],
              [buildPanelButton(env, requestOrigin, '⚙️ 打开小程序管理题库', { isGroup: false, query: 'settings=modes' })],
            ],
          },
        });
        return;
      }

      const waitingBanner = await env.TOPIC_MAP.get(`await_banner:${uid}`);
      if (waitingBanner === '1') {
        // Never swallow an owner's DM-mode reply to a visitor's forwarded message during the 5-min /setbanner window
        const repliedToVisitorDm =
          msg.reply_to_message?.message_id &&
          Boolean(await lookupDmMessageEntry(env, msg.reply_to_message.message_id).catch(() => null));
        if (!repliedToVisitorDm) {
          const extracted = extractBannerFromMessage(msg);
          if (extracted?.error) {
            await tgCall(env, 'sendMessage', {
              chat_id: msg.chat.id,
              text: `⚠️ ${extracted.error}`,
            });
            return;
          }
          if (extracted?.fileId) {
            await env.TOPIC_MAP.delete(`await_banner:${uid}`);
            await applyCapturedBanner(env, requestOrigin, msg.chat.id, extracted);
            return;
          }
          // Non-image plain message: exit /setbanner wait so normal commands or replies are never blocked
          await env.TOPIC_MAP.delete(`await_banner:${uid}`);
        }
      }

      const waitingWallpaper = await env.TOPIC_MAP.get(`await_wallpaper:${uid}`);
      if (waitingWallpaper === '1') {
        // Never swallow an owner's DM-mode reply to a visitor's forwarded message during the 5-min /setbg window
        const repliedToVisitorDm =
          msg.reply_to_message?.message_id &&
          Boolean(await lookupDmMessageEntry(env, msg.reply_to_message.message_id).catch(() => null));
        if (!repliedToVisitorDm) {
          const extracted = extractWallpaperFromMessage(msg);
          if (extracted?.error) {
            await tgCall(env, 'sendMessage', {
              chat_id: msg.chat.id,
              text: `⚠️ ${extracted.error}`,
            });
            return;
          }
          if (extracted?.fileId) {
            await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
            await applyCapturedWallpaper(env, requestOrigin, msg.chat.id, extracted, config);
            return;
          }
          // Non-image plain message: exit /setbg wait so normal commands or replies are never blocked
          await env.TOPIC_MAP.delete(`await_wallpaper:${uid}`);
        }
      }

      const waitingBadge = await env.TOPIC_MAP.get(`await_badge:${uid}`);
      if (waitingBadge === '1') {
        try {
          const captured = await extractStickersFromMessage(env, msg);
          if (captured) {
            await env.TOPIC_MAP.delete(`await_badge:${uid}`);
            await applyCapturedStickersAsBadge(env, requestOrigin, msg.chat.id, captured, config);
            return;
          }
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: '未识别到贴纸、TG 自定义表情或贴纸包链接，请重新发送（支持直接发贴纸、发收藏表情，或发 t.me/addstickers/... 链接）。',
          });
          return;
        } catch (err) {
          await env.TOPIC_MAP.delete(`await_badge:${uid}`);
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: `⚠️ 获取贴纸失败：${err.message}`,
          });
          return;
        }
      }

      // Zero-command playlist capture: primary owner forwards/sends native audio directly to bot (non-reply, non-command).
      // Restricting to the primary owner when ADMIN_IDS is configured preserves co-admin DM mode hints.
      if (
        msg.audio?.file_id &&
        !msg.reply_to_message &&
        !extractCommand(msg.caption || '') &&
        (await isMusicOwner(env, msg.from.id))
      ) {
        await handleAdminAudioCapture(env, requestOrigin, msg);
        return;
      }
    }

    if (!isAdmin && (await env.TOPIC_MAP.get(`banned:${uid}`)) === '1') {
      return;
    }

    if (parsed) {
      if (parsed.cmd === 'start') {
        if (inboxMode === 'dm' && uid === getOwnerChatId(env)) {
          await clearOwnerUnreachable(env);
        }
        // Deep-link audio playback fallback (`/start song_<id>`) for visitors who haven't started the bot yet.
        // Delivers the owner's public playlist audio directly without creating a visitor topic or nagging with captcha.
        const songMatch = String(parsed.args || '')
          .trim()
          .match(/^song_([a-z0-9_]{4,24})$/i);
        if (songMatch) {
          const playRes = await sendMusicTrackToUser(env, requestOrigin, msg.from.id, songMatch[1], config, {
            isAdmin,
            fromStart: true,
          });
          if (!playRes.ok) {
            if (playRes.rateLimited || playRes.banned) return;
            const rows = [];
            if (playRes.sourceUrl) {
              rows.push([{ text: '📢 前往频道原帖收听', url: playRes.sourceUrl }]);
            }
            rows.push([buildPanelButton(env, requestOrigin, '✨ 打开个人面板', { isGroup: false })]);
            await tgCall(env, 'sendMessage', {
              chat_id: msg.chat.id,
              text: playRes.notFound
                ? '🎵 这首歌已从歌单下架或暂未开放，可以打开名片听听其他推荐～'
                : `⚠️ ${escapeHtml(playRes.error || '音频发送失败，请稍后重试。')}`,
              parse_mode: 'HTML',
              reply_markup: { inline_keyboard: rows },
            }).catch(() => {});
          }
          return;
        }
        // Record first-touch source attribution (`src_<channel>`) before verification so
        // visitors who must verify first still retain their referral source.
        if (!isAdmin && parsed.args && parsed.args.startsWith('src_')) {
          const src = normalizeSourceParam(parsed.args);
          if (src) {
            await rememberPendingSource(env, uid, src).catch(() => {});
          }
        }
        const verified = await env.TOPIC_MAP.get(`verified:${uid}`);
        const needsVerify = await env.TOPIC_MAP.get(`needs_verify:${uid}`);
        const verifyMode =
          config.pmBot.verificationMode || (config.pmBot.enableVerification ? 'emoji' : 'off');
        const mustVerifyNow = inboxMode !== 'off' && !isAdmin && verifyMode !== 'off' && (!verified || needsVerify);

        if (mustVerifyNow) {
          // Every /start re-issues a challenge message; cap repeats so it cannot be used to spam the chat
          if (!(await checkRateLimit(env, `rl:start:${uid}`, 5, 60))) return;
          const inCooldown = await env.TOPIC_MAP.get(`verify_cool:${uid}`);
          if (inCooldown) {
            const hinted = await env.TOPIC_MAP.get(`verify_cool_hint:${uid}`);
            if (!hinted) {
              const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
              await env.TOPIC_MAP.put(`verify_cool_hint:${uid}`, '1', { expirationTtl: cooldownMins * 60 });
              await tgCall(env, 'sendMessage', {
                chat_id: msg.chat.id,
                text: '⏳ 人机验证仍在冷却中，请稍等几分钟后再发送消息重新验证。',
              }).catch(() => {});
            }
            return;
          }

          const recForStart = await getStore(env).getVisitor(uid);
          if (config.pmBot.enableCasCheck !== false && !recForStart?.casExempt) {
            const cas = await checkCasBlacklist(env, uid);
            if (cas.isSpammer) {
              await env.TOPIC_MAP.put(`banned:${uid}`, '1');
              await upsertVisitorProfile(env, msg.from, {
                incrementMsg: false,
                lastPreview: '[命中 CAS 黑名单 · 已自动拦截]',
              }).catch(() => {});
              await invalidateVisitorSummaryCache(env).catch(() => {});
              await recordBlockedSpam(env, config, {
                reason: 'cas',
                user: msg.from,
                detail: cas.offenses ? `${cas.offenses}x` : '',
                preview: msg.text || '/start',
              });
              return;
            }
          }

          await startVerificationChallenge(env, requestOrigin, msg, config, null, { fromStart: true });
          return;
        }

        if (config.pmBot.enableStartWelcome !== false) {
          await handlePrivatePanelCommand(env, requestOrigin, msg, config, {
            isStart: true,
            canChatNow: inboxMode !== 'off' && !isAdmin,
          });
        }
        return;
      }
      if (parsed.cmd === 'panel' || parsed.cmd === 'me') {
        await handlePrivatePanelCommand(env, requestOrigin, msg, config, { isStart: false });
        return;
      }
      if (parsed.cmd === 'checkin' || parsed.cmd === 'sign') {
        await handleCheckinCommand(env, requestOrigin, msg, config);
        return;
      }
      if (parsed.cmd === 'rank') {
        await handleRankCommand(env, requestOrigin, msg, config);
        return;
      }
      if (!isAdmin) return;
    }

    // Owner reply / moderation handling in DM push mode (never forwards owner messages as visitor PMs).
    // `dmmap:*` keys are the owner's private-chat message IDs, and Telegram numbers private-chat
    // messages per conversation, so only the owner may resolve them; other admins would hit
    // unrelated visitors' mappings.
    if (isAdmin && inboxMode === 'dm') {
      if (uid === getOwnerChatId(env)) {
        await handleOwnerDmReply(env, requestOrigin, msg, config, parsed);
      } else {
        await notifyCoAdminInDmMode(env, msg);
      }
      return;
    }

    if (inboxMode === 'off') {
      // No notification group or ADMIN_IDS configured yet: reply with the welcome card, honoring the /start toggles
      if (config.pmBot.enableStartWelcome !== false) {
        await handlePrivatePanelCommand(env, requestOrigin, msg, config, { isStart: true });
      }
      return;
    }

    const verified = await env.TOPIC_MAP.get(`verified:${uid}`);
    const isTrusted = verified === 'trusted';

    // Layer 2 & 4: Evaluate de-obfuscated keyword blocklist & built-in commercial ad-blast detector
    // BEFORE rate-limit KV writes so spam floods can never exhaust Cloudflare's free daily KV write quota.
    const risk = !isAdmin && !isTrusted ? assessIncomingRisk(msg, config.pmBot) : null;
    if (risk?.isBlockedKeyword || risk?.isObviousSpamAd) {
      const isAdBlast = !risk.isBlockedKeyword && risk.isObviousSpamAd;
      let isEstablished = false;
      if (isAdBlast) {
        try {
          const preRec = await getStore(env).getVisitor(uid);
          isEstablished = Number(preRec?.admin_msg_count || 0) > 0;
        } catch {
          // Fail-safe on transient storage read error: never permanently auto-ban when visitor history can't be checked
          isEstablished = true;
        }
      }
      // Never auto-ban established visitors (`admin_msg_count > 0`) on heuristic ad_blast
      if (!isAdBlast || !isEstablished) {
        const shouldAutoBan =
          isAdBlast || !verified || Boolean(await env.TOPIC_MAP.get(`probation:${uid}`).catch(() => null));
        const kwMuted = shouldAutoBan ? false : Boolean(await env.TOPIC_MAP.get(`kw_spam_cool:${uid}`));
        if (shouldAutoBan) {
          await env.TOPIC_MAP.put(`banned:${uid}`, '1').catch(() => {});
        }
        if (!kwMuted) {
          if (!shouldAutoBan) {
            const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
            await env.TOPIC_MAP.put(`kw_spam_cool:${uid}`, '1', { expirationTtl: cooldownMins * 60 }).catch(() => {});
          }
          await recordBlockedSpam(env, config, {
            reason: isAdBlast ? 'ad_blast' : 'keyword',
            user: msg.from,
            detail: risk.matchedKeyword || risk.adBlastSignal || '',
            preview: msg.text || msg.caption || '',
          });
        }
        return;
      }
    }

    const allowed = await checkRateLimit(env, `rl:msg:${uid}`, 40, 60);
    if (!allowed) return;

    const rec = await getStore(env).getVisitor(uid);
    if (rec?.closed) {
      await tgCall(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: '🔒 当前对话已结束，如需再次联系请等待站长重新开启。',
      });
      return;
    }

    const needsVerify = await env.TOPIC_MAP.get(`needs_verify:${uid}`);
    const verifyMode = config.pmBot.verificationMode || (config.pmBot.enableVerification ? 'emoji' : 'off');

    if (!isAdmin && verifyMode !== 'off' && (!verified || needsVerify)) {
      // Short-circuit cooldown before external CAS lookup to save subrequests under spam bursts
      const inCooldown = await env.TOPIC_MAP.get(`verify_cool:${uid}`);
      if (inCooldown) {
        const hinted = await env.TOPIC_MAP.get(`verify_cool_hint:${uid}`);
        if (!hinted) {
          const cooldownMins = Math.max(1, Number(config.pmBot.cooldownMinutes || 10));
          await env.TOPIC_MAP.put(`verify_cool_hint:${uid}`, '1', { expirationTtl: cooldownMins * 60 });
          await tgCall(env, 'sendMessage', {
            chat_id: msg.chat.id,
            text: '⏳ 人机验证仍在冷却中，请稍等几分钟后再发送消息重新验证。',
          }).catch(() => {});
        }
        return;
      }

      // Layer 1: CAS global spammer blacklist check (only for unverified strangers, KV-cached 6h/24h; skipped if manually unbanned)
      if (config.pmBot.enableCasCheck !== false && !rec?.casExempt) {
        const cas = await checkCasBlacklist(env, uid);
        if (cas.isSpammer) {
          await env.TOPIC_MAP.put(`banned:${uid}`, '1');
          await upsertVisitorProfile(env, msg.from, {
            incrementMsg: false,
            lastPreview: '[命中 CAS 黑名单 · 已自动拦截]',
          }).catch(() => {});
          await invalidateVisitorSummaryCache(env).catch(() => {});
          await recordBlockedSpam(env, config, {
            reason: 'cas',
            user: msg.from,
            detail: cas.offenses ? `${cas.offenses}x` : '',
            preview: msg.text || msg.caption || '',
          });
          return;
        }
      }
      await startVerificationChallenge(env, requestOrigin, msg, config, risk);
      return;
    }

    if (!isAdmin && !isTrusted) {
      const smartHeld = await checkAndApplySmartHold(env, msg, config, { risk, rec, isTrusted }).catch(() => null);
      if (smartHeld?.held) return;
      const held = await checkAndApplyProbation(env, requestOrigin, msg, config);
      if (held) return;
    }

    await processVisitorMessage(env, requestOrigin, msg, config);
  }
}

/**
 * Initiates private chat / verification right from the Mini App `[发私信]` button
 * so collapsing the WebApp drops the visitor directly onto an active verification prompt or input box.
 */
export async function initiateChatFromMiniApp(env, requestOrigin, tgUser, config = null, options = {}) {
  if (!env.BOT_TOKEN || !tgUser?.id) {
    return { ok: false, needsDeepLink: true };
  }
  const cfg = config || (await loadPanelConfig(env));
  const uid = String(tgUser.id);
  // Each call can make the bot send messages, so cap it per user (button double-taps, scripted replays)
  if (!(await checkRateLimit(env, `rl:chatstart:${uid}`, 3, 60))) {
    return { ok: true, needsDeepLink: false, rateLimited: true };
  }
  const isAdmin = await isUserAdmin(env, tgUser.id, tgCall);
  if (!isAdmin && (await env.TOPIC_MAP?.get(`banned:${uid}`)) === '1') {
    return { ok: true, needsDeepLink: false };
  }

  const incomingSource = normalizeSourceParam(options?.source || '');
  if (!isAdmin && incomingSource) {
    await rememberPendingSource(env, uid, incomingSource).catch(() => {});
  }

  const inboxMode = await resolveInboxMode(env);
  const verified = env.TOPIC_MAP ? await env.TOPIC_MAP.get(`verified:${uid}`) : null;
  const needsVerify = env.TOPIC_MAP ? await env.TOPIC_MAP.get(`needs_verify:${uid}`) : null;
  const verifyMode = cfg.pmBot.verificationMode || (cfg.pmBot.enableVerification ? 'emoji' : 'off');
  const mustVerify = inboxMode !== 'off' && !isAdmin && verifyMode !== 'off' && (!verified || needsVerify);

  try {
    // Inbox off (no group bound, no ADMIN_IDS): messages would not reach anyone, so don't invite them
    if (inboxMode === 'off' && !isAdmin) {
      const offCdKey = `pm_prompt_cd:${uid}`;
      const alreadyNotified = env.TOPIC_MAP ? await env.TOPIC_MAP.get(offCdKey) : null;
      if (!alreadyNotified) {
        await tgCall(env, 'sendMessage', {
          chat_id: Number(tgUser.id),
          text: '🌸 站长暂未开启私信功能，暂时无法通过这里留言，可以先通过名片上的其他方式联系哦。',
        });
        if (env.TOPIC_MAP) {
          await env.TOPIC_MAP.put(offCdKey, '1', { expirationTtl: 300 });
        }
      }
      return { ok: true, needsDeepLink: false, triggeredVerification: false, inboxOff: true };
    }

    if (mustVerify) {
      await startVerificationChallenge(
        env,
        requestOrigin,
        {
          message_id: 0,
          from: tgUser,
          chat: { id: Number(tgUser.id), type: 'private' },
          text: '/start',
        },
        cfg,
        null,
        { fromStart: true, refreshExisting: true }
      );
      return { ok: true, needsDeepLink: false, triggeredVerification: true };
    }

    const promptCdKey = `pm_prompt_cd:${uid}`;
    const alreadyPrompted = env.TOPIC_MAP ? await env.TOPIC_MAP.get(promptCdKey) : null;
    if (!alreadyPrompted) {
      await tgCall(env, 'sendMessage', {
        chat_id: Number(tgUser.id),
        text: '💬 请直接在下方输入框打字（或发图片 / 语音）留言，主人看到后会尽快回复您 🌸',
      });
      if (env.TOPIC_MAP) {
        await env.TOPIC_MAP.put(promptCdKey, '1', { expirationTtl: 300 });
      }
    }
    return { ok: true, needsDeepLink: false, triggeredVerification: false };
  } catch (err) {
    // 403 Forbidden if user opened Direct-Link Mini App from a group before ever pressing Start on the bot
    if (Number(err?.code) === 403 || /bot can't initiate|chat not found|forbidden/i.test(String(err?.message))) {
      return { ok: true, needsDeepLink: true };
    }
    return { ok: false, needsDeepLink: true };
  }
}

/**
 * Synchronizes Telegram Bot commands, pre-Start description (`setMyDescription`),
 * bottom-left menu button (`setChatMenuButton`), and cached `@username` without needing `/setup`.
 */
/**
 * Looks up the bot's @username via getMe when neither BOT_USERNAME nor the cached KV value is known.
 * Returns '' on failure.
 */
export async function resolveBotUsername(env, config = null) {
  const known = String(env.BOT_USERNAME || config?.botUsername || '').trim().replace(/^@/, '');
  if (known || !env.BOT_TOKEN) return known;
  try {
    const me = (await tgCall(env, 'getMe', {}))?.result;
    return String(me?.username || '').trim();
  } catch {
    return '';
  }
}

/**
 * Auto-upgrades existing Webhooks to subscribe to `message_reaction` without requiring
 * existing deployments to re-run `/setup`. Strictly refuses to call `setWebhook` when
 * `WEBHOOK_SECRET` is unset so secret_token verification is never accidentally dropped.
 */
/**
 * One-time background sync of the admin private slash-command menu when new commands (e.g. /settop)
 * ship in an upgrade so existing deployments don't have to re-run `/setup`.
 */
export async function ensureAdminCommandsSynced(env, config = null) {
  if (!env?.BOT_TOKEN || !env?.TOPIC_MAP) return { skipped: true, reason: 'missing_env' };
  const rev = await env.TOPIC_MAP.get(BOT_COMMANDS_REV_KEY).catch(() => null);
  if (rev === BOT_COMMANDS_REV) {
    return { skipped: true, reason: 'already_synced' };
  }
  const cfg = config || (await loadPanelConfig(env));
  const { adminPrivateCommands } = buildBotCommandSets(cfg);
  const adminIdSet = parseAdminIds(env);
  if (adminIdSet.size === 0) return { skipped: true, reason: 'no_admin_ids' };
  let okCount = 0;
  for (const adminId of adminIdSet) {
    const r = await tgCall(env, 'setMyCommands', {
      commands: adminPrivateCommands,
      scope: { type: 'chat', chat_id: Number(adminId) },
    }).catch(() => null);
    if (r?.ok) okCount += 1;
  }
  if (okCount > 0) {
    await env.TOPIC_MAP.put(BOT_COMMANDS_REV_KEY, BOT_COMMANDS_REV).catch(() => {});
    return { ok: true, updated: true, count: okCount };
  }
  return { ok: false, updated: false };
}

export async function ensureWebhookReactionSubscription(env) {
  if (!env?.BOT_TOKEN || !env?.TOPIC_MAP) return { skipped: true, reason: 'missing_env' };
  const rev = await env.TOPIC_MAP.get(WEBHOOK_UPDATES_REV_KEY).catch(() => null);
  if (rev === WEBHOOK_UPDATES_REV) {
    return { skipped: true, reason: 'already_synced' };
  }
  if (!env.WEBHOOK_SECRET) {
    return { skipped: true, reason: 'no_webhook_secret' };
  }
  try {
    const info = await tgCall(env, 'getWebhookInfo', {});
    const currentUrl = String(info?.result?.url || '').trim();
    if (!currentUrl) {
      return { skipped: true, reason: 'no_webhook_url' };
    }
    const allowed = Array.isArray(info?.result?.allowed_updates) ? info.result.allowed_updates : [];
    if (!allowed.includes('message_reaction')) {
      await tgCall(env, 'setWebhook', {
        url: currentUrl,
        allowed_updates: WEBHOOK_ALLOWED_UPDATES,
        secret_token: env.WEBHOOK_SECRET,
      });
      await env.TOPIC_MAP.put(WEBHOOK_UPDATES_REV_KEY, WEBHOOK_UPDATES_REV);
      return { ok: true, updated: true, url: currentUrl };
    }
    await env.TOPIC_MAP.put(WEBHOOK_UPDATES_REV_KEY, WEBHOOK_UPDATES_REV);
    return { ok: true, updated: false, url: currentUrl };
  } catch (err) {
    return { ok: false, error: err?.message || 'webhook_sync_failed' };
  }
}

export async function syncTelegramBotSurface(env, requestOrigin, config = null, options = {}) {
  if (!env.BOT_TOKEN) return { ok: false };
  const { persistUsername = true } = options;
  const cfg = config || (await loadPanelConfig(env));
  const results = {};

  // 1. Resolve & persist bot `@username` if not already known in env or KV.
  // Callers that just saved the config (Settings API) resolve it before saving instead, because a
  // second background savePanelConfig here could race the owner's save and write back stale settings.
  if (persistUsername && !env.BOT_USERNAME && !cfg.botUsername) {
    const uname = await resolveBotUsername(env, cfg);
    if (uname) {
      await savePanelConfig(env, { botUsername: uname });
      results.botUsername = uname;
    }
  }

  // 2. Sync pre-Start empty-chat greeting ("What can this bot do?")
  if (cfg.pmBot?.syncBotDescription !== false) {
    const desc = String(cfg.pmBot?.welcomeText || '').trim().slice(0, 512);
    results.description = await tgCall(env, 'setMyDescription', { description: desc }).catch((e) => ({
      error: e.message,
    }));
  }

  // 3. Sync private & group command menus (shared source of truth with /bind)
  const { privateCommands, groupCommands, adminPrivateCommands, supergroupAdminCommands } =
    buildBotCommandSets(cfg);

  results.privateCommands = await tgCall(env, 'setMyCommands', {
    commands: privateCommands,
    scope: { type: 'all_private_chats' },
  }).catch((e) => ({ error: e.message }));
  results.groupCommands = await tgCall(env, 'setMyCommands', {
    commands: groupCommands,
    scope: { type: 'all_group_chats' },
  }).catch((e) => ({ error: e.message }));

  const adminIdSet = parseAdminIds(env);
  const supergroupId = await resolveSupergroupId(env);
  if (supergroupId) {
    try {
      const adminsRes = await tgCall(env, 'getChatAdministrators', { chat_id: supergroupId });
      for (const m of adminsRes?.result || []) {
        if (m?.user?.id && !m.user.is_bot) adminIdSet.add(String(m.user.id));
      }
    } catch {
      // Ignore
    }
    results.supergroupAdminCommands = await tgCall(env, 'setMyCommands', {
      commands: supergroupAdminCommands,
      scope: { type: 'chat_administrators', chat_id: Number(supergroupId) },
    }).catch((e) => ({ error: e.message }));
  }

  results.adminPrivateCommands = [];
  for (const adminId of adminIdSet) {
    const r = await tgCall(env, 'setMyCommands', {
      commands: adminPrivateCommands,
      scope: { type: 'chat', chat_id: Number(adminId) },
    }).catch((e) => ({ adminId, error: e.message }));
    results.adminPrivateCommands.push({ adminId, ok: Boolean(r?.ok), error: r?.error });
  }
  if (env?.TOPIC_MAP && results.adminPrivateCommands.some((item) => item.ok)) {
    await env.TOPIC_MAP.put(BOT_COMMANDS_REV_KEY, BOT_COMMANDS_REV).catch(() => {});
  }

  // 4. Sync bottom-left chat menu button (`个人面板` WebApp vs clean `default` command menu)
  const cleanOrigin = String(requestOrigin || '').replace(/\/$/, '');
  const showMenuBtn = cfg.pmBot?.showChatMenuButton !== false && /^https:\/\//i.test(cleanOrigin);
  results.menuButton = await tgCall(env, 'setChatMenuButton', {
    menu_button: showMenuBtn
      ? {
          type: 'web_app',
          text: '个人面板',
          web_app: { url: `${cleanOrigin}/` },
        }
      : { type: 'default' },
  }).catch((e) => ({ error: e.message }));

  // 5. Auto-upgrade legacy Webhooks to subscribe to `message_reaction` (guarded by WEBHOOK_SECRET & KV rev flag)
  results.webhookReactions = await ensureWebhookReactionSubscription(env);

  return { ok: true, results };
}

/**
 * Sends a direct reply (text and/or photo) from the Admin inside the Mini App Visitor Chat Drawer
 * directly to the visitor in private chat, while silently mirroring into the Forum Supergroup Topic
 * (if bound) and archiving into `history:<uid>` so Mini App and Telegram Topics stay 100% synced.
 */
export async function sendAdminDirectVisitorReply(env, requestOrigin, targetUid, payload = {}, options = {}) {
  const uid = String(targetUid || '').trim();
  if (!/^\d+$/.test(uid)) {
    throw new Error('无效的访客 UID');
  }
  if (!env.BOT_TOKEN) {
    throw new Error('尚未配置 BOT_TOKEN，本地预览模式下无法向真实 Telegram 发送消息');
  }

  const rawText = String(payload.text || '').trim();
  const photoFile = payload.photoFile || null;

  if (!rawText && !photoFile) {
    throw new Error('请输入消息内容或选择一张图片');
  }
  if (photoFile) {
    const mime = String(photoFile.type || '').toLowerCase();
    if (mime && !mime.startsWith('image/') && mime !== 'application/octet-stream') {
      throw new Error('仅支持发送图片文件（JPG / PNG / WebP / GIF）');
    }
    if (mime === 'image/svg+xml') {
      throw new Error('Telegram 照片接口不支持 SVG，请发送 PNG / JPG / WebP 图片');
    }
    if (Number(photoFile.size) <= 0 || Number(photoFile.size) > 10 * 1024 * 1024) {
      throw new Error('单张图片大小需在 10 MB 以内');
    }
    // MIME is client-controlled (and may be empty / octet-stream): verify real magic bytes
    const head = new Uint8Array(await photoFile.slice(0, 12).arrayBuffer());
    if (!sniffSupportedImage(head)) {
      throw new Error('仅支持发送图片文件（JPG / PNG / WebP / GIF）');
    }
  }

  // The lookups the topic mirror needs (visitor record, bound group, the visitor message to quote)
  // don't depend on delivering to the visitor, so they run while that Telegram call is in flight.
  const prefetch = (async () => {
    const [storedRec, groupId] = await Promise.all([
      getStore(env).getVisitor(uid),
      resolveSupergroupId(env),
    ]);
    const visitorRec = storedRec || { userId: uid };
    const quoted =
      groupId && visitorRec.thread_id
        ? await findLatestVisitorTopicMessage(env, uid, visitorRec.thread_id).catch(() => null)
        : null;
    return { rec: visitorRec, supergroupId: groupId, quoted };
  })();
  // If delivery fails we never await the prefetch; don't let its rejection go unhandled.
  prefetch.catch(() => {});

  let sentPm = null;
  try {
    if (photoFile) {
      const caption = rawText.slice(0, 1000);
      const fd = new FormData();
      fd.append('chat_id', String(Number(uid)));
      fd.append('photo', photoFile, photoFile.name || 'photo.jpg');
      if (caption) fd.append('caption', caption);
      const res = await tgCallForm(env, 'sendPhoto', fd);
      sentPm = res?.result || null;
    } else {
      const text = rawText.slice(0, 4000);
      const res = await tgCall(env, 'sendMessage', {
        chat_id: Number(uid),
        text,
      });
      sentPm = res?.result || null;
    }
  } catch (err) {
    throw new Error(`发送失败（对方可能已停用或拉黑机器人）：${err.message}`);
  }

  const { rec, supergroupId, quoted } = await prefetch;
  if (rec.closed) {
    rec.closed = false;
    await getStore(env).putVisitor(uid, rec);
  }

  const pmMessageId = sentPm?.message_id || null;
  const syntheticMsg = {
    message_id: null,
    text: photoFile ? '' : rawText.slice(0, 4000),
    caption: photoFile ? rawText.slice(0, 1000) : '',
    photo: Array.isArray(sentPm?.photo) ? sentPm.photo : null,
  };

  // Archive right away (the topic copy's ID is attached once the mirror exists), so the panel can
  // confirm the send without waiting for the second Telegram round trip.
  const exchanged = await recordVisitorExchange(env, uid, syntheticMsg, {
    sender: 'admin',
    pmMessageId,
    topicMsgId: null,
    incrementCount: true,
    preview: previewTextOfMessage(syntheticMsg),
  });

  // Silently mirror into the Admin Forum Supergroup Topic if bound. Runs after the response when the
  // caller passes `waitUntil` (the visitor already has the message; this is bookkeeping for the owner).
  const mirrorToTopic = async () => {
    let topicMsgId = null;
    try {
      const preview = photoFile ? rawText.slice(0, 80) || '[图片]' : rawText.slice(0, 80);
      const topicUser = {
        id: Number(uid),
        first_name: rec.first_name || rec.title || '',
        last_name: rec.last_name || '',
        username: rec.username || '',
      };
      // Known topic: use it directly (skips ensureVisitorTopic's re-reads and its thread-map rewrite)
      let threadId = rec.thread_id;
      if (!threadId) {
        ({ threadId } = await ensureVisitorTopic(env, requestOrigin, topicUser, preview));
      }

      // The mirror is posted by the bot, like the visitor's own copied messages, so Telegram groups
      // them under the same sender. A blockquote, plus a quote of the visitor message being answered,
      // keeps the owner's panel replies visually distinct from what the visitor said (no text label).
      const mirrorOnce = async (tid, quoteMsgId = null) => {
        const replyPart = quoteMsgId
          ? { reply_parameters: { message_id: quoteMsgId, allow_sending_without_reply: true } }
          : {};
        if (photoFile && Array.isArray(sentPm?.photo) && sentPm.photo.length > 0) {
          const largestId = sentPm.photo[sentPm.photo.length - 1].file_id;
          return tgCall(env, 'sendPhoto', {
            chat_id: supergroupId,
            message_thread_id: tid,
            photo: largestId,
            ...(rawText
              ? { caption: `<blockquote>${escapeHtml(rawText.slice(0, 900))}</blockquote>`, parse_mode: 'HTML' }
              : {}),
            disable_notification: true,
            ...replyPart,
          });
        }
        return tgCall(env, 'sendMessage', {
          chat_id: supergroupId,
          message_thread_id: tid,
          text: `<blockquote>${escapeHtml(rawText.slice(0, 3800))}</blockquote>`,
          parse_mode: 'HTML',
          disable_notification: true,
          ...replyPart,
        });
      };

      try {
        // The prefetched quote belongs to the record's topic; never quote into a different topic.
        const quoteId = threadId === rec.thread_id ? quoted?.topicMsgId || null : null;
        const mirrored = await mirrorOnce(threadId, quoteId);
        topicMsgId = mirrored?.result?.message_id || null;
      } catch (topicErr) {
        if (/thread not found|topic_deleted|message thread not found/i.test(String(topicErr.message))) {
          const store = getStore(env);
          const latestRec = (await store.getVisitor(uid)) || { userId: uid };
          delete latestRec.thread_id;
          await store.putVisitor(uid, latestRec);
          await env.TOPIC_MAP.delete(`thread:${threadId}`);
          ({ threadId } = await ensureVisitorTopic(env, requestOrigin, topicUser, preview));
          const mirroredRetry = await mirrorOnce(threadId);
          topicMsgId = mirroredRetry?.result?.message_id || null;
        }
      }
    } catch {
      // Non-fatal: visitor already received the message in private chat
    }
    if (!topicMsgId || !pmMessageId) return;
    const attached = await attachTopicMirror(env, uid, pmMessageId, topicMsgId, supergroupId).catch(() => true);
    // Recalled before the mirror landed: the archive entry is gone, so remove the orphaned copy too
    if (!attached) {
      await tgCall(env, 'deleteMessage', { chat_id: supergroupId, message_id: topicMsgId }).catch(() => {});
    }
  };
  if (supergroupId) {
    const bgTask = async () => {
      await mirrorToTopic().catch(() => {});
      if (env?.DB) await learnHamFromRepliedVisitor(env, uid).catch(() => {});
    };
    if (typeof options.waitUntil === 'function') {
      options.waitUntil(bgTask());
    } else {
      await bgTask();
    }
  } else if (env?.DB) {
    const learnTask = learnHamFromRepliedVisitor(env, uid).catch(() => {});
    if (typeof options.waitUntil === 'function') {
      options.waitUntil(learnTask);
    } else {
      await learnTask;
    }
  }

  const visitor = await getVisitorDetail(env, uid, supergroupId);
  return {
    visitor,
    message: exchanged?.message || null,
  };
}

function sniffSupportedImage(b) {
  if (!b || b.length < 4) return false;
  const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const isPng = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const isGif = b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;
  const isWebp =
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return isJpeg || isPng || isGif || isWebp;
}

export function formatTrackDuration(seconds = 0) {
  const total = Math.round(Number(seconds) || 0);
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function extractMusicTrackFromMessage(msg) {
  const audio = msg?.audio;
  if (!audio || typeof audio !== 'object' || !audio.file_id) return null;
  const fileId = String(audio.file_id || '').trim().slice(0, 256);
  if (!fileId) return null;
  const fileUniqueId = String(audio.file_unique_id || '').trim().slice(0, 128);
  const rawTitle = String(audio.title || '').trim();
  const rawFileName = String(audio.file_name || '')
    .trim()
    .replace(/\.(mp3|flac|m4a|ogg|oga|opus|wav|aac|wma|alac|aiff)$/i, '')
    .trim();
  const title = (rawTitle || rawFileName || '未命名音频').slice(0, 80);
  const performer = String(audio.performer || '').trim().slice(0, 60);
  const rawDur = Number(audio.duration);
  const duration = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(Math.round(rawDur), 86400) : 0;

  let sourceUrl = '';
  let sourceTitle = '';
  if (msg.forward_origin?.type === 'channel') {
    const uname = String(msg.forward_origin.chat?.username || '').trim();
    const msgId = Number(msg.forward_origin.message_id);
    const candidate = uname && Number.isSafeInteger(msgId) && msgId > 0 ? `https://t.me/${uname}/${msgId}` : '';
    sourceUrl = normalizeMusicSourceUrl(candidate);
    if (sourceUrl) {
      sourceTitle = String(msg.forward_origin.chat?.title || '').trim().slice(0, 60);
    }
  } else if (msg.forward_from_chat?.type === 'channel') {
    const uname = String(msg.forward_from_chat.username || '').trim();
    const msgId = Number(msg.forward_from_message_id);
    const candidate = uname && Number.isSafeInteger(msgId) && msgId > 0 ? `https://t.me/${uname}/${msgId}` : '';
    sourceUrl = normalizeMusicSourceUrl(candidate);
    if (sourceUrl) {
      sourceTitle = String(msg.forward_from_chat.title || '').trim().slice(0, 60);
    }
  }

  return {
    fileId,
    fileUniqueId,
    title,
    performer,
    duration,
    sourceUrl,
    sourceTitle,
  };
}

async function isMusicOwner(env, userId) {
  const ownerId = getOwnerChatId(env);
  if (ownerId) return String(userId) === ownerId;
  return isUserAdmin(env, userId, tgCall);
}

async function handleAdminAudioCapture(env, requestOrigin, msg) {
  const extracted = extractMusicTrackFromMessage(msg);
  if (!extracted) return;

  const { track, updatedExisting, total, trimmed, enabled } = await upsertMusicTrack(
    env,
    extracted,
    () => randomId(8)
  );

  const durStr = formatTrackDuration(track.duration);
  const metaLine = [
    `<b>${escapeHtml(track.title)}</b>`,
    track.performer ? escapeHtml(track.performer) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const lines = [
    updatedExisting
      ? `🎵 <b>已置顶更新面板歌单</b>（共 ${total} 首）`
      : `🎵 <b>已加入面板歌单</b>（共 ${total} 首）`,
    `${metaLine}${durStr ? ` <code>${durStr}</code>` : ''}`,
  ];
  if (track.sourceUrl) {
    lines.push(
      `📢 原帖：<a href="${escapeHtml(track.sourceUrl)}">${escapeHtml(track.sourceTitle || '查看频道原帖')}</a>`
    );
  }
  if (trimmed) {
    lines.push(`<i>歌单已满 ${MAX_MUSIC_TRACKS} 首，最早收录的 1 首已自动移出。</i>`);
  }
  if (enabled === false) {
    lines.push(`<i>提示：当前面板歌单展示处于关闭状态，可在设置中重新开启。</i>`);
  }

  await tgCall(env, 'sendMessage', {
    chat_id: msg.chat.id,
    reply_to_message_id: msg.message_id,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🗑️ 移出歌单', callback_data: `mus:rm:${track.id}` },
          buildPanelButton(env, requestOrigin, '✨ 查看名片', { isGroup: false }),
        ],
      ],
    },
  }).catch(() => {});
}

export async function sendMusicTrackToUser(
  env,
  requestOrigin,
  targetUserId,
  rawTrackId,
  config = null,
  options = {}
) {
  const { isAdmin = false, fromStart = false } = options;
  const uid = String(targetUserId || '').trim();
  const trackId = String(rawTrackId || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{4,24}$/.test(trackId)) {
    return { ok: false, status: 400, notFound: true, error: '无效的曲目 ID' };
  }

  if (!isAdmin && /^\d+$/.test(uid) && env.TOPIC_MAP && (await env.TOPIC_MAP.get(`banned:${uid}`)) === '1') {
    return { ok: false, status: 403, banned: true, error: '无法发送音频' };
  }

  const cfg = config || (await loadPanelConfig(env));
  const music = cfg.music || { enabled: true, tracks: [] };
  if (music.enabled === false && !isAdmin) {
    return { ok: false, status: 404, notFound: true, error: '歌单暂未开放' };
  }
  const track = (music.tracks || []).find((t) => String(t.id || '').toLowerCase() === trackId);
  if (!track || !track.fileId) {
    return { ok: false, status: 404, notFound: true, error: '这首歌已从歌单下架啦' };
  }

  if (!env.BOT_TOKEN || !/^\d+$/.test(uid)) {
    const botUsername = await resolveBotUsername(env, cfg);
    return {
      ok: true,
      delivered: false,
      needsDeepLink: true,
      deepLink: botUsername ? `https://t.me/${botUsername}?start=song_${track.id}` : '',
      sourceUrl: track.sourceUrl || '',
    };
  }

  if (!(await checkRateLimit(env, `rl:music:${uid}`, 6, 60))) {
    return { ok: false, status: 429, rateLimited: true, error: '点歌太快啦，请稍后再试' };
  }

  const captionLines = [
    `🎵 <b>${escapeHtml(track.title)}</b>${track.performer ? ` — ${escapeHtml(track.performer)}` : ''}`,
  ];
  if (track.sourceUrl) {
    captionLines.push(`📢 来源：${escapeHtml(track.sourceTitle || '公开频道')}`);
  }

  const inlineRows = [];
  if (track.sourceUrl) {
    inlineRows.push([{ text: '📢 查看频道原帖', url: track.sourceUrl }]);
  }
  if (fromStart) {
    inlineRows.push([buildPanelButton(env, requestOrigin, '✨ 打开个人面板', { isGroup: false })]);
  }

  try {
    await tgCall(env, 'sendAudio', {
      chat_id: Number(uid),
      audio: track.fileId,
      caption: captionLines.join('\n'),
      parse_mode: 'HTML',
      ...(inlineRows.length > 0 ? { reply_markup: { inline_keyboard: inlineRows } } : {}),
    });
    return {
      ok: true,
      delivered: true,
      track: {
        id: track.id,
        title: track.title,
        performer: track.performer,
        sourceUrl: track.sourceUrl,
      },
    };
  } catch (err) {
    if (
      Number(err?.code) === 403 ||
      /bot can't initiate|chat not found|forbidden|blocked by the user/i.test(String(err?.message))
    ) {
      const botUsername = await resolveBotUsername(env, cfg);
      return {
        ok: true,
        delivered: false,
        needsDeepLink: true,
        deepLink: botUsername ? `https://t.me/${botUsername}?start=song_${track.id}` : '',
        sourceUrl: track.sourceUrl || '',
      };
    }
    return {
      ok: false,
      status: 502,
      sendFailed: true,
      sourceUrl: track.sourceUrl || '',
      error: track.sourceUrl
        ? '音频直发失败，可直接前往频道原帖收听'
        : '音频发送失败，可稍后重试或提醒站长重新转发该曲目',
    };
  }
}
