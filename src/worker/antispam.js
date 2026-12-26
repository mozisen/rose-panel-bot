// 5-Layer Anti-Spam Shield for RosePanel Bot:
// 1. Combot Anti-Spam (CAS) global blacklist lookup with KV caching (fail-open)
// 2. Three-view Unicode de-obfuscation (adversarial invisible stripping with ZWJ/emoji safety,
//    NFKC + Traditional->Simplified Chinese folding, Kangxi radicals, Cyrillic/Greek/Armenian
//    homoglyphs, and compact separator/emoji-split collapse)
// 3. Risk-tiered URL scanner (entities, inline buttons, quotes, dot-substitution evasion,
//    homograph/Punycode, bare IPv4, @userinfo spoofing, short-link & weak-TLD classification)
// 4. Independent multi-family commercial promo/ad-blast evidence scorer with negation guard
// 5. Blocked-spam metrics & recoverable 30-day silent holds (D1 `spam_holds` + KV fallback)

import { ensureSchema } from './store/d1Schema.js';

// Adversarial invisible characters ONLY — intentionally excludes U+200D (ZWJ used in compound
// emojis like 🤦‍♂️ / 👨‍👩‍👧‍👦) and U+FE0E/U+FE0F (emoji variation selectors) so normal emoji never
// false-triggers zero-width obfuscation.
const ADVERSARIAL_INVISIBLE_RE = /[\u00AD\u034F\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
// U+200D (ZWJ) is only adversarial when wedged directly next to ASCII alnum or CJK characters.
const ADVERSARIAL_ZWJ_RE = /(?:[A-Za-z0-9\u4e00-\u9fff]\u200D|\u200D[A-Za-z0-9\u4e00-\u9fff])/g;
const STRIP_INVISIBLE_RE =
  /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE0E\uFE0F\uFEFF]|\p{Cf}/gu;
const COMBINING_MARKS_REGEX = /\p{Mn}/gu;

// Common Cyrillic/Greek/Armenian/small-caps homoglyphs spammers use to bypass Latin keyword/link filters
const HOMOGLYPH_MAP = {
  а: 'a',
  А: 'a',
  α: 'a',
  Α: 'a',
  ᴀ: 'a',
  е: 'e',
  Е: 'e',
  ε: 'e',
  Ε: 'e',
  ᴇ: 'e',
  о: 'o',
  О: 'o',
  ο: 'o',
  Ο: 'o',
  ᴏ: 'o',
  ø: 'o',
  р: 'p',
  Р: 'p',
  ρ: 'p',
  Ρ: 'p',
  ᴘ: 'p',
  с: 'c',
  С: 'c',
  ϲ: 'c',
  ᴄ: 'c',
  у: 'y',
  У: 'y',
  ү: 'y',
  υ: 'u',
  Υ: 'y',
  х: 'x',
  Х: 'x',
  χ: 'x',
  Χ: 'x',
  к: 'k',
  К: 'k',
  κ: 'k',
  Κ: 'k',
  ᴋ: 'k',
  м: 'm',
  М: 'm',
  μ: 'u',
  ᴍ: 'm',
  т: 't',
  Т: 't',
  τ: 't',
  Τ: 't',
  ᴛ: 't',
  ŧ: 't',
  н: 'h',
  Н: 'h',
  ʜ: 'h',
  в: 'b',
  В: 'b',
  ʙ: 'b',
  і: 'i',
  І: 'i',
  ι: 'i',
  Ι: 'i',
  ɪ: 'i',
  ј: 'j',
  Ј: 'j',
  ѕ: 's',
  Ѕ: 's',
  տ: 's',
  ꜱ: 's',
  ԁ: 'd',
  ɗ: 'd',
  ᴅ: 'd',
  ɡ: 'g',
  ν: 'v',
  ѵ: 'v',
  ս: 'u',
  ᴜ: 'u',
  ӏ: 'l',
  ⅼ: 'l',
  ո: 'n',
  г: 'r',
  ԝ: 'w',
  ᴢ: 'z',
};

// Kangxi radical spoofing characters (counted as adversarial confusables)
const KANGXI_RADICAL_MAP = {
  '⺁': '厂',
  '⼀': '一',
  '⼁': '丨',
  '⼃': '丿',
  '⼅': '亅',
  '⼈': '人',
  '⼊': '入',
  '⼋': '八',
  '⼗': '十',
  '⼝': '口',
  '⼟': '土',
  '⼤': '大',
  '⼥': '女',
  '⼦': '子',
  '⼩': '小',
  '⼯': '工',
  '⼰': '己',
  '⼼': '心',
  '⼿': '手',
  '⽂': '文',
  '⽇': '日',
  '⽉': '月',
  '⽊': '木',
  '⽔': '水',
  '⽕': '火',
  '⾦': '金',
  '⾨': '门',
  '⻔': '门',
  '⾔': '言',
  '⾛': '走',
  '⾜': '足',
  '⾞': '车',
  '⾧': '长',
  '⾬': '雨',
  '⾯': '面',
  '⾴': '页',
  '⾵': '风',
  '⾶': '飞',
  '⾷': '食',
  '⾺': '马',
  '⾼': '高',
  '⿂': '鱼',
  '⿃': '鸟',
  '⿊': '黑',
  '⿓': '龙',
};

// Enclosed / circled numerals -> ASCII digits (benign list markers, NOT counted as adversarial)
const ENCLOSED_DIGIT_MAP = {
  '⓪': '0',
  '①': '1',
  '②': '2',
  '③': '3',
  '④': '4',
  '⑤': '5',
  '⑥': '6',
  '⑦': '7',
  '⑧': '8',
  '⑨': '9',
  '❶': '1',
  '❷': '2',
  '❸': '3',
  '❹': '4',
  '❺': '5',
  '❻': '6',
  '❼': '7',
  '❽': '8',
  '❾': '9',
  '⓿': '0',
  '➀': '1',
  '➁': '2',
  '➂': '3',
  '➃': '4',
  '➄': '5',
  '➅': '6',
  '➆': '7',
  '➇': '8',
  '➈': '9',
};

// Traditional -> Simplified Chinese folding table for high-frequency commerce/promo/scam vocabulary.
// Everyday Traditional Chinese users are NOT penalized as adversarial obfuscators.
const TRAD_TO_SIMP_MAP = {
  銀: '银',
  賬: '账',
  帳: '账',
  戶: '户',
  驗: '验',
  證: '证',
  碼: '码',
  貸: '贷',
  額: '额',
  凍: '冻',
  結: '结',
  訊: '讯',
  錢: '钱',
  轉: '转',
  匯: '汇',
  點: '点',
  擊: '击',
  鏈: '链',
  網: '网',
  絡: '络',
  電: '电',
  話: '话',
  號: '号',
  訂: '订',
  單: '单',
  運: '运',
  營: '营',
  開: '开',
  關: '关',
  優: '优',
  獎: '奖',
  領: '领',
  贈: '赠',
  進: '进',
  請: '请',
  聯: '联',
  繫: '系',
  係: '系',
  國: '国',
  際: '际',
  財: '财',
  務: '务',
  險: '险',
  註: '注',
  銷: '销',
  違: '违',
  規: '规',
  處: '处',
  罰: '罚',
  訴: '诉',
  訟: '讼',
  傳: '传',
  喚: '唤',
  執: '执',
  應: '应',
  繳: '缴',
  費: '费',
  餘: '余',
  還: '还',
  預: '预',
  約: '约',
  購: '购',
  買: '买',
  賣: '卖',
  產: '产',
  樓: '楼',
  盤: '盘',
  醫: '医',
  療: '疗',
  診: '诊',
  積: '积',
  過: '过',
  兌: '兑',
  換: '换',
  禮: '礼',
  權: '权',
  會: '会',
  員: '员',
  詳: '详',
  諮: '咨',
  詢: '询',
  專: '专',
  線: '线',
  緊: '紧',
  認: '认',
  實: '实',
  補: '补',
  錄: '录',
  啟: '启',
  動: '动',
  無: '无',
  異: '异',
  盜: '盗',
  賭: '赌',
  贏: '赢',
  賺: '赚',
  紅: '红',
  現: '现',
  萬: '万',
  億: '亿',
  塊: '块',
  幣: '币',
  檢: '检',
  機: '机',
  構: '构',
  總: '总',
  監: '监',
  郵: '邮',
  遞: '递',
  賠: '赔',
  償: '偿',
  綁: '绑',
  辦: '办',
  學: '学',
  課: '课',
  稅: '税',
  車: '车',
  輛: '辆',
  駕: '驾',
  駛: '驶',
  護: '护',
  簽: '签',
  發: '发',
  貨: '货',
  極: '极',
  審: '审',
  憑: '凭',
  據: '据',
  條: '条',
  項: '项',
  給: '给',
  門: '门',
  徵: '征',
  資: '资',
  墊: '垫',
  傭: '佣',
  議: '议',
  遠: '远',
  貼: '贴',
  雙: '双',
  娛: '娱',
  樂: '乐',
  個: '个',
  業: '业',
  詐: '诈',
  騙: '骗',
  儲: '储',
  偵: '侦',
  洩: '泄',
  幫: '帮',
  廣: '广',
  價: '价',
  漲: '涨',
  鎖: '锁',
  協: '协',
  穩: '稳',
  職: '职',
  團: '团',
  僅: '仅',
  時: '时',
  間: '间',
  搶: '抢',
  滿: '满',
  減: '减',
  區: '区',
  頻: '频',
  視: '视',
  圖: '图',
  書: '书',
  內: '内',
  裏: '里',
  裡: '里',
  這: '这',
  為: '为',
  與: '与',
  從: '从',
  來: '来',
  對: '对',
  將: '将',
  該: '该',
  後: '后',
  說: '说',
  問: '问',
  題: '题',
  讓: '让',
  試: '试',
  測: '测',
  終: '终',
  殺: '杀',
  熱: '热',
  選: '选',
  擇: '择',
  報: '报',
  雲: '云',
  節: '节',
  牆: '墙',
  飛: '飞',
  紙: '纸',
  軟: '软',
  體: '体',
  檔: '档',
  載: '载',
  掃: '扫',
  虧: '亏',
  負: '负',
  債: '债',
  長: '长',
  數: '数',
  標: '标',
  準: '准',
  確: '确',
  頁: '页',
  薦: '荐',
  廳: '厅',
  場: '场',
  陰: '阴',
  隱: '隐',
  質: '质',
  劃: '划',
  計: '计',
};

// Known TLDs & risk tiers (ported from URLScanner architecture, adapted for TG PM spam)
const MULTI_PART_SUFFIXES = new Set([
  'com.cn',
  'gov.cn',
  'org.cn',
  'net.cn',
  'edu.cn',
  'ac.cn',
  'co.uk',
  'org.uk',
  'com.hk',
  'gov.hk',
  'com.tw',
  'gov.tw',
  'co.jp',
  'com.sg',
  'com.au',
]);

const KNOWN_TLDS = new Set([
  'com',
  'cn',
  'net',
  'org',
  'gov',
  'edu',
  'io',
  'co',
  'me',
  'im',
  'app',
  'dev',
  'ai',
  'top',
  'xyz',
  'vip',
  'icu',
  'cc',
  'tv',
  'la',
  'to',
  'ly',
  'so',
  'gg',
  'pw',
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'buzz',
  'click',
  'work',
  'loan',
  'win',
  'club',
  'shop',
  'online',
  'site',
  'live',
  'fun',
  'cfd',
  'sbs',
  'info',
  'biz',
  'pro',
  'mobi',
  'asia',
  'hk',
  'tw',
  'jp',
  'uk',
  'us',
  'de',
  'fr',
  'sg',
  'au',
  'ca',
  'ru',
  'in',
  'wang',
  'ltd',
  'xin',
  'pub',
  'ink',
  'link',
  'cyou',
  'store',
  'cloud',
  'bond',
  'tech',
  'lat',
  'rest',
  'bar',
  'uno',
  'dog',
]);

