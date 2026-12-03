import React from 'react';
import { ExternalLink, Sparkles, Star, X } from 'lucide-react';
import { useI18n } from '../lib/i18n.jsx';
import { haptic, openExternalUrl } from '../lib/telegram.js';

export const REPO_URL = 'https://github.com/mango0114/rose-panel-bot';
// Verified against live GitHub README heading anchor: 🚀 极简部署（免费上线）
export const DEPLOY_GUIDE_URL = `${REPO_URL}#${encodeURIComponent('-极简部署免费上线')}`;
export const DEPLOY_GUIDE_URL_EN = `${REPO_URL}/blob/main/README_EN.md`;
export const FEEDBACK_URL = `${REPO_URL}/issues/new/choose`;
export const CHANGELOG_URL = 'https://github.com/mango0114/rose-panel-bot/blob/main/CHANGELOG.md';
export const SEEN_VERSION_STORAGE_KEY = 'rose_seen_version';

const TAG_EN = {
  新增: 'New',
  改进: 'Improved',
  修复: 'Fix',
  安全: 'Security',
};

export const RECENT_RELEASES = [
  {
    version: '2.6.1',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.6.1',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '神评楼中楼签名卡片（默认关闭）：1:1 复刻评论区楼中楼反转签名，可与 /settop 顶部横幅共存；内置 6 套搞笑梗模板，开启后点名片右上角 ✎ 2 秒改上下两句，访客可点 ♡ +1 或点「回复」直达私聊',
        textEn: 'Witty comment-reply signature card (off by default): coexists with /settop banner, includes 6 presets, 2-second ✎ quick edit right on the card, interactive local heart likes, and a "Reply" DM shortcut.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '名片双栏布局优化：开启黑胶留声机或像素宠物时，自动提至右栏「最近在听」正下方首屏可见，与歌单紧贴联动，「来信礼仪」顺延收纳至左栏下方',
        textEn: 'Balanced dual-column card layout: moves the vinyl turntable / pixel pet right beneath Recently Listening above the fold and tucks Contact Etiquette cleanly below.',
      },
    ],
  },
  {
    version: '2.6.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.6.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '名片顶部图片签名栏（/settop）：私聊发图或贴直链即可开启内嵌圆角横幅与全宽名片排版，设置页顶部置顶醒目入口支持点图微调人像焦点与点开灯箱看原图',
        textEn: 'Profile top image banner (/settop): send a photo or paste a URL for an inset rounded banner, full-width card layout, spotlight focal-point picker, and tap-to-zoom lightbox.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '陌生人首条外链静默拦截 + 30 天可恢复拦截箱：陌生人首条带外链或多族推销直接静默收进「拦截记录」（零通知群打扰），支持一键误拦放行补发、放行并信任、拉黑与撤销',
        textEn: 'Silent 1st-message link & promo hold with 30-day recovery: stranger links and promo blasts are held silently in Blocked Logs (zero group noise) with 1-tap release, trust, ban & undo.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '零成本 D1 本地在线 AI 自学习与深度去混淆：补齐繁简/花体/表情隔断/变形域名（evil[.]top、abc点top）还原；在 Workers + D1 本地随站长审核自动学习，永不擅自拉黑并带连续误拦自动熔断',
        textEn: 'Zero-cost local D1 online AI learner & deep de-obfuscation: normalizes homoglyphs, emoji-split CJK, and defanged domains; learns from owner actions locally on D1 with a 3-FP auto circuit breaker.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '管理员专属 API 额度看板（默认关闭）：支持手动记录、Fish Audio、DeepSeek、OpenRouter 与 New-API 网关余量展示，密钥服务端独立隔离且支持 QUOTA_KEY_* Worker Secrets',
        textEn: 'Owner-only API Quota Board (off by default): track manual credits, Fish Audio, DeepSeek, OpenRouter, and New-API balances with isolated server-side keys & QUOTA_KEY_* Worker Secrets.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '观察期默认安静入队不再推送广告预览；加固探针与额度 SSRF 防护，并同步管理员 /set、/settop、/setbg 指令分组菜单',
        textEn: 'Quiet probation review by default (no group spam previews), hardened probe/quota SSRF checks, and auto-synced /set, /settop, and /setbg admin slash commands.',
      },
    ],
  },
  {
    version: '2.5.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.5.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '自定义背景壁纸与随机轮播：发 /setbg 最多攒 12 张私密壁纸图库，或粘贴直链 / 随机壁纸 API；默认 0px 原图锐利显示，探针顶部概览框全透明不糊壁纸，并新增 🔀 一键随机换图',
        textEn: 'Custom wallpapers & random rotation: send /setbg (up to 12 proxied photos) or paste URLs / random APIs with crisp 0px rendering, a fully transparent top probe bar, and 1-tap 🔀 shuffle.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: 'Komari 探针账单、12 格延迟波动条与具体硬件读数：展示免费/长期/自动续费/剩余价值（默认仅站长可见）、近 1 小时 12 格丢包延迟热力条与核心/负载/内存/硬盘明细',
        textEn: 'Komari probe billing badges (owner-only by default), 12-slot 1-hour latency/loss heatmap bars, and concrete CPU/RAM/Disk figures.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '已拦截明细弹窗 + 免费 TG 号「把名片放出去」指南：支持按独立用户去重查看最近 20 条拦截日志与 TG 资料；分享面板与设置页内置 ≤70 字免费号简介文案一键复制与免会员放法',
        textEn: 'Unique blocked-user count & recent 20 blocked logs modal, plus a zero-Premium Telegram bio copy & placement guide inside Share and Settings.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '宽屏（≥700px）升级为顶部固定液态磨砂玻璃导航栏；修复 /setbg 与 /set、/add 录入状态切换冲突及长访客名状态胶囊折行',
        textEn: 'Fixed liquid-glass top navbar on wide screens (≥700px); fixed /setbg -> /set & /add state handoff and status pill wrapping.',
      },
    ],
  },
  {
    version: '2.4.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.4.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '全面板中英双语界面：设置页顶部可选「跟随 Telegram/系统」「简体中文」或「English」（点击即实时预览），顶栏新增 EN / 中 快捷按钮，访客可随时本地切换且零重复请求',
        textEn: 'Full Chinese / English bilingual Mini App UI: choose Auto (Telegram/System), Simplified Chinese, or English in Settings with live preview, plus a top-bar EN / 中 instant toggle.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '默认文案智能双语：未修改的内置默认值（状态文案、来信礼仪、最近在听、等级/徽章与默认站点）在英文模式下自动切换，站长自定义内容原样保留',
        textEn: 'Smart default localization: unmodified built-in defaults (status, etiquette, playlist title, levels, badges & starter sites) switch to English automatically while keeping your custom text untouched.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '针对 360px 小屏手机补齐英文防挤爆与防截断样式（顶栏音乐胶囊自动收缩、4 列徽章与待办统计卡零溢出），并支持首帧同步应用 data-lang',
        textEn: 'Added 360px narrow-screen overflow safeguards for English labels (auto-compact top music pill, 4-column badges & stat cards) with zero-flash first-paint language sync.',
      },
    ],
  },
  {
    version: '2.3.1',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.3.1',
    items: [
      {
        tag: '安全',
        tone: 'fix',
        text: '内联人机验证接入原子并发锁与步骤校验（阻断脚本并发扫格子与双击重投），并收紧 /api/sticker 与 /api/avatar 代理权限防越权访问',
        textEn: 'Added atomic concurrency locks & step validation to inline verification, and tightened /api/sticker & /api/avatar proxy auth.',
      },
      {
        tag: '修复',
        tone: 'fix',
        text: '屏蔽词刷屏改为冷却窗口去重（每窗口至多 1 次 KV 写入）+ D1 原子拦截统计，防刷爆免费 KV 写入额度；修复话题群不引用 /del 失效与群聊 @otherbot 误答',
        textEn: 'Added cooldown deduplication for blocked-keyword spam (max 1 KV write per window) + atomic D1 counters; fixed /del without reply & group @otherbot misfires.',
      },
      {
        tag: '修复',
        tone: 'imp',
        text: '探针超时改为重试卡片不再误报未配置；补齐直聊发送队列超时、访客轮询竞态防护、全局 ErrorBoundary、桌面端海报下载与离屏 .tgs 动图自动暂停',
        textEn: 'Probe timeouts now show a retry card instead of "unconfigured"; hardened chat send queue, visitor polling races, ErrorBoundary, desktop poster download & off-screen .tgs auto-pause.',
      },
    ],
  },
  {
    version: '2.3.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.3.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '本地自托管「曲线缺口拖拽验证」：Workers 本地零第三方密钥生成多折缺口曲线 PNG（坐标绝不下发前端，移动端触屏自动上浮避开拇指遮挡），绑定 D1 支持原子单次核验防并发抢答',
        textEn: 'Self-hosted Broken-Curve Drag verification: Workers renders puzzle PNGs with zero third-party keys, thumb-safe mobile offset, and atomic D1 single-use verification.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '高危广告免 Key 自动升级强验证：未配 CF Turnstile 密钥时，陌生人触发转发/外链/首条图片/零宽混淆也会自动升级为本地曲线拖拽核验，免配置即可享强防风控',
        textEn: 'Zero-key auto-escalation for high-risk spam: forwards, links, first-message photos, or obfuscation automatically escalate to curve-drag even without Turnstile keys.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '重构访客搜索区为清爽悬浮分段胶囊与柔色标签；精修玫瑰瓷/海盐晴蓝/青瓷竹韵/暮紫云纱/极简墨白 5 套低饱和瓷感主题与轻量平铺底纹，全昼夜色温保持高对比度且零拖动掉帧',
        textEn: 'Refined visitor search bar & all 5 low-chroma porcelain themes with subtle textures, maintaining crisp contrast across every daylight stop at 0 frame drops.',
      },
    ],
  },
  {
    version: '2.2.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.2.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: 'iPhone Duo 折叠屏 & iPad / 桌面宽屏双栏适配：告别居中窄栏两侧留白，名片/小站/探针自动双列展开，访客页升级为左右分栏 Split View，设置抽屉切为侧边栏布局',
        textEn: 'Responsive dual-column layout for foldables, iPad & desktop: 2-column Card/Sites/Probe, Split View for Visitors, and sidebar navigation in Settings.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '站内迷你黑胶留声机（可独立开关）：支持 ≤20MB 歌单站内直接试听与跨页不断播，自动探测超 20MB 无损曲目并转为「私聊听」直发原音质',
        textEn: 'In-app mini vinyl turntable (toggleable): streams ≤20MB tracks continuously across tabs and routes >20MB/lossless tracks to Bot DM.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '设置页新增 4 款可选像素小宠物（默认关闭，支持多选跨页溜达页面）；群签到成就墙升级为 8 枚主题自适应矢量珐琅徽章 + 实时进度条 + 隐藏开关',
        textEn: 'Added 4 optional pixel pets with cross-tab roaming (off by default) and 8 theme-adaptive vector enamel achievement badges with live progress bars.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '播放进度 1Hz 局部订阅隔离 + 昼夜滑块 rAF 节流彻底消除边听歌边调光发烫卡顿；液态磨砂玻璃底栏新增内部棱镜折射，空白背景亦通透',
        textEn: 'Isolated 1Hz audio time subscriptions + rAF-throttled daylight scrubbing eliminate jank; frosted glass dock gains inner prism refraction.',
      },
    ],
  },
  {
    version: '2.1.2',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.1.2',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '无级昼夜光影调光：拖动顶部小兔子气泡可在 0%～100% 任意位置停靠并实时平滑渐变整页配色（午夜 → 星夜 → 落日黄昏 → 破晓雾光 → 晨雾柔光 → 白天），覆盖全部 5 套主题且高亮度下柔和不刺眼；点按左/中/右直达三段，双击恢复跟随 Telegram',
        textEn: 'Stepless day/night dimmer: drag the header bunny bubble anywhere from 0% to 100% for smooth full-page lighting across all 5 palettes; double-tap to follow Telegram.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '滑块升级 2.15× 果冻色散玻璃旋钮与回弹手感，像素场景新增晨昏光幕扫过、14 盏挂灯逐盏亮灭、屋脊暖金顶光与拖动时刻悬浮胶囊',
        textEn: 'Upgraded slider with a 2.15× crystal glass bubble, spring physics, twilight sweep, sequential fairy lights, and floating stage HUD.',
      },
    ],
  },
  {
    version: '2.1.1',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.1.1',
    items: [
      {
        tag: '修复',
        tone: 'fix',
        text: '不再将升级前的历史访客倒推标为「待回复」，避免更新后出现已查看旧消息的红点',
        textEn: 'Stopped retroactively marking pre-upgrade visitors as "awaiting reply" to avoid false unread badges.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '点开访客「聊过」查看最新消息、或在 TG 给访客消息点 Emoji 回应时自动消除「待回复」，并新增「全部标为已读」按钮',
        textEn: 'Opening chat or reacting in Telegram automatically clears "awaiting reply"; added "Mark all read" button.',
      },
    ],
  },
  {
    version: '2.1.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.1.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '零指令面板歌单：把任意 Telegram 音频（含音乐频道/音乐 Bot，支持多选转发）私聊转给机器人即可生成名片「最近在听」，访客点「听这首」直发原音质音频（零 CF 流量、自动深链兜底）',
        textEn: 'Zero-command playlist: forward any Telegram audio to your bot to build a "Recently Played" card with zero-egress original audio delivery.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '5 套主题配色（玫瑰瓷 / 海洋蓝 / 抹茶绿 / 薰衣草 / 极简黑白）与半透明毛玻璃底栏，0ms 开屏同步无闪屏',
        textEn: '5 theme palettes & frosted-glass bottom dock with 0ms zero-flash splash sync.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '一键场景状态与 12 张内置动态小表情（非会员可用），搭配独立临时自动回复；新增访客「待回复」筛选与名片三格待办条',
        textEn: '1-tap scene status presets with 12 built-in animated stickers & isolated temporary auto-reply, plus "Awaiting Reply" filter.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: 'D1 存储层阶段二 / 三全量完成：聊天记录游标无限翻页、全历史关键词搜索与上下文跳转、可选自动保留周期，访客档案/限流/月访客全量迁入 D1（KV 旧数据继续保留作备份）',
        textEn: 'Completed D1 storage Stages 2 & 3: infinite cursor pagination, full-history keyword search, configurable retention, and full visitor migration.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '设置页低频折叠与吸底保存栏、广告词预设支持移除清空、统一 Bot 指令菜单，访客发私信前新增验证提示',
        textEn: 'Collapsible settings panels with sticky save bar, removable spam presets, unified bot commands, and pre-DM verification hint.',
      },
    ],
  },
  {
    version: '2.0.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v2.0.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: 'Cloudflare D1 存储层升级：绑定 D1（变量名 DB，Wrangler v4 自动建库）后聊天记录、照片/链接归档与消息映射改存 D1，突破 60 条上限并大幅省下每日 KV 写入额度；未绑定 D1 时 100% 自动回退 KV',
        textEn: 'Cloudflare D1 storage layer: breaks the 60-message cap and saves daily KV writes with 100% automatic fallback to KV when unbound.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '老访客聊天记录无感自动迁移 & 站内分批一键迁移：在「设置 → 版本更新 → 数据存储」可查看进度并一键搬迁，所有 KV 旧数据原样保留作备份绝不删除',
        textEn: 'Seamless lazy migration + 1-click batched KV-to-D1 migration in Settings (legacy KV data stays intact as backup).',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '升级瞬间旧消息引用回复与表情回应自动回退查 KV 无缝衔接，并复用定时任务每日自动清理过期映射；文档补充「动手前 1 分钟备齐 4 样」极简上手清单',
        textEn: 'Automatic KV fallback for legacy replies/reactions right after upgrade, plus daily cron cleanup for expired maps.',
      },
    ],
  },
  {
    version: '1.11.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.11.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '新访客观察期：刚通过验证的新访客发链接、@用户名、联系方式或转发消息时先暂存不转发，静默通知站长在通知按钮或面板内「放行（按序补发）」或「拉黑」，支持链接白名单域名',
        textEn: 'New-visitor probation queue: holds links, @mentions, contacts, or forwards for owner approval/ban with domain allowlist support.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: 'Komari 探针延迟与丢包显示：节点卡片展示各线路平均延迟与丢包率（悬停或展开可看最低 / 最高 / 最近），卡片顶部显示最低平均延迟（需在 Komari 后台添加延迟监测任务）',
        textEn: 'Komari per-line latency & packet loss metrics on node cards with expandable min/max/latest details.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '底部导航支持在设置中通过上移 / 下移自定义顺序与默认首页（老配置升级后顺序不变），广告屏蔽关键词新增 6 组短语预设（默认不选，支持单击或整组添加）',
        textEn: 'Customizable bottom navigation order & default landing tab, plus 6 grouped anti-spam keyword presets.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '名片首页「站长速览」精简为一行防护 / 待审核提示条，累计拦截统计与「待审核」筛选整合至「访客」页并附带底部导航小红点',
        textEn: 'Streamlined owner summary bar on Card tab and unified review/block counters in Visitors tab.',
      },
      {
        tag: '修复',
        tone: 'fix',
        text: '修复面板聊天窗口自动刷新时动态贴纸反复消失重播与图片重复加载的问题',
        textEn: 'Fixed animated stickers and images reloading during chat auto-refresh.',
      },
    ],
  },
  {
    version: '1.9.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.9.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: 'Telegram 表情回应双向同步（访客私聊 ↔ 话题群 / Bot 私聊推送，取消同步消失），并在面板气泡下方展示双方回应',
        textEn: 'Bidirectional Telegram emoji reaction sync between visitor DM, forum topics, and in-panel chat bubbles.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '面板聊天窗口直接显示静态 / 动态 / 视频贴纸（走短时签名媒体代理，加载失败自动回退文字）',
        textEn: 'Direct static, animated & video sticker rendering in panel chat via short-lived signed proxy.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '面板发消息、撤回与消息刷新全面提速，话题同步副本更简洁；设置页与更新弹窗新增「意见反馈」入口',
        textEn: 'Faster message sending, recall, and polling, cleaner topic mirrors, plus feedback shortcuts.',
      },
    ],
  },
  {
    version: '1.8.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.8.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '探针掉线 / 恢复与 CPU·内存·磁盘超限告警（默认关闭，在「设置 → 节点探针」一键开启，支持静音节点与测试告警）',
        textEn: 'Server offline/recovery and CPU/RAM/Disk threshold alerts with per-node muting and test notifications.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '名片页新增「分享名片」一键生成浅/深色二维码海报与社交平台链接预览（仅含公开名片信息）',
        textEn: '1-tap QR share poster generator (light/dark adaptive) and rich Open Graph link previews.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '访客来源追踪（src_<渠道名>）与设置页推广链接助手，在访客卡片与访客列表顶部查看各渠道来源统计',
        textEn: 'Visitor referral source tracking (src_<channel>) and channel attribution stats.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '按人去重的「本月访客数」统计（站长在访客页查看本月/上月人数，可按需开启在名片底部公开显示，默认关闭）',
        textEn: 'Deduplicated monthly unique visitor counter with optional public badge.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '名片底部新增 RosePanel 小字署名和「想要同款？」引导，可在设置里关闭',
        textEn: 'Optional subtle RosePanel footer signature with "Want one?" guide.',
      },
    ],
  },
  {
    version: '1.7.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.7.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '未绑定通知群时自动启用「Bot 私聊直推」，配好 ADMIN_IDS 即可收发私信、引用回复与使用管理指令，四层防骚扰与人机验证照常生效',
        textEn: 'Zero-group Bot DM inbox mode when no supergroup is bound — full quote-reply & moderation support.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '随时在话题群发送 /bind 自动切回话题模式；在设置「防骚扰验证」顶部新增通知方式状态与未 /start 提醒',
        textEn: 'Send /bind in any forum group to switch to topic mode anytime; added inbox status hints in Settings.',
      },
    ],
  },
  {
    version: '1.6.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.6.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '访客资料卡点开「聊过」直接在面板内看记录、打字、发图与撤回，自动同步通知群话题',
        textEn: 'In-panel direct visitor chat: read history, send text/photos, and recall messages synced to forum topics.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '陌生人点 /start 或名片「发私信」立即触发人机验证，通过后直通私聊',
        textEn: 'Verification-first /start onboarding before forwarding stranger messages.',
      },
      {
        tag: '新增',
        tone: 'new',
        text: '顶栏全新玫瑰瓷像素风「昼夜气泡放大镜滑块」，可拖动切换夜晚 / 跟随 TG / 白天主题',
        textEn: 'New rose-porcelain pixel day/night lens slider in header.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '自动同步未点开始前介绍框与左下角面板菜单开关，开放免验证天数与话题 /del 撤回',
        textEn: 'Auto-synced bot pre-Start description, menu button toggle, configurable verification window & /del recall.',
      },
      {
        tag: '修复',
        tone: 'fix',
        text: '加固验证刷新防刷上限、发图真实文件头校验，未保存退出改用原生确认框',
        textEn: 'Hardened refresh rate limits, magic-byte image validation & native unsaved-changes confirmation.',
      },
    ],
  },
  {
    version: '1.5.4',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.5.4',
    items: [
      {
        tag: '改进',
        tone: 'imp',
        text: '重写防脚本陷阱按钮文案，默认改为短暂冷却锁定防真人误触失联',
        textEn: 'Refined honeypot button wording and defaulted action to temporary cooldown to prevent accidental lockouts.',
      },
      {
        tag: '修复',
        tone: 'fix',
        text: '自动找回早期版本拉黑记录支持一键解封，手动解封后豁免 CAS 重复拦截',
        textEn: 'Recovered legacy ban records for 1-click unban and exempted manually unbanned users from CAS.',
      },
    ],
  },
  {
    version: '1.5.0',
    url: 'https://github.com/mango0114/rose-panel-bot/releases/tag/v1.5.0',
    items: [
      {
        tag: '新增',
        tone: 'new',
        text: '免会员收到消息自动回复（防刷冷却）与最多 50 条关键词自动回复规则',
        textEn: 'Non-Premium busy/offline auto-reply with cooldown + up to 50 keyword auto-reply rules.',
      },
      {
        tag: '改进',
        tone: 'imp',
        text: '通知群访客资料卡昵称支持一键直达主页，可选附带访客头像大图',
        textEn: 'Clickable profile links on topic visitor cards with optional visitor avatar photo.',
      },
    ],
  },
];

