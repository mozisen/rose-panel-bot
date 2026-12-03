import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Heart, MessageCircle, Pencil, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { haptic } from '../lib/telegram.js';

export const DEFAULT_COMMENT_DRAFT = {
  enabled: false,
  name: '',
  replyName: '',
  meta: '3小时前 日本',
  replyMeta: '',
  showAuthorTag: false,
  top: { text: '你在学术界对我毫无威胁', likes: 530 },
  reply: { text: '但在教育界能让我身败名裂', likes: 596 },
};

export const COMMENT_PRESETS = [
  {
    id: 'academic',
    label: '学术界 / 教育界',
    labelEn: 'Academic vs. Education',
    topText: '你在学术界对我毫无威胁',
    topTextEn: 'You pose zero threat to me in academia',
    replyText: '但在教育界能让我身败名裂',
    replyTextEn: 'Yet you could ruin my reputation in education',
    topLikes: 530,
    replyLikes: 596,
  },
  {
    id: 'not_trying',
    label: '我不卷 / 没实力',
    labelEn: 'Zero Grind',
    topText: '我其实根本不卷',
    topTextEn: "I honestly don't even try to grind",
    replyText: '主要是也没那个实力卷',
    replyTextEn: "Mostly because I don't have the stamina anyway",
    topLikes: 418,
    replyLikes: 820,
  },
  {
    id: 'slow_reply',
    label: '不是不回 / 在组织语言',
    labelEn: 'Drafting Reply',
    topText: '不是故意不回消息',
    topTextEn: "Not ignoring your message on purpose",
    replyText: '是在认真组织怎么显得我很有礼貌',
    replyTextEn: 'Just carefully drafting how to sound polite',
    topLikes: 312,
    replyLikes: 645,
  },
  {
    id: 'early_sleep',
    label: '早睡 / 明天开始',
    labelEn: 'Early Sleep',
    topText: '今晚十一点前一定睡觉',
    topTextEn: 'Definitely sleeping before 11 PM tonight',
    replyText: '刚才那条不算，明天开始',
    replyTextEn: 'Forget that, starting tomorrow for real',
    topLikes: 289,
    replyLikes: 999,
  },
  {
    id: 'dm_direct',
    label: '私聊别问在吗',
    labelEn: 'No "Hi" Only',
    topText: '初次私聊请直接说事，不用只发在吗',
    topTextEn: 'Skip just saying "hi", tell me what is up directly',
    replyText: '除非你下一句是「请你喝奶茶」',
    replyTextEn: 'Unless your next line is "boba is on me"',
    topLikes: 520,
    replyLikes: 1314,
  },
  {
    id: 'aloof',
    label: '表面高冷 / 实际秒回',
    labelEn: 'Aloof vs. Instant',
    topText: '平时比较高冷，一般不怎么看手机',
    topTextEn: 'Pretty aloof, rarely check my phone',
    replyText: '其实手机一直握在手里',
    replyTextEn: 'Actually holding my phone right now',
    topLikes: 266,
    replyLikes: 778,
  },
];

function fnv1aHash(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function formatCommentLikes(count, isEn = false) {
  const n = Math.max(0, Math.trunc(Number(count) || 0));
  if (isEn) {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(n);
  }
  if (n >= 10000) {
    return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  }
  return String(n);
}

function readLocalLikeState(storageKey) {
  if (typeof window === 'undefined') return { top: false, reply: false };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { top: false, reply: false };
    const parsed = JSON.parse(raw);
    return { top: Boolean(parsed?.top), reply: Boolean(parsed?.reply) };
  } catch {
    return { top: false, reply: false };
  }
}

function writeLocalLikeState(storageKey, state) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({ top: Boolean(state.top), reply: Boolean(state.reply) }));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function CommentAvatar({ src, name, small = false }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initial = String(name || 'R').trim().charAt(0).toUpperCase() || 'R';
  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        className={`comment-sig-avatar ${small ? 'is-sm' : ''}`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className={`comment-sig-avatar comment-sig-avatar-fallback ${small ? 'is-sm' : ''}`} aria-hidden="true">
      {initial}
    </span>
  );
}