const WEAK_SUSPICIOUS_TLDS = new Set([
  'top',
  'xyz',
  'vip',
  'icu',
  'cc',
  'buzz',
  'click',
  'work',
  'loan',
  'win',
  'gq',
  'tk',
  'ml',
  'cf',
  'pw',
  'club',
  'shop',
  'online',
  'site',
  'live',
  'fun',
  'cfd',
  'sbs',
  'xin',
  'ink',
  'wang',
  'ltd',
  'cyou',
  'bond',
  'lat',
  'rest',
  'uno',
]);

const SHORT_LINK_DOMAINS = new Set([
  't.cn',
  'dwz.cn',
  'url.cn',
  'bit.ly',
  'tinyurl.com',
  'mrw.so',
  'suo.im',
  'sourl.cn',
  'c1n.cn',
  'w.url.cn',
  't.ly',
  'rb.gy',
  'is.gd',
  'cutt.ly',
  'shorturl.at',
  'reurl.cc',
  'goo.gl',
  'ow.ly',
  'buff.ly',
  'b23.tv',
  'v.douyin.com',
  'xhslink.com',
  'tb.cn',
  's.tb.cn',
  'm.tb.cn',
  '3.cn',
]);

const TG_MESSENGER_DOMAINS = new Set(['t.me', 'telegram.me', 'telegram.dog', 'wa.me']);

// Unmistakable high-confidence TG commercial ad-blast signatures (0% overlap with everyday DMs).
// Excludes inquiry/discussion phrases ("购买广告", "群发广告", "代发广告") from solo auto-ban;
// those remain in FAMILY_AD_FOOTER and only trigger when combined with funnel carriers/CTAs.
const HARD_AD_BLAST_PHRASES = [
  '退订广告',
  '广告位招商',
  '点击这里购买广告',
  '点击购买广告',
  '拉新活动来袭',
  '流量价格即将暴涨',
  '协议号出售',
  '老号批发',
  '成品号出售',
  '实名号出售',
  '跑分代收',
  '承兑跑分',
  '百万usdt',
];

// Six orthogonal evidence families (each family counts at most ONCE to prevent word-stacking false positives)
const FAMILY_AD_FOOTER = [
  '退订广告',
  '广告位招商',
  '投放广告',
  '购买广告位',
  '点击这里购买广告',
  '点击购买广告',
  '代发广告',
  '群发广告',
  '拉新活动来袭',
  '流量价格即将暴涨',
  '四百万月活',
  '百万月活',
  '广告招商',
  '广告代理',
  '官方广告',
];

const FAMILY_PROMO_OFFER = [
  '内部5折',
  '内部五折',
  '限时5折',
  '限时折扣',
  '限量发放',
  '锁定低价',
  '优惠券',
  '免费领',
  '充值返水',
  '返利',
  '高额佣金',
  '日结兼职',
  '月入过万',
  '稳赚不赔',
  '免费送粉',
  '全网引流',
  '首充送',
  '首单立减',
  '不要外传',
  '拉新活动',
  '流量价格',
  '爆款低价',
  '买一送一',
  '全场折扣',
  '月活用户',
  '免费白嫖',
  '零撸',
  '低价出售',
];

const FAMILY_CTA = [
  '点击这里',
  '点击领取',
  '立即领取',
  '马上领取',
  '立即购买',
  '现在购买',
  '限时抢购',
  '扫码加入',
  '私聊领取',
  '联系客服',
  '添加微信',
  '进群领取',
  '立即注册',
  '点击进入',
  '点击购买',
  '快搜',
];

const FAMILY_ILLEGAL_GRAY = [
  '协议号出售',
  '老号批发',
  '成品号出售',
  '实名号出售',
  '跑分代收',
  '承兑跑分',
  '合约喊单',
  '带单老师',
  '百万usdt',
  'usdt返利',
  '代过实名',
  '出售银行卡',
  '棋牌代理',
  '菠菜推广',
  '博彩平台',
  '刷单兼职',
  '接码平台',
  '代发短信',
  '公群担保',
  '灰产引流',
  '收黑u',
  '出黑u',
  '洗黑u',
  '黑u变现',
  '跑分车队',
];

const ANTI_FRAUD_NEGATION_RE =
  /(?:防诈骗|反诈中心|反诈提醒|防骗提醒|谨防受骗|不要相信|切勿点击|别点那个|这是骗子|是个骗子|举报广告|被人骗|被.*骗了|麻烦处理|有人.*发广告|收到.*广告)/;

export const EVIDENCE_FAMILY_LABELS = {
  ad_footer: '广告模板',
  promo_offer: '优惠诱导',
  cta: '行动号召',
  carrier: '外部引流',
  illegal_gray: '高危灰产',
  obfuscation: '变形混淆',
};

const SPAM_STATS_KEY = 'stats:blocked_spam';
const D1_SPAM_TOTAL_KEY = 'stats:blocked_spam:d1';
const D1_SPAM_DAILY_PREFIX = 'stats:blocked:d1:';
const D1_BLOCKED_KV_SYNC_KEY = 'stats:blocked_kv_sync_sig';
export const BLOCKED_LOG_KEY = 'stats:blocked_log';
export const MAX_BLOCKED_LOGS = 20;
export const MAX_BLOCKED_OVERVIEW = 50;
export const MAX_KV_BLOCKED_UIDS = 500;
export const BLOCKED_LOG_COOLDOWN_MS = 60 * 1000;
export const BLOCKED_DAILY_TTL_SECONDS = 3 * 86400; // 3 days
export const SPAM_HOLD_RETENTION_MS = 30 * 86400 * 1000; // 30 days

const VALID_BLOCKED_REASONS = new Set([
  'cas',
  'keyword',
  'ad_blast',
  'first_link',
  'promo_spam',
  'ai_spam',
  'honeypot',
  'curve_fail',
  'image_code_fail',
  'verify_fail',
  'probation_ban',
  'edit_guard',
  'other',
]);

// Strip ASCII/C1 control chars, Unicode bidi overrides, and zero-width characters from attacker-controlled log fields
const UNSAFE_LOG_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function sanitizeBlockedLogText(raw = '', maxChars = 80) {
  const cleaned = String(raw || '')
    .replace(UNSAFE_LOG_CHARS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const chars = Array.from(cleaned);
  if (chars.length <= maxChars) return cleaned;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

function makeBlockedLogId(nowMs) {
  const tsPart = String(Math.max(0, Math.trunc(nowMs))).padStart(13, '0');
  const rand = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .padStart(6, '0');
  return `${tsPart}_${rand}`;
}

function normalizeBlockedEntry(rawEntry, nowMs) {
  if (!rawEntry || typeof rawEntry !== 'object') return null;
  const userObj = rawEntry.user && typeof rawEntry.user === 'object' ? rawEntry.user : null;
  const rawUid = String(rawEntry.uid ?? userObj?.id ?? '').trim();
  const uid = /^\d+$/.test(rawUid) ? rawUid : '';
  const rawName =
    rawEntry.name ||
    [userObj?.first_name, userObj?.last_name].filter(Boolean).join(' ') ||
    '';
  const rawUsername = String(rawEntry.username ?? userObj?.username ?? '')
    .trim()
    .replace(/^@+/, '');
  const rawReason = String(rawEntry.reason || 'other').trim().toLowerCase();
  const reason = VALID_BLOCKED_REASONS.has(rawReason) ? rawReason : 'other';
  const pmMessageId = Number.isSafeInteger(Number(rawEntry.pmMessageId)) && Number(rawEntry.pmMessageId) > 0
    ? Number(rawEntry.pmMessageId)
    : 0;
  const chatId = rawEntry.chatId ? String(rawEntry.chatId).trim() : uid;
  const fullText = rawEntry.fullText !== undefined ? sanitizeBlockedLogText(rawEntry.fullText, 500) : '';
  const hasAiScore =
    rawEntry.aiScore !== null &&
    rawEntry.aiScore !== undefined &&
    rawEntry.aiScore !== '' &&
    Number.isFinite(Number(rawEntry.aiScore));
  const aiScore = hasAiScore ? Number(rawEntry.aiScore) : null;
  const status = ['held', 'released', 'banned'].includes(String(rawEntry.status || ''))
    ? String(rawEntry.status)
    : '';
  const learnedLabel = ['ham', 'spam'].includes(String(rawEntry.learnedLabel || ''))
    ? String(rawEntry.learnedLabel)
    : '';

  return {
    id: rawEntry.id ? sanitizeBlockedLogText(rawEntry.id, 40) : makeBlockedLogId(nowMs),
    uid,
    name: sanitizeBlockedLogText(rawName, 48),
    username: sanitizeBlockedLogText(rawUsername, 40),
    reason,
    detail: sanitizeBlockedLogText(rawEntry.detail || '', 64),
    preview: sanitizeBlockedLogText(rawEntry.preview || fullText || '', 80),
    at: nowMs,
    ...(pmMessageId ? { pmMessageId } : {}),
    ...(chatId && pmMessageId ? { chatId } : {}),
    ...(fullText ? { fullText } : {}),
    ...(aiScore !== null ? { aiScore: Math.round(aiScore * 1000) / 1000 } : {}),
    ...(status ? { status } : {}),
    ...(learnedLabel ? { learnedLabel } : {}),
  };
}

function normalizeKvBlockedLog(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return { uniqueCount: 0, uids: [], logs: [], capped: false, exists: false };
  }
  const uids = Array.isArray(parsed.uids)
    ? parsed.uids
        .map((u) => String(u || '').trim())
        .filter((u, idx, arr) => /^\d+$/.test(u) && arr.indexOf(u) === idx)
        .slice(0, MAX_KV_BLOCKED_UIDS)
    : [];
  const logs = Array.isArray(parsed.logs)
    ? parsed.logs
        .filter((item) => item && typeof item === 'object')
        .map((item) => {
          const pmMessageId =
            Number.isSafeInteger(Number(item.pmMessageId)) && Number(item.pmMessageId) > 0
              ? Number(item.pmMessageId)
              : 0;
          const hasAiScore =
            item.aiScore !== null &&
            item.aiScore !== undefined &&
            item.aiScore !== '' &&
            Number.isFinite(Number(item.aiScore));
          const aiScore = hasAiScore ? Number(item.aiScore) : null;
          return {
            id: String(item.id || makeBlockedLogId(Number(item.at) || 0)),
            uid: /^\d+$/.test(String(item.uid || '')) ? String(item.uid) : '',
            name: sanitizeBlockedLogText(item.name || '', 48),
            username: sanitizeBlockedLogText(String(item.username || '').replace(/^@+/, ''), 40),
            reason: VALID_BLOCKED_REASONS.has(String(item.reason || '')) ? String(item.reason) : 'other',
            detail: sanitizeBlockedLogText(item.detail || '', 64),
            preview: sanitizeBlockedLogText(item.preview || '', 80),
            at: Number.isFinite(Number(item.at)) ? Math.trunc(Number(item.at)) : 0,
            ...(pmMessageId ? { pmMessageId, chatId: String(item.chatId || item.uid || '') } : {}),
            ...(item.fullText ? { fullText: sanitizeBlockedLogText(item.fullText, 500) } : {}),
            ...(aiScore !== null ? { aiScore } : {}),
            ...(item.status ? { status: String(item.status) } : {}),
            ...(item.learnedLabel ? { learnedLabel: String(item.learnedLabel) } : {}),
          };
        })
        .slice(0, MAX_BLOCKED_LOGS)
    : [];
  const rawUnique = Number(parsed.uniqueCount);
  const uniqueCount = Number.isFinite(rawUnique) && rawUnique >= uids.length ? Math.trunc(rawUnique) : uids.length;
  return {
    uniqueCount,
    uids,
    logs,
    capped: Boolean(parsed.capped),
    exists: true,
  };
}

async function readKvBlockedLog(env) {
  if (!env?.TOPIC_MAP) {
    return { uniqueCount: 0, uids: [], logs: [], capped: false, exists: false };
  }
  try {
    const raw = await env.TOPIC_MAP.get(BLOCKED_LOG_KEY);
    if (!raw) return { uniqueCount: 0, uids: [], logs: [], capped: false, exists: false };
    return normalizeKvBlockedLog(JSON.parse(raw));
  } catch {
    return { uniqueCount: 0, uids: [], logs: [], capped: false, exists: false };
  }
}

function buildKvSyncSignature(kvLog) {
  if (!kvLog?.exists) return '';
  return `${kvLog.uniqueCount}:${kvLog.uids.length}:${kvLog.uids[0] || ''}:${kvLog.logs.length}:${kvLog.logs[0]?.id || ''}:${kvLog.capped ? 1 : 0}`;
}

async function syncKvBlockedLogToD1(env, kvLog) {
  if (!env?.DB || !kvLog?.exists) return;
  if (kvLog.uids.length === 0 && kvLog.logs.length === 0) return;

  const sig = buildKvSyncSignature(kvLog);
  const metaRow = await env.DB.prepare(`SELECT value FROM meta WHERE key = ?`)
    .bind(D1_BLOCKED_KV_SYNC_KEY)
    .first();
  if (metaRow?.value === sig) return;

  const stmts = [];
  const fallbackTs = Date.now();
  for (const uid of kvLog.uids) {
    const logForUid = kvLog.logs.find((l) => l.uid === uid);
    const ts = logForUid?.at || fallbackTs;
    stmts.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO blocked_users (uid, first_blocked_at, last_blocked_at, hit_count)
         VALUES (?, ?, ?, 1)`
      ).bind(uid, ts, ts)
    );
  }
  for (const log of kvLog.logs) {
    if (log.status === 'held' && Number(log.pmMessageId) > 0) {
      stmts.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO spam_holds (
             id, uid, chat_id, pm_message_id, name, username, reason, detail,
             full_text, preview, ai_score, signals_json, status, learned_label, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`
        ).bind(
          log.id,
          log.uid,
          log.chatId || log.uid,
          Number(log.pmMessageId),
          log.name,
          log.username,
          log.reason,
          log.detail,
          log.fullText || log.preview,
          log.preview,
          log.aiScore !== undefined ? log.aiScore : null,
          log.status,
          log.learnedLabel || '',
          log.at || fallbackTs
        )
      );
      continue;
    }
    stmts.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO blocked_logs (id, uid, name, username, reason, detail, preview, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(log.id, log.uid, log.name, log.username, log.reason, log.detail, log.preview, log.at || fallbackTs)
    );
  }
  stmts.push(
    env.DB.prepare(
      `DELETE FROM blocked_logs
       WHERE seq NOT IN (
         SELECT seq FROM blocked_logs ORDER BY created_at DESC, seq DESC LIMIT ?
       )`
    ).bind(MAX_BLOCKED_LOGS),
    env.DB.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)`).bind(D1_BLOCKED_KV_SYNC_KEY, sig)
  );
  for (let i = 0; i < stmts.length; i += 80) {
    await env.DB.batch(stmts.slice(i, i + 80));
  }
}

export function getBlockedDateKey(nowDate = new Date(), offsetHours = 8) {
  const safeOffset = Number.isFinite(Number(offsetHours)) ? Number(offsetHours) : 8;
  const date = nowDate instanceof Date ? nowDate : new Date(nowDate);
  const shifted = new Date(date.getTime() + safeOffset * 3600 * 1000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

export const PROBATION_REASON_LABELS = {
  link: '含链接',
  forwarded: '转发消息',
  mention: '含 @用户名',
  contact: '含联系方式',
};

const LINK_TOKEN_RE = /(?:https?:\/\/|hxxps?:\/\/|t\.me\/|telegram\.me\/|telegram\.dog\/|wa\.me\/)[^\s<>"'`\u4e00-\u9fa5，。！？；：】）)]+/gi;
const MENTION_RE = /(?:^|[^a-z0-9_.])@[a-z0-9_]{5,}/i;
const ISO_DATE_RE = /^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const CN_MOBILE_RE = /(?:^|[^\d])1[3-9]\d(?:[ \t-]{0,2}\d){8}(?=$|[^\d])/;
const INTL_PHONE_RE = /(?:^|[^\d+])\+\d{1,3}[ \t-]?\d(?:[ \t-]?\d){6,13}(?=$|[^\d])/;
const FORMATTED_PHONE_RE = /(?:^|[^\d])\d{3,4}[ \t-]\d{3,4}[ \t-]\d{3,4}(?=$|[^\d])/;
const CONTEXT_PHONE_RE =
  /(?:电话|手机|电联|致电|拨打|tel|phone|whatsapp|viber|call)[\s:：=+\-—，,]{0,6}\+?\d(?:[ \t-]?\d){6,14}(?=$|[^\d])/i;
