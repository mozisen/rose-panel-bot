import React, { useState } from 'react';
import {
  CheckCircle2,
  Gauge,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { SegmentedQuotaBar } from './QuotaCard.jsx';

const PROVIDER_PRESETS = [
  {
    id: 'manual',
    labelZh: 'Google 赠金 / 手动记录',
    labelEn: 'Google Credit / Manual',
    defaultName: 'Google API 赠金',
    defaultUnit: 'JPY',
    defaultLink: 'https://console.cloud.google.com/billing',
  },
  {
    id: 'fish_audio',
    labelZh: 'Fish Audio（官方实时）',
    labelEn: 'Fish Audio (Live)',
    defaultName: 'Fish Audio 语音',
    defaultUnit: 'USD',
    defaultLink: 'https://fish.audio/go-api/',
  },
  {
    id: 'deepseek',
    labelZh: 'DeepSeek（官方实时）',
    labelEn: 'DeepSeek (Live)',
    defaultName: 'DeepSeek 余额',
    defaultUnit: 'CNY',
    defaultLink: 'https://platform.deepseek.com/usage',
  },
  {
    id: 'openrouter',
    labelZh: 'OpenRouter（Key 限额）',
    labelEn: 'OpenRouter (Key Limit)',
    defaultName: 'OpenRouter Key',
    defaultUnit: 'USD',
    defaultLink: 'https://openrouter.ai/settings/keys',
  },
  {
    id: 'new_api',
    labelZh: 'New-API 网关（可选）',
    labelEn: 'New-API Gateway (Optional)',
    defaultName: 'New-API 网关预算',
    defaultUnit: 'USD',
    defaultLink: '',
  },
];

function todayYMD() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function QuotaSettingsCard({ quotaDraft, onChange, onToast }) {
  const { L } = useI18n();
  const [testingId, setTestingId] = useState('');
  const [testResults, setTestResults] = useState({});

  const quota = {
    enabled: false,
    placement: 'sites_bottom',
    defaultCollapsed: true,
    barSegments: 10,
    title: 'API 额度',
    items: [],
    ...(quotaDraft || {}),
  };

  const updateQuota = (patch) => {
    onChange({
      ...quota,
      ...patch,
    });
  };

  const updateItem = (idx, patch) => {
    const nextItems = (quota.items || []).map((item, i) => (i === idx ? { ...item, ...patch } : item));
    updateQuota({ items: nextItems });
  };

  const handleAddPreset = (presetId) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId) || PROVIDER_PRESETS[0];
    const id = `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const nextItem = {
      id,
      name: preset.defaultName,
      provider: preset.id,
      enabled: true,
      url: '',
      linkUrl: preset.defaultLink,
      secretEnvName: '',
      apiKey: '',
      hasKey: false,
      keySource: 'none',
      unit: preset.defaultUnit,
      manualRemaining: preset.id === 'manual' ? 15921 : null,
      manualTotal: preset.id === 'manual' ? 15921 : null,
      manualUpdatedDate: preset.id === 'manual' ? todayYMD() : '',
      lowThresholdPct: 20,
      quotaPerUnit: 500000,
    };
    updateQuota({
      enabled: true,
      placement: quota.placement === 'off' ? 'sites_bottom' : quota.placement,
      items: [...(quota.items || []), nextItem],
    });
  };

  const handleRemoveItem = (idx) => {
    const nextItems = (quota.items || []).filter((_, i) => i !== idx);
    updateQuota({ items: nextItems });
  };

  const handleTestItem = async (item) => {
    try {
      setTestingId(item.id);
      const res = await apiRequest('/api/admin/quota/test', {
        method: 'POST',
        body: item,
      });
      setTestResults((prev) => ({
        ...prev,
        [item.id]: {
          ok: Boolean(res?.ok),
          text: res?.ok
            ? L(
                `连接成功：${res.item?.unit || ''} ${res.item?.remaining ?? '--'}${res.item?.pct !== null && res.item?.pct !== undefined ? ` (${res.item.pct}%)` : ''}`,
                `OK: ${res.item?.unit || ''} ${res.item?.remaining ?? '--'}`
              )
            : res?.error || L('测试失败', 'Test failed'),
        },
      }));
      onToast?.(res?.ok ? L('✅ 额度接口测试通过', '✅ Quota test passed') : res?.error || L('测试失败', 'Test failed'));
    } catch (err) {
      const msg = err?.message || L('测试失败', 'Test failed');
      setTestResults((prev) => ({ ...prev, [item.id]: { ok: false, text: msg } }));
      onToast?.(msg);
    } finally {
      setTestingId('');
    }
  };

  const isEnabled = Boolean(quota.enabled) && quota.placement !== 'off';

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 14 }}>
          <Gauge size={16} color="var(--accent)" />
          <span>{L('API 额度看板（仅站长可见）', 'API Quota Board (Owner Only)')}</span>
        </div>
        <span className="pill amber" style={{ fontSize: 10 }}>
          <Lock size={10} /> {L('访客不可见', 'Private')}
        </span>
      </div>

      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.55 }}>
        {L(
          '在小站页优雅展示你的 Google 赠金、Fish Audio、DeepSeek、OpenRouter 或 New-API 网关余量。密钥独立存放在服务端 quota:keys（绝不混入公开配置，永不下发前端），也支持绑定 QUOTA_KEY_* 环境变量 Secret。',
          'Display Google credits, Fish Audio, DeepSeek, OpenRouter or New-API quota inside Sites tab. Keys are stored server-side only (never sent to visitors) and also support QUOTA_KEY_* Worker Secrets.'
        )}
        <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
          {L(
            '安全建议：高价值账号优先填写只读 / 限额子 Key，或改用 Cloudflare Worker Secret（QUOTA_KEY_*）注入。',
            'Security tip: Prefer read-only or quota-capped sub-keys for high-value accounts, or inject via Cloudflare Worker Secrets (QUOTA_KEY_*).'
          )}
        </div>
      </div>

      {/* Placement Mode Selector */}
      <div className="field">
        <label className="field-label">{L('展示位置', 'Placement')}</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {[
            { id: 'off', zh: '关闭', en: 'Off' },
            { id: 'sites_bottom', zh: '小站下方折叠卡', en: 'Below Sites' },
            { id: 'sites_segment', zh: '小站顶部分段栏', en: 'Sites Segment' },
          ].map((opt) => {
            const active = (!isEnabled && opt.id === 'off') || (isEnabled && quota.placement === opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                className={`btn btn-sm ${active ? 'btn-primary' : 'btn-subtle'}`}
                onClick={() =>
                  updateQuota({
                    enabled: opt.id !== 'off',
                    placement: opt.id,
                  })
                }
              >
                {L(opt.zh, opt.en)}
              </button>
            );
          })}
        </div>
      </div>

      {isEnabled && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label className="field-label">{L('模块标题', 'Title')}</label>
              <input
                className="input"
                value={quota.title || ''}
                onChange={(e) => updateQuota({ title: e.target.value })}
                placeholder="API 额度"
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label className="field-label">{L('进度条格数（支持半格）', 'Bar Cells (Half-step)')}</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {[10, 20].map((seg) => (
                  <button
                    key={seg}
                    type="button"
                    className={`btn btn-sm ${Number(quota.barSegments) === seg ? 'btn-primary' : 'btn-subtle'}`}
                    onClick={() => updateQuota({ barSegments: seg })}
                  >
                    {L(`${seg} 格`, `${seg} cells`)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live preview of the 55% segmented bar */}
          <div
            style={{
              padding: '9px 11px',
              borderRadius: 12,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              marginBottom: 10,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {L(
                  Number(quota.barSegments) === 20
                    ? '预览效果（剩余 55% = 11 格亮绿）'
                    : '预览效果（剩余 55% = 5 个半绿色格子）',
                  `Preview (55% remaining · ${Number(quota.barSegments) === 20 ? '20' : '10'} cells)`
                )}
              </span>
              <span className="quota-pct-badge is-sm tone-good">55%</span>
            </div>
            <SegmentedQuotaBar pct={55} segments={Number(quota.barSegments) === 20 ? 20 : 10} status="ok" />
          </div>

          {quota.placement === 'sites_bottom' && (
            <div className="toggle-row" style={{ marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  {L('默认折叠（点开再拉取实时余额）', 'Collapsed by default (lazy-load on expand)')}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {L('开启后零首屏耗时，收起时自动显示主条目的迷你进度条', 'Zero boot overhead; expands to fetch live balances')}
                </div>
              </div>
              <input
                type="checkbox"
                checked={quota.defaultCollapsed !== false}
                onChange={(e) => updateQuota({ defaultCollapsed: e.target.checked })}
              />
            </div>
          )}

          {/* Configured Quota Items */}
          {(quota.items || []).map((item, idx) => {
            const isManual = item.provider === 'manual';
            const isNewApi = item.provider === 'new_api';
            const testRes = testResults[item.id];
            return (
              <div
                key={item.id || idx}
                style={{
                  padding: 11,
                  borderRadius: 12,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  marginBottom: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8 }}>
                  <select
                    className="input"
                    style={{ width: 'auto', minWidth: 155, padding: '6px 10px', fontSize: 12 }}
                    value={item.provider || 'manual'}
                    onChange={(e) => {
                      const nextProv = e.target.value;
                      updateItem(idx, {
                        provider: nextProv,
                        url: nextProv === 'new_api' ? item.url || '' : '',
                        apiKey: nextProv === 'manual' ? '' : item.apiKey,
                      });
                    }}
                  >
                    {PROVIDER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {L(p.labelZh, p.labelEn)}
                      </option>
                    ))}
                  </select>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {!isManual && (
                      <button
                        type="button"
                        className="btn btn-soft btn-sm"
                        disabled={testingId === item.id}
                        onClick={() => handleTestItem(item)}
                      >
                        {testingId === item.id ? <RefreshCw size={12} className="spin" /> : <CheckCircle2 size={12} />}
                        {L('测试', 'Test')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      title={L('删除条目', 'Remove item')}
                      onClick={() => handleRemoveItem(idx)}
                    >
                      <Trash2 size={14} color="var(--red)" />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8, marginBottom: 8 }}>
                  <input
                    className="input"
                    value={item.name || ''}
                    onChange={(e) => updateItem(idx, { name: e.target.value })}
                    placeholder={L('显示名称（如 Google 赠金 · llovely）', 'Display name')}
                  />
                  <select
                    className="input"
                    value={item.unit || (isManual ? 'JPY' : 'USD')}
                    onChange={(e) => updateItem(idx, { unit: e.target.value })}
                  >
                    <option value="JPY">JPY (日元)</option>
                    <option value="USD">USD (美元)</option>
                    <option value="CNY">CNY (人民币)</option>
                    <option value="credits">credits</option>
                  </select>
                </div>

                {isManual ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.1fr', gap: 6, marginBottom: 8 }}>
                    <input
                      className="input"
                      type="number"
                      step="any"
                      value={item.manualRemaining ?? ''}
                      onChange={(e) =>
                        updateItem(idx, {
                          manualRemaining: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder={L('当前剩余', 'Remaining')}
                    />
                    <input
                      className="input"
                      type="number"
                      step="any"
                      value={item.manualTotal ?? ''}
                      onChange={(e) =>
                        updateItem(idx, {
                          manualTotal: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder={L('总额度(选填)', 'Total (opt)')}
                    />
                    <input
                      className="input"
                      type="date"
                      value={item.manualUpdatedDate || ''}
                      onChange={(e) => updateItem(idx, { manualUpdatedDate: e.target.value })}
                    />
                  </div>
                ) : (
                  <>
                    {isNewApi && (
                      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8, marginBottom: 8 }}>
                        <input
                          className="input"
                          value={item.url || ''}
                          onChange={(e) => updateItem(idx, { url: e.target.value })}
                          placeholder="https://api.your-domain.com"
                        />
                        <input
                          className="input"
                          type="number"
                          value={item.quotaPerUnit || 500000}
                          onChange={(e) => updateItem(idx, { quotaPerUnit: Number(e.target.value) || 500000 })}
                          placeholder="500000"
                          title={L('New-API 每单位额度换算比例（默认 500000 = 1 USD）', 'Quota ratio per unit')}
                        />
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 8, marginBottom: 6 }}>
                      <input
                        className="input"
                        type="password"
                        autoComplete="off"
                        value={item.apiKey || ''}
                        onChange={(e) => updateItem(idx, { apiKey: e.target.value })}
                        placeholder={
                          item.hasKey
                            ? L('已保存（留空清空，改新 Key 直接覆盖）', 'Saved (clear to remove)')
                            : L('粘贴 API Key / 网关令牌', 'Paste API Key / Token')
                        }
                      />
                      <input
                        className="input"
                        value={item.secretEnvName || ''}
                        onChange={(e) => updateItem(idx, { secretEnvName: e.target.value.toUpperCase() })}
                        placeholder="QUOTA_KEY_..."
                        title={L('可选进阶：绑 Cloudflare Secret 名称（需以 QUOTA_KEY_ 开头）', 'Optional Worker Secret name (QUOTA_KEY_*)')}
                      />
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <ShieldCheck size={11} color="var(--green)" />
                      {item.keySource === 'secret'
                        ? L(`当前已绑定环境变量 Secret：${item.secretEnvName}`, `Using Worker Secret: ${item.secretEnvName}`)
                        : L(
                            '直接填 Key 会独立存在服务端 quota:keys；进阶用户可在右框填 QUOTA_KEY_* 走 Worker Secret。',
                            'Keys are stored in isolated quota:keys KV; or set QUOTA_KEY_* Secret on right.'
                          )}
                    </div>
                  </>
                )}

                <input
                  className="input"
                  value={item.linkUrl || ''}
                  onChange={(e) => updateItem(idx, { linkUrl: e.target.value })}
                  placeholder={L('可选：点击右上角外链直达的控制台网址 (https://...)', 'Optional console link (https://...)')}
                />

                {testRes && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: 11.5,
                      color: testRes.ok ? 'var(--green)' : 'var(--red)',
                      fontWeight: 600,
                    }}
                  >
                    {testRes.text}
                  </div>
                )}
              </div>
            );
          })}

          {/* Quick-Add Preset Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
            {PROVIDER_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => handleAddPreset(p.id)}
              >
                <Plus size={12} /> {L(p.labelZh.split('（')[0], p.labelEn.split(' (')[0])}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
