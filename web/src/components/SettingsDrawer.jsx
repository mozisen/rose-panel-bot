import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Coffee,
  Copy,
  Database,
  ExternalLink,
  GitFork,
  Globe,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Music2,
  Palette,
  Plus,
  RefreshCw,
  Rocket,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { BRAND_SIGNATURE } from '../lib/brand.js';
import {
  COMMENT_PRESETS,
  CommentSignatureCard,
  DEFAULT_COMMENT_DRAFT,
} from './CommentSignatureCard.jsx';
import QuotaSettingsCard from './QuotaSettingsCard.jsx';
import { useI18n } from '../lib/i18n.jsx';
import {
  LANGUAGE_OPTIONS,
  getLanguageOptionMeta,
  localizeDefaultField,
  normalizeLanguage,
} from '../lib/language.js';
import {
  BLOCKED_KEYWORD_MAX_LENGTH,
  KEYWORD_PRESET_GROUPS,
  addBlockedKeywordGroup,
  hasBlockedKeyword,
  removeBlockedKeywordGroup,
  splitBlockedKeywords,
  toggleBlockedKeyword,
} from '../lib/keywordPresets.js';
import { confirmDialog, copyText, haptic, openExternalUrl } from '../lib/telegram.js';
import {
  DOCK_STYLES,
  THEME_PRESETS,
  getDockStyleMeta,
  getThemePresetMeta,
  normalizeDockStyle,
  normalizeThemePreset,
} from '../lib/themes.js';
import {
  PET_SPECIES_OPTIONS,
  PET_TAB_OPTIONS,
  getPetSpeciesMeta,
  isPetCompanionEnabled,
  isTurntableWidgetEnabled,
  normalizePetGreeting,
  normalizePetSpecies,
  normalizePetTabs,
  normalizePetWidget,
} from '../lib/pets.js';
import {
  STATUS_STICKERS,
  STATUS_TONE_OPTIONS,
  getStatusStickerUrl,
  normalizeStatusSticker,
  normalizeStatusTone,
} from '../lib/statusPresets.js';
import { TgStickerMedia, TicketEmblem } from './Emblems.jsx';
import LaunchGuideCard from './LaunchGuideCard.jsx';
import {
  CHANGELOG_URL,
  FEEDBACK_URL,
  REPO_URL,
  StarSupportBanner,
} from './WhatsNewModal.jsx';

const DEFAULT_NAV_ORDER = ['profile', 'sites', 'probe', 'visitors', 'leaderboard'];

