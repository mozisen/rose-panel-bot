import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Gauge,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { haptic, openExternalUrl } from '../lib/telegram.js';

function formatAmount(value, unit = 'USD') {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '--';
  }
  const n = Number(value);
  if (unit === 'JPY') {
    return `${unit} ${Math.round(n).toLocaleString('en-US')}`;
  }
  if (unit === 'credits') {
    const rounded = Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en-US') : Number(n.toFixed(2)).toString();
    return `${rounded} credits`;
  }
  const formatted = Math.abs(n) >= 1000
    ? n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : n.toFixed(2).replace(/\.?0+$/, '') || '0';
  return `${unit} ${formatted}`;
}

function formatRelativeTime(iso, L) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return L('刚刚更新', 'Just now');
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return L(`${diffMin} 分钟前`, `${diffMin}m ago`);
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return L(`${diffHour} 小时前`, `${diffHour}h ago`);
  const diffDay = Math.floor(diffHour / 24);
  return L(`${diffDay} 天前`, `${diffDay}d ago`);
}

function resolveMeterTone(pct, status) {
  if (status === 'error') return 'error';
  if (pct !== null && pct !== undefined && Number.isFinite(Number(pct))) {
    const p = Number(pct);
    if (p <= 15) return 'danger';
    if (p <= 35) return 'warn';
    return 'good';
  }
  if (status === 'danger') return 'danger';
  if (status === 'low') return 'warn';
  return 'good';
}

/**
 * Segmented battery-style meter with exact fractional (half-cell) fill:
 * e.g. segments=10, pct=55 -> 5 full glowing cells + cell #6 filled 50% + 4 empty cells.
 */
export function SegmentedQuotaBar({ pct, segments = 10, status = 'ok', compact = false }) {
  if (pct === null || pct === undefined || !Number.isFinite(Number(pct))) {
    return null;
  }
  const count = segments === 20 ? 20 : 10;
  const clamped = Math.min(Math.max(Number(pct), 0), 100);
  const step = 100 / count;
  const tone = resolveMeterTone(clamped, status);

  return (
    <div
      className={`quota-meter-grid ${count === 20 ? 'is-20' : 'is-10'} ${compact ? 'is-compact' : ''} tone-${tone}`}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {Array.from({ length: count }).map((_, idx) => {
        const cellStart = idx * step;
        const rawRatio = (clamped - cellStart) / step;
        const fillPct = Math.min(Math.max(rawRatio, 0), 1) * 100;
        const isLit = fillPct > 0.5;
        return (
          <span className={`quota-cell ${isLit ? 'is-lit' : ''}`} key={idx}>
            {isLit && (
              <span
                className="quota-cell-fill"
                style={{ width: `${Math.round(fillPct * 10) / 10}%` }}
              />
            )}
          </span>
        );
      })}
    </div>
  );
}

