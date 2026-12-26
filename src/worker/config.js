// Configuration defaults and KV storage helpers for RosePanel Bot

import {
  DEFAULT_LANGUAGE,
  LANGUAGE_IDS,
  normalizeLanguage,
} from '../../web/src/lib/language.js';
import {
  DEFAULT_DOCK_STYLE,
  DEFAULT_THEME_PRESET,
  DOCK_STYLE_IDS,
  THEME_PRESET_IDS,
  normalizeDockStyle,
  normalizeThemePreset,
} from '../../web/src/lib/themes.js';
import {
  DEFAULT_PET_SPECIES,
  DEFAULT_PET_TABS,
  DEFAULT_PET_WIDGET,
  PET_SPECIES_IDS,
  PET_TAB_IDS,
  PET_WIDGET_IDS,
  normalizePetGreeting,
  normalizePetSpecies,
  normalizePetTabs,
  normalizePetWidget,
} from '../../web/src/lib/pets.js';
import {
  DEFAULT_QUOTA_CONFIG,
  normalizeQuotaConfig,
  sanitizeAdminPublicQuotaHint,
  syncQuotaKeysFromIncoming,
} from './quota.js';
import {
  STATUS_STICKER_IDS,
  STATUS_TONES,
  normalizeStatusSticker,
  normalizeStatusTone,
} from '../../web/src/lib/statusPresets.js';
import { buildMiniAppDirectLink } from './telegram.js';
import {
  MAX_MUSIC_TRACKS,
  loadD1MusicTracks,
  removeD1MusicTrack,
  saveD1MusicTracks,
  upsertD1MusicTrack,
  withKvMusicLock,
} from './store/musicStore.js';

export {
  DEFAULT_DOCK_STYLE,
  DEFAULT_LANGUAGE,
  DEFAULT_PET_SPECIES,
  DEFAULT_PET_TABS,
  DEFAULT_PET_WIDGET,
  DEFAULT_THEME_PRESET,
  DOCK_STYLE_IDS,
  LANGUAGE_IDS,
  MAX_MUSIC_TRACKS,
  PET_SPECIES_IDS,
  PET_TAB_IDS,
  PET_WIDGET_IDS,
  STATUS_STICKER_IDS,
  STATUS_TONES,
  THEME_PRESET_IDS,
  normalizeDockStyle,
  normalizeLanguage,
  normalizePetGreeting,
  normalizePetSpecies,
  normalizePetTabs,
  normalizePetWidget,
  normalizeStatusSticker,
  normalizeStatusTone,
  normalizeThemePreset,
};

export const LEVELS = [
  { level: 1, title: '初遇者', minXp: 0, badge: 'petal', color: '#E38AA6' },
  { level: 2, title: '漫游者', minXp: 100, badge: 'compass', color: '#D96B90' },
  { level: 3, title: '追光者', minXp: 300, badge: 'sparkle', color: '#C84E79' },
  { level: 4, title: '入戏者', minXp: 700, badge: 'bottle', color: '#B03460' },
  { level: 5, title: '知影人', minXp: 1300, badge: 'crystal', color: '#99244D' },
  { level: 6, title: '守夜人', minXp: 2400, badge: 'moon', color: '#7D1B3F' },
  { level: 7, title: '星辰主', minXp: 4200, badge: 'crown', color: '#611331' },
];

export const BADGE_CATALOG = [
  { id: 'first_checkin', name: '初见印记', desc: '完成首次每日签到', icon: '🌸' },
  { id: 'streak_3', name: '三日之约', desc: '连续签到达到 3 天', icon: '🔥' },
  { id: 'streak_7', name: '七日星火', desc: '连续签到达到 7 天', icon: '✨' },
  { id: 'streak_30', name: '满月守望', desc: '连续签到达到 30 天', icon: '🌙' },
  { id: 'points_500', name: '积微成著', desc: '累计积分达到 500 分', icon: '💎' },
  { id: 'points_2000', name: '玫瑰藏家', desc: '累计积分达到 2000 分', icon: '👑' },
  { id: 'early_bird', name: '晨光打卡', desc: '在早上 05:00-08:30 完成签到', icon: '🌅' },
  { id: 'loyal_10', name: '常驻旅人', desc: '累计签到满 10 天', icon: '🎫' },
];

export const DEFAULT_EMBLEM = {
  type: 'builtin', // builtin | tg_sticker | url
  variant: 'owner', // owner | bottle | crown
  fileId: '',
  format: 'webp', // webp | webm | tgs
  url: '',
  emoji: '',
  setName: '',
  savedStickers: [],
};

export const DEFAULT_SPLASH = {
  style: 'emblem', // emblem | emoji | skeleton
  text: '正在打开个人面板…',
  emoji: '🌹',
};

// Card labels that used to ship as defaults. Configs saved before labelsRev 2 still carry them
// verbatim in KV, so they are cleared once on load; anything the owner typed is left untouched.
export const PROFILE_LABELS_REV = 2;
export const SOCIALS_CLEANUP_REV = 1;
const LEGACY_DEFAULT_LABELS = {
  badgeTitle: ['站长 · Owner'],
  joinedText: ['Cloudflare Edge'],
};

function isLegacyDefaultTgSocial(item) {
  return (
    item &&
    String(item.label || '').trim() === 'Telegram 私聊' &&
    String(item.value || '').trim() === '直接发送消息即可联系我' &&
    !String(item.url || '').trim()
  );
}

export const DEFAULT_PROBE_ALERTS = {
  enabled: false, // 总开关，默认关闭
  intervalMinutes: 5, // 5 | 10 | 15 | 30
  confirmChecks: 2, // 1–5
  notifyRecovery: true,
  mutedNodes: [], // 节点 uuid 列表
  resource: {
    enabled: false, // 资源告警单独开关，默认关闭
    cpu: 90, // 50–100，填 0 表示不检测这一项
    ram: 90,
    disk: 90,
    sustainChecks: 3, // 1–10
  },
};

export const DEFAULT_PROBATION = {
  enabled: true, // 默认开启
  maxMessages: 3, // 1–20
  hours: 24, // 1–168
  allowDomains: [], // 链接白名单，例如 ['github.com', 'example.com']，匹配域名本身及其子域名
  notifyInChat: false, // 默认静默收进小程序「访客 → 待审核」，不往通知群/私聊发广告正文、不提前建话题
};

export const DEFAULT_SMART_FILTER = {
  enabled: true, // 多族推销证据静默拦截（收入「拦截记录」，绝不自动拉黑）
  blockFirstLink: true, // 陌生人首条消息含非白名单链接直接静默收入「拦截记录」（不进通知群、不建话题、可一键补发）
  aiLearning: true, // D1 本地在线自学习（样本达标后高置信+旁证静默收入「拦截记录」，绝不自动拉黑）
};

export const DEFAULT_MUSIC = {
  enabled: true, // 默认开启（无曲目时前端自动隐藏）
  title: '最近在听',
  tracks: [],
};

export const WALLPAPER_MODES = ['off', 'url', 'telegram'];
export const WALLPAPER_SCOPES = ['probe', 'all'];
export const MAX_WALLPAPER_URLS = 20;
export const MAX_WALLPAPER_FILES = 12;
export const DEFAULT_WALLPAPER = {
  mode: 'off', // off | url | telegram
  url: '', // single https:// URL (including random-bg API) or newline-separated list (up to 20)
  fileId: '', // backward-compatible primary Telegram file_id (= files[0].fileId)
  files: [], // up to 12 server-owned TG wallpapers: [{ id, fileId, updatedAt }]
  updatedAt: 0, // epoch ms for cache-busting /api/wallpaper?v=...
  scope: 'probe', // probe (lazy-loaded on Probe tab only) | all (async fade-in on all tabs)
  blur: 0, // 0..16 px (0 = razor-sharp native pixels)
  veil: 0, // 0..80 (%) (0 = crystal clear)
  random: true, // true = shuffle multi-image pool & cache-bust single random-API URL on each app open
};

export function normalizeWallpaperUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 500) return '';
  if (/[\s"'<>\\)]/.test(s)) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString().slice(0, 500);
  } catch {
    return '';
  }
}

export function parseWallpaperUrls(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  const seen = new Set();
  const list = [];
  for (const line of lines) {
    const clean = normalizeWallpaperUrl(line);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      list.push(clean);
      if (list.length >= MAX_WALLPAPER_URLS) break;
    }
  }
  return list;
}

function normalizeWallpaperFileId(raw) {
  const s = String(raw || '').trim();
  return /^[A-Za-z0-9_-]{16,200}$/.test(s) ? s : '';
}

function normalizeWallpaperFileItem(raw, fallbackTs = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const fileId = normalizeWallpaperFileId(raw.fileId);
  if (!fileId) return null;
  const rawId = String(raw.id || '').trim().toLowerCase();
  const id = /^wp_[a-z0-9]{4,16}$/.test(rawId)
    ? rawId
    : `wp_${Array.from(fileId.slice(-8))
        .map((c) => c.charCodeAt(0).toString(16))
        .join('')
        .slice(0, 10)}`;
  const updatedAt =
    Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
      ? Math.trunc(Number(raw.updatedAt))
      : fallbackTs || 1;
  return { id, fileId, updatedAt };
}

function normalizeWallpaperFilesList(rawFiles, fallbackFileId = '', fallbackUpdatedAt = 0) {
  const out = [];
  const seenFileIds = new Set();
  const seenIds = new Set();
  const push = (item) => {
    const clean = normalizeWallpaperFileItem(item, fallbackUpdatedAt);
    if (!clean || seenFileIds.has(clean.fileId)) return;
    let id = clean.id;
    let suffix = 1;
    while (seenIds.has(id)) {
      id = `${clean.id.slice(0, 14)}${suffix}`;
      suffix += 1;
    }
    seenFileIds.add(clean.fileId);
    seenIds.add(id);
    out.push({ ...clean, id });
  };
  if (Array.isArray(rawFiles)) {
    for (const item of rawFiles) {
      push(item);
      if (out.length >= MAX_WALLPAPER_FILES) break;
    }
  }
  if (out.length === 0 && fallbackFileId) {
    push({ id: 'wp_primary', fileId: fallbackFileId, updatedAt: fallbackUpdatedAt || 1 });
  }
  return out.slice(0, MAX_WALLPAPER_FILES);
}