const ORDER_OR_ID_PREFIX_RE = /(?:订单号?|运单号?|快递号?|单号|编号|工单|发票|流水号|id|no\.?|#|uid)[\s:：#-]{0,4}$/i;
const WECHAT_CONTACT_RE =
  /(?:微信(?:号)?(?:[^\S\n]|号|是|为|[:：=+\-—，,、]){0,6}[a-z0-9_][a-z0-9_-]{3,}|(?<![a-z0-9])(?:vx|wx)(?:(?:[^\S\n]|号|是|为|[:：=+\-—，,、]){1,6}[a-z0-9_][a-z0-9_-]{3,}|_[a-z0-9_-]{3,}|[0-9][a-z0-9_-]{4,})|(?:加我|联系我)(?:[^\S\n]|号|是|为|微信|vx|wx|qq|tg|[:：=+\-—，,、]){0,8}[a-z0-9][a-z0-9_-]{4,})/i;
const EMOJI_CHAR_RE = /\p{Extended_Pictographic}/gu;

export function formatProbationReasons(reasons = []) {
  const labels = (Array.isArray(reasons) ? reasons : [])
    .map((r) => PROBATION_REASON_LABELS[r] || String(r || ''))
    .filter(Boolean);
  return labels.join(' · ') || '可疑内容';
}

export function normalizeDomain(raw = '') {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^https?:\/\//, '');
  s = s.replace(/[/?#].*$/, '');
  s = s.replace(/:\d+$/, '');
  s = s.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
  return s;
}

export function isDomainAllowed(hostname, allowDomains = []) {
  const host = normalizeDomain(hostname);
  if (!host) return false;
  for (const rawAllowed of Array.isArray(allowDomains) ? allowDomains : []) {
    const allowed = normalizeDomain(rawAllowed);
    if (!allowed) continue;
    if (host === allowed || host.endsWith(`.${allowed}`)) {
      return true;
    }
  }
  return false;
}

function parseLinkHostname(raw) {
  const trimmed = String(raw || '').trim().replace(/[),.;!?，。！？；：】）]+$/, '');
  if (!trimmed) return '';
  let withScheme = trimmed;
  if (/^hxxps?:\/\//i.test(withScheme)) {
    withScheme = withScheme.replace(/^hxxp/i, 'http');
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(withScheme)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(withScheme)) return '';
    withScheme = `https://${withScheme}`;
  }
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return String(u.hostname || '').toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

function stripAllowedUrls(text, allowDomains) {
  if (!text || !Array.isArray(allowDomains) || allowDomains.length === 0) return text;
  return String(text).replace(LINK_TOKEN_RE, (match) => {
    const host = parseLinkHostname(match);
    return host && isDomainAllowed(host, allowDomains) ? ' ' : match;
  });
}

/**
 * Phone/contact number detector hardened against 7+ digit order/ticket IDs
 * (e.g. "订单号 202612029988" or ISO dates do NOT trigger false positives).
 */
export function hasPhoneNumber(text) {
  const s = String(text || '');
  if (!s) return false;
  if (CONTEXT_PHONE_RE.test(s)) return true;
  if (INTL_PHONE_RE.test(s)) return true;
  if (CN_MOBILE_RE.test(s)) {
    const m = s.match(CN_MOBILE_RE);
    const idx = m?.index ?? 0;
    const prefix = s.slice(Math.max(0, idx - 10), idx + 1);
    if (!ORDER_OR_ID_PREFIX_RE.test(prefix)) return true;
  }
  if (FORMATTED_PHONE_RE.test(s)) {
    const m = s.match(FORMATTED_PHONE_RE);
    const token = String(m?.[0] || '').trim();
    if (token && !ISO_DATE_RE.test(token)) {
      const idx = m?.index ?? 0;
      const prefix = s.slice(Math.max(0, idx - 10), idx + 1);
      if (!ORDER_OR_ID_PREFIX_RE.test(prefix)) return true;
    }
  }
  return false;
}

/**
 * Extracts all attacker-controlled text, entities, and inline-keyboard surfaces from a Telegram message.
 */
export function extractMessageSurfaces(msg = {}) {
  const baseText = String(msg.text || msg.caption || '');
  const quoteText = String(msg.quote?.text || '');
  const entities = [
    ...(Array.isArray(msg.entities) ? msg.entities : []),
    ...(Array.isArray(msg.caption_entities) ? msg.caption_entities : []),
  ];
  const quoteEntities = Array.isArray(msg.quote?.entities) ? msg.quote.entities : [];

  const buttonTexts = [];
  const buttonUrls = [];
  const rows = msg.reply_markup?.inline_keyboard;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      for (const btn of row) {
        if (!btn || typeof btn !== 'object') continue;
        if (typeof btn.text === 'string' && btn.text.trim()) {
          buttonTexts.push(btn.text.trim());
        }
        if (typeof btn.url === 'string' && btn.url.trim()) {
          buttonUrls.push(btn.url.trim());
        } else if (typeof btn.web_app?.url === 'string' && btn.web_app.url.trim()) {
          buttonUrls.push(btn.web_app.url.trim());
        }
      }
    }
  }

  const allTextParts = [baseText, quoteText, ...buttonTexts].filter(Boolean);
  return {
    baseText,
    quoteText,
    combinedText: allTextParts.join('\n'),
    entities,
    quoteEntities,
    buttonTexts,
    buttonUrls,
  };
}

/**
 * Collapses separator-obfuscated and emoji-split tokens (`u.s.d.t`, `u s d t`, `购·买·广·告`, `购💰买💰广💰告`)
 * without collapsing normal multi-word English prose or numeric dates/order numbers.
 */