function formatTrackDuration(seconds = 0) {
  const total = Math.round(Number(seconds) || 0);
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function normalizeNavOrderDraft(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const res = [];
  for (const id of list) {
    if (DEFAULT_NAV_ORDER.includes(id) && !seen.has(id)) {
      seen.add(id);
      res.push(id);
    }
  }
  for (const id of DEFAULT_NAV_ORDER) {
    if (!seen.has(id)) res.push(id);
  }
  return res;
}

const PROBE_PROVIDER_OPTIONS = [
  {
    id: 'komari',
    label: 'Komari 探针',
    labelEn: 'Komari Probe',
    urlLabel: 'Komari 探针地址（自动兼容 v2 /api/rpc2 与 v1 /api/nodes）',
    urlLabelEn: 'Komari URL (auto-supports v2 /api/rpc2 & v1 /api/nodes)',
    urlPlaceholder: 'https://status.example.com',
    tokenLabel: 'API Token / Cookie（公开 Komari 留空即可）',
    tokenLabelEn: 'API Token / Cookie (leave blank for public Komari)',
    tokenPlaceholder: '公开探针无需填写；私有站点可填 Bearer Token 或 session_token=...',
    tokenPlaceholderEn: 'Optional for public probe; Bearer Token or session_token=... for private',
  },
  {
    id: 'nezha',
    label: '哪吒探针 (Nezha v1 / v0)',
    labelEn: 'Nezha Monitor (v1 / v0)',
    urlLabel: '哪吒面板地址（自动兼容 v1 公开 WS、v1 REST 与 v0 API）',
    urlLabelEn: 'Nezha URL (auto-supports v1 public WS, v1 REST & v0 API)',
    urlPlaceholder: 'https://nezha.example.com',
    tokenLabel: 'API Token / Cookie（公开 v1 留空即可；私有或 v0 填 Token）',
    tokenLabelEn: 'API Token / Cookie (blank for public v1; token for private/v0)',
    tokenPlaceholder: '公开哪吒 v1 无需填写；私有 v1/v0 可填 API Token',
    tokenPlaceholderEn: 'Optional for public v1; API Token for private v1/v0',
  },
  {
    id: 'nodeget',
    label: 'NodeGet (NodeSeek 官方探针)',
    labelEn: 'NodeGet (NodeSeek Official)',
    urlLabel: 'NodeGet 后端 WebSocket 地址（支持 wss:// 或 https://）',
    urlLabelEn: 'NodeGet backend WebSocket URL (wss:// or https://)',
    urlPlaceholder: 'wss://nodeget-backend.example.com',
    tokenLabel: 'NodeGet 访问 Token（与 StatusShow 配置中的 token 一致）',
    tokenLabelEn: 'NodeGet Access Token (from site_tokens)',
    tokenPlaceholder: '填入 NodeGet site_tokens 中的只读 Token',
    tokenPlaceholderEn: 'Read-only token from NodeGet site_tokens',
  },
  {
    id: 'json',
    label: '其他探针：极简 / CF / ServerStatus 等（通用 JSON）',
    labelEn: 'Other Probes: ServerStatus / CF / Generic JSON',
    urlLabel: '探针 JSON 接口完整地址（返回节点列表的 URL）',
    urlLabelEn: 'Full Probe JSON API URL (returning node list)',
    urlPlaceholder: 'https://probe.example.com/api/stats.json',
    tokenLabel: 'API Token / Cookie（公开接口留空即可）',
    tokenLabelEn: 'API Token / Cookie (leave blank if public)',
    tokenPlaceholder: '公开接口无需填写；私有接口可填 Token 或 Cookie',
    tokenPlaceholderEn: 'Optional for public endpoints; Token or Cookie for private',
  },
];

const SUPPORT_AFDIAN_URL = 'https://afdian.com/a/rose99';
const SUPPORT_USDT_BEP20 = '0x4e93f3cbdd3f36c9c1d78cf89aa9d0e065dd5e7d';

function SupportRoseSection({ onToast }) {
  const { L } = useI18n();
  const [payMethod, setPayMethod] = useState('afdian'); // 'afdian' | 'usdt'
  const [qrMatrix, setQrMatrix] = useState(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [roseTaps, setRoseTaps] = useState(0);
  const [stampPop, setStampPop] = useState(false);
  const copyTimerRef = React.useRef(null);
  const stampTimerRef = React.useRef(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (stampTimerRef.current) clearTimeout(stampTimerRef.current);
    },
    []
  );

  // Lazy-generate the crisp vector QR only when the owner switches to the USDT tab
  useEffect(() => {
    if (payMethod !== 'usdt' || qrMatrix) return undefined;
    let cancelled = false;
    import('qrcode-generator')
      .then((mod) => {
        if (cancelled) return;
        const qrcodeFactory = mod.default || mod;
        const qr = qrcodeFactory(0, 'M');
        qr.addData(SUPPORT_USDT_BEP20);
        qr.make();
        const count = qr.getModuleCount();
        const cells = [];
        for (let r = 0; r < count; r += 1) {
          for (let c = 0; c < count; c += 1) {
            if (qr.isDark(r, c)) cells.push([c, r]);
          }
        }
        setQrMatrix({ count, cells });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [payMethod, qrMatrix]);

  const handleCopyUsdt = () => {
    copyText(SUPPORT_USDT_BEP20);
    haptic('success');
    setCopiedAddr(true);
    onToast(L('已复制 USDT (BEP20) 地址', 'USDT (BEP20) address copied'));
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedAddr(false);
    }, 1800);
  };

  const handleTapRoseStamp = () => {
    const next = roseTaps + 1;
    setRoseTaps(next);
    setStampPop(true);
    haptic('light');
    if (stampTimerRef.current) clearTimeout(stampTimerRef.current);
    stampTimerRef.current = setTimeout(() => {
      stampTimerRef.current = null;
      setStampPop(false);
    }, 360);
    if (next === 1) {
      onToast(L('收到一朵小红花 🌹 谢谢支持！', 'Received a rose 🌹 Thank you!'));
    } else if (next === 5) {
      onToast(L('玫瑰盛开啦 💐 感谢一路陪伴 RosePanel！', 'Full bouquet unlocked 💐 Thanks for riding with RosePanel!'));
    }
  };

  return (
    <div className="support-rose-page">
      {/* Original RosePanel Ticket Stub Card */}
      <div className="support-ticket-card">
        <div className="support-ticket-top">
          <div className="support-ticket-serial">
            <span>ROSEPANEL · OPEN SOURCE</span>
            <span className="support-serial-badge">AD-FREE · NO. ∞</span>
          </div>

          <div className="support-ticket-head">
            <div className="support-ticket-copy">
              <h3 className="support-ticket-title">
                {L('请 Rose 喝杯咖啡', 'Buy Rose a Coffee')}
              </h3>
              <p className="support-ticket-desc">
                {L(
                  '永久免费开源、零广告、数据全留在你自己的 Cloudflare。喜欢的话，欢迎请作者续杯手冲或留一颗 Star。',
                  'Free, open-source, ad-free, and 100% hosted on your own Cloudflare. If it helps you, buy the author a coffee or leave a Star.'
                )}
              </p>
            </div>
            <button
              type="button"
              className={`support-rose-stamp ${stampPop ? 'pop' : ''}`}
              title={L('点一下送朵玫瑰', 'Tap to send a rose')}
              onClick={handleTapRoseStamp}
            >
              <TicketEmblem emblem={{ type: 'builtin', variant: 'owner' }} size={50} />
              {roseTaps > 0 && <span className="support-stamp-count">🌹×{roseTaps}</span>}
            </button>
          </div>
        </div>

        {/* Authentic RosePanel Perforated Tear Line */}
        <div className="support-ticket-tear" aria-hidden="true">
          <span className="support-tear-notch left" />
          <span className="support-tear-dash" />
          <span className="support-tear-notch right" />
        </div>

        {/* Bottom Stub: 2-Tab Payment Switcher */}
        <div className="support-ticket-stub">
          <div className="support-pay-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={payMethod === 'afdian'}
              className={`support-pay-tab ${payMethod === 'afdian' ? 'active' : ''}`}
              onClick={() => {
                haptic('light');
                setPayMethod('afdian');
              }}
            >
              <Coffee size={14} />
              <span>{L('爱发电', 'Afdian')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={payMethod === 'usdt'}
              className={`support-pay-tab ${payMethod === 'usdt' ? 'active' : ''}`}
              onClick={() => {
                haptic('light');
                setPayMethod('usdt');
              }}
            >
              <span>🪙 USDT (BEP20)</span>
            </button>
          </div>

          {payMethod === 'afdian' ? (
            <div className="support-afdian-pane">
              <div className="support-afdian-info">
                <div className="support-coffee-icon" aria-hidden="true">
                  <Coffee size={18} />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="support-coffee-title">{L('爱发电赞助页', 'Afdian Sponsor Page')}</div>
                  <div className="support-coffee-sub">
                    {L('支持支付宝与微信 · 按次请喝咖啡或按月发电', 'Alipay & WeChat Pay · One-time or monthly')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-block"
                style={{ marginTop: 12 }}
                onClick={() => {
                  haptic('light');
                  openExternalUrl(SUPPORT_AFDIAN_URL);
                }}
              >
                <Coffee size={15} />
                <span>{L('前往爱发电请杯咖啡', 'Open Afdian')}</span>
                <ArrowUpRight size={15} />
              </button>
            </div>
          ) : (
            <div className="support-usdt-pane">
              <div className="support-qr-box" aria-label={L('USDT BEP20 收款二维码', 'USDT BEP20 QR Code')}>
                {qrMatrix ? (
                  <svg
                    viewBox={`-2 -2 ${qrMatrix.count + 4} ${qrMatrix.count + 4}`}
                    width="156"
                    height="156"
                    shapeRendering="crispEdges"
                  >
                    <rect x="-2" y="-2" width={qrMatrix.count + 4} height={qrMatrix.count + 4} fill="#ffffff" />
                    {qrMatrix.cells.map(([x, y], idx) => (
                      <rect key={idx} x={x} y={y} width="1" height="1" fill="#111111" />
                    ))}
                  </svg>
                ) : (
                  <div className="support-qr-placeholder" />
                )}
              </div>

              <div className="support-usdt-net-row">
                <span className="support-usdt-symbol">USDT</span>
                <span className="support-usdt-chain">BNB Smart Chain (BEP20)</span>
              </div>

              <div className="support-usdt-address">{SUPPORT_USDT_BEP20}</div>

              <button type="button" className="support-copy-btn" onClick={handleCopyUsdt}>
                {copiedAddr ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedAddr ? L('已复制地址', 'Copied') : L('复制收款地址', 'Copy Address')}</span>
              </button>

              <p className="support-usdt-warn">
                {L(
                  '仅接收 BEP20 网络的 USDT，转账前请核对链与地址。',
                  'BNB Smart Chain (BEP20) USDT only — double-check network & address before sending.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Horizontal 2-Column Free Support Tiles */}
      <div className="support-free-grid">
        <button
          type="button"
          className="support-free-tile"
          onClick={() => {
            haptic('light');
            openExternalUrl(REPO_URL);
          }}
        >
          <div className="support-free-top">
            <Star size={17} color="var(--amber)" />
            <ArrowUpRight size={14} className="support-row-arrow" />
          </div>
          <div className="support-free-title">{L('点亮 GitHub Star', 'Star on GitHub')}</div>
          <div className="support-free-sub">{L('免费但超管用的鼓励', 'Free & means a lot')}</div>
        </button>

        <button
          type="button"
          className="support-free-tile"
          onClick={() => {
            haptic('light');
            openExternalUrl(FEEDBACK_URL);
          }}
        >
          <div className="support-free-top">
            <MessageSquare size={17} color="var(--accent)" />
            <ArrowUpRight size={14} className="support-row-arrow" />
          </div>
          <div className="support-free-title">{L('反馈与提建议', 'Issues & Ideas')}</div>
          <div className="support-free-sub">{L('一起把面板打磨更好', 'Help shape updates')}</div>
        </button>
      </div>

      <div className="support-footnote">
        {L('Made with 🌹 by RosePanel · 感谢每一位开源同行者', 'Made with 🌹 by RosePanel · Thanks for being part of open source')}
      </div>
    </div>
  );
}

export default function SettingsDrawer({
  initialSection = 'profile',
  adminConfig,
  botInfo = null,
  ownerAvatarUrl = '',
  shareUrl = '',
  appVersion = '',
  onPreviewAppearance,
  onOpenWhatsNew,
  onClose,
  onSaved,
  onToast,
}) {
  const { lang, isEn, L, localOverride } = useI18n();
  const [section, setSection] = useState(
    initialSection === 'storage'
      ? 'update'
      : initialSection === 'banner' || initialSection === 'comment'
        ? 'profile'
        : initialSection
  );
  const [draft, setDraft] = useState(() => structuredClone(adminConfig));
  const [probationDomainsText, setProbationDomainsText] = useState(() =>
    (adminConfig?.pmBot?.probation?.allowDomains || []).join('\n')
  );
  const [saving, setSaving] = useState(false);
  const [testingProbe, setTestingProbe] = useState(false);
  const [probeTestResult, setProbeTestResult] = useState(null);
  const [alertNodes, setAlertNodes] = useState([]);
  const [loadingAlertNodes, setLoadingAlertNodes] = useState(false);
  const [sendingAlertTest, setSendingAlertTest] = useState(false);
  const [spamModelStats, setSpamModelStats] = useState(null);
  const [spamModelBusy, setSpamModelBusy] = useState(false);

  // Version check (Scheme A) & optional Fork 1-click sync (Scheme B)
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [syncingFork, setSyncingFork] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [forkCardOpen, setForkCardOpen] = useState(() => Boolean(adminConfig?.updater?.forkRepo?.trim()));
  const [forkAdvancedOpen, setForkAdvancedOpen] = useState(false);
  const [modesAdvancedOpen, setModesAdvancedOpen] = useState(false);
  const [welcomeAdvancedOpen, setWelcomeAdvancedOpen] = useState(false);
  const [launchGuideOpen, setLaunchGuideOpen] = useState(false);
  const [commentMoreOpen, setCommentMoreOpen] = useState(false);
  const [profilePanels, setProfilePanels] = useState({
    banner: initialSection === 'banner',
    comment: initialSection === 'comment',
    appearance: false,
    emblem: false,
    music: false,
    ticket: false,
    splash: false,
    nav: false,
  });
  const toggleProfilePanel = (key) => {
    haptic('light');
    setProfilePanels((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (updateInfo?.hasUpdate) setForkCardOpen(true);
  }, [updateInfo?.hasUpdate]);

  const handleCheckUpdate = async (force = false) => {
    try {
      setCheckingUpdate(true);
      const res = await apiRequest(`/api/admin/update/check${force ? '?force=1' : ''}`);
      setUpdateInfo(res);
      if (force) {
        onToast(
          res.hasUpdate
            ? L(`🎉 发现新版本 v${res.latestVersion}`, `🎉 New version v${res.latestVersion} available`)
            : L(`✅ 已是最新版本 v${res.currentVersion}`, `✅ Up to date (v${res.currentVersion})`)
        );
      }
    } catch (err) {
      if (force) onToast(err.message);
      setUpdateInfo((prev) => ({ ...(prev || {}), ok: false, error: err.message }));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleSyncFork = async () => {
    try {
      setSyncingFork(true);
      setSyncResult(null);
      const res = await apiRequest('/api/admin/update/sync', {
        method: 'POST',
        body: draft.updater || {},
      });
      setSyncResult({ ok: true, text: res.message || L('🎉 已同步上游代码！', '🎉 Fork synced with upstream!') });
      onToast(
        res.alreadyLatest
          ? L('✅ 仓库已是最新代码', '✅ Fork is already up to date')
          : L('🚀 已同步上游，CF 正在自动构建', '🚀 Synced — Cloudflare is rebuilding')
      );
    } catch (err) {
      setSyncResult({ ok: false, text: err.message });
    } finally {
      setSyncingFork(false);
    }
  };

  useEffect(() => {
    handleCheckUpdate(false);
  }, []);

  // Storage mode (`kv` vs `d1`) & progressive batched KV -> D1 visitor migration
  const [storageStatus, setStorageStatus] = useState(() => ({
    d1Bound: Boolean(adminConfig?.d1Bound),
    mode: adminConfig?.d1Bound ? 'd1' : 'kv',
    done: 0,
    total: 0,
    finished: !adminConfig?.d1Bound,
    loaded: false,
  }));
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [migratingStorage, setMigratingStorage] = useState(false);
  const [migrationFeedback, setMigrationFeedback] = useState(null);
  const mountedRef = React.useRef(true);
  const settingsBodyRef = React.useRef(null);

  useEffect(() => {
    settingsBodyRef.current?.scrollTo?.({ top: 0 });
  }, [section]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadStorageStatus = async () => {
    try {
      setLoadingStorage(true);
      const res = await apiRequest('/api/admin/storage');
      if (!mountedRef.current) return;
      setStorageStatus({
        d1Bound: Boolean(res.d1Bound),
        mode: res.mode || (res.d1Bound ? 'd1' : 'kv'),
        done: Number(res.done || 0),
        total: Number(res.total || 0),
        finished: Boolean(res.finished),
        loaded: true,
      });
    } catch (err) {
      if (mountedRef.current) {
        setMigrationFeedback({ ok: false, text: err.message });
      }
    } finally {
      if (mountedRef.current) {
        setLoadingStorage(false);
      }
    }
  };

  useEffect(() => {
    if (section === 'update') {
      loadStorageStatus();
    }
  }, [section]);

  const handleMigrateAllVisitors = async () => {
    if (migratingStorage) return;
    try {
      setMigratingStorage(true);
      setMigrationFeedback(null);
      haptic('light');

      let safetyGuard = 0;
      while (mountedRef.current && safetyGuard < 2000) {
        safetyGuard += 1;
        const res = await apiRequest('/api/admin/storage/migrate', {
          method: 'POST',
          body: { batchSize: 20 },
        });
        if (!mountedRef.current) return;
        const done = Number(res.done || 0);
        const total = Number(res.total || 0);
        const finished = Boolean(res.finished);
        setStorageStatus({
          d1Bound: true,
          mode: 'd1',
          done,
          total,
          finished,
          loaded: true,
        });
        if (finished || Number(res.batchMigrated || 0) === 0) {
          const allDone = finished || done >= total;
          setMigrationFeedback({
            ok: allDone,
            text: allDone
              ? L(
                  `✅ 已完成全部 ${done} / ${total} 位访客聊天记录迁移（KV 旧数据已原样保留作为备份）`,
                  `✅ Migrated all ${done} / ${total} visitor histories to D1 (legacy KV kept as backup)`
                )
              : L(
                  `⚠️ 已迁移 ${done} / ${total} 位访客，其余记录暂时跳过或未完成，可稍后再次点击重试`,
                  `⚠️ Migrated ${done} / ${total} visitors; remaining records skipped — click to retry later`
                ),
          });
          onToast(
            allDone
              ? L('🎉 访客聊天记录已全部迁移至 D1', '🎉 All visitor histories migrated to D1')
              : L('⚠️ 部分访客记录暂未完成迁移，可稍后重试', '⚠️ Some visitor records were not migrated; try again later')
          );
          break;
        }
      }
      if (mountedRef.current && safetyGuard >= 2000) {
        setMigrationFeedback({
          ok: false,
          text: L(
            '⚠️ 本轮已达到单次批次上限，请再次点击「一键迁移」继续迁移剩余访客记录',
            '⚠️ Reached batch limit for this run — click Migrate again to continue'
          ),
        });
        onToast(L('单轮批次已达上限，请再次点击继续迁移', 'Batch limit reached — click again to continue'));
      }
    } catch (err) {
      if (mountedRef.current) {
        setMigrationFeedback({
          ok: false,
          text: L(
            `${err.message}（已完成批次不会丢失或重复，可随时点击重试）`,
            `${err.message} (Completed batches are safe; click to retry anytime)`
          ),
        });
        onToast(err.message);
      }
    } finally {
      if (mountedRef.current) {
        setMigratingStorage(false);
      }
    }
  };

  // Telegram Sticker / Custom Emoji pack browser state
  const [packInput, setPackInput] = useState('');
  const [loadingPack, setLoadingPack] = useState(false);
  const [loadedPack, setLoadedPack] = useState(null);

  // In-panel Sticker Quiz adder state
  const [showQuizAdder, setShowQuizAdder] = useState(false);
  const [quizPackInput, setQuizPackInput] = useState('');
  const [quizPackLoading, setQuizPackLoading] = useState(false);
  const [quizLoadedPack, setQuizLoadedPack] = useState(null);
  const [quizSelectedSticker, setQuizSelectedSticker] = useState(null);
  const [quizQuestion, setQuizQuestion] = useState('');
  const [quizAnswer, setQuizAnswer] = useState('');
  const [quizWrongText, setQuizWrongText] = useState('');

  // Keyword Auto-Reply rule editor state
  const [showKeywordAdder, setShowKeywordAdder] = useState(false);
  const [editingKeywordId, setEditingKeywordId] = useState('');
  const [kwInput, setKwInput] = useState('');
  const [kwMatchMode, setKwMatchMode] = useState('contains');
  const [kwReply, setKwReply] = useState('');
  const [kwForward, setKwForward] = useState(true);

  const resetKeywordForm = () => {
    setEditingKeywordId('');
    setKwInput('');
    setKwMatchMode('contains');
    setKwReply('');
    setKwForward(true);
  };

  const handleSaveKeywordRule = () => {
    const keywords = kwInput.trim();
    const reply = kwReply.trim();
    const tokens = keywords
      .split(/[,，\n|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) {
      onToast(L('请至少填写一个触发关键词', 'Enter at least one trigger keyword'));
      return;
    }
    if (!reply) {
      onToast(L('请填写自动回复内容', 'Enter the auto-reply message'));
      return;
    }
    const current = Array.isArray(draft.pmBot?.keywordReplies) ? draft.pmBot.keywordReplies : [];
    if (!editingKeywordId && current.length >= 50) {
      onToast(L('最多可添加 50 条关键词回复规则', 'Maximum of 50 keyword rules reached'));
      return;
    }
    const nextRule = {
      id: editingKeywordId || `kr-${Date.now()}`,
      keywords,
      matchMode: kwMatchMode === 'exact' ? 'exact' : 'contains',
      reply,
      forwardToAdmin: kwForward,
      enabled: editingKeywordId
        ? current.find((r) => r.id === editingKeywordId)?.enabled !== false
        : true,
    };
    const nextList = editingKeywordId
      ? current.map((r) => (r.id === editingKeywordId ? nextRule : r))
      : [...current, nextRule];
    updateField('pmBot', 'keywordReplies', nextList);
    resetKeywordForm();
    setShowKeywordAdder(false);
    onToast(
      editingKeywordId
        ? L('已更新规则，别忘了点底部「保存全部设置」', 'Rule updated — tap "Save All Settings" below')
        : L('已添加关键词规则，点底部「保存全部设置」生效', 'Rule added — tap "Save All Settings" below')
    );
  };

  const handleEditKeywordRule = (rule) => {
    setEditingKeywordId(rule.id);
    setKwInput(rule.keywords || '');
    setKwMatchMode(rule.matchMode === 'exact' ? 'exact' : 'contains');
    setKwReply(rule.reply || '');
    setKwForward(rule.forwardToAdmin !== false);
    setShowKeywordAdder(true);
  };

  const handleFetchQuizPack = async () => {
    if (!quizPackInput.trim()) {
      onToast(L('请粘贴 t.me/addstickers/... 贴纸包链接', 'Paste a t.me/addstickers/... pack link'));
      return;
    }
    try {
      setQuizPackLoading(true);
      const res = await apiRequest('/api/admin/stickers/pack', {
        method: 'POST',
        body: { input: quizPackInput.trim() },
      });
      setQuizLoadedPack(res);
      onToast(
        L(
          `已加载「${res.title}」（共 ${res.stickers?.length || 0} 张贴纸）`,
          `Loaded "${res.title}" (${res.stickers?.length || 0} stickers)`
        )
      );
    } catch (err) {
      onToast(err.message);
    } finally {
      setQuizPackLoading(false);
    }
  };

  const handleAddStickerQuiz = () => {
    if (!quizSelectedSticker?.fileId) {
      onToast(L('请先从贴纸包或收藏中点选一张贴纸', 'Select a sticker from the pack first'));
      return;
    }
    const q = quizQuestion.trim();
    const a = quizAnswer.trim();
    const wrong = quizWrongText
      .split(/[,，|｜\n]+/)
      .map((s) => s.trim())
      .filter((s) => s && s !== a)
      .slice(0, 3);
    if (!q || !a || wrong.length === 0) {
      onToast(L('请填写题目、正确答案和至少 1 个干扰项', 'Enter a question, correct answer, and at least 1 distractor'));
      return;
    }
    const nextList = [
      {
        id: `sq_${Date.now()}`,
        ...quizSelectedSticker,
        question: q,
        answer: a,
        wrong,
      },
      ...(draft.pmBot.stickerChallenges || []),
    ].slice(0, 40);
    updateField('pmBot', 'stickerChallenges', nextList);
    setQuizSelectedSticker(null);
    setQuizQuestion('');
    setQuizAnswer('');
    setQuizWrongText('');
    setShowQuizAdder(false);
    onToast(L('🎉 已加入题库！记得点击底部「保存全部设置」', '🎉 Added to quiz pool — tap "Save All Settings" below'));
  };

  const updateField = (group, key, value) => {
    setDraft((prev) => ({
      ...prev,
      [group]: { ...prev[group], [key]: value },
    }));
  };

  const defaultProbation = {
    enabled: true,
    maxMessages: 3,
    hours: 24,
    allowDomains: [],
    notifyInChat: false,
  };

  const updateProbation = (patch) => {
    setDraft((prev) => ({
      ...prev,
      pmBot: {
        ...prev.pmBot,
        probation: {
          ...defaultProbation,
          ...(prev.pmBot?.probation || {}),
          ...patch,
        },
      },
    }));
  };

  const defaultSmartFilter = {
    enabled: true,
    blockFirstLink: true,
    aiLearning: true,
  };

  const updateSmartFilter = (patch) => {
    setDraft((prev) => ({
      ...prev,
      pmBot: {
        ...prev.pmBot,
        smartFilter: {
          ...defaultSmartFilter,
          ...(prev.pmBot?.smartFilter || {}),
          ...patch,
        },
      },
    }));
  };

  useEffect(() => {
    if (section !== 'modes') return undefined;
    let cancelled = false;
    apiRequest('/api/admin/spam-model')
      .then((res) => {
        if (!cancelled && res?.stats) setSpamModelStats(res.stats);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [section]);

  const handleResetSpamModel = async () => {
    if (spamModelBusy) return;
    const ok = await confirmDialog(
      L(
        '确认清空本地 AI 自学习样本与权重？重置后不会影响屏蔽词与首条链接拦截规则。',
        'Reset local AI spam samples and weights? Blocked keywords and first-message link rules are unaffected.'
      )
    );
    if (!ok) return;
    try {
      setSpamModelBusy(true);
      const res = await apiRequest('/api/admin/spam-model/reset', { method: 'POST', body: {} });
      if (res?.stats) setSpamModelStats(res.stats);
      haptic('success');
      onToast(L('已重置本地 AI 学习模型', 'Local AI model reset'));
    } catch (err) {
      onToast(err?.message || L('重置失败', 'Reset failed'));
    } finally {
      setSpamModelBusy(false);
    }
  };

  const handleResumeSpamModel = async () => {
    if (spamModelBusy) return;
    try {
      setSpamModelBusy(true);
      const res = await apiRequest('/api/admin/spam-model/resume', { method: 'POST', body: {} });
      if (res?.stats) setSpamModelStats(res.stats);
      haptic('success');
      onToast(L('已恢复本地 AI 自动收件', 'Local AI auto-hold resumed'));
    } catch (err) {
      onToast(err?.message || L('操作失败', 'Action failed'));
    } finally {
      setSpamModelBusy(false);
    }
  };

  const defaultProbeAlerts = {
    enabled: false,
    intervalMinutes: 5,
    confirmChecks: 2,
    notifyRecovery: true,
    mutedNodes: [],
    resource: { enabled: false, cpu: 90, ram: 90, disk: 90, sustainChecks: 3 },
  };

  const updateProbeAlerts = (patch) => {
    setDraft((prev) => ({
      ...prev,
      probe: {
        ...prev.probe,
        alerts: {
          ...defaultProbeAlerts,
          ...(prev.probe?.alerts || {}),
          ...patch,
          resource: {
            ...defaultProbeAlerts.resource,
            ...(prev.probe?.alerts?.resource || {}),
            ...(patch?.resource || {}),
          },
        },
      },
    }));
  };

  const toggleMutedNode = (uuid) => {
    const id = String(uuid || '').trim();
    if (!id) return;
    const current = Array.isArray(draft.probe?.alerts?.mutedNodes) ? draft.probe.alerts.mutedNodes : [];
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    updateProbeAlerts({ mutedNodes: next });
  };

  useEffect(() => {
    if (section !== 'probe' || !draft.probe?.alerts?.enabled || !String(draft.probe?.url || '').trim()) {
      return;
    }
    if (alertNodes.length > 0 || loadingAlertNodes) return;
    let cancelled = false;
    (async () => {
      try {
        setLoadingAlertNodes(true);
        const res = await apiRequest('/api/probe');
        if (!cancelled && Array.isArray(res?.nodes) && !res.demo) {
          setAlertNodes(res.nodes);
        }
      } catch {
        // Non-fatal: user can still click "测试探针连接" to pull nodes
      } finally {
        if (!cancelled) setLoadingAlertNodes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [section, draft.probe?.alerts?.enabled, draft.probe?.url]);

  const handleTestProbeAlert = async () => {
    try {
      setSendingAlertTest(true);
      const res = await apiRequest('/api/admin/probe/alert-test', { method: 'POST' });
      onToast(
        res.ok
          ? L(`✅ 已发送到 ${res.targetLabel || '通知渠道'}`, `✅ Sent to ${res.targetLabel || 'notification channel'}`)
          : res.error || L('发送失败', 'Failed to send')
      );
    } catch (err) {
      onToast(err.message);
    } finally {
      setSendingAlertTest(false);
    }
  };

  const updateEmblem = (patch) => {
    setDraft((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        emblem: {
          ...(prev.profile?.emblem || {}),
          ...patch,
        },
      },
    }));
  };

  const updateSplash = (patch) => {
    setDraft((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        splash: {
          style: 'emblem',
          text: '正在打开个人面板…',
          emoji: '🌹',
          ...(prev.profile?.splash || {}),
          ...patch,
        },
      },
    }));
  };

  const handleSelectSticker = (sticker) => {
    const existingSaved = Array.isArray(draft.profile?.emblem?.savedStickers)
      ? draft.profile.emblem.savedStickers
      : [];
    const mergedSaved = [sticker, ...existingSaved]
      .filter((item, idx, arr) => item?.fileId && arr.findIndex((x) => x.fileId === item.fileId) === idx)
      .slice(0, 30);

    updateEmblem({
      type: 'tg_sticker',
      fileId: sticker.fileId,
      thumbFileId: sticker.thumbFileId || '',
      format: sticker.format || 'webp',
      emoji: sticker.emoji || '',
      setName: sticker.setName || '',
      previewUrl: sticker.previewUrl || '',
      fullPreviewUrl: sticker.fullPreviewUrl || '',
      savedStickers: mergedSaved,
    });
    onToast(L('✨ 已选中该徽章，点底部「保存全部设置」生效', '✨ Emblem selected — tap "Save All Settings" below'));
  };

  const handleFetchStickerPack = async () => {
    if (!packInput.trim()) {
      onToast(L('请粘贴 t.me/addstickers/... 或 t.me/addemoji/... 链接', 'Paste a t.me/addstickers/... or t.me/addemoji/... link'));
      return;
    }
    try {
      setLoadingPack(true);
      const res = await apiRequest('/api/admin/stickers/pack', {
        method: 'POST',
        body: { input: packInput.trim() },
      });
      setLoadedPack(res);
      onToast(
        L(
          `已加载「${res.title}」（共 ${res.stickers?.length || 0} 枚）`,
          `Loaded "${res.title}" (${res.stickers?.length || 0} items)`
        )
      );
    } catch (err) {
      onToast(err.message);
    } finally {
      setLoadingPack(false);
    }
  };

  const handleAddSite = (visibility = 'public') => {
    setDraft((prev) => ({
      ...prev,
      sites: [
        ...(prev.sites || []),
        {
          id: `site-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name:
            visibility === 'private'
              ? L('常用私密站点', 'Private Bookmark')
              : L('新公开小站', 'New Public Site'),
          url: 'https://',
          description: '',
          category: visibility === 'private' ? L('常用', 'General') : L('工具', 'Tools'),
          icon: visibility === 'private' ? '🔐' : '✨',
          badge: '',
          visibility,
        },
      ],
    }));
  };

  const handleUpdateSite = (idx, key, val) => {
    setDraft((prev) => {
      const next = [...prev.sites];
      next[idx] = { ...next[idx], [key]: val };
      return { ...prev, sites: next };
    });
  };

  const handleMoveSite = (idx, delta) => {
    setDraft((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.sites.length) return prev;
      const next = [...prev.sites];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, sites: next };
    });
  };

  const handleRemoveSite = (idx) => {
    setDraft((prev) => ({
      ...prev,
      sites: prev.sites.filter((_, i) => i !== idx),
    }));
  };

  const handleAddSocial = () => {
    setDraft((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        socials: [
          ...(prev.profile.socials || []),
          { id: `soc-${Date.now()}`, label: L('新链接', 'New Link'), value: '', url: 'https://', icon: 'link' },
        ],
      },
    }));
  };

  const handleUpdateSocial = (idx, key, val) => {
    setDraft((prev) => {
      const next = [...(prev.profile.socials || [])];
      next[idx] = { ...next[idx], [key]: val };
      return { ...prev, profile: { ...prev.profile, socials: next } };
    });
  };

  const handleRemoveSocial = (idx) => {
    setDraft((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        socials: prev.profile.socials.filter((_, i) => i !== idx),
      },
    }));
  };

  const updateMusicField = (key, val) => {
    setDraft((prev) => ({
      ...prev,
      music: {
        enabled: true,
        title: '最近在听',
        tracks: [],
        ...(prev.music || {}),
        [key]: val,
      },
    }));
  };

  const handleUpdateMusicTrack = (idx, key, val) => {
    setDraft((prev) => {
      const curr = prev.music || { enabled: true, title: '最近在听', tracks: [] };
      const nextTracks = [...(curr.tracks || [])];
      if (!nextTracks[idx]) return prev;
      nextTracks[idx] = { ...nextTracks[idx], [key]: val };
      return { ...prev, music: { ...curr, tracks: nextTracks } };
    });
  };

  const handleMoveMusicTrack = (idx, delta) => {
    haptic('light');
    setDraft((prev) => {
      const curr = prev.music || { enabled: true, title: '最近在听', tracks: [] };
      const tracks = [...(curr.tracks || [])];
      const target = idx + delta;
      if (target < 0 || target >= tracks.length) return prev;
      [tracks[idx], tracks[target]] = [tracks[target], tracks[idx]];
      return { ...prev, music: { ...curr, tracks } };
    });
  };

  const handleRemoveMusicTrack = (idx) => {
    haptic('light');
    setDraft((prev) => {
      const curr = prev.music || { enabled: true, title: '最近在听', tracks: [] };
      return {
        ...prev,
        music: {
          ...curr,
          tracks: (curr.tracks || []).filter((_, i) => i !== idx),
        },
      };
    });
  };

  const handleTestProbe = async () => {
    try {
      setTestingProbe(true);
      setProbeTestResult(null);
      const res = await apiRequest('/api/admin/probe/test', {
        method: 'POST',
        body: draft.probe,
      });
      const latencyHint = res.latencyUnsupported
        ? L(
            '；当前 Komari 版本不支持批量延迟统计，升级 Komari 后可显示延迟',
            '; this Komari version does not support batch latency metrics — upgrade Komari to display ping stats'
          )
        : '';
      setProbeTestResult({
        ok: true,
        text: L(
          `连接成功 (${res.protocol})！读取到 ${res.summary?.total || 0} 台节点（在线 ${res.summary?.online || 0} 台）${latencyHint}`,
          `Connected (${res.protocol})! Found ${res.summary?.total || 0} node(s) (${res.summary?.online || 0} online)${latencyHint}`
        ),
      });
      if (Array.isArray(res.nodes) && !res.demo) {
        setAlertNodes(res.nodes);
      }
    } catch (err) {
      setProbeTestResult({ ok: false, text: err.message });
    } finally {
      setTestingProbe(false);
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const payload = structuredClone(draft);
      const tracksChanged =
        JSON.stringify(draft.music?.tracks || []) !== JSON.stringify(adminConfig?.music?.tracks || []);
      if (payload.music) {
        const snapshotAt = Number(adminConfig?.music?.snapshotAt || 0);
        delete payload.music.snapshotAt;
        if (tracksChanged) {
          if (snapshotAt > 0) payload.music.baseAt = snapshotAt;
        } else {
          // Omit untouched track snapshot so songs forwarded while Settings was open are never overwritten.
          delete payload.music.tracks;
        }
      }
      if (payload.ui?.wallpaper && typeof payload.ui.wallpaper === 'object') {
        const { hasFile: _hf, previewUrl: _pu, files: _files, ...cleanWp } = payload.ui.wallpaper;
        payload.ui = {
          ...payload.ui,
          wallpaper: {
            ...cleanWp,
            baseUpdatedAt: Number(adminConfig?.ui?.wallpaper?.updatedAt || 0),
          },
        };
      }
      if (payload.ui?.banner && typeof payload.ui.banner === 'object') {
        const { hasFile: _bhf, previewUrl: _bpu, files: _bfiles, ...cleanBn } = payload.ui.banner;
        payload.ui = {
          ...payload.ui,
          banner: {
            ...cleanBn,
            baseUpdatedAt: Number(adminConfig?.ui?.banner?.updatedAt || 0),
          },
        };
      }
      const res = await apiRequest('/api/admin/config', {
        method: 'PUT',
        body: payload,
      });
      onToast(L('✅ 面板配置已实时生效', '✅ Settings saved & applied'));
      onSaved(res);
      onClose();
    } catch (err) {
      onToast(err.message);
    } finally {
      setSaving(false);
    }
  };

  const emblem = draft.profile?.emblem || { type: 'builtin', variant: 'owner', savedStickers: [] };
  const isDirty = JSON.stringify(draft) !== JSON.stringify(adminConfig);

  const handleRequestClose = async () => {
    if (
      isDirty &&
      !(await confirmDialog(L('还有未保存的设置修改，确定直接关闭吗？', 'You have unsaved changes. Discard and close?')))
    ) {
      return;
    }
    onClose();
  };

  return (
    <div className="sheet-backdrop" onClick={handleRequestClose}>
      <div className="sheet-panel settings-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="settings-sheet-head">
          <div className="settings-sheet-top">
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div className="sheet-title">{L('面板可视化设置', 'Panel Settings')}</div>
              <button className="icon-btn" onClick={handleRequestClose}>
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="chip-row settings-sheet-nav" style={{ marginBottom: 0 }}>
            {[
              { id: 'profile', label: L('名片与外观', 'Card & UI') },
              { id: 'sites', label: L('个人小站', 'Sites') },
              { id: 'probe', label: L('节点探针', 'Probe') },
              { id: 'modes', label: L('防骚扰验证', 'Anti-Spam') },
              { id: 'welcome', label: L('欢迎与回复', 'Welcome') },
              { id: 'update', label: L('版本更新', 'Updates'), badge: Boolean(updateInfo?.hasUpdate) },
              { id: 'support', label: L('支持 Rose', 'Support') },
            ].map((tab) => (
              <button
                key={tab.id}
                className={`chip ${section === tab.id ? 'active' : ''}`}
                style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => {
                  if (section === tab.id) {
                    haptic('light');
                    settingsBodyRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
                  } else {
                    setSection(tab.id);
                  }
                }}
              >
                {tab.label}
                {tab.badge && (
                  <span
                    aria-label={L('有新版本', 'Update available')}
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      background: 'var(--accent)',
                      display: 'inline-block',
                    }}
                  />
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-sheet-body" ref={settingsBodyRef}>
        {/* Section 1: Profile & Ticket Emblem (TG Stickers / Custom Emojis!) */}
        {section === 'profile' && (() => {
          const languagePref = normalizeLanguage(draft.ui?.language);
          const languageMeta = getLanguageOptionMeta(languagePref);
          const themePreset = normalizeThemePreset(draft.ui?.themePreset);
          const dockStyle = normalizeDockStyle(draft.ui?.dockStyle);
          const petSpecies = normalizePetSpecies(draft.ui?.petSpecies);
          const petWidget = normalizePetWidget(draft.ui?.petWidget);
          const petTabs = normalizePetTabs(draft.ui?.petTabs);
          const petGreeting = String(draft.ui?.petGreeting || '');
          const wp = {
            mode: 'off',
            url: '',
            hasFile: false,
            files: [],
            removeFileIds: [],
            updatedAt: 0,
            previewUrl: '',
            scope: 'probe',
            blur: 0,
            veil: 0,
            random: true,
            ...(draft.ui?.wallpaper || {}),
          };
          const wpFiles = Array.isArray(wp.files) ? wp.files : [];
          const updateWallpaper = (patch, { silent = false } = {}) => {
            if (!silent) haptic('light');
            const nextWp = { ...wp, ...patch };
            if (patch.clearFile) {
              nextWp.hasFile = false;
              nextWp.files = [];
              nextWp.previewUrl = '';
              nextWp.removeFileIds = [];
              if (nextWp.mode === 'telegram') nextWp.mode = 'off';
            }
            if (patch.removeSingleId) {
              const rid = patch.removeSingleId;
              delete nextWp.removeSingleId;
              nextWp.files = wpFiles.filter((f) => f.id !== rid);
              nextWp.removeFileIds = Array.from(new Set([...(wp.removeFileIds || []), rid]));
              nextWp.hasFile = nextWp.files.length > 0;
              nextWp.previewUrl = nextWp.files[0]?.previewUrl || '';
              if (!nextWp.hasFile && nextWp.mode === 'telegram') nextWp.mode = 'off';
            }
            setDraft((prev) => ({
              ...prev,
              ui: {
                ...(prev.ui || {}),
                wallpaper: nextWp,
              },
            }));
            const validUrls = String(nextWp.url || '')
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => /^https:\/\/[^\s"'<>\\)]+$/i.test(line));
            const tgSrcs = (Array.isArray(nextWp.files) ? nextWp.files : [])
              .map((f) => f?.previewUrl)
              .filter(Boolean);
            const previewSrcs =
              nextWp.mode === 'url'
                ? validUrls
                : nextWp.mode === 'telegram'
                  ? tgSrcs.length > 0
                    ? tgSrcs
                    : nextWp.hasFile && nextWp.previewUrl
                      ? [nextWp.previewUrl]
                      : []
                  : [];
            onPreviewAppearance?.({
              wallpaper: {
                enabled: previewSrcs.length > 0,
                src: previewSrcs[0] || '',
                srcs: previewSrcs,
                scope: nextWp.scope === 'all' ? 'all' : 'probe',
                blur: Math.min(Math.max(Number(nextWp.blur ?? 0), 0), 16),
                veil: Math.min(Math.max(Number(nextWp.veil ?? 0), 0), 80),
                random: nextWp.random !== false,
              },
            });
          };
          const bn = {
            mode: 'off',
            url: '',
            hasFile: false,
            files: [],
            updatedAt: 0,
            previewUrl: '',
            fx: 50,
            fy: 30,
            ratio: 0,
            ...(draft.ui?.banner || {}),
          };
          const bnPrimaryFile = Array.isArray(bn.files) && bn.files.length > 0 ? bn.files[0] : null;
          const bnCleanUrl = /^https:\/\/[^\s"'<>\\)]+$/i.test(String(bn.url || '').trim())
            ? String(bn.url || '').trim()
            : '';
          const bnPreviewSrc =
            bn.mode === 'url'
              ? bnCleanUrl
              : bn.mode === 'telegram'
                ? bnPrimaryFile?.previewUrl || (bn.hasFile ? bn.previewUrl : '')
                : '';
          const bnNaturalRatio =
            bn.mode === 'telegram' && bnPrimaryFile?.width > 0 && bnPrimaryFile?.height > 0
              ? bnPrimaryFile.width / bnPrimaryFile.height
              : Number(bn.ratio || 0);
          const bnPreviewRatio =
            bnNaturalRatio > 0 ? Math.min(Math.max(Number(bnNaturalRatio.toFixed(3)), 2.5), 3.4) : 2.8;
          const updateBanner = (patch, { silent = false } = {}) => {
            if (!silent) haptic('light');
            const nextBn = { ...bn, ...patch };
            if (patch.clearFile) {
              nextBn.hasFile = false;
              nextBn.files = [];
              nextBn.previewUrl = '';
              if (nextBn.mode === 'telegram') nextBn.mode = 'off';
            }
            if (patch.url !== undefined && String(patch.url || '').trim() !== String(bn.url || '').trim()) {
              nextBn.ratio = 0;
            }
            if (
              Array.isArray(nextBn.files) &&
              nextBn.files.length > 0 &&
              (patch.fx !== undefined || patch.fy !== undefined)
            ) {
              nextBn.files = nextBn.files.map((f, idx) =>
                idx === 0 ? { ...f, fx: nextBn.fx, fy: nextBn.fy } : f
              );
            }
            setDraft((prev) => ({
              ...prev,
              ui: {
                ...(prev.ui || {}),
                banner: nextBn,
              },
            }));
            const nextPrimary = Array.isArray(nextBn.files) && nextBn.files.length > 0 ? nextBn.files[0] : null;
            const nextCleanUrl = /^https:\/\/[^\s"'<>\\)]+$/i.test(String(nextBn.url || '').trim())
              ? String(nextBn.url || '').trim()
              : '';
            const nextSrc =
              nextBn.mode === 'url'
                ? nextCleanUrl
                : nextBn.mode === 'telegram'
                  ? nextPrimary?.previewUrl || (nextBn.hasFile ? nextBn.previewUrl : '')
                  : '';
            const nextNatRatio =
              nextBn.mode === 'telegram' && nextPrimary?.width > 0 && nextPrimary?.height > 0
                ? nextPrimary.width / nextPrimary.height
                : Number(nextBn.ratio || 0);
            const nextAspect =
              nextNatRatio > 0 ? Math.min(Math.max(Number(nextNatRatio.toFixed(3)), 2.5), 3.4) : 2.8;
            onPreviewAppearance?.({
              banner: {
                enabled: Boolean(nextSrc),
                src: nextSrc,
                fx: Math.min(Math.max(Math.round(Number(nextBn.fx ?? 50)), 0), 100),
                fy: Math.min(Math.max(Math.round(Number(nextBn.fy ?? 30)), 0), 100),
                aspectRatio: nextAspect,
              },
            });
          };
          const handleBannerFocalPick = (e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const nextFx = Math.min(Math.max(Math.round(((e.clientX - rect.left) / rect.width) * 100), 0), 100);
            const nextFy = Math.min(Math.max(Math.round(((e.clientY - rect.top) / rect.height) * 100), 0), 100);
            updateBanner({ fx: nextFx, fy: nextFy });
          };
          const rawCm = draft.ui?.comment || {};
          const cm = {
            ...DEFAULT_COMMENT_DRAFT,
            ...rawCm,
            top: {
              ...DEFAULT_COMMENT_DRAFT.top,
              ...(rawCm.top && typeof rawCm.top === 'object' ? rawCm.top : {}),
            },
            reply: {
              ...DEFAULT_COMMENT_DRAFT.reply,
              ...(rawCm.reply && typeof rawCm.reply === 'object' ? rawCm.reply : {}),
            },
          };
          const updateComment = (patch, { silent = false } = {}) => {
            if (!silent) haptic('light');
            const nextCm = {
              ...cm,
              ...patch,
              top: patch.top ? { ...cm.top, ...patch.top } : cm.top,
              reply: patch.reply ? { ...cm.reply, ...patch.reply } : cm.reply,
            };
            setDraft((prev) => ({
              ...prev,
              ui: {
                ...(prev.ui || {}),
                comment: nextCm,
              },
            }));
            onPreviewAppearance?.({ comment: nextCm });
          };
          const commentFallbackName = String(draft.profile?.displayName || 'RosePanel').trim() || 'RosePanel';
          const themeMeta = getThemePresetMeta(themePreset);
          const dockMeta = getDockStyleMeta(dockStyle);
          const petMeta = getPetSpeciesMeta(petSpecies);
          const turntableOn = isTurntableWidgetEnabled(petWidget);
          const petOn = isPetCompanionEnabled(petWidget, petSpecies);
          const widgetSummary = [
            turntableOn ? L('留声机', 'Vinyl') : '',
            petOn ? (isEn ? petMeta.nameEn || petMeta.name : petMeta.name) : '',
          ]
            .filter(Boolean)
            .join(' + ') || L('极简纯名片', 'Minimal Card');
          const updateAppearance = (patch, { silent = false } = {}) => {
            if (!silent) haptic('light');
            const nextLanguage = normalizeLanguage(patch.language ?? languagePref);
            const nextThemePreset = normalizeThemePreset(patch.themePreset ?? themePreset);
            const nextDockStyle = normalizeDockStyle(patch.dockStyle ?? dockStyle);
            const nextPetSpecies = normalizePetSpecies(patch.petSpecies ?? petSpecies);
            const nextPetWidget = normalizePetWidget(patch.petWidget ?? petWidget);
            const nextPetTabs = normalizePetTabs(patch.petTabs ?? petTabs);
            const nextPetGreeting =
              patch.petGreeting !== undefined ? String(patch.petGreeting).slice(0, 48) : petGreeting;
            setDraft((prev) => ({
              ...prev,
              ui: {
                ...(prev.ui || {}),
                language: nextLanguage,
                themePreset: nextThemePreset,
                dockStyle: nextDockStyle,
                petSpecies: nextPetSpecies,
                petWidget: nextPetWidget,
                petTabs: nextPetTabs,
                petGreeting: nextPetGreeting,
              },
            }));
            onPreviewAppearance?.({
              ...(patch.language !== undefined ? { language: nextLanguage } : {}),
              themePreset: nextThemePreset,
              dockStyle: nextDockStyle,
              petSpecies: nextPetSpecies,
              petWidget: nextPetWidget,
              petTabs: nextPetTabs,
              petGreeting: normalizePetGreeting(nextPetGreeting),
            });
          };
          const setTurntableEnabled = (nextOn) => {
            const nextWidget = nextOn
              ? petOn
                ? 'auto'
                : 'player'
              : petOn
                ? 'pet'
                : 'off';
            updateAppearance({ petWidget: nextWidget });
          };
          const selectPetSpecies = (nextSpecies) => {
            const clean = normalizePetSpecies(nextSpecies);
            const nextWidget =
              clean === 'off'
                ? turntableOn
                  ? 'player'
                  : 'off'
                : turntableOn
                  ? 'auto'
                  : 'pet';
            updateAppearance({ petSpecies: clean, petWidget: nextWidget });
          };
          const togglePetTab = (tabId) => {
            const exists = petTabs.includes(tabId);
            const next = exists ? petTabs.filter((id) => id !== tabId) : [...petTabs, tabId];
            updateAppearance({ petTabs: next });
          };
          const emblemModeLabel =
            emblem.type === 'tg_sticker'
              ? L('TG 贴纸', 'TG Sticker')
              : emblem.type === 'url'
                ? L('图片链接', 'Image URL')
                : L('内置玫瑰', 'Built-in Rose');
          const musicDraft = draft.music || { enabled: true, title: '最近在听', tracks: [] };
          const musicTrackList = Array.isArray(musicDraft.tracks) ? musicDraft.tracks : [];
          const musicBadgeLabel =
            musicDraft.enabled === false
              ? L(
                  `已隐藏${musicTrackList.length ? ` · ${musicTrackList.length} 首` : ''}`,
                  `Hidden${musicTrackList.length ? ` · ${musicTrackList.length}` : ''}`
                )
              : musicTrackList.length > 0
                ? L(`${musicTrackList.length} 首`, `${musicTrackList.length} tracks`)
                : L('转发音频即可添加', 'Forward audio to add');
          const splashStyle = draft.profile?.splash?.style || 'emblem';
          const splashStyleLabel =
            splashStyle === 'emoji'
              ? L('表情跳动', 'Bouncing Emoji')
              : splashStyle === 'skeleton'
                ? L('骨架屏', 'Skeleton')
                : L('徽章呼吸', 'Emblem Glow');
          const enableCheckin = Boolean(draft.community?.enableCheckin);
          const fullOrder = normalizeNavOrderDraft(draft.ui?.navOrder);
          const visibleOrder = fullOrder.filter((id) => id !== 'leaderboard' || enableCheckin);
          const navMeta = {
            profile: { label: enableCheckin ? L('票根', 'Ticket') : L('名片', 'Card'), note: '' },
            sites: { label: L('小站', 'Sites'), note: '' },
            probe: {
              label: L('探针', 'Probe'),
              note:
                draft.probe?.visibility === 'private'
                  ? L('仅自己可见', 'Private')
                  : !draft.probe?.url && !draft.probe?.demoMode
                    ? L('未配置', 'Not set')
                    : '',
            },
            visitors: { label: L('访客', 'Inbox'), note: L('仅站长', 'Owner') },
            leaderboard: { label: L('榜单', 'Ranks'), note: L('群签到访客可见', 'Check-in members') },
          };
          const defaultNavLabel = navMeta[visibleOrder[0]]?.label || L('名片', 'Card');
          const moveNavItem = (idx, delta) => {
            const targetIdx = idx + delta;
            if (targetIdx < 0 || targetIdx >= visibleOrder.length) return;
            const nextVisible = [...visibleOrder];
            [nextVisible[idx], nextVisible[targetIdx]] = [nextVisible[targetIdx], nextVisible[idx]];
            const hidden = fullOrder.filter((id) => !nextVisible.includes(id));
            const nextFull = [...nextVisible, ...hidden];
            setDraft((prev) => ({
              ...prev,
              ui: { ...(prev.ui || {}), navOrder: nextFull },
            }));
            haptic('light');
          };

          return (
            <>
              {/* Interface Language Card (Bilingual zh / en / auto) */}
              <div className="card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 700 }}>
                    <Globe size={15} color="var(--accent)" style={{ flexShrink: 0 }} />
                    <span>{L('面板界面语言 / Language', 'Interface Language / 界面语言')}</span>
                  </div>
                  <span className="pill rose" style={{ padding: '2px 8px', fontSize: 10.5 }}>
                    {isEn ? languageMeta.shortEn : languageMeta.short}
                  </span>
                </div>
                <div className="lang-option-grid">
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const selected = languagePref === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`lang-option-card ${selected ? 'selected' : ''}`}
                        aria-pressed={selected}
                        onClick={() => updateAppearance({ language: opt.id })}
                      >
                        <span className="lang-option-head">
                          <span className="lang-option-title">{isEn ? opt.labelEn : opt.label}</span>
                          {selected && <Check size={13} color="var(--accent)" strokeWidth={2.5} />}
                        </span>
                        <span className="lang-option-desc">{isEn ? opt.descEn : opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="hint-note" style={{ marginTop: 8 }}>
                  {localOverride
                    ? L(
                        '你当前已用顶部快捷按钮临时切换过语言；点选上方选项可实时预览，保存后将作为全站默认语言并清除本地临时覆盖。',
                        'You have an active local top-bar language toggle. Tap an option above to preview live; saving updates the default language and clears your local override.'
                      )
                    : L(
                        '决定访客首次打开面板时的默认语言；访客仍可随时点顶栏 EN / 中 按钮本地切换。',
                        'Sets the default language for visitors. Anyone can still switch locally anytime via the top-bar EN / 中 button.'
                      )}
                </div>
              </div>

              {/* Spotlight Card: Profile Top Image Banner (/settop) — kept prominent right below Language */}
              <div className={`card update-fork-card banner-spotlight-card ${bn.mode !== 'off' && bnPreviewSrc ? 'is-active' : ''}`}>
                <button
                  type="button"
                  className="update-collapse-head banner-spotlight-head"
                  aria-expanded={profilePanels.banner}
                  onClick={() => toggleProfilePanel('banner')}
                >
                  <span className="banner-spotlight-title-wrap">
                    <span className="banner-spotlight-icon" aria-hidden="true">
                      <ImageIcon size={15} strokeWidth={2.2} />
                    </span>
                    <span className="banner-spotlight-copy">
                      <span className="banner-spotlight-heading">
                        <span>{L('名片顶部图片签名栏', 'Profile Top Image Banner')}</span>
                        <span className="banner-spotlight-pill">
                          {bn.mode === 'telegram' && bn.hasFile
                            ? L('✓ 已开启 · TG 发图', '✓ On · TG Photo')
                            : bn.mode === 'url' && bnPreviewSrc
                              ? L('✓ 已开启 · 图片链接', '✓ On · Image URL')
                              : L('✨ /settop 传图', '✨ /settop Photo')}
                        </span>
                      </span>
                      <span className="banner-spotlight-sub">
                        {L('内嵌圆角画框 · 全宽名片 · 支持焦点调节与点击看原图', 'Inset rounded banner · Full-width card · Focal picker & lightbox')}
                      </span>
                    </span>
                  </span>
                  {profilePanels.banner ? (
                    <ChevronDown size={16} color="var(--accent)" style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} color="var(--accent)" style={{ flexShrink: 0 }} />
                  )}
                </button>

                {!profilePanels.banner && bn.mode !== 'off' && bnPreviewSrc && (
                  <button
                    type="button"
                    className="banner-spotlight-mini"
                    onClick={() => toggleProfilePanel('banner')}
                    aria-label={L('展开调整名片顶部图片签名栏焦点或换图', 'Expand to adjust banner focus or change image')}
                  >
                    <img
                      src={bnPreviewSrc}
                      alt=""
                      className="banner-spotlight-mini-img"
                      style={{ objectPosition: `${bn.fx}% ${bn.fy}%` }}
                      referrerPolicy="no-referrer"
                    />
                    <span className="banner-spotlight-mini-hint">
                      {L('点击展开调焦点 / 换图', 'Tap to adjust focus / replace')}
                    </span>
                  </button>
                )}

                {profilePanels.banner && (
                  <div className="update-fork-body">
                    <div className="wallpaper-settings-box">
                      <div className="pet-mode-row" style={{ marginBottom: 8 }}>
                        <button
                          type="button"
                          className={`pill ${bn.mode === 'off' ? 'rose' : ''}`}
                          style={{ cursor: 'pointer' }}
                          aria-pressed={bn.mode === 'off'}
                          onClick={() => updateBanner({ mode: 'off', clearFile: false })}
                        >
                          {bn.mode === 'off' ? '✓ ' : ''}{L('关闭', 'Off')}
                        </button>
                        <button
                          type="button"
                          className={`pill ${bn.mode === 'url' ? 'rose' : ''}`}
                          style={{ cursor: 'pointer' }}
                          aria-pressed={bn.mode === 'url'}
                          onClick={() => updateBanner({ mode: 'url', clearFile: false })}
                        >
                          {bn.mode === 'url' ? '✓ ' : ''}{L('图片链接', 'Image URL')}
                        </button>
                        <button
                          type="button"
                          className={`pill ${bn.mode === 'telegram' ? 'rose' : ''}`}
                          style={{ cursor: bn.hasFile ? 'pointer' : 'not-allowed', opacity: bn.hasFile ? 1 : 0.55 }}
                          disabled={!bn.hasFile}
                          aria-pressed={bn.mode === 'telegram'}
                          title={
                            bn.hasFile
                              ? L('使用通过 /settop 上传的 Telegram 图片', 'Use Telegram image uploaded via /settop')
                              : L('请先在机器人私聊发送 /settop 上传一张图片', 'Send /settop in Bot DM first to upload an image')
                          }
                          onClick={() => updateBanner({ mode: 'telegram', clearFile: false })}
                        >
                          {bn.mode === 'telegram' ? '✓ ' : ''}{L('TG 发图 (/settop)', 'TG Photo (/settop)')}
                        </button>
                      </div>

                      {!bn.hasFile && (
                        <div className="field-hint" style={{ marginBottom: 8 }}>
                          {L(
                            '想免图床直接换名片签名栏？在机器人私聊发 /settop 并发送横幅或三联拼图照片即可。',
                            'Want zero-host uploads? Send /settop with a horizontal photo or collage in Bot DM.'
                          )}
                        </div>
                      )}

                      {bn.mode === 'off' && bn.hasFile && (
                        <div className="wallpaper-saved-row">
                          <span>{L('已保留 /settop 上传的横幅，切回「TG 发图」即可复用', 'Uploaded /settop image kept; switch back anytime')}</span>
                          <button
                            type="button"
                            className="btn btn-soft btn-sm"
                            onClick={() => updateBanner({ mode: 'off', clearFile: true })}
                          >
                            {L('彻底清除', 'Remove')}
                          </button>
                        </div>
                      )}

                      {bn.mode === 'url' && (
                        <div className="field" style={{ marginBottom: 8 }}>
                          <input
                            type="url"
                            className="input"
                            style={{ fontSize: 12.5 }}
                            placeholder={L(
                              '填写单张静态 https:// 图片直链（建议宽横幅或三联拼图，不支持随机图接口）',
                              'Enter a single static https:// image URL (horizontal banner or collage recommended)'
                            )}
                            value={bn.url || ''}
                            onChange={(e) => updateBanner({ url: e.target.value }, { silent: true })}
                          />
                        </div>
                      )}

                      {bn.mode === 'telegram' && bn.hasFile && (
                        <div className="wallpaper-saved-row" style={{ marginBottom: 8 }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                              {L('已保存 Telegram 名片签名横幅', 'Telegram Profile Banner Saved')}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {L('私聊机器人再发 /settop 可直接替换图片', 'Send /settop in Bot DM to replace')}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-soft btn-sm"
                            onClick={() => updateBanner({ mode: 'off', clearFile: true })}
                          >
                            {L('彻底清除', 'Clear')}
                          </button>
                        </div>
                      )}

                      {bn.mode !== 'off' && bnPreviewSrc && (
                        <div className="banner-focal-section">
                          <div className="banner-focal-grid">
                            <div className="banner-focal-col">
                              <div className="banner-focal-caption">
                                <span>{L('轻点图中人脸/主体定焦点', 'Tap face / subject to set focus')}</span>
                                <span>{bn.fx}% · {bn.fy}%</span>
                              </div>
                              <div className="banner-focal-stage-wrap">
                                <div
                                  className="banner-focal-stage"
                                  role="button"
                                  tabIndex={0}
                                  aria-label={L('点击图片设置焦点位置', 'Click image to choose focal point')}
                                  onClick={handleBannerFocalPick}
                                >
                                  <img
                                    src={bnPreviewSrc}
                                    alt=""
                                    className="banner-focal-source"
                                    referrerPolicy="no-referrer"
                                    onLoad={(e) => {
                                      const nw = e.currentTarget?.naturalWidth || 0;
                                      const nh = e.currentTarget?.naturalHeight || 0;
                                      const urlWasEdited =
                                        String(bn.url || '').trim() !== String(adminConfig?.ui?.banner?.url || '').trim();
                                      if (bn.mode === 'url' && urlWasEdited && nw > 0 && nh > 0) {
                                        const detected = Number((nw / nh).toFixed(3));
                                        if (Math.abs(detected - Number(bn.ratio || 0)) > 0.02) {
                                          updateBanner({ ratio: detected }, { silent: true });
                                        }
                                      }
                                    }}
                                  />
                                  <span
                                    className="banner-focal-pin"
                                    style={{ left: `${bn.fx}%`, top: `${bn.fy}%` }}
                                    aria-hidden="true"
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="banner-focal-col">
                              <div className="banner-focal-caption">
                                <span>{L('名片画框实效预览', 'Card Frame Preview')}</span>
                                <span>{bnPreviewRatio.toFixed(1)}:1</span>
                              </div>
                              <div className="banner-preview-card">
                                <div
                                  className="banner-preview-frame"
                                  style={{ aspectRatio: String(bnPreviewRatio) }}
                                >
                                  <img
                                    src={bnPreviewSrc}
                                    alt=""
                                    className="banner-preview-img"
                                    style={{ objectPosition: `${bn.fx}% ${bn.fy}%` }}
                                    referrerPolicy="no-referrer"
                                  />
                                </div>
                                <div className="banner-preview-stub" aria-hidden="true">
                                  <span className="banner-preview-avatar" />
                                  <div className="banner-preview-lines">
                                    <span />
                                    <span />
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="banner-focal-presets">
                            {[
                              { label: L('护人头（默认）', 'Portrait (Default)'), fx: 50, fy: 30 },
                              { label: L('靠顶', 'Top'), fx: 50, fy: 15 },
                              { label: L('居中', 'Center'), fx: 50, fy: 50 },
                            ].map((preset) => {
                              const active = bn.fx === preset.fx && bn.fy === preset.fy;
                              return (
                                <button
                                  key={preset.label}
                                  type="button"
                                  className={`pill ${active ? 'rose' : ''}`}
                                  style={{ cursor: 'pointer', fontSize: 11, padding: '3px 9px' }}
                                  onClick={() => updateBanner({ fx: preset.fx, fy: preset.fy })}
                                >
                                  {preset.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="field-hint" style={{ marginTop: 8 }}>
                        {L(
                          '开启横幅后自动隐藏原「个人名片」侧栏并全宽平铺文案与按钮，右上角保留徽章；自动锁定 2.5:1～3.4:1 画幅防裁头，点击可看原图。',
                          'Enabling a banner switches the card to full-width layout with the emblem in the header (hiding the stub label), locks 2.5:1–3.4:1 framing, and opens full image on tap.'
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Spotlight Card 2: Witty Comment-Reply Signature (Douyin/Xiaohongshu style) */}
              <div className={`card update-fork-card comment-spotlight-card ${cm.enabled ? 'is-active' : ''}`}>
                <button
                  type="button"
                  className="update-collapse-head banner-spotlight-head"
                  aria-expanded={profilePanels.comment}
                  onClick={() => toggleProfilePanel('comment')}
                >
                  <span className="banner-spotlight-title-wrap">
                    <span className="banner-spotlight-icon comment-spotlight-icon" aria-hidden="true">
                      <MessageSquare size={15} strokeWidth={2.2} />
                    </span>
                    <span className="banner-spotlight-copy">
                      <span className="banner-spotlight-heading">
                        <span>{L('神评楼中楼签名', 'Comment-Reply Signature')}</span>
                        <span className="banner-spotlight-pill">
                          {cm.enabled ? L('✓ 已开启', '✓ On') : L('✨ 搞笑互动', '✨ Fun')}
                        </span>
                      </span>
                      <span className="banner-spotlight-sub">
                        {L(
                          '可与顶部横幅共存 · 访客可点赞 +1 · 开启后点名片右上角 ✎ 随时改上下两句',
                          'Works with top banner · Interactive likes · Tap ✎ on card to edit lines anytime'
                        )}
                      </span>
                    </span>
                  </span>
                  {profilePanels.comment ? (
                    <ChevronDown size={16} color="var(--accent)" style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} color="var(--accent)" style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.comment && (
                  <div className="update-fork-body">
                    <label className="toggle-row" style={{ marginBottom: 10, cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>
                          {L('在名片下方展示神评楼中楼签名', 'Show comment-reply signature below card')}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {L('开启后可直接点名片评论右上角 ✎ 随时改词，不用每次进设置', 'Once enabled, tap ✎ on the card to edit lines in 2 seconds')}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(cm.enabled)}
                        onChange={(e) => updateComment({ enabled: e.target.checked })}
                      />
                    </label>

                    <div style={{ marginBottom: 10 }}>
                      <CommentSignatureCard
                        comment={cm}
                        avatarSrc={ownerAvatarUrl}
                        fallbackName={commentFallbackName}
                        previewOnly
                      />
                    </div>

                    <div className="field-label" style={{ marginBottom: 6 }}>
                      {L('一键套用神评梗', 'Quick Presets')}
                    </div>
                    <div className="comment-preset-row" style={{ marginBottom: 10 }}>
                      {COMMENT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className="pill comment-preset-chip"
                          onClick={() =>
                            updateComment({
                              enabled: true,
                              top: { text: isEn ? preset.topTextEn : preset.topText, likes: preset.topLikes },
                              reply: { text: isEn ? preset.replyTextEn : preset.replyText, likes: preset.replyLikes },
                            })
                          }
                        >
                          {isEn ? preset.labelEn : preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="field" style={{ marginBottom: 8 }}>
                      <label className="field-label">{L('上面那句（主评）', 'Top Comment')}</label>
                      <input
                        className="input"
                        maxLength={120}
                        value={cm.top?.text || ''}
                        onChange={(e) => updateComment({ top: { text: e.target.value } }, { silent: true })}
                        placeholder={L('例如：你在学术界对我毫无威胁', 'e.g. You pose zero threat to me in academia')}
                      />
                    </div>

                    <div className="field" style={{ marginBottom: 10 }}>
                      <label className="field-label">{L('下面那句（楼中楼回复 · 留空则只显示一条）', 'Nested Reply (optional)')}</label>
                      <input
                        className="input"
                        maxLength={120}
                        value={cm.reply?.text || ''}
                        onChange={(e) => updateComment({ reply: { text: e.target.value } }, { silent: true })}
                        placeholder={L('例如：但在教育界能让我身败名裂', 'e.g. Yet you could ruin me in education')}
                      />
                    </div>

                    <div className="comment-more-box">
                      <button
                        type="button"
                        className="update-collapse-head"
                        aria-expanded={commentMoreOpen}
                        onClick={() => {
                          haptic('light');
                          setCommentMoreOpen((v) => !v);
                        }}
                      >
                        <span className="update-collapse-title" style={{ fontSize: 12 }}>
                          <span>{L('更多细节（昵称 · 时间属地 · 初始点赞数）', 'More (Name · Location · Likes)')}</span>
                        </span>
                        {commentMoreOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>

                      {commentMoreOpen && (
                        <div style={{ marginTop: 10 }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                            <div>
                              <label className="field-label">{L('主评昵称（留空用名片名）', 'Top Name (opt)')}</label>
                              <input
                                className="input"
                                maxLength={32}
                                value={cm.name || ''}
                                onChange={(e) => updateComment({ name: e.target.value }, { silent: true })}
                                placeholder={commentFallbackName}
                              />
                            </div>
                            <div>
                              <label className="field-label">{L('回复昵称（留空同上）', 'Reply Name (opt)')}</label>
                              <input
                                className="input"
                                maxLength={32}
                                value={cm.replyName || ''}
                                onChange={(e) => updateComment({ replyName: e.target.value }, { silent: true })}
                                placeholder={cm.name || commentFallbackName}
                              />
                            </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                            <div>
                              <label className="field-label">{L('时间与 IP 属地', 'Time & Location')}</label>
                              <input
                                className="input"
                                maxLength={28}
                                value={cm.meta ?? ''}
                                onChange={(e) => updateComment({ meta: e.target.value }, { silent: true })}
                                placeholder={L('3小时前 日本', '3h ago · Tokyo')}
                              />
                            </div>
                            <div>
                              <label className="field-label">{L('回复时间属地（留空同上）', 'Reply Meta (opt)')}</label>
                              <input
                                className="input"
                                maxLength={28}
                                value={cm.replyMeta || ''}
                                onChange={(e) => updateComment({ replyMeta: e.target.value }, { silent: true })}
                                placeholder={cm.meta || L('3小时前 日本', '3h ago · Tokyo')}
                              />
                            </div>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                            <div>
                              <label className="field-label">{L('上方初始点赞数', 'Top Likes')}</label>
                              <input
                                className="input"
                                type="number"
                                min={0}
                                max={9999999}
                                value={cm.top?.likes ?? 0}
                                onChange={(e) =>
                                  updateComment(
                                    { top: { likes: Math.max(0, Math.trunc(Number(e.target.value) || 0)) } },
                                    { silent: true }
                                  )
                                }
                              />
                            </div>
                            <div>
                              <label className="field-label">{L('下方初始点赞数', 'Reply Likes')}</label>
                              <input
                                className="input"
                                type="number"
                                min={0}
                                max={9999999}
                                value={cm.reply?.likes ?? 0}
                                onChange={(e) =>
                                  updateComment(
                                    { reply: { likes: Math.max(0, Math.trunc(Number(e.target.value) || 0)) } },
                                    { silent: true }
                                  )
                                }
                              />
                            </div>
                          </div>

                          <label className="toggle-row" style={{ marginBottom: 0, cursor: 'pointer' }}>
                            <div>
                              <div style={{ fontSize: 12, fontWeight: 600 }}>
                                {L('在楼中楼回复昵称旁显示「作者」小标签', 'Show "Author" pill on nested reply')}
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={Boolean(cm.showAuthorTag)}
                              onChange={(e) => updateComment({ showAuthorTag: e.target.checked })}
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Core Profile Card (always expanded — most frequently edited) */}
              <div className="card">
                <div className="field">
                  <label className="field-label">{L('显示昵称（顶栏标题）', 'Display Name (Top Bar Title)')}</label>
                  <input
                    className="input"
                    value={draft.profile.displayName}
                    onChange={(e) => updateField('profile', 'displayName', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label">
                    {L('Bot / 个人账号标识（名片主标题，留空则显示昵称）', 'Bot / Handle (Card Headline; falls back to display name)')}
                  </label>
                  <input
                    className="input"
                    value={draft.profile.handle}
                    onChange={(e) => updateField('profile', 'handle', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label">
                    {L('当前状态文案（点名片页状态胶囊也可一键切场景）', 'Status Text (also 1-tap switchable from the card pill)')}
                  </label>
                  <input
                    className="input"
                    maxLength={48}
                    value={draft.profile.statusText}
                    onChange={(e) => updateField('profile', 'statusText', e.target.value)}
                    placeholder={L('例如：在线营业中 / 写代码中 / 度假中', 'e.g. Online & Available / Coding / On Vacation')}
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {STATUS_TONE_OPTIONS.map((opt) => {
                      const activeTone = normalizeStatusTone(draft.profile.statusTone) === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className={`pill ${activeTone ? opt.dotClass : ''}`}
                          style={{ cursor: 'pointer', fontSize: 11 }}
                          onClick={() => {
                            haptic('light');
                            updateField('profile', 'statusTone', opt.id);
                          }}
                        >
                          <span className="dot" />
                          {isEn ? opt.labelEn || opt.label : opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="status-sticker-strip" style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className={`status-sticker-opt ${!normalizeStatusSticker(draft.profile.statusSticker) ? 'selected' : ''}`}
                      onClick={() => {
                        haptic('light');
                        updateField('profile', 'statusSticker', '');
                      }}
                    >
                      <span className="dot" style={{ color: 'var(--accent)' }} />
                      <span>{L('圆点', 'Dot')}</span>
                    </button>
                    {STATUS_STICKERS.map((st) => {
                      const activeSt = normalizeStatusSticker(draft.profile.statusSticker) === st.id;
                      const stLabel = isEn ? st.labelEn || st.label : st.label;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          className={`status-sticker-opt ${activeSt ? 'selected' : ''}`}
                          title={stLabel}
                          onClick={() => {
                            haptic('light');
                            updateField('profile', 'statusSticker', st.id);
                          }}
                        >
                          <img src={getStatusStickerUrl(st.id)} alt={stLabel} className="status-sticker-icon lg" />
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="field">
                  <label className="field-label">{L('个人简介', 'Bio / Tagline')}</label>
                  <textarea
                    className="textarea"
                    value={draft.profile.tagline}
                    onChange={(e) => updateField('profile', 'tagline', e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label">
                    {L('名片头像来源（站长与访客看到一致，不暴露数字 UID）', 'Card Avatar Source (consistent for visitors, never leaks UID)')}
                  </label>
                  <select
                    className="input"
                    value={draft.profile.avatarMode || (draft.profile.avatarUrl ? 'custom' : 'bot')}
                    onChange={(e) => updateField('profile', 'avatarMode', e.target.value)}
                  >
                    <option value="bot">
                      {L('🤖 自动同步机器人头像（默认推荐，隐藏私人主号）', '🤖 Sync Bot Avatar (Recommended, hides personal account)')}
                    </option>
                    <option value="owner">
                      {L('👤 自动同步站长本人 TG 头像（服务端隐匿代理）', '👤 Sync Owner Telegram Avatar (Server-proxied)')}
                    </option>
                    <option value="custom">
                      {L('🖼️ 自定义头像图片链接', '🖼️ Custom Avatar Image URL')}
                    </option>
                  </select>
                </div>
                {(draft.profile.avatarMode === 'custom' || (!draft.profile.avatarMode && draft.profile.avatarUrl)) && (
                  <div className="field">
                    <label className="field-label">
                      {L('自定义头像图片链接（支持 https:// 图床直链）', 'Custom Avatar Image URL (https:// direct image link)')}
                    </label>
                    <input
                      className="input"
                      value={draft.profile.avatarUrl}
                      onChange={(e) => updateField('profile', 'avatarUrl', e.target.value)}
                      placeholder="https://..."
                    />
                  </div>
                )}
                <div className="field">
                  <label className="field-label">{L('置顶公告（留空则隐藏）', 'Pinned Announcement (leave blank to hide)')}</label>
                  <input
                    className="input"
                    value={draft.profile.notice}
                    onChange={(e) => updateField('profile', 'notice', e.target.value)}
                    placeholder={L('可选：向访客展示一条置顶公告', 'Optional: show a pinned notice to visitors')}
                  />
                </div>
                <div className="field">
                  <label className="field-label">{L('个人标签（可选，逗号或空格分隔）', 'Profile Tags (optional, comma or space separated)')}</label>
                  <input
                    className="input"
                    value={draft.profile.tags || ''}
                    onChange={(e) => updateField('profile', 'tags', e.target.value)}
                    placeholder={L('例如：VPS 折腾, 自托管, 开源, ACG', 'e.g. Homelab, Self-Hosted, Open Source, ACG')}
                  />
                </div>

                <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span className="field-label" style={{ margin: 0 }}>{L('社交与联系方式', 'Social & Contact Links')}</span>
                    <button className="btn btn-soft btn-sm" onClick={handleAddSocial}>
                      <Plus size={13} /> {L('添加', 'Add')}
                    </button>
                  </div>
                  {(draft.profile.socials || []).map((soc, idx) => (
                    <div
                      key={soc.id || idx}
                      style={{
                        background: 'var(--bg-subtle)',
                        borderRadius: 14,
                        padding: 10,
                        marginBottom: 8,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                        <input
                          className="input"
                          style={{ background: 'var(--bg-elevated)' }}
                          value={soc.label}
                          placeholder={L('名称', 'Label')}
                          onChange={(e) => handleUpdateSocial(idx, 'label', e.target.value)}
                        />
                        <button className="icon-btn" onClick={() => handleRemoveSocial(idx)}>
                          <Trash2 size={14} color="var(--red)" />
                        </button>
                      </div>
                      <input
                        className="input"
                        style={{ background: 'var(--bg-elevated)', marginBottom: 6 }}
                        value={soc.value}
                        placeholder={L('展示文字', 'Display text')}
                        onChange={(e) => handleUpdateSocial(idx, 'value', e.target.value)}
                      />
                      <input
                        className="input"
                        style={{ background: 'var(--bg-elevated)' }}
                        value={soc.url}
                        placeholder={L('跳转 URL（留空则点击复制）', 'Target URL (leave blank to copy on tap)')}
                        onChange={(e) => handleUpdateSocial(idx, 'url', e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Collapsible 0: Theme Palette & Bottom Dock Style */}
              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={profilePanels.appearance}
                  onClick={() => toggleProfilePanel('appearance')}
                >
                  <span className="update-collapse-title">
                    <Palette size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
                    <span>{L('主题配色、壁纸与小组件', 'Theme, Wallpaper & Widgets')}</span>
                    <span className="update-collapse-badge">
                      {isEn ? themeMeta.nameEn || themeMeta.name : themeMeta.name} · {isEn ? dockMeta.nameEn || dockMeta.name : dockMeta.name} · {widgetSummary}
                    </span>
                  </span>
                  {profilePanels.appearance ? (
                    <ChevronDown size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.appearance && (
                  <div className="update-fork-body">
                    <div className="field-label" style={{ marginBottom: 8 }}>
                      {L('面板配色主题（点击实时预览，自动适配日间 / 夜间模式，访客同步可见）', 'Color Theme (live preview, adapts to Day/Night, synced for visitors)')}
                    </div>
                    <div className="theme-preset-grid">
                      {THEME_PRESETS.map((preset) => {
                        const selected = themePreset === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className={`theme-preset-card ${selected ? 'selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => updateAppearance({ themePreset: preset.id })}
                          >
                            <span
                              className={`theme-swatch-dot ${preset.patternClass || ''}`}
                              style={{ '--sw': preset.swatch, '--sw-soft': preset.swatchSoft }}
                            >
                              {selected && <Check size={13} color="#fff" strokeWidth={2.6} />}
                            </span>
                            <span className="theme-preset-meta">
                              <span className="theme-preset-name">{isEn ? preset.nameEn || preset.name : preset.name}</span>
                              <span className="theme-preset-desc">{isEn ? preset.descEn || preset.desc : preset.desc}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="field-label" style={{ marginTop: 14, marginBottom: 8 }}>
                      {L('底部导航栏质感', 'Bottom Navigation Dock Style')}
                    </div>
                    <div className="dock-style-grid">
                      {DOCK_STYLES.map((opt) => {
                        const selected = dockStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`dock-style-card ${selected ? 'selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => updateAppearance({ dockStyle: opt.id })}
                          >
                            <div className="dock-preview-stage" aria-hidden="true">
                              <div className={`dock-preview-pill ${opt.id}`}>
                                <span className="dock-preview-seg active" />
                                <span className="dock-preview-seg" />
                                <span className="dock-preview-seg" />
                                <span className="dock-preview-seg" />
                              </div>
                            </div>
                            <div>
                              <div className="theme-preset-name">{isEn ? opt.nameEn || opt.name : opt.name}</div>
                              <div className="theme-preset-desc">{isEn ? opt.descEn || opt.desc : opt.desc}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="field-label" style={{ marginTop: 16, marginBottom: 8 }}>
                      {L('自定义背景壁纸（支持懒加载与日夜联动）', 'Custom Wallpaper (Lazy-Loaded & Daylight-Synced)')}
                    </div>
                    <div className="wallpaper-settings-box">
                      <div className="pet-mode-row" style={{ marginBottom: 8 }}>
                        <button
                          type="button"
                          className={`pill ${wp.mode === 'off' ? 'rose' : ''}`}
                          style={{ cursor: 'pointer' }}
                          aria-pressed={wp.mode === 'off'}
                          onClick={() => updateWallpaper({ mode: 'off', clearFile: false })}
                        >
                          {wp.mode === 'off' ? '✓ ' : ''}{L('关闭', 'Off')}
                        </button>
                        <button
                          type="button"
                          className={`pill ${wp.mode === 'url' ? 'rose' : ''}`}
                          style={{ cursor: 'pointer' }}
                          aria-pressed={wp.mode === 'url'}
                          onClick={() => updateWallpaper({ mode: 'url', clearFile: false })}
                        >
                          {wp.mode === 'url' ? '✓ ' : ''}{L('图片链接', 'Image URL')}
                        </button>
                        <button
                          type="button"
                          className={`pill ${wp.mode === 'telegram' ? 'rose' : ''}`}
                          style={{ cursor: wp.hasFile ? 'pointer' : 'not-allowed', opacity: wp.hasFile ? 1 : 0.55 }}
                          disabled={!wp.hasFile}
                          aria-pressed={wp.mode === 'telegram'}
                          title={
                            wp.hasFile
                              ? L('使用通过 /setbg 上传的 Telegram 图片', 'Use Telegram image uploaded via /setbg')
                              : L('请先在机器人私聊发送 /setbg 上传一张图片', 'Send /setbg in Bot DM first to upload an image')
                          }
                          onClick={() => updateWallpaper({ mode: 'telegram', clearFile: false })}
                        >
                          {wp.mode === 'telegram' ? '✓ ' : ''}{L('TG 发图 (/setbg)', 'TG Photo (/setbg)')}
                        </button>
                      </div>

                      {!wp.hasFile && (
                        <div className="field-hint" style={{ marginBottom: 8 }}>
                          {L(
                            '想直接用 Telegram 传壁纸？在机器人私聊发 /setbg 并发送照片即可，无需外部图床。',
                            'Want zero-host uploads? Send /setbg with a photo in Bot DM — no external image host needed.'
                          )}
                        </div>
                      )}

                      {wp.mode === 'off' && wp.hasFile && (
                        <div className="wallpaper-saved-row">
                          <span>{L('已保留 /setbg 上传的壁纸，切回「TG 发图」即可复用', 'Uploaded /setbg wallpaper kept; switch back anytime')}</span>
                          <button
                            type="button"
                            className="btn btn-soft btn-sm"
                            onClick={() => updateWallpaper({ mode: 'off', clearFile: true })}
                          >
                            {L('彻底清除', 'Remove')}
                          </button>
                        </div>
                      )}

                      {wp.mode === 'url' && (
                        <div className="field" style={{ marginBottom: 10 }}>
                          <textarea
                            className="textarea"
                            rows={3}
                            style={{ minHeight: 72, fontSize: 12.5, lineHeight: 1.5 }}
                            placeholder={L(
                              '支持填单条随机壁纸接口（如 https://.../random-bg/xiaohongshu），或每行一个图片直链（最多 20 张随机轮换）',
                              'Enter a random wallpaper API URL, or multiple https:// image URLs (one per line, up to 20)'
                            )}
                            value={wp.url || ''}
                            onChange={(e) => updateWallpaper({ url: e.target.value }, { silent: true })}
                          />
                        </div>
                      )}

                      {wp.mode === 'telegram' && wp.hasFile && (
                        <div style={{ marginBottom: 10 }}>
                          <div className="wallpaper-saved-row">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
                                {L(
                                  `已上传 ${wpFiles.length || 1} 张 Telegram 壁纸（最多 12 张）`,
                                  `${wpFiles.length || 1} Telegram Wallpaper(s) Saved (max 12)`
                                )}
                              </div>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                {L('私聊机器人再发 /setbg 可继续追加随机图库', 'Send /setbg in Bot DM to add more')}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-soft btn-sm"
                              onClick={() => updateWallpaper({ mode: 'off', clearFile: true })}
                            >
                              {L('清空全部', 'Clear All')}
                            </button>
                          </div>
                          {wpFiles.length > 0 && (
                            <div className="wallpaper-gallery-grid">
                              {wpFiles.map((f) => (
                                <div key={f.id} className="wallpaper-gallery-item">
                                  <img
                                    src={f.previewUrl}
                                    alt=""
                                    className="wallpaper-gallery-img"
                                    referrerPolicy="no-referrer"
                                  />
                                  <button
                                    type="button"
                                    className="wallpaper-gallery-del"
                                    title={L('移除此壁纸', 'Remove wallpaper')}
                                    onClick={() => updateWallpaper({ removeSingleId: f.id })}
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {wp.mode !== 'off' && (
                        <>
                          <div className="field-label" style={{ marginTop: 4, marginBottom: 6 }}>
                            {L('生效页面', 'Active Scope')}
                          </div>
                          <div className="pet-mode-row" style={{ marginBottom: 10 }}>
                            <button
                              type="button"
                              className={`pill ${wp.scope !== 'all' ? 'rose' : ''}`}
                              style={{ cursor: 'pointer' }}
                              aria-pressed={wp.scope !== 'all'}
                              onClick={() => updateWallpaper({ scope: 'probe' })}
                            >
                              {wp.scope !== 'all' ? '✓ ' : ''}{L('仅探针页（推荐 · 首屏零拖慢）', 'Probe Tab Only (Zero 1st-paint cost)')}
                            </button>
                            <button
                              type="button"
                              className={`pill ${wp.scope === 'all' ? 'rose' : ''}`}
                              style={{ cursor: 'pointer' }}
                              aria-pressed={wp.scope === 'all'}
                              onClick={() => updateWallpaper({ scope: 'all' })}
                            >
                              {wp.scope === 'all' ? '✓ ' : ''}{L('全站页面', 'All Tabs')}
                            </button>
                          </div>

                          <div className="list-row" style={{ padding: '8px 0', marginBottom: 8 }}>
                            <div className="row-main">
                              <div className="row-title" style={{ fontSize: 13 }}>
                                {L('每次打开随机换图', 'Randomize on Each Open')}
                              </div>
                              <div className="row-desc wrap">
                                {L(
                                  '自动为随机接口穿透缓存，多图时自动防连抽重复，并在探针页显示 🔀 一键换图按钮',
                                  'Cache-busts random API URLs, avoids repeating multi-image pools, and adds a Shuffle button on Probe tab'
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              className={`switch ${wp.random !== false ? 'on' : ''}`}
                              onClick={() => updateWallpaper({ random: wp.random === false })}
                            >
                              <span className="switch-knob" />
                            </button>
                          </div>

                          <div className="wallpaper-slider-row">
                            <div className="wallpaper-slider-head">
                              <span>{L('背景模糊度（0 = 原图高清）', 'Background Blur (0 = Sharp)')}</span>
                              <span>{wp.blur}px</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={16}
                              step={1}
                              value={wp.blur}
                              onChange={(e) => updateWallpaper({ blur: Number(e.target.value) }, { silent: true })}
                            />
                          </div>

                          <div className="wallpaper-slider-row">
                            <div className="wallpaper-slider-head">
                              <span>{L('遮罩浓度（0% = 完全透亮，日夜自动变色）', 'Overlay Veil (0% = Clear, Day/Night Synced)')}</span>
                              <span>{wp.veil}%</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={80}
                              step={2}
                              value={wp.veil}
                              onChange={(e) => updateWallpaper({ veil: Number(e.target.value) }, { silent: true })}
                            />
                          </div>

                          <div className="field-hint" style={{ marginTop: 6 }}>
                            {L(
                              '建议直接发普通照片给 /setbg 或使用 ≤ 2K WebP 外链，手机端清晰度肉眼同 5K 但显存省 75%、滚动不掉帧。',
                              'Tip: Use a regular Telegram photo via /setbg or a <=2K WebP URL — visually identical to 5K on phones with 75% less VRAM.'
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="field-label" style={{ marginTop: 16, marginBottom: 8 }}>
                      {L('迷你黑胶留声机（名片左下角站内播放器，可独立开关）', 'Mini Vinyl Turntable (in-card audio player, toggle independently)')}
                    </div>
                    <div className="pet-mode-row">
                      <button
                        type="button"
                        className={`pill ${turntableOn ? 'rose' : ''}`}
                        style={{ cursor: 'pointer' }}
                        aria-pressed={turntableOn}
                        onClick={() => setTurntableEnabled(true)}
                      >
                        {turntableOn ? '✓ ' : ''}{L('开启留声机', 'Enable Turntable')}
                      </button>
                      <button
                        type="button"
                        className={`pill ${!turntableOn ? 'rose' : ''}`}
                        style={{ cursor: 'pointer' }}
                        aria-pressed={!turntableOn}
                        onClick={() => setTurntableEnabled(false)}
                      >
                        {!turntableOn ? '✓ ' : ''}{L('关闭留声机（点歌直发私聊）', 'Disable (Send Tracks to DM)')}
                      </button>
                    </div>
                    <div className="hint-note" style={{ marginTop: 6 }}>
                      {turntableOn
                        ? L(
                            '有 ≤20MB 可试听歌曲时在名片左下角显示；超 20MB 或无损曲目会自动显示为「私聊听」直发机器人原音质。',
                            'Shown on the card when ≤20MB streamable tracks exist; larger or lossless tracks show a "Send to DM" button for original audio.'
                          )
                        : L(
                            '已关闭站内留声机，右侧「最近在听」点击后直接把原音质音频发到机器人私聊（支持 2GB 无损与锁屏播放）。',
                            'In-app turntable is off. Tapping tracks in your playlist sends original audio directly to Bot DM (supports up to 2GB lossless & lock-screen playback).'
                          )}
                    </div>

                    <div className="field-label" style={{ marginTop: 14, marginBottom: 8 }}>
                      {L('像素小宠物（可选装饰，默认关闭以兼顾低端机流畅度）', 'Pixel Companion Pet (optional, off by default for smoothness)')}
                    </div>
                    <div className="pet-species-grid">
                      {PET_SPECIES_OPTIONS.map((opt) => {
                        const selected = (petOn ? petSpecies : 'off') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`pet-species-card ${selected ? 'selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => selectPetSpecies(opt.id)}
                          >
                            <span className="pet-species-emoji" aria-hidden="true">
                              {opt.emoji}
                            </span>
                            <span className="pet-species-meta">
                              <span className="theme-preset-name">{isEn ? opt.nameEn || opt.name : opt.name}</span>
                              <span className="theme-preset-desc">{isEn ? opt.descEn || opt.desc : opt.desc}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {petOn && (
                      <>
                        <div className="field-label" style={{ marginTop: 12, marginBottom: 6 }}>
                          {L('宠物允许出没的页面（切换页面时会跟着溜达过去，默认避开访客页）', 'Pages Pet Can Roam (follows tab switches, avoids Inbox by default)')}
                        </div>
                        <div className="pet-tab-pills">
                          {PET_TAB_OPTIONS.map((t) => {
                            const active = petTabs.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                className={`pill ${active ? 'rose' : ''}`}
                                style={{ cursor: 'pointer' }}
                                aria-pressed={active}
                                onClick={() => togglePetTab(t.id)}
                              >
                                {active ? '✓ ' : ''}
                                {isEn ? t.labelEn || t.label : t.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="field" style={{ marginTop: 12, marginBottom: 2 }}>
                          <label className="field-label">
                            {L('戳一戳小宠物的专属台词（可选，留空按昼夜/听歌自动冒泡）', 'Custom Poke Bubble Line (optional; auto day/music lines when blank)')}
                          </label>
                          <input
                            className="input"
                            maxLength={48}
                            value={petGreeting}
                            onChange={(e) => updateAppearance({ petGreeting: e.target.value }, { silent: true })}
                            placeholder={L('例如：主人正在认真写代码，有事留言就行～', 'e.g. Owner is coding—leave a message anytime!')}
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Collapsible 1: Ticket Stub Emblem Picker */}
              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={profilePanels.emblem}
                  onClick={() => toggleProfilePanel('emblem')}
                >
                  <span className="update-collapse-title">
                    <Sparkles size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
                    <span>{L('名片主徽章', 'Card Emblem')}</span>
                    <span className="update-collapse-badge">{emblemModeLabel}</span>
                  </span>
                  {profilePanels.emblem ? (
                    <ChevronDown size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.emblem && (
                  <div className="update-fork-body">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12 }}>
                      <div
                        style={{
                          width: 72,
                          height: 72,
                          borderRadius: 18,
                          background: 'var(--bg-subtle)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <TicketEmblem emblem={emblem} size={60} />
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {[
                          { id: 'builtin', label: L('内置玫瑰', 'Built-in') },
                          { id: 'tg_sticker', label: L('TG 贴纸·表情', 'TG Sticker') },
                          { id: 'url', label: L('图片链接', 'Image URL') },
                        ].map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            className={`pill ${emblem.type === mode.id ? 'rose' : ''}`}
                            style={{ cursor: 'pointer' }}
                            onClick={() => updateEmblem({ type: mode.id })}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {emblem.type === 'builtin' && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                        {[
                          { id: 'owner', label: L('玫瑰花瓣', 'Rose Petal') },
                          { id: 'bottle', label: L('水晶药水瓶', 'Crystal Bottle') },
                          { id: 'crown', label: L('星辰皇冠', 'Star Crown') },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={`sticker-cell ${emblem.variant === opt.id ? 'selected' : ''}`}
                            onClick={() => updateEmblem({ type: 'builtin', variant: opt.id })}
                          >
                            <TicketEmblem emblem={{ type: 'builtin', variant: opt.id }} size={44} />
                            <span style={{ fontSize: 11, marginTop: 4 }}>{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {emblem.type === 'url' && (
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field-label">{L('透明底 PNG / WebP / GIF 图片链接', 'Transparent PNG / WebP / GIF Image URL')}</label>
                        <input
                          className="input"
                          value={emblem.url || ''}
                          onChange={(e) => updateEmblem({ type: 'url', url: e.target.value })}
                          placeholder="https://example.com/badge.webp"
                        />
                      </div>
                    )}

                    {emblem.type === 'tg_sticker' && (
                      <div>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--accent)',
                            background: 'var(--accent-soft)',
                            borderRadius: 12,
                            padding: '8px 10px',
                            marginBottom: 10,
                            lineHeight: 1.5,
                          }}
                        >
                          {isEn ? (
                            <>
                              💡 <b>Fastest way</b>: DM the bot <code>/set</code>, then send any sticker, custom Telegram emoji, or sticker pack link! Or paste a pack link below:
                            </>
                          ) : (
                            <>
                              💡 <b>最快捷方式</b>：直接私聊机器人发 <code>/set</code>，再发任意一张贴纸、收藏的 TG 自定义表情或贴纸包链接即可秒设！也可在下方贴贴纸包链接挑选：
                            </>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                          <input
                            className="input"
                            value={packInput}
                            onChange={(e) => setPackInput(e.target.value)}
                            placeholder={L('粘贴 t.me/addstickers/... 或 addemoji/...', 'Paste t.me/addstickers/... or addemoji/...')}
                          />
                          <button
                            type="button"
                            className="btn btn-soft"
                            style={{ flexShrink: 0 }}
                            disabled={loadingPack}
                            onClick={handleFetchStickerPack}
                          >
                            {loadingPack ? <RefreshCw size={14} className="spin" /> : L('拉取', 'Load')}
                          </button>
                        </div>

                        {loadedPack?.stickers?.length > 0 && (
                          <div style={{ marginBottom: 12 }}>
                            <div className="field-label">
                              {L(`「${loadedPack.title}」点击选用（支持静态 / 动态）`, `"${loadedPack.title}" — tap to select (static & animated)`)}
                            </div>
                            <div className="sticker-grid">
                              {loadedPack.stickers.map((st) => (
                                <button
                                  key={st.fileId}
                                  type="button"
                                  className={`sticker-cell ${emblem.fileId === st.fileId ? 'selected' : ''}`}
                                  onClick={() => handleSelectSticker(st)}
                                >
                                  <TgStickerMedia
                                    fileId={st.thumbFileId || st.fileId}
                                    src={st.previewUrl || ''}
                                    format={st.thumbFileId ? 'webp' : st.format}
                                    emoji={st.emoji}
                                    size={42}
                                    previewOnly
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {emblem.savedStickers?.length > 0 && (
                          <div>
                            <div className="field-label">{L('我的收藏徽章库（点击切换）', 'Saved Emblems (tap to switch)')}</div>
                            <div className="sticker-grid">
                              {emblem.savedStickers.map((st) => (
                                <button
                                  key={st.fileId}
                                  type="button"
                                  className={`sticker-cell ${emblem.fileId === st.fileId ? 'selected' : ''}`}
                                  onClick={() => handleSelectSticker(st)}
                                >
                                  <TgStickerMedia
                                    fileId={st.thumbFileId || st.fileId}
                                    src={st.previewUrl || ''}
                                    format={st.thumbFileId ? 'webp' : st.format}
                                    emoji={st.emoji}
                                    size={42}
                                    previewOnly
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Collapsible 1b: Zero-Command Music Playlist */}
              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={profilePanels.music}
                  onClick={() => toggleProfilePanel('music')}
                >
                  <span className="update-collapse-title">
                    <Music2 size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
                    <span>{L('我的歌单 / 最近在听', 'Playlist / Now Playing')}</span>
                    <span className="update-collapse-badge">{musicBadgeLabel}</span>
                  </span>
                  {profilePanels.music ? (
                    <ChevronDown size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.music && (
                  <div className="update-fork-body">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        marginBottom: 12,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{L('在名片页公开展示歌单', 'Show Playlist on Card')}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.5 }}>
                          {L(
                            '未收录曲目或关闭时访客端自动隐藏；关闭不会删除已转发的歌。',
                            'Auto-hidden for visitors when empty or off; toggling off never deletes tracks.'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={musicDraft.enabled !== false}
                        className={`switch ${musicDraft.enabled !== false ? 'on' : ''}`}
                        onClick={() => updateMusicField('enabled', !(musicDraft.enabled !== false))}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        marginBottom: 12,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{L('名片左下角添加迷你黑胶留声机', 'Show Mini Vinyl Turntable on Card')}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.5 }}>
                          {L(
                            '开启后支持 ≤20MB 音频站内直接试听；超 20MB 无损文件自动转为「私聊听」发原音质。关闭则全部点歌直发私聊。',
                            'Streams ≤20MB tracks in-app; >20MB lossless files switch to "Send to DM". When off, all tracks deliver via Bot DM.'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={turntableOn}
                        className={`switch ${turntableOn ? 'on' : ''}`}
                        onClick={() => setTurntableEnabled(!turntableOn)}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div className="field">
                      <label className="field-label">{L('歌单卡片标题（最多 24 字）', 'Playlist Card Title (max 24 chars)')}</label>
                      <input
                        className="input"
                        maxLength={24}
                        value={musicDraft.title ?? '最近在听'}
                        onChange={(e) => updateMusicField('title', e.target.value)}
                        placeholder={L('留空默认显示「最近在听」', 'Defaults to "Now Playing" if blank')}
                      />
                    </div>

                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--accent)',
                        background: 'var(--accent-soft)',
                        borderRadius: 12,
                        padding: '8px 10px',
                        marginBottom: 12,
                        lineHeight: 1.55,
                      }}
                    >
                      {isEn ? (
                        <>
                          💡 <b>Zero-command import</b>: Forward any native Telegram audio message (including from music channels or bots) directly to the bot DM to add it (up to 20 tracks, batch-forward supported). Voice notes, regular files, and replies are ignored; public channel tracks auto-link the original post.
                        </>
                      ) : (
                        <>
                          💡 <b>零指令添加</b>：把 Telegram 原生音频消息（含音乐频道 / 音乐 Bot 发来的歌）直接转发给机器人私聊即可自动收录（最多 20 首，支持一次多选转发）；仅识别原生音频（不含语音条与普通文件），回复/引用消息不会误收；来自公开频道的曲目会自动附带原帖链接。
                        </>
                      )}
                    </div>

                    {musicTrackList.length === 0 ? (
                      <div className="empty-state" style={{ padding: '14px 8px', fontSize: 12 }}>
                        {L('还没有收录歌曲，直接转发一首音频给机器人即可自动出现在这里 🎵', 'No tracks yet — forward an audio message to the bot to add it here 🎵')}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {musicTrackList.map((track, idx) => {
                          const durText = formatTrackDuration(track.duration);
                          return (
                            <div key={track.id} className="settings-music-item">
                              <div className="settings-music-head">
                                <span className="nav-order-idx">{idx + 1}</span>
                                <span className="settings-music-meta">
                                  {durText ? `${durText}` : L('音频', 'Audio')}
                                  {track.sourceUrl ? (
                                    <>
                                      {' · '}
                                      <button
                                        type="button"
                                        className="settings-music-src-link"
                                        onClick={() => openExternalUrl(track.sourceUrl)}
                                      >
                                        {track.sourceTitle || L('频道原帖', 'Channel Post')} <ExternalLink size={10} />
                                      </button>
                                    </>
                                  ) : null}
                                </span>
                                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    style={{ width: 28, height: 28 }}
                                    disabled={idx === 0}
                                    aria-label={L('上移', 'Move up')}
                                    onClick={() => handleMoveMusicTrack(idx, -1)}
                                  >
                                    <ArrowUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    style={{ width: 28, height: 28 }}
                                    disabled={idx === musicTrackList.length - 1}
                                    aria-label={L('下移', 'Move down')}
                                    onClick={() => handleMoveMusicTrack(idx, 1)}
                                  >
                                    <ArrowDown size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    style={{ width: 28, height: 28 }}
                                    aria-label={L('删除曲目', 'Remove track')}
                                    onClick={() => handleRemoveMusicTrack(idx)}
                                  >
                                    <Trash2 size={13} color="var(--red)" />
                                  </button>
                                </div>
                              </div>
                              <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: 6, marginTop: 6 }}>
                                <input
                                  className="input"
                                  style={{ background: 'var(--bg-elevated)', padding: '7px 10px', fontSize: 12.5 }}
                                  maxLength={80}
                                  value={track.title || ''}
                                  placeholder={L('歌名（留空默认「未命名音频」）', 'Title (defaults to Untitled)')}
                                  onChange={(e) => handleUpdateMusicTrack(idx, 'title', e.target.value)}
                                />
                                <input
                                  className="input"
                                  style={{ background: 'var(--bg-elevated)', padding: '7px 10px', fontSize: 12.5 }}
                                  maxLength={60}
                                  value={track.performer || ''}
                                  placeholder={L('歌手（可选）', 'Artist (optional)')}
                                  onChange={(e) => handleUpdateMusicTrack(idx, 'performer', e.target.value)}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Collapsible 2: Ticket Labels, Etiquette Card & Visibility Toggles */}
              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={profilePanels.ticket}
                  onClick={() => toggleProfilePanel('ticket')}
                >
                  <span className="update-collapse-title">
                    <span>{L('🎫 票根细节与展示开关', '🎫 Stub Labels & Display')}</span>
                    <span className="update-collapse-badge">
                      {draft.profile.noteLines?.trim()
                        ? localizeDefaultField('noteTitle', draft.profile.noteTitle?.trim() || '来信礼仪', lang)
                        : L('票根 / 署名', 'Stub / Badge')}
                    </span>
                  </span>
                  {profilePanels.ticket ? (
                    <ChevronDown size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.ticket && (
                  <div className="update-fork-body">
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="field">
                        <label className="field-label">{L('右侧票根顶部小标（留空隐藏）', 'Stub Top Label (blank to hide)')}</label>
                        <input
                          className="input"
                          value={draft.profile.ownerTag ?? ''}
                          onChange={(e) => updateField('profile', 'ownerTag', e.target.value)}
                          placeholder={L('例如：个人名片', 'e.g. Profile Card')}
                        />
                      </div>
                      <div className="field">
                        <label className="field-label">{L('右侧票根主头衔（留空隐藏）', 'Stub Title (blank to hide)')}</label>
                        <input
                          className="input"
                          value={draft.profile.badgeTitle ?? ''}
                          onChange={(e) => updateField('profile', 'badgeTitle', e.target.value)}
                          placeholder={L('例如：站长 · Owner', 'e.g. Owner')}
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label className="field-label">{L('右侧票根副标（留空隐藏）', 'Stub Subtitle (blank to hide)')}</label>
                      <input
                        className="input"
                        value={draft.profile.joinedText ?? ''}
                        onChange={(e) => updateField('profile', 'joinedText', e.target.value)}
                        placeholder={L('可选：留空则不显示，也可填写城市或个性短句', 'Optional: city, timezone, or short motto')}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">{L('下方说明卡标题（如「来信礼仪」「关于我」）', 'Note Card Title (e.g. "Etiquette" / "About Me")')}</label>
                      <input
                        className="input"
                        value={draft.profile.noteTitle ?? '来信礼仪'}
                        onChange={(e) => updateField('profile', 'noteTitle', e.target.value)}
                        placeholder={L('来信礼仪', 'Contact Etiquette')}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">{L('下方说明卡内容（每行一条，全部留空则隐藏）', 'Note Card Lines (one per line; leave blank to hide)')}</label>
                      <textarea
                        className="textarea"
                        value={draft.profile.noteLines ?? ''}
                        onChange={(e) => updateField('profile', 'noteLines', e.target.value)}
                        placeholder={L('例如：初次私聊请直接说明来意，不用只发「在吗」', 'e.g. Please state your topic directly instead of just saying "hi"')}
                      />
                    </div>

                    <div
                      style={{
                        marginTop: 12,
                        paddingTop: 12,
                        borderTop: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{L('在名片上公开显示本月访客数', 'Show Monthly Visitor Count on Card')}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.5 }}>
                          {L(
                            '只统计通过 Telegram 打开名片的访客，每人每月计一次，不含你自己。',
                            'Counts unique Telegram visitors once per month, excluding yourself.'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(draft.profile.showVisitCounter)}
                        className={`switch ${draft.profile.showVisitCounter ? 'on' : ''}`}
                        onClick={() => updateField('profile', 'showVisitCounter', !draft.profile.showVisitCounter)}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div
                      style={{
                        marginTop: 12,
                        paddingTop: 12,
                        borderTop: '1px solid var(--border)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{L('在名片底部显示 RosePanel 署名', 'Show RosePanel Footer Attribution')}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.5 }}>
                            {L('署名能帮助更多人发现 RosePanel，感谢你的支持 🌹', 'Helps more people discover RosePanel — thank you! 🌹')}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draft.profile.showPoweredBy !== false}
                          className={`switch ${draft.profile.showPoweredBy !== false ? 'on' : ''}`}
                          onClick={() => updateField('profile', 'showPoweredBy', !(draft.profile.showPoweredBy !== false))}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>

                      {draft.profile.showPoweredBy !== false && (
                        <div className="powered-by-preview">
                          <span className="powered-by-preview-text">
                            {BRAND_SIGNATURE} · <span className="card-powered-by-cta">{L('想要同款？', 'Get one?')}</span>
                          </span>
                          <span className="powered-by-preview-badge">{L('访客可见', 'Public')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Collapsible 3: 0ms Splash Screen Style */}
              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={profilePanels.splash}
                  onClick={() => toggleProfilePanel('splash')}
                >
                  <span className="update-collapse-title">
                    <span>{L('🪄 开屏加载页风格', '🪄 0ms Splash Screen')}</span>
                    <span className="update-collapse-badge">{splashStyleLabel}</span>
                  </span>
                  {profilePanels.splash ? (
                    <ChevronDown size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.splash && (
                  <div className="update-fork-body">
                    <div className="row-desc wrap" style={{ marginBottom: 10 }}>
                      {L('新访客首次打开面板时 0ms 即显的开屏动画与提示语', 'Instant 0ms loading screen animation & caption shown to visitors')}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                      {[
                        { id: 'emblem', label: L('✨ 徽章呼吸', '✨ Emblem Glow') },
                        { id: 'emoji', label: L('🌹 表情跳动', '🌹 Bouncing Emoji') },
                        { id: 'skeleton', label: L('🪄 卡片骨架屏', '🪄 Card Skeleton') },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`pill ${splashStyle === opt.id ? 'rose' : ''}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => updateSplash({ style: opt.id })}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {splashStyle === 'emoji' && (
                        <input
                          className="input"
                          style={{ width: 64, textAlign: 'center' }}
                          value={draft.profile?.splash?.emoji ?? '🌹'}
                          onChange={(e) => updateSplash({ emoji: e.target.value })}
                          placeholder="🌹"
                        />
                      )}
                      <input
                        className="input"
                        value={draft.profile?.splash?.text ?? '正在打开个人面板…'}
                        onChange={(e) => updateSplash({ text: e.target.value })}
                        placeholder={L('加载提示文案，如：正在打开个人面板…', 'Loading caption, e.g. Opening personal panel…')}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Collapsible 4: Navigation Order */}
              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={profilePanels.nav}
                  onClick={() => toggleProfilePanel('nav')}
                >
                  <span className="update-collapse-title">
                    <span>{L('🧭 导航顺序', '🧭 Navigation Order')}</span>
                    <span className="update-collapse-badge">{L(`默认：${defaultNavLabel}`, `Default: ${defaultNavLabel}`)}</span>
                  </span>
                  {profilePanels.nav ? (
                    <ChevronDown size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={16} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {profilePanels.nav && (
                  <div className="update-fork-body">
                    <div className="row-desc wrap" style={{ marginBottom: 10 }}>
                      {L('第一个是打开面板时的默认页；访客看不到的页面会自动跳过', 'First item is the landing tab; tabs hidden from visitors are skipped automatically')}
                    </div>
                    <div className="nav-order-list">
                      {visibleOrder.map((id, idx) => {
                        const info = navMeta[id] || { label: id, note: '' };
                        return (
                          <div className="nav-order-row" key={id}>
                            <div className="nav-order-left">
                              <span className="nav-order-idx">{idx + 1}</span>
                              <span className="nav-order-label">{info.label}</span>
                              {idx === 0 && (
                                <span className="pill rose" style={{ padding: '2px 7px', fontSize: 10 }}>
                                  {L('默认页', 'Default')}
                                </span>
                              )}
                              {info.note && (
                                <span className="pill" style={{ padding: '2px 7px', fontSize: 10 }}>
                                  {info.note}
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="icon-btn"
                                disabled={idx === 0}
                                title={L('上移', 'Move up')}
                                aria-label={L(`上移 ${info.label}`, `Move ${info.label} up`)}
                                onClick={() => moveNavItem(idx, -1)}
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                disabled={idx === visibleOrder.length - 1}
                                title={L('下移', 'Move down')}
                                aria-label={L(`下移 ${info.label}`, `Move ${info.label} down`)}
                                onClick={() => moveNavItem(idx, 1)}
                              >
                                <ArrowDown size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          );
        })()}

        {/* Section 2: Sites (Public & Private Bookmarks + Reorder) */}
        {section === 'sites' && (
          <div>
            {(draft.sites || []).map((site, idx) => {
              const isPriv = site.visibility === 'private';
              return (
                <div className="card" key={site.id || idx}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                      gap: 6,
                    }}
                  >
                    <button
                      type="button"
                      className={`pill ${isPriv ? 'amber' : 'green'}`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => handleUpdateSite(idx, 'visibility', isPriv ? 'public' : 'private')}
                    >
                      {isPriv ? <Lock size={11} /> : <Globe size={11} />}
                      {isPriv ? L('仅我可见（私密隐藏）', 'Private (Owner only)') : L('公开可见', 'Public')}
                    </button>

                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={idx === 0}
                        title={L('上移', 'Move up')}
                        onClick={() => handleMoveSite(idx, -1)}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={idx === draft.sites.length - 1}
                        title={L('下移', 'Move down')}
                        onClick={() => handleMoveSite(idx, 1)}
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title={L('删除', 'Delete')}
                        onClick={() => handleRemoveSite(idx)}
                      >
                        <Trash2 size={14} color="var(--red)" />
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <input
                      className="input"
                      style={{ width: 56, textAlign: 'center' }}
                      value={site.icon}
                      onChange={(e) => handleUpdateSite(idx, 'icon', e.target.value)}
                      placeholder="🌐"
                    />
                    <input
                      className="input"
                      value={site.name}
                      onChange={(e) => handleUpdateSite(idx, 'name', e.target.value)}
                      placeholder={L('站点名称', 'Site name')}
                    />
                  </div>
                  <div className="field">
                    <input
                      className="input"
                      value={site.url}
                      onChange={(e) => handleUpdateSite(idx, 'url', e.target.value)}
                      placeholder="https://your-site.com"
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                    <input
                      className="input"
                      value={site.category}
                      onChange={(e) => handleUpdateSite(idx, 'category', e.target.value)}
                      placeholder={L('分类（如 博客 / 常用 / 后台）', 'Category (e.g. Blog / Tools)')}
                    />
                    <input
                      className="input"
                      value={site.badge}
                      onChange={(e) => handleUpdateSite(idx, 'badge', e.target.value)}
                      placeholder={L('角标（可选，如 主站）', 'Badge (optional, e.g. Main)')}
                    />
                  </div>
                  <input
                    className="input"
                    value={site.description}
                    onChange={(e) => handleUpdateSite(idx, 'description', e.target.value)}
                    placeholder={L('一句话介绍', 'Short description')}
                  />
                </div>
              );
            })}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
              <button className="btn btn-soft btn-block" onClick={() => handleAddSite('public')}>
                <Globe size={15} /> {L('+ 公开小站', '+ Public Site')}
              </button>
              <button className="btn btn-subtle btn-block" onClick={() => handleAddSite('private')}>
                <Lock size={15} /> {L('+ 私密常用站', '+ Private Bookmark')}
              </button>
            </div>

            <QuotaSettingsCard
              quotaDraft={draft.quota}
              onChange={(nextQuota) => setDraft((prev) => ({ ...prev, quota: nextQuota }))}
              onToast={onToast}
            />
          </div>
        )}

        {/* Section 3: Server Probe (Komari / Nezha / NodeGet / Generic JSON) */}
        {section === 'probe' && (() => {
          const activeProvider =
            PROBE_PROVIDER_OPTIONS.find((o) => o.id === (draft.probe.provider || 'komari')) ||
            PROBE_PROVIDER_OPTIONS[0];
          const probeAlerts = {
            ...defaultProbeAlerts,
            ...(draft.probe.alerts || {}),
            resource: {
              ...defaultProbeAlerts.resource,
              ...(draft.probe.alerts?.resource || {}),
            },
          };
          const alertInboxMode = adminConfig?.inboxMode || 'off';
          const alertInboxOff = alertInboxMode === 'off';
          const mutedList = Array.isArray(probeAlerts.mutedNodes) ? probeAlerts.mutedNodes : [];
          const knownUuids = new Set(alertNodes.map((n) => String(n.uuid || '')));
          const extraMutedUuids = mutedList.filter((id) => !knownUuids.has(id));
          return (
          <>
          <div className="card">
            <div className="field">
              <label className="field-label">{L('探针类型', 'Probe Provider')}</label>
              <select
                className="input"
                value={draft.probe.provider || 'komari'}
                onChange={(e) => {
                  updateField('probe', 'provider', e.target.value);
                  setProbeTestResult(null);
                }}
              >
                {PROBE_PROVIDER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {isEn ? opt.labelEn : opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">{isEn ? activeProvider.urlLabelEn : activeProvider.urlLabel}</label>
              <input
                className="input"
                value={draft.probe.url}
                onChange={(e) => updateField('probe', 'url', e.target.value)}
                placeholder={activeProvider.urlPlaceholder}
              />
            </div>
            <div className="field">
              <label className="field-label">
                {L('对外跳转链接（可选，留空同上）', 'Public Dashboard URL (optional; defaults to API URL)')}
              </label>
              <input
                className="input"
                value={draft.probe.publicUrl}
                onChange={(e) => updateField('probe', 'publicUrl', e.target.value)}
                placeholder="https://status.example.com"
              />
            </div>
            <div className="field">
              <label className="field-label">{isEn ? activeProvider.tokenLabelEn : activeProvider.tokenLabel}</label>
              <input
                className="input"
                type="password"
                value={draft.probe.apiKey}
                onChange={(e) => updateField('probe', 'apiKey', e.target.value)}
                placeholder={isEn ? activeProvider.tokenPlaceholderEn : activeProvider.tokenPlaceholder}
              />
            </div>

            <div className="list-row">
              <div className="row-main">
                <div className="row-title" style={{ fontSize: 14 }}>
                  {L('仅自己可见（对访客隐藏探针）', 'Private Mode (hide Probe from visitors)')}
                </div>
                <div className="row-desc wrap">
                  {L(
                    '开启后访客看不到「探针」菜单，且服务端会拦截非站长探针请求',
                    'Hides the Probe tab for non-admin visitors and blocks public probe API requests'
                  )}
                </div>
              </div>
              <button
                type="button"
                className={`switch ${draft.probe.visibility === 'private' ? 'on' : ''}`}
                onClick={() =>
                  updateField('probe', 'visibility', draft.probe.visibility === 'private' ? 'public' : 'private')
                }
              >
                <span className="switch-knob" />
              </button>
            </div>

            <div className="list-row">
              <div className="row-main">
                <div className="row-title" style={{ fontSize: 14 }}>
                  {L('对访客公开残值与到期时间', 'Show Billing & Expiry to Visitors')}
                </div>
                <div className="row-desc wrap">
                  {L(
                    '默认仅站长可见，防止暴露主机价格与续费周期；开启后访客也能看到节点剩余天数与剩余价值（Komari 探针生效）',
                    'Owner-only by default to keep VPS costs private; enable to show remaining days & value to public visitors (Komari)'
                  )}
                </div>
              </div>
              <button
                type="button"
                className={`switch ${draft.probe.billingVisibility === 'public' ? 'on' : ''}`}
                onClick={() =>
                  updateField(
                    'probe',
                    'billingVisibility',
                    draft.probe.billingVisibility === 'public' ? 'admin' : 'public'
                  )
                }
              >
                <span className="switch-knob" />
              </button>
            </div>

            <div className="list-row">
              <div className="row-main">
                <div className="row-title" style={{ fontSize: 14 }}>
                  {L('演示模式（未填地址时展示示例节点）', 'Demo Mode (show sample nodes)')}
                </div>
                <div className="row-desc wrap">
                  {L('便于在未接入探针前预览节点卡片效果', 'Preview node cards before connecting a live probe')}
                </div>
              </div>
              <button
                type="button"
                className={`switch ${draft.probe.demoMode ? 'on' : ''}`}
                onClick={() => updateField('probe', 'demoMode', !draft.probe.demoMode)}
              >
                <span className="switch-knob" />
              </button>
            </div>

            <button
              className="btn btn-soft btn-block"
              style={{ marginTop: 10 }}
              disabled={testingProbe}
              onClick={handleTestProbe}
            >
              <RefreshCw size={15} className={testingProbe ? 'spin' : ''} /> {L('测试探针连接', 'Test Probe Connection')}
            </button>

            {probeTestResult && (
              <div
                style={{
                  marginTop: 10,
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: 12,
                  background: probeTestResult.ok ? 'var(--green-soft)' : 'var(--red-soft)',
                  color: probeTestResult.ok ? 'var(--green)' : 'var(--red)',
                }}
              >
                {probeTestResult.ok ? '✅ ' : '❌ '}
                {probeTestResult.text}
              </div>
            )}
          </div>

          <div className="card">
            <div className="list-row" style={{ paddingTop: 0 }}>
              <div className="row-main">
                <div className="row-title" style={{ fontSize: 14 }}>
                  🔔 {L('掉线告警（默认关闭）', 'Offline & Load Alerts (Off by default)')}
                </div>
                <div className="row-desc wrap">
                  {L(
                    '节点掉线、恢复或持续高负载时由 Bot 主动通知站长（关闭时零探针请求、零 KV 写入）',
                    'Bot alerts you on node downtime, recovery, or sustained high load (0 requests & 0 KV writes when off)'
                  )}
                </div>
              </div>
              <button
                type="button"
                className={`switch ${probeAlerts.enabled ? 'on' : ''}`}
                disabled={alertInboxOff}
                style={alertInboxOff ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                onClick={() => {
                  if (alertInboxOff) return;
                  updateProbeAlerts({ enabled: !probeAlerts.enabled });
                }}
              >
                <span className="switch-knob" />
              </button>
            </div>

            {alertInboxOff ? (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 12,
                  padding: '8px 11px',
                  borderRadius: 12,
                  background: 'var(--amber-soft)',
                  color: 'var(--amber)',
                  lineHeight: 1.5,
                }}
              >
                ⚠️ {L('请先配置 ADMIN_IDS 或绑定通知群', 'Configure ADMIN_IDS or bind a forum group first')}
              </div>
            ) : (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 12,
                  padding: '8px 11px',
                  borderRadius: 12,
                  background: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                  lineHeight: 1.5,
                }}
              >
                {L('通知会发到：', 'Alerts deliver to: ')}
                {alertInboxMode === 'topic'
                  ? L('通知群「🔔 探针告警」话题', 'Forum group "🔔 Probe Alerts" topic')
                  : L('Bot 私聊', 'Bot DM')}
              </div>
            )}

            {probeAlerts.enabled && !alertInboxOff && (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label className="field-label">{L('检测间隔', 'Check Interval')}</label>
                    <select
                      className="input"
                      value={probeAlerts.intervalMinutes}
                      onChange={(e) => updateProbeAlerts({ intervalMinutes: Number(e.target.value) })}
                    >
                      <option value={5}>{L('每 5 分钟', 'Every 5 min')}</option>
                      <option value={10}>{L('每 10 分钟', 'Every 10 min')}</option>
                      <option value={15}>{L('每 15 分钟', 'Every 15 min')}</option>
                      <option value={30}>{L('每 30 分钟', 'Every 30 min')}</option>
                    </select>
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label className="field-label">{L('确认次数（1–5）', 'Confirm Checks (1–5)')}</label>
                    <input
                      className="input"
                      type="number"
                      min="1"
                      max="5"
                      value={probeAlerts.confirmChecks}
                      onChange={(e) =>
                        updateProbeAlerts({
                          confirmChecks: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                <div className="list-row">
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: 13 }}>
                      {L('节点恢复时发送静默通知', 'Silent Recovery Notification')}
                    </div>
                    <div className="row-desc wrap">
                      {L('仅对之前通知过掉线的节点发送恢复提醒（静默不响铃）', 'Sends a silent alert when a previously offline node recovers')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${probeAlerts.notifyRecovery !== false ? 'on' : ''}`}
                    onClick={() => updateProbeAlerts({ notifyRecovery: probeAlerts.notifyRecovery === false })}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="list-row" style={{ marginTop: 4, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: 13 }}>
                      {L('资源超限告警（CPU / 内存 / 磁盘）', 'Resource Alerts (CPU / RAM / Disk)')}
                    </div>
                    <div className="row-desc wrap">
                      {L('连续多次达到阈值时提醒，回落后自动清除（不发恢复通知）', 'Alerts after consecutive checks exceed thresholds')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${probeAlerts.resource.enabled ? 'on' : ''}`}
                    onClick={() =>
                      updateProbeAlerts({ resource: { enabled: !probeAlerts.resource.enabled } })
                    }
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                {probeAlerts.resource.enabled && (
                  <div
                    style={{
                      background: 'var(--bg-subtle)',
                      borderRadius: 14,
                      padding: 10,
                      marginTop: 8,
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field-label">{L('CPU 阈值（%，0 禁用）', 'CPU Threshold (%, 0 = off)')}</label>
                        <input
                          className="input"
                          type="number"
                          min="0"
                          max="100"
                          value={probeAlerts.resource.cpu}
                          onChange={(e) =>
                            updateProbeAlerts({
                              resource: { cpu: e.target.value === '' ? '' : Number(e.target.value) },
                            })
                          }
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field-label">{L('内存阈值（%，0 禁用）', 'RAM Threshold (%, 0 = off)')}</label>
                        <input
                          className="input"
                          type="number"
                          min="0"
                          max="100"
                          value={probeAlerts.resource.ram}
                          onChange={(e) =>
                            updateProbeAlerts({
                              resource: { ram: e.target.value === '' ? '' : Number(e.target.value) },
                            })
                          }
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field-label">{L('磁盘阈值（%，0 禁用）', 'Disk Threshold (%, 0 = off)')}</label>
                        <input
                          className="input"
                          type="number"
                          min="0"
                          max="100"
                          value={probeAlerts.resource.disk}
                          onChange={(e) =>
                            updateProbeAlerts({
                              resource: { disk: e.target.value === '' ? '' : Number(e.target.value) },
                            })
                          }
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label className="field-label">{L('持续次数（1–10）', 'Sustain Checks (1–10)')}</label>
                        <input
                          className="input"
                          type="number"
                          min="1"
                          max="10"
                          value={probeAlerts.resource.sustainChecks}
                          onChange={(e) =>
                            updateProbeAlerts({
                              resource: {
                                sustainChecks: e.target.value === '' ? '' : Number(e.target.value),
                              },
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <div className="field-label" style={{ marginBottom: 6 }}>
                    {L('静音节点（点击切换，静音后完全跳过检测与通知）', 'Muted Nodes (tap to skip checks & alerts)')}
                  </div>
                  {loadingAlertNodes ? (
                    <div className="row-desc">{L('正在加载节点列表…', 'Loading nodes…')}</div>
                  ) : alertNodes.length > 0 || extraMutedUuids.length > 0 ? (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {alertNodes.map((node) => {
                        const uuid = String(node.uuid || '');
                        const muted = mutedList.includes(uuid);
                        return (
                          <button
                            key={uuid}
                            type="button"
                            className={`pill ${muted ? 'amber' : ''}`}
                            style={{ cursor: 'pointer', fontSize: 11 }}
                            onClick={() => toggleMutedNode(uuid)}
                          >
                            {muted ? '🔇 ' : ''}
                            {node.region ? `${node.region} ` : ''}
                            {node.name}
                          </button>
                        );
                      })}
                      {extraMutedUuids.map((uuid) => (
                        <button
                          key={uuid}
                          type="button"
                          className="pill amber"
                          style={{ cursor: 'pointer', fontSize: 11 }}
                          onClick={() => toggleMutedNode(uuid)}
                        >
                          🔇 {uuid}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="row-desc wrap">
                      {L(
                        '暂未拉取到节点列表：请先填写探针地址并点击上方「测试探针连接」或保存后重新打开。',
                        'No nodes loaded yet — enter your probe URL and tap "Test Probe Connection" above.'
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-soft btn-block"
                  style={{ marginTop: 12 }}
                  disabled={sendingAlertTest}
                  onClick={handleTestProbeAlert}
                >
                  {sendingAlertTest ? L('发送中…', 'Sending…') : L('🔔 发送测试告警', '🔔 Send Test Alert')}
                </button>
              </div>
            )}
          </div>
          </>
          );
        })()}

        {/* Section 4: PM Anti-Spam & Verification */}
        {section === 'modes' && (
          <div className="card">
            {adminConfig?.inboxMode && (
              <div style={{ marginBottom: 12 }}>
                <div
                  style={{
                    fontSize: 12,
                    padding: '8px 11px',
                    borderRadius: 12,
                    background: 'var(--bg-subtle)',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.5,
                  }}
                >
                  {adminConfig.inboxMode === 'topic'
                    ? L('当前通知方式：话题群', 'Inbox mode: Forum Topics')
                    : adminConfig.inboxMode === 'dm'
                      ? L(
                          '当前通知方式：Bot 私聊推送（绑定话题群后自动切换）',
                          'Inbox mode: Bot DM Push (send /bind in a forum group to switch to Topics)'
                        )
                      : L(
                          '当前通知方式：未配置（配置 ADMIN_IDS 或在话题群发送 /bind 开启）',
                          'Inbox mode: Not configured (set ADMIN_IDS or send /bind in a forum group)'
                        )}
                </div>
                {adminConfig.ownerUnreachable && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: 12,
                      padding: '8px 11px',
                      borderRadius: 12,
                      background: 'var(--amber-soft)',
                      color: 'var(--amber)',
                      lineHeight: 1.5,
                    }}
                  >
                    ⚠️ {L(
                      '请先私聊 Bot 发送 /start，否则收不到推送（消息仍可在面板查看）',
                      'Send /start to your bot in DM first to receive pushes (messages still show in the panel)'
                    )}
                  </div>
                )}
                {adminConfig.webhookNeedsResync && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: 12,
                      padding: '8px 11px',
                      borderRadius: 12,
                      background: 'var(--amber-soft)',
                      color: 'var(--amber)',
                      lineHeight: 1.5,
                    }}
                  >
                    💡 {L('请重新运行一次 /setup 以启用表情回应同步', 'Run /setup once again to enable emoji reaction sync')}
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="field-label">
                {L(
                  '私聊防骚扰人机验证模式（陌生人点 /start 或发消息立即触发）',
                  'Human Verification Mode (triggers when strangers send /start or message)'
                )}
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
                {[
                  { id: 'emoji', label: L('🎯 Emoji 找茬/点选', '🎯 Emoji Tap'), desc: L('0延迟推荐', 'Instant · Recommended') },
                  {
                    id: 'sticker_quiz',
                    label: L('🎭 表情包看图猜题', '🎭 Sticker Quiz'),
                    desc: L(`已录 ${(draft.pmBot.stickerChallenges || []).length} 题`, `${(draft.pmBot.stickerChallenges || []).length} saved`),
                  },
                  { id: 'curve_drag', label: L('〰️ 曲线缺口拖拽', '〰️ Curve Drag'), desc: L('免 Key 高防推荐', 'Zero-key · High security') },
                  { id: 'image_code', label: L('🔢 图形数字验证码', '🔢 Image Digit Code'), desc: L('发图输数字 · 免网页', 'Chat photo · No WebApp') },
                  { id: 'quiz', label: L('📝 常识题库', '📝 Trivia Quiz'), desc: L('0延迟四选一', 'Instant 4-choice') },
                  { id: 'turnstile', label: '🛡️ CF Turnstile', desc: L('严格防扫号', 'Strict anti-bot') },
                  { id: 'off', label: L('关闭验证', 'Off'), desc: L('直接转发', 'Forward directly') },
                ].map((opt) => {
                  const active = (draft.pmBot.verificationMode || 'emoji') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`sticker-cell ${active ? 'selected' : ''}`}
                      style={{
                        padding: '10px 8px',
                        textAlign: 'center',
                        ...(opt.id === 'off' ? { gridColumn: '1 / -1' } : {}),
                      }}
                      onClick={() => {
                        updateField('pmBot', 'verificationMode', opt.id);
                        updateField('pmBot', 'enableVerification', opt.id !== 'off');
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{opt.label}</span>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>

              {draft.pmBot.verificationMode === 'sticker_quiz' && (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    borderRadius: 16,
                    padding: 12,
                    marginBottom: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 700 }}>
                      🎭 {L(
                        `我的表情包验证题库（${(draft.pmBot.stickerChallenges || []).length} 题）`,
                        `Sticker Quiz Pool (${(draft.pmBot.stickerChallenges || []).length})`
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn btn-soft btn-sm"
                      onClick={() => setShowQuizAdder((v) => !v)}
                    >
                      <Plus size={13} /> {showQuizAdder ? L('收起', 'Close') : L('面板添加', 'Add Quiz')}
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--accent)', marginBottom: 8, lineHeight: 1.5 }}>
                    {isEn ? (
                      <>
                        💡 Click "Add Quiz" to load a sticker pack, or DM your bot <code>/add</code> to create one in 3 seconds!
                        {(draft.pmBot.stickerChallenges || []).length === 0 && ' (Falls back to Emoji mode while empty)'}
                      </>
                    ) : (
                      <>
                        💡 既可点右上角「面板添加」拉贴纸包选图出题，也可直接私聊机器人发 <code>/add</code> 3 秒直录！
                        {(draft.pmBot.stickerChallenges || []).length === 0 &&
                          '（当前题库为空时会自动回退到 Emoji 模式）'}
                      </>
                    )}
                  </div>

                  {showQuizAdder && (
                    <div
                      style={{
                        background: 'var(--bg-elevated)',
                        borderRadius: 14,
                        padding: 10,
                        marginBottom: 10,
                        border: '1px solid var(--accent-line)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                        <input
                          className="input"
                          value={quizPackInput}
                          onChange={(e) => setQuizPackInput(e.target.value)}
                          placeholder={L('粘贴贴纸包链接（如 t.me/addstickers/cclovely）', 'Paste sticker pack URL (e.g. t.me/addstickers/...)')}
                        />
                        <button
                          type="button"
                          className="btn btn-soft"
                          style={{ flexShrink: 0 }}
                          disabled={quizPackLoading}
                          onClick={handleFetchQuizPack}
                        >
                          {quizPackLoading ? <RefreshCw size={14} className="spin" /> : L('拉取', 'Load')}
                        </button>
                      </div>

                      {quizLoadedPack?.stickers?.length > 0 && (
                        <div style={{ marginBottom: 8 }}>
                          <div className="field-label">{L('点击选用一张贴纸：', 'Tap a sticker to select:')}</div>
                          <div className="sticker-grid" style={{ maxHeight: 160 }}>
                            {quizLoadedPack.stickers.map((st) => (
                              <button
                                key={st.fileId}
                                type="button"
                                className={`sticker-cell ${quizSelectedSticker?.fileId === st.fileId ? 'selected' : ''}`}
                                onClick={() => setQuizSelectedSticker(st)}
                              >
                                <TgStickerMedia
                                  fileId={st.thumbFileId || st.fileId}
                                  src={st.previewUrl || ''}
                                  format={st.thumbFileId ? 'webp' : st.format}
                                  emoji={st.emoji}
                                  size={40}
                                  previewOnly
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {quizSelectedSticker && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                          <TgStickerMedia
                            fileId={quizSelectedSticker.thumbFileId || quizSelectedSticker.fileId}
                            src={quizSelectedSticker.previewUrl || ''}
                            format={quizSelectedSticker.thumbFileId ? 'webp' : quizSelectedSticker.format}
                            emoji={quizSelectedSticker.emoji}
                            size={44}
                            previewOnly
                          />
                          <span className="pill green">{L('已选中贴纸', 'Sticker selected')}</span>
                        </div>
                      )}

                      <div className="field" style={{ marginBottom: 6 }}>
                        <input
                          className="input"
                          value={quizQuestion}
                          onChange={(e) => setQuizQuestion(e.target.value)}
                          placeholder={L('问题（如：上面这个画面在干嘛？）', 'Question (e.g. What is happening in this sticker?)')}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 6 }}>
                        <input
                          className="input"
                          value={quizAnswer}
                          onChange={(e) => setQuizAnswer(e.target.value)}
                          placeholder={L('正确答案（如：两条腿在晃）', 'Correct answer')}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 8 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                            {L('3 个干扰项（逗号分隔）', '3 wrong choices (comma-separated)')}
                          </span>
                          <button
                            type="button"
                            className="pill rose"
                            style={{ cursor: 'pointer', fontSize: 10, padding: '2px 7px' }}
                            onClick={() =>
                              setQuizWrongText(
                                L(
                                  '在开挖掘机, 在写微积分, 在修宇宙飞船',
                                  'Driving an excavator, Solving calculus, Fixing a spaceship'
                                )
                              )
                            }
                          >
                            🎲 {L('填离谱干扰项', 'Random decoys')}
                          </button>
                        </div>
                        <input
                          className="input"
                          value={quizWrongText}
                          onChange={(e) => setQuizWrongText(e.target.value)}
                          placeholder={L(
                            '例如：在开挖掘机, 在写微积分, 在修宇宙飞船',
                            'e.g. Driving an excavator, Solving calculus, Fixing a spaceship'
                          )}
                        />
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        onClick={handleAddStickerQuiz}
                      >
                        {L('加入题库', 'Add to Pool')}
                      </button>
                    </div>
                  )}

                  {(draft.pmBot.stickerChallenges || []).map((item, idx) => (
                    <div
                      key={item.id || idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        background: 'var(--bg-elevated)',
                        borderRadius: 13,
                        padding: 8,
                        marginBottom: 6,
                      }}
                    >
                      <TgStickerMedia
                        fileId={item.thumbFileId || item.fileId}
                        src={item.previewUrl || ''}
                        format={item.thumbFileId ? 'webp' : item.format}
                        emoji={item.emoji || '🎭'}
                        size={42}
                        previewOnly
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.question}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--green)', marginTop: 2 }}>
                          ✅ {item.answer}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {L('干扰项：', 'Decoys: ')}{(item.wrong || []).join(' / ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        title={L('删除该题', 'Delete quiz')}
                        onClick={() =>
                          updateField(
                            'pmBot',
                            'stickerChallenges',
                            (draft.pmBot.stickerChallenges || []).filter((_, i) => i !== idx)
                          )
                        }
                      >
                        <Trash2 size={14} color="var(--red)" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {draft.pmBot.verificationMode === 'curve_drag' && (
                <div
                  style={{
                    fontSize: 12,
                    padding: '8px 10px',
                    borderRadius: 12,
                    marginBottom: 10,
                    background: 'var(--green-soft)',
                    color: 'var(--green)',
                    lineHeight: 1.5,
                  }}
                >
                  ✅ {L(
                    '本地 Workers 自托管曲线缺口拖拽已就绪：100% 站内出题免第三方密钥，陌生人需把弯曲片段拖进缺口拼合（绑定 D1 时支持原子防并发，连错自动冷却）。',
                    'Self-hosted Broken-Curve Drag is ready: 100% generated on Workers with zero third-party keys (atomic single-use check on D1 with automatic cooldown).'
                  )}
                </div>
              )}

              {draft.pmBot.verificationMode === 'image_code' && (
                <div
                  style={{
                    fontSize: 12,
                    padding: '8px 10px',
                    borderRadius: 12,
                    marginBottom: 10,
                    background: 'var(--green-soft)',
                    color: 'var(--green)',
                    lineHeight: 1.5,
                  }}
                >
                  ✅ {L(
                    '本地 Workers 自托管图形数字验证码已就绪：直接在聊天里发送 5 个深蓝色大数字 + 3 个灰色小干扰数字的 PNG 验证码，无需打开网页，2 分钟有效，15 秒后可换图。',
                    'Self-hosted Image Digit Captcha is ready: sends a Workers-rendered PNG with 5 large dark-blue digits & 3 small gray decoys right inside chat (no WebApp, 2-min TTL, 15s refresh).'
                  )}
                </div>
              )}

              {draft.pmBot.verificationMode === 'turnstile' && (
                <div
                  style={{
                    fontSize: 12,
                    padding: '8px 10px',
                    borderRadius: 12,
                    marginBottom: 10,
                    background: draft.pmBot.turnstileReady ? 'var(--green-soft)' : 'var(--amber-soft)',
                    color: draft.pmBot.turnstileReady ? 'var(--green)' : 'var(--amber)',
                  }}
                >
                  {draft.pmBot.turnstileReady
                    ? L('✅ 已检测到 Cloudflare Turnstile 密钥，严格模式就绪！', '✅ Cloudflare Turnstile keys detected — strict mode ready!')
                    : L(
                        '⚠️ 尚未配置 TURNSTILE_SITE_KEY / TURNSTILE_SECRET，未配置前将自动回退至本地曲线缺口拖拽验证。',
                        '⚠️ TURNSTILE_SITE_KEY / TURNSTILE_SECRET not set — falls back to self-hosted Curve Drag until configured.'
                      )}
                </div>
              )}

              {draft.pmBot.verificationMode !== 'off' && (
                <div style={{ marginTop: 8, marginBottom: 4 }}>
                  <button
                    type="button"
                    className="update-collapse-head"
                    aria-expanded={modesAdvancedOpen}
                    onClick={() => {
                      haptic('light');
                      setModesAdvancedOpen((v) => !v);
                    }}
                  >
                    <span className="update-collapse-title">
                      <span>⚙️ {L('高级验证参数', 'Advanced Verification Options')}</span>
                      <span className="update-collapse-badge">
                        {L(`免验 ${draft.pmBot.verifiedDays || 30}天`, `${draft.pmBot.verifiedDays || 30}d pass`)}
                        {draft.pmBot.verificationMode !== 'turnstile'
                          ? L(` · 容错 ${draft.pmBot.maxVerifyFailures || 2}次`, ` · ${draft.pmBot.maxVerifyFailures || 2} tries`)
                          : ''}
                      </span>
                    </span>
                    {modesAdvancedOpen ? (
                      <ChevronDown size={15} style={{ flexShrink: 0 }} />
                    ) : (
                      <ChevronRight size={15} style={{ flexShrink: 0 }} />
                    )}
                  </button>

                  {modesAdvancedOpen && (
                    <div
                      style={{
                        background: 'var(--bg-subtle)',
                        borderRadius: 14,
                        padding: 10,
                        marginTop: 8,
                      }}
                    >
                      <div className="field" style={{ marginBottom: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5, gap: 6, flexWrap: 'wrap' }}>
                          <label className="field-label" style={{ margin: 0 }}>
                            {L('验证通过免重复验证天数（1–3650 天）', 'Verified Pass Duration (1–3650 days)')}
                          </label>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {[7, 30, 90, 365].map((d) => (
                              <button
                                key={d}
                                type="button"
                                className={`pill ${Number(draft.pmBot.verifiedDays ?? 30) === d ? 'rose' : ''}`}
                                style={{ cursor: 'pointer', fontSize: 10, padding: '2px 7px' }}
                                onClick={() => updateField('pmBot', 'verifiedDays', d)}
                              >
                                {d}{L('天', 'd')}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          className="input"
                          type="number"
                          min="1"
                          max="3650"
                          value={draft.pmBot.verifiedDays ?? 30}
                          onChange={(e) =>
                            updateField('pmBot', 'verifiedDays', e.target.value === '' ? '' : Number(e.target.value))
                          }
                        />
                      </div>

                      {draft.pmBot.verificationMode !== 'turnstile' && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label className="field-label">{L('最多容错次数', 'Max Failures')}</label>
                            <input
                              className="input"
                              type="number"
                              min="1"
                              max="5"
                              value={draft.pmBot.maxVerifyFailures ?? 2}
                              onChange={(e) => updateField('pmBot', 'maxVerifyFailures', Number(e.target.value))}
                            />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label className="field-label">{L('失败冷却（分钟）', 'Cooldown (min)')}</label>
                            <input
                              className="input"
                              type="number"
                              min="1"
                              max="1440"
                              value={draft.pmBot.cooldownMinutes ?? 10}
                              onChange={(e) => updateField('pmBot', 'cooldownMinutes', Number(e.target.value))}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 5-Layer Anti-Spam Shield Toggles */}
              <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  🛡️ {L('五层智能反广告护盾', '5-Layer Anti-Spam Shield')}
                </div>

                <div className="list-row">
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: 13 }}>
                      {L('CAS 全球反垃圾黑名单联防', 'CAS Global Anti-Spam Blacklist')}
                    </div>
                    <div className="row-desc wrap">
                      {L(
                        '陌生人首次联系查 api.cas.chat（KV 缓存），命中已知协议号直接静默拦截',
                        'Checks api.cas.chat on first contact (KV cached) and silently drops known spam accounts'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${draft.pmBot.enableCasCheck !== false ? 'on' : ''}`}
                    onClick={() => updateField('pmBot', 'enableCasCheck', draft.pmBot.enableCasCheck === false)}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="list-row">
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: 13 }}>
                      {L('拦截未验证首条图片 / 广告海报', 'Block Unverified First-Message Media')}
                    </div>
                    <div className="row-desc wrap">
                      {L(
                        '防 USDT/赌场/机场纯图广告：未验证发图不转发，必须先过验证再发图',
                        'Prevents image-only spam flyers: strangers must pass verification before sending media'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${draft.pmBot.blockUnverifiedMedia !== false ? 'on' : ''}`}
                    onClick={() =>
                      updateField('pmBot', 'blockUnverifiedMedia', draft.pmBot.blockUnverifiedMedia === false)
                    }
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="list-row">
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: 13 }}>
                      {L('高危广告自动升级强验证', 'Auto-Escalate High-Risk Spam')}
                    </div>
                    <div className="row-desc wrap">
                      {draft.pmBot.turnstileReady
                        ? L(
                            '检测到转发、外链、首条图片、零宽混淆或广告昵称自动升级为 CF Turnstile 核验',
                            'Forwards, external links, first-message media, or obfuscated text automatically escalate to CF Turnstile'
                          )
                        : L(
                            '检测到转发、外链、首条图片、零宽混淆或广告昵称自动升级为本地曲线缺口拖拽（免 Key；配好 Turnstile 密钥后自动切至 Turnstile）',
                            'Forwards, external links, first-message media, or obfuscation automatically escalate to Curve Drag (switches to Turnstile once configured)'
                          )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${draft.pmBot.smartEscalation !== false ? 'on' : ''}`}
                    onClick={() => updateField('pmBot', 'smartEscalation', draft.pmBot.smartEscalation === false)}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="list-row">
                  <div className="row-main">
                    <div className="row-title" style={{ fontSize: 13 }}>{L('蜜罐防盲点陷阱', 'Anti-Script Honeypot Trap')}</div>
                    <div className="row-desc wrap">
                      {L(
                        '在验证题底部埋设「防脚本陷阱」按钮，默认进入冷却锁定（避免真人手滑或眼花被永久失联）',
                        'Adds a decoy trap button below verification challenges; defaults to cooldown so accidental human taps aren’t permanently locked out'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${draft.pmBot.enableHoneypot !== false ? 'on' : ''}`}
                    onClick={() => updateField('pmBot', 'enableHoneypot', draft.pmBot.enableHoneypot === false)}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                {draft.pmBot.enableHoneypot !== false && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, marginBottom: 4 }}>
                    {[
                      { id: 'cooldown', label: L('⏳ 冷却锁定（推荐 · 防真人误触）', '⏳ Cooldown Lock (Recommended)') },
                      { id: 'ban', label: L('🚫 直接拉黑（可在访客列表解封）', '🚫 Instant Ban (reversible in Visitors)') },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`pill ${(draft.pmBot.honeypotAction || 'cooldown') === opt.id ? 'rose' : ''}`}
                        style={{ cursor: 'pointer', fontSize: 11 }}
                        onClick={() => updateField('pmBot', 'honeypotAction', opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                {(() => {
                  const sf = {
                    ...defaultSmartFilter,
                    ...(draft.pmBot.smartFilter || {}),
                  };
                  return (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                      <div className="list-row" style={{ paddingTop: 0 }}>
                        <div className="row-main">
                          <div className="row-title" style={{ fontSize: 13 }}>
                            🔗 {L('首条消息含外链直接静默拦截', 'Silent Hold 1st-Message External Links')}
                          </div>
                          <div className="row-desc wrap">
                            {L(
                              '陌生人（你从未回复且未信任）发的第一条消息带非白名单链接或变形域名（如 evil[.]top），直接静默收入「拦截记录」，不进通知群也不拉黑，误拦随时一键补发。',
                              'Strangers sending a non-allowlisted or obfuscated link on their very first message are silently held in Blocked Logs without pinging your group; recoverable in 1 tap.'
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={sf.blockFirstLink !== false}
                          className={`switch ${sf.blockFirstLink !== false ? 'on' : ''}`}
                          onClick={() => updateSmartFilter({ blockFirstLink: sf.blockFirstLink === false })}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>

                      <div className="list-row">
                        <div className="row-main">
                          <div className="row-title" style={{ fontSize: 13 }}>
                            🧠 {L('多族推销拦截与本地 AI 自学习', 'Smart Promo Shield & Local AI Learning')}
                          </div>
                          <div className="row-desc wrap">
                            {L(
                              '自动还原繁简/花体/表情隔断，将推销广告静默收入「拦截记录」；开启本地自学习后（需 D1，0 费用、数据不出库），达标后自动收件高置信推销，绝不擅自拉黑。',
                              'Normalizes Traditional/homoglyph/emoji-split spam into silent holds; with D1 local online learning ($0, private), high-confidence promos are held automatically (never auto-banned).'
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={sf.enabled !== false}
                          className={`switch ${sf.enabled !== false ? 'on' : ''}`}
                          onClick={() => updateSmartFilter({ enabled: sf.enabled === false })}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>

                      {sf.enabled !== false && (
                        <div
                          style={{
                            background: 'var(--bg-subtle)',
                            borderRadius: 14,
                            padding: 10,
                            marginTop: 6,
                          }}
                        >
                          <div className="list-row" style={{ paddingTop: 0, paddingBottom: 6 }}>
                            <div className="row-main">
                              <div className="row-title" style={{ fontSize: 12.5 }}>
                                {L('启用本地在线自学习（仅 D1）', 'Enable Local Online Self-Learning (D1)')}
                              </div>
                              <div className="row-desc wrap">
                                {L(
                                  '在「拦截记录」点「广告·拉黑」「误拦·放行」及日常回复熟客时自动增量学习；连续误拦 3 次自动熔断暂停。',
                                  'Learns incrementally from Ban/Release taps and normal replies; auto-pauses after 3 consecutive AI false positives.'
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={sf.aiLearning !== false}
                              className={`switch ${sf.aiLearning !== false ? 'on' : ''}`}
                              onClick={() => updateSmartFilter({ aiLearning: sf.aiLearning === false })}
                            >
                              <span className="switch-knob" />
                            </button>
                          </div>

                          {spamModelStats && (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                flexWrap: 'wrap',
                                paddingTop: 8,
                                borderTop: '1px solid var(--border)',
                                fontSize: 11.5,
                                color: 'var(--text-muted)',
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                                  {!spamModelStats.d1Bound
                                    ? L('当前为纯 KV 模式（绑定 D1 后自动开启自学习）', 'KV-only mode (bind D1 to activate local learning)')
                                    : spamModelStats.pausedByBreaker
                                      ? L('⚠️ 已触发误拦熔断暂停（仅影子打分）', '⚠️ Paused by false-positive circuit breaker')
                                      : spamModelStats.active
                                        ? L('✅ 本地 AI 模型已生效', '✅ Local AI Model Active')
                                        : L('⏳ 样本积累中（达标前仅影子打分）', '⏳ Warming up (shadow scoring only)')}
                                </span>
                                {spamModelStats.d1Bound && (
                                  <span>
                                    {L(
                                      `广告 ${spamModelStats.spamCount}/${spamModelStats.minSpam}（${spamModelStats.spamUids}/${spamModelStats.minUids} 人）· 正常 ${spamModelStats.hamCount}/${spamModelStats.minHam}（${spamModelStats.hamUids}/${spamModelStats.minUids} 人）`,
                                      `Spam ${spamModelStats.spamCount}/${spamModelStats.minSpam} (${spamModelStats.spamUids}/${spamModelStats.minUids} users) · Normal ${spamModelStats.hamCount}/${spamModelStats.minHam} (${spamModelStats.hamUids}/${spamModelStats.minUids} users)`
                                    )}
                                  </span>
                                )}
                              </div>
                              {spamModelStats.d1Bound && (
                                <div style={{ display: 'flex', gap: 6 }}>
                                  {spamModelStats.pausedByBreaker && (
                                    <button
                                      type="button"
                                      className="btn btn-soft btn-sm"
                                      disabled={spamModelBusy}
                                      onClick={handleResumeSpamModel}
                                    >
                                      {L('恢复启用', 'Resume')}
                                    </button>
                                  )}
                                  {(spamModelStats.spamCount > 0 || spamModelStats.hamCount > 0) && (
                                    <button
                                      type="button"
                                      className="btn btn-soft btn-sm"
                                      disabled={spamModelBusy}
                                      onClick={handleResetSpamModel}
                                    >
                                      {L('重置学习', 'Reset')}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {(() => {
                  const prob = {
                    ...defaultProbation,
                    ...(draft.pmBot.probation || {}),
                  };
                  const probEnabled = prob.enabled !== false;
                  return (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                      <div className="list-row" style={{ paddingTop: 0 }}>
                        <div className="row-main">
                          <div className="row-title" style={{ fontSize: 13 }}>
                            🛡️ {L('新访客观察期', 'New-Visitor Probation Queue')}
                          </div>
                          <div className="row-desc wrap">
                            {L(
                              '刚通过验证的访客，前几条消息如果带链接、@用户名、联系方式或是转发的，会默认静默扣进小程序「访客 → 待审核」，不打扰通知群也不建垃圾话题；明显群发广告或命中屏蔽词会直接静默拉黑。',
                              'Silently holds early messages with links, @mentions, contacts, or forwards inside Mini App Review Queue without pinging your group; obvious ad blasts and blocked keywords are auto-banned.'
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={probEnabled}
                          className={`switch ${probEnabled ? 'on' : ''}`}
                          onClick={() => updateProbation({ enabled: !probEnabled })}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>

                      {probEnabled && (
                        <div
                          style={{
                            background: 'var(--bg-subtle)',
                            borderRadius: 14,
                            padding: 10,
                            marginTop: 8,
                          }}
                        >
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                            <div className="field" style={{ marginBottom: 0 }}>
                              <label className="field-label">{L('观察条数（1–20 条）', 'Messages (1–20)')}</label>
                              <input
                                className="input"
                                type="number"
                                min="1"
                                max="20"
                                value={prob.maxMessages}
                                onChange={(e) =>
                                  updateProbation({
                                    maxMessages: e.target.value === '' ? '' : Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                            <div className="field" style={{ marginBottom: 0 }}>
                              <label className="field-label">{L('观察时长（1–168 小时）', 'Duration (1–168 hrs)')}</label>
                              <input
                                className="input"
                                type="number"
                                min="1"
                                max="168"
                                value={prob.hours}
                                onChange={(e) =>
                                  updateProbation({
                                    hours: e.target.value === '' ? '' : Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label className="field-label">
                              {L('链接白名单域名（每行一个，自动匹配子域名）', 'Allowlisted Domains (one per line, includes subdomains)')}
                            </label>
                            <textarea
                              className="textarea"
                              rows={2}
                              value={probationDomainsText}
                              onChange={(e) => {
                                const nextText = e.target.value;
                                setProbationDomainsText(nextText);
                                const parsed = nextText
                                  .split(/[\r\n,，;；]+/)
                                  .map((s) => s.trim())
                                  .filter(Boolean);
                                updateProbation({ allowDomains: parsed });
                              }}
                              placeholder={L('例如：\ngithub.com\nexample.com', 'e.g.\ngithub.com\nexample.com')}
                            />
                          </div>

                          <div
                            className="list-row"
                            style={{ marginTop: 8, paddingTop: 8, paddingBottom: 0, borderTop: '1px solid var(--border)' }}
                          >
                            <div className="row-main">
                              <div className="row-title" style={{ fontSize: 12.5 }}>
                                {L('同时向通知群 / 私聊推送待审核提醒', 'Also Push Review Alerts to Group / DM')}
                              </div>
                              <div className="row-desc wrap">
                                {L(
                                  '默认关闭（推荐）：避免广告文案通过通知群直接发到你眼前或提前建垃圾话题，打开小程序看角标审核即可。',
                                  'Off by default (recommended): keeps review items quietly in Mini App without pushing spam previews or creating topics.'
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={Boolean(prob.notifyInChat)}
                              className={`switch ${prob.notifyInChat ? 'on' : ''}`}
                              onClick={() => updateProbation({ notifyInChat: !prob.notifyInChat })}
                            >
                              <span className="switch-knob" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="field" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                  <div className="kw-field-head">
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      {L('广告屏蔽关键词（自动去零宽/全角/同形字/隔字混淆）', 'Blocked Spam Keywords (auto de-obfuscation)')}
                      {(() => {
                        const kwCount = splitBlockedKeywords(draft.pmBot.blockedKeywords || '').length;
                        return kwCount > 0 ? (
                          <span style={{ marginLeft: 6, color: 'var(--accent)', fontWeight: 600 }}>
                            {L(`· 已解析 ${kwCount} 个词`, `· ${kwCount} active`)}
                          </span>
                        ) : null;
                      })()}
                    </label>
                    {Boolean((draft.pmBot.blockedKeywords || '').trim()) && (
                      <button
                        type="button"
                        className="kw-preset-group-add remove"
                        onClick={() => {
                          updateField('pmBot', 'blockedKeywords', '');
                          haptic('light');
                          onToast(L('已清空屏蔽关键词（记得点击保存生效）', 'Cleared blocked keywords (remember to save)'));
                        }}
                      >
                        {L('清空全部', 'Clear All')}
                      </button>
                    )}
                  </div>

                  <div className="kw-preset-box">
                    {KEYWORD_PRESET_GROUPS.map((group) => {
                      const rawKw = draft.pmBot.blockedKeywords || '';
                      const allAdded = group.keywords.every((kw) => hasBlockedKeyword(rawKw, kw));
                      const groupLabel = isEn ? group.labelEn || group.label : group.label;
                      return (
                        <div className="kw-preset-group" key={group.id}>
                          <div className="kw-preset-group-head">
                            <span className="kw-preset-group-label">{groupLabel}</span>
                            <button
                              type="button"
                              className={`kw-preset-group-add ${allAdded ? 'remove' : ''}`}
                              onClick={() => {
                                if (allAdded) {
                                  const res = removeBlockedKeywordGroup(rawKw, group.keywords);
                                  updateField('pmBot', 'blockedKeywords', res.value);
                                  haptic('light');
                                  if (res.removedCount > 0) {
                                    onToast(
                                      L(
                                        `已移除「${groupLabel}」${res.removedCount} 个词`,
                                        `Removed ${res.removedCount} keyword(s) from ${groupLabel}`
                                      )
                                    );
                                  }
                                  return;
                                }
                                const res = addBlockedKeywordGroup(rawKw, group.keywords, BLOCKED_KEYWORD_MAX_LENGTH);
                                updateField('pmBot', 'blockedKeywords', res.value);
                                haptic('light');
                                if (res.truncated) {
                                  onToast(
                                    L(
                                      `已达 ${BLOCKED_KEYWORD_MAX_LENGTH} 字符上限，仅添加部分预设词`,
                                      `Reached ${BLOCKED_KEYWORD_MAX_LENGTH}-char limit; partially added`
                                    )
                                  );
                                } else if (res.addedCount > 0) {
                                  onToast(
                                    L(
                                      `已添加「${groupLabel}」${res.addedCount} 个词`,
                                      `Added ${res.addedCount} keyword(s) from ${groupLabel}`
                                    )
                                  );
                                }
                              }}
                            >
                              {allAdded ? L('移除整组', 'Remove Group') : L('+ 整组添加', '+ Add Group')}
                            </button>
                          </div>
                          <div className="kw-preset-pills">
                            {group.keywords.map((kw) => {
                              const active = hasBlockedKeyword(rawKw, kw);
                              return (
                                <button
                                  key={kw}
                                  type="button"
                                  className={`kw-preset-pill ${active ? 'active' : ''}`}
                                  aria-pressed={active}
                                  onClick={() => {
                                    const res = toggleBlockedKeyword(rawKw, kw, BLOCKED_KEYWORD_MAX_LENGTH);
                                    if (res.truncated) {
                                      onToast(
                                        L(
                                          `已达 ${BLOCKED_KEYWORD_MAX_LENGTH} 字符上限，无法继续添加`,
                                          `Reached ${BLOCKED_KEYWORD_MAX_LENGTH}-char limit`
                                        )
                                      );
                                      return;
                                    }
                                    updateField('pmBot', 'blockedKeywords', res.value);
                                    haptic('light');
                                  }}
                                >
                                  {active ? '✓ ' : '+ '}
                                  {kw}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <textarea
                    className="textarea"
                    maxLength={BLOCKED_KEYWORD_MAX_LENGTH}
                    value={draft.pmBot.blockedKeywords || ''}
                    onChange={(e) => updateField('pmBot', 'blockedKeywords', e.target.value)}
                    placeholder={L(
                      '逗号或换行分隔，可点上方预设快速加入，或手动填写广告特有短语',
                      'Comma or newline separated; tap presets above or type ad-specific phrases'
                    )}
                  />
                  <div className="row-desc wrap" style={{ marginTop: 6 }}>
                    {L(
                      '务必用英文/中文逗号或换行分隔（不要只用空格分隔多个词）。命中的消息会被静默丢弃，未验证或观察期内的新访客命中时直接自动拉黑并记入「已拦截明细」；熟人可设为永久信任不受限制。',
                      'Separate keywords with commas or newlines (not spaces alone). Matched messages are silently dropped; unverified or probation visitors are auto-banned and logged in Blocked Logs. Trusted visitors bypass filtering.'
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 5: Pre-Start Greeting, Panel Entry Visibility, Auto-Reply & Optional Group Check-in */}
        {section === 'welcome' && (
          <>
            <div className="card">
              <button
                type="button"
                className="update-collapse-head"
                aria-expanded={launchGuideOpen}
                onClick={() => {
                  haptic('light');
                  setLaunchGuideOpen((v) => !v);
                }}
              >
                <span className="update-collapse-title">
                  <span>🚀 {L('部署好了怎么用起来？（免费号也能放）', 'How to Share & Use (No Premium Needed)')}</span>
                  <span className="update-collapse-badge">{L('简介文案 / 频道 / 签名', 'Bio / Channel / Sig')}</span>
                </span>
                {launchGuideOpen ? (
                  <ChevronDown size={15} style={{ flexShrink: 0 }} />
                ) : (
                  <ChevronRight size={15} style={{ flexShrink: 0 }} />
                )}
              </button>
              {launchGuideOpen && (
                <div style={{ marginTop: 10 }}>
                  <LaunchGuideCard
                    bot={botInfo}
                    copyShareUrl={shareUrl}
                    onToast={onToast}
                  />
                </div>
              )}
            </div>

            <div className="card">
              <div className="field-label" style={{ marginBottom: 8 }}>
                👋 {L('进门欢迎引导与面板入口', 'Welcome Greeting & Entry Controls')}
              </div>

              <div className="field">
                <label className="field-label">{L('主人欢迎 / 引导语', 'Welcome / Greeting Text')}</label>
                <textarea
                  className="textarea"
                  value={draft.pmBot.welcomeText}
                  onChange={(e) => updateField('pmBot', 'welcomeText', e.target.value)}
                  placeholder={L(
                    '例如：你好呀 🌸 点击下方「开始」完成简单验证后，即可直接打字联系我。',
                    'e.g. Hi 🌸 Tap Start below to complete a quick check and message me directly.'
                  )}
                />
              </div>

              <div className="list-row">
                <div className="row-main">
                  <div className="row-title" style={{ fontSize: 13 }}>
                    {L('同步欢迎语到机器人顶部介绍框（推荐）', 'Sync Greeting to Bot Pre-Start Description (Recommended)')}
                  </div>
                  <div className="row-desc wrap">
                    {L(
                      '开启后保存设置会自动更新 Telegram 机器人的官方介绍文字，陌生人点开聊天窗、还没按「开始」时就能直接在屏幕中央看到上面的引导语',
                      'Automatically updates the bot’s Telegram description on save so newcomers see your greeting before tapping Start'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className={`switch ${draft.pmBot.syncBotDescription !== false ? 'on' : ''}`}
                  onClick={() =>
                    updateField('pmBot', 'syncBotDescription', draft.pmBot.syncBotDescription === false)
                  }
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={welcomeAdvancedOpen}
                  onClick={() => {
                    haptic('light');
                    setWelcomeAdvancedOpen((v) => !v);
                  }}
                >
                  <span className="update-collapse-title">
                    <span>⚙️ {L('更多欢迎配图与入口开关', 'More Welcome & Entry Options')}</span>
                    <span className="update-collapse-badge">{L('配图 / 左下角按钮 / 资料卡头像', 'Image / Menu / Avatar')}</span>
                  </span>
                  {welcomeAdvancedOpen ? (
                    <ChevronDown size={15} style={{ flexShrink: 0 }} />
                  ) : (
                    <ChevronRight size={15} style={{ flexShrink: 0 }} />
                  )}
                </button>

                {welcomeAdvancedOpen && (
                  <div style={{ marginTop: 10 }}>
                    <div className="field">
                      <label className="field-label">
                        {L('可选：/start 欢迎配图链接（https:// 图床直链，留空不发图）', 'Optional /start Welcome Image URL (https://; blank = text only)')}
                      </label>
                      <input
                        className="input"
                        value={draft.pmBot.welcomeImageUrl || ''}
                        onChange={(e) => updateField('pmBot', 'welcomeImageUrl', e.target.value)}
                        placeholder="https://example.com/welcome.jpg"
                      />
                      <div className="row-desc wrap" style={{ marginTop: 5 }}>
                        {isEn ? (
                          <>
                            💡 Tip: To also show a cover image above the pre-Start box, upload one via <code>@BotFather</code> → <code>Edit Bot</code> → <code>Edit Description Picture</code>.
                          </>
                        ) : (
                          <>
                            💡 小贴士：若还想在陌生人未按「开始」前的介绍框顶部展示固定封面图，在 <code>@BotFather</code> → <code>Edit Bot</code> → <code>Edit Description Picture</code> 上传一张图片即可永久显示。
                          </>
                        )}
                      </div>
                    </div>

                    <div className="list-row" style={{ marginTop: 6, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                      <div className="row-main">
                        <div className="row-title" style={{ fontSize: 13 }}>
                          {L('点 /start 时展示欢迎引导语', 'Show Greeting on /start')}
                        </div>
                        <div className="row-desc wrap">
                          {L(
                            '陌生人点「开始」会立即弹出人机验证（开启本项时验证题上方会附带你的欢迎语；关闭则直接弹出纯净验证题）',
                            'Includes your greeting above the verification prompt when strangers tap Start; turn off for verification only'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch ${draft.pmBot.enableStartWelcome !== false ? 'on' : ''}`}
                        onClick={() => updateField('pmBot', 'enableStartWelcome', draft.pmBot.enableStartWelcome === false)}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div className="list-row">
                      <div className="row-main">
                        <div className="row-title" style={{ fontSize: 13 }}>
                          {L('验证通过后附带「查看个人面板」按钮', 'Attach "Open Panel" Button After Verification')}
                        </div>
                        <div className="row-desc wrap">
                          {L(
                            '验证通过提示「现在可以打字给主人发消息了」下方是否附带个人面板入口按钮（纯私聊党可关闭）',
                            'Shows a button to open your card right under the verification-passed message'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch ${draft.pmBot.showPanelButtonInWelcome !== false ? 'on' : ''}`}
                        onClick={() =>
                          updateField('pmBot', 'showPanelButtonInWelcome', draft.pmBot.showPanelButtonInWelcome === false)
                        }
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div className="list-row">
                      <div className="row-main">
                        <div className="row-title" style={{ fontSize: 13 }}>
                          {L('聊天框左下角显示「个人面板」按钮', 'Show Bottom-Left Mini App Menu Button')}
                        </div>
                        <div className="row-desc wrap">
                          {L(
                            '关闭并保存后，左下角将恢复为普通命令菜单（隐藏面板入口；站长随时发 /panel 仍可打开面板后台）',
                            'When off, reverts to Telegram’s standard command menu (owners can still send /panel anytime)'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch ${draft.pmBot.showChatMenuButton !== false ? 'on' : ''}`}
                        onClick={() =>
                          updateField('pmBot', 'showChatMenuButton', draft.pmBot.showChatMenuButton === false)
                        }
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div className="list-row">
                      <div className="row-main">
                        <div className="row-title" style={{ fontSize: 13 }}>
                          {L('话题访客资料卡附带对方头像', 'Include Visitor Avatar in Forum Topic Cards')}
                        </div>
                        <div className="row-desc wrap">
                          {L(
                            '开启后，新建话题及 /info 资料卡将附带访客 TG 头像大图（点击卡片昵称亦可直达资料页）',
                            'Attaches the visitor’s Telegram profile photo to new topic cards and /info'
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch ${draft.pmBot.showVisitorAvatarInCard ? 'on' : ''}`}
                        onClick={() => updateField('pmBot', 'showVisitorAvatarInCard', !draft.pmBot.showVisitorAvatarInCard)}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="field-label" style={{ marginBottom: 6 }}>
                💬 {L('自动回复与关键词回复', 'Auto-Reply & Keyword Rules')}
              </div>

              <div className="list-row">
                <div className="row-main">
                  <div className="row-title" style={{ fontSize: 13 }}>
                    {L('收到消息自动回复（忙碌 / 离线提示）', 'Auto-Reply on Incoming Messages (Busy / Away)')}
                  </div>
                  <div className="row-desc wrap">
                    {L(
                      '访客通过验证发消息时自动回复一条回执，按冷却间隔防刷屏（命中关键词规则时不会重复触发）',
                      'Sends an automatic receipt to verified visitors with cooldown protection (skipped when a keyword rule matches)'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className={`switch ${draft.pmBot.autoReplyEnabled ? 'on' : ''}`}
                  onClick={() => updateField('pmBot', 'autoReplyEnabled', !draft.pmBot.autoReplyEnabled)}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              {draft.pmBot.autoReplyEnabled && (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    borderRadius: 14,
                    padding: 10,
                    marginTop: 8,
                    marginBottom: 10,
                  }}
                >
                  <div className="field" style={{ marginBottom: 8 }}>
                    <label className="field-label">{L('自动回复内容', 'Auto-Reply Message')}</label>
                    <textarea
                      className="textarea"
                      value={draft.pmBot.autoReplyText ?? ''}
                      onChange={(e) => updateField('pmBot', 'autoReplyText', e.target.value)}
                      placeholder={L(
                        '例如：已收到您的消息 🌸 看到后会第一时间回复，请稍等片刻～',
                        'e.g. Message received 🌸 I will reply as soon as I see it!'
                      )}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label className="field-label">
                      {L('同一访客冷却间隔（分钟，1–1440，避免连发消息反复回执）', 'Per-Visitor Cooldown (1–1440 min)')}
                    </label>
                    <input
                      className="input"
                      type="number"
                      min="1"
                      max="1440"
                      value={draft.pmBot.autoReplyCooldownMinutes ?? 30}
                      onChange={(e) =>
                        updateField(
                          'pmBot',
                          'autoReplyCooldownMinutes',
                          e.target.value === '' ? '' : Number(e.target.value)
                        )
                      }
                    />
                  </div>
                </div>
              )}

              <div
                style={{
                  background: 'var(--bg-subtle)',
                  borderRadius: 16,
                  padding: 12,
                  marginTop: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 700 }}>
                    🎯 {L(
                      `关键词自动回复（${(draft.pmBot.keywordReplies || []).length} / 50 条）`,
                      `Keyword Auto-Replies (${(draft.pmBot.keywordReplies || []).length} / 50)`
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => {
                      if (showKeywordAdder) {
                        resetKeywordForm();
                        setShowKeywordAdder(false);
                      } else {
                        resetKeywordForm();
                        setShowKeywordAdder(true);
                      }
                    }}
                  >
                    <Plus size={13} /> {showKeywordAdder ? L('收起', 'Close') : L('添加规则', 'Add Rule')}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, lineHeight: 1.5 }}>
                  {L(
                    '仅对通过验证的访客生效（不区分大小写，多个关键词用逗号或换行分隔，按顺序命中第一条）。',
                    'Applies only to verified visitors (case-insensitive; separate keywords with commas or newlines; first match wins).'
                  )}
                </div>

                {showKeywordAdder && (
                  <div
                    style={{
                      background: 'var(--bg-elevated)',
                      borderRadius: 14,
                      padding: 10,
                      marginBottom: 10,
                      border: '1px solid var(--accent-line)',
                    }}
                  >
                    <div className="field" style={{ marginBottom: 8 }}>
                      <label className="field-label">
                        {L('触发关键词（逗号 / 换行 / | 分隔）', 'Trigger Keywords (comma / newline / | separated)')}
                      </label>
                      <input
                        className="input"
                        value={kwInput}
                        onChange={(e) => setKwInput(e.target.value)}
                        placeholder={L('例如：友链, 交换友链, 博客链接', 'e.g. blogroll, collab, pricing')}
                      />
                    </div>

                    <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                      {[
                        { id: 'contains', label: L('包含匹配（推荐）', 'Contains (Recommended)') },
                        { id: 'exact', label: L('精确匹配', 'Exact Match') },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`pill ${kwMatchMode === opt.id ? 'rose' : ''}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setKwMatchMode(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="field" style={{ marginBottom: 8 }}>
                      <label className="field-label">{L('自动回复内容', 'Reply Message')}</label>
                      <textarea
                        className="textarea"
                        value={kwReply}
                        onChange={(e) => setKwReply(e.target.value)}
                        placeholder={L(
                          '例如：欢迎互换友链！请直接发我你的站名、链接和头像～',
                          'e.g. Happy to exchange links! Please send your site name and URL.'
                        )}
                      />
                    </div>

                    <div className="list-row" style={{ marginBottom: 8 }}>
                      <div className="row-main">
                        <div className="row-title" style={{ fontSize: 12 }}>
                          {L('命中后同时转发给站长', 'Also Forward Message to Owner')}
                        </div>
                        <div className="row-desc wrap">
                          {L('关闭则仅向访客自动回复，不打扰通知群', 'Turn off to auto-reply silently without notifying you')}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch ${kwForward ? 'on' : ''}`}
                        onClick={() => setKwForward((v) => !v)}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ flex: 1 }}
                        onClick={handleSaveKeywordRule}
                      >
                        {editingKeywordId ? L('保存修改', 'Update Rule') : L('加入规则列表', 'Add Rule')}
                      </button>
                      {editingKeywordId && (
                        <button
                          type="button"
                          className="btn btn-soft"
                          onClick={() => {
                            resetKeywordForm();
                            setShowKeywordAdder(false);
                          }}
                        >
                          {L('取消', 'Cancel')}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {(draft.pmBot.keywordReplies || []).length === 0 && !showKeywordAdder && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: '6px 0' }}>
                    {L(
                      '暂无关键词规则，点右上角「添加规则」即可配置常见问题秒回 ✨',
                      'No keyword rules yet — tap "Add Rule" above for instant FAQ replies ✨'
                    )}
                  </div>
                )}

                {(draft.pmBot.keywordReplies || []).map((rule, idx) => (
                  <div
                    key={rule.id || idx}
                    style={{
                      background: 'var(--bg-elevated)',
                      borderRadius: 13,
                      padding: 10,
                      marginBottom: 6,
                      opacity: rule.enabled === false ? 0.55 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
                        <span className="pill rose" style={{ fontSize: 10, padding: '2px 7px' }}>
                          {rule.matchMode === 'exact' ? L('精确', 'Exact') : L('包含', 'Contains')}
                        </span>
                        <span className="pill" style={{ fontSize: 10, padding: '2px 7px' }}>
                          {rule.forwardToAdmin !== false ? L('转发站长', 'Forward') : L('静默直回', 'Silent')}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 700, wordBreak: 'break-all' }}>
                          {rule.keywords}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="pill"
                          style={{ cursor: 'pointer', fontSize: 10, padding: '2px 7px' }}
                          onClick={() => handleEditKeywordRule(rule)}
                        >
                          {L('编辑', 'Edit')}
                        </button>
                        <button
                          type="button"
                          className={`switch ${rule.enabled !== false ? 'on' : ''}`}
                          style={{ transform: 'scale(0.82)' }}
                          title={rule.enabled !== false ? L('已启用', 'Enabled') : L('已暂停', 'Paused')}
                          onClick={() =>
                            updateField(
                              'pmBot',
                              'keywordReplies',
                              (draft.pmBot.keywordReplies || []).map((r, i) =>
                                i === idx ? { ...r, enabled: r.enabled === false } : r
                              )
                            )
                          }
                        >
                          <span className="switch-knob" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={L('删除规则', 'Delete rule')}
                          onClick={() => {
                            if (editingKeywordId === rule.id) {
                              resetKeywordForm();
                              setShowKeywordAdder(false);
                            }
                            updateField(
                              'pmBot',
                              'keywordReplies',
                              (draft.pmBot.keywordReplies || []).filter((_, i) => i !== idx)
                            );
                          }}
                        >
                          <Trash2 size={14} color="var(--red)" />
                        </button>
                      </div>
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                        marginTop: 6,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                        lineHeight: 1.45,
                      }}
                    >
                      {rule.reply}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="list-row">
                <div className="row-main">
                  <div className="row-title" style={{ fontSize: 13 }}>
                    🎁 {L('群签到与积分徽章模式（社区群可选）', 'Group Check-in & Badges Mode (Optional)')}
                  </div>
                  <div className="row-desc wrap">
                    {L(
                      '个人名片默认关闭；开启后支持群员每日 /checkin 签到、连签奖励、等级与徽章墙',
                      'Off by default for personal cards; enables /checkin, streaks, levels & badges for community groups'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className={`switch ${draft.community.enableCheckin ? 'on' : ''}`}
                  onClick={() => updateField('community', 'enableCheckin', !draft.community.enableCheckin)}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              {draft.community.enableCheckin && (
                <>
                  <div className="list-row" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <div className="row-main">
                      <div className="row-title" style={{ fontSize: 13 }}>
                        🏅 {L('展示成就徽章墙', 'Show Achievement Badges')}
                      </div>
                      <div className="row-desc wrap">
                        {L(
                          '开启后以高定矢量珐琅徽章 + 实时解锁进度展示；觉得不需要可单独隐藏，不影响签到与积分',
                          'Displays 8 theme-adaptive enamel badges with live progress; hiding won’t affect points'
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.community.showBadges !== false}
                      className={`switch ${draft.community.showBadges !== false ? 'on' : ''}`}
                      onClick={() =>
                        updateField('community', 'showBadges', !(draft.community.showBadges !== false))
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
                  <div className="field">
                    <label className="field-label">{L('每日最低积分', 'Min Daily Points')}</label>
                    <input
                      className="input"
                      type="number"
                      value={draft.community.dailyMinPoints}
                      onChange={(e) => updateField('community', 'dailyMinPoints', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{L('每日最高积分', 'Max Daily Points')}</label>
                    <input
                      className="input"
                      type="number"
                      value={draft.community.dailyMaxPoints}
                      onChange={(e) => updateField('community', 'dailyMaxPoints', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{L('连签每日递增奖励', 'Daily Streak Bonus')}</label>
                    <input
                      className="input"
                      type="number"
                      value={draft.community.streakStepBonus}
                      onChange={(e) => updateField('community', 'streakStepBonus', Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{L('积分单位名称', 'Points Unit Name')}</label>
                    <input
                      className="input"
                      value={draft.community.currencyName}
                      onChange={(e) => updateField('community', 'currencyName', e.target.value)}
                    />
                  </div>
                </div>
                </>
              )}
            </div>
          </>
        )}

        {/* Section 6: Version Checker (Scheme A) & Optional 1-Click Fork Sync (Scheme B) */}
        {section === 'update' && (() => {
          const updater = draft.updater || { forkRepo: '', branch: 'main', githubToken: '' };
          const cleanedFork = String(updater.forkRepo || '')
            .trim()
            .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
            .replace(/\.git$/i, '')
            .replace(/\/+$/, '');
          const manualSyncUrl = cleanedFork
            ? `https://github.com/${cleanedFork}`
            : updateInfo?.releaseUrl || 'https://github.com/mango0114/rose-panel-bot/releases';
          const hasToken = Boolean(updater.githubToken?.trim() || updater.tokenFromEnv);
          const currentVerLabel = updateInfo?.currentVersion || appVersion ? `v${updateInfo?.currentVersion || appVersion}` : '—';

          return (
            <>
              <div className="card update-hero-card">
                <div className="update-hero-head">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span className="row-title" style={{ fontSize: 15 }}>
                        RosePanel {currentVerLabel}
                      </span>
                      <span
                        className={`pill ${updateInfo?.hasUpdate ? 'rose' : ''}`}
                        style={{ fontSize: 11, padding: '2px 8px' }}
                      >
                        {checkingUpdate
                          ? L('检查中…', 'Checking…')
                          : updateInfo?.hasUpdate
                            ? L(`🎉 有新版 v${updateInfo.latestVersion}`, `🎉 v${updateInfo.latestVersion} available`)
                            : updateInfo?.ok
                              ? L('✅ 已是最新', '✅ Up to date')
                              : L('未检查', 'Unchecked')}
                      </span>
                    </div>
                    <div className="row-desc wrap" style={{ marginTop: 4 }}>
                      {updateInfo?.hasUpdate
                        ? L(
                            `新版 v${updateInfo.latestVersion} 已发布，升级保留全部数据`,
                            `v${updateInfo.latestVersion} is out — upgrading preserves all data`
                          )
                        : updateInfo?.ok
                          ? L('当前已是 GitHub 官方最新版', 'Running the latest official release')
                          : L('点击检查 GitHub 官方最新版', 'Tap to check GitHub for updates')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${updateInfo?.hasUpdate ? 'btn-soft' : 'btn-primary'}`}
                    style={{ flexShrink: 0 }}
                    disabled={checkingUpdate}
                    onClick={() => handleCheckUpdate(true)}
                  >
                    <RefreshCw size={13} className={checkingUpdate ? 'spin' : ''} /> {L('检查新版本', 'Check Updates')}
                  </button>
                </div>

                {updateInfo?.error && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: '8px 11px',
                      borderRadius: 12,
                      fontSize: 12,
                      background: 'var(--red-soft)',
                      color: 'var(--red)',
                    }}
                  >
                    ⚠️ {updateInfo.error}
                  </div>
                )}

                {updateInfo?.hasUpdate && updateInfo?.notes && (
                  <div className="update-notes-box">{updateInfo.notes}</div>
                )}

                <div className="update-link-bar">
                  <button
                    type="button"
                    className="update-link-item"
                    onClick={() => openExternalUrl(REPO_URL)}
                  >
                    <Globe size={13} /> {L('项目主页', 'GitHub Repo')}
                  </button>
                  <span className="update-link-sep" aria-hidden="true" />
                  <button
                    type="button"
                    className="update-link-item"
                    onClick={() => (onOpenWhatsNew ? onOpenWhatsNew() : openExternalUrl(CHANGELOG_URL))}
                  >
                    <Sparkles size={13} /> {L('更新日志', 'Changelog')}
                  </button>
                </div>
              </div>

              <div className="card" style={{ marginBottom: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span className="row-title" style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Database size={14} /> {L('数据存储', 'Data Storage')}
                      </span>
                      <span
                        className={`pill ${storageStatus.d1Bound ? 'rose' : ''}`}
                        style={{ fontSize: 11, padding: '2px 8px' }}
                      >
                        {storageStatus.d1Bound
                          ? storageStatus.loaded
                            ? L(
                                `D1 · 已迁移 ${storageStatus.done} / ${storageStatus.total} 个访客`,
                                `D1 · Migrated ${storageStatus.done} / ${storageStatus.total}`
                              )
                            : L('D1 · 读取进度中…', 'D1 · Loading…')
                          : L('KV（未绑定 D1）', 'KV (D1 not bound)')}
                      </span>
                    </div>
                    <div className="row-desc wrap" style={{ marginTop: 5, lineHeight: 1.5 }}>
                      {storageStatus.d1Bound ? (
                        storageStatus.loaded && storageStatus.finished ? (
                          L(
                            '聊天记录与消息映射已由 Cloudflare D1 承载，KV 旧数据原样保留作为备份。',
                            'Chat histories & message maps run on Cloudflare D1; legacy KV records remain intact as backup.'
                          )
                        ) : (
                          L(
                            '老访客打开聊天记录时会自动按需迁移；也可点击右侧「一键迁移」分批搬完（KV 旧数据保留不删）。',
                            'Legacy visitors migrate on demand when opened, or click "Migrate All" to batch-migrate now (KV backup stays untouched).'
                          )
                        )
                      ) : isEn ? (
                        <>
                          Currently using Workers KV. Bind a D1 database (binding <code>DB</code>, name{' '}
                          <code>rose-panel-bot</code>) to save daily KV write quota and unlock full-history search & infinite pagination.
                        </>
                      ) : (
                        <>
                          当前使用 Workers KV 存储，行为与旧版完全一致；绑定 D1 数据库（变量名 <code>DB</code>，库名{' '}
                          <code>rose-panel-bot</code>）后可节省每日 KV 写入配额并保留完整聊天历史。
                        </>
                      )}
                    </div>
                  </div>

                  {storageStatus.d1Bound ? (
                    <button
                      type="button"
                      className={`btn btn-sm ${storageStatus.loaded && storageStatus.finished ? 'btn-subtle' : 'btn-primary'}`}
                      style={{ flexShrink: 0 }}
                      disabled={migratingStorage || loadingStorage || (storageStatus.loaded && storageStatus.finished)}
                      onClick={handleMigrateAllVisitors}
                    >
                      <RefreshCw size={13} className={migratingStorage || loadingStorage ? 'spin' : ''} />{' '}
                      {migratingStorage
                        ? L(`迁移中 (${storageStatus.done}/${storageStatus.total})…`, `Migrating (${storageStatus.done}/${storageStatus.total})…`)
                        : storageStatus.loaded && storageStatus.finished
                          ? L('已全部迁移', 'All Migrated')
                          : L('一键迁移', 'Migrate All')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-subtle btn-sm"
                      style={{ flexShrink: 0 }}
                      onClick={() => openExternalUrl(`${REPO_URL}/blob/main/docs/SETUP_GUIDE.md#d1-storage`)}
                    >
                      <ExternalLink size={13} /> {L('手动绑定步骤', 'Bind D1 Guide')}
                    </button>
                  )}
                </div>

                {migrationFeedback && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: '8px 11px',
                      borderRadius: 12,
                      fontSize: 12,
                      lineHeight: 1.5,
                      background: migrationFeedback.ok ? 'var(--green-soft)' : 'var(--red-soft)',
                      color: migrationFeedback.ok ? 'var(--green)' : 'var(--red)',
                    }}
                  >
                    {migrationFeedback.ok ? '' : '⚠️ '}
                    {migrationFeedback.text}
                  </div>
                )}

                {storageStatus.d1Bound && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                    <label className="field-label" style={{ marginBottom: 6 }}>
                      {L('聊天记录保留时长（D1 自动清理）', 'Chat Retention Period (D1 Auto-Cleanup)')}
                    </label>
                    <div className="chip-row" style={{ marginBottom: 6 }}>
                      {[
                        { days: 0, label: L('永久保留', 'Forever') },
                        { days: 365, label: L('保留 1 年', '1 Year') },
                        { days: 180, label: L('保留 6 个月', '6 Months') },
                      ].map((opt) => {
                        const active = Number(draft.pmBot?.chatRetentionDays || 0) === opt.days;
                        return (
                          <button
                            key={opt.days}
                            type="button"
                            className={`chip ${active ? 'active' : ''}`}
                            onClick={() => {
                              haptic('light');
                              updateField('pmBot', 'chatRetentionDays', opt.days);
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="row-desc wrap" style={{ lineHeight: 1.5 }}>
                      {Number(draft.pmBot?.chatRetentionDays || 0) > 0
                        ? L(
                            `每日定时任务将分批清理超过 ${
                              Number(draft.pmBot?.chatRetentionDays) === 365 ? '1 年' : '6 个月'
                            } 的 D1 聊天消息与对应链接（单次最多约 2,500 条，历史消息较多时会在几天内自动清完；0 KV 写入，KV 旧备份不删）。若同账号多实例共用 rose-panel-bot 库，请先为各实例配置独立的 database_name。`,
                            `Daily cron prunes D1 messages & links older than ${
                              Number(draft.pmBot?.chatRetentionDays) === 365 ? '1 year' : '6 months'
                            } in batches (up to ~2,500/run, 0 KV writes, KV backup untouched). Give each Worker its own database_name if running multiple instances.`
                          )
                        : L(
                            '默认永久保留全部 D1 聊天记录（KV 旧备份始终不删除）；修改后记得点击下方「保存全部设置」。',
                            'Keeps all D1 chat history forever by default (KV backup is never deleted). Tap "Save All Settings" below after changes.'
                          )}
                    </div>
                  </div>
                )}
              </div>

              <div className="card update-fork-card">
                <button
                  type="button"
                  className="update-collapse-head"
                  aria-expanded={forkCardOpen}
                  onClick={() => setForkCardOpen((prev) => !prev)}
                >
                  <span className="update-collapse-title">
                    <GitFork size={14} />
                    <span>{L('Fork 同步更新', 'Fork Sync Updater')}</span>
                    <span className="update-collapse-badge">
                      {cleanedFork ? cleanedFork : L('仅 Fork 部署', 'Fork deploys only')}
                    </span>
                  </span>
                  {forkCardOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </button>

                {forkCardOpen && (
                  <div className="update-fork-body">
                    <div className="row-desc wrap" style={{ marginBottom: 10, lineHeight: 1.5 }}>
                      {isEn ? (
                        <>
                          Upgrades only sync code — KV data is <b>100% preserved</b>, and D1 auto-migrates chat history when bound.
                        </>
                      ) : (
                        <>
                          升级仅同步代码，KV 数据 <b>100% 原样保留</b>；绑定 D1 后聊天数据自动迁移到 D1。
                        </>
                      )}
                    </div>

                    <div className="field">
                      <label className="field-label">
                        {L('我 Fork 的 GitHub 仓库（owner/repo）', 'Your Forked GitHub Repo (owner/repo)')}
                      </label>
                      <input
                        className="input"
                        value={updater.forkRepo || ''}
                        onChange={(e) => updateField('updater', 'forkRepo', e.target.value)}
                        placeholder={L('例如：yourname/rose-panel-bot', 'e.g. yourname/rose-panel-bot')}
                      />
                    </div>

                    <div className="field">
                      <label className="field-label">
                        {L('GitHub Token（选填 · 仅存自己 KV，留空则手动跳转同步）', 'GitHub Token (optional · stored in your KV; leave blank to sync manually)')}
                      </label>
                      <input
                        className="input"
                        type="password"
                        value={updater.githubToken || ''}
                        onChange={(e) => updateField('updater', 'githubToken', e.target.value)}
                        placeholder={
                          updater.tokenFromEnv
                            ? L('已通过环境变量 GITHUB_UPDATE_TOKEN 配置', 'Configured via GITHUB_UPDATE_TOKEN secret')
                            : L('github_pat_...（不填即可零密钥更新）', 'github_pat_... (optional)')
                        }
                      />
                    </div>

                    <div className="update-fork-actions">
                      {hasToken ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1 }}
                            disabled={syncingFork || !cleanedFork}
                            onClick={handleSyncFork}
                          >
                            <Rocket size={14} />{' '}
                            {syncingFork
                              ? L('正在同步…', 'Syncing…')
                              : L('一键同步 Fork 并触发云端更新', '1-Click Sync Fork & Deploy')}
                          </button>
                          {cleanedFork && (
                            <button
                              type="button"
                              className="btn btn-subtle btn-sm"
                              title={L('前往我的 Fork 点 Sync fork', 'Open Fork on GitHub')}
                              onClick={() => openExternalUrl(manualSyncUrl)}
                            >
                              <ExternalLink size={13} /> Fork
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-block btn-sm"
                          disabled={!cleanedFork}
                          onClick={() => openExternalUrl(manualSyncUrl)}
                        >
                          <ExternalLink size={14} />{' '}
                          {cleanedFork
                            ? L('前往我的 Fork 点 Sync fork', 'Open Fork → Sync fork')
                            : L('请先填写上方的 Fork 仓库名', 'Enter your Fork repo above first')}
                        </button>
                      )}
                    </div>

                    {syncResult && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: '9px 12px',
                          borderRadius: 12,
                          fontSize: 12,
                          lineHeight: 1.5,
                          background: syncResult.ok ? 'var(--green-soft)' : 'var(--red-soft)',
                          color: syncResult.ok ? 'var(--green)' : 'var(--red)',
                        }}
                      >
                        {syncResult.ok ? '' : '❌ '}
                        {syncResult.text}
                      </div>
                    )}

                    <button
                      type="button"
                      className="update-adv-toggle"
                      aria-expanded={forkAdvancedOpen}
                      onClick={() => setForkAdvancedOpen((prev) => !prev)}
                    >
                      {forkAdvancedOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      <span>{L('高级选项与权限说明', 'Advanced Options & Permissions')}</span>
                    </button>

                    {forkAdvancedOpen && (
                      <div className="update-adv-panel">
                        <div className="field" style={{ marginBottom: 8 }}>
                          <label className="field-label">{L('同步分支名（默认 main）', 'Sync Branch (default: main)')}</label>
                          <input
                            className="input"
                            value={updater.branch || 'main'}
                            onChange={(e) => updateField('updater', 'branch', e.target.value)}
                            placeholder="main"
                          />
                        </div>
                        <div className="row-desc wrap" style={{ lineHeight: 1.5 }}>
                          {isEn ? (
                            <>
                              • <b>Zero-token manual sync</b>: Open your Fork → click <b>Sync fork → Update branch</b>; Cloudflare rebuilds in ~30s.<br />
                              • <b>1-click in-app sync</b>: Grant a Fine-grained Token scoped only to your Fork with <code>Contents: Read and write</code> (plus <code>Workflows: Read and write</code> if updating workflows).<br />
                              • <b>Non-fork repo copy</b>: Merge upstream manually or re-fork following FAQ Q3.
                            </>
                          ) : (
                            <>
                              • <b>零密钥手动更新</b>：打开 Fork 仓库 → 点 <b>Sync fork → Update branch</b>，Cloudflare 约 30 秒重建。<br />
                              • <b>站内一键同步权限</b>：Fine-grained Token 仅授权当前 Fork 仓库，开启 <code>Contents: Read and write</code>（含 workflow 时再开 <code>Workflows: Read and write</code>）。<br />
                              • <b>非 Fork 独立副本</b>：无 Sync fork 按钮，请按教程 FAQ Q3 合并上游或重新 Fork。
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          );
        })()}

        {section === 'support' && <SupportRoseSection onToast={onToast} />}

        {section === 'update' ? (
          <>
            <StarSupportBanner onDismiss={null} />

            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-subtle btn-sm btn-block"
                onClick={() => {
                  haptic('light');
                  openExternalUrl(FEEDBACK_URL);
                }}
              >
                💬 {L('意见反馈', 'Send Feedback')}
              </button>
            </div>
          </>
        ) : section === 'support' ? null : (
          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-subtle btn-sm btn-block"
              onClick={() => {
                haptic('light');
                settingsBodyRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
              }}
            >
              <ArrowUp size={14} /> {L('回到顶部', 'Back to Top')}
            </button>
          </div>
        )}
        </div>

        {((section !== 'update' && section !== 'support') || isDirty) && (
          <div className="settings-sheet-footer">
            <button className="btn btn-primary btn-block" disabled={saving} onClick={handleSave}>
              <Check size={16} />{' '}
              {saving
                ? L('保存中…', 'Saving…')
                : isDirty
                  ? L('保存全部设置（有未保存更改）', 'Save All Settings (Unsaved)')
                  : L('保存全部设置', 'Save All Settings')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