export function normalizeWallpaper(base, override, options = {}) {
  const allowServerFile = Boolean(options?.allowServerFile);
  const srcBase = base && typeof base === 'object' ? base : DEFAULT_WALLPAPER;

  const baseFileId = normalizeWallpaperFileId(srcBase.fileId);
  const baseUpdatedAt =
    Number.isFinite(Number(srcBase.updatedAt)) && Number(srcBase.updatedAt) > 0
      ? Math.trunc(Number(srcBase.updatedAt))
      : 0;
  const baseFiles = normalizeWallpaperFilesList(srcBase.files, baseFileId, baseUpdatedAt);
  const effectiveBaseFileId = baseFiles[0]?.fileId || '';
  const baseUrl = parseWallpaperUrls(srcBase.url).join('\n');
  const baseModeRaw = String(srcBase.mode || 'off').trim().toLowerCase();
  const baseMode = WALLPAPER_MODES.includes(baseModeRaw) ? baseModeRaw : 'off';
  const baseScope = srcBase.scope === 'all' ? 'all' : 'probe';
  const baseBlur = Number.isFinite(Number(srcBase.blur))
    ? Math.min(Math.max(Math.round(Number(srcBase.blur)), 0), 16)
    : DEFAULT_WALLPAPER.blur;
  const baseVeil = Number.isFinite(Number(srcBase.veil))
    ? Math.min(Math.max(Math.round(Number(srcBase.veil)), 0), 80)
    : DEFAULT_WALLPAPER.veil;
  const baseRandom = srcBase.random === undefined ? true : Boolean(srcBase.random);

  if (!override || typeof override !== 'object') {
    const safeMode = baseMode === 'telegram' && baseFiles.length === 0 ? 'off' : baseMode;
    return {
      mode: safeMode,
      url: baseUrl,
      fileId: effectiveBaseFileId,
      files: baseFiles,
      updatedAt: baseUpdatedAt,
      scope: baseScope,
      blur: baseBlur,
      veil: baseVeil,
      random: baseRandom,
    };
  }

  // Guard against stale Settings overwriting (or clearing!) a newer `/setbg` upload sent while Settings was open
  const hasBaseStamp =
    !allowServerFile &&
    override.baseUpdatedAt !== undefined &&
    override.baseUpdatedAt !== null &&
    Number.isFinite(Number(override.baseUpdatedAt));
  const serverHasNewerUpload = hasBaseStamp && baseUpdatedAt > Number(override.baseUpdatedAt);

  const clearFile = Boolean(override.clearFile) && !serverHasNewerUpload;
  const removeIds =
    !serverHasNewerUpload && Array.isArray(override.removeFileIds)
      ? new Set(override.removeFileIds.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))
      : null;

  let files = baseFiles;
  let updatedAt = baseUpdatedAt;

  if (clearFile) {
    files = [];
    updatedAt = Date.now();
  } else if (allowServerFile && (override.files !== undefined || override.fileId !== undefined)) {
    const incomingFiles =
      override.files !== undefined
        ? normalizeWallpaperFilesList(override.files, '', Number(override.updatedAt) || baseUpdatedAt)
        : normalizeWallpaperFilesList(
            [],
            normalizeWallpaperFileId(override.fileId),
            Number(override.updatedAt) || baseUpdatedAt
          );
    files = incomingFiles;
    if (Number.isFinite(Number(override.updatedAt)) && Number(override.updatedAt) > 0) {
      updatedAt = Math.trunc(Number(override.updatedAt));
    }
  } else if (removeIds && removeIds.size > 0) {
    const filtered = baseFiles.filter((f) => !removeIds.has(f.id));
    if (filtered.length !== baseFiles.length) {
      files = filtered;
      updatedAt = Date.now();
    }
  }

  const fileId = files[0]?.fileId || '';

  const rawMode = serverHasNewerUpload
    ? baseMode
    : override.mode !== undefined
      ? String(override.mode || 'off').trim().toLowerCase()
      : baseMode;
  let mode = WALLPAPER_MODES.includes(rawMode) ? rawMode : baseMode;
  if (mode === 'telegram' && files.length === 0) {
    mode = 'off';
  }

  const url = override.url !== undefined ? parseWallpaperUrls(override.url).join('\n') : baseUrl;
  const scope = override.scope !== undefined ? (override.scope === 'all' ? 'all' : 'probe') : baseScope;
  const blur =
    override.blur !== undefined && Number.isFinite(Number(override.blur))
      ? Math.min(Math.max(Math.round(Number(override.blur)), 0), 16)
      : baseBlur;
  const veil =
    override.veil !== undefined && Number.isFinite(Number(override.veil))
      ? Math.min(Math.max(Math.round(Number(override.veil)), 0), 80)
      : baseVeil;
  const random = override.random !== undefined ? Boolean(override.random) : baseRandom;

  return {
    mode,
    url,
    fileId,
    files,
    updatedAt,
    scope,
    blur,
    veil,
    random,
  };
}

export const BANNER_MODES = ['off', 'url', 'telegram'];
export const MAX_BANNER_FILES = 6;
export const DEFAULT_BANNER_FOCAL_X = 50;
export const DEFAULT_BANNER_FOCAL_Y = 30;
export const DEFAULT_BANNER_RATIO = 2.8;
export const MIN_BANNER_RATIO = 2.5;
export const MAX_BANNER_RATIO = 3.4;
export const DEFAULT_BANNER = {
  mode: 'off', // off | url | telegram
  url: '', // single static https:// image URL
  fileId: '', // backward-compatible primary Telegram file_id (= files[0].fileId)
  files: [], // server-owned TG banners: [{ id, fileId, width, height, fx, fy, updatedAt }]
  fx: DEFAULT_BANNER_FOCAL_X, // 0..100 focal X %
  fy: DEFAULT_BANNER_FOCAL_Y, // 0..100 focal Y % (portrait-friendly bias toward faces)
  ratio: 0, // optional natural width/height ratio (0 = auto)
  updatedAt: 0,
};

export function normalizeBannerUrl(raw) {
  return normalizeWallpaperUrl(raw);
}

export function clampBannerFocal(raw, fallback = 50) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.round(n), 0), 100);
}

export function clampBannerAspectRatio(rawRatio) {
  const n = Number(rawRatio);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_BANNER_RATIO;
  return Math.min(Math.max(Number(n.toFixed(3)), MIN_BANNER_RATIO), MAX_BANNER_RATIO);
}

function normalizeBannerNaturalRatio(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0.1 || n > 20) return 0;
  return Number(n.toFixed(3));
}

function normalizeBannerDim(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.trunc(n), 16000);
}

function normalizeBannerFileItem(raw, fallbackTs = 0, fallbackFx = DEFAULT_BANNER_FOCAL_X, fallbackFy = DEFAULT_BANNER_FOCAL_Y) {
  if (!raw || typeof raw !== 'object') return null;
  const fileId = normalizeWallpaperFileId(raw.fileId);
  if (!fileId) return null;
  const rawId = String(raw.id || '').trim().toLowerCase();
  const id = /^bn_[a-z0-9]{4,16}$/.test(rawId)
    ? rawId
    : `bn_${Array.from(fileId.slice(-8))
        .map((c) => c.charCodeAt(0).toString(16))
        .join('')
        .slice(0, 10)}`;
  const width = normalizeBannerDim(raw.width);
  const height = normalizeBannerDim(raw.height);
  const fx = clampBannerFocal(raw.fx, fallbackFx);
  const fy = clampBannerFocal(raw.fy, fallbackFy);
  const updatedAt =
    Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
      ? Math.trunc(Number(raw.updatedAt))
      : fallbackTs || 1;
  return { id, fileId, width, height, fx, fy, updatedAt };
}

function normalizeBannerFilesList(
  rawFiles,
  fallbackFileId = '',
  fallbackUpdatedAt = 0,
  fallbackFx = DEFAULT_BANNER_FOCAL_X,
  fallbackFy = DEFAULT_BANNER_FOCAL_Y
) {
  const out = [];
  const seenFileIds = new Set();
  const seenIds = new Set();
  const push = (item) => {
    const clean = normalizeBannerFileItem(item, fallbackUpdatedAt, fallbackFx, fallbackFy);
    if (!clean || seenFileIds.has(clean.fileId)) return;
    let id = clean.id;
    let suffix = 1;
    while (seenIds.has(id)) {
      id = `${clean.id.slice(0, 14)}${suffix}`;
      suffix += 1;
    }
    seenFileIds.add(clean.fileId);
    seenIds.add(id);
    out.push({ ...clean, id });
  };
  if (Array.isArray(rawFiles)) {
    for (const item of rawFiles) {
      push(item);
      if (out.length >= MAX_BANNER_FILES) break;
    }
  }
  if (out.length === 0 && fallbackFileId) {
    push({
      id: 'bn_primary',
      fileId: fallbackFileId,
      fx: fallbackFx,
      fy: fallbackFy,
      updatedAt: fallbackUpdatedAt || 1,
    });
  }
  return out.slice(0, MAX_BANNER_FILES);
}

export function normalizeBanner(base, override, options = {}) {
  const allowServerFile = Boolean(options?.allowServerFile);
  const srcBase = base && typeof base === 'object' ? base : DEFAULT_BANNER;

  const baseFileId = normalizeWallpaperFileId(srcBase.fileId);
  const baseUpdatedAt =
    Number.isFinite(Number(srcBase.updatedAt)) && Number(srcBase.updatedAt) > 0
      ? Math.trunc(Number(srcBase.updatedAt))
      : 0;
  const baseFx = clampBannerFocal(srcBase.fx, DEFAULT_BANNER_FOCAL_X);
  const baseFy = clampBannerFocal(srcBase.fy, DEFAULT_BANNER_FOCAL_Y);
  const baseFiles = normalizeBannerFilesList(srcBase.files, baseFileId, baseUpdatedAt, baseFx, baseFy);
  const effectiveBaseFileId = baseFiles[0]?.fileId || '';
  const baseUrl = normalizeBannerUrl(srcBase.url);
  const baseModeRaw = String(srcBase.mode || 'off').trim().toLowerCase();
  const baseMode = BANNER_MODES.includes(baseModeRaw) ? baseModeRaw : 'off';
  const baseRatio = normalizeBannerNaturalRatio(srcBase.ratio);

  if (!override || typeof override !== 'object') {
    const safeMode = baseMode === 'telegram' && baseFiles.length === 0 ? 'off' : baseMode;
    return {
      mode: safeMode,
      url: baseUrl,
      fileId: effectiveBaseFileId,
      files: baseFiles,
      fx: baseFx,
      fy: baseFy,
      ratio: baseRatio,
      updatedAt: baseUpdatedAt,
    };
  }

  // Guard against stale Settings overwriting (or clearing!) a newer `/setbanner` upload sent while Settings was open
  const hasBaseStamp =
    !allowServerFile &&
    override.baseUpdatedAt !== undefined &&
    override.baseUpdatedAt !== null &&
    Number.isFinite(Number(override.baseUpdatedAt));
  const serverHasNewerUpload = hasBaseStamp && baseUpdatedAt > Number(override.baseUpdatedAt);

  const clearFile = Boolean(override.clearFile) && !serverHasNewerUpload;
  let files = baseFiles.map((f) => ({ ...f }));
  let updatedAt = baseUpdatedAt;

  if (clearFile) {
    files = [];
    updatedAt = Date.now();
  } else if (allowServerFile && (override.files !== undefined || override.fileId !== undefined)) {
    const incomingFx = clampBannerFocal(override.fx, DEFAULT_BANNER_FOCAL_X);
    const incomingFy = clampBannerFocal(override.fy, DEFAULT_BANNER_FOCAL_Y);
    files =
      override.files !== undefined
        ? normalizeBannerFilesList(override.files, '', Number(override.updatedAt) || baseUpdatedAt, incomingFx, incomingFy)
        : normalizeBannerFilesList(
            [],
            normalizeWallpaperFileId(override.fileId),
            Number(override.updatedAt) || baseUpdatedAt,
            incomingFx,
            incomingFy
          );
    if (Number.isFinite(Number(override.updatedAt)) && Number(override.updatedAt) > 0) {
      updatedAt = Math.trunc(Number(override.updatedAt));
    }
  }

  const fileId = files[0]?.fileId || '';
  const rawMode = serverHasNewerUpload
    ? baseMode
    : override.mode !== undefined
      ? String(override.mode || 'off').trim().toLowerCase()
      : baseMode;
  let mode = BANNER_MODES.includes(rawMode) ? rawMode : baseMode;
  if (mode === 'telegram' && files.length === 0) {
    mode = 'off';
  }

  const url = override.url !== undefined ? normalizeBannerUrl(override.url) : baseUrl;
  const fx = serverHasNewerUpload
    ? baseFx
    : override.fx !== undefined
      ? clampBannerFocal(override.fx, baseFx)
      : allowServerFile && files[0]
        ? files[0].fx
        : baseFx;
  const fy = serverHasNewerUpload
    ? baseFy
    : override.fy !== undefined
      ? clampBannerFocal(override.fy, baseFy)
      : allowServerFile && files[0]
        ? files[0].fy
        : baseFy;

  if (!serverHasNewerUpload && files.length > 0 && (override.fx !== undefined || override.fy !== undefined)) {
    files[0] = { ...files[0], fx, fy };
  }

  let ratio = baseRatio;
  if (override.ratio !== undefined) {
    ratio = normalizeBannerNaturalRatio(override.ratio);
  } else if (override.url !== undefined && url !== baseUrl) {
    ratio = 0;
  }

  return {
    mode,
    url,
    fileId,
    files,
    fx,
    fy,
    ratio,
    updatedAt,
  };
}

