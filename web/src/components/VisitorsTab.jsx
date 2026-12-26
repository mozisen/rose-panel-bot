import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  Calendar,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, formatTimeAgo } from '../lib/api.js';
import {
  HISTORY_PAGE_SIZE,
  appendNewerHistory,
  buildHistoryUrl,
  buildSearchUrl,
  mergeLatestHistoryTail,
  prependOlderHistory,
  splitHighlightSegments,
} from '../lib/chatHistory.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  confirmDialog,
  copyText,
  formatSourceLabel,
  getTelegramWebApp,
  haptic,
  openExternalUrl,
} from '../lib/telegram.js';
import { Avatar, TgStickerMedia } from './Emblems.jsx';

const EMPTY_HISTORY = {
  photos: [],
  links: [],
  messages: [],
  hasMore: false,
  hasNewer: false,
  oldestCursor: null,
  newestCursor: null,
};

function renderHighlightedText(text, query) {
  const segments = splitHighlightSegments(text, query);
  return segments.map((seg, idx) =>
    seg.match ? (
      <mark key={idx} className="search-hl">
        {seg.text}
      </mark>
    ) : (
      <React.Fragment key={idx}>{seg.text}</React.Fragment>
    )
  );
}

const MAX_REPLY_PHOTO_BYTES = 10 * 1024 * 1024;
// A history request that takes longer than this is abandoned so later polls aren't blocked
const HISTORY_TIMEOUT_MS = 10000;
const REPLY_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const STATUS_META = {
  banned: { label: '已拉黑', labelEn: 'Banned', tone: 'red' },
  trusted: { label: '永久信任', labelEn: 'Trusted', tone: 'rose' },
  verified: { label: '已验证', labelEn: 'Verified', tone: 'green' },
  closed: { label: '已结单', labelEn: 'Closed', tone: 'amber' },
  pending: { label: '待验证', labelEn: 'Pending', tone: '' },
};

const PROBATION_REASON_LABELS = {
  link: { zh: '含链接', en: 'Link' },
  forwarded: { zh: '转发消息', en: 'Forwarded' },
  mention: { zh: '含 @用户名', en: '@Mention' },
  contact: { zh: '含联系方式', en: 'Contact info' },
};

const BLOCKED_REASON_META = {
  cas: { zh: 'CAS 黑名单', en: 'CAS Blacklist', tone: 'red' },
  keyword: { zh: '敏感词拦截', en: 'Blocked Keyword', tone: 'red' },
  ad_blast: { zh: '群发广告直封', en: 'Ad Blast Ban', tone: 'red' },
  first_link: { zh: '首条外链', en: '1st-Msg Link', tone: 'amber' },
  promo_spam: { zh: '推销拦截', en: 'Promo Hold', tone: 'amber' },
  ai_spam: { zh: 'AI 拦截', en: 'AI Hold', tone: 'rose' },
  honeypot: { zh: '蜜罐陷阱', en: 'Honeypot Trap', tone: 'amber' },
  curve_fail: { zh: '曲线验证锁定', en: 'Curve Lockout', tone: 'amber' },
  image_code_fail: { zh: '图形验证码锁定', en: 'Digit Captcha Lockout', tone: 'amber' },
  verify_fail: { zh: '验证失败锁定', en: 'Verify Lockout', tone: 'amber' },
  edit_guard: { zh: '编辑偷改拦截', en: 'Edit Guard', tone: 'red' },
  probation_ban: { zh: '审核封禁', en: 'Review Ban', tone: 'rose' },
  other: { zh: '安全拦截', en: 'Blocked', tone: '' },
};

const WIDE_VIEWPORT_QUERY = '(min-width: 700px)';

function useIsWideViewport() {
  const [isWide, setIsWide] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(WIDE_VIEWPORT_QUERY).matches
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(WIDE_VIEWPORT_QUERY);
    const onChange = (e) => setIsWide(e.matches);
    setIsWide(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);
  return isWide;
}