export function CommentSignatureCard({
  comment,
  avatarSrc = '',
  fallbackName = 'RosePanel',
  isAdmin = false,
  previewOnly = false,
  onEdit,
  onReplyPm,
  onToast,
}) {
  const { isEn, L } = useI18n();
  const topText = String(comment?.top?.text || '').trim();
  const replyText = String(comment?.reply?.text || '').trim();

  const contentHash = useMemo(() => fnv1aHash(`${topText}|${replyText}`), [topText, replyText]);
  const storageKey = `rose_comment_likes_v1:${contentHash}`;

  const [liked, setLiked] = useState(() => (previewOnly ? { top: false, reply: false } : readLocalLikeState(storageKey)));
  const [popSlot, setPopSlot] = useState('');
  const [replyPromptTarget, setReplyPromptTarget] = useState('');

  useEffect(() => {
    if (previewOnly) return;
    setLiked(readLocalLikeState(storageKey));
    setReplyPromptTarget('');
  }, [storageKey, previewOnly]);

  useEffect(() => {
    if (!popSlot) return undefined;
    const timer = window.setTimeout(() => setPopSlot(''), 340);
    return () => window.clearTimeout(timer);
  }, [popSlot]);

  if (!topText && !replyText) return null;

  const topAuthor = String(comment?.name || '').trim() || String(fallbackName || 'RosePanel').trim();
  const replyAuthor = String(comment?.replyName || '').trim() || topAuthor;
  const topMeta = String(comment?.meta ?? '').trim();
  const replyMeta = String(comment?.replyMeta ?? '').trim() || topMeta;
  const showAuthorTag = Boolean(comment?.showAuthorTag);

  const topLikesBase = Math.max(0, Math.trunc(Number(comment?.top?.likes) || 0));
  const replyLikesBase = Math.max(0, Math.trunc(Number(comment?.reply?.likes) || 0));

  const handleToggleLike = (slot) => {
    if (previewOnly) return;
    haptic('light');
    const nextVal = !liked[slot];
    const next = { ...liked, [slot]: nextVal };
    setLiked(next);
    writeLocalLikeState(storageKey, next);
    if (nextVal) setPopSlot(slot);
  };

  const handleTapReply = (authorName) => {
    if (previewOnly) return;
    haptic('light');
    if (!onReplyPm) {
      onToast?.(L('作者已开启「仅互关可回复」🙃', 'Author enabled "mutuals only" replies 🙃'));
      return;
    }
    setReplyPromptTarget((cur) => (cur === authorName ? '' : authorName));
  };

  const renderRow = ({ slot, small, author, text, meta, baseLikes, authorTag }) => {
    const isLiked = Boolean(liked[slot]);
    const displayCount = baseLikes + (isLiked ? 1 : 0);
    return (
      <div className={`comment-sig-row ${small ? 'is-reply' : ''}`}>
        <CommentAvatar src={avatarSrc} name={author} small={small} />
        <div className="comment-sig-main">
          <div className="comment-sig-author-row">
            <span className="comment-sig-author">{author}</span>
            {authorTag && <span className="comment-sig-author-tag">{L('作者', 'Author')}</span>}
          </div>
          <div className="comment-sig-body">{text}</div>
          <div className="comment-sig-footer">
            <div className="comment-sig-meta">
              {meta && <span>{meta}</span>}
              <button
                type="button"
                className="comment-sig-reply-btn"
                onClick={() => handleTapReply(author)}
              >
                {L('回复', 'Reply')}
              </button>
            </div>
            <button
              type="button"
              className={`comment-sig-like-btn ${isLiked ? 'is-liked' : ''} ${popSlot === slot ? 'is-popping' : ''}`}
              aria-pressed={isLiked}
              aria-label={isLiked ? L('取消点赞', 'Unlike') : L('点赞', 'Like')}
              onClick={() => handleToggleLike(slot)}
            >
              <Heart
                size={14}
                strokeWidth={1.75}
                fill={isLiked ? 'currentColor' : 'none'}
              />
              <span className="comment-sig-like-count">{formatCommentLikes(displayCount, isEn)}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={`comment-sig-card ${previewOnly ? 'is-preview' : ''}`}>
      {isAdmin && !previewOnly && typeof onEdit === 'function' && (
        <button
          type="button"
          className="comment-sig-edit-btn"
          title={L('快捷修改上面和下面的神评签名', 'Quick edit comment signature')}
          aria-label={L('编辑神评签名', 'Edit comment signature')}
          onClick={() => {
            haptic('light');
            onEdit();
          }}
        >
          <Pencil size={13} />
        </button>
      )}

      {topText &&
        renderRow({
          slot: 'top',
          small: false,
          author: topAuthor,
          text: topText,
          meta: topMeta,
          baseLikes: topLikesBase,
          authorTag: false,
        })}

      {replyText &&
        renderRow({
          slot: 'reply',
          small: Boolean(topText),
          author: replyAuthor,
          text: replyText,
          meta: replyMeta,
          baseLikes: replyLikesBase,
          authorTag: showAuthorTag,
        })}

      {replyPromptTarget && !previewOnly && (
        <div className="comment-sig-reply-bar">
          <span className="comment-sig-reply-prompt">
            {L(`回复 @${replyPromptTarget}：想接梗？去私信聊`, `Reply to @${replyPromptTarget}: continue in DM`)}
          </span>
          <div className="comment-sig-reply-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ padding: '4px 10px', fontSize: 11.5 }}
              onClick={() => {
                setReplyPromptTarget('');
                onReplyPm?.();
              }}
            >
              <MessageCircle size={12} /> {L('发私信', 'DM')}
            </button>
            <button
              type="button"
              className="comment-sig-reply-close"
              aria-label={L('关闭回复条', 'Close reply bar')}
              onClick={() => setReplyPromptTarget('')}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CommentSignatureSheet({
  open,
  initialComment,
  avatarSrc = '',
  fallbackName = 'RosePanel',
  onClose,
  onSaved,
  onToast,
}) {
  const { isEn, L } = useI18n();
  const [draft, setDraft] = useState(DEFAULT_COMMENT_DRAFT);
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const initialRef = useRef(initialComment);
  initialRef.current = initialComment;

  useEffect(() => {
    if (!open) return;
    const src =
      initialRef.current && typeof initialRef.current === 'object' ? initialRef.current : DEFAULT_COMMENT_DRAFT;
    setDraft({
      enabled: Boolean(src.enabled),
      name: String(src.name || ''),
      replyName: String(src.replyName || ''),
      meta: src.meta !== undefined ? String(src.meta) : DEFAULT_COMMENT_DRAFT.meta,
      replyMeta: String(src.replyMeta || ''),
      showAuthorTag: Boolean(src.showAuthorTag),
      top: {
        text: src.top?.text !== undefined ? String(src.top.text) : DEFAULT_COMMENT_DRAFT.top.text,
        likes: Number.isFinite(Number(src.top?.likes)) ? Math.trunc(Number(src.top.likes)) : DEFAULT_COMMENT_DRAFT.top.likes,
      },
      reply: {
        text: src.reply?.text !== undefined ? String(src.reply.text) : DEFAULT_COMMENT_DRAFT.reply.text,
        likes: Number.isFinite(Number(src.reply?.likes)) ? Math.trunc(Number(src.reply.likes)) : DEFAULT_COMMENT_DRAFT.reply.likes,
      },
    });
    setShowMore(false);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined' || !document.body) return null;

  const applyPreset = (preset) => {
    haptic('light');
    setDraft((prev) => ({
      ...prev,
      top: {
        text: isEn ? preset.topTextEn : preset.topText,
        likes: preset.topLikes,
      },
      reply: {
        text: isEn ? preset.replyTextEn : preset.replyText,
        likes: preset.replyLikes,
      },
    }));
  };

  const handleSave = async (nextEnabled = true) => {
    const topText = String(draft.top?.text || '').trim();
    const replyText = String(draft.reply?.text || '').trim();
    if (nextEnabled && !topText && !replyText) {
      onToast?.(L('请至少填写上面或下面一句内容', 'Please enter at least one comment line'));
      return;
    }
    try {
      setSaving(true);
      const res = await apiRequest('/api/admin/comment', {
        method: 'POST',
        body: {
          enabled: nextEnabled,
          name: draft.name,
          replyName: draft.replyName,
          meta: draft.meta,
          replyMeta: draft.replyMeta,
          showAuthorTag: Boolean(draft.showAuthorTag),
          top: {
            text: draft.top?.text || '',
            likes: Number(draft.top?.likes) || 0,
          },
          reply: {
            text: draft.reply?.text || '',
            likes: Number(draft.reply?.likes) || 0,
          },
        },
      });
      haptic('success');
      onSaved?.(res);
      onToast?.(
        nextEnabled
          ? L('已更新名片神评签名', 'Comment signature updated')
          : L('已暂时隐藏神评签名', 'Comment signature hidden')
      );
      onClose?.();
    } catch (err) {
      onToast?.(err?.message || L('保存失败，请稍后重试', 'Save failed'));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="sheet-backdrop" onClick={() => !saving && onClose?.()}>
      <div className="sheet-panel comment-sig-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div className="sheet-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={16} color="var(--accent)" />
            <span>{L('编辑神评楼中楼签名', 'Edit Comment-Reply Signature')}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label={L('关闭', 'Close')}
            onClick={() => !saving && onClose?.()}
          >
            <X size={16} />
          </button>
        </div>

        {/* Real-time card preview */}
        <div style={{ marginBottom: 12 }}>
          <CommentSignatureCard
            comment={draft}
            avatarSrc={avatarSrc}
            fallbackName={fallbackName}
            previewOnly
          />
        </div>

        {/* One-tap funny presets */}
        <div className="field-label" style={{ marginBottom: 6 }}>
          {L('一键套用神评梗', 'Quick Presets')}
        </div>
        <div className="comment-preset-row">
          {COMMENT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="pill comment-preset-chip"
              onClick={() => applyPreset(preset)}
            >
              {isEn ? preset.labelEn : preset.label}
            </button>
          ))}
        </div>

        {/* Main 2 inputs: Top & Reply */}
        <div className="field" style={{ marginTop: 12, marginBottom: 10 }}>
          <label className="field-label">{L('上面那句（主评）', 'Top Comment')}</label>
          <input
            className="input"
            maxLength={120}
            value={draft.top?.text || ''}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                top: { ...(prev.top || {}), text: e.target.value },
              }))
            }
            placeholder={L('例如：你在学术界对我毫无威胁', 'e.g. You pose zero threat to me in academia')}
          />
        </div>

        <div className="field" style={{ marginBottom: 10 }}>
          <label className="field-label">{L('下面那句（楼中楼回复 · 留空则只显示一条）', 'Nested Reply (optional)')}</label>
          <input
            className="input"
            maxLength={120}
            value={draft.reply?.text || ''}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                reply: { ...(prev.reply || {}), text: e.target.value },
              }))
            }
            placeholder={L('例如：但在教育界能让我身败名裂', 'e.g. Yet you could ruin me in education')}
          />
        </div>

        {/* Collapsible More Details */}
        <div className="comment-more-box">
          <button
            type="button"
            className="update-collapse-head"
            aria-expanded={showMore}
            onClick={() => {
              haptic('light');
              setShowMore((v) => !v);
            }}
          >
            <span className="update-collapse-title" style={{ fontSize: 12.5 }}>
              <span>{L('更多细节（昵称 · 时间属地 · 点赞数）', 'More (Name · Location · Likes)')}</span>
            </span>
            {showMore ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>

          {showMore && (
            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                <div>
                  <label className="field-label">{L('主评昵称（留空用名片名）', 'Top Name (opt)')}</label>
                  <input
                    className="input"
                    maxLength={32}
                    value={draft.name || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder={fallbackName}
                  />
                </div>
                <div>
                  <label className="field-label">{L('回复昵称（留空同上）', 'Reply Name (opt)')}</label>
                  <input
                    className="input"
                    maxLength={32}
                    value={draft.replyName || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, replyName: e.target.value }))}
                    placeholder={draft.name || fallbackName}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                <div>
                  <label className="field-label">{L('时间与 IP 属地', 'Time & Location')}</label>
                  <input
                    className="input"
                    maxLength={28}
                    value={draft.meta ?? ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, meta: e.target.value }))}
                    placeholder={L('3小时前 日本', '3h ago · Tokyo')}
                  />
                </div>
                <div>
                  <label className="field-label">{L('回复时间属地（留空同上）', 'Reply Meta (opt)')}</label>
                  <input
                    className="input"
                    maxLength={28}
                    value={draft.replyMeta || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, replyMeta: e.target.value }))}
                    placeholder={draft.meta || L('3小时前 日本', '3h ago · Tokyo')}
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
                    value={draft.top?.likes ?? 0}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        top: { ...(prev.top || {}), likes: Math.max(0, Math.trunc(Number(e.target.value) || 0)) },
                      }))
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
                    value={draft.reply?.likes ?? 0}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        reply: { ...(prev.reply || {}), likes: Math.max(0, Math.trunc(Number(e.target.value) || 0)) },
                      }))
                    }
                  />
                </div>
              </div>

              <label className="toggle-row" style={{ marginBottom: 0, cursor: 'pointer' }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                    {L('在楼中楼回复昵称旁显示「作者」小标签', 'Show "Author" pill on nested reply')}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(draft.showAuthorTag)}
                  onChange={(e) => setDraft((prev) => ({ ...prev, showAuthorTag: e.target.checked }))}
                />
              </label>
            </div>
          )}
        </div>

        <div className="comment-sheet-actions">
          {Boolean(initialComment?.enabled) && (
            <button
              type="button"
              className="btn btn-soft"
              disabled={saving}
              onClick={() => handleSave(false)}
            >
              {L('暂时隐藏', 'Hide')}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={saving}
            onClick={() => handleSave(true)}
          >
            {saving ? L('保存中…', 'Saving…') : L('保存并展示', 'Save & Show')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