export const DEFAULT_COMMENT = {
  enabled: false,
  name: '', // empty => falls back to profile displayName
  replyName: '', // empty => same as top comment name (self-reply comedy)
  meta: '3小时前 日本',
  replyMeta: '', // empty => same as top comment meta
  showAuthorTag: false,
  top: { text: '你在学术界对我毫无威胁', likes: 530 },
  reply: { text: '但在教育界能让我身败名裂', likes: 596 },
};

const COMMENT_ZERO_WIDTH_RE = /[\u0000-\u001F\u007F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

function cleanCommentText(raw, maxLen) {
  return String(raw ?? '')
    .replace(COMMENT_ZERO_WIDTH_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clampCommentLikes(raw, fallback = 0) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), 0), 9999999);
}

export function normalizeComment(base, override) {
  const srcBase = base && typeof base === 'object' ? base : DEFAULT_COMMENT;
  const baseTop = srcBase.top && typeof srcBase.top === 'object' ? srcBase.top : DEFAULT_COMMENT.top;
  const baseReply = srcBase.reply && typeof srcBase.reply === 'object' ? srcBase.reply : DEFAULT_COMMENT.reply;

  const baseNorm = {
    enabled: Boolean(srcBase.enabled),
    name: cleanCommentText(srcBase.name ?? DEFAULT_COMMENT.name, 32),
    replyName: cleanCommentText(srcBase.replyName ?? DEFAULT_COMMENT.replyName, 32),
    meta: cleanCommentText(srcBase.meta !== undefined ? srcBase.meta : DEFAULT_COMMENT.meta, 28),
    replyMeta: cleanCommentText(srcBase.replyMeta ?? DEFAULT_COMMENT.replyMeta, 28),
    showAuthorTag: Boolean(srcBase.showAuthorTag),
    top: {
      text: cleanCommentText(baseTop.text !== undefined ? baseTop.text : DEFAULT_COMMENT.top.text, 120),
      likes: clampCommentLikes(baseTop.likes, DEFAULT_COMMENT.top.likes),
    },
    reply: {
      text: cleanCommentText(baseReply.text !== undefined ? baseReply.text : DEFAULT_COMMENT.reply.text, 120),
      likes: clampCommentLikes(baseReply.likes, DEFAULT_COMMENT.reply.likes),
    },
  };

  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return baseNorm;
  }

  const ovTop = override.top && typeof override.top === 'object' ? override.top : {};
  const ovReply = override.reply && typeof override.reply === 'object' ? override.reply : {};

  return {
    enabled: override.enabled !== undefined ? Boolean(override.enabled) : baseNorm.enabled,
    name: override.name !== undefined ? cleanCommentText(override.name, 32) : baseNorm.name,
    replyName: override.replyName !== undefined ? cleanCommentText(override.replyName, 32) : baseNorm.replyName,
    meta: override.meta !== undefined ? cleanCommentText(override.meta, 28) : baseNorm.meta,
    replyMeta: override.replyMeta !== undefined ? cleanCommentText(override.replyMeta, 28) : baseNorm.replyMeta,
    showAuthorTag:
      override.showAuthorTag !== undefined ? Boolean(override.showAuthorTag) : baseNorm.showAuthorTag,
    top: {
      text: ovTop.text !== undefined ? cleanCommentText(ovTop.text, 120) : baseNorm.top.text,
      likes: ovTop.likes !== undefined ? clampCommentLikes(ovTop.likes, baseNorm.top.likes) : baseNorm.top.likes,
    },
    reply: {
      text: ovReply.text !== undefined ? cleanCommentText(ovReply.text, 120) : baseNorm.reply.text,
      likes:
        ovReply.likes !== undefined ? clampCommentLikes(ovReply.likes, baseNorm.reply.likes) : baseNorm.reply.likes,
    },
  };
}

export const DEFAULT_NAV_ORDER = ['profile', 'sites', 'probe', 'visitors', 'leaderboard'];