function compareSemver(a, b) {
  const pa = String(a || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number(n) || 0);
  const pb = String(b || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

export function StarSupportBanner({ onDismiss = null, style = undefined }) {
  const { L } = useI18n();
  return (
    <div className="star-support-strip" style={style}>
      <div className="star-support-text">
        <Star size={16} fill="#F59E0B" color="#F59E0B" style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          {L(
            '如果 RosePanel 帮到了你，请在 GitHub 点个 Star，这对我们意义重大',
            'If RosePanel has been helpful, a Star on GitHub means a lot to us'
          )}
        </span>
      </div>
      <div className="star-support-actions">
        <button
          type="button"
          className="star-support-btn"
          onClick={() => {
            haptic('light');
            openExternalUrl(REPO_URL);
          }}
        >
          <Star size={12.5} /> {L('去点 Star', 'Star on GitHub')}
        </button>
        {onDismiss && (
          <button
            type="button"
            className="star-support-close"
            title={L('不再提示', 'Dismiss')}
            aria-label={L('关闭提示', 'Close banner')}
            onClick={onDismiss}
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

export default function WhatsNewModal({
  appVersion = '2.4.0',
  previousVersion = '',
  mode = 'auto',
  onClose,
}) {
  const { isEn, L } = useI18n();
  const currentVer = String(appVersion || RECENT_RELEASES[0].version).replace(/^v/i, '');
  const hasOlderPrev =
    Boolean(previousVersion) && compareSemver(currentVer, previousVersion) > 0;

  let releasesToShow = RECENT_RELEASES;
  if (mode === 'auto' && hasOlderPrev) {
    const newer = RECENT_RELEASES.filter((r) => compareSemver(r.version, previousVersion) > 0);
    releasesToShow = newer.length > 0 ? newer : RECENT_RELEASES.slice(0, 2);
  } else if (mode === 'auto') {
    releasesToShow = RECENT_RELEASES.slice(0, 2);
  }

  return (
    <div className="whatsnew-backdrop" onClick={onClose}>
      <div
        className="whatsnew-modal"
        role="dialog"
        aria-modal="true"
        aria-label={L(`已更新到 v${currentVer}`, `Updated to v${currentVer}`)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="whatsnew-head">
          <div className="whatsnew-title">
            <Sparkles size={18} color="var(--accent)" style={{ flexShrink: 0 }} />
            <span>
              {mode === 'manual'
                ? L(`近期更新 · v${currentVer}`, `What's New · v${currentVer}`)
                : L(`已更新到 v${currentVer}`, `Updated to v${currentVer}`)}
            </span>
          </div>
          <div className="whatsnew-sub">
            {hasOlderPrev
              ? L(
                  `自 v${previousVersion.replace(/^v/i, '')} 以来的更新`,
                  `Changes since v${previousVersion.replace(/^v/i, '')}`
                )
              : L('近期版本核心更新一览', 'Recent release highlights')}
          </div>
        </div>

        <div className="whatsnew-body">
          {releasesToShow.map((rel) => (
            <div className="whatsnew-ver-block" key={rel.version}>
              <div className="whatsnew-ver-head">
                <span className="whatsnew-ver-name">v{rel.version}</span>
                <button
                  type="button"
                  className="whatsnew-ver-link"
                  onClick={() => openExternalUrl(rel.url)}
                >
                  {L('详情', 'Details')} <ExternalLink size={11} />
                </button>
              </div>
              <div className="whatsnew-items">
                {rel.items.map((it, idx) => (
                  <div className="whatsnew-item" key={idx}>
                    <span className={`whatsnew-tag ${it.tone || ''}`}>
                      {isEn ? TAG_EN[it.tag] || it.tag : it.tag}
                    </span>
                    <span className="whatsnew-item-text">{isEn ? it.textEn || it.text : it.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="whatsnew-foot">
          <div className="whatsnew-foot-links">
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => {
                haptic('light');
                openExternalUrl(CHANGELOG_URL);
              }}
            >
              {L('完整更新日志', 'Changelog')}
            </button>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => {
                haptic('light');
                openExternalUrl(FEEDBACK_URL);
              }}
            >
              💬 {L('意见反馈', 'Feedback')}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              haptic('light');
              onClose();
            }}
          >
            {L('知道了', 'Got it')}
          </button>
        </div>
      </div>
    </div>
  );
}
