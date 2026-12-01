import React, { useMemo, useState } from 'react';
import { Copy, ExternalLink, Eye, EyeOff, Gauge, Globe, Lock, Plus, Search, X } from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { localizeDefaultField } from '../lib/language.js';
import { copyText, haptic, openExternalUrl } from '../lib/telegram.js';
import QuotaCard from './QuotaCard.jsx';

const ALL_CAT = '__all__';

export default function SitesTab({
  sites = [],
  quotaHint = null,
  isAdmin,
  onOpenSettings,
  onSitesUpdated,
  onToast,
}) {
  const { lang, L } = useI18n();
  const [selectedCat, setSelectedCat] = useState(ALL_CAT);
  const [visFilter, setVisFilter] = useState('all'); // all | public | private (admin only)
  const [search, setSearch] = useState('');
  const [togglingId, setTogglingId] = useState('');
  const [subView, setSubView] = useState('sites'); // 'sites' | 'quota' (when placement === 'sites_segment')

  const showQuota = Boolean(isAdmin && quotaHint?.enabled && quotaHint?.placement !== 'off');
  const isSegmentMode = showQuota && quotaHint?.placement === 'sites_segment';
  const effectiveSubView = isSegmentMode ? subView : 'sites';

  const counts = useMemo(() => {
    const priv = sites.filter((s) => s.visibility === 'private').length;
    return { total: sites.length, public: sites.length - priv, private: priv };
  }, [sites]);

  const categories = useMemo(() => {
    const cats = new Set();
    sites.forEach((s) => {
      if (isAdmin && visFilter === 'public' && s.visibility === 'private') return;
      if (isAdmin && visFilter === 'private' && s.visibility !== 'private') return;
      if (s.category) cats.add(s.category);
    });
    return [ALL_CAT, ...Array.from(cats)];
  }, [sites, isAdmin, visFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sites.filter((s) => {
      const isPriv = s.visibility === 'private';
      if (isAdmin) {
        if (visFilter === 'public' && isPriv) return false;
        if (visFilter === 'private' && !isPriv) return false;
      } else if (isPriv) {
        return false;
      }
      if (selectedCat !== ALL_CAT && s.category !== selectedCat) return false;
      if (q) {
        const displayName = localizeDefaultField('siteName', s.name, lang);
        const displayDesc = localizeDefaultField('siteDescription', s.description, lang);
        const displayCat = localizeDefaultField('siteCategory', s.category, lang);
        const displayBadge = localizeDefaultField('siteBadge', s.badge, lang);
        const hay = `${s.name} ${displayName} ${s.description} ${displayDesc} ${s.url} ${s.category} ${displayCat} ${s.badge} ${displayBadge}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sites, isAdmin, visFilter, selectedCat, search, lang]);

  const hostnameOf = (url) => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  };

  const handleToggleVisibility = async (site) => {
    try {
      setTogglingId(site.id);
      haptic('light');
      const nextVis = site.visibility === 'private' ? 'public' : 'private';
      const res = await apiRequest('/api/admin/sites/toggle', {
        method: 'POST',
        body: { id: site.id, visibility: nextVis },
      });
      onSitesUpdated?.(res);
      const shownName = localizeDefaultField('siteName', site.name, lang);
      onToast(
        nextVis === 'private'
          ? L(`🔒「${shownName}」已隐藏（仅你可见）`, `🔒 "${shownName}" is now private (only visible to you)`)
          : L(`🌐「${shownName}」已设为公开可见`, `🌐 "${shownName}" is now public`)
      );
    } catch (err) {
      onToast(err.message);
    } finally {
      setTogglingId('');
    }
  };

  return (
    <>
      {isSegmentMode && (
        <div className="quota-segment-bar" role="tablist" aria-label={L('小站与 API 额度切换', 'Sites & API Quota')}>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveSubView === 'sites'}
            className={`quota-segment-btn ${effectiveSubView === 'sites' ? 'active' : ''}`}
            onClick={() => {
              haptic('light');
              setSubView('sites');
            }}
          >
            <Globe size={14} />
            <span>{L('个人小站', 'Sites')}</span>
            <span className="quota-seg-count">{counts.total}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveSubView === 'quota'}
            className={`quota-segment-btn ${effectiveSubView === 'quota' ? 'active' : ''}`}
            onClick={() => {
              haptic('light');
              setSubView('quota');
            }}
          >
            <Gauge size={14} />
            <span>{quotaHint?.title || L('API 额度', 'API Quota')}</span>
            <span className="quota-seg-count">{quotaHint?.itemCount || 0}</span>
          </button>
        </div>
      )}

      {effectiveSubView === 'quota' ? (
        <QuotaCard
          quotaHint={quotaHint}
          mode="expanded"
          onOpenSettings={onOpenSettings}
          onToast={onToast}
        />
      ) : (
        <>
      {/* Search bar & admin visibility controls (inline row on wide screens) */}
      {(isAdmin || sites.length >= 4) && (
        <div className="sites-toolbar">
          <div className="search-box">
            <Search size={15} color="var(--text-muted)" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isAdmin
                  ? L('搜索公开小站或私密常用书签…', 'Search public sites or private bookmarks…')
                  : L('搜索站点名称或介绍…', 'Search site name or description…')
              }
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

          {isAdmin && (
            <div
              className="sites-admin-bar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 10,
              }}
            >
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  className={`pill ${visFilter === 'all' ? 'rose' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setVisFilter('all');
                    setSelectedCat(ALL_CAT);
                  }}
                >
                  {L('全部', 'All')} {counts.total}
                </button>
                <button
                  className={`pill ${visFilter === 'public' ? 'green' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setVisFilter('public');
                    setSelectedCat(ALL_CAT);
                  }}
                >
                  <Globe size={11} /> {L('公开', 'Public')} {counts.public}
                </button>
                <button
                  className={`pill ${visFilter === 'private' ? 'amber' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setVisFilter('private');
                    setSelectedCat(ALL_CAT);
                  }}
                >
                  <Lock size={11} /> {L('仅我可见', 'Private')} {counts.private}
                </button>
              </div>

              <button
                className="btn btn-soft btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => onOpenSettings('sites')}
              >
                <Plus size={14} /> {L('管理', 'Manage')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Category Chips */}
      {categories.length > 2 && (
        <div className="chip-row">
          {categories.map((cat) => (
            <button
              key={cat}
              className={`chip ${selectedCat === cat ? 'active' : ''}`}
              onClick={() => setSelectedCat(cat)}
            >
              {cat === ALL_CAT ? L('全部', 'All') : localizeDefaultField('siteCategory', cat, lang)}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="card empty-state">
          <div style={{ fontSize: 28, marginBottom: 8 }}>
            {visFilter === 'private' ? '🔒' : '🌐'}
          </div>
          <div>
            {search
              ? L('未找到匹配的站点', 'No matching sites found')
              : visFilter === 'private'
                ? L('还没有私密隐藏的常用网站', 'No private bookmarks yet')
                : L('还没有添加个人小站', 'No sites added yet')}
          </div>
          {isAdmin && !search && (
            <button
              className="btn btn-primary btn-sm"
              style={{ marginTop: 12 }}
              onClick={() => onOpenSettings('sites')}
            >
              {L('去添加站点', 'Add a Site')}
            </button>
          )}
        </div>
      ) : (
        <div className="card sites-grid-card">
          {filtered.map((site) => {
            const isPriv = site.visibility === 'private';
            const displayName = localizeDefaultField('siteName', site.name, lang);
            const displayDesc = localizeDefaultField('siteDescription', site.description, lang);
            const displayBadge = localizeDefaultField('siteBadge', site.badge, lang);
            return (
              <div className="list-row site-item-row" key={site.id || site.url}>
                <div className="row-icon-box">{site.icon || '🌐'}</div>
                <div
                  className="row-main"
                  style={{ cursor: 'pointer' }}
                  onClick={() => openExternalUrl(site.url)}
                >
                  <div className="row-title" style={{ flexWrap: 'wrap' }}>
                    <span>{displayName}</span>
                    {displayBadge && (
                      <span className="pill rose" style={{ padding: '2px 8px', fontSize: 11 }}>
                        {displayBadge}
                      </span>
                    )}
                    {isAdmin && isPriv && (
                      <span className="pill amber" style={{ padding: '2px 7px', fontSize: 10 }}>
                        <Lock size={10} /> {L('仅我可见', 'Private')}
                      </span>
                    )}
                  </div>
                  {displayDesc && <div className="row-desc">{displayDesc}</div>}
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    {hostnameOf(site.url)}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                  {isAdmin && (
                    <button
                      className={`icon-btn ${isPriv ? 'accent' : ''}`}
                      title={
                        isPriv
                          ? L('当前仅自己可见，点击设为公开', 'Private — click to make public')
                          : L('当前公开可见，点击设为隐藏', 'Public — click to make private')
                      }
                      disabled={togglingId === site.id}
                      onClick={() => handleToggleVisibility(site)}
                    >
                      {isPriv ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  )}
                  <button
                    className="icon-btn"
                    title={L('复制链接', 'Copy link')}
                    onClick={async () => {
                      const ok = await copyText(site.url);
                      onToast(ok ? L('已复制站点链接', 'Site link copied') : L('复制失败', 'Copy failed'));
                    }}
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    className="btn btn-soft btn-sm"
                    onClick={() => openExternalUrl(site.url)}
                  >
                    {L('访问', 'Open')} <ExternalLink size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showQuota && quotaHint?.placement === 'sites_bottom' && !search.trim() && (
        <QuotaCard
          quotaHint={quotaHint}
          mode="collapsible"
          onOpenSettings={onOpenSettings}
          onToast={onToast}
        />
      )}
        </>
      )}
    </>
  );
}