export function normalizeNavOrder(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const id = String(item || '').trim();
    if (DEFAULT_NAV_ORDER.includes(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of DEFAULT_NAV_ORDER) {
    if (!seen.has(id)) {
      result.push(id);
    }
  }
  return result;
}

export const DEFAULT_CONFIG = {
  profile: {
    displayName: 'RosePanel',
    handle: '@your_bot',
    tagline: '欢迎来到我的个人面板，这里汇集了我的个人小站与节点探针。',
    statusText: '在线营业中',
    statusTone: 'online', // online | busy | away
    statusSticker: '', // optional built-in animated status sticker ID (works for non-Premium TG users)
    avatarMode: 'bot', // bot | owner | custom
    avatarUrl: '',
    ownerTag: '个人名片',
    badgeTitle: '',
    joinedText: '',
    // Bumped when legacy default card labels are cleaned up; see loadPanelConfig
    labelsRev: PROFILE_LABELS_REV,
    notice: '',
    tags: '',
    showVisitCounter: false, // 是否在名片上公开显示本月访客数，默认不公开
    showPoweredBy: true, // 名片底部是否显示「Made with RosePanel · 想要同款？」，默认显示
    noteTitle: '来信礼仪',
    noteLines:
      '初次私聊请直接说明来意，不用只发「在吗」\n欢迎技术交流、友链与合作，谢绝广告推销\n看到消息后会尽快回复，请稍作等待 🌙',
    emblem: { ...DEFAULT_EMBLEM },
    splash: { ...DEFAULT_SPLASH },
    socialsRev: SOCIALS_CLEANUP_REV,
    socials: [
      { id: 'github', label: 'GitHub', value: 'github.com/mango0114', url: 'https://github.com/mango0114', icon: 'github' },
    ],
  },
  sites: [
    {
      id: 'site-blog',
      name: '个人博客',
      url: 'https://example.com',
      description: '记录技术笔记、折腾日志与生活随想',
      category: '博客',
      icon: '✍️',
      badge: '主站',
      visibility: 'public',
    },
    {
      id: 'site-nav',
      name: '个人导航站',
      url: 'https://nav.example.com',
      description: '常用服务、自托管应用与精选书签入口',
      category: '导航',
      icon: '🧭',
      badge: '直达',
      visibility: 'public',
    },
  ],
  probe: {
    provider: 'komari', // komari | nezha | nodeget | json
    url: '',
    publicUrl: '',
    apiKey: '',
    title: '节点探针',
    cacheTtlSeconds: 15,
    demoMode: false,
    visibility: 'public', // public | private
    billingVisibility: 'admin', // admin | public (price, expiry & remaining value default to owner-only)
    alerts: structuredClone(DEFAULT_PROBE_ALERTS),
  },
  quota: structuredClone(DEFAULT_QUOTA_CONFIG),
  community: {
    enableCheckin: false, // 个人名片模式默认关闭；群社区部署时可一键开启
    showBadges: true, // 是否在票根页展示成就徽章墙，可单独隐藏
    timezoneOffsetHours: 8, // UTC+8 Asia/Shanghai
    dailyMinPoints: 10,
    dailyMaxPoints: 25,
    streakStepBonus: 2,
    streakMaxBonus: 20,
    milestone7Bonus: 30,
    milestone30Bonus: 120,
    currencyName: '积分',
    groupTitle: '群友票根',
  },
  pmBot: {
    enableVerification: true,
    verificationMode: 'emoji', // emoji | sticker_quiz | quiz | curve_drag | image_code | turnstile | off
    maxVerifyFailures: 2,
    cooldownMinutes: 10,
    enableCasCheck: true,
    smartEscalation: true,
    blockUnverifiedMedia: true,
    enableHoneypot: true,
    honeypotAction: 'cooldown', // cooldown | ban (default cooldown prevents permanent lockout on human misclick)
    blockedKeywords: '',
    stickerChallenges: [],
    welcomeText: '你好呀 🌸 这里是我的私聊助手。\n点击下方「开始」完成简单人机验证后，即可直接发消息联系我。',
    welcomeImageUrl: '',
    syncBotDescription: true,
    showChatMenuButton: true,
    enableStartWelcome: true,
    showPanelButtonInWelcome: true,
    autoReplyEnabled: false,
    autoReplyText: '已收到您的消息 🌸 看到后会第一时间回复，请稍等片刻～',
    autoReplyCooldownMinutes: 30,
    statusAutoReplyEnabled: false,
    statusAutoReplyText: '',
    keywordReplies: [],
    verifiedDays: 30,
    chatRetentionDays: 0, // 0 = 永久 | 365 = 1 年 | 180 = 6 个月（仅绑定 D1 时生效）
    showVisitorAvatarInCard: false,
    probation: structuredClone(DEFAULT_PROBATION),
    smartFilter: structuredClone(DEFAULT_SMART_FILTER),
  },
  updater: {
    forkRepo: '', // e.g. "yourname/rose-panel-bot"
    branch: 'main',
    githubToken: '', // optional single-repo Fine-grained PAT for in-app 1-click fork sync
  },
  music: structuredClone(DEFAULT_MUSIC),
  ui: {
    navOrder: [...DEFAULT_NAV_ORDER],
    language: DEFAULT_LANGUAGE, // auto | zh | en
    themePreset: DEFAULT_THEME_PRESET, // rose | ocean | matcha | lavender | mono
    dockStyle: DEFAULT_DOCK_STYLE, // solid | glass
    petSpecies: DEFAULT_PET_SPECIES, // off (default) | bunny | cat | shiba | ghost
    petWidget: DEFAULT_PET_WIDGET, // auto | player | pet | off
    petTabs: [...DEFAULT_PET_TABS], // profile | sites | probe | visitors
    petGreeting: '',
    wallpaper: structuredClone(DEFAULT_WALLPAPER),
    banner: structuredClone(DEFAULT_BANNER),
    comment: structuredClone(DEFAULT_COMMENT),
  },
};

const CONFIG_KV_KEY = 'config:panel';
export const SUPERGROUP_KV_KEY = 'config:supergroup_id';

export async function resolveSupergroupId(env) {
  if (env?.TOPIC_MAP) {
    try {
      const bound = await env.TOPIC_MAP.get(SUPERGROUP_KV_KEY);
      if (bound && /^-?\d+$/.test(String(bound).trim())) {
        return String(bound).trim();
      }
    } catch {
      // Ignore KV read failures
    }
  }
  return String(env?.SUPERGROUP_ID || '').trim();
}

export async function saveBoundSupergroupId(env, chatId) {
  if (!env?.TOPIC_MAP) return;
  await env.TOPIC_MAP.put(SUPERGROUP_KV_KEY, String(chatId));
}

export async function clearBoundSupergroupId(env) {
  if (!env?.TOPIC_MAP) return;
  await env.TOPIC_MAP.delete(SUPERGROUP_KV_KEY);
}

export async function safeGetJSON(kv, key, fallback = null, readOptions = undefined) {
  if (!kv) return fallback;
  try {
    const val = await kv.get(key, { ...(readOptions || {}), type: 'json' });
    return val === null || val === undefined ? fallback : val;
  } catch {
    return fallback;
  }
}

export async function safePutJSON(kv, key, value, options = undefined) {
  if (!kv) return;
  await kv.put(key, JSON.stringify(value), options);
}

export function normalizeKeywordRule(rule = {}, idx = 0) {
  return {
    id: String(rule.id || `kr-${Date.now()}-${idx}`).slice(0, 64),
    keywords: String(rule.keywords || '').trim().slice(0, 300),
    matchMode: rule.matchMode === 'exact' ? 'exact' : 'contains',
    reply: String(rule.reply || '').trim().slice(0, 2000),
    forwardToAdmin: rule.forwardToAdmin !== false,
    enabled: rule.enabled !== false,
  };
}

export function hasValidKeywords(keywords = '') {
  return String(keywords || '')
    .split(/[,，\n|]/)
    .some((k) => k.trim().length > 0);
}

export function normalizeSite(site = {}, idx = 0) {
  return {
    id: String(site.id || `site-${Date.now()}-${idx}`),
    name: String(site.name || '未命名站点'),
    url: String(site.url || ''),
    description: String(site.description || ''),
    category: String(site.category || '常用'),
    icon: String(site.icon || '🌐'),
    badge: String(site.badge || ''),
    visibility: site.visibility === 'private' ? 'private' : 'public',
  };
}

export function normalizeEmblem(baseEmblem = DEFAULT_EMBLEM, override = null) {
  const merged = {
    ...DEFAULT_EMBLEM,
    ...(baseEmblem || {}),
    ...(override || {}),
  };
  if (!['builtin', 'tg_sticker', 'url'].includes(merged.type)) {
    merged.type = 'builtin';
  }
  if (!['webp', 'webm', 'tgs'].includes(merged.format)) {
    merged.format = 'webp';
  }
  merged.savedStickers = Array.isArray(merged.savedStickers) ? merged.savedStickers.slice(0, 30) : [];
  return merged;
}

export function normalizeSplash(baseSplash = DEFAULT_SPLASH, override = null) {
  const merged = {
    ...DEFAULT_SPLASH,
    ...(baseSplash || {}),
    ...(override || {}),
  };
  if (!['emblem', 'emoji', 'skeleton'].includes(merged.style)) {
    merged.style = 'emblem';
  }
  merged.text = String(merged.text || '').trim().slice(0, 48) || DEFAULT_SPLASH.text;
  merged.emoji = String(merged.emoji || '').trim().slice(0, 8) || DEFAULT_SPLASH.emoji;
  return merged;
}

export const PROBE_PROVIDER_IDS = ['komari', 'nezha', 'nodeget', 'json'];
export const ALERT_INTERVAL_OPTIONS = [5, 10, 15, 30];
export const CHAT_RETENTION_DAYS_OPTIONS = [0, 180, 365];
const AVATAR_MODES = ['bot', 'owner', 'custom'];

export function normalizeChatRetentionDays(raw) {
  const n = Number(raw);
  return CHAT_RETENTION_DAYS_OPTIONS.includes(n) ? n : 0;
}

function clampInt(val, min, max, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.round(n), min), max);
}

function clampAlertThreshold(val, fallback = 90) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded <= 0) return 0; // 0 disables monitoring for this metric
  return Math.min(Math.max(rounded, 50), 100);
}

export function normalizeProbeAlerts(baseAlerts = DEFAULT_PROBE_ALERTS, override = null) {
  const base = baseAlerts && typeof baseAlerts === 'object' ? baseAlerts : DEFAULT_PROBE_ALERTS;
  const ov = override && typeof override === 'object' ? override : {};
  const rawInterval = Number(ov.intervalMinutes ?? base.intervalMinutes ?? DEFAULT_PROBE_ALERTS.intervalMinutes);
  const intervalMinutes = ALERT_INTERVAL_OPTIONS.includes(rawInterval)
    ? rawInterval
    : DEFAULT_PROBE_ALERTS.intervalMinutes;
  const rawMuted = Array.isArray(ov.mutedNodes)
    ? ov.mutedNodes
    : Array.isArray(base.mutedNodes)
      ? base.mutedNodes
      : [];
  const mutedNodes = Array.from(
    new Set(
      rawMuted
        .map((id) => String(id ?? '').trim().slice(0, 128))
        .filter(Boolean)
    )
  ).slice(0, 200);

  const baseRes =
    base.resource && typeof base.resource === 'object' ? base.resource : DEFAULT_PROBE_ALERTS.resource;
  const ovRes = ov.resource && typeof ov.resource === 'object' ? ov.resource : {};

  return {
    enabled: Boolean(ov.enabled ?? base.enabled ?? false),
    intervalMinutes,
    confirmChecks: clampInt(ov.confirmChecks ?? base.confirmChecks, 1, 5, DEFAULT_PROBE_ALERTS.confirmChecks),
    notifyRecovery: (ov.notifyRecovery ?? base.notifyRecovery) !== false,
    mutedNodes,
    resource: {
      enabled: Boolean(ovRes.enabled ?? baseRes.enabled ?? false),
      cpu: clampAlertThreshold(ovRes.cpu ?? baseRes.cpu, DEFAULT_PROBE_ALERTS.resource.cpu),
      ram: clampAlertThreshold(ovRes.ram ?? baseRes.ram, DEFAULT_PROBE_ALERTS.resource.ram),
      disk: clampAlertThreshold(ovRes.disk ?? baseRes.disk, DEFAULT_PROBE_ALERTS.resource.disk),
      sustainChecks: clampInt(
        ovRes.sustainChecks ?? baseRes.sustainChecks,
        1,
        10,
        DEFAULT_PROBE_ALERTS.resource.sustainChecks
      ),
    },
  };
}