export default function QuotaCard({
  quotaHint,
  mode = 'collapsible', // 'collapsible' | 'expanded'
  onOpenSettings,
  onToast,
}) {
  const { L } = useI18n();
  const segments = Number(quotaHint?.barSegments) === 20 ? 20 : 10;
  const title = quotaHint?.title || L('API 额度', 'API Quota');
  const [expanded, setExpanded] = useState(
    mode === 'expanded' ? true : quotaHint?.defaultCollapsed === false
  );
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const loadedOnceRef = useRef(false);

  const fetchQuota = useCallback(
    async (force = false) => {
      try {
        setLoading(true);
        setErrorMsg('');
        const res = await apiRequest(`/api/admin/quota${force ? '?force=1' : ''}`);
        setSnapshot(res);
        loadedOnceRef.current = true;
        if (force) {
          onToast?.(L('已刷新 API 额度', 'API quota refreshed'));
        }
      } catch (err) {
        const msg = err?.message || L('加载 API 额度失败', 'Failed to load API quota');
        setErrorMsg(msg);
        if (force) onToast?.(msg);
      } finally {
        setLoading(false);
      }
    },
    [L, onToast]
  );

  // Lazy-load ONLY when card is actually expanded (zero extra requests on collapsed boot!)
  useEffect(() => {
    if ((mode === 'expanded' || expanded) && !loadedOnceRef.current && !loading) {
      fetchQuota(false);
    }
  }, [mode, expanded, loading, fetchQuota]);

  const items = snapshot?.items || [];
  const summary = snapshot?.summary || {
    totalCount: quotaHint?.itemCount || 0,
    lowCount: 0,
    errorCount: 0,
  };

  // Pick a primary item with percentage for compact collapsed preview strip
  const previewItem = useMemo(
    () => items.find((it) => it.pct !== null && it.pct !== undefined) || items[0] || null,
    [items]
  );

  const handleToggleExpand = () => {
    haptic('light');
    setExpanded((prev) => !prev);
  };

  const renderItemsBody = () => {
    if (loading && items.length === 0) {
      return (
        <div className="quota-loading-row">
          <RefreshCw size={14} className="spin" />
          <span>{L('正在拉取 API 额度…', 'Fetching API quotas…')}</span>
        </div>
      );
    }

    if (errorMsg && items.length === 0) {
      return (
        <div className="quota-empty-row">
          <AlertTriangle size={15} color="var(--amber)" />
          <span>{errorMsg}</span>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => fetchQuota(true)}
            disabled={loading}
          >
            {L('重试', 'Retry')}
          </button>
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="quota-empty-row">
          <span>{L('尚未添加 API 额度条目', 'No API quota items configured yet')}</span>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => onOpenSettings?.('sites')}
          >
            <Settings size={13} /> {L('去添加', 'Configure')}
          </button>
        </div>
      );
    }

    return (
      <div className="quota-items-list">
        {items.map((item) => {
          const hasPct = item.pct !== null && item.pct !== undefined && Number.isFinite(Number(item.pct));
          const tone = resolveMeterTone(item.pct, item.status);
          const pctLabel = hasPct ? `${Number(item.pct).toFixed(item.pct % 1 === 0 ? 0 : 1)}%` : null;
          const timeText = formatRelativeTime(item.fetchedAt, L);
          const hasSubBalances = Array.isArray(item.subBalances) && item.subBalances.length > 1;

          return (
            <div className={`quota-item-box tone-${tone}`} key={item.id}>
              <div className="quota-item-top">
                <div className="quota-item-title-wrap">
                  <span className="quota-item-name">{item.name}</span>
                  {item.sourceNote && (
                    <span className={`quota-source-pill ${item.stale ? 'is-stale' : ''}`}>
                      {item.sourceNote}
                    </span>
                  )}
                  {item.stale && (
                    <span className="quota-source-pill is-stale">
                      {L('已过期', 'Stale')}
                    </span>
                  )}
                </div>

                <div className="quota-item-right">
                  {pctLabel && <span className={`quota-pct-badge tone-${tone}`}>{pctLabel}</span>}
                  {item.linkUrl && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 26, height: 26 }}
                      title={L('前往控制台查看', 'Open console')}
                      onClick={() => openExternalUrl(item.linkUrl)}
                    >
                      <ExternalLink size={12} />
                    </button>
                  )}
                </div>
              </div>

              {hasPct && (
                <SegmentedQuotaBar pct={item.pct} segments={segments} status={item.status} />
              )}

              <div className="quota-item-meta">
                {item.status === 'error' && item.remaining === null ? (
                  <span className="quota-err-text">
                    <AlertTriangle size={12} /> {item.error || L('查询失败', 'Fetch failed')}
                  </span>
                ) : (
                  <div className="quota-amount-line">
                    <span className="quota-amount-main">
                      {item.remaining !== null
                        ? formatAmount(item.remaining, item.unit)
                        : L('不限额 / 未知', 'Unlimited / N/A')}
                    </span>
                    {item.total !== null && item.total > 0 && (
                      <span className="quota-amount-total">
                        / {formatAmount(item.total, item.unit)}
                      </span>
                    )}
                    {hasSubBalances && (
                      <span className="quota-sub-balances">
                        {item.subBalances.map((sb, i) => (
                          <span className="quota-sub-pill" key={`${sb.unit}-${i}`}>
                            {formatAmount(sb.remaining, sb.unit)}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                )}

                {timeText && (
                  <span className="quota-time-tag">
                    {item.stale ? L(`上次成功 ${timeText}`, `Last OK ${timeText}`) : timeText}
                  </span>
                )}
              </div>

              {item.stale && item.error && (
                <div className="quota-stale-warn">
                  <AlertTriangle size={11} /> {item.error}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  if (mode === 'expanded') {
    return (
      <div className="card quota-card is-expanded-panel">
        <div className="quota-card-header">
          <div className="quota-header-left">
            <Gauge size={16} color="var(--accent)" />
            <span className="quota-header-title">{title}</span>
            <span className="pill">{L(`${summary.totalCount} 项`, `${summary.totalCount} items`)}</span>
            {summary.lowCount > 0 && (
              <span className="pill amber">
                {L(`${summary.lowCount} 项偏低`, `${summary.lowCount} low`)}
              </span>
            )}
          </div>
          <div className="quota-header-actions">
            <button
              type="button"
              className="icon-btn"
              title={L('立即刷新', 'Refresh now')}
              disabled={loading}
              onClick={() => fetchQuota(true)}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => onOpenSettings?.('sites')}
            >
              <Settings size={13} /> {L('管理', 'Manage')}
            </button>
          </div>
        </div>
        {renderItemsBody()}
      </div>
    );
  }

  return (
    <div className={`card quota-card ${expanded ? 'is-open' : 'is-collapsed'}`}>
      <div
        className="quota-collapse-trigger"
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={handleToggleExpand}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleToggleExpand();
          }
        }}
      >
        <div className="quota-trigger-main">
          <div className="quota-header-left">
            <Gauge size={15} color="var(--accent)" />
            <span className="quota-header-title">{title}</span>
            <span className="quota-count-chip">
              {L(`${summary.totalCount} 项`, `${summary.totalCount}`)}
            </span>
            {summary.lowCount > 0 && (
              <span className="pill amber" style={{ padding: '1px 7px', fontSize: 10 }}>
                {L(`${summary.lowCount} 项偏低`, `${summary.lowCount} low`)}
              </span>
            )}
          </div>

          {!expanded && previewItem && previewItem.pct !== null ? (
            <div className="quota-compact-preview">
              <span className="quota-compact-name">{previewItem.name}</span>
              <SegmentedQuotaBar
                pct={previewItem.pct}
                segments={segments}
                status={previewItem.status}
                compact
              />
              <span className={`quota-pct-badge is-sm tone-${resolveMeterTone(previewItem.pct, previewItem.status)}`}>
                {Number(previewItem.pct).toFixed(previewItem.pct % 1 === 0 ? 0 : 1)}%
              </span>
            </div>
          ) : !expanded ? (
            <div className="quota-compact-hint">
              {L('仅站长可见 · 点开查看实时余量', 'Owner only · Tap to view balances')}
            </div>
          ) : null}
        </div>

        <div className="quota-header-actions" onClick={(e) => e.stopPropagation()}>
          {expanded && (
            <>
              <button
                type="button"
                className="icon-btn"
                title={L('立即刷新', 'Refresh')}
                disabled={loading}
                onClick={() => fetchQuota(true)}
              >
                <RefreshCw size={13} className={loading ? 'spin' : ''} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={L('管理额度条目', 'Manage quota items')}
                onClick={() => onOpenSettings?.('sites')}
              >
                <Settings size={13} />
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={expanded ? L('收起', 'Collapse') : L('展开', 'Expand')}
            onClick={handleToggleExpand}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {expanded && <div className="quota-collapse-body">{renderItemsBody()}</div>}
    </div>
  );
}
