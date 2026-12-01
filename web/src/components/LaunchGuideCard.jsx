import React from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { useI18n } from '../lib/i18n.jsx';
import { copyText, haptic, openExternalUrl } from '../lib/telegram.js';

const FREE_BIO_MAX_CHARS = 70;

function buildSourceLink(baseUrl, channel, kind = 'bot') {
  const cleanBase = String(baseUrl || '').trim();
  if (!cleanBase) return '';
  const param = kind === 'app' ? 'startapp' : 'start';
  const sep = cleanBase.includes('?') ? '&' : '?';
  return `${cleanBase}${sep}${param}=src_${channel}`;
}

export default function LaunchGuideCard({
  bot = null,
  copyShareUrl = '',
  onToast,
  compact = false,
}) {
  const { isEn, L } = useI18n();
  const botUsername = String(bot?.username || '').trim().replace(/^@/, '');
  const appShortName = String(bot?.appShortName || '').trim().replace(/^\/+|\/+$/g, '');

  const handleCopy = async (value, label) => {
    haptic('light');
    const ok = await copyText(value);
    onToast?.(ok ? L(`已复制${label}`, `Copied ${label}`) : L('复制失败', 'Copy failed'));
  };

  if (!botUsername) {
    return (
      <div
        style={{
          fontSize: 12,
          lineHeight: 1.6,
          color: 'var(--amber)',
          background: 'var(--amber-soft)',
          padding: '9px 11px',
          borderRadius: 12,
        }}
      >
        {isEn ? (
          <>
            Bot username is not detected yet. Visit <code>/setup</code> once or set the <code>BOT_USERNAME</code> variable to generate ready-to-paste bio templates and referral links.
          </>
        ) : (
          <>
            暂未检测到机器人用户名：请先在浏览器访问一次 <code>/setup</code>，或在环境变量中填写 <code>BOT_USERNAME</code>，即可自动生成可复制的免费号简介文案与推广链接。
          </>
        )}
      </div>
    );
  }

  const botDirectUrl = `https://t.me/${botUsername}`;
  const bioTemplates = [
    {
      id: 'dm',
      label: L('极简私聊版', 'Minimal DM'),
      text: `📮 私聊找我 👉 @${botUsername}`,
    },
    {
      id: 'card',
      label: L('名片 + 探针版', 'Card & Probe'),
      text: `我的个人名片 / 探针 / 留言 👉 @${botUsername}`,
    },
    {
      id: 'en',
      label: L('英文版', 'English'),
      text: `DM & Personal Card 👉 @${botUsername}`,
    },
  ].filter((item) => item.text.length <= FREE_BIO_MAX_CHARS);

  const channelUrl = buildSourceLink(botDirectUrl, 'channel', 'bot');
  const siteUrl = buildSourceLink(botDirectUrl, 'site', 'bot');
  const forumMarkdown = isEn
    ? `[Contact / Personal Card](${buildSourceLink(botDirectUrl, 'nodeseek', 'bot')})`
    : `[联系我 / 个人名片](${buildSourceLink(botDirectUrl, 'nodeseek', 'bot')})`;
  const directAppUrl = appShortName
    ? buildSourceLink(`https://t.me/${botUsername}/${appShortName}`, 'link', 'app')
    : '';

  const promoLinks = [
    {
      id: 'channel',
      label: L('绑定个人频道置顶（免费号可用）', 'Pin in Personal Channel (Free account)'),
      desc: L(
        '建个 1 人频道置顶此链接，在 TG「设置 → 个人资料 → 频道」挂载，长介绍和外链都能放',
        'Create a 1-person channel, pin this link, and attach it in Telegram Profile → Channel'
      ),
      value: channelUrl,
      copyLabel: L('频道链接', 'channel link'),
    },
    {
      id: 'forum',
      label: L('论坛签名 / GitHub（Markdown，带来源统计）', 'Forum / GitHub Markdown (tracked)'),
      desc: L(
        '把 src_nodeseek 换成 src_github 或任意英文渠道名，访客页会分开统计各渠道来客',
        'Change src_nodeseek to src_github or any channel name to track referrals separately'
      ),
      value: forumMarkdown,
      copyLabel: L('签名 Markdown', 'Markdown link'),
    },
    {
      id: 'site',
      label: L('个人博客 / 小站「联系我」按钮', 'Blog / Site "Contact" Button'),
      desc: '',
      value: siteUrl,
      copyLabel: L('小站链接', 'site link'),
    },
    ...(directAppUrl && directAppUrl !== copyShareUrl
      ? [
          {
            id: 'direct_app',
            label: L('小程序名片直链（需已在 BotFather 配 /newapp）', 'Direct Mini App Link (requires /newapp)'),
            desc: L('建议先点开测试确认直链能正常打开', 'Test once before sharing widely'),
            value: directAppUrl,
            copyLabel: L('名片直链', 'direct card link'),
            testable: true,
          },
        ]
      : []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 10 : 12 }}>
      <div
        style={{
          fontSize: 11.5,
          lineHeight: 1.6,
          color: 'var(--text-secondary)',
          background: 'var(--bg-subtle)',
          padding: '8px 10px',
          borderRadius: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ color: 'var(--text)', fontSize: 12 }}>
            ✨ {L('免费 TG 号怎么真正防骚扰 & 用起来？', 'How to Stay Private & Share Without TG Premium')}
          </strong>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            style={{ padding: '3px 9px', fontSize: 11 }}
            onClick={() => {
              haptic('light');
              openExternalUrl(botDirectUrl);
            }}
          >
            {L('点开测试', 'Test Bot')} <ExternalLink size={11} />
          </button>
        </div>
        <div style={{ marginTop: 4 }}>
          {L(
            'TG 免费号确实关不掉「允许陌生人私聊主号」，但最实用的防骚扰做法是：清掉主号 @username、关闭手机号查找与转发消息关联主号，对外所有地方只留 @你的机器人（双向私聊全程不暴露主号信息）；若常去公开大群发言，建议大小号隔离，或把机器人置顶当作自用探针与书签控制台。',
            'Free Telegram accounts cannot disable direct DMs from strangers, so the cleanest privacy setup is to clear your main @username, disable phone lookup & forwarded-message linking, and only share @your_bot publicly (two-way chat never exposes your main account). You can also pin the bot as your private probe & bookmark console.'
          )}
        </div>
      </div>

      {/* Free-account Bio templates (strictly <= 70 chars) */}
      <div>
        <div className="promo-link-label" style={{ marginBottom: 6 }}>
          ① {L('一键复制 · TG 个人简介文案（均 ≤ 70 字）', '1-Tap Telegram Bio Copy (≤ 70 chars)')}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {bioTemplates.map((tpl) => (
            <div key={tpl.id} className="promo-link-row">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className="promo-link-label" style={{ fontSize: 11.5 }}>{tpl.label}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    {tpl.text.length}/{FREE_BIO_MAX_CHARS}
                  </span>
                </div>
                <div className="promo-link-url" style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                  {tpl.text}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => handleCopy(tpl.text, L('简介文案', 'bio text'))}
              >
                <Copy size={12} /> {L('复制', 'Copy')}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Other zero-premium placements & referral tracking */}
      <div>
        <div className="promo-link-label" style={{ marginBottom: 6 }}>
          ② {L('更多免费号入口与来源追踪链接', 'More Free Placements & Referral Links')}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {promoLinks.map((item) => (
            <div key={item.id} className="promo-link-row">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="promo-link-label">{item.label}</div>
                <div className="promo-link-url">{item.value}</div>
                {item.desc && (
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3, lineHeight: 1.45 }}>
                    {item.desc}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => handleCopy(item.value, item.copyLabel)}
                >
                  <Copy size={12} /> {L('复制', 'Copy')}
                </button>
                {item.testable && (
                  <button
                    type="button"
                    className="btn btn-subtle btn-sm"
                    style={{ fontSize: 10.5, padding: '3px 8px' }}
                    onClick={() => {
                      haptic('light');
                      openExternalUrl(item.value);
                    }}
                  >
                    {L('测试', 'Test')}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