function normalizeAllowDomain(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^https?:\/\//, '');
  s = s.replace(/[/?#].*$/, '');
  s = s.replace(/:\d+$/, '');
  s = s.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(s)) {
    return '';
  }
  return s.slice(0, 128);
}

export function normalizeProbation(baseProbation = DEFAULT_PROBATION, override = null) {
  const base = baseProbation && typeof baseProbation === 'object' ? baseProbation : DEFAULT_PROBATION;
  const ov = override && typeof override === 'object' ? override : {};
  const rawDomains =
    ov.allowDomains !== undefined
      ? ov.allowDomains
      : base.allowDomains !== undefined
        ? base.allowDomains
        : DEFAULT_PROBATION.allowDomains;
  const domainList = Array.isArray(rawDomains)
    ? rawDomains
    : typeof rawDomains === 'string'
      ? rawDomains.split(/[\r\n,，;；]+/)
      : [];
  const allowDomains = Array.from(new Set(domainList.map(normalizeAllowDomain).filter(Boolean))).slice(0, 50);

  return {
    enabled: (ov.enabled ?? base.enabled) !== false,
    maxMessages: clampInt(ov.maxMessages ?? base.maxMessages, 1, 20, DEFAULT_PROBATION.maxMessages),
    hours: clampInt(ov.hours ?? base.hours, 1, 168, DEFAULT_PROBATION.hours),
    allowDomains,
    notifyInChat: Boolean(ov.notifyInChat ?? base.notifyInChat ?? DEFAULT_PROBATION.notifyInChat),
  };
}

export function normalizeSmartFilter(baseFilter = DEFAULT_SMART_FILTER, override = null) {
  const base = baseFilter && typeof baseFilter === 'object' ? baseFilter : DEFAULT_SMART_FILTER;
  const ov = override && typeof override === 'object' ? override : {};
  return {
    enabled: (ov.enabled ?? base.enabled) !== false,
    blockFirstLink: (ov.blockFirstLink ?? base.blockFirstLink) !== false,
    aiLearning: (ov.aiLearning ?? base.aiLearning) !== false,
  };
}

export function normalizeMusicSourceUrl(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  const match = s.match(/^https:\/\/t\.me\/([A-Za-z0-9_]{3,64})\/([1-9]\d{0,12})$/);
  if (!match) return '';
  return `https://t.me/${match[1]}/${match[2]}`;
}

export function normalizeMusicTrack(track = {}) {
  if (!track || typeof track !== 'object') return null;
  const id = String(track.id || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{4,24}$/.test(id)) return null;
  const fileId = String(track.fileId || '').trim().slice(0, 256);
  if (!fileId) return null;
  const fileUniqueId = String(track.fileUniqueId || '').trim().slice(0, 128);
  const title = String(track.title || '').trim().slice(0, 80) || '未命名音频';
  const performer = String(track.performer || '').trim().slice(0, 60);
  const rawDuration = Number(track.duration);
  const duration =
    Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(Math.round(rawDuration), 86400) : 0;
  const sourceUrl = normalizeMusicSourceUrl(track.sourceUrl);
  const sourceTitle = sourceUrl ? String(track.sourceTitle || '').trim().slice(0, 60) : '';
  const rawAddedAt = Number(track.addedAt);
  const addedAt = Number.isFinite(rawAddedAt) && rawAddedAt > 0 ? Math.trunc(rawAddedAt) : Date.now();
  return {
    id,
    fileId,
    fileUniqueId,
    title,
    performer,
    duration,
    sourceUrl,
    sourceTitle,
    addedAt,
  };
}

export function normalizeMusic(baseMusic = DEFAULT_MUSIC, override = null) {
  const base = baseMusic && typeof baseMusic === 'object' ? baseMusic : DEFAULT_MUSIC;
  const ov = override && typeof override === 'object' ? override : {};
  const enabled = (ov.enabled ?? base.enabled) !== false;
  const rawTitle = ov.title !== undefined ? ov.title : base.title;
  const title = String(rawTitle ?? '').trim().slice(0, 24) || DEFAULT_MUSIC.title;
  const rawTracks = Array.isArray(ov.tracks)
    ? ov.tracks
    : Array.isArray(base.tracks)
      ? base.tracks
      : [];
  const seen = new Set();
  const tracks = [];
  for (const item of rawTracks) {
    const normalized = normalizeMusicTrack(item);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    tracks.push(normalized);
    if (tracks.length >= MAX_MUSIC_TRACKS) break;
  }
  return { enabled, title, tracks };
}

function stripPublicTrackFields(track) {
  return {
    id: track.id,
    title: track.title,
    performer: track.performer,
    duration: track.duration,
    sourceUrl: track.sourceUrl,
    sourceTitle: track.sourceTitle,
    addedAt: track.addedAt,
  };
}

function resolveAvatarMode(rawMode, avatarUrl) {
  if (AVATAR_MODES.includes(rawMode)) return rawMode;
  return String(avatarUrl || '').trim() ? 'custom' : 'bot';
}

export function mergeConfig(base, override) {
  if (!override || typeof override !== 'object') {
    const cloned = structuredClone(base);
    cloned.sites = cloned.sites.map(normalizeSite);
    cloned.profile.emblem = normalizeEmblem(cloned.profile.emblem);
    cloned.profile.splash = normalizeSplash(cloned.profile.splash);
    cloned.profile.avatarMode = resolveAvatarMode(cloned.profile.avatarMode, cloned.profile.avatarUrl);
    cloned.profile.statusTone = normalizeStatusTone(cloned.profile.statusTone);
    cloned.profile.statusSticker = normalizeStatusSticker(cloned.profile.statusSticker);
    cloned.profile.showVisitCounter = Boolean(cloned.profile.showVisitCounter);
    cloned.profile.showPoweredBy =
      cloned.profile.showPoweredBy === undefined ? true : Boolean(cloned.profile.showPoweredBy);
    cloned.probe.visibility = cloned.probe.visibility === 'private' ? 'private' : 'public';
    cloned.probe.billingVisibility = cloned.probe.billingVisibility === 'public' ? 'public' : 'admin';
    cloned.probe.provider = PROBE_PROVIDER_IDS.includes(cloned.probe.provider) ? cloned.probe.provider : 'komari';
    cloned.probe.alerts = normalizeProbeAlerts(DEFAULT_PROBE_ALERTS, cloned.probe.alerts);
    cloned.pmBot.chatRetentionDays = normalizeChatRetentionDays(cloned.pmBot?.chatRetentionDays);
    cloned.pmBot.probation = normalizeProbation(DEFAULT_PROBATION, cloned.pmBot?.probation);
    cloned.pmBot.smartFilter = normalizeSmartFilter(DEFAULT_SMART_FILTER, cloned.pmBot?.smartFilter);
    cloned.music = normalizeMusic(DEFAULT_MUSIC, cloned.music);
    cloned.ui = {
      navOrder: normalizeNavOrder(cloned.ui?.navOrder),
      language: normalizeLanguage(cloned.ui?.language),
      themePreset: normalizeThemePreset(cloned.ui?.themePreset),
      dockStyle: normalizeDockStyle(cloned.ui?.dockStyle),
      petSpecies: normalizePetSpecies(cloned.ui?.petSpecies),
      petWidget: normalizePetWidget(cloned.ui?.petWidget),
      petTabs: normalizePetTabs(cloned.ui?.petTabs),
      petGreeting: normalizePetGreeting(cloned.ui?.petGreeting),
      wallpaper: normalizeWallpaper(cloned.ui?.wallpaper),
      banner: normalizeBanner(cloned.ui?.banner),
      comment: normalizeComment(cloned.ui?.comment),
    };
    cloned.siteOrigin = String(cloned.siteOrigin || '').trim();
    return cloned;
  }
  const rawSites = Array.isArray(override.sites) ? override.sites : base.sites;
  const mergedProbe = {
    ...base.probe,
    ...(override.probe || {}),
    alerts: normalizeProbeAlerts(base.probe?.alerts, override.probe?.alerts),
  };
  mergedProbe.visibility = mergedProbe.visibility === 'private' ? 'private' : 'public';
  mergedProbe.billingVisibility = mergedProbe.billingVisibility === 'public' ? 'public' : 'admin';
  mergedProbe.provider = PROBE_PROVIDER_IDS.includes(mergedProbe.provider) ? mergedProbe.provider : 'komari';
  const mergedProfile = {
    ...base.profile,
    ...(override.profile || {}),
    emblem: normalizeEmblem(base.profile?.emblem, override.profile?.emblem),
    splash: normalizeSplash(base.profile?.splash, override.profile?.splash),
    socials: Array.isArray(override.profile?.socials)
      ? override.profile.socials
      : structuredClone(base.profile.socials),
  };
  // Preserve custom mode for existing configs that had avatarUrl set before avatarMode existed
  const explicitMode = override.profile?.avatarMode;
  mergedProfile.avatarMode = resolveAvatarMode(
    explicitMode !== undefined ? explicitMode : base.profile?.avatarMode && !override.profile?.avatarUrl ? base.profile.avatarMode : undefined,
    mergedProfile.avatarUrl
  );
  mergedProfile.statusTone = normalizeStatusTone(
    override.profile?.statusTone ?? base.profile?.statusTone
  );
  mergedProfile.statusSticker = normalizeStatusSticker(
    override.profile?.statusSticker ?? base.profile?.statusSticker
  );
  mergedProfile.showVisitCounter = Boolean(
    override.profile?.showVisitCounter ?? base.profile?.showVisitCounter ?? false
  );
  const rawShowPoweredBy =
    override.profile?.showPoweredBy !== undefined
      ? override.profile.showPoweredBy
      : base.profile?.showPoweredBy;
  mergedProfile.showPoweredBy = rawShowPoweredBy === undefined ? true : Boolean(rawShowPoweredBy);
  return {
    profile: mergedProfile,
    sites: rawSites.map(normalizeSite),
    probe: mergedProbe,
    community: {
      ...base.community,
      ...(override.community || {}),
    },
    pmBot: {
      ...base.pmBot,
      ...(override.pmBot || {}),
      honeypotAction:
        (override.pmBot?.honeypotAction ?? base.pmBot?.honeypotAction) === 'ban' ? 'ban' : 'cooldown',
      syncBotDescription:
        (override.pmBot?.syncBotDescription ?? base.pmBot?.syncBotDescription) !== false,
      showChatMenuButton:
        (override.pmBot?.showChatMenuButton ?? base.pmBot?.showChatMenuButton) !== false,
      enableStartWelcome:
        (override.pmBot?.enableStartWelcome ?? base.pmBot?.enableStartWelcome) !== false,
      showPanelButtonInWelcome:
        (override.pmBot?.showPanelButtonInWelcome ?? base.pmBot?.showPanelButtonInWelcome) !== false,
      autoReplyEnabled: Boolean(override.pmBot?.autoReplyEnabled ?? base.pmBot?.autoReplyEnabled ?? false),
      autoReplyCooldownMinutes: Math.min(
        Math.max(Number(override.pmBot?.autoReplyCooldownMinutes ?? base.pmBot?.autoReplyCooldownMinutes) || 30, 1),
        1440
      ),
      statusAutoReplyEnabled: Boolean(
        override.pmBot?.statusAutoReplyEnabled ?? base.pmBot?.statusAutoReplyEnabled ?? false
      ),
      statusAutoReplyText: String(
        override.pmBot?.statusAutoReplyText ?? base.pmBot?.statusAutoReplyText ?? ''
      )
        .trim()
        .slice(0, 2000),
      keywordReplies: Array.isArray(override.pmBot?.keywordReplies)
        ? override.pmBot.keywordReplies.map(normalizeKeywordRule).slice(0, 50)
        : Array.isArray(base.pmBot?.keywordReplies)
          ? base.pmBot.keywordReplies.map(normalizeKeywordRule).slice(0, 50)
          : [],
      showVisitorAvatarInCard: Boolean(
        override.pmBot?.showVisitorAvatarInCard ?? base.pmBot?.showVisitorAvatarInCard ?? false
      ),
      chatRetentionDays: normalizeChatRetentionDays(
        override.pmBot?.chatRetentionDays ?? base.pmBot?.chatRetentionDays
      ),
      probation: normalizeProbation(base.pmBot?.probation, override.pmBot?.probation),
      smartFilter: normalizeSmartFilter(base.pmBot?.smartFilter, override.pmBot?.smartFilter),
    },
    updater: {
      ...base.updater,
      ...(override.updater || {}),
    },
    quota: normalizeQuotaConfig(override.quota !== undefined ? override.quota : base.quota),
    music: normalizeMusic(base.music, override.music),
    ui: {
      navOrder: normalizeNavOrder(override.ui?.navOrder ?? base.ui?.navOrder),
      language: normalizeLanguage(override.ui?.language ?? base.ui?.language),
      themePreset: normalizeThemePreset(override.ui?.themePreset ?? base.ui?.themePreset),
      dockStyle: normalizeDockStyle(override.ui?.dockStyle ?? base.ui?.dockStyle),
      petSpecies: normalizePetSpecies(override.ui?.petSpecies ?? base.ui?.petSpecies),
      petWidget: normalizePetWidget(override.ui?.petWidget ?? base.ui?.petWidget),
      petTabs: normalizePetTabs(override.ui?.petTabs ?? base.ui?.petTabs),
      petGreeting: normalizePetGreeting(override.ui?.petGreeting ?? base.ui?.petGreeting),
      wallpaper: normalizeWallpaper(base.ui?.wallpaper, override.ui?.wallpaper, { allowServerFile: true }),
      banner: normalizeBanner(base.ui?.banner, override.ui?.banner, { allowServerFile: true }),
      comment: normalizeComment(base.ui?.comment, override.ui?.comment),
    },
    botUsername: String(override.botUsername ?? base.botUsername ?? '')
      .trim()
      .replace(/^@/, ''),
    siteOrigin: String(override.siteOrigin ?? base.siteOrigin ?? '')
      .trim()
      .replace(/\/+$/, ''),
  };
}

export async function loadPanelConfig(env) {
  const saved = await safeGetJSON(env.TOPIC_MAP, CONFIG_KV_KEY, null);
  const merged = mergeConfig(DEFAULT_CONFIG, saved);

  // One-time cleanup of legacy default card labels for configs saved before labelsRev 2
  if (saved && !(Number(saved.profile?.labelsRev) >= PROFILE_LABELS_REV)) {
    for (const [field, legacyValues] of Object.entries(LEGACY_DEFAULT_LABELS)) {
      if (legacyValues.includes(String(merged.profile[field] ?? '').trim())) {
        merged.profile[field] = '';
      }
    }
  }
  merged.profile.labelsRev = PROFILE_LABELS_REV;

  // One-time cleanup of legacy non-clickable "直接发送消息即可联系我" duplicate social row
  if (saved && !(Number(saved.profile?.socialsRev) >= SOCIALS_CLEANUP_REV) && Array.isArray(merged.profile.socials)) {
    merged.profile.socials = merged.profile.socials.filter((item) => !isLegacyDefaultTgSocial(item));
  }
  merged.profile.socialsRev = SOCIALS_CLEANUP_REV;

  // Environment variable fallbacks when KV fields are unset
  const fallbackBotUname = String(env.BOT_USERNAME || merged.botUsername || '').trim().replace(/^@/, '');
  if ((!saved?.profile?.handle || saved?.profile?.handle === '@your_bot') && fallbackBotUname) {
    merged.profile.handle = `@${fallbackBotUname}`;
  }
  // PROBE_* are the generic names; KOMARI_* are kept for backward compatibility
  const envProbeUrl = env.PROBE_URL || env.KOMARI_URL;
  const envProbeProvider = String(env.PROBE_PROVIDER || '').trim().toLowerCase();
  if (!saved?.probe?.provider && PROBE_PROVIDER_IDS.includes(envProbeProvider)) {
    merged.probe.provider = envProbeProvider;
  }
  if (!merged.probe.url && envProbeUrl) {
    merged.probe.url = envProbeUrl;
  }
  if (!merged.probe.publicUrl && (merged.probe.url || envProbeUrl)) {
    merged.probe.publicUrl = merged.probe.url || envProbeUrl;
  }
  // NOTE: Intentionally do NOT copy env.PROBE_API_KEY / env.KOMARI_API_KEY into merged.probe.apiKey
  // so saving Settings never persists an environment Secret in plaintext inside KV.
  // Runtime fallback is resolved inside komari.js when probe.apiKey is empty.
  if (saved?.community?.enableCheckin === undefined && env.ENABLE_CHECKIN !== undefined) {
    merged.community.enableCheckin = String(env.ENABLE_CHECKIN).toLowerCase() === 'true';
  }
  if (!merged.updater.forkRepo && env.UPDATE_FORK_REPO) {
    merged.updater.forkRepo = String(env.UPDATE_FORK_REPO).trim();
  }
  // NOTE: Intentionally do NOT copy env.GITHUB_UPDATE_TOKEN into merged.updater.githubToken
  // so saving Settings never persists an environment Secret in plaintext inside KV.

  // When D1 is bound, `music_tracks` is the atomic source of truth (seeds once from legacy KV if needed).
  // Fail open to KV tracks if D1 is transiently unavailable.
  if (env?.DB) {
    try {
      const d1Tracks = await loadD1MusicTracks(env, merged.music.tracks);
      if (Array.isArray(d1Tracks)) {
        merged.music = normalizeMusic(DEFAULT_MUSIC, {
          ...merged.music,
          tracks: d1Tracks,
        });
      }
    } catch {
      // Fall back to KV tracks
    }
  }

  return merged;
}

function hydrateIncomingMusic(currentMusic, incomingMusic) {
  if (!incomingMusic || typeof incomingMusic !== 'object' || !Array.isArray(incomingMusic.tracks)) {
    return { nextMusic: incomingMusic, preserveAfterMs: 0, tracksModified: false };
  }
  const currentTracks = Array.isArray(currentMusic?.tracks) ? currentMusic.tracks : [];
  const existingById = new Map(currentTracks.map((t) => [t.id, t]));
  const rawBaseAt = Number(incomingMusic.baseAt);
  const preserveAfterMs = Number.isFinite(rawBaseAt) && rawBaseAt > 0 ? Math.trunc(rawBaseAt) : 0;

  const clientIds = new Set();
  const hydratedClientTracks = incomingMusic.tracks.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const id = String(item.id || '').trim().toLowerCase();
    if (id) clientIds.add(id);
    if (item.fileId) return item;
    const prev = existingById.get(id);
    if (!prev) return item;
    return {
      ...prev,
      title: item.title !== undefined ? item.title : prev.title,
      performer: item.performer !== undefined ? item.performer : prev.performer,
    };
  });

  // Preserve any songs forwarded AFTER Settings opened (`addedAt > baseAt`) even if client sent an older snapshot.
  const newerTracks =
    preserveAfterMs > 0
      ? currentTracks.filter((t) => !clientIds.has(t.id) && Number(t.addedAt) > preserveAfterMs)
      : [];

  return {
    nextMusic: {
      ...incomingMusic,
      tracks: [...newerTracks, ...hydratedClientTracks],
    },
    preserveAfterMs,
    tracksModified: true,
  };
}