export default function VisitorsTab({
  d1Bound = false,
  initialVisitorId = '',
  initialFilter = '',
  initialOpenBlockedLogs = false,
  initialVisitStats = null,
  initialBlockedSpamCount = 0,
  initialBlockedToday = 0,
  initialBlockedUniqueUsers = 0,
  initialBlockedUniqueUsersCapped = false,
  onOpenSettings = null,
  onClearInitial,
  onClearInitialFilter,
  onClearInitialBlockedLogs,
  onStatsSync,
  onToast,
}) {
  const { lang, isEn, L } = useI18n();
  const statusLabel = (st) => {
    const m = STATUS_META[st] || STATUS_META.pending;
    return isEn ? m.labelEn : m.label;
  };
  const probationReasonLabel = (reason) => {
    const entry = PROBATION_REASON_LABELS[reason];
    return entry ? (isEn ? entry.en : entry.zh) : reason;
  };
  const blockedReasonMeta = (reason) => BLOCKED_REASON_META[reason] || BLOCKED_REASON_META.other;
  const isWide = useIsWideViewport();
  const [visitors, setVisitors] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    active: 0,
    trusted: 0,
    banned: 0,
    closed: 0,
    pendingReview: 0,
    awaitingReply: 0,
  });
  const [sourceStats, setSourceStats] = useState([]);
  const [visitStats, setVisitStats] = useState(initialVisitStats);
  const [blockedSpamCount, setBlockedSpamCount] = useState(initialBlockedSpamCount);
  const [blockedToday, setBlockedToday] = useState(initialBlockedToday);
  const [blockedUniqueUsers, setBlockedUniqueUsers] = useState(initialBlockedUniqueUsers);
  const [blockedUniqueUsersCapped, setBlockedUniqueUsersCapped] = useState(initialBlockedUniqueUsersCapped);
  const [blockedLogsOpen, setBlockedLogsOpen] = useState(false);
  const [blockedLogsLoading, setBlockedLogsLoading] = useState(false);
  const [blockedLogsError, setBlockedLogsError] = useState('');
  const [blockedLogs, setBlockedLogs] = useState([]);
  const [blockedModelStats, setBlockedModelStats] = useState(null);
  const [blockedActionUid, setBlockedActionUid] = useState('');
  const [blockedActionId, setBlockedActionId] = useState('');
  const blockedLogsSeqRef = useRef(0);
  const [filter, setFilter] = useState(() => initialFilter || 'all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // D1 full-history message search state (strictly disabled & hidden when d1Bound === false)
  // Defaults to last 30 days so LIKE scans stay bounded by `idx_messages_time`, and triggers only on
  // explicit Enter/Search click (never mid-keystroke or mid-IME composition) to protect D1 row-read quota.
  const [searchMode, setSearchMode] = useState('visitors'); // 'visitors' | 'messages'
  const [msgQuery, setMsgQuery] = useState('');
  const [submittedMsgQuery, setSubmittedMsgQuery] = useState('');
  const [msgUidFilter, setMsgUidFilter] = useState('');
  const [msgUidLabel, setMsgUidLabel] = useState('');
  const [msgTimeRange, setMsgTimeRange] = useState('30d'); // '30d' | '7d' | 'all' | 'custom'
  const [msgDateFrom, setMsgDateFrom] = useState('');
  const [msgDateTo, setMsgDateTo] = useState('');
  const [msgResults, setMsgResults] = useState([]);
  const [msgHasMore, setMsgHasMore] = useState(false);
  const [msgNextCursor, setMsgNextCursor] = useState(null);
  const [msgSearching, setMsgSearching] = useState(false);
  const [msgLoadingMore, setMsgLoadingMore] = useState(false);
  const [msgSearchError, setMsgSearchError] = useState('');
  const [msgHasSearched, setMsgHasSearched] = useState(false);
  const [unmigratedVisitorsCount, setUnmigratedVisitorsCount] = useState(0);
  const storageCheckedRef = useRef(false);
  const submittedSearchRef = useRef(null);
  const searchSeqRef = useRef(0);
  const msgSearchInputRef = useRef(null);

  const [activeVisitor, setActiveVisitor] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Sub-views inside Visitor Sheet: 'profile' | 'chat' | 'photos' | 'links'
  const [drawerView, setDrawerView] = useState('profile');
  const [historyData, setHistoryData] = useState(EMPTY_HISTORY);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingNewer, setLoadingNewer] = useState(false);
  const [highlightMsgId, setHighlightMsgId] = useState('');
  const [highlightQuery, setHighlightQuery] = useState('');
  const [selectedHitKey, setSelectedHitKey] = useState('');
  const [senderFilter, setSenderFilter] = useState('all'); // all | visitor | admin
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  // In-panel direct chat composer state
  const [replyText, setReplyText] = useState('');
  const [replyPhoto, setReplyPhoto] = useState(null);
  // Optimistic outgoing bubbles: shown the moment the owner taps Send while the request (deliver to
  // visitor -> mirror to topic -> archive) runs in the background. Kept outside `historyData` so the
  // 6-second history poll can't wipe them; sends go through a queue so the visitor receives them in order.
  const [pendingReplies, setPendingReplies] = useState([]);
  const sendQueueRef = useRef(Promise.resolve());
  const pendingSeqRef = useRef(0);
  // Optimistic recall: bubbles being recalled are hidden at once (by pmMessageId) and only come back
  // if the request fails. Kept as a set so the 6-second history poll can't resurrect them meanwhile.
  const [recallingIds, setRecallingIds] = useState(() => new Set());
  const chatStreamRef = useRef(null);
  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);
  // Race guards: the uid the drawer currently shows, a monotonically increasing history request
  // sequence (stale responses are dropped), an in-flight counter so polls never stack up,
  // scroll preservation intent, and whether the chat view is currently inspecting a historical `around` window.
  const activeUidRef = useRef('');
  const historySeqRef = useRef(0);
  const historyInFlightRef = useRef(0);
  const hasNewerRef = useRef(false);
  const historyStateRef = useRef(EMPTY_HISTORY);
  const statsRef = useRef(stats);
  statsRef.current = stats;
  const markedReadSigRef = useRef(new Set());
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const scrollIntentRef = useRef({ type: 'none' });
  const highlightTimerRef = useRef(null);

  useEffect(() => {
    hasNewerRef.current = Boolean(historyData.hasNewer);
    historyStateRef.current = historyData;
  }, [historyData]);

  useEffect(() => {
    if (!d1Bound && searchMode === 'messages') {
      setSearchMode('visitors');
    }
  }, [d1Bound, searchMode]);

  useEffect(() => {
    if (!d1Bound || searchMode !== 'messages' || storageCheckedRef.current) return undefined;
    storageCheckedRef.current = true;
    let cancelled = false;
    apiRequest('/api/admin/storage')
      .then((res) => {
        if (cancelled) return;
        const pending = Math.max(0, Number(res?.total || 0) - Number(res?.done || 0));
        setUnmigratedVisitorsCount(pending);
      })
      .catch(() => {
        storageCheckedRef.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, [d1Bound, searchMode]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    },
    []
  );

  const listSeqRef = useRef(0);
  const searchRef = useRef(search);
  searchRef.current = search;
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const loadList = async (q = searchRef.current, f = filterRef.current) => {
    const seq = ++listSeqRef.current;
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (f && f !== 'all') params.set('filter', f);
      const res = await apiRequest(`/api/admin/visitors?${params.toString()}`);
      if (seq !== listSeqRef.current) return;
      setVisitors(res.items || []);
      setStats(res.stats || stats);
      if (Array.isArray(res.sourceStats)) {
        setSourceStats(res.sourceStats);
      }
      if (res.visitStats && typeof res.visitStats.thisMonth === 'number') {
        setVisitStats(res.visitStats);
      }
      if (typeof res.blockedSpamCount === 'number') {
        setBlockedSpamCount(res.blockedSpamCount);
      }
      if (typeof res.blockedToday === 'number') {
        setBlockedToday(res.blockedToday);
      }
      if (typeof res.blockedUniqueUsers === 'number') {
        setBlockedUniqueUsers(res.blockedUniqueUsers);
      }
      if (typeof res.blockedUniqueUsersCapped === 'boolean') {
        setBlockedUniqueUsersCapped(res.blockedUniqueUsersCapped);
      }
      onStatsSync?.({
        visitorSummary: res.stats || null,
        pendingReviewCount: Number(res.stats?.pendingReview || 0),
        awaitingReplyCount: Number(res.stats?.awaitingReply || 0),
        blockedSpamCount: typeof res.blockedSpamCount === 'number' ? res.blockedSpamCount : undefined,
        blockedToday: typeof res.blockedToday === 'number' ? res.blockedToday : undefined,
        blockedUniqueUsers: typeof res.blockedUniqueUsers === 'number' ? res.blockedUniqueUsers : undefined,
        blockedUniqueUsersCapped:
          typeof res.blockedUniqueUsersCapped === 'boolean' ? res.blockedUniqueUsersCapped : undefined,
      });
    } catch (err) {
      if (seq === listSeqRef.current) onToast(err.message);
    } finally {
      if (seq === listSeqRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialFilter) return;
    setFilter(initialFilter);
    onClearInitialFilter?.();
  }, [initialFilter]);

  const loadBlockedLogs = async () => {
    const seq = ++blockedLogsSeqRef.current;
    try {
      setBlockedLogsLoading(true);
      setBlockedLogsError('');
      const res = await apiRequest('/api/admin/blocked-logs');
      if (seq !== blockedLogsSeqRef.current) return;
      if (typeof res.total === 'number') setBlockedSpamCount(res.total);
      if (typeof res.today === 'number') setBlockedToday(res.today);
      if (typeof res.uniqueUsers === 'number') setBlockedUniqueUsers(res.uniqueUsers);
      if (typeof res.uniqueUsersCapped === 'boolean') setBlockedUniqueUsersCapped(res.uniqueUsersCapped);
      setBlockedLogs(Array.isArray(res.logs) ? res.logs : []);
      if (res.modelStats && typeof res.modelStats === 'object') {
        setBlockedModelStats(res.modelStats);
      }
      onStatsSync?.({
        blockedSpamCount: typeof res.total === 'number' ? res.total : undefined,
        blockedToday: typeof res.today === 'number' ? res.today : undefined,
        blockedUniqueUsers: typeof res.uniqueUsers === 'number' ? res.uniqueUsers : undefined,
        blockedUniqueUsersCapped:
          typeof res.uniqueUsersCapped === 'boolean' ? res.uniqueUsersCapped : undefined,
      });
    } catch (err) {
      if (seq === blockedLogsSeqRef.current) {
        setBlockedLogsError(err?.message || L('加载拦截记录失败', 'Failed to load blocked log'));
      }
    } finally {
      if (seq === blockedLogsSeqRef.current) setBlockedLogsLoading(false);
    }
  };

  const openBlockedLogsModal = () => {
    haptic('light');
    setBlockedLogsOpen(true);
    loadBlockedLogs();
  };

  useEffect(() => {
    if (!initialOpenBlockedLogs) return;
    onClearInitialBlockedLogs?.();
    openBlockedLogsModal();
  }, [initialOpenBlockedLogs]);

  useEffect(() => {
    if (!blockedLogsOpen) return undefined;
    const tg = getTelegramWebApp();
    const bb = tg?.BackButton;
    if (!bb?.show || !bb?.onClick) return undefined;
    const onBack = () => setBlockedLogsOpen(false);
    try {
      bb.show();
      bb.onClick(onBack);
    } catch {}
    return () => {
      try {
        bb.offClick?.(onBack);
        bb.hide?.();
      } catch {}
    };
  }, [blockedLogsOpen]);

  const handleBlockedRowOpenVisitor = async (uid) => {
    if (!uid) return;
    const found = visitors.find((v) => String(v.userId) === String(uid));
    if (found) {
      setBlockedLogsOpen(false);
      openDetail(found);
      return;
    }
    try {
      setBlockedActionUid(uid);
      const res = await apiRequest(`/api/admin/visitors/${encodeURIComponent(uid)}`);
      if (res?.visitor) {
        setBlockedLogsOpen(false);
        openDetail(res.visitor);
      }
    } catch (err) {
      onToast(err?.message || L('该账号尚未建立访客档案', 'No visitor profile found for this user'));
    } finally {
      setBlockedActionUid('');
    }
  };

  const handleBlockedRowBanToggle = async (item) => {
    if (!item?.uid || blockedActionUid) return;
    const nextAction = item.banned ? 'unban' : 'ban';
    try {
      setBlockedActionUid(item.uid);
      await apiRequest(`/api/admin/visitors/${encodeURIComponent(item.uid)}/action`, {
        method: 'POST',
        body: { action: nextAction },
      });
      haptic('success');
      setBlockedLogs((prev) =>
        prev.map((row) => (row.uid === item.uid ? { ...row, banned: nextAction === 'ban' } : row))
      );
      onToast(nextAction === 'ban' ? L('已拉黑该账号', 'User banned') : L('已解除拉黑', 'User unbanned'));
      loadList();
    } catch (err) {
      onToast(err?.message || L('操作失败', 'Action failed'));
    } finally {
      setBlockedActionUid('');
    }
  };

  const handleBlockedHoldResolve = async (item, action, learn = true) => {
    if (!item?.id || blockedActionId) return;
    try {
      setBlockedActionId(item.id);
      const res = await apiRequest(`/api/admin/blocked-logs/${encodeURIComponent(item.id)}/resolve`, {
        method: 'POST',
        body: { action, learn },
      });
      haptic('success');
      setBlockedLogs((prev) =>
        prev.map((row) => {
          if (row.id !== item.id) return row;
          return {
            ...row,
            status: res.status ?? row.status,
            learnedLabel: res.learnedLabel ?? row.learnedLabel,
            banned: res.banned !== undefined ? Boolean(res.banned) : row.banned,
            recoverable: res.status === 'held' && Number(row.pmMessageId) > 0,
          };
        })
      );
      if (res.modelStats) {
        setBlockedModelStats(res.modelStats);
      }
      if (action === 'release' || action === 'release_trust') {
        if (res.alreadyReleased) {
          onToast(L('该条消息此前已放行，无需重复补发', 'Already released earlier'));
        } else {
          onToast(
            action === 'release_trust'
              ? L('已补发消息、设为永久信任并记入正常样本', 'Delivered, trusted & learned as normal')
              : res.learned
                ? L('已补发原消息并学习为正常样本', 'Message delivered & learned as normal')
                : L('已放行并补发原消息', 'Message released & delivered')
          );
        }
      } else if (action === 'ban') {
        onToast(
          res.learned
            ? L('已拉黑该账号并学习为广告样本', 'Banned & learned as spam')
            : L('已拉黑该账号', 'User banned')
        );
      } else if (action === 'undo') {
        onToast(L('已撤销操作并回滚该条学习样本', 'Action undone & sample rolled back'));
      }
      loadList();
    } catch (err) {
      onToast(err?.message || L('操作失败', 'Action failed'));
    } finally {
      setBlockedActionId('');
    }
  };

  const handleResumeAiBreaker = async () => {
    try {
      const res = await apiRequest('/api/admin/spam-model/resume', { method: 'POST', body: {} });
      if (res?.stats) setBlockedModelStats(res.stats);
      haptic('success');
      onToast(L('已恢复本地 AI 自学习自动收件', 'Local AI auto-hold resumed'));
    } catch (err) {
      onToast(err?.message || L('恢复失败', 'Failed to resume'));
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => loadList(search, filter), 160);
    return () => clearTimeout(timer);
  }, [search, filter]);

  const runMessageSearch = async ({
    append = false,
    cursor = null,
    queryOverride = undefined,
    uidOverride = undefined,
    timeRangeOverride = undefined,
    dateFromOverride = undefined,
    dateToOverride = undefined,
  } = {}) => {
    // Strictly never call `/api/admin/search` when D1 is not bound
    if (!d1Bound) return;

    let searchParams;
    if (append) {
      // Reuse the exact frozen `{ q, uid, from, to }` snapshot from the initial search so
      // editing custom dates or letting relative 7d/30d bounds drift never skews page 2+.
      const snap = submittedSearchRef.current;
      if (!snap?.q) return;
      searchParams = snap;
    } else {
      const rawQuery = queryOverride !== undefined ? queryOverride : msgQuery;
      const trimmed = String(rawQuery || '').trim();
      if (!trimmed) {
        searchSeqRef.current += 1;
        submittedSearchRef.current = null;
        setSubmittedMsgQuery('');
        setMsgResults([]);
        setMsgHasMore(false);
        setMsgNextCursor(null);
        setMsgSearchError('');
        setMsgHasSearched(false);
        setMsgSearching(false);
        setMsgLoadingMore(false);
        return;
      }

      const activeUid = uidOverride !== undefined ? uidOverride : msgUidFilter;
      const activeRange = timeRangeOverride !== undefined ? timeRangeOverride : msgTimeRange;
      const activeFromDate = dateFromOverride !== undefined ? dateFromOverride : msgDateFrom;
      const activeToDate = dateToOverride !== undefined ? dateToOverride : msgDateTo;

      const now = Date.now();
      let from = null;
      let to = null;
      if (activeRange === '7d') {
        from = now - 7 * 86400 * 1000;
      } else if (activeRange === '30d') {
        from = now - 30 * 86400 * 1000;
      } else if (activeRange === 'custom') {
        const f = activeFromDate ? new Date(`${activeFromDate}T00:00:00`).getTime() : null;
        const t = activeToDate ? new Date(`${activeToDate}T23:59:59.999`).getTime() : null;
        from = Number.isFinite(f) && f > 0 ? Math.trunc(f) : null;
        to = Number.isFinite(t) && t > 0 ? Math.trunc(t) : null;
      }

      if (from && to && from > to) {
        setMsgSearchError(L('开始日期不能晚于结束日期', 'Start date cannot be after end date'));
        return;
      }
      searchParams = { q: trimmed, uid: activeUid, from, to };
    }

    const seq = ++searchSeqRef.current;
    try {
      setMsgSearchError('');
      if (append) {
        setMsgLoadingMore(true);
      } else {
        setMsgSearching(true);
        setMsgLoadingMore(false);
      }
      const url = buildSearchUrl({
        q: searchParams.q,
        uid: searchParams.uid,
        from: searchParams.from,
        to: searchParams.to,
        limit: 30,
        cursor: append ? cursor : null,
      });
      const res = await apiRequest(url, { timeoutMs: HISTORY_TIMEOUT_MS });
      if (seq !== searchSeqRef.current) return;
      const nextItems = Array.isArray(res.items) ? res.items : [];
      if (append) {
        setMsgResults((prev) => {
          const seen = new Set(prev.map((x) => `${x.uid}:${x.id}`));
          return [...prev, ...nextItems.filter((x) => !seen.has(`${x.uid}:${x.id}`))];
        });
      } else {
        submittedSearchRef.current = searchParams;
        setSubmittedMsgQuery(searchParams.q);
        setMsgResults(nextItems);
      }
      setMsgHasMore(Boolean(res.hasMore));
      setMsgNextCursor(res.nextCursor || null);
      setMsgHasSearched(true);
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setMsgSearchError(err.message || L('搜索失败', 'Search failed'));
    } finally {
      if (seq === searchSeqRef.current) {
        setMsgSearching(false);
        setMsgLoadingMore(false);
      }
    }
  };

  // Only clear results when input is emptied; NEVER auto-search on every keystroke or during IME
  // composition so `LIKE '%q%'` never burns D1 free-tier row reads while typing.
  useEffect(() => {
    if (!d1Bound || searchMode !== 'messages') return;
    if (!msgQuery.trim()) {
      searchSeqRef.current += 1;
      submittedSearchRef.current = null;
      setSubmittedMsgQuery('');
      setMsgResults([]);
      setMsgHasMore(false);
      setMsgNextCursor(null);
      setMsgSearchError('');
      setMsgHasSearched(false);
      setMsgSearching(false);
      setMsgLoadingMore(false);
    }
  }, [d1Bound, searchMode, msgQuery]);

  const measureScrollAnchor = (el, anchorId) => {
    if (!el) return null;
    let anchorOffsetTop = null;
    if (anchorId) {
      const node = Array.from(el.querySelectorAll('[data-msg-id]')).find(
        (n) => n.getAttribute('data-msg-id') === anchorId
      );
      if (node) {
        anchorOffsetTop = node.offsetTop;
      }
    }
    return {
      type: 'preserve-top',
      prevScrollHeight: el.scrollHeight,
      prevScrollTop: el.scrollTop,
      anchorId: anchorOffsetTop !== null ? anchorId : '',
      anchorOffsetTop,
    };
  };

  const loadVisitorHistory = async (uid, { silent = false, force = false } = {}) => {
    const targetUid = String(uid);
    // Pause background tail polls while inspecting a historical `around` window
    if (silent && hasNewerRef.current) return;
    // Background polls never stack; `force` (returning to the app) may overlap an older poll —
    // the sequence check below drops whichever response is stale.
    if (silent && !force && historyInFlightRef.current > 0) return;
    const seq = ++historySeqRef.current;
    historyInFlightRef.current += 1;
    try {
      if (!silent) setHistoryLoading(true);
      const res = await apiRequest(buildHistoryUrl(targetUid, { limit: HISTORY_PAGE_SIZE }), {
        timeoutMs: HISTORY_TIMEOUT_MS,
      });
      // Drop responses for a visitor the admin already switched away from, or superseded by a newer load/mutation
      if (seq !== historySeqRef.current || activeUidRef.current !== targetUid) return;

      if (silent) {
        const el = chatStreamRef.current;
        const wasNearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 90;
        const currentSnapshot = historyStateRef.current;
        const currentMessages = Array.isArray(currentSnapshot?.messages) ? currentSnapshot.messages : [];
        const incomingLastId = res.messages?.[res.messages.length - 1]?.id || '';
        const hasNewTailMsg = Boolean(
          incomingLastId && !currentMessages.some((m) => m.id === incomingLastId)
        );
        const previewMerged = mergeLatestHistoryTail(currentSnapshot, res);
        if (wasNearBottom && hasNewTailMsg) {
          scrollIntentRef.current = { type: 'bottom' };
        } else if (previewMerged.prepended && el) {
          // Anchor on the first surviving message's `offsetTop` so simultaneous bottom additions or
          // recalls during the same 6s poll cannot skew the preserved viewport position.
          scrollIntentRef.current = measureScrollAnchor(el, previewMerged.anchorId) || { type: 'none' };
        }
        setHistoryData((prev) => {
          const merged = mergeLatestHistoryTail(prev, res);
          return {
            photos: res.photos || prev.photos || [],
            links: res.links || prev.links || [],
            messages: merged.messages,
            hasMore: merged.hasMore,
            hasNewer: false,
            oldestCursor: merged.oldestCursor,
            newestCursor: merged.newestCursor,
          };
        });
      } else {
        scrollIntentRef.current = { type: 'bottom' };
        setHighlightMsgId('');
        setHistoryData({
          photos: res.photos || [],
          links: res.links || [],
          messages: res.messages || [],
          hasMore: Boolean(res.hasMore),
          hasNewer: false,
          oldestCursor: res.oldestCursor || null,
          newestCursor: res.newestCursor || null,
        });
      }
      if (res.visitor) {
        setActiveVisitor(res.visitor);
      }
    } catch (err) {
      if (!silent && seq === historySeqRef.current && activeUidRef.current === targetUid) onToast(err.message);
    } finally {
      historyInFlightRef.current -= 1;
      if (!silent) setHistoryLoading(false);
    }
  };

  const loadOlderMessages = async () => {
    if (!d1Bound || !activeVisitor || loadingOlder || historyLoading || !historyData.hasMore || !historyData.oldestCursor) {
      return;
    }
    const targetUid = String(activeVisitor.userId);
    const cursor = historyData.oldestCursor;
    const el = chatStreamRef.current;
    const anchorSnapshot = measureScrollAnchor(el, historyStateRef.current?.messages?.[0]?.id || '');
    const seq = ++historySeqRef.current;
    historyInFlightRef.current += 1;

    try {
      setLoadingOlder(true);
      const res = await apiRequest(
        buildHistoryUrl(targetUid, {
          limit: HISTORY_PAGE_SIZE,
          beforeCursor: cursor,
          messagesOnly: true,
        }),
        { timeoutMs: HISTORY_TIMEOUT_MS }
      );
      if (seq !== historySeqRef.current || activeUidRef.current !== targetUid) return;
      scrollIntentRef.current = anchorSnapshot || { type: 'none' };
      setHistoryData((prev) => ({
        ...prev,
        messages: prependOlderHistory(prev.messages, res.messages || []),
        hasMore: Boolean(res.hasMore),
        oldestCursor: res.oldestCursor || prev.oldestCursor,
      }));
    } catch (err) {
      if (seq === historySeqRef.current && activeUidRef.current === targetUid) {
        onToast(err.message || L('加载更早消息失败', 'Failed to load older messages'));
      }
    } finally {
      historyInFlightRef.current -= 1;
      setLoadingOlder(false);
    }
  };

  const loadNewerMessages = async () => {
    if (!d1Bound || !activeVisitor || loadingNewer || historyLoading || !historyData.hasNewer || !historyData.newestCursor) {
      return;
    }
    const targetUid = String(activeVisitor.userId);
    const cursor = historyData.newestCursor;
    const seq = ++historySeqRef.current;
    historyInFlightRef.current += 1;

    try {
      setLoadingNewer(true);
      const res = await apiRequest(
        buildHistoryUrl(targetUid, {
          limit: HISTORY_PAGE_SIZE,
          afterCursor: cursor,
          messagesOnly: true,
        }),
        { timeoutMs: HISTORY_TIMEOUT_MS }
      );
      if (seq !== historySeqRef.current || activeUidRef.current !== targetUid) return;
      scrollIntentRef.current = { type: 'none' };
      setHistoryData((prev) => ({
        ...prev,
        messages: appendNewerHistory(prev.messages, res.messages || []),
        hasNewer: Boolean(res.hasNewer),
        newestCursor: res.newestCursor || prev.newestCursor,
      }));
    } catch (err) {
      if (seq === historySeqRef.current && activeUidRef.current === targetUid) {
        onToast(err.message || L('加载更新消息失败', 'Failed to load newer messages'));
      }
    } finally {
      historyInFlightRef.current -= 1;
      setLoadingNewer(false);
    }
  };

  const openMessageInChat = async (item) => {
    if (!d1Bound || !item?.uid) return;
    const targetUid = String(item.uid);
    const knownVisitor =
      visitors.find((v) => String(v.userId) === targetUid) ||
      item.visitor || {
        userId: targetUid,
        displayName: L(`用户 ${targetUid}`, `User ${targetUid}`),
        username: '',
        status: 'pending',
      };

    activeUidRef.current = targetUid;
    const seq = ++historySeqRef.current;
    hasNewerRef.current = false;
    setActiveVisitor(knownVisitor);
    setNoteDraft(knownVisitor.note || '');
    setDrawerView('chat');
    setSenderFilter('all');
    setShowClearConfirm(false);
    setReplyText('');
    setReplyPhoto(null);
    setHighlightMsgId('');
    setHighlightQuery(submittedMsgQuery || msgQuery.trim());
    setSelectedHitKey(`${targetUid}:${item.id}`);
    setHistoryData(EMPTY_HISTORY);
    setHistoryLoading(true);
    haptic('light');

    try {
      const res = await apiRequest(
        buildHistoryUrl(targetUid, { around: item.id, limit: HISTORY_PAGE_SIZE }),
        { timeoutMs: HISTORY_TIMEOUT_MS }
      );
      if (seq !== historySeqRef.current || activeUidRef.current !== targetUid) return;

      if (res.visitor) {
        setActiveVisitor(res.visitor);
        setNoteDraft(res.visitor.note || '');
      }
      setHistoryData({
        photos: res.photos || [],
        links: res.links || [],
        messages: res.messages || [],
        hasMore: Boolean(res.hasMore),
        hasNewer: Boolean(res.hasNewer),
        oldestCursor: res.oldestCursor || null,
        newestCursor: res.newestCursor || null,
      });

      if (res.aroundFound === false) {
        scrollIntentRef.current = { type: 'bottom' };
        onToast(L('该条消息已撤回或已清理，已为你展示最新对话', 'Message was recalled or pruned — showing latest chat'));
      } else {
        setHighlightMsgId(item.id);
        scrollIntentRef.current = { type: 'target', msgId: item.id };
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          setHighlightMsgId((cur) => (cur === item.id ? '' : cur));
        }, 4500);
      }
    } catch (err) {
      if (seq === historySeqRef.current && activeUidRef.current === targetUid) {
        onToast(err.message || L('定位消息失败', 'Failed to locate message'));
      }
    } finally {
      if (seq === historySeqRef.current) {
        setHistoryLoading(false);
      }
    }
  };

  const openDetail = (v) => {
    activeUidRef.current = String(v?.userId || '');
    historySeqRef.current += 1;
    hasNewerRef.current = false;
    setActiveVisitor(v);
    setNoteDraft(v.note || '');
    setDrawerView('profile');
    setSenderFilter('all');
    setShowClearConfirm(false);
    setReplyText('');
    setReplyPhoto(null);
    setHighlightMsgId('');
    setHighlightQuery('');
    setSelectedHitKey('');
    setHistoryData(EMPTY_HISTORY);
    haptic('light');
  };

  const clearReplyPhoto = () => {
    setReplyPhoto(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const closeDetail = () => {
    activeUidRef.current = '';
    historySeqRef.current += 1;
    hasNewerRef.current = false;
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setActiveVisitor(null);
    setDrawerView('profile');
    setShowClearConfirm(false);
    setLightboxPhoto(null);
    setReplyText('');
    setReplyPhoto(null);
    setHighlightMsgId('');
    setHighlightQuery('');
    setSelectedHitKey('');
  };

  // Controlled scroll positioning:
  //   - 'bottom': snap to newest message (initial open, send reply, return to latest, or new tail arrival near bottom)
  //   - 'preserve-top': keep exact visual position when older messages are prepended above
  //   - 'target': smoothly center the jumped-to search hit bubble
  useLayoutEffect(() => {
    if (drawerView !== 'chat') return;
    const intent = scrollIntentRef.current;
    const el = chatStreamRef.current;
    if (!el || !intent || intent.type === 'none') return;

    if (intent.type === 'preserve-top') {
      if (intent.anchorId && intent.anchorOffsetTop !== null && intent.anchorOffsetTop !== undefined) {
        const anchorNode = Array.from(el.querySelectorAll('[data-msg-id]')).find(
          (node) => node.getAttribute('data-msg-id') === intent.anchorId
        );
        if (anchorNode) {
          const anchorDelta = anchorNode.offsetTop - intent.anchorOffsetTop;
          el.scrollTop = Math.max(0, (intent.prevScrollTop || 0) + anchorDelta);
          scrollIntentRef.current = { type: 'none' };
          return;
        }
      }
      const delta = el.scrollHeight - (intent.prevScrollHeight || 0);
      el.scrollTop = Math.max(0, (intent.prevScrollTop || 0) + delta);
      scrollIntentRef.current = { type: 'none' };
      return;
    }

    if (intent.type === 'target' && intent.msgId) {
      const targetNode = Array.from(el.querySelectorAll('[data-msg-id]')).find(
        (node) => node.getAttribute('data-msg-id') === intent.msgId
      );
      if (targetNode) {
        targetNode.scrollIntoView({ behavior: 'smooth', block: 'center' });
        scrollIntentRef.current = { type: 'none' };
      }
      return;
    }

    if (intent.type === 'bottom') {
      el.scrollTop = el.scrollHeight;
      scrollIntentRef.current = { type: 'none' };
    }
  }, [drawerView, historyData.messages, pendingReplies.length, highlightMsgId]);

  const handleChatScroll = (e) => {
    if (!d1Bound) return;
    const el = e.currentTarget;
    if (el.scrollTop <= 48 && historyData.hasMore && !loadingOlder && !historyLoading) {
      loadOlderMessages();
    }
  };

  useEffect(() => {
    if (drawerView !== 'chat' || !activeVisitor?.userId || historyData.hasNewer) return undefined;
    const uid = activeVisitor.userId;
    const iv = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadVisitorHistory(uid, { silent: true });
      }
    }, 6000);
    // Coming back from Telegram (e.g. after reading the visitor's reply in a notification):
    // refresh right away instead of waiting for the next poll tick.
    const refreshOnResume = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadVisitorHistory(uid, { silent: true, force: true });
      }
    };
    const tg = getTelegramWebApp();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', refreshOnResume);
    tg?.onEvent?.('activated', refreshOnResume);
    return () => {
      clearInterval(iv);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', refreshOnResume);
      tg?.offEvent?.('activated', refreshOnResume);
    };
  }, [drawerView, activeVisitor?.userId, historyData.hasNewer]);

  // Auto-clear `awaitingReply` as soon as the owner opens and views the visitor's latest messages in chat.
  useEffect(() => {
    if (drawerView !== 'chat' || !activeVisitor?.userId || !activeVisitor.awaitingReply || historyData.hasNewer) {
      return;
    }
    const uid = String(activeVisitor.userId);
    const sig = `${uid}:${activeVisitor.last_seen_at || ''}`;
    if (markedReadSigRef.current.has(sig)) return;
    markedReadSigRef.current.add(sig);

    const hasPendingReview = (activeVisitor.pendingReview?.length || 0) > 0;
    apiRequest(`/api/admin/visitors/${encodeURIComponent(uid)}/action`, {
      method: 'POST',
      body: { action: 'mark_read' },
    })
      .then((res) => {
        const updatedVisitor = res?.visitor;
        setActiveVisitor((prev) =>
          prev && String(prev.userId) === uid
            ? { ...(updatedVisitor || prev), awaitingReply: false, lastSender: 'read' }
            : prev
        );
        setVisitors((prev) =>
          prev.map((v) =>
            String(v.userId) === uid ? { ...v, awaitingReply: false, lastSender: 'read' } : v
          )
        );
        const curStats = statsRef.current || {};
        const nextAwaiting = Math.max(0, Number(curStats.awaitingReply || 0) - 1);
        const curNeeds = Number(curStats.needsAttention ?? curStats.awaitingReply ?? 0);
        const nextNeeds = hasPendingReview
          ? curNeeds
          : Math.max(Number(curStats.pendingReview || 0), Math.max(0, curNeeds - 1));
        const nextStats = {
          ...curStats,
          awaitingReply: nextAwaiting,
          needsAttention: nextNeeds,
        };
        setStats(nextStats);
        onStatsSync?.({
          visitorSummary: nextStats,
          pendingReviewCount: Number(nextStats.pendingReview || 0),
          awaitingReplyCount: nextAwaiting,
        });
      })
      .catch(() => {
        markedReadSigRef.current.delete(sig);
      });
  }, [
    drawerView,
    activeVisitor?.userId,
    activeVisitor?.awaitingReply,
    activeVisitor?.last_seen_at,
    activeVisitor?.pendingReview?.length,
    historyData.hasNewer,
  ]);

  const handleMarkAllRead = async () => {
    if (markingAllRead) return;
    try {
      setMarkingAllRead(true);
      haptic('light');
      const res = await apiRequest('/api/admin/visitors/mark-all-read', { method: 'POST' });
      const count = Number(res?.updatedCount || 0);
      await loadList(search, filter);
      onToast(
        count > 0
          ? L(`✅ 已将 ${count} 位访客标为已读`, `✅ Marked ${count} visitors as read`)
          : L('✅ 当前没有待回复消息', '✅ No messages awaiting reply')
      );
    } catch (err) {
      onToast(err.message || L('标为已读失败', 'Failed to mark read'));
    } finally {
      setMarkingAllRead(false);
    }
  };

  const sendReplyRequest = async (pending) => {
    const { uid, text, photo, localId } = pending;
    try {
      let body;
      if (photo) {
        body = new FormData();
        body.append('photo', photo, photo.name || 'photo.jpg');
        if (text) body.append('text', text);
      } else {
        body = { text };
      }
      // Invalidate any poll already in flight: its snapshot predates this message
      historySeqRef.current += 1;
      const res = await apiRequest(`/api/admin/visitors/${encodeURIComponent(uid)}/reply`, {
        method: 'POST',
        body,
        timeoutMs: photo ? 30000 : 15000,
      });
      historySeqRef.current += 1;
      loadList(searchRef.current, filterRef.current);
      // Admin switched to another visitor while the request was in flight: leave that drawer alone
      if (activeUidRef.current === uid) {
        if (res.visitor) setActiveVisitor(res.visitor);
        if (hasNewerRef.current) {
          // Owner replied while viewing an older `around` window: jump back to the latest page
          await loadVisitorHistory(uid, { silent: false });
        } else if (res.message) {
          scrollIntentRef.current = { type: 'bottom' };
          setHistoryData((prev) => {
            const list = prev.messages || [];
            if (list.some((m) => m.id === res.message.id)) return prev;
            return { ...prev, messages: [...list, res.message] };
          });
        } else {
          await loadVisitorHistory(uid, { silent: true });
        }
      }
    } catch (err) {
      // Put the text back (unless the owner already typed something new) and explain why it failed
      if (activeUidRef.current === uid) {
        if (text) setReplyText((cur) => (cur.trim() ? cur : text));
        onToast(err.message || L('发送失败', 'Failed to send'));
      }
    } finally {
      setPendingReplies((list) => list.filter((p) => p.localId !== localId));
      if (pending.previewUrl) URL.revokeObjectURL(pending.previewUrl);
    }
  };

  const handleSendReply = () => {
    if (!activeVisitor) return;
    const uid = String(activeVisitor.userId);
    const trimmed = replyText.trim();
    const photo = replyPhoto;
    if (!trimmed && !photo) return;

    haptic('light');
    pendingSeqRef.current += 1;
    const pending = {
      localId: `pending-${Date.now()}-${pendingSeqRef.current}`,
      uid,
      text: trimmed,
      photo,
      previewUrl: photo && typeof URL !== 'undefined' ? URL.createObjectURL(photo) : '',
      at: new Date().toISOString(),
    };
    scrollIntentRef.current = { type: 'bottom' };
    setPendingReplies((list) => [...list, pending]);
    setReplyText('');
    clearReplyPhoto();

    sendQueueRef.current = sendQueueRef.current.then(() => sendReplyRequest(pending));
  };

  const handleRecallBubble = async (pmMessageId) => {
    const id = Number(pmMessageId);
    if (!activeVisitor || !id || recallingIds.has(id)) return;
    const uid = String(activeVisitor.userId);
    const ok = await confirmDialog(
      L(
        '撤回后对方私聊与通知群话题中的这条消息都会被删除，确定撤回吗？',
        'Recalling deletes this message from both the visitor DM and your forum topic. Continue?'
      )
    );
    if (!ok || activeUidRef.current !== uid) return;
    const unhide = () =>
      setRecallingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    haptic('warning');
    setRecallingIds((prev) => new Set(prev).add(id));
    try {
      historySeqRef.current += 1;
      await apiRequest(`/api/admin/visitors/${encodeURIComponent(uid)}/recall`, {
        method: 'POST',
        body: { pmMessageId: id },
      });
      historySeqRef.current += 1;
      if (activeUidRef.current === uid) {
        setHistoryData((prev) => ({
          ...prev,
          messages: (prev.messages || []).filter(
            (m) => !(m.sender === 'admin' && Number(m.pmMessageId) === id)
          ),
        }));
        loadVisitorHistory(uid, { silent: true });
        onToast(L('🗑️ 已撤回发给对方的该条消息', '🗑️ Message recalled'));
      }
      loadList(searchRef.current, filterRef.current);
      unhide();
    } catch (err) {
      // Bring the bubble back and say why (e.g. past Telegram's 48-hour limit)
      unhide();
      if (activeUidRef.current === uid) onToast(err.message || L('撤回失败', 'Failed to recall'));
    }
  };

  const handlePickReplyPhoto = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const type = String(f.type || '').toLowerCase();
    if (type && !REPLY_PHOTO_TYPES.has(type)) {
      onToast(L('仅支持发送 JPG / PNG / WebP / GIF 图片', 'Only JPG / PNG / WebP / GIF images are supported'));
      e.target.value = '';
      return;
    }
    if (f.size <= 0 || f.size > MAX_REPLY_PHOTO_BYTES) {
      onToast(L('单张图片不能超过 10 MB', 'Image must be 10 MB or smaller'));
      e.target.value = '';
      return;
    }
    setReplyPhoto(f);
  };

  // Deep-link directly from Telegram Forum Topic button (?startapp=visitor_<uid>)
  useEffect(() => {
    if (!initialVisitorId) return;
    (async () => {
      try {
        const res = await apiRequest(`/api/admin/visitors/${encodeURIComponent(initialVisitorId)}`);
        if (res.visitor) {
          openDetail(res.visitor);
        }
      } catch (err) {
        onToast(err.message);
      } finally {
        onClearInitial?.();
      }
    })();
  }, [initialVisitorId]);

  const openHistorySubView = (view) => {
    if (!activeVisitor) return;
    haptic('light');
    setSenderFilter('all');
    setDrawerView(view);
    loadVisitorHistory(activeVisitor.userId);
  };

  const handleReview = async (action) => {
    if (!activeVisitor) return;
    const uid = String(activeVisitor.userId);
    try {
      setActionBusy(true);
      haptic(action === 'ban' ? 'warning' : 'success');
      historySeqRef.current += 1;
      const res = await apiRequest(`/api/admin/visitors/${encodeURIComponent(uid)}/review`, {
        method: 'POST',
        body: { action },
      });
      historySeqRef.current += 1;
      if (res.visitor && activeUidRef.current === uid) {
        setActiveVisitor(res.visitor);
      }
      if (res.alreadyHandled) {
        onToast(L('该访客的待审核消息已处理', 'Pending messages were already handled'));
      } else if (action === 'approve') {
        onToast(
          L(
            `✅ 已放行并补发 ${res.deliveredCount || 0} 条消息`,
            `✅ Approved & delivered ${res.deliveredCount || 0} message(s)`
          )
        );
      } else {
        onToast(L('🚫 已拉黑该访客', '🚫 Visitor banned'));
      }
      loadList(searchRef.current, filterRef.current);
    } catch (err) {
      onToast(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const runAction = async (action, extra = {}) => {
    if (!activeVisitor) return;
    const uid = String(activeVisitor.userId);
    try {
      setActionBusy(true);
      haptic(action === 'ban' ? 'warning' : 'medium');
      historySeqRef.current += 1;
      const res = await apiRequest(`/api/admin/visitors/${uid}/action`, {
        method: 'POST',
        body: { action, ...extra },
      });
      historySeqRef.current += 1;
      if (activeUidRef.current === uid) {
        setActiveVisitor(res.visitor);
        setNoteDraft(res.visitor.note || '');
      }
      const labels = {
        ban: L('🚫 已拉黑该访客', '🚫 Visitor banned'),
        unban: L('✅ 已解除拉黑', '✅ Visitor unbanned'),
        trust: L('⭐ 已设为永久信任', '⭐ Marked as trusted'),
        reset: L('🔄 已重置人机验证', '🔄 Verification reset'),
        close: L('🔒 已关闭对话', '🔒 Conversation closed'),
        open: L('🔓 已重新开启对话', '🔓 Conversation reopened'),
        note: L('📝 备注已保存', '📝 Note saved'),
      };
      onToast(labels[action] || L('操作完成', 'Done'));
      loadList(searchRef.current, filterRef.current);
    } catch (err) {
      onToast(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleClearHistory = async (mode) => {
    if (!activeVisitor) return;
    const uid = String(activeVisitor.userId);
    try {
      setActionBusy(true);
      haptic('warning');
      historySeqRef.current += 1;
      const res = await apiRequest(`/api/admin/visitors/${uid}/clear`, {
        method: 'POST',
        body: { mode },
      });
      historySeqRef.current += 1;
      if (activeUidRef.current === uid) {
        setActiveVisitor(res.visitor);
        setHistoryData(EMPTY_HISTORY);
        setShowClearConfirm(false);
        setDrawerView('profile');
      }
      if (mode === 'full') {
        const parts = [L('🧹 已清空归档记录', '🧹 Archive cleared')];
        if (res.deletedTopic) parts.push(L('已删除管理群话题', 'Topic deleted'));
        if (res.deletedPmCount > 0) {
          parts.push(
            L(`已撤回 ${res.deletedPmCount} 条近48h私聊`, `Recalled ${res.deletedPmCount} recent DM(s)`)
          );
        }
        onToast(parts.join(' · '));
      } else {
        onToast(L('🧹 已清空该访客的图片、链接与统计', '🧹 Cleared visitor photos, links & stats'));
      }
      loadList(searchRef.current, filterRef.current);
    } catch (err) {
      onToast(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const hostnameOf = (url) => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };

  const filteredPhotos = historyData.photos.filter(
    (p) => senderFilter === 'all' || p.sender === senderFilter
  );
  const filteredLinks = historyData.links.filter(
    (l) => senderFilter === 'all' || l.sender === senderFilter
  );

  const masterHeader = (
    <>
      <div className="card visitor-summary-card">
        <div className="visitor-summary-row">
          <button
            type="button"
            className={`visitor-summary-pill ${stats.awaitingReply > 0 ? 'accent' : ''}`}
            onClick={() => {
              haptic('light');
              setSearchMode('visitors');
              setFilter(stats.awaitingReply > 0 ? 'awaiting' : 'all');
            }}
          >
            <MessageSquare size={12} />
            <span>{L('待回复', 'Awaiting')} {stats.awaitingReply || 0}</span>
          </button>
          <span className="visitor-summary-pill">
            <Users size={12} />
            <span>
              {L(`活跃 ${stats.active || 0} · 信任 ${stats.trusted || 0}`, `Active ${stats.active || 0} · Trusted ${stats.trusted || 0}`)}
            </span>
          </span>
          <button
            type="button"
            className="visitor-summary-pill clickable"
            onClick={openBlockedLogsModal}
            title={L('查看累计拦截人数与最近 20 条拦截记录', 'View unique blocked users and last 20 blocked logs')}
          >
            <ShieldCheck size={12} />
            <span>
              {L('拦截', 'Blocked')} {blockedToday || 0}/{blockedSpamCount || 0}
              {blockedUniqueUsers > 0
                ? L(
                    ` · ${blockedUniqueUsers}${blockedUniqueUsersCapped ? '+' : ''}人`,
                    ` · ${blockedUniqueUsers}${blockedUniqueUsersCapped ? '+' : ''} users`
                  )
                : ''}
            </span>
          </button>
        </div>

        {(visitStats || sourceStats.length > 0) && (
          <div className="visitor-summary-sub">
            {visitStats && typeof visitStats.thisMonth === 'number' && (
              <span>
                {isEn ? (
                  <>
                    Monthly card visits <b>{visitStats.thisMonth}</b> (last mo {visitStats.lastMonth ?? 0})
                  </>
                ) : (
                  <>
                    本月名片访客 <b>{visitStats.thisMonth}</b>（上月 {visitStats.lastMonth ?? 0}）
                  </>
                )}
              </span>
            )}
            {sourceStats.length > 0 && (
              <span>
                {L('来源：', 'Sources: ')}
                {sourceStats
                  .map((s) => `${formatSourceLabel(s.source || s.label, lang)} ${s.count}`)
                  .join(' · ')}
              </span>
            )}
          </div>
        )}
      </div>

      {d1Bound && (
        <div className="search-mode-bar" role="tablist" aria-label={L('访客视图切换', 'Visitor view switch')}>
          <button
            type="button"
            role="tab"
            aria-selected={searchMode === 'visitors'}
            className={`search-mode-btn ${searchMode === 'visitors' ? 'active' : ''}`}
            onClick={() => {
              haptic('light');
              setSearchMode('visitors');
            }}
          >
            <Users size={14} /> {L('访客列表', 'Visitors')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={searchMode === 'messages'}
            className={`search-mode-btn ${searchMode === 'messages' ? 'active' : ''}`}
            onClick={() => {
              haptic('light');
              setSearchMode('messages');
              setTimeout(() => msgSearchInputRef.current?.focus(), 40);
            }}
          >
            <Search size={14} /> {L('搜聊天记录', 'Search Chats')}
          </button>
        </div>
      )}

      {d1Bound && searchMode === 'messages' ? (
        <>
          <div className="search-box">
            <Search size={16} color="var(--text-muted)" />
            <input
              ref={msgSearchInputRef}
              value={msgQuery}
              maxLength={100}
              onChange={(e) => setMsgQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault();
                  runMessageSearch({ append: false });
                }
              }}
              placeholder={L('输入关键词按回车或点搜索…', 'Type keyword and press Enter…')}
            />
            {msgQuery && (
              <button
                type="button"
                aria-label={L('清空搜索词', 'Clear search')}
                onClick={() => setMsgQuery('')}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ padding: '4px 11px', height: 28, fontSize: 12, flexShrink: 0 }}
              disabled={msgSearching || !msgQuery.trim()}
              onClick={() => runMessageSearch({ append: false })}
            >
              {L('搜索', 'Search')}
            </button>
          </div>

          <div className="chip-row" style={{ marginBottom: msgTimeRange === 'custom' || msgUidFilter ? 8 : 10 }}>
            {[
              { id: '30d', label: L('近 30 天', '30 Days') },
              { id: '7d', label: L('近 7 天', '7 Days') },
              { id: 'all', label: L('全部时间', 'All Time') },
              { id: 'custom', label: L('自定义日期', 'Custom') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`chip ${msgTimeRange === item.id ? 'active' : ''}`}
                onClick={() => {
                  setMsgTimeRange(item.id);
                  if (item.id !== 'custom' && msgHasSearched && msgQuery.trim()) {
                    runMessageSearch({ append: false, timeRangeOverride: item.id });
                  }
                }}
              >
                {item.id === 'custom' && <Calendar size={12} style={{ marginRight: 4, verticalAlign: -1 }} />}
                {item.label}
              </button>
            ))}
          </div>

          {msgTimeRange === 'custom' && (
            <div className="search-date-row">
              <input
                type="date"
                className="input search-date-input"
                aria-label={L('开始日期', 'Start date')}
                value={msgDateFrom}
                onChange={(e) => setMsgDateFrom(e.target.value)}
              />
              <span className="search-date-sep">{L('至', 'to')}</span>
              <input
                type="date"
                className="input search-date-input"
                aria-label={L('结束日期', 'End date')}
                value={msgDateTo}
                onChange={(e) => setMsgDateTo(e.target.value)}
              />
            </div>
          )}

          <div className="search-filter-row">
            <span className="select-wrap">
              <select
                className="input search-visitor-select"
                aria-label={L('按访客筛选', 'Filter by visitor')}
                value={msgUidFilter}
                onChange={(e) => {
                  const nextUid = e.target.value;
                  setMsgUidFilter(nextUid);
                  const found = visitors.find((v) => String(v.userId) === nextUid);
                  setMsgUidLabel(found ? found.displayName : '');
                  if (msgHasSearched && msgQuery.trim()) {
                    runMessageSearch({ append: false, uidOverride: nextUid });
                  }
                }}
              >
                <option value="">{L('全部访客', 'All Visitors')}</option>
                {msgUidFilter && !visitors.some((v) => String(v.userId) === msgUidFilter) && (
                  <option value={msgUidFilter}>{msgUidLabel || `UID ${msgUidFilter}`}</option>
                )}
                {visitors.map((v) => (
                  <option key={v.userId} value={v.userId}>
                    {v.displayName}
                    {v.username ? ` (@${v.username})` : ''}
                  </option>
                ))}
              </select>
            </span>
            {msgUidFilter && (
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => {
                  setMsgUidFilter('');
                  setMsgUidLabel('');
                  if (msgHasSearched && msgQuery.trim()) {
                    runMessageSearch({ append: false, uidOverride: '' });
                  }
                }}
              >
                <X size={13} /> {L('清除访客', 'Clear')}
              </button>
            )}
          </div>

          {!msgUidFilter && unmigratedVisitorsCount > 0 && (
            <div className="search-migrate-hint">
              <span>
                {isEn ? (
                  <>
                    <b>{unmigratedVisitorsCount}</b> legacy visitor(s) not yet migrated to D1 won’t appear in global search
                  </>
                ) : (
                  <>
                    尚有 <b>{unmigratedVisitorsCount}</b> 位老访客未迁入 D1，暂不参与跨访客全局搜索
                  </>
                )}
              </span>
              {onOpenSettings && (
                <button
                  type="button"
                  className="search-inline-link"
                  onClick={() => onOpenSettings('update')}
                >
                  <Database size={11} /> {L('去一键迁移', 'Migrate Now')}
                </button>
              )}
            </div>
          )}

          {msgSearchError && (
            <div className="card" style={{ color: 'var(--red)', fontSize: 13, marginBottom: 10 }}>
              ⚠️ {msgSearchError}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="search-box">
            <Search size={16} color="var(--text-muted)" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={L('搜索昵称 / @用户名 / UID / 备注', 'Search name / @username / UID / note')}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="chip-row">
            {[
              { id: 'all', label: `${L('全部', 'All')} ${stats.total}` },
              { id: 'awaiting', label: L('待回复', 'Awaiting'), count: stats.awaitingReply || 0, hasBadge: true, isAlert: false },
              { id: 'pending', label: L('待审核', 'Review'), count: stats.pendingReview || 0, hasBadge: true, isAlert: true },
              { id: 'trusted', label: `${L('信任', 'Trusted')} ${stats.trusted}` },
              { id: 'banned', label: `${L('已拉黑', 'Banned')} ${stats.banned}` },
              { id: 'closed', label: `${L('已结单', 'Closed')} ${stats.closed}` },
            ].map((item) => (
              <button
                key={item.id}
                className={`chip ${filter === item.id ? 'active' : ''}`}
                style={item.hasBadge ? { display: 'inline-flex', alignItems: 'center', gap: 5 } : undefined}
                onClick={() => setFilter(item.id)}
              >
                <span>{item.label}</span>
                {item.hasBadge && (
                  <span className={`chip-badge ${item.isAlert && item.count > 0 ? 'alert' : ''}`}>
                    {item.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {filter === 'awaiting' && stats.awaitingReply > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 8,
                padding: '0 2px',
              }}
            >
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {L('点开「聊过」查看消息会自动消掉待回复', 'Opening Chat clears the awaiting-reply tag automatically')}
              </span>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                style={{ flexShrink: 0 }}
                disabled={markingAllRead}
                onClick={handleMarkAllRead}
              >
                <CheckCircle2 size={13} /> {markingAllRead ? L('处理中…', 'Working…') : L('全部标为已读', 'Mark All Read')}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );

  const masterList =
    d1Bound && searchMode === 'messages' ? (
      !msgHasSearched && !msgSearching ? (
        <div className="card empty-state">
          <div style={{ fontSize: 26, marginBottom: 6 }}>🔍</div>
          <div style={{ fontWeight: 600, color: 'var(--text)' }}>{L('检索 D1 聊天记录', 'Search D1 Chat History')}</div>
          <div style={{ marginTop: 6, lineHeight: 1.55 }}>
            {L(
              '输入关键词后按回车或点「搜索」即可查询（默认先搜近 30 天，可切换全部时间），点击结果直接定位到对应气泡。',
              'Type a keyword and press Enter to search (defaults to last 30 days; switch to All Time anytime). Tap any hit to jump straight to that message.'
            )}
          </div>
          {onOpenSettings && (
            <div style={{ marginTop: 10, fontSize: 11.5, color: 'var(--text-muted)' }}>
              {isEn ? (
                <>
                  Legacy visitors become searchable once opened or migrated via{' '}
                  <button
                    type="button"
                    className="search-inline-link"
                    onClick={() => onOpenSettings('update')}
                  >
                    <Database size={11} /> Data Storage
                  </button>
                </>
              ) : (
                <>
                  老访客需打开过聊天或在{' '}
                  <button
                    type="button"
                    className="search-inline-link"
                    onClick={() => onOpenSettings('update')}
                  >
                    <Database size={11} /> 数据存储
                  </button>{' '}
                  点过「一键迁移」才会被检索到
                </>
              )}
            </div>
          )}
        </div>
      ) : msgSearching ? (
        <div className="card empty-state">
          <RefreshCw size={20} className="spin" color="var(--accent)" />
          <div style={{ marginTop: 8 }}>{L('正在搜索聊天记录…', 'Searching chat history…')}</div>
        </div>
      ) : msgHasSearched && msgResults.length === 0 ? (
        <div className="card empty-state">
          <div style={{ fontSize: 26, marginBottom: 6 }}>🪹</div>
          <div>
            {L(
              `未找到包含「${submittedMsgQuery || msgQuery.trim()}」的聊天记录`,
              `No messages matching "${submittedMsgQuery || msgQuery.trim()}"`
            )}
          </div>
          <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.5 }}>
            {isEn ? (
              <>
                Try switching to "All Time" or clearing the visitor filter. For legacy KV visitors, run{' '}
                {onOpenSettings ? (
                  <button
                    type="button"
                    className="search-inline-link"
                    onClick={() => onOpenSettings('update')}
                  >
                    1-Click D1 Migration
                  </button>
                ) : (
                  'Settings → Updates → Data Storage'
                )}
                .
              </>
            ) : (
              <>
                可尝试切换到「全部时间」或清除访客筛选；若部分老访客尚未迁移到 D1，可前往{' '}
                {onOpenSettings ? (
                  <button
                    type="button"
                    className="search-inline-link"
                    onClick={() => onOpenSettings('update')}
                  >
                    数据存储一键迁移
                  </button>
                ) : (
                  '设置 → 版本更新 → 数据存储'
                )}
                。
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="search-result-head">
            <span>
              {L(
                `找到 ${msgResults.length}${msgHasMore ? '+' : ''} 条匹配消息`,
                `${msgResults.length}${msgHasMore ? '+' : ''} matching message(s)`
              )}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{L('点击跳转定位', 'Tap to jump')}</span>
          </div>
          {msgResults.map((item) => {
            const vInfo = item.visitor || { userId: item.uid, displayName: L(`用户 ${item.uid}`, `User ${item.uid}`) };
            const snippetText =
              item.text ||
              item.mediaTag ||
              (item.hasPhoto ? L('[图片]', '[Photo]') : item.hasSticker ? L('[贴纸]', '[Sticker]') : L('[消息]', '[Message]'));
            const isSelected = Boolean(
              activeVisitor &&
                String(activeVisitor.userId) === String(item.uid) &&
                selectedHitKey === `${item.uid}:${item.id}`
            );
            return (
              <div
                key={`${item.uid}:${item.id}`}
                className={`list-row visitors-row search-hit-row ${isSelected ? 'is-selected' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => openMessageInChat(item)}
              >
                <Avatar userId={vInfo.userId} name={vInfo.displayName} size="sm" />
                <div className="row-main">
                  <div className="row-title" style={{ fontSize: 13 }}>
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {vInfo.displayName}
                    </span>
                    <span
                      className={`pill ${item.sender === 'admin' ? 'rose' : ''}`}
                      style={{ padding: '1px 7px', fontSize: 10 }}
                    >
                      {item.sender === 'admin' ? L('我', 'Me') : L('对方', 'Them')}
                    </span>
                    {item.hasPhoto && (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>🖼️</span>
                    )}
                  </div>
                  <div className="search-hit-snippet">
                    {renderHighlightedText(snippetText, submittedMsgQuery || msgQuery.trim())}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, fontSize: 11, color: 'var(--text-muted)' }}>
                  {formatTimeAgo(item.at, lang)}
                </div>
              </div>
            );
          })}

          {msgHasMore && msgNextCursor && (
            <div style={{ paddingTop: 10 }}>
              <button
                type="button"
                className="btn btn-subtle btn-sm btn-block"
                disabled={msgLoadingMore}
                onClick={() => runMessageSearch({ append: true, cursor: msgNextCursor })}
              >
                {msgLoadingMore ? (
                  <>
                    <RefreshCw size={13} className="spin" /> {L('加载更多结果…', 'Loading more…')}
                  </>
                ) : (
                  L('加载更多搜索结果', 'Load More Results')
                )}
              </button>
            </div>
          )}
        </div>
      )
    ) : loading ? (
      <div className="card empty-state">
        <RefreshCw size={20} className="spin" color="var(--accent)" />
        <div style={{ marginTop: 8 }}>{L('加载访客记录中…', 'Loading visitors…')}</div>
      </div>
    ) : visitors.length === 0 ? (
      <div className="card empty-state">
        <div style={{ fontSize: 28, marginBottom: 8 }}>💬</div>
        <div>{L('暂无符合条件的私聊访客', 'No matching visitors')}</div>
        <div style={{ marginTop: 6 }}>
          {L(
            '当有人私聊你的机器人时，资料与聊天媒体会自动记录在这里。',
            'When someone messages your bot, their profile and shared media appear here automatically.'
          )}
        </div>
      </div>
    ) : (
      <div className="card">
        {visitors.map((v) => {
          const meta = STATUS_META[v.status] || STATUS_META.pending;
          const isSelected = Boolean(activeVisitor && String(activeVisitor.userId) === String(v.userId));
          return (
            <div
              className={`list-row visitors-row ${isSelected ? 'is-selected' : ''}`}
              key={v.userId}
              style={{ cursor: 'pointer' }}
              onClick={() => openDetail(v)}
            >
              <Avatar userId={v.userId} name={v.displayName} size="sm" />
              <div className="row-main">
                <div className="row-title">
                  <span
                    style={{
                      minWidth: 0,
                      flex: '0 1 auto',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {v.displayName}
                  </span>
                  <span className={`pill ${meta.tone}`} style={{ padding: '2px 8px', fontSize: 11 }}>
                    {statusLabel(v.status)}
                  </span>
                  {v.awaitingReply && (
                    <span className="pill rose" style={{ padding: '2px 7px', fontSize: 10 }}>
                      {L('待回复', 'Reply')}
                    </span>
                  )}
                  {v.pendingReview?.length > 0 && (
                    <span className="pill red" style={{ padding: '2px 7px', fontSize: 10 }}>
                      {L('待审核', 'Review')} {v.pendingReview.length}
                    </span>
                  )}
                </div>
                <div className="row-desc">
                  {v.note
                    ? `📝 ${v.note}`
                    : v.last_preview ||
                      v.pendingReview?.[v.pendingReview.length - 1]?.preview ||
                      (v.username ? `@${v.username}` : `UID ${v.userId}`)}
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {formatTimeAgo(v.last_seen_at, lang)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 600, marginTop: 3 }}>
                  {L(`共 ${v.msg_count} 条`, `${v.msg_count} msgs`)}
                  {(v.photo_count > 0 || v.link_count > 0) && (
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500, marginLeft: 4 }}>
                      {v.photo_count > 0 ? `🖼${v.photo_count}` : ''}
                      {v.link_count > 0 ? ` 🔗${v.link_count}` : ''}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );

  const detailBody = activeVisitor ? (
    <>

            {/* SUB-VIEW 3: DIRECT IN-PANEL CHAT & MESSAGE LOG */}
            {drawerView === 'chat' && (
              <div className="chat-box">
                <div className="chat-stream" ref={chatStreamRef} onScroll={handleChatScroll}>
                  {d1Bound && historyData.messages.length > 0 && (
                    <div className="chat-history-top">
                      {historyData.hasMore ? (
                        <button
                          type="button"
                          className="chat-history-pill"
                          disabled={loadingOlder || historyLoading}
                          onClick={loadOlderMessages}
                        >
                          {loadingOlder ? (
                            <>
                              <RefreshCw size={12} className="spin" /> {L('正在加载更早消息…', 'Loading older…')}
                            </>
                          ) : (
                            <>
                              <ArrowUp size={12} /> {L('加载更早消息', 'Load Older Messages')}
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="chat-history-end">{L('已显示全部历史消息', 'All history loaded')}</span>
                      )}
                    </div>
                  )}

                  {historyLoading && historyData.messages.length === 0 ? (
                    <div className="empty-state" style={{ margin: 'auto 0' }}>
                      <RefreshCw size={20} className="spin" color="var(--accent)" />
                      <div style={{ marginTop: 8 }}>{L('正在加载最近对话…', 'Loading recent chat…')}</div>
                    </div>
                  ) : historyData.messages.length === 0 && !pendingReplies.some((p) => p.uid === String(activeVisitor.userId)) ? (
                    <div className="empty-state" style={{ margin: 'auto 0' }}>
                      <div style={{ fontSize: 26, marginBottom: 6 }}>💬</div>
                      <div style={{ fontWeight: 600, color: 'var(--text)' }}>
                        {L('直接在下方打字或发图给 TA', 'Type or send a photo below')}
                      </div>
                      <div style={{ marginTop: 6, lineHeight: 1.5 }}>
                        {activeVisitor.last_preview
                          ? L(
                              `最近一条摘要：「${activeVisitor.last_preview}」· 新收发的消息会实时保存在这里（同步抄送通知群话题）`,
                              `Last preview: "${activeVisitor.last_preview}" · New messages save here live and sync to your forum topic`
                            )
                          : L(
                              '发出的消息会通过机器人立即送达对方，并自动同步到你的通知群话题',
                              'Messages deliver immediately via the bot and sync to your forum topic'
                            )}
                      </div>
                    </div>
                  ) : (
                    historyData.messages
                      .filter((m) => !(m.sender === 'admin' && recallingIds.has(Number(m.pmMessageId))))
                      .map((m) => {
                      const isMe = m.sender === 'admin';
                      const isStickerBubble = Boolean(m.stickerUrl && !m.text && !m.thumbUrl && !m.photoUrl);
                      const isHighlighted = Boolean(highlightMsgId && m.id === highlightMsgId);
                      return (
                        <div
                          key={m.id}
                          data-msg-id={m.id}
                          className={`chat-row ${isMe ? 'me' : 'them'} ${isHighlighted ? 'highlighted' : ''}`}
                        >
                          <div className={`chat-bubble ${isStickerBubble ? 'sticker-bubble' : ''}`}>
                            {(m.thumbUrl || m.photoUrl) && (
                              <img
                                className="chat-photo"
                                src={m.thumbUrl || m.photoUrl}
                                alt={m.text || 'chat photo'}
                                onClick={() =>
                                  setLightboxPhoto({
                                    url: m.photoUrl || m.thumbUrl,
                                    caption: m.text || '',
                                    sender: m.sender,
                                    at: m.at,
                                  })
                                }
                              />
                            )}
                            {m.stickerUrl ? (
                              <TgStickerMedia
                                src={m.stickerUrl}
                                format={m.stickerFormat || 'webp'}
                                size={120}
                                fallback={<div className="chat-sticker-fallback">{m.mediaTag || L('[贴纸]', '[Sticker]')}</div>}
                              />
                            ) : m.text ? (
                              <div>
                                {isHighlighted && highlightQuery
                                  ? renderHighlightedText(m.text, highlightQuery)
                                  : m.text}
                              </div>
                            ) : m.mediaTag ? (
                              <div style={{ opacity: 0.85 }}>
                                {isHighlighted && highlightQuery
                                  ? renderHighlightedText(m.mediaTag, highlightQuery)
                                  : m.mediaTag}
                              </div>
                            ) : null}
                          </div>
                          <div className="chat-meta">
                            {m.visitorReaction && (
                              <span
                                className="chat-reaction-pill"
                                title={L('对方的回应', 'Visitor reaction')}
                                aria-label={L(`对方的回应：${m.visitorReaction}`, `Visitor reacted: ${m.visitorReaction}`)}
                              >
                                {m.visitorReaction}
                              </span>
                            )}
                            {m.ownerReaction && (
                              <span
                                className="chat-reaction-pill mine"
                                title={L('我的回应', 'My reaction')}
                                aria-label={L(`我的回应：${m.ownerReaction}`, `My reaction: ${m.ownerReaction}`)}
                              >
                                {m.ownerReaction}
                              </span>
                            )}
                            <span>{formatTimeAgo(m.at, lang)}</span>
                            {isMe && m.pmMessageId && (
                              <button
                                type="button"
                                className="chat-recall-btn"
                                onClick={() => handleRecallBubble(m.pmMessageId)}
                              >
                                {L('撤回', 'Recall')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {d1Bound && historyData.hasNewer && (
                    <div className="chat-history-bottom">
                      <button
                        type="button"
                        className="chat-history-pill"
                        disabled={loadingNewer || historyLoading}
                        onClick={loadNewerMessages}
                      >
                        {loadingNewer ? (
                          <>
                            <RefreshCw size={12} className="spin" /> {L('加载更新消息…', 'Loading newer…')}
                          </>
                        ) : (
                          <>
                            <ArrowDown size={12} /> {L('加载更新消息', 'Load Newer')}
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="chat-history-pill primary"
                        disabled={historyLoading}
                        onClick={() => loadVisitorHistory(activeVisitor.userId, { silent: false })}
                      >
                        {L('回到最新消息', 'Jump to Latest')}
                      </button>
                    </div>
                  )}
                  {pendingReplies
                    .filter((p) => p.uid === String(activeVisitor.userId))
                    .map((p) => (
                      <div key={p.localId} className="chat-row me pending">
                        <div className="chat-bubble">
                          {p.previewUrl && <img className="chat-photo" src={p.previewUrl} alt={p.text || 'chat photo'} />}
                          {p.text ? <div>{p.text}</div> : null}
                        </div>
                        <div className="chat-meta">
                          <span>{L('发送中…', 'Sending…')}</span>
                        </div>
                      </div>
                    ))}
                  <div ref={chatEndRef} />
                </div>

                <div className="chat-composer-wrap">
                  {replyPhoto && (
                    <div className="chat-pending-img">
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        🖼️ {L('已选图片：', 'Selected photo: ')}{replyPhoto.name || L('相册图片', 'Photo')}
                      </span>
                      <button
                        type="button"
                        onClick={clearReplyPhoto}
                        style={{ background: 'transparent', border: 'none', color: 'var(--accent)', cursor: 'pointer' }}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  )}

                  <div className="chat-composer">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={handlePickReplyPhoto}
                    />
                    <button
                      type="button"
                      className="icon-btn accent"
                      title={L('发送图片', 'Send photo')}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImagePlus size={16} />
                    </button>

                    <textarea
                      className="chat-input"
                      rows={1}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        // Don't send while a CJK IME is still composing (Enter confirms the candidate)
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                          e.preventDefault();
                          handleSendReply();
                        }
                      }}
                      placeholder={(() => {
                        if (replyPhoto) return L('可选：添加图片说明…', 'Optional caption…');
                        const chars = Array.from(String(activeVisitor.displayName || '').trim());
                        const shortName = chars.length > 12 ? `${chars.slice(0, 12).join('')}…` : chars.join('');
                        return L(`回复 ${shortName}…`, `Reply to ${shortName}…`);
                      })()}
                    />

                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ height: 36, padding: '0 14px', flexShrink: 0 }}
                      disabled={!replyText.trim() && !replyPhoto}
                      onClick={handleSendReply}
                    >
                      <Send size={14} /> {L('发送', 'Send')}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* SUB-VIEW 1: PHOTOS GALLERY */}
            {drawerView === 'photos' && (
              <div>
                <div className="chip-row">
                  {[
                    { id: 'all', label: `${L('全部', 'All')} ${historyData.photos.length}` },
                    {
                      id: 'visitor',
                      label: `${L('对方发来', 'Received')} ${historyData.photos.filter((p) => p.sender === 'visitor').length}`,
                    },
                    {
                      id: 'admin',
                      label: `${L('我发出的', 'Sent')} ${historyData.photos.filter((p) => p.sender === 'admin').length}`,
                    },
                  ].map((f) => (
                    <button
                      key={f.id}
                      className={`chip ${senderFilter === f.id ? 'active' : ''}`}
                      onClick={() => setSenderFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {historyLoading ? (
                  <div className="card empty-state">
                    <RefreshCw size={20} className="spin" color="var(--accent)" />
                    <div style={{ marginTop: 8 }}>{L('正在加载往来图片…', 'Loading photos…')}</div>
                  </div>
                ) : filteredPhotos.length === 0 ? (
                  <div className="card empty-state">
                    <div style={{ fontSize: 28, marginBottom: 8 }}>🖼️</div>
                    <div>{L('暂无归档图片', 'No archived photos')}</div>
                    <div style={{ marginTop: 6 }}>
                      {L('今后双方发送的图片都会自动归档在此处', 'Photos exchanged with this visitor are archived here automatically')}
                    </div>
                  </div>
                ) : (
                  <div className="photo-grid">
                    {filteredPhotos.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="photo-tile"
                        onClick={() => setLightboxPhoto(p)}
                      >
                        <img src={p.thumbUrl} alt={p.caption || 'chat photo'} loading="lazy" />
                        <span className={`photo-sender-tag ${p.sender === 'admin' ? 'me' : ''}`}>
                          {p.sender === 'admin' ? L('我', 'Me') : L('对方', 'Them')}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SUB-VIEW 2: LINKS LIST */}
            {drawerView === 'links' && (
              <div>
                <div className="chip-row">
                  {[
                    { id: 'all', label: `${L('全部', 'All')} ${historyData.links.length}` },
                    {
                      id: 'visitor',
                      label: `${L('对方发来', 'Received')} ${historyData.links.filter((l) => l.sender === 'visitor').length}`,
                    },
                    {
                      id: 'admin',
                      label: `${L('我发出的', 'Sent')} ${historyData.links.filter((l) => l.sender === 'admin').length}`,
                    },
                  ].map((f) => (
                    <button
                      key={f.id}
                      className={`chip ${senderFilter === f.id ? 'active' : ''}`}
                      onClick={() => setSenderFilter(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {historyLoading ? (
                  <div className="card empty-state">
                    <RefreshCw size={20} className="spin" color="var(--accent)" />
                    <div style={{ marginTop: 8 }}>{L('正在加载往来链接…', 'Loading links…')}</div>
                  </div>
                ) : filteredLinks.length === 0 ? (
                  <div className="card empty-state">
                    <div style={{ fontSize: 28, marginBottom: 8 }}>🔗</div>
                    <div>{L('暂无归档链接', 'No archived links')}</div>
                    <div style={{ marginTop: 6 }}>
                      {L('今后双方发送的网址和 TG 链接会自动归档在此处', 'URLs and Telegram links shared in chat are archived here automatically')}
                    </div>
                  </div>
                ) : (
                  <div className="card">
                    {filteredLinks.map((item) => (
                      <div className="list-row" key={item.id}>
                        <div className="row-main" style={{ cursor: 'pointer' }} onClick={() => openExternalUrl(item.url)}>
                          <div className="row-title" style={{ fontSize: 13 }}>
                            <span className={`pill ${item.sender === 'admin' ? 'rose' : ''}`} style={{ padding: '2px 7px', fontSize: 10 }}>
                              {item.sender === 'admin' ? L('我', 'Me') : L('对方', 'Them')}
                            </span>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {hostnameOf(item.url)}
                            </span>
                          </div>
                          <div className="row-desc" style={{ color: 'var(--accent)' }}>
                            {item.url}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {formatTimeAgo(item.at, lang)}
                            {item.snippet && item.snippet !== item.url ? ` · ${item.snippet}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                          <button
                            className="icon-btn"
                            title={L('复制链接', 'Copy link')}
                            onClick={async () => {
                              await copyText(item.url);
                              onToast(L('已复制链接', 'Link copied'));
                            }}
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            className="btn btn-soft btn-sm"
                            onClick={() => openExternalUrl(item.url)}
                          >
                            {L('打开', 'Open')} <ExternalLink size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SUB-VIEW 0: PROFILE & MODERATION */}
            {drawerView === 'profile' && (
              <>
                {Array.isArray(activeVisitor.pendingReview) && activeVisitor.pendingReview.length > 0 && (
                  <div className="card review-card">
                    <div className="review-card-head">
                      <span>
                        🛡️ {L(
                          `新访客消息待审核（${activeVisitor.pendingReview.length} 条）`,
                          `Pending Review (${activeVisitor.pendingReview.length})`
                        )}
                      </span>
                      <span className="review-card-hint">{L('放行后按顺序补发', 'Delivered in order on approval')}</span>
                    </div>
                    <div className="review-item-list">
                      {activeVisitor.pendingReview.map((item, idx) => (
                        <div className="review-item" key={`${item.pmMessageId || idx}-${idx}`}>
                          <div className="review-item-meta">
                            <div className="review-reason-tags">
                              {(item.reasons || []).map((r) => (
                                <span key={r} className="pill amber" style={{ padding: '1px 7px', fontSize: 10 }}>
                                  {probationReasonLabel(r)}
                                </span>
                              ))}
                            </div>
                            <span className="review-item-time">
                              {formatTimeAgo(typeof item.at === 'number' ? new Date(item.at).toISOString() : item.at, lang)}
                            </span>
                          </div>
                          <div className="review-item-text">{item.preview || L('[消息]', '[Message]')}</div>
                        </div>
                      ))}
                    </div>
                    <div className="review-actions">
                      <button
                        type="button"
                        className="btn btn-success btn-block"
                        disabled={actionBusy}
                        onClick={() => handleReview('approve')}
                      >
                        ✅ {L('放行', 'Approve')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-block"
                        disabled={actionBusy}
                        onClick={() => handleReview('ban')}
                      >
                        🚫 {L('拉黑', 'Ban')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <Avatar userId={activeVisitor.userId} name={activeVisitor.displayName} size="lg" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 18, fontWeight: 700 }}>{activeVisitor.displayName}</span>
                      <span
                        className={`pill ${(STATUS_META[activeVisitor.status] || STATUS_META.pending).tone}`}
                      >
                        {statusLabel(activeVisitor.status)}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {activeVisitor.username ? `@${activeVisitor.username}` : L('未设置用户名', 'No username')} · UID{' '}
                      {activeVisitor.userId}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-subtle btn-sm"
                        onClick={async () => {
                          await copyText(activeVisitor.userId);
                          onToast(L('已复制 UID', 'UID copied'));
                        }}
                      >
                        <Copy size={12} /> {L('复制 UID', 'Copy UID')}
                      </button>
                      {activeVisitor.username && (
                        <button
                          className="btn btn-soft btn-sm"
                          onClick={() => openExternalUrl(`https://t.me/${activeVisitor.username}`)}
                        >
                          {L('TG 主页', 'Profile')} <ExternalLink size={12} />
                        </button>
                      )}
                      {activeVisitor.topicLink && (
                        <button
                          className="btn btn-soft btn-sm"
                          onClick={() => openExternalUrl(activeVisitor.topicLink)}
                        >
                          {L('去话题', 'Topic')} <ExternalLink size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bidirectional Chat Stats + Quick Chat / Photos / Links Buttons */}
                <div className="stat-action-grid">
                  <button
                    type="button"
                    className="stat-action-card clickable"
                    onClick={() => openHistorySubView('chat')}
                  >
                    <div className="stat-action-top">
                      <MessageSquare size={15} color="var(--accent)" />
                      <span>{L('聊过', 'Chat')}</span>
                    </div>
                    <div className="stat-action-num">{L(`${activeVisitor.msg_count} 条`, `${activeVisitor.msg_count}`)}</div>
                    <div className="stat-action-sub" style={{ color: 'var(--accent)' }}>
                      {L('查看 / 回复 →', 'Reply →')}
                    </div>
                  </button>

                  <button
                    type="button"
                    className="stat-action-card clickable"
                    onClick={() => openHistorySubView('photos')}
                  >
                    <div className="stat-action-top">
                      <ImageIcon size={15} color="var(--accent)" />
                      <span>{L('图片', 'Photos')}</span>
                    </div>
                    <div className="stat-action-num">{L(`${activeVisitor.photo_count || 0} 张`, `${activeVisitor.photo_count || 0}`)}</div>
                    <div className="stat-action-sub" style={{ color: 'var(--accent)' }}>
                      {L('查看全部 →', 'View →')}
                    </div>
                  </button>

                  <button
                    type="button"
                    className="stat-action-card clickable"
                    onClick={() => openHistorySubView('links')}
                  >
                    <div className="stat-action-top">
                      <Link2 size={15} color="var(--accent)" />
                      <span>{L('链接', 'Links')}</span>
                    </div>
                    <div className="stat-action-num">{L(`${activeVisitor.link_count || 0} 条`, `${activeVisitor.link_count || 0}`)}</div>
                    <div className="stat-action-sub" style={{ color: 'var(--accent)' }}>
                      {L('查看全部 →', 'View →')}
                    </div>
                  </button>
                </div>

                <div className="card" style={{ fontSize: 13 }}>
                  <div className="list-row">
                    <span style={{ color: 'var(--text-secondary)' }}>{L('首次私聊', 'First seen')}</span>
                    <span>{formatTimeAgo(activeVisitor.first_seen_at, lang)}</span>
                  </div>
                  <div className="list-row">
                    <span style={{ color: 'var(--text-secondary)' }}>{L('最近活跃', 'Last active')}</span>
                    <span>{formatTimeAgo(activeVisitor.last_seen_at, lang)}</span>
                  </div>
                  {activeVisitor.source && (
                    <div className="list-row">
                      <span style={{ color: 'var(--text-secondary)' }}>{L('访客来源', 'Source')}</span>
                      <span>
                        {formatSourceLabel(activeVisitor.source, lang)}
                        {activeVisitor.source_at ? ` · ${formatTimeAgo(activeVisitor.source_at, lang)}` : ''}
                      </span>
                    </div>
                  )}
                  {activeVisitor.last_preview && (
                    <div className="list-row">
                      <span style={{ color: 'var(--text-secondary)', flexShrink: 0 }}>{L('最近消息', 'Last msg')}</span>
                      <span
                        style={{
                          textAlign: 'right',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {activeVisitor.last_preview}
                      </span>
                    </div>
                  )}
                </div>

                {/* Admin Private Note */}
                <div className="card">
                  <label className="field-label">{L('站长私密备注（仅你可见）', 'Private Note (owner only)')}</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder={L('例如：老朋友 / 商务合作 / 广告营销号', 'e.g. Friend / Collab / Spammer')}
                    />
                    <button
                      className="btn btn-soft"
                      style={{ flexShrink: 0 }}
                      disabled={actionBusy}
                      onClick={() => runAction('note', { note: noteDraft })}
                    >
                      <Save size={14} /> {L('保存', 'Save')}
                    </button>
                  </div>
                </div>

                {/* Clear Chat History Control */}
                <div className="card" style={{ padding: 12 }}>
                  {!showClearConfirm ? (
                    <button
                      type="button"
                      className="btn btn-subtle btn-block"
                      disabled={actionBusy}
                      onClick={() => setShowClearConfirm(true)}
                    >
                      <Trash2 size={15} /> {L('快速清空与 TA 的聊天记录', 'Clear Chat History')}
                    </button>
                  ) : (
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                        {L('选择清空范围：', 'Choose what to clear:')}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-soft btn-block"
                          disabled={actionBusy}
                          onClick={() => handleClearHistory('archive')}
                        >
                          {L('仅清空面板统计与图片/链接归档', 'Clear panel archive, photos & links only')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-block"
                          disabled={actionBusy}
                          onClick={() => handleClearHistory('full')}
                        >
                          {L('彻底清空（删除管理群话题 + 撤回48h内私聊）', 'Full wipe (delete forum topic + recall <48h DMs)')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-subtle btn-block"
                          disabled={actionBusy}
                          onClick={() => setShowClearConfirm(false)}
                        >
                          {L('取消', 'Cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* One-Tap Moderation Buttons */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {activeVisitor.isBanned ? (
                    <button
                      className="btn btn-success btn-block"
                      disabled={actionBusy}
                      onClick={() => runAction('unban')}
                    >
                      <CheckCircle2 size={16} /> {L('解除拉黑', 'Unban')}
                    </button>
                  ) : (
                    <button
                      className="btn btn-danger btn-block"
                      disabled={actionBusy}
                      onClick={() => runAction('ban')}
                    >
                      <Ban size={16} /> {L('一键拉黑', 'Ban')}
                    </button>
                  )}

                  {activeVisitor.isTrusted ? (
                    <button
                      className="btn btn-subtle btn-block"
                      disabled={actionBusy}
                      onClick={() => runAction('reset')}
                    >
                      <RotateCcw size={16} /> {L('重置验证', 'Reset Verify')}
                    </button>
                  ) : (
                    <button
                      className="btn btn-soft btn-block"
                      disabled={actionBusy}
                      onClick={() => runAction('trust')}
                    >
                      <Star size={16} /> {L('永久信任', 'Trust')}
                    </button>
                  )}

                  {activeVisitor.isClosed ? (
                    <button
                      className="btn btn-soft btn-block"
                      style={{ gridColumn: 'span 2' }}
                      disabled={actionBusy}
                      onClick={() => runAction('open', { notifyUser: true })}
                    >
                      <Unlock size={16} /> {L('恢复对话并通知对方', 'Reopen & Notify Visitor')}
                    </button>
                  ) : (
                    <button
                      className="btn btn-subtle btn-block"
                      style={{ gridColumn: 'span 2' }}
                      disabled={actionBusy}
                      onClick={() => runAction('close', { notifyUser: true })}
                    >
                      <Lock size={16} /> {L('结束本次对话并通知对方', 'Close Chat & Notify Visitor')}
                    </button>
                  )}
                </div>
              </>
            )}
    </>
  ) : null;

  const activeMeta = activeVisitor ? STATUS_META[activeVisitor.status] || STATUS_META.pending : null;

  return (
    <>
      {isWide ? (
        <div className="visitors-split">
          <div className="visitors-master">
            {masterHeader}
            <div className="visitors-master-scroll">{masterList}</div>
          </div>

          <section className="visitors-detail" aria-label={L('访客详情与对话', 'Visitor details & chat')}>
            {activeVisitor ? (
              <>
                <div className="visitors-detail-head">
                  <div className="visitors-detail-top">
                    <div className="visitors-detail-identity">
                      <Avatar userId={activeVisitor.userId} name={activeVisitor.displayName} size="sm" />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <span className="visitors-detail-name">{activeVisitor.displayName}</span>
                          <span
                            className={`pill ${activeMeta.tone}`}
                            style={{ padding: '1px 7px', fontSize: 10.5, flexShrink: 0 }}
                          >
                            {statusLabel(activeVisitor.status)}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {activeVisitor.username ? `@${activeVisitor.username}` : `UID ${activeVisitor.userId}`}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      {drawerView === 'chat' && d1Bound && (
                        <button
                          type="button"
                          className="icon-btn"
                          title={L('搜索与 TA 的聊天记录', 'Search chat history with this visitor')}
                          onClick={() => {
                            const targetUid = String(activeVisitor.userId);
                            const targetName = activeVisitor.displayName;
                            setSearchMode('messages');
                            setMsgUidFilter(targetUid);
                            setMsgUidLabel(targetName);
                            setTimeout(() => msgSearchInputRef.current?.focus(), 60);
                          }}
                        >
                          <Search size={14} />
                        </button>
                      )}
                      {drawerView === 'chat' && (
                        <button
                          type="button"
                          className="icon-btn"
                          title={L('刷新对话', 'Refresh chat')}
                          onClick={() => loadVisitorHistory(activeVisitor.userId)}
                        >
                          <RefreshCw size={14} className={historyLoading ? 'spin' : ''} />
                        </button>
                      )}
                      <button type="button" className="icon-btn" title={L('关闭当前访客', 'Close')} onClick={closeDetail}>
                        <X size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="visitors-detail-tabs" role="tablist" aria-label={L('访客详情视图', 'Visitor detail tabs')}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={drawerView === 'profile'}
                      className={`visitors-detail-tab ${drawerView === 'profile' ? 'active' : ''}`}
                      onClick={() => {
                        if (drawerView === 'profile') return;
                        haptic('light');
                        setDrawerView('profile');
                      }}
                    >
                      {L('资料', 'Profile')}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={drawerView === 'chat'}
                      className={`visitors-detail-tab ${drawerView === 'chat' ? 'active' : ''}`}
                      onClick={() => {
                        if (drawerView === 'chat') return;
                        openHistorySubView('chat');
                      }}
                    >
                      <MessageSquare size={12} /> {L('聊过', 'Chat')} {activeVisitor.msg_count || 0}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={drawerView === 'photos'}
                      className={`visitors-detail-tab ${drawerView === 'photos' ? 'active' : ''}`}
                      onClick={() => {
                        if (drawerView === 'photos') return;
                        openHistorySubView('photos');
                      }}
                    >
                      <ImageIcon size={12} /> {L('图片', 'Photos')} {activeVisitor.photo_count || 0}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={drawerView === 'links'}
                      className={`visitors-detail-tab ${drawerView === 'links' ? 'active' : ''}`}
                      onClick={() => {
                        if (drawerView === 'links') return;
                        openHistorySubView('links');
                      }}
                    >
                      <Link2 size={12} /> {L('链接', 'Links')} {activeVisitor.link_count || 0}
                    </button>
                  </div>
                </div>

                <div className={`visitors-detail-body ${drawerView === 'chat' ? 'is-chat' : ''}`}>
                  {detailBody}
                </div>
              </>
            ) : (
              <div className="visitors-detail-empty">
                <div style={{ fontSize: 32 }}>💬</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
                  {L('选择一位访客查看资料或直接回复', 'Select a visitor to view profile or reply')}
                </div>
                <div style={{ fontSize: 12.5, lineHeight: 1.6, maxWidth: 280 }}>
                  {L(
                    '点击左侧列表中的访客即可在右侧展开资料卡、图片链接归档与实时聊天窗口。',
                    'Click any visitor on the left to inspect their profile, archived media/links, and live chat.'
                  )}
                </div>
                {visitors.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    style={{ marginTop: 4 }}
                    onClick={() => openDetail(visitors[0])}
                  >
                    {L(`打开最近访客（${visitors[0].displayName}）`, `Open latest (${visitors[0].displayName})`)}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          {masterHeader}
          {masterList}

          {/* Mobile / Narrow-Screen Bottom Sheet */}
          {activeVisitor && (
            <div className="sheet-backdrop" onClick={closeDetail}>
              <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
                <div className="sheet-handle" />

                <div className="sheet-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {drawerView !== 'profile' && (
                      <button className="icon-btn" onClick={() => setDrawerView('profile')}>
                        <ArrowLeft size={16} />
                      </button>
                    )}
                    <div className="sheet-title">
                      {drawerView === 'chat'
                        ? L(`与 ${activeVisitor.displayName} 对话`, `Chat with ${activeVisitor.displayName}`)
                        : drawerView === 'photos'
                          ? L(`往来图片 (${historyData.photos.length})`, `Photos (${historyData.photos.length})`)
                          : drawerView === 'links'
                            ? L(`往来链接 (${historyData.links.length})`, `Links (${historyData.links.length})`)
                            : L('访客资料与聊天记录', 'Visitor Profile & Chat')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {drawerView === 'chat' && d1Bound && (
                      <button
                        className="icon-btn"
                        title={L('搜索与 TA 的聊天记录', 'Search chat history')}
                        onClick={() => {
                          const targetUid = String(activeVisitor.userId);
                          const targetName = activeVisitor.displayName;
                          closeDetail();
                          setSearchMode('messages');
                          setMsgUidFilter(targetUid);
                          setMsgUidLabel(targetName);
                          setTimeout(() => msgSearchInputRef.current?.focus(), 60);
                        }}
                      >
                        <Search size={14} />
                      </button>
                    )}
                    {drawerView === 'chat' && (
                      <button
                        className="icon-btn"
                        title={L('刷新对话', 'Refresh chat')}
                        onClick={() => loadVisitorHistory(activeVisitor.userId)}
                      >
                        <RefreshCw size={14} className={historyLoading ? 'spin' : ''} />
                      </button>
                    )}
                    <button className="icon-btn" onClick={closeDetail}>
                      <X size={16} />
                    </button>
                  </div>
                </div>

                {detailBody}
              </div>
            </div>
          )}
        </>
      )}

      {/* Blocked Spam Logs Sheet */}
      {blockedLogsOpen && (
        <div className="sheet-backdrop" onClick={() => setBlockedLogsOpen(false)}>
          <div className="sheet-panel blocked-logs-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div className="sheet-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={16} color="var(--accent)" />
                <span>{L('拦截记录', 'Blocked Log')}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="icon-btn"
                  title={L('刷新记录', 'Refresh logs')}
                  disabled={blockedLogsLoading}
                  onClick={() => loadBlockedLogs()}
                >
                  <RefreshCw size={14} className={blockedLogsLoading ? 'spin' : ''} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={L('关闭', 'Close')}
                  onClick={() => setBlockedLogsOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="blocked-stats-grid">
              <div className="blocked-stat-tile">
                <div className="blocked-stat-num">{blockedToday || 0}</div>
                <div className="blocked-stat-label">{L('今日拦截', 'Today')}</div>
              </div>
              <div className="blocked-stat-tile accent">
                <div className="blocked-stat-num">
                  {blockedUniqueUsers || 0}
                  {blockedUniqueUsersCapped ? '+' : ''}
                </div>
                <div className="blocked-stat-label">{L('累计拦截人数', 'Unique Users')}</div>
              </div>
              <div className="blocked-stat-tile">
                <div className="blocked-stat-num">{blockedSpamCount || 0}</div>
                <div className="blocked-stat-label">{L('累计拦截次数', 'Total Blocks')}</div>
              </div>
            </div>

            <div className="blocked-logs-hint">
              {L(
                '静默拦截的首条外链与推销消息均留存在你自己的数据库中（D1 保留 30 天、最多显示 50 条），想看随时翻，误拦可一键补发。',
                'Silently held first-message links and promo spam stay in your own database (30 days on D1, up to 50 recent items) with 1-tap message recovery.'
              )}
            </div>

            {blockedModelStats?.d1Bound && (
              <div className="blocked-ai-banner">
                <span className="blocked-ai-text">
                  {blockedModelStats.pausedByBreaker
                    ? L(
                        '⚠️ 本地 AI 因连续误拦已暂停自动收件（仅影子打分）',
                        '⚠️ Local AI auto-hold paused after consecutive false positives'
                      )
                    : blockedModelStats.active
                      ? L(
                          `🧠 本地 AI 学习已生效 · 广告 ${blockedModelStats.spamCount} / 正常 ${blockedModelStats.hamCount}`,
                          `🧠 Local AI Active · Spam ${blockedModelStats.spamCount} / Normal ${blockedModelStats.hamCount}`
                        )
                      : L(
                          `🧠 本地 AI 学习中 · 广告 ${blockedModelStats.spamCount}/${blockedModelStats.minSpam} · 正常 ${blockedModelStats.hamCount}/${blockedModelStats.minHam}`,
                          `🧠 Local AI Learning · Spam ${blockedModelStats.spamCount}/${blockedModelStats.minSpam} · Normal ${blockedModelStats.hamCount}/${blockedModelStats.minHam}`
                        )}
                </span>
                {blockedModelStats.pausedByBreaker && (
                  <button type="button" className="btn btn-soft btn-sm" onClick={handleResumeAiBreaker}>
                    {L('恢复', 'Resume')}
                  </button>
                )}
              </div>
            )}

            <div className="blocked-log-scroll">
              {blockedLogsLoading && blockedLogs.length === 0 ? (
                <div className="empty-state" style={{ padding: '24px 12px' }}>
                  <RefreshCw size={18} className="spin" color="var(--accent)" />
                  <div style={{ marginTop: 8 }}>{L('正在加载拦截记录…', 'Loading blocked log…')}</div>
                </div>
              ) : blockedLogsError ? (
                <div className="empty-state" style={{ padding: '20px 12px', color: 'var(--red)' }}>
                  {blockedLogsError}
                </div>
              ) : blockedLogs.length === 0 ? (
                <div className="empty-state" style={{ padding: '26px 12px' }}>
                  <ShieldCheck size={24} style={{ opacity: 0.45 }} />
                  <div style={{ marginTop: 8, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    {L('暂无近期拦截明细', 'No recent blocked events yet')}
                  </div>
                  <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>
                    {L(
                      '后续每次触发首条外链、推销拦截、AI 拦截、黑名单或敏感词时，都会静默记在这里。',
                      'First-message links, promo holds, AI holds, CAS, keyword, or verify lockout events will appear quietly here.'
                    )}
                  </div>
                </div>
              ) : (
                <div className="blocked-log-list">
                  {blockedLogs.map((item) => {
                    const meta = blockedReasonMeta(item.reason);
                    const label = isEn ? meta.en : meta.zh;
                    const busy = blockedActionUid === item.uid || blockedActionId === item.id;
                    const isHoldRow = Boolean(item.isHold || item.status === 'held' || item.status === 'released');
                    const isHeld = item.status === 'held';
                    const isReleased = item.status === 'released';
                    const bodyText = item.fullText || item.preview || '';
                    const displayName =
                      item.name || (item.username ? `@${item.username}` : item.uid ? `UID ${item.uid}` : L('未知用户', 'Unknown'));
                    return (
                      <div className="blocked-log-item" key={item.id}>
                        <div className="blocked-log-top">
                          <div className="blocked-log-who">
                            <span className="blocked-log-name">{displayName}</span>
                            {item.username && item.name && (
                              <span className="blocked-log-handle">@{item.username}</span>
                            )}
                            {item.uid && (
                              <button
                                type="button"
                                className="blocked-log-uid copyable"
                                title={L('点击复制 UID', 'Tap to copy UID')}
                                onClick={() => {
                                  copyText(item.uid);
                                  haptic('light');
                                  onToast(L(`已复制 UID：${item.uid}`, `Copied UID: ${item.uid}`));
                                }}
                              >
                                #{item.uid}
                              </button>
                            )}
                          </div>
                          <span className="blocked-log-time">
                            {item.at
                              ? formatTimeAgo(
                                  typeof item.at === 'number' ? new Date(item.at).toISOString() : item.at,
                                  lang
                                )
                              : ''}
                          </span>
                        </div>

                        <div className="blocked-log-mid">
                          <span className={`pill ${meta.tone}`} style={{ padding: '2px 7px', fontSize: 10.5 }}>
                            {label}
                          </span>
                          {item.detail && <span className="blocked-log-detail">{item.detail}</span>}
                          {typeof item.aiScore === 'number' && item.reason !== 'ai_spam' && (
                            <span className="pill" style={{ padding: '2px 7px', fontSize: 10.5 }}>
                              AI {Math.round(item.aiScore * 100)}%
                            </span>
                          )}
                          {isReleased && (
                            <span className="pill green" style={{ padding: '2px 7px', fontSize: 10.5 }}>
                              {L('已放行', 'Released')}
                            </span>
                          )}
                          {item.banned && (
                            <span className="pill red" style={{ padding: '2px 7px', fontSize: 10.5 }}>
                              {L('已拉黑', 'Banned')}
                            </span>
                          )}
                          {item.learnedLabel === 'ham' && (
                            <span className="pill" style={{ padding: '2px 7px', fontSize: 10 }}>
                              {L('已学·正常', 'Learned: OK')}
                            </span>
                          )}
                          {item.learnedLabel === 'spam' && (
                            <span className="pill" style={{ padding: '2px 7px', fontSize: 10 }}>
                              {L('已学·广告', 'Learned: Spam')}
                            </span>
                          )}
                        </div>

                        {bodyText && <div className="blocked-log-preview">{bodyText}</div>}

                        {(item.uid || item.username || isHoldRow) && (
                          <div className="blocked-log-actions">
                            {isHoldRow && isHeld && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-soft btn-sm"
                                  disabled={busy}
                                  onClick={() => handleBlockedHoldResolve(item, 'release', true)}
                                >
                                  <CheckCircle2 size={12} /> {L('误拦·放行', 'Release')}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-soft btn-sm"
                                  disabled={busy}
                                  title={L('放行补发并设为永久信任', 'Release & permanently trust')}
                                  onClick={() => handleBlockedHoldResolve(item, 'release_trust', true)}
                                >
                                  <Star size={12} /> {L('放行并信任', 'Trust')}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={busy}
                                  onClick={() => handleBlockedHoldResolve(item, 'ban', true)}
                                >
                                  <Ban size={12} /> {L('广告·拉黑', 'Spam & Ban')}
                                </button>
                              </>
                            )}
                            {isHoldRow && !isHeld && (item.status === 'banned' || item.status === 'released') && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-soft btn-sm"
                                  disabled={busy}
                                  onClick={() => handleBlockedHoldResolve(item, 'undo', false)}
                                >
                                  <RotateCcw size={12} /> {L('撤销', 'Undo')}
                                </button>
                                {item.status === 'released' && !item.banned && item.uid && (
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    disabled={busy}
                                    onClick={() => handleBlockedHoldResolve(item, 'ban', true)}
                                  >
                                    <Ban size={12} /> {L('改为拉黑', 'Ban')}
                                  </button>
                                )}
                              </>
                            )}
                            {item.username && (
                              <button
                                type="button"
                                className="btn btn-soft btn-sm"
                                onClick={() => {
                                  haptic('light');
                                  openExternalUrl(`https://t.me/${encodeURIComponent(item.username)}`);
                                }}
                              >
                                <ExternalLink size={12} /> {L('TG 资料', 'TG Profile')}
                              </button>
                            )}
                            {item.hasProfile && item.uid && (
                              <button
                                type="button"
                                className="btn btn-soft btn-sm"
                                disabled={busy}
                                onClick={() => handleBlockedRowOpenVisitor(item.uid)}
                              >
                                {L('查看访客', 'View')}
                              </button>
                            )}
                            {!isHoldRow && item.uid && (
                              <button
                                type="button"
                                className={`btn btn-sm ${item.banned ? 'btn-soft' : 'btn-danger'}`}
                                disabled={busy}
                                onClick={() => handleBlockedRowBanToggle(item)}
                              >
                                {item.banned ? (
                                  <>
                                    <Unlock size={12} /> {L('解封', 'Unban')}
                                  </>
                                ) : (
                                  <>
                                    <Ban size={12} /> {L('拉黑', 'Ban')}
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Lightbox */}
      {lightboxPhoto && (
        <div className="lightbox-backdrop" onClick={() => setLightboxPhoto(null)}>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <button className="lightbox-close" onClick={() => setLightboxPhoto(null)}>
              <X size={20} />
            </button>
            <img src={lightboxPhoto.url} alt={lightboxPhoto.caption || 'photo'} />
            <div className="lightbox-meta">
              <span className="pill rose" style={{ padding: '2px 8px', fontSize: 11 }}>
                {lightboxPhoto.sender === 'admin' ? L('我发出的', 'Sent') : L('对方发来', 'Received')}
              </span>
              <span>{formatTimeAgo(lightboxPhoto.at, lang)}</span>
              {lightboxPhoto.caption && <div style={{ width: '100%', marginTop: 4 }}>{lightboxPhoto.caption}</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
