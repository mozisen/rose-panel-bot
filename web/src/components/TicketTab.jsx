import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Headphones,
  HeartHandshake,
  Link2,
  MessageCircle,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import AchievementBadgeIcon from './AchievementBadges.jsx';
import { CommentSignatureCard, CommentSignatureSheet } from './CommentSignatureCard.jsx';
import { Avatar, StubEmblem, TicketEmblem } from './Emblems.jsx';
import LaunchGuideCard from './LaunchGuideCard.jsx';
import PetTurntableCard from './PetTurntableCard.jsx';
import { isPetCompanionEnabled, isTurntableWidgetEnabled } from '../lib/pets.js';
import { apiRequest } from '../lib/api.js';
import { BRAND_SIGNATURE } from '../lib/brand.js';
import { useI18n } from '../lib/i18n.jsx';
import {
  localizeBadge,
  localizeCheckinLogReason,
  localizeDefaultField,
  localizeLevelTitle,
} from '../lib/language.js';
import {
  STATUS_SCENE_PRESETS,
  STATUS_STICKERS,
  STATUS_TONE_OPTIONS,
  getStatusStickerUrl,
  normalizeStatusSticker,
  normalizeStatusTone,
} from '../lib/statusPresets.js';
import {
  buildSourceLink,
  closeMiniApp,
  copyText,
  getLaunchSource,
  getTelegramInitData,
  getTelegramWebApp,
  haptic,
  isOpenedFromGroup,
  openExternalUrl,
} from '../lib/telegram.js';

const GetSameCardModal = lazy(() => import('./GetSameCardModal.jsx'));