export async function loadWallpaperConfigFast(env) {
  const saved = await safeGetJSON(env?.TOPIC_MAP, CONFIG_KV_KEY, null);
  const wallpaper = normalizeWallpaper(saved?.ui?.wallpaper);
  const probe = saved?.probe || DEFAULT_CONFIG.probe;
  const probeConfigured = Boolean(probe?.url || probe?.demoMode || env?.PROBE_URL || env?.KOMARI_URL);
  const probePublic = probe?.visibility !== 'private' && probeConfigured;
  return {
    ...wallpaper,
    isPrivateScope: wallpaper.scope === 'probe' && !probePublic,
  };
}

export async function loadBannerConfigFast(env) {
  const saved = await safeGetJSON(env?.TOPIC_MAP, CONFIG_KV_KEY, null);
  return normalizeBanner(saved?.ui?.banner);
}

function extractUrlOriginSafe(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
    return new URL(withScheme).origin.toLowerCase();
  } catch {
    return '';
  }
}

export function isSameUrlOrigin(urlA, urlB) {
  const originA = extractUrlOriginSafe(urlA);
  const originB = extractUrlOriginSafe(urlB);
  return Boolean(originA && originB && originA === originB);
}

export async function savePanelConfig(env, nextConfig, options = {}) {
  const runSave = async () => {
    const current = await loadPanelConfig(env);
    let effectiveNext = nextConfig;
    let preserveAfterMs = 0;
    let tracksModified = false;

    if (nextConfig && typeof nextConfig === 'object' && nextConfig.music && typeof nextConfig.music === 'object') {
      const hydrated = hydrateIncomingMusic(current.music, nextConfig.music);
      preserveAfterMs = hydrated.preserveAfterMs;
      tracksModified = hydrated.tracksModified;
      effectiveNext = {
        ...nextConfig,
        music: hydrated.nextMusic,
      };
    }

    const merged = mergeConfig(current, effectiveNext);

    // Preserve stored secrets if admin sent masked placeholder — ONLY when probe origin did not change
    if (nextConfig?.probe?.apiKey === '********') {
      const originChanged =
        Boolean(current.probe.url) &&
        Boolean(merged.probe.url) &&
        !isSameUrlOrigin(current.probe.url, merged.probe.url);
      merged.probe.apiKey = originChanged ? '' : current.probe.apiKey;
    }
    // Sync isolated `quota:keys` KV store (keys NEVER enter `config:panel`)
    if (nextConfig?.quota && typeof nextConfig.quota === 'object' && Array.isArray(nextConfig.quota.items)) {
      await syncQuotaKeysFromIncoming(env, current.quota?.items || [], nextConfig.quota.items);
    }
    merged.quota = normalizeQuotaConfig(merged.quota);
    if (nextConfig?.updater?.githubToken === '********') {
      merged.updater.githubToken = current.updater.githubToken;
    }
    merged.updater.forkRepo = String(merged.updater.forkRepo || '').trim().slice(0, 120);
    merged.updater.branch = String(merged.updater.branch || 'main').trim().slice(0, 64) || 'main';
    merged.updater.githubToken = String(merged.updater.githubToken || '').trim().slice(0, 256);

    merged.profile.labelsRev = PROFILE_LABELS_REV;
    merged.profile.socialsRev = SOCIALS_CLEANUP_REV;
    merged.profile.statusTone = normalizeStatusTone(merged.profile.statusTone);
    merged.profile.statusSticker = normalizeStatusSticker(merged.profile.statusSticker);
    merged.profile.statusText = String(merged.profile.statusText ?? '').trim().slice(0, 48);
    merged.profile.ownerTag = String(merged.profile.ownerTag ?? '').trim().slice(0, 32);
    merged.profile.badgeTitle = String(merged.profile.badgeTitle ?? '').trim().slice(0, 32);
    merged.profile.joinedText = String(merged.profile.joinedText ?? '').trim().slice(0, 48);
    merged.profile.showVisitCounter = Boolean(merged.profile.showVisitCounter);
    merged.profile.showPoweredBy =
      merged.profile.showPoweredBy === undefined ? true : Boolean(merged.profile.showPoweredBy);

    // Clamp numeric settings
    merged.probe.cacheTtlSeconds = Math.min(Math.max(Number(merged.probe.cacheTtlSeconds) || 15, 5), 300);
    merged.probe.billingVisibility = merged.probe.billingVisibility === 'public' ? 'public' : 'admin';
    merged.probe.alerts = normalizeProbeAlerts(DEFAULT_PROBE_ALERTS, merged.probe.alerts);
    const rawSiteOrigin = String(merged.siteOrigin || '').trim().replace(/\/+$/, '');
    merged.siteOrigin = /^https:\/\/[^\s/]+$/i.test(rawSiteOrigin) ? rawSiteOrigin.slice(0, 200) : '';
    merged.community.showBadges = merged.community.showBadges !== false;
    merged.community.dailyMinPoints = Math.min(Math.max(Number(merged.community.dailyMinPoints) || 10, 1), 1000);
    merged.community.dailyMaxPoints = Math.min(
      Math.max(Number(merged.community.dailyMaxPoints) || 25, merged.community.dailyMinPoints),
      2000
    );
    merged.community.streakStepBonus = Math.min(Math.max(Number(merged.community.streakStepBonus) || 0, 0), 100);
    merged.community.streakMaxBonus = Math.min(Math.max(Number(merged.community.streakMaxBonus) || 0, 0), 500);
    if (!['emoji', 'sticker_quiz', 'quiz', 'curve_drag', 'image_code', 'turnstile', 'off'].includes(merged.pmBot.verificationMode)) {
      merged.pmBot.verificationMode = merged.pmBot.enableVerification ? 'emoji' : 'off';
    }
    merged.pmBot.enableVerification = merged.pmBot.verificationMode !== 'off';
    merged.pmBot.maxVerifyFailures = Math.min(Math.max(Number(merged.pmBot.maxVerifyFailures) || 2, 1), 5);
    merged.pmBot.cooldownMinutes = Math.min(Math.max(Number(merged.pmBot.cooldownMinutes) || 10, 1), 1440);
    merged.pmBot.enableCasCheck = merged.pmBot.enableCasCheck !== false;
    merged.pmBot.smartEscalation = merged.pmBot.smartEscalation !== false;
    merged.pmBot.blockUnverifiedMedia = merged.pmBot.blockUnverifiedMedia !== false;
    merged.pmBot.enableHoneypot = merged.pmBot.enableHoneypot !== false;
    merged.pmBot.honeypotAction = merged.pmBot.honeypotAction === 'ban' ? 'ban' : 'cooldown';
    merged.pmBot.verifiedDays = Math.min(Math.max(Number(merged.pmBot.verifiedDays) || 30, 1), 3650);
    merged.pmBot.chatRetentionDays = normalizeChatRetentionDays(merged.pmBot.chatRetentionDays);
    merged.pmBot.syncBotDescription = merged.pmBot.syncBotDescription !== false;
    merged.pmBot.showChatMenuButton = merged.pmBot.showChatMenuButton !== false;
    const rawWelcomeImg = String(merged.pmBot.welcomeImageUrl || '').trim();
    merged.pmBot.welcomeImageUrl = /^https:\/\/\S+/i.test(rawWelcomeImg) ? rawWelcomeImg.slice(0, 500) : '';
    merged.pmBot.enableStartWelcome = merged.pmBot.enableStartWelcome !== false;
    merged.pmBot.showPanelButtonInWelcome = merged.pmBot.showPanelButtonInWelcome !== false;
    merged.pmBot.autoReplyEnabled = Boolean(merged.pmBot.autoReplyEnabled);
    merged.pmBot.autoReplyText = String(merged.pmBot.autoReplyText ?? '').trim().slice(0, 2000);
    merged.pmBot.autoReplyCooldownMinutes = Math.min(
      Math.max(Number(merged.pmBot.autoReplyCooldownMinutes) || 30, 1),
      1440
    );
    merged.pmBot.statusAutoReplyEnabled = Boolean(merged.pmBot.statusAutoReplyEnabled);
    merged.pmBot.statusAutoReplyText = String(merged.pmBot.statusAutoReplyText ?? '').trim().slice(0, 2000);
    merged.pmBot.keywordReplies = Array.isArray(merged.pmBot.keywordReplies)
      ? merged.pmBot.keywordReplies
          .map(normalizeKeywordRule)
          .filter((rule) => hasValidKeywords(rule.keywords) && rule.reply.length > 0)
          .slice(0, 50)
      : [];
    merged.pmBot.showVisitorAvatarInCard = Boolean(merged.pmBot.showVisitorAvatarInCard);
    merged.pmBot.welcomeText = String(merged.pmBot.welcomeText ?? '').slice(0, 2000);
    merged.pmBot.blockedKeywords = String(merged.pmBot.blockedKeywords || '').slice(0, 2000);
    merged.pmBot.stickerChallenges = Array.isArray(merged.pmBot.stickerChallenges)
      ? merged.pmBot.stickerChallenges.filter((item) => item?.fileId && item?.question && item?.answer).slice(0, 40)
      : [];
    merged.pmBot.probation = normalizeProbation(DEFAULT_PROBATION, merged.pmBot.probation);
    merged.pmBot.smartFilter = normalizeSmartFilter(DEFAULT_SMART_FILTER, merged.pmBot.smartFilter);
    merged.music = normalizeMusic(DEFAULT_MUSIC, merged.music);
    merged.ui = {
      navOrder: normalizeNavOrder(merged.ui?.navOrder),
      language: normalizeLanguage(merged.ui?.language),
      themePreset: normalizeThemePreset(merged.ui?.themePreset),
      dockStyle: normalizeDockStyle(merged.ui?.dockStyle),
      petSpecies: normalizePetSpecies(merged.ui?.petSpecies),
      petWidget: normalizePetWidget(merged.ui?.petWidget),
      petTabs: normalizePetTabs(merged.ui?.petTabs),
      petGreeting: normalizePetGreeting(merged.ui?.petGreeting),
      wallpaper: normalizeWallpaper(current.ui?.wallpaper, nextConfig?.ui?.wallpaper, {
        allowServerFile: Boolean(options?.allowServerWallpaper),
      }),
      banner: normalizeBanner(current.ui?.banner, nextConfig?.ui?.banner, {
        allowServerFile: Boolean(options?.allowServerBanner),
      }),
      comment: normalizeComment(current.ui?.comment, nextConfig?.ui?.comment),
    };

    if (env?.DB && tracksModified) {
      const latestD1Tracks = await saveD1MusicTracks(env, merged.music.tracks, { preserveAfterMs });
      if (Array.isArray(latestD1Tracks)) {
        merged.music = normalizeMusic(DEFAULT_MUSIC, {
          ...merged.music,
          tracks: latestD1Tracks,
        });
      }
    }

    await safePutJSON(env.TOPIC_MAP, CONFIG_KV_KEY, merged);
    return merged;
  };

  if (!env?.DB && env?.TOPIC_MAP) {
    return withKvMusicLock(env.TOPIC_MAP, runSave);
  }
  return runSave();
}