export function buildSeparatorCollapsedText(normalized = '') {
  const s = String(normalized || '');
  if (!s) return { compact: '', adversarialSeparatorCount: 0, emojiSplitCount: 0 };

  let adversarialSeparatorCount = 0;
  let emojiSplitCount = 0;

  // Count emoji/symbol wedges directly between CJK characters (e.g., 购💰买💰广💰告 or 广★告★位)
  const cjkEmojiSplitRe =
    /([\u4e00-\u9fff])(?:[\s._\-·•/\\|*~'"`^➕+★☆◆◇●○■□▪▫]|\p{Extended_Pictographic})+(?=[\u4e00-\u9fff])/gu;
  const advSymRe = /[*|｜\\~～`^_➕+★☆◆◇●○■□▪▫]/;
  const emojiCheckRe = /\p{Extended_Pictographic}/u;

  let out = s.replace(cjkEmojiSplitRe, (match, leadChar) => {
    const sepPart = match.slice(leadChar.length);
    if (emojiCheckRe.test(sepPart)) {
      emojiSplitCount += 1;
      adversarialSeparatorCount += 1;
    } else if (advSymRe.test(sepPart)) {
      adversarialSeparatorCount += 1;
    }
    return leadChar;
  });

  // Collapse punctuation/space separators between isolated single ASCII alnum chars when at least
  // 2 ASCII letters are present (`u.s.d.t` / `u s d t` / `u*s*d*t` -> `usdt`), never gluing pure digits!
  out = out.replace(
    /(?<![a-z0-9])([a-z0-9])(?:[\s._\-·•/\\|*~'"`^➕+★☆◆◇]+([a-z0-9]))+(?![a-z0-9])/gi,
    (match) => {
      const collapsed = match.replace(/[\s._\-·•/\\|*~'"`^➕+★☆◆◇]+/g, '');
      const letterCount = (collapsed.match(/[a-z]/gi) || []).length;
      if (letterCount < 2) return match;
      if (advSymRe.test(match)) adversarialSeparatorCount += 1;
      return collapsed;
    }
  );

  return { compact: out, adversarialSeparatorCount, emojiSplitCount };
}

/**
 * Three-view Unicode de-obfuscation:
 * - Strips invisible/zero-width chars while exempting legitimate emoji ZWJ & FE0E/FE0F selectors
 * - Folds NFKC full-width / math alphanumerics, strips combining marks
 * - Folds Traditional->Simplified Chinese, Kangxi radicals, enclosed digits, and Cyrillic/Greek homoglyphs
 * - Builds separator-collapsed compact view for adversarial split-word matching
 */
export function normalizeAntiSpamText(raw = '') {
  const input = String(raw || '');
  const advInvMatches = input.match(ADVERSARIAL_INVISIBLE_RE);
  const advZwjMatches = input.match(ADVERSARIAL_ZWJ_RE);
  const zeroWidthCount = (advInvMatches ? advInvMatches.length : 0) + (advZwjMatches ? advZwjMatches.length : 0);

  // Count adversarial confusables BEFORE NFKC folds Kangxi radicals / Math Alphanumerics / small-caps
  let adversarialConfusableCount = 0;
  for (const ch of input) {
    const cp = ch.codePointAt(0) || 0;
    if (HOMOGLYPH_MAP[ch] || KANGXI_RADICAL_MAP[ch] || (cp >= 0x1d400 && cp <= 0x1d7ff)) {
      adversarialConfusableCount += 1;
    }
  }

  const stripped = input
    .replace(STRIP_INVISIBLE_RE, '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(COMBINING_MARKS_REGEX, '')
    .normalize('NFC');

  let folded = '';
  for (const ch of stripped) {
    if (HOMOGLYPH_MAP[ch]) {
      folded += HOMOGLYPH_MAP[ch];
    } else if (KANGXI_RADICAL_MAP[ch]) {
      folded += KANGXI_RADICAL_MAP[ch];
    } else if (ENCLOSED_DIGIT_MAP[ch]) {
      folded += ENCLOSED_DIGIT_MAP[ch];
    } else if (TRAD_TO_SIMP_MAP[ch]) {
      folded += TRAD_TO_SIMP_MAP[ch];
    } else {
      folded += ch.toLowerCase();
    }
  }

  const { compact, adversarialSeparatorCount, emojiSplitCount } = buildSeparatorCollapsedText(folded);

  return {
    normalized: folded,
    compact,
    zeroWidthCount,
    adversarialConfusableCount,
    adversarialSeparatorCount,
    emojiSplitCount,
  };
}

function isAsciiLetter(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isAsciiAlphaNum(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
}

function isAsciiUrlChar(ch) {
  if (isAsciiAlphaNum(ch)) return true;
  return '.-_/:?&=%#@~+!'.includes(ch);
}

function extractRegisteredDomain(host, labels, isIPv4) {
  if (isIPv4 || labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join('.');
  if (MULTI_PART_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join('.');
  }
  return lastTwo;
}

function evaluateUrlToken(rawToken, { hasHomograph = false, hasDotSub = false, allowDomains = [] } = {}) {
  let work = String(rawToken || '').trim().replace(/[),.;!?，。！？；：】）"'`>]+$/, '');
  if (!work) return null;
  let lower = work.toLowerCase();
  let hasExplicitScheme = false;
  if (lower.startsWith('https://')) {
    lower = lower.slice(8);
    hasExplicitScheme = true;
  } else if (lower.startsWith('http://')) {
    lower = lower.slice(7);
    hasExplicitScheme = true;
  } else if (lower.startsWith('hxxps://') || lower.startsWith('hxxp://')) {
    const idx = lower.indexOf('://');
    lower = lower.slice(idx + 3);
    hasExplicitScheme = true;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(lower)) {
    return null;
  }

  const hasPath = lower.includes('/');
  const cutMatch = lower.search(/[/?#]/);
  const authority = cutMatch >= 0 ? lower.slice(0, cutMatch) : lower;
  if (!authority || !authority.includes('.')) return null;

  let hasAtUserinfo = false;
  let hostPort = authority;
  const atIdx = authority.lastIndexOf('@');
  if (atIdx >= 0) {
    const afterAt = authority.slice(atIdx + 1);
    // Only treat `@` as URL userinfo spoofing when explicit scheme or path is present (`https://bank@evil.top`
    // or `bank.com@evil.top/login`). Plain emails like `john.doe@gmail.com` are NOT URLs!
    if (hasExplicitScheme || hasPath) {
      hasAtUserinfo = true;
      hostPort = afterAt;
    } else {
      return null;
    }
  }

  const colonIdx = hostPort.indexOf(':');
  const host = (colonIdx >= 0 ? hostPort.slice(0, colonIdx) : hostPort).replace(/\.$/, '');
  const labels = host.split('.');
  if (labels.length < 2) return null;
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9-]+$/i.test(l))) return null;

  const isIPv4 =
    labels.length === 4 &&
    labels.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);

  if (isIPv4 && !hasExplicitScheme && !hasPath) {
    // Ignore benign bare private/DNS IPv4 mentions (e.g. `1.1.1.1`, `8.8.8.8`, `192.168.1.1`, `10.0.0.1`, `127.0.0.1`)
    const [a, b] = labels.map(Number);
    const isBenignBareIp =
      host === '1.1.1.1' ||
      host === '8.8.8.8' ||
      host === '8.8.4.4' ||
      a === 10 ||
      a === 127 ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31);
    if (isBenignBareIp) return null;
  }

  const explicitlyAllowedHost =
    !hasHomograph && !hasAtUserinfo && !hasDotSub && !host.includes('xn--') && isDomainAllowed(host, allowDomains);

  const tld = labels[labels.length - 1];
  let unlistedExplicitTLD = false;
  if (!isIPv4) {
    if (tld.length < 2 || tld.length > 12 || !/^[a-z]+$/.test(tld)) return null;
    if (!KNOWN_TLDS.has(tld) && !explicitlyAllowedHost) {
      if (hasExplicitScheme) {
        unlistedExplicitTLD = true;
      } else {
        return null;
      }
    }
    if (!hasExplicitScheme && !hasPath && !explicitlyAllowedHost) {
      // Exclude numeric amounts ("100.us") and product models ("iPhone16.Pro") without scheme/path
      if (labels.length === 2 && /^\d+$/.test(labels[0]) && !SHORT_LINK_DOMAINS.has(host)) {
        if (tld.length === 2 && !WEAK_SUSPICIOUS_TLDS.has(tld)) return null;
      }
      if (labels.length === 2 && tld === 'pro' && !hasDotSub) return null;
    }
  }

  const registeredDomain = extractRegisteredDomain(host, labels, isIPv4);
  const reasons = [];
  let strong = false;
  let weak = unlistedExplicitTLD;

  if (isIPv4) {
    strong = true;
    reasons.push('裸IP链接');
  }
  if (hasAtUserinfo) {
    strong = true;
    reasons.push('@欺骗域名');
  }
  if (hasHomograph || host.includes('xn--')) {
    strong = true;
    reasons.push('同形/IDN欺骗域名');
  }
  if (hasDotSub) {
    strong = true;
    reasons.push('变形点号链接');
  }

  const isAllowed = !strong && isDomainAllowed(host, allowDomains);
  if (isAllowed) {
    return {
      rawToken: work,
      host,
      registeredDomain,
      tld: isIPv4 ? '' : tld,
      risk: 'allowed',
      reasons: ['白名单域名'],
      hasDotSubstitution: hasDotSub,
      hasHomograph,
      isAllowed: true,
    };
  }

  const isShort = SHORT_LINK_DOMAINS.has(host) || SHORT_LINK_DOMAINS.has(registeredDomain);
  const isTgInvite = TG_MESSENGER_DOMAINS.has(host) || TG_MESSENGER_DOMAINS.has(registeredDomain);
  if (!isIPv4 && WEAK_SUSPICIOUS_TLDS.has(tld)) {
    weak = true;
    reasons.push(`高危后缀(.${tld})`);
  }

  let risk = 'neutral_external';
  if (strong) {
    risk = 'strong_suspicious';
  } else if (isShort) {
    risk = 'short_link';
    reasons.push('第三方短链');
  } else if (isTgInvite) {
    risk = 'tg_invite';
    reasons.push('站外引流链接');
  } else if (weak) {
    risk = 'weak_tld';
  } else {
    reasons.push('外部链接');
  }

  return {
    rawToken: work,
    host,
    registeredDomain,
    tld: isIPv4 ? '' : tld,
    risk,
    reasons,
    hasDotSubstitution: hasDotSub,
    hasHomograph,
    isAllowed: false,
  };
}

/**
 * Scans plain text for standard and obfuscated URLs (`evil[.]top`, `abc点top`, Cyrillic homographs, CJK-adjacent).
 */
function scanTextForUrls(text, allowDomains = []) {
  const chars = Array.from(String(text || ''));
  const results = [];
  const seen = new Set();

  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (isAsciiAlphaNum(ch) || Boolean(HOMOGLYPH_MAP[ch])) {
      let j = i;
      let raw = '';
      let hasHomograph = false;
      let hasDotSub = false;
      let dotCount = 0;
      let leftLabelHasLetter = false;

      while (j < chars.length) {
        const cur = chars[j];
        if (HOMOGLYPH_MAP[cur]) {
          raw += HOMOGLYPH_MAP[cur];
          hasHomograph = true;
          leftLabelHasLetter = true;
          j += 1;
        } else if (isAsciiUrlChar(cur)) {
          if (isAsciiLetter(cur)) leftLabelHasLetter = true;
          raw += cur;
          if (cur === '.') dotCount += 1;
          j += 1;
        } else if (
          ((cur === '[' && j + 2 < chars.length && chars[j + 1] === '.' && chars[j + 2] === ']') ||
            (cur === '(' && j + 2 < chars.length && chars[j + 1] === '.' && chars[j + 2] === ')')) &&
          leftLabelHasLetter
        ) {
          raw += '.';
          hasDotSub = true;
          dotCount += 1;
          j += 3;
        } else if (
          cur === ' ' &&
          j + 4 < chars.length &&
          ((chars[j + 1] === '[' && chars[j + 2] === '.' && chars[j + 3] === ']') ||
            (chars[j + 1] === '(' && chars[j + 2] === '.' && chars[j + 3] === ')')) &&
          chars[j + 4] === ' ' &&
          j + 5 < chars.length &&
          isAsciiAlphaNum(chars[j + 5]) &&
          leftLabelHasLetter
        ) {
          raw += '.';
          hasDotSub = true;
          dotCount += 1;
          j += 5;
        } else if (
          (cur === '。' || cur === '．' || cur === '点' || cur === '點' || cur === '｡' || cur === '·' || cur === '•') &&
          j > i &&
          j + 1 < chars.length &&
          leftLabelHasLetter &&
          (isAsciiAlphaNum(chars[j - 1]) || Boolean(HOMOGLYPH_MAP[chars[j - 1]])) &&
          (isAsciiAlphaNum(chars[j + 1]) || Boolean(HOMOGLYPH_MAP[chars[j + 1]]))
        ) {
          raw += '.';
          hasDotSub = true;
          dotCount += 1;
          j += 1;
        } else {
          break;
        }
      }

      raw = raw.replace(/[.,;:!?)\]}'">]+$/, '');
      if (dotCount >= 1 && raw.length >= 4) {
        const parsed = evaluateUrlToken(raw, { hasHomograph, hasDotSub, allowDomains });
        if (parsed) {
          const key = `${parsed.host}|${parsed.risk}|${parsed.rawToken.toLowerCase()}`;
          if (!seen.has(key)) {
            seen.add(key);
            results.push(parsed);
          }
        }
      }

      i = Math.max(j, i + 1);
    } else {
      i += 1;
    }
  }
  return results;
}

/**
 * Comprehensive URL risk scanner across Telegram text, caption, quote, entities (`url`/`text_link`),
 * and inline keyboard buttons (`url`/`web_app.url`).
 */
export function scanMessageUrls(msg = {}, allowDomains = []) {
  const surfaces = extractMessageSurfaces(msg);
  const found = [];
  const seen = new Set();

  const pushUrl = (item) => {
    if (!item) return;
    const key = `${item.host}|${item.risk}|${item.isAllowed ? 1 : 0}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push(item);
  };

  const inspectCandidate = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return;
    let hasHomograph = false;
    let mapped = '';
    for (const ch of s) {
      if (HOMOGLYPH_MAP[ch]) {
        hasHomograph = true;
        mapped += HOMOGLYPH_MAP[ch];
      } else {
        mapped += ch;
      }
    }
    const parsed = evaluateUrlToken(mapped, { hasHomograph, hasDotSub: false, allowDomains });
    if (parsed) {
      pushUrl(parsed);
    } else if (s) {
      // Unparseable Telegram url/text_link entity still counts as non-whitelisted external link
      pushUrl({
        rawToken: s,
        host: '',
        registeredDomain: '',
        tld: '',
        risk: 'strong_suspicious',
        reasons: ['异常链接实体'],
        hasDotSubstitution: false,
        hasHomograph,
        isAllowed: false,
      });
    }
  };

  for (const ent of surfaces.entities) {
    if (ent.type === 'text_link' && ent.url) {
      inspectCandidate(ent.url);
    } else if (ent.type === 'url') {
      if (typeof ent.offset === 'number' && typeof ent.length === 'number') {
        inspectCandidate(surfaces.baseText.slice(ent.offset, ent.offset + ent.length));
      } else {
        inspectCandidate('https://unknown.invalid');
      }
    }
  }
  for (const ent of surfaces.quoteEntities) {
    if (ent.type === 'text_link' && ent.url) {
      inspectCandidate(ent.url);
    } else if (ent.type === 'url' && typeof ent.offset === 'number' && typeof ent.length === 'number') {
      inspectCandidate(surfaces.quoteText.slice(ent.offset, ent.offset + ent.length));
    }
  }
  for (const btnUrl of surfaces.buttonUrls) {
    inspectCandidate(btnUrl);
  }

  // Scan raw text (preserves homoglyphs!) and full-width NFKC-folded text
  for (const item of scanTextForUrls(surfaces.combinedText, allowDomains)) {
    pushUrl(item);
  }
  const nfkcText = surfaces.combinedText.replace(STRIP_INVISIBLE_RE, '').normalize('NFKC');
  if (nfkcText !== surfaces.combinedText) {
    for (const item of scanTextForUrls(nfkcText, allowDomains)) {
      pushUrl(item);
    }
  }

  const unallowed = found.filter((u) => !u.isAllowed);
  const priorityOrder = ['strong_suspicious', 'short_link', 'weak_tld', 'tg_invite', 'neutral_external'];
  const primaryUnallowedUrl =
    unallowed.slice().sort((a, b) => priorityOrder.indexOf(a.risk) - priorityOrder.indexOf(b.risk))[0] || null;

  return {
    urls: found,
    unallowedUrls: unallowed,
    hasAnyLink: found.length > 0,
    hasUnallowedLink: unallowed.length > 0,
    hasShortLink: unallowed.some((u) => u.risk === 'short_link'),
    hasWeakTld: unallowed.some((u) => u.risk === 'weak_tld'),
    hasStrongSuspiciousUrl: unallowed.some((u) => u.risk === 'strong_suspicious'),
    hasTgInvite: unallowed.some((u) => u.risk === 'tg_invite'),
    hasDotSubstitution: unallowed.some((u) => u.hasDotSubstitution),
    primaryUnallowedUrl,
  };
}

function matchesNormalizedPhrase(normalizedText, compactText, phrase) {
  if (!phrase) return false;
  if (normalizedText.includes(phrase)) return true;
  const compactPhrase = phrase.replace(/[\s._\-·•/\\|*~'"`]+/g, '');
  if (compactPhrase.length >= 2 && compactText.includes(compactPhrase)) {
    // Require ASCII-only compact keywords to be >=3 chars so short 2-letter tokens don't false-match
    if (/^[a-z0-9]+$/.test(compactPhrase) && compactPhrase.length < 3) return false;
    return true;
  }
  return false;
}