function formatTrackDuration(seconds = 0) {
  const total = Math.round(Number(seconds) || 0);
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function TicketTab({
  data,
  onNavigate,
  onStatusUpdated,
  onCheckin,
  checkinLoading,
  daylightPos = 1,
  bannerConfig = null,
  commentConfig = null,
  petConfig = null,
  petMigration = null,
  player = null,
  onSendTrackDm = null,
  sendingTrackId = '',
  onToast,
}) {
  const { lang, isEn, L } = useI18n();
  const [showLevels, setShowLevels] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [selectedBadgeId, setSelectedBadgeId] = useState('');

  const {
    config,
    adminConfig = null,
    isAdmin,
    checkin,
    levels = [],
    visitorSummary = null,
    blockedToday = 0,
    pendingReviewCount: bootPendingReview,
    awaitingReplyCount: bootAwaitingReply,
  } = data;
  const pendingReviewCount = Number(bootPendingReview ?? visitorSummary?.pendingReview ?? 0);
  const awaitingReplyCount = Number(bootAwaitingReply ?? visitorSummary?.awaitingReply ?? 0);
  const { profile, community, bot } = config;
  const enableCheckin = Boolean(community.enableCheckin);
  const displayCurrency = localizeDefaultField('currencyName', community.currencyName || '积分', lang);
  const displayStatusText = localizeDefaultField('statusText', profile.statusText || '', lang);
  const displayTagline = localizeDefaultField('tagline', profile.tagline || '', lang);
  const displayOwnerTag = localizeDefaultField('ownerTag', profile.ownerTag || '', lang);
  const displayNoteTitle = localizeDefaultField('noteTitle', profile.noteTitle || '来信礼仪', lang);
  const displayNoteLinesRaw = localizeDefaultField('noteLines', profile.noteLines || '', lang);
  // The top bar already shows displayName, so the card leads with the @handle instead of repeating it.
  // Falls back to displayName when the handle is empty or still the template placeholder.
  const rawHandle = String(profile.handle || '').trim();
  const cardTitle =
    (rawHandle && rawHandle !== '@your_bot' ? rawHandle : '') || String(profile.displayName || '').trim();
  const avatarMode = profile.avatarMode || (profile.avatarUrl ? 'custom' : 'bot');
  const ownerAvatarSrc =
    avatarMode === 'custom' && profile.avatarUrl
      ? profile.avatarUrl
      : `/api/avatar/owner?m=${encodeURIComponent(avatarMode)}`;

  const parsedTags = String(profile.tags || '')
    .split(/[,，、;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);

  const etiquetteLines = String(displayNoteLinesRaw || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);

  const statusToneClass =
    profile.statusTone === 'busy'
      ? 'amber'
      : profile.statusTone === 'away'
        ? 'red'
        : 'green';

  const handleCopy = async (value, label) => {
    const ok = await copyText(value);
    onToast(ok ? L(`已复制 ${label}`, `Copied ${label}`) : L('复制失败', 'Copy failed'));
  };

  const [openingPm, setOpeningPm] = useState(false);
  const [musicExpanded, setMusicExpanded] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [posterLoading, setPosterLoading] = useState(false);
  const [posterError, setPosterError] = useState('');
  const [posterData, setPosterData] = useState(null);
  const [showPromoLinks, setShowPromoLinks] = useState(false);
  const [showGetSame, setShowGetSame] = useState(false);
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusInitial, setStatusInitial] = useState(null);
  const [commentSheetOpen, setCommentSheetOpen] = useState(false);
  const [bannerLoadedSrc, setBannerLoadedSrc] = useState('');
  const [bannerFailedSrc, setBannerFailedSrc] = useState('');
  const [bannerDetectedRatio, setBannerDetectedRatio] = useState(null);
  const [bannerLightboxOpen, setBannerLightboxOpen] = useState(false);
  const bannerImgRef = useRef(null);

  const effectiveBanner = bannerConfig ?? config?.ui?.banner ?? null;
  const effectiveComment = commentConfig ?? config?.ui?.comment ?? null;
  const showCommentSignature = Boolean(
    effectiveComment?.enabled &&
      (String(effectiveComment?.top?.text || '').trim() || String(effectiveComment?.reply?.text || '').trim())
  );
  const bannerSrc = effectiveBanner?.enabled && effectiveBanner?.src ? String(effectiveBanner.src) : '';
  const bannerFx = Number.isFinite(Number(effectiveBanner?.fx))
    ? Math.min(Math.max(Math.round(Number(effectiveBanner.fx)), 0), 100)
    : 50;
  const bannerFy = Number.isFinite(Number(effectiveBanner?.fy))
    ? Math.min(Math.max(Math.round(Number(effectiveBanner.fy)), 0), 100)
    : 30;
  const serverBannerRatio =
    Number.isFinite(Number(effectiveBanner?.aspectRatio)) && Number(effectiveBanner.aspectRatio) > 0
      ? Math.min(Math.max(Number(effectiveBanner.aspectRatio), 2.5), 3.4)
      : 2.8;
  const effectiveBannerRatio =
    bannerDetectedRatio?.src === bannerSrc && bannerDetectedRatio.ratio > 0
      ? bannerDetectedRatio.ratio
      : serverBannerRatio;
  const showBanner = Boolean(bannerSrc && bannerFailedSrc !== bannerSrc);
  const bannerReady = Boolean(bannerSrc && bannerLoadedSrc === bannerSrc);

  useEffect(() => {
    if (!bannerSrc) {
      setBannerLightboxOpen(false);
      return;
    }
    const img = bannerImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setBannerLoadedSrc(bannerSrc);
      if (!effectiveBanner?.width && img.naturalHeight > 0) {
        const clamped = Math.min(Math.max(Number((img.naturalWidth / img.naturalHeight).toFixed(3)), 2.5), 3.4);
        setBannerDetectedRatio({ src: bannerSrc, ratio: clamped });
      }
    }
  }, [bannerSrc, effectiveBanner?.width]);

  useEffect(() => {
    if (!bannerLightboxOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setBannerLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bannerLightboxOpen]);

  const handleBannerLoad = (e) => {
    const img = e.currentTarget;
    const srcAtLoad = bannerSrc;
    if (!effectiveBanner?.width && img?.naturalWidth > 0 && img?.naturalHeight > 0) {
      const clamped = Math.min(Math.max(Number((img.naturalWidth / img.naturalHeight).toFixed(3)), 2.5), 3.4);
      setBannerDetectedRatio({ src: srcAtLoad, ratio: clamped });
    }
    const commit = () => setBannerLoadedSrc(srcAtLoad);
    if (typeof img?.decode === 'function') {
      img.decode().then(commit, commit);
    } else {
      commit();
    }
  };
  const [statusDraft, setStatusDraft] = useState({
    statusTone: 'online',
    statusText: '',
    statusSticker: '',
    statusAutoReplyEnabled: false,
    statusAutoReplyText: '',
  });

  const statusStickerUrl = getStatusStickerUrl(profile.statusSticker);

  const openStatusSheet = () => {
    if (!isAdmin) return;
    haptic('light');
    const initial = {
      statusTone: normalizeStatusTone(profile.statusTone),
      statusText: profile.statusText || L('在线营业中', 'Online & Available'),
      statusSticker: normalizeStatusSticker(profile.statusSticker),
      statusAutoReplyEnabled: Boolean(adminConfig?.pmBot?.statusAutoReplyEnabled),
      statusAutoReplyText:
        adminConfig?.pmBot?.statusAutoReplyText ||
        L('正在忙碌中，看到消息后会第一时间回复你～', 'Currently busy — I will reply as soon as I see your message!'),
    };
    setStatusInitial(initial);
    setStatusDraft(initial);
    setStatusSheetOpen(true);
  };

  const applyStatusPreset = (preset) => {
    haptic('light');
    const nextText = isEn ? preset.statusTextEn || preset.statusText : preset.statusText;
    const nextReply = isEn
      ? preset.statusAutoReplyTextEn || preset.statusAutoReplyText
      : preset.statusAutoReplyText;
    setStatusDraft((prev) => ({
      ...prev,
      statusTone: preset.statusTone,
      statusText: nextText,
      statusSticker: preset.statusSticker,
      statusAutoReplyEnabled: preset.statusAutoReplyEnabled,
      ...(preset.statusAutoReplyEnabled && nextReply ? { statusAutoReplyText: nextReply } : {}),
    }));
  };

  const handleSaveStatus = async () => {
    try {
      setStatusSaving(true);
      // Only send temporary scene auto-reply fields when modified; permanent Settings auto-reply is never touched.
      const body = {
        statusTone: statusDraft.statusTone,
        statusText: statusDraft.statusText,
        statusSticker: statusDraft.statusSticker,
      };
      if (!statusInitial || statusDraft.statusAutoReplyEnabled !== statusInitial.statusAutoReplyEnabled) {
        body.statusAutoReplyEnabled = statusDraft.statusAutoReplyEnabled;
      }
      if (
        statusDraft.statusAutoReplyEnabled &&
        (!statusInitial ||
          statusDraft.statusAutoReplyText !== statusInitial.statusAutoReplyText ||
          !adminConfig?.pmBot?.statusAutoReplyText)
      ) {
        body.statusAutoReplyText = statusDraft.statusAutoReplyText;
      }
      const res = await apiRequest('/api/admin/status', {
        method: 'POST',
        body,
      });
      onStatusUpdated?.(res);
      setStatusSheetOpen(false);
      haptic('success');
      onToast(
        statusDraft.statusAutoReplyEnabled
          ? L(
              `已切换状态「${statusDraft.statusText || '忙碌'}」并开启临时回执`,
              `Status set to "${statusDraft.statusText || 'Busy'}" with temp auto-reply on`
            )
          : L(
              `已更新状态「${statusDraft.statusText || '在线'}」`,
              `Status updated to "${statusDraft.statusText || 'Online'}"`
            )
      );
    } catch (err) {
      onToast(err.message);
    } finally {
      setStatusSaving(false);
    }
  };

  const resolvedShareUrl =
    String(config.shareUrl || '').trim() ||
    (typeof window !== 'undefined' ? `${window.location.origin}/` : '');
  const shareLinkKind = /^https:\/\/t\.me\//i.test(resolvedShareUrl) ? 'app' : 'web';
  const posterShareUrl = buildSourceLink(resolvedShareUrl, 'poster', shareLinkKind);
  const copyShareUrl = buildSourceLink(resolvedShareUrl, 'link', shareLinkKind);
  const tgPlatform = String(getTelegramWebApp()?.platform || '').toLowerCase();
  const inMobileTelegramWebView =
    tgPlatform === 'ios' || tgPlatform === 'android' || tgPlatform === 'android_x';

  const openShareSheet = async () => {
    haptic('light');
    setShareOpen(true);
    setPosterLoading(true);
    setPosterError('');
    setPosterData(null);
    try {
      const { canSharePosterFile, generateSharePoster } = await import('../lib/sharePoster.js');
      const generated = await generateSharePoster({
        displayName: String(profile.displayName || '').trim() || cardTitle,
        handle: rawHandle && rawHandle !== '@your_bot' ? rawHandle : '',
        tagline: displayTagline || '',
        tags: parsedTags.slice(0, 6),
        avatarSrc: ownerAvatarSrc,
        shareUrl: posterShareUrl,
        lang,
      });
      setPosterData({
        ...generated,
        canNativeShare: canSharePosterFile(generated.blob),
      });
    } catch (err) {
      setPosterError(err?.message || L('生成名片海报失败，请稍后重试', 'Failed to generate poster, please retry'));
    } finally {
      setPosterLoading(false);
    }
  };

  const handleNativeSharePoster = async () => {
    if (!posterData?.blob) return;
    try {
      haptic('medium');
      const file = new File([posterData.blob], 'rosepanel-card.png', { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: String(profile.displayName || cardTitle || 'RosePanel'),
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        onToast(
          L(
            '当前环境不支持系统分享，可长按图片保存或复制链接',
            'System share unavailable — long-press the image to save or copy the link'
          )
        );
      }
    }
  };

  const handleDownloadPoster = () => {
    if (!posterData?.dataUrl) return;
    haptic('light');
    const a = document.createElement('a');
    a.href = posterData.dataUrl;
    a.download = `${(String(profile.displayName || 'rosepanel').trim() || 'rosepanel').replace(/[^\w\u4e00-\u9fa5-]+/g, '_')}-card.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast(L('已开始保存名片海报', 'Downloading card poster'));
  };

  const publicMonthlyVisits =
    config?.visitStats && typeof config.visitStats.thisMonth === 'number'
      ? config.visitStats.thisMonth
      : null;

  const showPoweredBy = !isAdmin && profile.showPoweredBy !== false;
  const musicConfig = config?.music || {};
  const displayMusicTitle = localizeDefaultField('musicTitle', musicConfig.title || '最近在听', lang);
  const musicTracks =
    musicConfig.enabled !== false && Array.isArray(musicConfig.tracks) ? musicConfig.tracks : [];
  const visibleMusicTracks = musicExpanded ? musicTracks : musicTracks.slice(0, 3);

  const turntableEnabled = isTurntableWidgetEnabled(petConfig?.widget);
  const showProfilePet =
    isPetCompanionEnabled(petConfig?.widget, petConfig?.species) &&
    Array.isArray(petConfig?.tabs) &&
    petConfig.tabs.includes('profile');
  const showProfileTurntable = turntableEnabled && Boolean(player?.playableTracks?.length > 0);
  const showProfilePetCard = showProfilePet || showProfileTurntable;

  const renderProfilePetCard = () =>
    showProfilePetCard ? (
      <PetTurntableCard
        variant="full"
        tabId="profile"
        arrivedFromTab={petMigration?.fromTab || ''}
        arrivalSeq={petMigration?.seq || 0}
        daylightPos={daylightPos}
        petSpecies={showProfilePet ? petConfig.species : 'off'}
        petWidget={petConfig.widget}
        petGreeting={petConfig.greeting}
        player={player}
        onSendTrackDm={onSendTrackDm}
        sendingTrackId={sendingTrackId}
      />
    ) : null;

  const renderMusicCard = () => {
    if (musicTracks.length === 0) return null;
    return (
      <div className="card music-card">
        <div className="card-header" style={{ marginBottom: 8 }}>
          <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Music2 size={15} color="var(--accent)" />
            {displayMusicTitle}
          </span>
          <span className="pill rose" style={{ fontSize: 11, padding: '2px 8px' }}>
            {L(`${musicTracks.length} 首`, `${musicTracks.length} ${musicTracks.length === 1 ? 'track' : 'tracks'}`)}
          </span>
        </div>

        <div className="music-track-list">
          {visibleMusicTracks.map((track, idx) => {
            const durText = formatTrackDuration(track.duration);
            const metaText = [track.performer, durText].filter(Boolean).join(' · ');
            const isSending = sendingTrackId === track.id;
            const dmOnlyReason = player?.dmOnlyMap?.[track.id] || '';
            const canStream = Boolean(turntableEnabled && track.streamUrl && player && !dmOnlyReason);
            const isActiveTrack = Boolean(canStream && player.currentTrackId === track.id);
            const isThisPlaying = isActiveTrack && player.isPlaying;
            const isThisLoading = isActiveTrack && player.isLoading;
            const dmOnlyTitle =
              dmOnlyReason === 'too_large'
                ? L(
                    '该曲目超过 20MB（Telegram 接口上限），点此直发私聊听无损原音质',
                    'Track exceeds 20MB (Telegram API limit) — tap to receive original lossless audio in DM'
                  )
                : dmOnlyReason
                  ? L(
                      '该音频格式需在 Telegram 原生播放器收听，点此直发私聊',
                      'Format requires Telegram native player — tap to send to DM'
                    )
                  : L(
                      '发到机器人私聊（支持锁屏与原音质后台播放）',
                      'Send to Bot DM (lossless & background playback)'
                    );
            return (
              <div className={`music-track-row ${isThisPlaying ? 'is-playing' : ''}`} key={track.id}>
                <span className="music-track-index" aria-hidden="true">
                  {isThisPlaying ? '♪' : idx + 1}
                </span>
                <div className="music-track-info">
                  <div className="music-track-title">{track.title}</div>
                  {metaText && <div className="music-track-meta">{metaText}</div>}
                </div>
                <div className="music-track-actions">
                  {track.sourceUrl && (
                    <button
                      type="button"
                      className="music-source-btn"
                      title={
                        track.sourceTitle
                          ? L(`原帖：${track.sourceTitle}`, `Source: ${track.sourceTitle}`)
                          : L('查看频道原帖', 'Open source post')
                      }
                      aria-label={
                        track.sourceTitle
                          ? L(`查看 ${track.sourceTitle} 原帖`, `Open ${track.sourceTitle} post`)
                          : L('查看频道原帖', 'Open source post')
                      }
                      onClick={() => {
                        haptic('light');
                        openExternalUrl(track.sourceUrl);
                      }}
                    >
                      <ExternalLink size={13} />
                    </button>
                  )}
                  {canStream ? (
                    <>
                      <button
                        type="button"
                        className={`btn btn-sm music-play-btn ${isThisPlaying ? 'btn-primary' : 'btn-soft'}`}
                        onClick={() => player.selectTrack(track)}
                      >
                        {isThisLoading ? (
                          <>
                            <RefreshCw size={12} className="spin" /> {L('缓冲', 'Load')}
                          </>
                        ) : isThisPlaying ? (
                          <>
                            <Pause size={12} /> {L('暂停', 'Pause')}
                          </>
                        ) : (
                          <>
                            <Play size={12} /> {L('试听', 'Play')}
                          </>
                        )}
                      </button>
                      {onSendTrackDm && (
                        <button
                          type="button"
                          className="music-source-btn"
                          title={L(
                            '发到机器人私聊（支持锁屏与原音质后台播放）',
                            'Send to Bot DM (lossless & background playback)'
                          )}
                          aria-label={L(`将 ${track.title} 发到私聊收听`, `Send ${track.title} to DM`)}
                          disabled={Boolean(sendingTrackId)}
                          onClick={() => onSendTrackDm(track)}
                        >
                          {isSending ? <RefreshCw size={12} className="spin" /> : <Send size={12} />}
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-soft btn-sm music-play-btn"
                      title={dmOnlyTitle}
                      disabled={Boolean(sendingTrackId)}
                      onClick={() => onSendTrackDm?.(track)}
                    >
                      {isSending ? (
                        <>
                          <RefreshCw size={12} className="spin" /> {L('发送中', 'Sending')}
                        </>
                      ) : (
                        <>
                          <Headphones size={12} /> {dmOnlyReason ? L('私聊听', 'DM') : L('听这首', 'Listen')}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {musicTracks.length > 3 && (
          <button
            type="button"
            className="music-expand-btn"
            onClick={() => {
              haptic('light');
              setMusicExpanded((v) => !v);
            }}
          >
            {musicExpanded
              ? L('收起歌单', 'Collapse')
              : L(`展开全部 ${musicTracks.length} 首`, `Show all ${musicTracks.length} tracks`)}
            <ChevronDown
              size={13}
              style={{
                transform: musicExpanded ? 'rotate(180deg)' : 'none',
                transition: 'transform 0.16s ease',
              }}
            />
          </button>
        )}
      </div>
    );
  };

  const renderAdminStatusStrip = () => {
    if (!isAdmin) return null;
    return (
      <div className="admin-todo-bar" aria-label={L('站长待办概览', 'Owner quick stats')}>
        <button
          type="button"
          className={`admin-todo-item ${awaitingReplyCount > 0 ? 'accent' : ''}`}
          onClick={() => onNavigate('visitors', { filter: awaitingReplyCount > 0 ? 'awaiting' : 'all' })}
        >
          <span className="admin-todo-num">{awaitingReplyCount}</span>
          <span className="admin-todo-label">{L('待回复', 'Awaiting')}</span>
        </button>
        <button
          type="button"
          className={`admin-todo-item ${pendingReviewCount > 0 ? 'alert' : ''}`}
          onClick={() => onNavigate('visitors', { filter: pendingReviewCount > 0 ? 'pending' : 'all' })}
        >
          <span className="admin-todo-num">{pendingReviewCount}</span>
          <span className="admin-todo-label">{L('待审核', 'Review')}</span>
        </button>
        <button
          type="button"
          className="admin-todo-item"
          onClick={() => onNavigate('visitors', { openBlockedLogs: true })}
        >
          <span className="admin-todo-num">{blockedToday || 0}</span>
          <span className="admin-todo-label">{L('今日拦截', 'Blocked')}</span>
        </button>
      </div>
    );
  };

  const renderStatusSheet = () =>
    isAdmin &&
    statusSheetOpen && (
      <div className="sheet-backdrop" onClick={() => setStatusSheetOpen(false)}>
        <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-handle" />
          <div className="sheet-header">
            <div className="sheet-title">{L('切换状态与场景预设', 'Status & Scene Presets')}</div>
            <button type="button" className="icon-btn" onClick={() => setStatusSheetOpen(false)}>
              <X size={16} />
            </button>
          </div>

          <div className="field-label" style={{ marginBottom: 6 }}>
            {L('快捷场景（一键联动状态灯与自动回复）', 'Quick Scenes (updates status & temp auto-reply together)')}
          </div>
          <div className="status-scene-grid">
            {STATUS_SCENE_PRESETS.map((preset) => {
              const active =
                statusDraft.statusTone === preset.statusTone &&
                (statusDraft.statusText.trim() === preset.statusText ||
                  statusDraft.statusText.trim() === preset.statusTextEn);
              const presetIcon = getStatusStickerUrl(preset.statusSticker);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`status-scene-card ${active ? 'selected' : ''}`}
                  onClick={() => applyStatusPreset(preset)}
                >
                  <div className="status-scene-head">
                    {presetIcon ? (
                      <img src={presetIcon} alt="" className="status-sticker-icon" />
                    ) : (
                      <span
                        className={`dot ${
                          preset.statusTone === 'busy'
                            ? 'amber'
                            : preset.statusTone === 'away'
                              ? 'red'
                              : 'green'
                        }`}
                        style={{
                          color:
                            preset.statusTone === 'busy'
                              ? 'var(--amber)'
                              : preset.statusTone === 'away'
                                ? 'var(--red)'
                                : 'var(--green)',
                        }}
                      />
                    )}
                    <span className="status-scene-label">{isEn ? preset.labelEn : preset.label}</span>
                  </div>
                  <div className="status-scene-hint">{isEn ? preset.hintEn : preset.hint}</div>
                </button>
              );
            })}
          </div>

          <div className="field" style={{ marginTop: 12 }}>
            <label className="field-label">{L('自定义状态文案', 'Custom Status Text')}</label>
            <input
              className="input"
              maxLength={48}
              value={statusDraft.statusText}
              onChange={(e) => setStatusDraft((prev) => ({ ...prev, statusText: e.target.value }))}
              placeholder={L('例如：写代码中 / 度假中 / 听歌摸鱼', 'e.g. Coding / On Vacation / Listening to music')}
            />
          </div>

          <div className="field">
            <label className="field-label">{L('状态色阶', 'Status Indicator')}</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {STATUS_TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pill ${statusDraft.statusTone === opt.id ? opt.dotClass : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    haptic('light');
                    setStatusDraft((prev) => ({ ...prev, statusTone: opt.id }));
                  }}
                >
                  <span className="dot" />
                  {isEn ? opt.labelEn : opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field-label">
              {L('状态动态小表情（内置动图，非 TG 会员也能挂）', 'Animated Status Sticker (built-in, no Premium needed)')}
            </label>
            <div className="status-sticker-strip">
              <button
                type="button"
                className={`status-sticker-opt ${!statusDraft.statusSticker ? 'selected' : ''}`}
                onClick={() => {
                  haptic('light');
                  setStatusDraft((prev) => ({ ...prev, statusSticker: '' }));
                }}
              >
                <span className="dot" style={{ color: 'var(--accent)' }} />
                <span>{L('圆点', 'Dot')}</span>
              </button>
              {STATUS_STICKERS.map((st) => {
                const stLabel = isEn ? st.labelEn : st.label;
                return (
                  <button
                    key={st.id}
                    type="button"
                    className={`status-sticker-opt ${statusDraft.statusSticker === st.id ? 'selected' : ''}`}
                    title={stLabel}
                    onClick={() => {
                      haptic('light');
                      setStatusDraft((prev) => ({ ...prev, statusSticker: st.id }));
                    }}
                  >
                    <img src={getStatusStickerUrl(st.id)} alt={stLabel} className="status-sticker-icon lg" />
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="list-row"
            style={{ marginTop: 4, paddingTop: 10, borderTop: '1px solid var(--border)' }}
          >
            <div className="row-main">
              <div className="row-title" style={{ fontSize: 13 }}>
                {L('开启状态临时自动回复', 'Temporary Scene Auto-Reply')}
              </div>
              <div className="row-desc wrap">
                {L(
                  '仅在当前状态生效并优先于设置里的常驻自动回复，切回「正常营业」时自动关闭并恢复原设置',
                  'Overrides permanent auto-reply while active; turns off automatically when switching back to Available'
                )}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={statusDraft.statusAutoReplyEnabled}
              className={`switch ${statusDraft.statusAutoReplyEnabled ? 'on' : ''}`}
              onClick={() =>
                setStatusDraft((prev) => ({
                  ...prev,
                  statusAutoReplyEnabled: !prev.statusAutoReplyEnabled,
                }))
              }
            >
              <span className="switch-knob" />
            </button>
          </div>

          {statusDraft.statusAutoReplyEnabled && (
            <div className="field" style={{ marginTop: 8, marginBottom: 4 }}>
              <label className="field-label">{L('临时自动回复话术', 'Temporary Auto-Reply Message')}</label>
              <textarea
                className="textarea"
                rows={2}
                value={statusDraft.statusAutoReplyText}
                onChange={(e) =>
                  setStatusDraft((prev) => ({ ...prev, statusAutoReplyText: e.target.value }))
                }
                placeholder={L(
                  '例如：正在专心写代码，看到消息后会尽快回复你～',
                  'e.g. Deep in code right now — I will reply as soon as I see your message!'
                )}
              />
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary btn-block"
            style={{ marginTop: 12 }}
            disabled={statusSaving}
            onClick={handleSaveStatus}
          >
            <Check size={15} /> {statusSaving ? L('保存中…', 'Saving…') : L('保存状态', 'Save Status')}
          </button>
        </div>
      </div>
    );

  const renderVisitCounter = () =>
    publicMonthlyVisits !== null && (
      <div className="card-visit-counter">
        👀 {L(`本月访客 ${publicMonthlyVisits} 人`, `${publicMonthlyVisits} visitors this month`)}
      </div>
    );

  const renderPoweredBy = () =>
    showPoweredBy && (
      <div className="card-powered-by">
        <button
          type="button"
          className="card-powered-by-btn"
          onClick={() => {
            haptic('light');
            setShowGetSame(true);
          }}
        >
          <span>{BRAND_SIGNATURE}</span>
          <span aria-hidden="true">·</span>
          <span className="card-powered-by-cta">{L('想要同款？', 'Want one?')}</span>
        </button>
      </div>
    );

  const renderGetSameModal = () =>
    showGetSame && (
      <Suspense fallback={null}>
        <GetSameCardModal onClose={() => setShowGetSame(false)} onToast={onToast} />
      </Suspense>
    );

  const renderShareSheet = () =>
    shareOpen && (
      <div className="sheet-backdrop" onClick={() => setShareOpen(false)}>
        <div className="sheet-panel share-poster-sheet" onClick={(e) => e.stopPropagation()}>
          <div className="sheet-handle" />
          <div className="sheet-header">
            <div className="sheet-title">{L('分享个人名片', 'Share Personal Card')}</div>
            <button type="button" className="icon-btn" onClick={() => setShareOpen(false)}>
              <X size={16} />
            </button>
          </div>

          <div className="share-sheet-layout">
            <div className="share-poster-stage">
              {posterLoading ? (
                <div className="share-poster-placeholder">
                  <RefreshCw size={22} className="spin" color="var(--accent)" />
                  <span>{L('正在绘制高清名片海报…', 'Generating HD card poster…')}</span>
                </div>
              ) : posterError ? (
                <div className="share-poster-placeholder">
                  <span style={{ color: 'var(--red)' }}>⚠️ {posterError}</span>
                  <button type="button" className="btn btn-soft btn-sm" onClick={openShareSheet}>
                    {L('重试', 'Retry')}
                  </button>
                </div>
              ) : posterData?.dataUrl ? (
                <img
                  className="share-poster-img"
                  src={posterData.dataUrl}
                  alt={L(`${profile.displayName || cardTitle} 名片海报`, `${profile.displayName || cardTitle} card poster`)}
                />
              ) : null}
            </div>

            <div className="share-sheet-side">
              {posterData?.dataUrl && inMobileTelegramWebView && (
                <div className="share-poster-tip">
                  💡 {L('长按海报图片即可保存到手机相册', 'Long-press the poster image to save to Photos')}
                </div>
              )}

              <div className="share-poster-actions">
                {posterData?.canNativeShare && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleNativeSharePoster}>
                    <Share2 size={14} /> {L('系统分享', 'Share')}
                  </button>
                )}
                {posterData?.dataUrl && !inMobileTelegramWebView && (
                  <button
                    type="button"
                    className={`btn btn-sm ${posterData?.canNativeShare ? 'btn-soft' : 'btn-primary'}`}
                    onClick={handleDownloadPoster}
                  >
                    <Download size={14} /> {L('保存图片', 'Save PNG')}
                  </button>
                )}
                {copyShareUrl && (
                  <button
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => handleCopy(copyShareUrl, L('名片链接', 'card link'))}
                  >
                    <Link2 size={14} /> {L('复制名片链接', 'Copy Link')}
                  </button>
                )}
              </div>

              {isAdmin && (
                <div
                  style={{
                    marginTop: 14,
                    paddingTop: 12,
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <button
                    type="button"
                    className="update-collapse-head"
                    aria-expanded={showPromoLinks}
                    onClick={() => {
                      haptic('light');
                      setShowPromoLinks((v) => !v);
                    }}
                  >
                    <span className="update-collapse-title">
                      <Link2 size={14} color="var(--accent)" style={{ flexShrink: 0 }} />
                      <span>{L('把名片放出去 · 免费号简介文案', 'Put Your Card Out · Free-Account Guide')}</span>
                      <span className="update-collapse-badge">{L('仅站长可见', 'Owner only')}</span>
                    </span>
                    {showPromoLinks ? (
                      <ChevronDown size={15} style={{ flexShrink: 0 }} />
                    ) : (
                      <ChevronRight size={15} style={{ flexShrink: 0 }} />
                    )}
                  </button>
                  {showPromoLinks && (
                    <div className="update-fork-body" style={{ marginTop: 8 }}>
                      <LaunchGuideCard
                        bot={bot}
                        copyShareUrl={copyShareUrl}
                        onToast={onToast}
                        compact
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );

  const openBotPm = async () => {
    const rawBot = String(bot?.username || '').replace(/^@/, '').trim();
    const cleanHandle = String(profile.handle || '').replace(/^@/, '').trim();
    const uname = rawBot || (cleanHandle && cleanHandle !== 'your_bot' && /bot$/i.test(cleanHandle) ? cleanHandle : '');
    const launchSource = getLaunchSource();
    const pmDeepLink = uname
      ? launchSource
        ? buildSourceLink(`https://t.me/${uname}`, launchSource, 'bot')
        : `https://t.me/${uname}?start=pm`
      : '';
    haptic('medium');

    // Inside Telegram Mini App:
    // - From a group without source attribution: deep-link straight to `?start=pm` and close WebApp
    // - Otherwise (private chat or referral `src_*` launch): notify backend `/api/chat/start` with `source`
    //   so attribution is saved before collapsing or opening the bot DM.
    if (getTelegramInitData()) {
      const fromGroupOrDirect = isOpenedFromGroup();
      if (fromGroupOrDirect && !launchSource) {
        if (pmDeepLink) {
          openExternalUrl(pmDeepLink);
          closeMiniApp();
        } else {
          onToast(L('请直接私聊机器人发送消息', 'Please message the bot directly in Telegram'));
        }
        return;
      }
      try {
        setOpeningPm(true);
        const res = await apiRequest('/api/chat/start', {
          method: 'POST',
          ...(launchSource ? { body: { source: launchSource } } : {}),
        });
        if (res?.needsDeepLink && pmDeepLink) {
          openExternalUrl(pmDeepLink);
        } else if (fromGroupOrDirect && uname) {
          // Opened via Direct Link (e.g. poster QR): jump straight into the bot chat without duplicating /start
          openExternalUrl(`https://t.me/${uname}`);
        }
        closeMiniApp();
      } catch {
        if (pmDeepLink) {
          openExternalUrl(pmDeepLink);
          closeMiniApp();
        } else {
          onToast(
            L(
              '请点击右上角关闭面板，直接在下方聊天框打字发消息',
              'Close this panel and type directly in the bot chat below'
            )
          );
        }
      } finally {
        setOpeningPm(false);
      }
      return;
    }

    if (uname) {
      openExternalUrl(launchSource ? buildSourceLink(`https://t.me/${uname}`, launchSource, 'bot') : `https://t.me/${uname}`);
    } else {
      onToast(L('直接在机器人私聊窗口打字发消息即可联系', 'Type directly in the bot chat to send a message'));
    }
  };

  // --- Mode B: Community Group Check-in Ticket Stub ---
  if (enableCheckin && checkin) {
    const lvl = checkin.level;
    const emblemVariant =
      lvl.current.level >= 7 ? 'crown' : lvl.current.level <= 2 ? 'petal' : 'bottle';

    return (
      <>
        <div className="ticket-layout">
          <div className="ticket-col-primary">
            <div className="ticket-card">
          <div className="ticket-left">
            <div>
              <div className="ticket-user-row">
                <Avatar userId={checkin.userId} name={checkin.displayName} />
                <div style={{ minWidth: 0 }}>
                  <div className="ticket-name">{checkin.displayName}</div>
                  <div className="ticket-handle">
                    {checkin.username ? `@${checkin.username}` : `UID ${checkin.userId}`}
                  </div>
                </div>
              </div>

              <div className="ticket-big-stat">
                <div>
                  <div className="stub-label">{L('连续签到', 'Streak')}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', marginTop: 2 }}>
                    <span className="ticket-big-num">{checkin.streak}</span>
                    <span className="ticket-big-unit">{L('天', 'd')}</span>
                  </div>
                </div>

                <button
                  className={`btn btn-sm ${checkin.checkedInToday ? 'btn-soft' : 'btn-primary'}`}
                  disabled={checkin.checkedInToday || checkinLoading}
                  onClick={() => {
                    haptic('medium');
                    onCheckin();
                  }}
                >
                  {checkin.checkedInToday ? (
                    <>
                      <Check size={14} /> {L('已签', 'Done')}
                    </>
                  ) : checkinLoading ? (
                    L('签到中…', 'Checking…')
                  ) : (
                    <>
                      <Sparkles size={14} /> {L('立即签到', 'Check In')}
                    </>
                  )}
                </button>
              </div>

              <div className="ticket-caption">
                {L(
                  `累计打卡 ${checkin.totalDays} 天 · 最长连签 ${checkin.bestStreak} 天`,
                  `Total ${checkin.totalDays}d · Best ${checkin.bestStreak}d`
                )}
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12,
                  marginBottom: 6,
                }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  {lvl.next
                    ? L(
                        `距 Lv.${lvl.next.level} ${localizeLevelTitle(lvl.next, lang)}`,
                        `Next: Lv.${lvl.next.level} ${localizeLevelTitle(lvl.next, lang)}`
                      )
                    : L('已达满级巅峰', 'Max Level Reached')}
                </span>
                <span style={{ fontWeight: 700 }}>
                  {lvl.next ? `${checkin.points} / ${lvl.next.minXp}` : `${checkin.points}`}
                </span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${lvl.progressPct}%` }} />
              </div>

              <button
                type="button"
                onClick={() => setShowLevels(true)}
                style={{
                  marginTop: 10,
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <span>{L('全部等级与规则', 'Levels & Rules')}</span>
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          <div className="ticket-right">
            <div className="stub-label">{L('等级', 'LEVEL')}</div>
            <StubEmblem variant={emblemVariant} size={58} />
            <div className="stub-rank">
              Lv.{lvl.current.level}
              <br />
              {localizeLevelTitle(lvl.current, lang)}
            </div>
            <div className="stub-sub">
              {displayCurrency} {checkin.points}
              <br />
              {L('徽章', 'Badges')} {checkin.unlockedBadgeCount}/{checkin.totalBadgeCount}
            </div>
          </div>
        </div>

        {/* 7-Day Streak Card */}
        <div className="card">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={15} color="var(--accent)" /> {L('近 7 日打卡足迹', 'Last 7 Days')}
            </span>
            <span className="pill rose">
              +{community.dailyMinPoints}~{community.dailyMaxPoints} {displayCurrency}/{L('日', 'day')}
            </span>
          </div>
          <div className="week-strip">
            {(checkin.recent7Days || []).map((d) => (
              <div
                key={d.date}
                className={`week-day ${d.checked ? 'checked' : ''} ${d.isToday ? 'today' : ''}`}
              >
                <span>{d.isToday ? L('今天', 'Today') : d.label}</span>
                {d.checked ? <Check size={14} /> : <span style={{ opacity: 0.4 }}>·</span>}
              </div>
            ))}
          </div>
        </div>
          </div>

          <div className="ticket-col-secondary">
        {/* Badges Wall (customizable visibility via community.showBadges) */}
        {community.showBadges !== false && (() => {
          const badgeList = (checkin.badges || []).map((b) => localizeBadge(b, lang));
          const selectedBadge = badgeList.find((item) => item.id === selectedBadgeId) || null;
          return (
            <div className="card">
              <div className="card-header">
                <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Award size={15} color="var(--accent)" /> {L('成就徽章墙', 'Achievements')}
                </span>
                <span className="stub-label">
                  {L(
                    `已点亮 ${checkin.unlockedBadgeCount} / ${checkin.totalBadgeCount}`,
                    `${checkin.unlockedBadgeCount} / ${checkin.totalBadgeCount}`
                  )}
                </span>
              </div>
              <div className="badge-grid">
                {badgeList.map((b) => {
                  const pct = Number.isFinite(Number(b.progressPct)) ? Number(b.progressPct) : b.unlocked ? 100 : 0;
                  const active = selectedBadgeId === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`badge-tile ${b.unlocked ? 'unlocked' : 'locked'} ${active ? 'selected' : ''}`}
                      aria-pressed={active}
                      onClick={() => {
                        haptic('light');
                        setSelectedBadgeId((cur) => (cur === b.id ? '' : b.id));
                      }}
                    >
                      <div className="badge-medallion">
                        <AchievementBadgeIcon id={b.id} unlocked={b.unlocked} size={42} />
                      </div>
                      <div className="badge-name">{b.name}</div>
                      <div className="badge-sub">
                        {b.progressText || (b.unlocked ? L('已点亮', 'Unlocked') : L('未解锁', 'Locked'))}
                      </div>
                      <div className="badge-mini-track" aria-hidden="true">
                        <div className="badge-mini-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedBadge && (
                <div className="badge-detail-strip" role="status">
                  <AchievementBadgeIcon id={selectedBadge.id} unlocked={selectedBadge.unlocked} size={48} />
                  <div className="badge-detail-body">
                    <div className="badge-detail-head">
                      <span className="badge-detail-title">{selectedBadge.name}</span>
                      <span className={`pill ${selectedBadge.unlocked ? 'rose' : ''}`} style={{ fontSize: 10.5, padding: '1px 7px' }}>
                        {selectedBadge.unlocked
                          ? L('已点亮', 'Unlocked')
                          : selectedBadge.progressText || L('进行中', 'In Progress')}
                      </span>
                    </div>
                    <div className="badge-detail-desc">{selectedBadge.desc}</div>
                    <div className="badge-detail-track">
                      <div
                        className="badge-detail-fill"
                        style={{
                          width: `${Number.isFinite(Number(selectedBadge.progressPct)) ? Number(selectedBadge.progressPct) : selectedBadge.unlocked ? 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={L('收起徽章详情', 'Close badge detail')}
                    onClick={() => setSelectedBadgeId('')}
                    style={{ width: 26, height: 26 }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* Points Ledger */}
        <div className="card">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
            }}
          >
            <span className="card-title">{L(`${displayCurrency}明细`, `${displayCurrency} History`)}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-muted)' }}>
              {showLogs ? L('收起', 'Hide') : L(`最近 ${checkin.logs?.length || 0} 条`, `Recent ${checkin.logs?.length || 0}`)}
              <ChevronRight size={14} style={{ transform: showLogs ? 'rotate(90deg)' : 'none', transition: '0.15s' }} />
            </span>
          </button>

          {showLogs && (
            <div style={{ marginTop: 12 }}>
              {checkin.logs?.length ? (
                checkin.logs.map((log, idx) => (
                  <div className="list-row" key={`${log.at}-${idx}`}>
                    <div className="row-main">
                      <div className="row-title" style={{ fontSize: 13 }}>
                        {localizeCheckinLogReason(log.reason, lang)}
                      </div>
                      <div className="row-desc">
                        {log.date} · {L('余额', 'Balance')} {log.balance}
                      </div>
                    </div>
                    <span className="pill rose">+{log.delta}</span>
                  </div>
                ))
              ) : (
                <div className="empty-state" style={{ padding: '14px 0' }}>
                  {L(
                    `暂无明细，点击上方「立即签到」领取今日第一笔${displayCurrency}吧 🌸`,
                    `No entries yet — tap Check In above to earn your first ${displayCurrency} 🌸`
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact Owner Card */}
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Avatar src={ownerAvatarSrc} name={cardTitle} size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{cardTitle}</div>
            <div className="row-desc">{displayTagline}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button type="button" className="btn btn-soft btn-sm" onClick={openShareSheet}>
              <Share2 size={13} /> {L('分享', 'Share')}
            </button>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => onNavigate('sites')}>
              {L('小站', 'Sites')}
            </button>
          </div>
        </div>

        {showCommentSignature && (
          <CommentSignatureCard
            comment={effectiveComment}
            avatarSrc={ownerAvatarSrc}
            fallbackName={cardTitle}
            isAdmin={isAdmin}
            onEdit={() => setCommentSheetOpen(true)}
            onReplyPm={openBotPm}
            onToast={onToast}
          />
        )}

        {renderMusicCard()}
          </div>
          {(isAdmin || showProfilePetCard) && (
            <div className="ticket-col-admin">
              {renderAdminStatusStrip()}
              {renderProfilePetCard()}
            </div>
          )}
        </div>
        {renderVisitCounter()}
        {renderPoweredBy()}
        {renderShareSheet()}
        {renderGetSameModal()}
        {isAdmin && (
          <CommentSignatureSheet
            open={commentSheetOpen}
            initialComment={adminConfig?.ui?.comment ?? effectiveComment}
            avatarSrc={ownerAvatarSrc}
            fallbackName={cardTitle}
            onClose={() => setCommentSheetOpen(false)}
            onSaved={onStatusUpdated}
            onToast={onToast}
          />
        )}

        {/* Levels Sheet */}
        {showLevels && (
          <div className="sheet-backdrop" onClick={() => setShowLevels(false)}>
            <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
              <div className="sheet-handle" />
              <div className="sheet-header">
                <div className="sheet-title">{L('等级成长体系', 'Level Progression')}</div>
                <button className="icon-btn" onClick={() => setShowLevels(false)}>
                  <X size={16} />
                </button>
              </div>
              <div className="card" style={{ marginBottom: 0 }}>
                {levels.map((item) => {
                  const isCurrent = item.level === lvl.current.level;
                  return (
                    <div className="list-row" key={item.level}>
                      <div className="row-main">
                        <div className="row-title">
                          <span>Lv.{item.level} {localizeLevelTitle(item, lang)}</span>
                          {isCurrent && <span className="pill rose">{L('当前等级', 'Current')}</span>}
                        </div>
                        <div className="row-desc">
                          {L(`达到 ${item.minXp} ${displayCurrency} 解锁`, `Unlocks at ${item.minXp} ${displayCurrency}`)}
                        </div>
                      </div>
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: '50%',
                          background: item.color,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // --- Mode A: Clean Personal Card Ticket Stub (Default for @Rose202_bot) ---
  const hasSecondaryCards = Boolean(
    (profile.socials?.length || 0) > 0 ||
      musicTracks.length > 0 ||
      showProfilePetCard ||
      etiquetteLines.length > 0
  );

  const renderEtiquetteCard = () =>
    etiquetteLines.length > 0 ? (
      <div className="card">
        <div className="card-header" style={{ marginBottom: 10 }}>
          <span className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <HeartHandshake size={15} color="var(--accent)" />
            {displayNoteTitle}
          </span>
        </div>

        <div className="etiquette-list">
          {etiquetteLines.map((line, i) => (
            <div className="etiquette-item" key={i}>
              <span className="etiquette-num">{i + 1}</span>
              <span>{line}</span>
            </div>
          ))}
        </div>
      </div>
    ) : null;

  const renderBannerLightbox = () =>
    bannerLightboxOpen &&
    showBanner &&
    typeof document !== 'undefined' &&
    document.body
      ? createPortal(
          <div
            className="lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={L('签名横幅大图预览', 'Banner image preview')}
            onClick={() => setBannerLightboxOpen(false)}
          >
            <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="lightbox-close"
                aria-label={L('关闭预览', 'Close preview')}
                onClick={() => setBannerLightboxOpen(false)}
              >
                <X size={18} />
              </button>
              <img src={bannerSrc} alt="" referrerPolicy="no-referrer" />
            </div>
          </div>,
          document.body
        )
      : null;

  const bannerMetaLine = [
    String(profile.badgeTitle || '').trim(),
    String(profile.joinedText || '').trim(),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <div className={`ticket-layout ${hasSecondaryCards ? '' : 'single-col'}`}>
        <div className="ticket-col-primary">
      <div className={`ticket-card ${showBanner ? 'has-banner' : ''}`}>
        {showBanner && (
          <div className="ticket-banner-wrap">
            <button
              type="button"
              className={`ticket-banner-frame ${bannerReady ? 'is-ready' : ''}`}
              style={{ aspectRatio: String(effectiveBannerRatio) }}
              onClick={() => {
                haptic('light');
                setBannerLightboxOpen(true);
              }}
              aria-label={L('点击查看签名横幅原图', 'Tap to view full banner image')}
            >
              <img
                ref={bannerImgRef}
                key={bannerSrc}
                src={bannerSrc}
                alt=""
                className="ticket-banner-img"
                style={{ objectPosition: `${bannerFx}% ${bannerFy}%` }}
                referrerPolicy="no-referrer"
                decoding="async"
                fetchPriority="high"
                onLoad={handleBannerLoad}
                onError={() => setBannerFailedSrc(bannerSrc)}
              />
            </button>
          </div>
        )}
        <div className="ticket-left">
          <div>
            <div className="ticket-user-row">
              <Avatar src={ownerAvatarSrc} name={cardTitle} size={showBanner ? 'lg' : undefined} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="ticket-name">{cardTitle}</div>
                {showBanner && bannerMetaLine && (
                  <div className="ticket-handle">{bannerMetaLine}</div>
                )}
              </div>
              {showBanner && (
                <div
                  className={`ticket-header-emblem ${!profile.emblem?.type || profile.emblem.type === 'builtin' ? 'is-builtin' : ''}`}
                >
                  <TicketEmblem emblem={profile.emblem} size={46} />
                </div>
              )}
            </div>

            <div style={{ marginTop: showBanner ? 10 : 12 }}>
              {isAdmin ? (
                <button
                  type="button"
                  className={`pill ${statusToneClass} status-pill-btn`}
                  title={L('点击快捷切换状态与场景预设', 'Tap to switch status & scene presets')}
                  onClick={openStatusSheet}
                >
                  {statusStickerUrl ? (
                    <img src={statusStickerUrl} alt="" className="status-sticker-icon" />
                  ) : (
                    <span className="dot" />
                  )}
                  <span>{displayStatusText || L('在线', 'Online')}</span>
                  <ChevronDown size={11} style={{ opacity: 0.7 }} />
                </button>
              ) : (
                <span className={`pill ${statusToneClass}`}>
                  {statusStickerUrl ? (
                    <img src={statusStickerUrl} alt="" className="status-sticker-icon" />
                  ) : (
                    <span className="dot" />
                  )}
                  <span>{displayStatusText || L('在线', 'Online')}</span>
                </span>
              )}
            </div>

            <div className="ticket-caption" style={{ marginTop: 10 }}>
              {displayTagline}
            </div>

            {parsedTags.length > 0 && (
              <div className="tag-cloud" style={{ marginTop: 10 }}>
                {parsedTags.map((tag, i) => (
                  <span key={`${tag}-${i}`} className="pill rose" style={{ fontSize: 11, padding: '3px 9px' }}>
                    # {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="ticket-actions-row">
            <button className="btn btn-primary btn-sm" disabled={openingPm} onClick={openBotPm}>
              <MessageCircle size={14} /> {openingPm ? L('正在打开对话…', 'Opening…') : L('发私信', 'Message')}
            </button>
            {rawHandle && rawHandle !== '@your_bot' && (
              <button
                className="btn btn-soft btn-sm"
                onClick={() => handleCopy(rawHandle, L('账号', 'handle'))}
              >
                <Copy size={13} /> {L('复制账号', 'Copy ID')}
              </button>
            )}
            <button type="button" className="btn btn-soft btn-sm" onClick={openShareSheet}>
              <Share2 size={13} /> {L('分享名片', 'Share')}
            </button>
          </div>

          {!isAdmin && bot?.pmVerificationRequired && (
            <div className="pm-verify-hint">
              🛡️ {L('首次私聊需 3 秒简单人机验证', 'Quick 3-sec verification on first message')}
            </div>
          )}
        </div>

        {!showBanner && (
          <div className="ticket-right">
            {String(displayOwnerTag || '').trim() && (
              <div className="stub-label">{String(displayOwnerTag).trim()}</div>
            )}
            <TicketEmblem emblem={profile.emblem} size={64} />
            {String(profile.badgeTitle || '').trim() && (
              <div className="stub-rank">{String(profile.badgeTitle).trim()}</div>
            )}
            {String(profile.joinedText || '').trim() && (
              <div className="stub-sub">{String(profile.joinedText).trim()}</div>
            )}
          </div>
        )}
      </div>

      {showCommentSignature && (
        <CommentSignatureCard
          comment={effectiveComment}
          avatarSrc={ownerAvatarSrc}
          fallbackName={cardTitle}
          isAdmin={isAdmin}
          onEdit={() => setCommentSheetOpen(true)}
          onReplyPm={openBotPm}
          onToast={onToast}
        />
      )}

      {profile.notice && (
        <div
          className="card"
          style={{
            background: 'var(--accent-soft)',
            borderColor: 'transparent',
            padding: '12px 14px',
            fontSize: 13,
            color: 'var(--accent)',
            lineHeight: 1.55,
          }}
        >
          🌸 {profile.notice}
        </div>
      )}
        </div>

      {hasSecondaryCards && (
        <div className="ticket-col-secondary">
      {/* Social Links Card */}
      {profile.socials?.length > 0 && (
        <div className="card">
          <div className="card-header">
            <span className="card-title">{L('联系与社交', 'Links & Social')}</span>
          </div>
          {profile.socials.map((item, idx) => (
            <div
              className="list-row"
              key={item.id || idx}
              style={{ cursor: item.url ? 'pointer' : 'default' }}
              onClick={() => {
                if (item.url) openExternalUrl(item.url);
                else handleCopy(item.value, item.label);
              }}
            >
              <div className="row-main">
                <div className="row-title" style={{ fontSize: 14 }}>
                  {item.label}
                </div>
                <div className="row-desc">{item.value}</div>
              </div>
              {item.url ? (
                <ExternalLink size={15} color="var(--accent)" />
              ) : (
                <Copy size={15} color="var(--text-muted)" />
              )}
            </div>
          ))}
        </div>
      )}

      {/* Music Playlist Card (Auto-hidden when empty or disabled) */}
      {renderMusicCard()}

      {/* Place Vinyl Turntable / Pet directly under Playlist so it's visible above the fold; fall back to Etiquette when absent */}
      {showProfilePetCard ? renderProfilePetCard() : renderEtiquetteCard()}
        </div>
      )}

      {/* Admin-only protection status strip + Etiquette (tucked cleanly below the fold when Turntable occupies the right slot) */}
      {(isAdmin || (showProfilePetCard && etiquetteLines.length > 0)) && (
        <div className="ticket-col-admin">
          {renderAdminStatusStrip()}
          {showProfilePetCard ? renderEtiquetteCard() : null}
        </div>
      )}
      </div>

      {renderVisitCounter()}
      {renderPoweredBy()}
      {renderStatusSheet()}
      {isAdmin && (
        <CommentSignatureSheet
          open={commentSheetOpen}
          initialComment={adminConfig?.ui?.comment ?? effectiveComment}
          avatarSrc={ownerAvatarSrc}
          fallbackName={cardTitle}
          onClose={() => setCommentSheetOpen(false)}
          onSaved={onStatusUpdated}
          onToast={onToast}
        />
      )}
      {renderShareSheet()}
      {renderGetSameModal()}
      {renderBannerLightbox()}
    </>
  );
}

export default React.memo(TicketTab);