/**
 * Concurrency-safe playlist track upsert for zero-command forwarded audio:
 * - D1 mode: single atomic SQLite batch (`ON CONFLICT(file_unique_id)`) — zero cross-isolate loss
 * - KV-only mode: serialized via in-isolate async mutex with fresh KV re-read
 */
export async function upsertMusicTrack(env, extracted, createId) {
  if (env?.DB) {
    const savedKv = await safeGetJSON(env.TOPIC_MAP, CONFIG_KV_KEY, null);
    const legacyTracks = Array.isArray(savedKv?.music?.tracks) ? savedKv.music.tracks : [];
    const res = await upsertD1MusicTrack(env, extracted, createId, legacyTracks);
    return {
      ...res,
      enabled: savedKv?.music?.enabled !== false,
    };
  }

  return withKvMusicLock(env?.TOPIC_MAP, async () => {
    const freshCfg = await loadPanelConfig(env);
    const currentTracks = Array.isArray(freshCfg.music?.tracks) ? [...freshCfg.music.tracks] : [];
    const matchIdx = currentTracks.findIndex(
      (t) =>
        (extracted.fileUniqueId && t.fileUniqueId && t.fileUniqueId === extracted.fileUniqueId) ||
        t.fileId === extracted.fileId
    );

    let track;
    let updatedExisting = false;
    let nextTracks;
    const now = Date.now();

    if (matchIdx >= 0) {
      const prev = currentTracks[matchIdx];
      updatedExisting = true;
      track = {
        ...prev,
        fileId: extracted.fileId,
        fileUniqueId: extracted.fileUniqueId || prev.fileUniqueId,
        title: prev.title && prev.title !== '未命名音频' ? prev.title : extracted.title,
        performer: prev.performer || extracted.performer,
        duration: extracted.duration || prev.duration,
        sourceUrl: extracted.sourceUrl || prev.sourceUrl,
        sourceTitle: extracted.sourceUrl ? extracted.sourceTitle : prev.sourceTitle,
        addedAt: now,
      };
      currentTracks.splice(matchIdx, 1);
      nextTracks = [track, ...currentTracks];
    } else {
      const usedIds = new Set(currentTracks.map((t) => t.id));
      let id = createId();
      while (usedIds.has(id)) {
        id = createId();
      }
      track = {
        id,
        ...extracted,
        addedAt: now,
      };
      nextTracks = [track, ...currentTracks];
    }

    const trimmed = nextTracks.length > MAX_MUSIC_TRACKS;
    const savedTracks = nextTracks.slice(0, MAX_MUSIC_TRACKS);
    const updatedCfg = {
      ...freshCfg,
      music: normalizeMusic(freshCfg.music, { tracks: savedTracks }),
    };
    await safePutJSON(env.TOPIC_MAP, CONFIG_KV_KEY, updatedCfg);
    return {
      track,
      updatedExisting,
      total: updatedCfg.music.tracks.length,
      trimmed,
      enabled: updatedCfg.music.enabled !== false,
    };
  });
}

/**
 * Concurrency-safe playlist track deletion for the `mus:rm:<id>` quick-undo callback.
 */
export async function removeMusicTrack(env, rawTrackId) {
  const trackId = String(rawTrackId || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{4,24}$/.test(trackId)) return null;

  if (env?.DB) {
    const savedKv = await safeGetJSON(env.TOPIC_MAP, CONFIG_KV_KEY, null);
    const legacyTracks = Array.isArray(savedKv?.music?.tracks) ? savedKv.music.tracks : [];
    return removeD1MusicTrack(env, trackId, legacyTracks);
  }

  return withKvMusicLock(env?.TOPIC_MAP, async () => {
    const freshCfg = await loadPanelConfig(env);
    const tracks = Array.isArray(freshCfg.music?.tracks) ? freshCfg.music.tracks : [];
    const target = tracks.find((t) => String(t.id || '').toLowerCase() === trackId);
    if (!target) return null;
    const nextTracks = tracks.filter((t) => String(t.id || '').toLowerCase() !== trackId);
    const updatedCfg = {
      ...freshCfg,
      music: normalizeMusic(freshCfg.music, { tracks: nextTracks }),
    };
    await safePutJSON(env.TOPIC_MAP, CONFIG_KV_KEY, updatedCfg);
    return target;
  });
}

export function resolveShareUrl(config, env = {}, requestOrigin = '') {
  const botUsername =
    String(env?.BOT_USERNAME || '').trim().replace(/^@/, '') ||
    String(config?.botUsername || '').trim().replace(/^@/, '');
  const appShortName = String(env?.APP_SHORT_NAME || '').trim().replace(/^\/+|\/+$/g, '');
  if (botUsername && appShortName) {
    return buildMiniAppDirectLink({ BOT_USERNAME: botUsername, APP_SHORT_NAME: appShortName });
  }
  const cleanOrigin = String(requestOrigin || config?.siteOrigin || '').trim().replace(/\/+$/, '');
  return cleanOrigin ? `${cleanOrigin}/` : '';
}

/**
 * Returns panel configuration tailored to caller privileges.
 * CRITICAL SECURITY: Private sites (`visibility === 'private'`) and saved sticker library
 * are strictly stripped server-side for non-admin visitors.
 */