function findFirstMatchedPhrase(normalizedText, compactText, list) {
  for (const phrase of list) {
    if (matchesNormalizedPhrase(normalizedText, compactText, phrase)) {
      return phrase;
    }
  }
  return '';
}

/**
 * Independent multi-family evidence scorer using orthogonal family voting.
 * Each evidence family counts AT MOST ONCE so repeating benign words never stacks into a false positive.
 */
export function evaluateSpamEvidence(msg = {}, pmBotConfig = {}) {
  const allowDomains = Array.isArray(pmBotConfig?.probation?.allowDomains)
    ? pmBotConfig.probation.allowDomains
    : [];
  const surfaces = extractMessageSurfaces(msg);
  const rawName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ');

  const textInfo = normalizeAntiSpamText(surfaces.combinedText);
  const nameInfo = normalizeAntiSpamText(rawName);
  const urlScan = scanMessageUrls(msg, allowDomains);

  const isForwarded = Boolean(
    msg.forward_origin || msg.forward_from || msg.forward_from_chat || msg.forward_sender_name
  );
  const isMedia = Boolean(
    (Array.isArray(msg.photo) && msg.photo.length > 0) ||
      msg.video ||
      msg.animation ||
      msg.document ||
      msg.sticker
  );

  // Strip whitelisted URLs before checking mentions/contacts so allowed URLs don't false-trigger
  const rawWithoutAllowed = stripAllowedUrls(surfaces.combinedText, allowDomains);
  const normWithoutAllowed = stripAllowedUrls(textInfo.normalized, allowDomains);

  const allEntities = [...surfaces.entities, ...surfaces.quoteEntities];
  const hasEntityMention = allEntities.some((e) => e.type === 'mention');
  const hasMention =
    hasEntityMention || MENTION_RE.test(rawWithoutAllowed) || MENTION_RE.test(normWithoutAllowed);
  const hasContact = hasPhoneNumber(normWithoutAllowed) || WECHAT_CONTACT_RE.test(normWithoutAllowed);

  const hasZeroWidthObfuscation = textInfo.zeroWidthCount >= 3 || nameInfo.zeroWidthCount >= 3;
  const hasEmojiSplitObfuscation = textInfo.emojiSplitCount >= 2;
  const hasAdversarialObfuscation =
    hasZeroWidthObfuscation ||
    hasEmojiSplitObfuscation ||
    textInfo.adversarialSeparatorCount >= 3 ||
    urlScan.hasDotSubstitution ||
    urlScan.hasStrongSuspiciousUrl;

  const suspiciousProfileName = /(?:https?:\/\/|t\.me\/|\.(?:com|net|org|vip|xyz|cc|top|shop)\b)/i.test(
    nameInfo.normalized
  );

  const emojiMatches = surfaces.combinedText.match(EMOJI_CHAR_RE);
  const emojiCount = emojiMatches ? emojiMatches.length : 0;
  const emojiDense = emojiCount >= 4;
  const exclaimMatches = surfaces.combinedText.match(/[!！]/g);
  const exclaimDense = (exclaimMatches ? exclaimMatches.length : 0) >= 3;
  const lineCount = surfaces.combinedText.split(/\r?\n/).filter((l) => l.trim()).length;

  const families = [];
  const familySignals = {};

  const footerHit = findFirstMatchedPhrase(textInfo.normalized, textInfo.compact, FAMILY_AD_FOOTER);
  if (footerHit) {
    families.push('ad_footer');
    familySignals.ad_footer = footerHit;
  }

  const promoHit = findFirstMatchedPhrase(textInfo.normalized, textInfo.compact, FAMILY_PROMO_OFFER);
  if (promoHit) {
    families.push('promo_offer');
    familySignals.promo_offer = promoHit;
  }

  const ctaHit = findFirstMatchedPhrase(textInfo.normalized, textInfo.compact, FAMILY_CTA);
  if (ctaHit) {
    families.push('cta');
    familySignals.cta = ctaHit;
  }

  const hasCarrier = urlScan.hasUnallowedLink || hasMention || hasContact || isForwarded;
  if (hasCarrier) {
    families.push('carrier');
    familySignals.carrier = urlScan.primaryUnallowedUrl?.registeredDomain
      ? urlScan.primaryUnallowedUrl.registeredDomain
      : isForwarded
        ? 'forwarded'
        : hasMention
          ? 'mention'
          : 'contact';
  }

  const illegalHit = findFirstMatchedPhrase(textInfo.normalized, textInfo.compact, FAMILY_ILLEGAL_GRAY);
  if (illegalHit) {
    families.push('illegal_gray');
    familySignals.illegal_gray = illegalHit;
  }

  if (hasAdversarialObfuscation || suspiciousProfileName) {
    families.push('obfuscation');
    familySignals.obfuscation = urlScan.hasDotSubstitution
      ? 'dot_url'
      : hasEmojiSplitObfuscation
        ? 'emoji_split'
        : hasZeroWidthObfuscation
          ? 'zero_width'
          : suspiciousProfileName
            ? 'profile_name'
            : 'confusable';
  }

  const familySet = new Set(families);
  const isAntiFraudNegated =
    ANTI_FRAUD_NEGATION_RE.test(textInfo.normalized) &&
    !urlScan.hasStrongSuspiciousUrl &&
    !urlScan.hasShortLink &&
    !urlScan.hasWeakTld;

  // Hard unmistakable ad blast (eligible for stranger auto-ban)
  const hardPhraseHit = findFirstMatchedPhrase(textInfo.normalized, textInfo.compact, HARD_AD_BLAST_PHRASES);
  let isHardAdBlast = false;
  let adBlastSignal = '';

  if (!isAntiFraudNegated) {
    if (hardPhraseHit) {
      isHardAdBlast = true;
      adBlastSignal = hardPhraseHit;
    } else if (familySet.has('illegal_gray') && (familySet.has('carrier') || familySet.has('obfuscation'))) {
      isHardAdBlast = true;
      adBlastSignal = `${familySignals.illegal_gray}+${familySignals.carrier || familySignals.obfuscation}`;
    } else if (
      familySet.has('ad_footer') &&
      familySet.has('carrier') &&
      (familySet.has('promo_offer') || familySet.has('cta'))
    ) {
      isHardAdBlast = true;
      adBlastSignal = `${familySignals.ad_footer}+${familySignals.promo_offer || familySignals.cta}`;
    } else if (
      familySet.has('promo_offer') &&
      familySet.has('cta') &&
      familySet.has('carrier') &&
      (urlScan.hasWeakTld || urlScan.hasShortLink || urlScan.hasStrongSuspiciousUrl || emojiDense || exclaimDense)
    ) {
      isHardAdBlast = true;
      adBlastSignal = `${familySignals.promo_offer}+${familySignals.cta}`;
    }
  }

  // Commercial promo spam (eligible for silent recoverable hold into「拦截记录」, NEVER auto-banned!)
  let isPromoSpam = false;
  let promoSignal = '';
  if (!isAntiFraudNegated && !isHardAdBlast) {
    const commercialCore =
      (familySet.has('ad_footer') ? 1 : 0) +
      (familySet.has('promo_offer') ? 1 : 0) +
      (familySet.has('cta') ? 1 : 0) +
      (familySet.has('illegal_gray') ? 1 : 0);
    if (commercialCore >= 2) {
      isPromoSpam = true;
      promoSignal = families
        .filter((f) => f !== 'carrier' || families.length <= 3)
        .slice(0, 3)
        .map((f) => EVIDENCE_FAMILY_LABELS[f] || f)
        .join(' + ');
    } else if (
      commercialCore >= 1 &&
      familySet.has('carrier') &&
      (urlScan.hasStrongSuspiciousUrl ||
        urlScan.hasShortLink ||
        urlScan.hasWeakTld ||
        urlScan.hasTgInvite ||
        familySet.has('obfuscation') ||
        isForwarded ||
        emojiDense ||
        exclaimDense)
    ) {
      isPromoSpam = true;
      promoSignal = families
        .slice(0, 3)
        .map((f) => EVIDENCE_FAMILY_LABELS[f] || f)
        .join(' + ');
    }
  }

  // Corroboration check required as safety valve before AI self-learning model can silently hold a message
  const corroborationReasons = [];
  if (urlScan.hasUnallowedLink) corroborationReasons.push('含外链');
  if (hasMention) corroborationReasons.push('含@账号');
  if (hasContact) corroborationReasons.push('含联系方式');
  if (isForwarded) corroborationReasons.push('转发');
  if (hasAdversarialObfuscation) corroborationReasons.push('文本混淆');
  if (familySet.has('promo_offer') || familySet.has('cta') || familySet.has('ad_footer') || familySet.has('illegal_gray')) {
    corroborationReasons.push('营销特征');
  }
  if (emojiDense && exclaimDense) corroborationReasons.push('高频表情叹号');
  if (suspiciousProfileName) corroborationReasons.push('广告昵称');

  return {
    surfaces,
    textInfo,
    nameInfo,
    urlScan,
    families,
    familySignals,
    familyCount: families.length,
    familyLabels: families.map((f) => EVIDENCE_FAMILY_LABELS[f] || f),
    isHardAdBlast,
    adBlastSignal,
    isPromoSpam,
    promoSignal,
    isAntiFraudNegated,
    hasCorroboratingSignal: corroborationReasons.length > 0,
    corroborationLabel: corroborationReasons.slice(0, 2).join(' · '),
    hasAnyLink: urlScan.hasAnyLink,
    hasUnallowedLink: urlScan.hasUnallowedLink,
    hasMention,
    hasContact,
    isForwarded,
    isMedia,
    hasZeroWidthObfuscation,
    hasEmojiSplitObfuscation,
    hasAdversarialObfuscation,
    suspiciousProfileName,
    emojiCount,
    emojiDense,
    exclaimDense,
    lineCount,
  };
}