export function sanitizePublicConfig(config, env, isAdmin = false, requestOrigin = '', visitStats = null) {
  const visibleSites = isAdmin
    ? config.sites
    : config.sites.filter((s) => (s.visibility || 'public') !== 'private');

  const activeEmblem = {
    type: config.profile.emblem?.type || 'builtin',
    variant: config.profile.emblem?.variant || 'owner',
    fileId: config.profile.emblem?.fileId || '',
    format: config.profile.emblem?.format || 'webp',
    url: config.profile.emblem?.url || '',
  };

  const probePrivateHidden = config.probe.visibility === 'private' && !isAdmin;
  const rawMusic = normalizeMusic(DEFAULT_MUSIC, config.music);
  const publicMusic =
    !rawMusic.enabled && !isAdmin
      ? { enabled: false, title: '', tracks: [] }
      : {
          enabled: rawMusic.enabled,
          title: rawMusic.title,
          tracks: rawMusic.tracks.map(stripPublicTrackFields),
        };
  const publicVisitStats =
    config.profile?.showVisitCounter === true
      ? { thisMonth: Math.max(0, Number(visitStats?.thisMonth) || 0) }
      : undefined;

  return {
    profile: {
      ...config.profile,
      showPoweredBy: config.profile?.showPoweredBy === undefined ? true : Boolean(config.profile.showPoweredBy),
      emblem: activeEmblem,
      splash: normalizeSplash(config.profile.splash),
    },
    sites: visibleSites,
    probe: probePrivateHidden
      ? {
          provider: config.probe.provider,
          configured: false,
          publicUrl: '',
          title: '',
          demoMode: false,
          visibility: 'private',
          billingVisibility: 'admin',
        }
      : {
          provider: config.probe.provider,
          configured: Boolean(config.probe.url || config.probe.demoMode),
          publicUrl: config.probe.publicUrl || config.probe.url || '',
          title: config.probe.title,
          demoMode: Boolean(config.probe.demoMode),
          visibility: config.probe.visibility === 'private' ? 'private' : 'public',
          billingVisibility: config.probe.billingVisibility === 'public' ? 'public' : 'admin',
        },
    community: {
      enableCheckin: Boolean(config.community.enableCheckin),
      showBadges: config.community?.showBadges !== false,
      timezoneOffsetHours: Number.isFinite(Number(config.community?.timezoneOffsetHours))
        ? Number(config.community.timezoneOffsetHours)
        : 8,
      currencyName: config.community.currencyName,
      groupTitle: config.community.groupTitle,
      dailyMinPoints: config.community.dailyMinPoints,
      dailyMaxPoints: config.community.dailyMaxPoints,
      streakStepBonus: config.community.streakStepBonus,
      streakMaxBonus: config.community.streakMaxBonus,
      milestone7Bonus: config.community.milestone7Bonus,
      milestone30Bonus: config.community.milestone30Bonus,
    },
    bot: {
      username:
        (env.BOT_USERNAME || '').replace(/^@/, '') ||
        (config.botUsername || '').replace(/^@/, '') ||
        (() => {
          const h = String(config.profile?.handle || '').trim().replace(/^@/, '');
          return h && h !== 'your_bot' && /bot$/i.test(h) ? h : '';
        })(),
      appShortName: env.APP_SHORT_NAME || '',
      pmVerificationRequired: Boolean(
        config.pmBot?.enableVerification !== false && config.pmBot?.verificationMode !== 'off'
      ),
    },
    ui: {
      navOrder: normalizeNavOrder(config.ui?.navOrder),
      language: normalizeLanguage(config.ui?.language),
      themePreset: normalizeThemePreset(config.ui?.themePreset),
      dockStyle: normalizeDockStyle(config.ui?.dockStyle),
      petSpecies: normalizePetSpecies(config.ui?.petSpecies),
      petWidget: normalizePetWidget(config.ui?.petWidget),
      petTabs: normalizePetTabs(config.ui?.petTabs),
      petGreeting: normalizePetGreeting(config.ui?.petGreeting),
      wallpaper: (() => {
        const wp = normalizeWallpaper(config.ui?.wallpaper);
        const probeConfigured = Boolean(config.probe.url || config.probe.demoMode);
        const probeHidden = !isAdmin && (probePrivateHidden || !probeConfigured);
        const srcs =
          wp.mode === 'url'
            ? parseWallpaperUrls(wp.url)
            : wp.mode === 'telegram' && wp.files.length > 0
              ? wp.files.map((f) => `/api/wallpaper?id=${encodeURIComponent(f.id)}&v=${f.updatedAt || wp.updatedAt || 1}`)
              : [];
        const hiddenByScope = wp.scope === 'probe' && probeHidden;
        const visibleSrcs = hiddenByScope ? [] : srcs;
        return {
          enabled: visibleSrcs.length > 0,
          src: visibleSrcs[0] || '',
          srcs: visibleSrcs,
          scope: wp.scope,
          blur: wp.blur,
          veil: wp.veil,
          random: wp.random !== false,
        };
      })(),
      banner: (() => {
        const bn = normalizeBanner(config.ui?.banner);
        const primaryFile = bn.files[0] || null;
        const src =
          bn.mode === 'url'
            ? bn.url
            : bn.mode === 'telegram' && primaryFile
              ? `/api/banner?id=${encodeURIComponent(primaryFile.id)}&v=${primaryFile.updatedAt || bn.updatedAt || 1}`
              : '';
        const width = bn.mode === 'telegram' ? Number(primaryFile?.width || 0) : 0;
        const height = bn.mode === 'telegram' ? Number(primaryFile?.height || 0) : 0;
        const fx = bn.mode === 'telegram' && primaryFile ? primaryFile.fx : bn.fx;
        const fy = bn.mode === 'telegram' && primaryFile ? primaryFile.fy : bn.fy;
        const rawRatio = width > 0 && height > 0 ? width / height : Number(bn.ratio || 0);
        const aspectRatio = clampBannerAspectRatio(rawRatio);
        return {
          enabled: Boolean(src),
          src,
          fx,
          fy,
          aspectRatio,
          ...(width > 0 && height > 0 ? { width, height } : {}),
        };
      })(),
      comment: (() => {
        const cm = normalizeComment(config.ui?.comment);
        const hasBody = Boolean(cm.top.text || cm.reply.text);
        if (!cm.enabled || !hasBody) {
          return { enabled: false };
        }
        return cm;
      })(),
    },
    music: publicMusic,
    shareUrl: resolveShareUrl(config, env, requestOrigin),
    ...(sanitizeAdminPublicQuotaHint(config.quota, isAdmin)
      ? { quota: sanitizeAdminPublicQuotaHint(config.quota, isAdmin) }
      : {}),
    ...(publicVisitStats ? { visitStats: publicVisitStats } : {}),
  };
}

export function sanitizeAdminConfig(config, env = {}, inboxStatus = {}) {
  const cloned = structuredClone(config);
  const hasStoredProbeKey = Boolean(cloned.probe.apiKey);
  const hasEnvProbeKey = Boolean(env.PROBE_API_KEY || env.KOMARI_API_KEY);
  if (hasStoredProbeKey || hasEnvProbeKey) {
    cloned.probe.apiKey = '********';
    cloned.probe.hasApiKey = true;
    cloned.probe.keyFromEnv = !hasStoredProbeKey && hasEnvProbeKey;
  } else {
    cloned.probe.hasApiKey = false;
    cloned.probe.keyFromEnv = false;
  }
  const hasStoredGhToken = Boolean(cloned.updater?.githubToken);
  const hasEnvGhToken = Boolean(env.GITHUB_UPDATE_TOKEN);
  if (cloned.updater) {
    if (hasStoredGhToken || hasEnvGhToken) {
      cloned.updater.githubToken = '********';
      cloned.updater.hasGithubToken = true;
      cloned.updater.tokenFromEnv = !hasStoredGhToken && hasEnvGhToken;
    } else {
      cloned.updater.hasGithubToken = false;
      cloned.updater.tokenFromEnv = false;
    }
  }
  cloned.pmBot.turnstileReady = Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);
  cloned.d1Bound = Boolean(env.DB);
  cloned.quota = normalizeQuotaConfig(config.quota);
  const wp = normalizeWallpaper(cloned.ui?.wallpaper);
  const adminFiles = wp.files.map((f) => ({
    id: f.id,
    updatedAt: f.updatedAt,
    previewUrl: `/api/wallpaper?id=${encodeURIComponent(f.id)}&v=${f.updatedAt || wp.updatedAt || 1}`,
  }));
  const bn = normalizeBanner(cloned.ui?.banner);
  const adminBannerFiles = bn.files.map((f) => ({
    id: f.id,
    width: f.width,
    height: f.height,
    fx: f.fx,
    fy: f.fy,
    updatedAt: f.updatedAt,
    previewUrl: `/api/banner?id=${encodeURIComponent(f.id)}&v=${f.updatedAt || bn.updatedAt || 1}`,
  }));
  cloned.ui = {
    ...(cloned.ui || {}),
    wallpaper: {
      mode: wp.mode,
      url: wp.url,
      hasFile: adminFiles.length > 0,
      files: adminFiles,
      updatedAt: wp.updatedAt,
      previewUrl: adminFiles[0]?.previewUrl || '',
      scope: wp.scope,
      blur: wp.blur,
      veil: wp.veil,
      random: wp.random !== false,
    },
    banner: {
      mode: bn.mode,
      url: bn.url,
      hasFile: adminBannerFiles.length > 0,
      files: adminBannerFiles,
      updatedAt: bn.updatedAt,
      previewUrl: adminBannerFiles[0]?.previewUrl || '',
      fx: bn.fx,
      fy: bn.fy,
      ratio: bn.ratio,
    },
    comment: normalizeComment(cloned.ui?.comment),
  };
  const normalizedMusic = normalizeMusic(DEFAULT_MUSIC, cloned.music);
  const maxTrackAddedAt = normalizedMusic.tracks.reduce(
    (acc, t) => Math.max(acc, Number(t.addedAt) || 0),
    0
  );
  cloned.music = {
    enabled: normalizedMusic.enabled,
    title: normalizedMusic.title,
    tracks: normalizedMusic.tracks.map(stripPublicTrackFields),
    snapshotAt: Math.max(Date.now(), maxTrackAddedAt),
  };
  if (inboxStatus && typeof inboxStatus === 'object') {
    if (inboxStatus.inboxMode !== undefined) {
      cloned.inboxMode = inboxStatus.inboxMode;
    }
    if (inboxStatus.ownerUnreachable !== undefined) {
      cloned.ownerUnreachable = Boolean(inboxStatus.ownerUnreachable);
    }
    if (inboxStatus.webhookNeedsResync !== undefined) {
      cloned.webhookNeedsResync = Boolean(inboxStatus.webhookNeedsResync);
    }
  }
  return cloned;
}