export function detectObviousSpamAd(msg = {}, precomputed = null) {
  const ev = precomputed?.evidence || evaluateSpamEvidence(msg, precomputed?.pmBotConfig || {});
  return {
    isObviousSpamAd: ev.isHardAdBlast,
    signal: ev.adBlastSignal,
  };
}

export function parseBlockedKeywords(raw = '') {
  if (Array.isArray(raw)) {
    return raw.map((k) => normalizeAntiSpamText(k).normalized.trim()).filter(Boolean);
  }
  return String(raw || '')
    .split(/[\n,，;；]+/)
    .map((k) => normalizeAntiSpamText(k).normalized.trim())
    .filter(Boolean);
}

/**
 * Layer 1: Checks Combot Anti-Spam (CAS) global spammer database (`https://api.cas.chat/check`).
 * Cached in KV (24h for flagged spammers, 6h for clean accounts). Fails open on network errors.
 */
export async function checkCasBlacklist(env, userId, fetchFn = fetch) {
  const uid = String(userId || '');
  if (!/^\d+$/.test(uid)) return { isSpammer: false, cached: false };

  const cacheKey = `cas:${uid}`;
  if (env.TOPIC_MAP) {
    const cached = await env.TOPIC_MAP.get(cacheKey);
    if (cached === '1') return { isSpammer: true, cached: true };
    if (cached === '0') return { isSpammer: false, cached: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetchFn(`https://api.cas.chat/check?user_id=${encodeURIComponent(uid)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return { isSpammer: false, cached: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    const isSpammer = Boolean(data?.ok === true);

    if (env.TOPIC_MAP) {
      await env.TOPIC_MAP.put(cacheKey, isSpammer ? '1' : '0', {
        expirationTtl: isSpammer ? 86400 : 21600,
      });
    }
    return { isSpammer, cached: false, offenses: data?.result?.offenses || 0 };
  } catch (err) {
    return { isSpammer: false, cached: false, error: err?.message || 'timeout' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Layer 2 & 4: Evaluates incoming or edited message for spam signals, blocked keywords & multi-family evidence.
 */
export function assessIncomingRisk(msg = {}, pmBotConfig = {}) {
  const ev = evaluateSpamEvidence(msg, pmBotConfig);
  const reasons = [];

  if (ev.isForwarded) reasons.push('forwarded');
  if (ev.isMedia && pmBotConfig.blockUnverifiedMedia !== false) {
    reasons.push('unverified_media');
  }

  const urlTextBag = ev.urlScan.urls
    .map((u) => normalizeAntiSpamText(u.rawToken).normalized)
    .filter(Boolean);
  const combinedNorm = `${ev.textInfo.normalized}\n${ev.nameInfo.normalized}`;
  const combinedWithLinks = urlTextBag.length > 0 ? `${combinedNorm}\n${urlTextBag.join('\n')}` : combinedNorm;
  const compactCombined = buildSeparatorCollapsedText(combinedWithLinks).compact;

  const hasLongMention =
    ev.surfaces.entities.some((e) => e.type === 'mention') && ev.surfaces.baseText.length > 40;
  const hasAnyLink = ev.hasAnyLink || hasLongMention;
  if (hasAnyLink) reasons.push('contains_link');

  if (ev.hasZeroWidthObfuscation) {
    reasons.push('zero_width_obfuscation');
  }
  if (ev.hasEmojiSplitObfuscation) {
    reasons.push('emoji_split_obfuscation');
  }
  if (ev.urlScan.hasDotSubstitution) {
    reasons.push('dot_url_obfuscation');
  }
  if (ev.suspiciousProfileName) {
    reasons.push('suspicious_profile_name');
  }

  // Admin custom blocked keywords (evaluated after 3-view normalization + Traditional->Simplified + compact collapse + URL scan)
  const keywords = parseBlockedKeywords(pmBotConfig.blockedKeywords || '');
  const matchedKeyword =
    keywords.find((kw) => kw && matchesNormalizedPhrase(combinedWithLinks, compactCombined, kw)) || '';
  if (matchedKeyword) {
    reasons.push(`blocked_keyword:${matchedKeyword}`);
  }

  if (ev.isHardAdBlast) {
    reasons.push(`ad_blast:${ev.adBlastSignal}`);
  } else if (ev.isPromoSpam) {
    reasons.push(`promo_spam:${ev.promoSignal}`);
  }

  return {
    isBlockedKeyword: Boolean(matchedKeyword),
    matchedKeyword,
    isObviousSpamAd: ev.isHardAdBlast,
    adBlastSignal: ev.adBlastSignal,
    isPromoSpam: ev.isPromoSpam,
    promoSignal: ev.promoSignal,
    isHighRisk: reasons.length > 0,
    isForwarded: ev.isForwarded,
    isMedia: ev.isMedia,
    hasLink: hasAnyLink,
    hasUnallowedLink: ev.hasUnallowedLink,
    evidence: ev,
    reasons,
  };
}

/**
 * Evaluates whether a verified visitor's message during the new-visitor probation window
 * should be held for admin review.
 */
export function assessProbationRisk(msg = {}, pmBotConfig = {}) {
  const ev = evaluateSpamEvidence(msg, pmBotConfig);

  const reasons = [];
  if (ev.hasUnallowedLink) reasons.push('link');
  if (ev.isForwarded) reasons.push('forwarded');
  if (ev.hasMention) reasons.push('mention');
  if (ev.hasContact) reasons.push('contact');

  return {
    isSuspicious: reasons.length > 0,
    hasLink: ev.hasUnallowedLink,
    isForwarded: ev.isForwarded,
    hasMention: ev.hasMention,
    hasContact: ev.hasContact,
    reasons,
    evidence: ev,
  };
}

export async function recordBlockedSpam(env, config = null, nowDateOrEntry = new Date(), maybeEntry = null) {
  let nowDate = new Date();
  let rawEntry = maybeEntry;
  if (nowDateOrEntry instanceof Date) {
    nowDate = nowDateOrEntry;
  } else if (typeof nowDateOrEntry === 'number' || typeof nowDateOrEntry === 'string') {
    const parsed = new Date(nowDateOrEntry);
    nowDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  } else if (nowDateOrEntry && typeof nowDateOrEntry === 'object') {
    rawEntry = nowDateOrEntry;
    if (nowDateOrEntry.at) {
      const parsed = new Date(nowDateOrEntry.at);
      if (!Number.isNaN(parsed.getTime())) nowDate = parsed;
    }
  }

  const nowMs = nowDate.getTime();
  const offsetHours = config?.community?.timezoneOffsetHours ?? 8;
  const dateKey = getBlockedDateKey(nowDate, offsetHours);
  const entry = normalizeBlockedEntry(rawEntry, nowMs);

  // When D1 is bound, write atomic counters + deduplicated blocked user + throttled recent-20 log
  // in a single D1 batch with ZERO KV writes so spam floods can never exhaust daily KV write quota.
  if (env?.DB) {
    try {
      await ensureSchema(env);
      const d1DailyKey = `${D1_SPAM_DAILY_PREFIX}${dateKey}`;
      const incSql = `INSERT INTO meta (key, value) VALUES (?, '1')
        ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
        RETURNING value`;
      const batch = [
        env.DB.prepare(incSql).bind(D1_SPAM_TOTAL_KEY),
        env.DB.prepare(incSql).bind(d1DailyKey),
      ];
      if (entry) {
        if (entry.uid) {
          batch.push(
            env.DB.prepare(
              `INSERT INTO blocked_users (uid, first_blocked_at, last_blocked_at, hit_count)
               VALUES (?, ?, ?, 1)
               ON CONFLICT(uid) DO UPDATE SET
                 last_blocked_at = CASE WHEN excluded.last_blocked_at > blocked_users.last_blocked_at THEN excluded.last_blocked_at ELSE blocked_users.last_blocked_at END,
                 hit_count = blocked_users.hit_count + 1`
            ).bind(entry.uid, entry.at, entry.at)
          );
        }
        const cooldownCutoff = entry.at - BLOCKED_LOG_COOLDOWN_MS;
        batch.push(
          env.DB.prepare(
            `INSERT INTO blocked_logs (id, uid, name, username, reason, detail, preview, created_at)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?
             WHERE ? = '' OR NOT EXISTS (
               SELECT 1 FROM blocked_logs
               WHERE uid = ? AND reason = ? AND created_at > ?
             )`
          ).bind(
            entry.id,
            entry.uid,
            entry.name,
            entry.username,
            entry.reason,
            entry.detail,
            entry.preview,
            entry.at,
            entry.uid,
            entry.uid,
            entry.reason,
            cooldownCutoff
          ),
          env.DB.prepare(
            `DELETE FROM blocked_logs
             WHERE seq NOT IN (
               SELECT seq FROM blocked_logs ORDER BY created_at DESC, seq DESC LIMIT ?
             )`
          ).bind(MAX_BLOCKED_LOGS)
        );
      }
      const results = await env.DB.batch(batch);
      const d1Total = Number(results?.[0]?.results?.[0]?.value || 0);
      const kvLegacy = env.TOPIC_MAP ? Number((await env.TOPIC_MAP.get(SPAM_STATS_KEY)) || 0) : 0;
      return kvLegacy + d1Total;
    } catch {
      // Fall through to KV if D1 fails transiently
    }
  }

  if (!env?.TOPIC_MAP) return 0;
  const dailyKey = `stats:blocked:${dateKey}`;
  const [curTotalRaw, curDailyRaw] = await Promise.all([
    env.TOPIC_MAP.get(SPAM_STATS_KEY),
    env.TOPIC_MAP.get(dailyKey),
  ]);
  const nextTotal = Number(curTotalRaw || 0) + 1;
  const nextDaily = Number(curDailyRaw || 0) + 1;
  await Promise.all([
    env.TOPIC_MAP.put(SPAM_STATS_KEY, String(nextTotal)),
    env.TOPIC_MAP.put(dailyKey, String(nextDaily), { expirationTtl: BLOCKED_DAILY_TTL_SECONDS }),
  ]);

  if (entry) {
    try {
      const curLog = await readKvBlockedLog(env);
      let dirty = false;
      const nextUids = [...curLog.uids];
      let nextUniqueCount = curLog.uniqueCount;
      let nextCapped = curLog.capped;

      if (entry.uid) {
        const existingIdx = nextUids.indexOf(entry.uid);
        if (existingIdx >= 0) {
          if (existingIdx > 0) {
            nextUids.splice(existingIdx, 1);
            nextUids.unshift(entry.uid);
          }
        } else {
          nextUids.unshift(entry.uid);
          if (nextUids.length > MAX_KV_BLOCKED_UIDS) {
            nextUids.length = MAX_KV_BLOCKED_UIDS;
            nextCapped = true;
            nextUniqueCount = Math.max(nextUniqueCount, MAX_KV_BLOCKED_UIDS);
          } else if (!nextCapped) {
            nextUniqueCount += 1;
          }
          dirty = true;
        }
      }

      const cooldownCutoff = entry.at - BLOCKED_LOG_COOLDOWN_MS;
      const recentlyLogged =
        Boolean(entry.uid) &&
        !entry.pmMessageId &&
        curLog.logs.some(
          (item) => item.uid === entry.uid && item.reason === entry.reason && item.at > cooldownCutoff
        );
      let nextLogs = curLog.logs;
      if (!recentlyLogged) {
        nextLogs = [entry, ...curLog.logs].slice(0, MAX_BLOCKED_LOGS);
        dirty = true;
      }

      if (dirty) {
        await env.TOPIC_MAP.put(
          BLOCKED_LOG_KEY,
          JSON.stringify({
            uniqueCount: nextUniqueCount,
            capped: nextCapped,
            uids: nextUids,
            logs: nextLogs,
          })
        );
      }
    } catch {
      // Best-effort KV log write
    }
  }

  return nextTotal;
}

/**
 * Records a recoverable silent interception (first-message external link, promo spam, or AI hold).
 * - On D1: stores full text, message ID, chat ID, signals & AI score in `spam_holds` (30-day retention)
 *   AND increments total/today/unique blocked counters atomically with ZERO KV writes!
 * - On KV-only: stores compact recoverable metadata in `stats:blocked_log` so 1-click release still works!
 */
export async function recordSpamHold(env, config = null, holdInput = {}) {
  const nowMs = Number.isFinite(Number(holdInput.at)) ? Math.trunc(Number(holdInput.at)) : Date.now();
  const offsetHours = config?.community?.timezoneOffsetHours ?? 8;
  const dateKey = getBlockedDateKey(new Date(nowMs), offsetHours);

  const userObj = holdInput.user && typeof holdInput.user === 'object' ? holdInput.user : null;
  const uid = String(holdInput.uid ?? userObj?.id ?? '').trim();
  const chatId = String(holdInput.chatId ?? holdInput.chat?.id ?? uid).trim();
  const pmMessageId =
    Number.isSafeInteger(Number(holdInput.pmMessageId)) && Number(holdInput.pmMessageId) > 0
      ? Number(holdInput.pmMessageId)
      : 0;
  const name = sanitizeBlockedLogText(
    holdInput.name || [userObj?.first_name, userObj?.last_name].filter(Boolean).join(' ') || '',
    48
  );
  const username = sanitizeBlockedLogText(
    String(holdInput.username ?? userObj?.username ?? '')
      .trim()
      .replace(/^@+/, ''),
    40
  );
  const rawReason = String(holdInput.reason || 'other').trim().toLowerCase();
  const reason = VALID_BLOCKED_REASONS.has(rawReason) ? rawReason : 'other';
  const detail = sanitizeBlockedLogText(holdInput.detail || '', 64);
  const fullText = sanitizeBlockedLogText(holdInput.fullText || holdInput.preview || '', 1000);
  const preview = sanitizeBlockedLogText(holdInput.preview || fullText, 120);
  const hasAiScore =
    holdInput.aiScore !== null &&
    holdInput.aiScore !== undefined &&
    holdInput.aiScore !== '' &&
    Number.isFinite(Number(holdInput.aiScore));
  const aiScore = hasAiScore ? Math.round(Number(holdInput.aiScore) * 1000) / 1000 : null;
  const signals = Array.isArray(holdInput.signals)
    ? holdInput.signals.map((s) => sanitizeBlockedLogText(s, 32)).filter(Boolean).slice(0, 8)
    : [];
  const id = `hold_${makeBlockedLogId(nowMs)}`;

  if (env?.DB) {
    try {
      await ensureSchema(env);
      // Flood guard: throttle duplicate (uid, reason) within 60s AND cap open holds at 3 per UID
      // so a single flooding spammer can never exhaust Cloudflare D1 free daily write quota.
      if (/^\d+$/.test(uid)) {
        const cooldownCutoff = nowMs - BLOCKED_LOG_COOLDOWN_MS;
        const floodCheck = await env.DB.prepare(
          `SELECT
             SUM(CASE WHEN status = 'held' THEN 1 ELSE 0 END) AS open_cnt,
             SUM(CASE WHEN reason = ? AND created_at > ? THEN 1 ELSE 0 END) AS recent_cnt
           FROM spam_holds WHERE uid = ?`
        )
          .bind(reason, cooldownCutoff, uid)
          .first();
        if (Number(floodCheck?.recent_cnt || 0) > 0 || Number(floodCheck?.open_cnt || 0) >= 3) {
          return {
            id: '',
            uid,
            chatId,
            pmMessageId,
            reason,
            detail,
            preview,
            fullText,
            aiScore,
            status: 'held',
            throttled: true,
            at: nowMs,
          };
        }
      }
      const d1DailyKey = `${D1_SPAM_DAILY_PREFIX}${dateKey}`;
      const incSql = `INSERT INTO meta (key, value) VALUES (?, '1')
        ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
        RETURNING value`;
      const batch = [
        env.DB.prepare(incSql).bind(D1_SPAM_TOTAL_KEY),
        env.DB.prepare(incSql).bind(d1DailyKey),
        env.DB.prepare(
          `INSERT INTO spam_holds (
             id, uid, chat_id, pm_message_id, name, username,
             reason, detail, full_text, preview, ai_score, signals_json,
             status, learned_label, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'held', '', ?)`
        ).bind(
          id,
          uid,
          chatId,
          pmMessageId,
          name,
          username,
          reason,
          detail,
          fullText,
          preview,
          aiScore,
          JSON.stringify(signals),
          nowMs
        ),
      ];
      if (/^\d+$/.test(uid)) {
        batch.push(
          env.DB.prepare(
            `INSERT INTO blocked_users (uid, first_blocked_at, last_blocked_at, hit_count)
             VALUES (?, ?, ?, 1)
             ON CONFLICT(uid) DO UPDATE SET
               last_blocked_at = CASE WHEN excluded.last_blocked_at > blocked_users.last_blocked_at THEN excluded.last_blocked_at ELSE blocked_users.last_blocked_at END,
               hit_count = blocked_users.hit_count + 1`
          ).bind(uid, nowMs, nowMs)
        );
      }
      await env.DB.batch(batch);
      return { id, uid, chatId, pmMessageId, reason, detail, preview, fullText, aiScore, status: 'held', at: nowMs };
    } catch {
      // Fall through to KV fallback
    }
  }

  // KV-only flood guard: skip writing repeated holds for the same UID within 60s or >3 open holds
  if (env?.TOPIC_MAP && /^\d+$/.test(uid)) {
    const curLog = await readKvBlockedLog(env);
    const cooldownCutoff = nowMs - BLOCKED_LOG_COOLDOWN_MS;
    const recentSame = curLog.logs.some((l) => l.uid === uid && l.reason === reason && l.at > cooldownCutoff);
    const openForUid = curLog.logs.filter((l) => l.uid === uid && l.status === 'held').length;
    if (recentSame || openForUid >= 3) {
      return {
        id: '',
        uid,
        chatId,
        pmMessageId,
        reason,
        detail,
        preview,
        fullText,
        aiScore,
        status: 'held',
        throttled: true,
        at: nowMs,
      };
    }
  }

  await recordBlockedSpam(env, config, new Date(nowMs), {
    id,
    uid,
    chatId,
    pmMessageId,
    name,
    username,
    reason,
    detail,
    preview,
    fullText: fullText.slice(0, 500),
    aiScore,
    status: 'held',
    learnedLabel: '',
    at: nowMs,
  });
  return { id, uid, chatId, pmMessageId, reason, detail, preview, fullText, aiScore, status: 'held', at: nowMs };
}

/**
 * Atomically claims a `held` spam_hold row for release (`status: 'held' -> 'releasing'`)
 * so concurrent double-taps cannot double-deliver the same message.
 */
export async function claimSpamHoldForRelease(env, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  if (env?.DB) {
    try {
      await ensureSchema(env);
      const res = await env.DB.prepare(
        `UPDATE spam_holds SET status = 'releasing', resolved_at = ?
         WHERE id = ? AND status = 'held'`
      )
        .bind(Date.now(), cleanId)
        .run();
      return Number(res?.meta?.changes || 0) === 1;
    } catch {
      return false;
    }
  }
  const curLog = await readKvBlockedLog(env);
  const target = curLog.logs.find((l) => l.id === cleanId);
  if (!target || target.status !== 'held') return false;
  return updateSpamHoldStatus(env, cleanId, { status: 'releasing', learnedLabel: target.learnedLabel || '' });
}

export async function getSpamHoldById(env, id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;

  if (env?.DB) {
    try {
      await ensureSchema(env);
      const row = await env.DB.prepare(
        `SELECT id, uid, chat_id, pm_message_id, name, username, reason, detail, full_text, preview,
                ai_score, signals_json, status, learned_label, created_at, resolved_at
         FROM spam_holds WHERE id = ?`
      )
        .bind(cleanId)
        .first();
      if (row) {
        let signals = [];
        try {
          signals = JSON.parse(row.signals_json || '[]');
        } catch {}
        return {
          id: String(row.id),
          uid: String(row.uid || ''),
          chatId: String(row.chat_id || row.uid || ''),
          pmMessageId: Number(row.pm_message_id || 0),
          name: String(row.name || ''),
          username: String(row.username || ''),
          reason: String(row.reason || 'other'),
          detail: String(row.detail || ''),
          fullText: String(row.full_text || row.preview || ''),
          preview: String(row.preview || ''),
          aiScore: row.ai_score !== null && row.ai_score !== undefined ? Number(row.ai_score) : null,
          signals: Array.isArray(signals) ? signals : [],
          status: String(row.status || 'held'),
          learnedLabel: String(row.learned_label || ''),
          at: Number(row.created_at || 0),
          resolvedAt: row.resolved_at ? Number(row.resolved_at) : null,
          source: 'spam_holds',
        };
      }
      const logRow = await env.DB.prepare(
        `SELECT id, uid, name, username, reason, detail, preview, created_at FROM blocked_logs WHERE id = ?`
      )
        .bind(cleanId)
        .first();
      if (logRow) {
        return {
          id: String(logRow.id),
          uid: String(logRow.uid || ''),
          chatId: String(logRow.uid || ''),
          pmMessageId: 0,
          name: String(logRow.name || ''),
          username: String(logRow.username || ''),
          reason: String(logRow.reason || 'other'),
          detail: String(logRow.detail || ''),
          fullText: String(logRow.preview || ''),
          preview: String(logRow.preview || ''),
          aiScore: null,
          signals: [],
          status: '',
          learnedLabel: '',
          at: Number(logRow.created_at || 0),
          resolvedAt: null,
          source: 'blocked_logs',
        };
      }
    } catch {
      // Fall through to KV
    }
  }

  const kvLog = await readKvBlockedLog(env);
  const hit = kvLog.logs.find((l) => l.id === cleanId);
  if (!hit) return null;
  return {
    id: hit.id,
    uid: hit.uid,
    chatId: hit.chatId || hit.uid,
    pmMessageId: Number(hit.pmMessageId || 0),
    name: hit.name,
    username: hit.username,
    reason: hit.reason,
    detail: hit.detail,
    fullText: hit.fullText || hit.preview || '',
    preview: hit.preview || '',
    aiScore: hit.aiScore !== undefined ? hit.aiScore : null,
    signals: [],
    status: hit.status || '',
    learnedLabel: hit.learnedLabel || '',
    at: hit.at,
    resolvedAt: null,
    source: 'kv_log',
  };
}

export async function updateSpamHoldStatus(env, id, { status, learnedLabel = '' } = {}) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  const safeStatus = ['held', 'releasing', 'released', 'banned'].includes(status) ? status : 'held';
  const safeLabel = ['ham', 'spam', ''].includes(learnedLabel) ? learnedLabel : '';
  const nowMs = Date.now();

  if (env?.DB) {
    try {
      await ensureSchema(env);
      const res = await env.DB.prepare(
        `UPDATE spam_holds
         SET status = ?, learned_label = ?, resolved_at = ?
         WHERE id = ?`
      )
        .bind(safeStatus, safeLabel, safeStatus === 'held' ? null : nowMs, cleanId)
        .run();
      if (Number(res?.meta?.changes || 0) > 0) return true;
    } catch {
      // Fall through to KV
    }
  }

  if (env?.TOPIC_MAP) {
    try {
      const curLog = await readKvBlockedLog(env);
      if (curLog.exists) {
        let changed = false;
        const nextLogs = curLog.logs.map((item) => {
          if (item.id !== cleanId) return item;
          changed = true;
          return { ...item, status: safeStatus, learnedLabel: safeLabel };
        });
        if (changed) {
          await env.TOPIC_MAP.put(
            BLOCKED_LOG_KEY,
            JSON.stringify({
              uniqueCount: curLog.uniqueCount,
              capped: curLog.capped,
              uids: curLog.uids,
              logs: nextLogs,
            })
          );
          return true;
        }
      }
    } catch {}
  }
  return false;
}

export async function cleanupExpiredSpamHolds(env, nowMs = Date.now()) {
  if (!env?.DB) return 0;
  try {
    await ensureSchema(env);
    const cutoff = nowMs - SPAM_HOLD_RETENTION_MS;
    const res = await env.DB.prepare(`DELETE FROM spam_holds WHERE created_at < ?`).bind(cutoff).run();
    return Number(res?.meta?.changes || 0);
  } catch {
    return 0;
  }
}

export async function getBlockedSpamCount(env) {
  const kvCount = env?.TOPIC_MAP ? Number((await env.TOPIC_MAP.get(SPAM_STATS_KEY)) || 0) : 0;
  if (!env?.DB) return kvCount;
  try {
    await ensureSchema(env);
    const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = ?`).bind(D1_SPAM_TOTAL_KEY).first();
    return kvCount + Number(row?.value || 0);
  } catch {
    return kvCount;
  }
}

export async function getBlockedSpamToday(env, config = null, nowDate = new Date()) {
  const offsetHours = config?.community?.timezoneOffsetHours ?? 8;
  const dateKey = getBlockedDateKey(nowDate, offsetHours);
  const dailyKey = `stats:blocked:${dateKey}`;
  const kvDaily = env?.TOPIC_MAP ? Number((await env.TOPIC_MAP.get(dailyKey)) || 0) : 0;
  if (!env?.DB) return kvDaily;
  try {
    await ensureSchema(env);
    const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = ?`)
      .bind(`${D1_SPAM_DAILY_PREFIX}${dateKey}`)
      .first();
    return kvDaily + Number(row?.value || 0);
  } catch {
    return kvDaily;
  }
}

export async function getBlockedUniqueCount(env) {
  const kvLog = await readKvBlockedLog(env);
  if (!env?.DB) {
    return { uniqueUsers: kvLog.uniqueCount, capped: kvLog.capped };
  }
  try {
    await ensureSchema(env);
    await syncKvBlockedLogToD1(env, kvLog);
    const row = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM blocked_users`).first();
    const d1Unique = Number(row?.cnt || 0);
    const kvOverflow = Math.max(0, kvLog.uniqueCount - kvLog.uids.length);
    return {
      uniqueUsers: d1Unique + kvOverflow,
      capped: kvLog.capped,
    };
  } catch {
    return { uniqueUsers: kvLog.uniqueCount, capped: kvLog.capped };
  }
}

export async function getBlockedSpamOverview(env, config = null, nowDate = new Date(), options = {}) {
  const maxLimit = env?.DB ? MAX_BLOCKED_OVERVIEW : MAX_BLOCKED_LOGS;
  const limit = Math.min(Math.max(Number(options?.limit) || MAX_BLOCKED_LOGS, 1), maxLimit);
  const [total, today, kvLog] = await Promise.all([
    getBlockedSpamCount(env),
    getBlockedSpamToday(env, config, nowDate),
    readKvBlockedLog(env),
  ]);

  if (!env?.DB) {
    return {
      total,
      today,
      uniqueUsers: kvLog.uniqueCount,
      uniqueUsersCapped: kvLog.capped,
      logs: kvLog.logs.slice(0, limit).map((item) => ({
        ...item,
        recoverable: item.status === 'held' && Number(item.pmMessageId) > 0,
      })),
    };
  }

  try {
    await ensureSchema(env);
    await syncKvBlockedLogToD1(env, kvLog);
    const [countRow, logRows, holdRows] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS cnt FROM blocked_users`).first(),
      env.DB.prepare(
        `SELECT seq, id, uid, name, username, reason, detail, preview, created_at
         FROM blocked_logs
         ORDER BY created_at DESC, seq DESC
         LIMIT ?`
      )
        .bind(limit)
        .all(),
      env.DB.prepare(
        `SELECT id, uid, chat_id, pm_message_id, name, username, reason, detail, full_text, preview,
                ai_score, signals_json, status, learned_label, created_at
         FROM spam_holds
         ORDER BY created_at DESC
         LIMIT ?`
      )
        .bind(limit)
        .all(),
    ]);
    const d1Unique = Number(countRow?.cnt || 0);
    const kvOverflow = Math.max(0, kvLog.uniqueCount - kvLog.uids.length);

    const byId = new Map();
    for (const row of holdRows?.results || []) {
      const id = String(row.id || '');
      if (!id) continue;
      let signals = [];
      try {
        signals = JSON.parse(row.signals_json || '[]');
      } catch {}
      const status = String(row.status || 'held');
      const pmMessageId = Number(row.pm_message_id || 0);
      byId.set(id, {
        id,
        uid: String(row.uid || ''),
        chatId: String(row.chat_id || row.uid || ''),
        pmMessageId,
        name: String(row.name || ''),
        username: String(row.username || ''),
        reason: String(row.reason || 'other'),
        detail: String(row.detail || ''),
        fullText: String(row.full_text || row.preview || ''),
        preview: String(row.preview || ''),
        aiScore: row.ai_score !== null && row.ai_score !== undefined ? Number(row.ai_score) : null,
        signals: Array.isArray(signals) ? signals : [],
        status,
        learnedLabel: String(row.learned_label || ''),
        recoverable: status === 'held' && pmMessageId > 0,
        isHold: true,
        at: Number(row.created_at || 0),
      });
    }
    for (const row of logRows?.results || []) {
      const id = String(row.id || '');
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        id,
        uid: String(row.uid || ''),
        name: String(row.name || ''),
        username: String(row.username || ''),
        reason: String(row.reason || 'other'),
        detail: String(row.detail || ''),
        preview: String(row.preview || ''),
        recoverable: false,
        isHold: false,
        at: Number(row.created_at || 0),
        _seq: Number(row.seq || 0),
      });
    }

    const mergedLogs = Array.from(byId.values())
      .sort((a, b) => {
        if (b.at !== a.at) return b.at - a.at;
        const seqA = Number(a._seq || 0);
        const seqB = Number(b._seq || 0);
        if (seqB !== seqA) return seqB - seqA;
        return String(b.id).localeCompare(String(a.id));
      })
      .slice(0, limit)
      .map(({ _seq, ...rest }) => rest);

    return {
      total,
      today,
      uniqueUsers: d1Unique + kvOverflow,
      uniqueUsersCapped: kvLog.capped,
      logs: mergedLogs,
    };
  } catch {
    return {
      total,
      today,
      uniqueUsers: kvLog.uniqueCount,
      uniqueUsersCapped: kvLog.capped,
      logs: kvLog.logs.slice(0, limit),
    };
  }
}

export async function purgeBlockedUserRecords(env, userId) {
  const uid = String(userId || '').trim();
  if (!/^\d+$/.test(uid)) return;

  // Wipe name/username/message preview entries in `blocked_logs` & `spam_holds`, preserving lifetime `blocked_users`.
  if (env?.DB) {
    try {
      await ensureSchema(env);
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM blocked_logs WHERE uid = ?`).bind(uid),
        env.DB.prepare(`DELETE FROM spam_holds WHERE uid = ?`).bind(uid),
      ]);
    } catch {
      // Ignore transient D1 error during purge
    }
  }

  if (env?.TOPIC_MAP) {
    try {
      const curLog = await readKvBlockedLog(env);
      if (curLog.exists) {
        const nextLogs = curLog.logs.filter((l) => l.uid !== uid);
        if (nextLogs.length !== curLog.logs.length) {
          await env.TOPIC_MAP.put(
            BLOCKED_LOG_KEY,
            JSON.stringify({
              uniqueCount: curLog.uniqueCount,
              capped: curLog.capped,
              uids: curLog.uids,
              logs: nextLogs,
            })
          );
        }
      }
    } catch {
      // Best-effort KV cleanup
    }
  }
}
