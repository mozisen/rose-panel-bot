<div align="center">

<img src="docs/assets/banner.webp" alt="RosePanel Bot Banner" width="100%" />

**免建群即可收发私信、在面板里直接聊天发图的防广告 Telegram 机器人。**  
支持手机 / 折叠屏 / iPad / 桌面全端双栏 · 0.2 秒启动个人面板 · Cloudflare Workers 免费部署。

✨ **[v2.6.1](CHANGELOG.md) `/settop` 顶部图片横幅 · 神评楼中楼互动签名 · 首条外链静默拦截与本地 D1 AI 自学习 · 站长 API 额度看板**

[![最新版本](https://img.shields.io/github/v/release/mango0114/rose-panel-bot?label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&logo=github&logoColor=white&labelColor=2E3136&color=A32952)](https://github.com/mango0114/rose-panel-bot/releases/latest)
[![Stars](https://img.shields.io/github/stars/mango0114/rose-panel-bot?label=Stars&logo=github&logoColor=white&labelColor=2E3136&color=E56B92)](https://github.com/mango0114/rose-panel-bot/stargazers)
[![在线体验](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-%40Rose202__bot-C93B6B?logo=telegram&logoColor=white&labelColor=2E3136)](https://t.me/Rose202_bot)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-D96B27?logo=cloudflare&logoColor=white&labelColor=2E3136)](https://workers.cloudflare.com/)
[![Telegram Mini App](https://img.shields.io/badge/Telegram-Mini%20App-2C82A9?logo=telegram&logoColor=white&labelColor=2E3136)](https://core.telegram.org/bots/webapps)
[![License: MIT](https://img.shields.io/badge/License-MIT-525D73?labelColor=2E3136)](LICENSE)

<p>
  <a href="#sponsor"><img src="https://img.shields.io/badge/%E6%94%AF%E6%8C%81%20RosePanel-%E5%85%8D%E8%B4%B9%E5%BC%80%E6%BA%90%20%C2%B7%20%E8%AF%B7%E4%BD%9C%E8%80%85%E5%90%83%E9%A2%97%E7%B3%96-B0436E?style=for-the-badge&logo=githubsponsors&logoColor=white&labelColor=2E3136" alt="支持 RosePanel" /></a>
  <a href="https://afdian.com/a/rose99"><img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-%E8%B5%9E%E5%8A%A9%E6%94%AF%E6%8C%81-6759A8?style=for-the-badge&logo=buymeacoffee&logoColor=white&labelColor=2E3136" alt="爱发电赞助支持" /></a>
</p>

**🇨🇳 简体中文** · [🇭🇰 繁體中文](README_ZH_TW.md) · [🇺🇸 English](README_EN.md)

[极简部署](#deploy) · [零基础教程](docs/SETUP_GUIDE.md) · [在线体验](https://t.me/Rose202_bot) · [老用户升级](#upgrade) · [更新日志](CHANGELOG.md) · [常见问题](#faq) · ❤️ [**赞助支持**](#sponsor)

</div>

> [!TIP]
> **部署前建议先点右上角 `Fork` 再导入 Cloudflare Workers**：只有通过 Fork 部署，后续才能在 TG 面板 **⚙️ 设置 → 版本更新** 内一键同步升级（KV / D1 数据 100% 保留）。

---

## <img src="docs/assets/stickers/tulip.webp" width="22" height="22" align="absmiddle" /> 能做什么

| 能力 | 一句话看懂 |
| :--- | :--- |
| **🛡️ 五层护盾 + 本地 D1 自学习** | CAS 黑名单、深度去混淆、5 种验证（含自托管曲线拖拽 / 表情包题）、**陌生人首条外链静默拦截、30 天可恢复拦截箱与零外部大模型本地 D1 自学习**（永不擅自拉黑，连续误拦 3 次自动熔断） |
| **🪪 顶部图片横幅 & 神评楼中楼** | `/settop` 设全宽内嵌圆角横幅（支持三联图与人像焦点调节）；可选抖音/小红书风 **神评楼中楼互动签名**（点 `✎` 2 秒改上下两句、访客可点 `♡ +1`、点回复直达私聊） |
| **💬 免建群私聊 & 面板直聊** | 填好 `ADMIN_IDS` 就能 Bot 私聊直推回复，高频用户可 `/bind` 切话题群；面板内直接聊天发图撤回，接 D1 提速 400%+ |
| **🎵 随身歌单 & 首屏黑胶留声机** | 转发任意 TG 音频给机器人自动成歌单；≤20MB 在右栏首屏迷你黑胶跨页播，超 20MB 无损自动切私聊原音质 |
| **📡 多协议探针 & 站长 API 额度** | 支持 Komari（含账单、12 格延迟波动条与丢包）、哪吒 v1/v0、NodeGet 与通用 JSON；内置默认关闭、仅站长可见的 **API 额度看板**（Fish Audio / DeepSeek / OpenRouter / New-API / 手动记账） |
| **🌐 双层小站 · 壁纸 & 5 套主题** | 公开 / 私密双层导航书签；适配手机 / 折叠屏 / iPad / 桌面宽屏，内置中英双语、`/setbg` 随机壁纸、顶栏昼夜滑块与可选像素小宠物 |
| **🌸 群签到积分与徽章（可选）** | 默认关闭零负担；开启后支持群内 `/checkin` 连续签到、7 阶等级、8 枚矢量珐琅徽章与排行榜 |

---

## <img src="docs/assets/stickers/mail.webp" width="24" height="24" align="absmiddle" /> 核心功能动态演示

### 1 · v2.6.1 全景演示：顶部图片横幅 · 神评楼中楼 · API 额度看板 & 30 天拦截箱

<div align="center">
  <img src="docs/assets/demo-v26-highlights.webp" alt="v2.6.1 超清动态演示：/settop 顶部三联横幅、神评楼中楼点赞与快捷改词、站长 API 额度看板与 30 天可恢复拦截箱" width="96%" />
</div>

- **名片顶部横幅 & 神评楼中楼（共存）**：私聊发 `/settop`（或在设置页顶部置顶卡片填直链）开启全宽圆角名片横幅，黑胶留声机同步提至右栏首屏；开启「神评楼中楼签名」后，名片右上角点 `✎` 即可 2 秒随时改上面和下面两句（自带 6 套梗模板），访客可点 `♡ +1` 或点「回复」直达私聊。
- **首条外链静默拦截 & 本地 D1 自学习**：陌生人首条带外链或多特征推销直接静默收进 **30 天可恢复拦截箱**（零通知群打扰，误拦一键补发）；本地 D1 随站长日常审核自动学习广告特征，无需任何外部 LLM API，永不擅自拉黑。
- **站长专属 API 额度看板（默认关闭）**：在小站页以 20 格半格进度条查看 Fish Audio / DeepSeek / OpenRouter / New-API 网关及手动额度，密钥独立存服务端 `quota:keys` 或 `QUOTA_KEY_*` Secret，访客完全不可见。

### 2 · 面板内直接聊天与手机相册选图发图

<div align="center">
  <img src="docs/assets/demo-chat.webp" alt="面板内直接聊天、相册选图发送与管理群话题同步" width="94%" />
</div>

- 点开任意访客资料卡的 **「💬 聊过」** 即可查看双向对话气泡，**直接在小程序内打字、从手机相册选图（JPG / PNG / WebP / GIF，单张 ≤ 10 MB）发送、渲染静/动态/视频贴纸并一键双向撤回**；接入 Cloudflare D1 后同步提速 400%+，支持无限历史翻页与站内全文搜索。
- **免建群开箱可用**：配好 `ADMIN_IDS` 即可用 Bot 私聊直推（引用推送回复），高频用户可在私密话题群发 `/bind` 切换为独立话题收件箱（支持 `/del` 撤回）；双向同步 Emoji 表情回应，图片与链接自动分类归档。

### 3 · 陌生人首次 `/start` 表情包双题验证（答错换新题）

<div align="center">
  <img src="docs/assets/demo-verify.webp" alt="陌生人首次 /start 进门表情包看图验证、答错换新题与自动回复" width="94%" />
</div>

- 保存欢迎语自动同步至 Telegram 顶部介绍框；陌生人点「开始」发 `/start` 立即出题：私聊发 `/add` 三秒（或在面板点 **「面板添加」** 拉贴纸包）即可用**静态 / 动态贴纸**出专属看图题。
- **答错洗牌 + 原子锁**：多题立刻换新贴纸、单题按钮重排，题底附防脚本蜜罐陷阱（默认冷却防误触，切拉黑亦可在访客列表一键解封）；通过后 1–3650 天免验证直通私聊，并支持**忙碌/离线自动回复与最多 50 条关键词秒回**。

### 4 · 0.2 秒启动个人面板 & 像素无级昼夜滑块

<div align="center">
  <img src="docs/assets/demo-panel.webp" alt="玫瑰瓷个人面板、站内黑胶留声机、像素无级昼夜调光与多协议探针" width="94%" />
</div>

- **5 套低饱和瓷感主题 + 无级昼夜滑块**：顶栏像素小兔子滑块支持在白天 / 黄昏 / 深夜间任意停靠并实时平滑调光，内置玫瑰瓷 / 海盐晴蓝 / 青瓷竹韵 / 暮紫云纱 / 极简墨白与液态磨砂玻璃底栏；支持 `/set` 秒换动态贴纸主徽章、12 张内置场景动图与 4 款可选像素小宠物（默认关闭）。
- **多协议探针 & 双层小站**：内置 **Komari（含各线路延迟与丢包）/ 哪吒（v1·v0）/ NodeGet / 通用 JSON** 探针以及 **公开 / 🔒 仅我可见** 双层书签。

### 5 · 零指令随身歌单：转发音频 → 自动成单 & 原音质直发

<div align="center">
  <img src="docs/assets/demo-music.webp" alt="转发音频自动成歌单、站内试听与原音质直发演示" width="94%" />
</div>

- 把任意 Telegram 原生音频（频道 / 群聊 / 音乐 Bot，支持多选）转发给自己的机器人私聊即可自动生成名片 **「🎵 最近在听」**（没收歌自动隐藏）；≤20MB 站内迷你黑胶跨页不断播，超 20MB 无损自动切 **「🎧 私聊听」** 零流量直发原音质。

### 6 · 全端自适应（iOS / Android 窄屏 · 折叠屏 · iPad · 桌面）& 中英双语

自动适配 iOS / Android（含 360px 窄屏）与大屏折叠屏（iPhone Duo、iPad、桌面宽屏）：大屏下告别 520px 居中留白，名片、访客 Split View 直聊、小站、探针与设置侧边栏自动双栏展开；面板原生支持简体中文 / English 双语（自动跟随系统 + 顶栏 `EN / 中` 随时切换），窄屏英文零溢出。

<div align="center">
  <img src="docs/assets/duo/duo-before-after.webp" alt="折叠屏与大屏原生双栏适配前后对比：告别居中大留白、站内黑胶与液态玻璃底栏" width="96%" />
</div>

<details>
<summary><b>📱 展开查看更多高清实机画廊（v2.6.1 名片与神评 / API 额度与本地 AI 拦截箱 / 探针 / 主题设置 / 四大菜单）</b></summary>

<br />
<div align="center">
  <p><b>🖼️ v2.6.1 新版名片：<code>/settop</code> 顶部三联横幅 · 神评楼中楼互动签名 & 首屏黑胶留声机</b></p>
  <img src="docs/assets/duo/duo-v26-card-comment.webp" alt="v2.6.1 名片顶部图片横幅、神评楼中楼互动签名、快捷改词弹窗与首屏黑胶留声机" width="96%" />
  <br /><br />
  <p><b>📊 v2.6.1 站长工具箱：管理员专属 API 额度看板 · 首条外链静默拦截 & 30 天拦截箱（本地 D1 AI）</b></p>
  <img src="docs/assets/duo/duo-v26-quota-ai.webp" alt="v2.6.1 站长专属 API 额度看板与 30 天可恢复拦截箱、本地 D1 AI 自学习面板" width="96%" />
  <br /><br />
  <p><b>🛡️ 防广告全家桶：表情包题库 · 五层护盾 · 6 组屏蔽词预设 & Split View 直聊</b></p>
  <img src="docs/assets/duo/duo-shield-all.webp" alt="防广告全家桶：表情包题库、五层护盾、6 组屏蔽词预设与 Split View 直聊" width="96%" />
  <br /><br />
  <p><b>📡 双列多线路探针 & 顶栏可拖动昼夜滑块</b></p>
  <img src="docs/assets/duo/duo-probe-daynight.webp" alt="双列多线路探针与深夜星空小站可拖动昼夜滑块" width="96%" />
  <br /><br />
  <p><b>🎨 5 套瓷感主题 · 留声机与小宠物开关 · 12 张场景动图 & D1 一键同步</b></p>
  <img src="docs/assets/duo/duo-visuals-details.webp" alt="5 套瓷感主题、留声机与小宠物开关、12 张场景动图与 D1 一键同步" width="96%" />
  <br /><br />
  <p><b>🪪 浅/深色二维码名片分享海报 · <code>/set</code> 自定义贴纸徽章 · 站内版本更新</b></p>
  <img src="docs/assets/showcase-share.png" alt="浅色与深色玫瑰瓷名片二维码分享海报" width="96%" />
  <br /><br />
  <img src="docs/assets/showcase-badges.png" alt="名片自定义贴纸徽章与场景动图弹窗" width="96%" />
  <br /><br />
  <img src="docs/assets/showcase-updater.png" alt="Fork 部署新版站内检查、意见反馈与一键同步更新" width="96%" />
  <br /><br />
  <p><b>📱 竖屏四大菜单实机（名片 · 小站 · 探针 · 暗黑主题与图片归档）</b></p>
  <img src="docs/assets/preview-row1.png" alt="1 名片与来信礼仪 · 2 公开与私密双层小站" width="96%" />
  <br /><br />
  <img src="docs/assets/preview-row2.png" alt="3 多合一节点探针 · 4 访客与五层防广告管理" width="96%" />
  <br /><br />
  <img src="docs/assets/preview-row3.png" alt="暗黑玫瑰瓷主题 · 往来图片相簿与链接分类归档" width="96%" />
</div>
</details>

---

## <img src="docs/assets/stickers/rose.webp" width="24" height="24" align="absmiddle" /> 五层防骚扰架构 & 5 种人机验证

<div align="center">
  <img src="docs/assets/shield-5layers.png" alt="RosePanel 五层防广告护盾思维导图：CAS 联防、风险去混淆、5 种人机验证与蜜罐、新访客观察期审核、防编辑偷改守卫" width="100%" />
  <br /><br />
  <img src="docs/assets/duo/showcase-curve-verify.webp" alt="v2.3.0 本地自托管曲线缺口拖拽验证：浅色待拖与暗黑拼合通过" width="88%" />
</div>

在小程序 **⚙️ 设置 → 防骚扰验证** 可一键切换 5 种模式（或一键关闭直转），容错次数、冷却时长、免验证天数、**高危广告免 Key 自动升级强验证**、**新访客观察期（支持域名白名单、放行按序补发不丢消息）**与 **6 组广告短语屏蔽词预设（默认不选，按需点选或整组添加）**全可视化配置：

| 验证模式 | 原理与体验 | 防刷与防绕过 |
| :--- | :--- | :--- |
| **〰️ 曲线缺口拖拽（免 Key 高防）** | Workers 本地零外部依赖实时生成多折断线 PNG，拖动弯曲碎片补全缺口（触屏自动上浮避拇指），**未配 Turnstile 密钥时高危广告自动升级至此模式** | 同色同粗干扰断弧 + 坐标仅存服务端 + 耗时与轨迹核验；绑定 D1 支持跨实例原子单次 `nonce` 与原子失败计数 |
| **🎭 表情包看图猜题（私房推荐）** | 私聊发 `/add` 或面板拉贴纸包，用收藏动图/静图出趣味题，**真人一眼秒过** | 答错洗牌 + 步骤原子锁防并发扫格 + 蜜罐与静默冷却，通过后自动清理贴纸 |
| **🎯 Emoji 找茬 / 点选（默认）** | 3×3 纯图标按钮随机交替出题（8 同 1 异或中文点选），**0 延迟秒过** | 错 1 次换题打乱 + 原子并发锁，连错达上限（默认 2 次）静默冷却 |
| **📝 常识题库** | 本地 2×2 常识问答按钮，零外部依赖 | 错 1 次换题重排 + 原子防并发 + 蜜罐与静默冷却 |
| **🛡️ CF Turnstile 严格模式** | 遇定向扫号攻击时一键开启，内嵌 WebApp 完成 Cloudflare `siteverify` 核验 | 未配密钥时自动回退至本地曲线缺口拖拽验证防卡死 |

---

## <img src="docs/assets/stickers/bag.webp" width="20" height="20" align="absmiddle" /> 模块化按需选配

未启用的模块完全隐藏、零额外请求，轻量化防广告机器人或全功能个人主页随心组合：

| 模块 | 默认状态 | 开启条件 | 说明 |
| :--- | :---: | :--- | :--- |
| **🪪 个人名片 + 🌐 双层小站** | 核心必选 | `BOT_TOKEN` + `TOPIC_MAP` KV | 0.2 秒个人面板、5 套瓷感主题与毛玻璃底栏、昼夜滑块、动态贴纸徽章、12 张内置场景动图、转发音频歌单、双层小站、分享海报与来源统计 |
| **👤 双向私聊 + 五层反广告护盾** | 按需选配 | 配好 `ADMIN_IDS` 即开（Bot 私聊直推），或话题群 `/bind` | 免建群收发私信、面板直聊发图与撤回（接 D1 提速 400%+ 与全文搜索）、待回复跟踪、表情回应同步、图片/链接归档、CAS + 5 种验证 + 观察期 |
| **📡 多协议节点探针** | 按需选配 | 小程序内选类型并填地址 | Komari（含各线路延迟与丢包）/ 哪吒 (v1·v0) / NodeGet / 通用 JSON，支持「仅自己可见」与可选掉线/高负载告警 |
| **🛡️ CF Turnstile 严格验证** | 按需选配 | 填入 `TURNSTILE_SITE_KEY` & `SECRET` | 高危广告自动升级核验，或在设置里手动切换 |
| **🌸 群签到积分与徽章系统** | 按需选配 | `ENABLE_CHECKIN="true"` 或设置一键开 | 个人名片模式默认关闭，群社区部署时一键开启 |

---

<a id="deploy"></a>
<a id="-极简部署免费上线"></a>
## <img src="docs/assets/stickers/comet.webp" width="22" height="22" align="absmiddle" /> 极简部署（免费上线）

> 零基础首次部署约 **10～20 分钟**；老手或已有其他 TG 私聊机器人（如 `nfd` / `telegram_private_chatbot`）沿用原 Token 约 **3～5 分钟**即可切过来。需要更细图文步骤请打开 **[零基础保姆教程](docs/SETUP_GUIDE.md)**。

### 动手前：1 分钟先备齐这 4 样（其他全部自动建好）

| 要准备的东西 | Cloudflare 变量类型 | 从哪里拿（1 分钟备齐） | ⚠️ 避坑重点 |
| :--- | :---: | :--- | :--- |
| **`BOT_TOKEN`** | **Secret（加密）** | TG 搜索官方蓝标 **[@BotFather](https://t.me/BotFather)** → 发 `/newbot` 按提示建机器人拿到（已有发 `/mybots → API Token`） | **切勿发到公开群或提交到 GitHub** |
| **`BOT_USERNAME`** | **Text（文本）** | 刚在 `@BotFather` 给机器人起的英文用户名（以 `bot` 结尾，如 `my_rose_bot`） | **不要带开头的 `@`** |
| **`ADMIN_IDS`** | **Text（文本）** | TG 搜索 **[@userinfobot](https://t.me/userinfobot)** 点 **Start**，复制 `Id:` 后的**纯数字**（如 `1234567890`） | 是**你本人**的数字 ID；**务必选 Text 不能选 Secret**，否则看不到 ⚙️ 设置 |
| **`WEBHOOK_SECRET`** | **Secret（加密）** | **不用去任何后台找！自己随手编一串密码即可**（如 `rose2026pass`） | 仅用**字母、数字、`-`、`_`**（勿含空格或 `& ? #`），第 4 步激活要用到 |

### 方式一：Fork 网页零环境部署（最推荐 ★ · 4 步上线）

1. **先 Fork 仓库**：点本页右上角 **Fork** 复制到自己的 GitHub 账号下（只有 Fork 部署支持后续面板内一键同步更新）。
2. **导入 Cloudflare 部署**：打开 Cloudflare Dashboard → **Workers & Pages → Create → Workers → Import a repository**，选刚 Fork 的仓库，保持 **Build command** 为 `npm run build`、**Deploy command** 为 `npx wrangler deploy`，点 **Save and Deploy**（首次部署会自动建好 `TOPIC_MAP` KV 与 `rose-panel-bot` D1 数据库）。
3. **填入上面的 4 个变量**：进入 Worker **Settings → Variables & Bindings**，把刚备齐的 4 项按上表类型（**Secret / Text**）逐一填入并点击 **Deploy / Save**。
4. **打开 `/setup` 激活上线**：浏览器访问一次：
   ```text
   https://<你的Worker域名>/setup?secret=<你的WEBHOOK_SECRET>
   ```
   看到 **`"ok": true`** 就 **🎉 正式上线了！** 回到 Telegram **私聊你的 Bot 发一次 `/start`**，即可免建群收发私信、点左下角打开个人面板。

<details>
<summary><b>✨ 上线后可选进阶（/newapp 群内直达 · /bind 话题群 · 老机器人迁移 · 手动补绑 D1）</b></summary>

- **让分享海报二维码与群内按钮直达面板（推荐）**：去 `@BotFather` 发 `/newapp`，URL 填 `https://<你的Worker域名>/`，短名填 `panel`（并在 Cloudflare 填 Text 变量 `APP_SHORT_NAME = panel`）。
- **高频私信分独立话题（可选）**：新建开启 **「话题 (Topics)」** 的私密群 → 拉 Bot 当管理员（勾选管理话题 & 删除消息）→ 群内发一句 **`/bind`** 即可自动切换（随时 `/unbind` 退回私聊直推）。
- **已有其他 TG 私聊机器人（如 `nfd` / `telegram_private_chatbot`）**：无需重申 Bot 或建新群，新建 Worker 沿用原 `BOT_TOKEN` / `ADMIN_IDS` 并自设 `WEBHOOK_SECRET`，访问 `/setup` 后在原群发 `/bind` 即可接管（`telegram_private_chatbot` 用户可绑定原 `TOPIC_MAP` KV 保留黑名单与话题映射）。
- **Bindings 里没看到 `DB`**：可按 [手动绑定 D1 步骤](docs/SETUP_GUIDE.md#d1-storage) 30 秒补绑（不绑也会自动走 KV，完全不影响使用）。
</details>

### 方式二：AI 按需部署（Antigravity / Claude Code / Codex / Cursor）

仓库根目录内置标准 **[AGENTS.md](AGENTS.md)**，把仓库丢给 AI 助手直接说：

```text
请阅读仓库里的 AGENTS.md，先询问我需要开启哪些模块（或选择轻量化安装），再帮我一步步部署 RosePanel Bot。
```

<details>
<summary><b>💻 方式三 / 四：开发者终端 CLI、Linux VPS、Docker 与纯自托管命令</b></summary>

#### 本地终端 5 行速通（macOS / Windows / Linux 通用，需 Node.js 20+）
```bash
git clone https://github.com/mango0114/rose-panel-bot.git && cd rose-panel-bot && npm ci
npx wrangler login
npm run build && npx wrangler deploy --var ADMIN_IDS:你的数字UID --var BOT_USERNAME:你的Bot用户名
npx wrangler secret put BOT_TOKEN && npx wrangler secret put WEBHOOK_SECRET
curl -s "https://<你的Worker域名>/setup?secret=<你的WEBHOOK_SECRET>"
```

#### 无浏览器 Linux VPS 推送到 Cloudflare
```bash
git clone https://github.com/mango0114/rose-panel-bot.git && cd rose-panel-bot && npm ci
export CLOUDFLARE_API_TOKEN="你的_Cloudflare_API_Token"
npm run build && npx wrangler deploy --var ADMIN_IDS:你的数字UID --var BOT_USERNAME:你的Bot用户名
echo "你的_BOT_TOKEN" | npx wrangler secret put BOT_TOKEN
echo "你的随机_WEBHOOK_SECRET" | npx wrangler secret put WEBHOOK_SECRET
curl -s "https://<你的Worker域名>/setup?secret=<你的WEBHOOK_SECRET>"
```

#### Docker 一行部署
```bash
git clone https://github.com/mango0114/rose-panel-bot.git && cd rose-panel-bot
docker run --rm -it -v "$PWD":/app -w /app -e CLOUDFLARE_API_TOKEN="你的_API_Token" node:22-alpine \
  sh -c "npm ci && npm run build && npx wrangler deploy --var ADMIN_IDS:你的数字UID --var BOT_USERNAME:你的Bot用户名"
```

#### 纯 VPS 自托管（配合 Caddy 自动 HTTPS）
```bash
npm ci && npm run build && cp .dev.vars.example .dev.vars
npx wrangler dev --ip 127.0.0.1 --port 8787 --persist-to ./.wrangler/state --show-interactive-dev-session=false
```
再用 Caddy 反向代理 `reverse_proxy 127.0.0.1:8787` 绑定 HTTPS 域名即可。
</details>

---

<a id="upgrade"></a>
## <img src="docs/assets/stickers/butterfly.webp" width="22" height="22" align="absmiddle" /> 老用户升级（数据 100% 保留）

> [!WARNING]
> ① **切勿新建 Worker 或重新点击一键部署按钮**，否则会建出全新的空实例；  
> ② **同一 Cloudflare 账号下部署 2 个及以上实例**时，请修改各自仓库 `wrangler.toml` 中的 `database_name`（如 `rose-panel-bot-2`），避免共用同一个 D1 数据库。

- **🔀 Fork 部署用户（最简单）**：打开小程序 **⚙️ 设置 → 版本更新** 点 **「检查新版本」**；填好 `你的用户名/rose-panel-bot` 后点 **「前往我的 Fork 点 Sync fork」**（零密钥），或填单仓 Fine-grained Token 点 **「一键同步 Fork 并触发云端更新」**，约 30 秒云端重建上线。KV 数据原样保留，绑定 D1 后聊天记录自动按需迁移。
- **🤖 AI 部署用户**：发给 AI 助手：
  ```text
  请阅读 https://github.com/mango0114/rose-panel-bot 的 AGENTS.md，帮我把之前部署的 RosePanel Bot 升级到最新版：把上游最新代码合并进我自己的 GitHub 仓库并推送，让 Cloudflare 自动重建。不要新建 Worker、KV 或 Bot；如果必须用 wrangler 部署，先确认 Worker 名称和 wrangler.toml 里的 KV ID 与我原来的一致并用 --keep-vars。
  ```
- **💻 本地 CLI 用户**：执行 `git pull && npm ci && npm run build && npx wrangler deploy --keep-vars`。

---

<details>
<summary><b>⚙️ 展开查看环境变量一览与常用指令速查</b></summary>

### 环境变量一览

| 变量名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `TOPIC_MAP` | KV Binding | ✅ | 持久化面板配置、小站、访客资料与验证状态、签到数据（未绑定 `DB` 时同时承载聊天记录） |
| `DB` | D1 Binding | 推荐 | 绑定名为 `rose-panel-bot` 的 Cloudflare D1 数据库，无限存储聊天记录、大幅节省每日 KV 写入配额并启用严格跨实例原子并发锁 |
| `BOT_TOKEN` | Secret | ✅ | `@BotFather` 颁发的 Telegram Bot Token |
| `ADMIN_IDS` | Text | ✅ | 站长数字 UID，多个用英文逗号分隔（`<0.1ms` 内存极速鉴权） |
| `WEBHOOK_SECRET` | Secret | ✅ | 随机密钥，保护 Webhook（含 `/` 与 `/webhook`）与 `/setup` |
| `BOT_USERNAME` | Text | 推荐 | 机器人用户名（不含 `@`） |
| `APP_SHORT_NAME` | Text | 推荐 | BotFather `/newapp` 设置的小程序短名（如 `panel`） |
| `SUPERGROUP_ID` | Text | 可选 | 话题通知群 ID（不绑群时自动走 Bot 私聊直推；高频用户推荐话题群 `/bind`） |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET` | Text / Secret | 可选 | 开启 CF Turnstile 严格验证模式时填写 |
| `PROBE_PROVIDER` / `PROBE_URL` / `PROBE_API_KEY` | Text / Secret | 可选 | 探针类型（`komari`/`nezha`/`nodeget`/`json`）、地址与私有凭证（也可在小程序内填） |
| `QUOTA_KEY_*` | Secret | 可选 | 开启「管理员 API 额度看板」时，进阶用户可通过 Cloudflare Secret 注入高价值 API Key（也可直接存在服务端 `quota:keys`） |

### 常用指令

- **通用**：`/start` · `/panel` · `/me` · `/checkin`（群社区模式）· `/rank`（群社区模式）
- **站长私聊**：`/set`（换动态贴纸主徽章）· `/settop`（设/清除名片顶部图片签名横幅）· `/setbg`（上传/清除自定义壁纸，最多 12 张）· `/add`（录入贴纸验证题）· `/resetbadge` · `/cancel`；私聊直推模式下引用推送消息可直接发 `/del` `/info` `/ban` `/unban` `/trust` `/reset` `/close` `/open`
- **通知群话题内（可选）**：`/bind`（一键绑群）· `/unbind`（退回私聊直推）· `/del`（撤回私聊）· `/info` · `/ban` · `/unban` · `/trust` · `/reset` · `/close` · `/open`
</details>

---

<a id="privacy"></a>
## <img src="docs/assets/stickers/lock.webp" width="22" height="22" align="absmiddle" /> 你的数据与安全

- **零数据收集、零第三方中转**：所有 Bot Token、面板设置、私密小站、访客档案与聊天记录 **100% 保存在你自己的 Cloudflare Workers + KV / D1** 中，不经过作者或任何第三方服务器。
- **最小化外联**：除 Telegram 官方 Bot API 外，仅在对应功能开启时请求公开只读的 CAS 反垃圾名单、Cloudflare Turnstile 校验证书或 GitHub 公开 Release 接口。
- **全链路权限隔离**：Mini App 全部接口校验 Telegram `initData` HMAC-SHA256 签名；访客聊天照片与贴纸使用短效签名代理，`/api/sticker` 与 `/api/avatar` 严格限制白名单与隐私模式；`BOT_TOKEN` 绝不下发前端。

---

<a id="faq"></a>
## <img src="docs/assets/stickers/ok.webp" width="22" height="22" align="absmiddle" /> 常见问题

<details>
<summary><b>没有 Telegram 大会员（Premium）关不掉主号私聊，部署了还有用吗？</b></summary>

先说实话：Telegram 的「仅联系人/会员可私聊」确实是 Premium 专属开关，如果拿免费主号天天在公开大群发言，同群爬虫仍能直接私信你主号。但非会员通过以下用法依然非常实用（面板「名片 → 分享」和「⚙️ 设置 → 欢迎与回复」内已内置一键复制模板）：
1. **隐身主号防站外爬虫（核心用法）**：**删掉主号 `@username`**、关闭手机号查找与转发消息溯源，在论坛签名 / GitHub / 博客 / 频道等所有公开场合**只留 `@你的机器人`**——站外爬虫根本找不到你主号，陌生人想找你必须先过五层防广告盾，且双向聊天全程不暴露你的真实主号 UID / 用户名 / 头像。
2. **个人简介 / 个人频道入口**：免费号 70 字简介同样支持原生可点击的 **`@你的机器人`** 蓝字，也可免费在「设置 → 个人资料 → 频道」挂载一个 1 人频道置顶名片和链接。
3. **大小号隔离 + 自动回复接待台**：公开大群用小号混，主号挂机器人对外接待，支持忙碌自动回复与 50 条关键词秒回。
4. **自用私有控制台**：就算完全不对外放，把机器人置顶在聊天列表，随时点开看 VPS 实时探针（含账单与 12 格延迟条）、收私密书签、听歌和换随机壁纸，跟有没有会员完全无关。
</details>

<details>
<summary><b>不建群能用吗？跟话题群模式有什么区别？</b></summary>

完全可以不建群！只要填好 `ADMIN_IDS`，陌生人通过验证后的私信会直接推送到你和机器人的私聊里，引用推送消息即可回复或发 `/ban` `/info` `/del`，也能在面板「💬 聊过」里直接聊天发图。如果私信量很大、希望按访客分独立话题和 0 延迟收发，随时建个开启 Topics 的私密群发一句 `/bind` 即可切换。
</details>

<details>
<summary><b>打开面板看不到右上角 ⚙️ 设置图标，或者 `/setup` 后 Bot 不回复？</b></summary>

1. **看不到 ⚙️ 设置**：99% 是 `ADMIN_IDS` 错选成了 Secret（必须选 **Text**），或填成了 Bot 自己的 ID 而不是你本人的数字 UID。
2. **Bot 不回复**：确认已经访问过一次 `https://<你的Worker域名>/setup?secret=<你的WEBHOOK_SECRET>` 且返回 `"ok": true`；如果使用 `*.workers.dev`，部分地区需在本地开代理打开面板，Telegram 服务器访问 Webhook 不受本地网络影响。
</details>

<details>
<summary><b>Cloudflare 免费版每日 1,000 次 KV 写入会不会超？</b></summary>

强烈建议保持默认的 **Cloudflare D1（`DB`）绑定**（Wrangler v4 会自动创建）：接入 D1 后聊天记录、消息映射、限流原子锁、屏蔽词拦截统计全部走 D1（免费版每日 10 万次写入），普通日常使用几乎零 KV 写入；即使不绑 D1 纯走 KV，站长日常打开面板也仅消耗 2 次 KV 读取、0 次写入，且内置了屏蔽词冷却去重防止刷爆额度。
</details>

<details>
<summary><b>为什么必须先 Fork 再导入，不建议用 Cloudflare 一键部署按钮？</b></summary>

Cloudflare 官方「Deploy to Cloudflare」按钮建的是脱离上游的独立仓库副本，没有 GitHub `Sync fork` 按钮，也无法在面板里一键同步升级；先点本页右上角 **Fork** 再导入只需要多点一下，以后每次发新版本都能 30 秒一键同步且数据 100% 保留。
</details>

<details>
<summary><b>同一个 Cloudflare 账号部署多个机器人，怎么避免数据串库？</b></summary>

把第二个仓库的 `wrangler.toml` 里的 `name` 和 `database_name` 都改成独立名字（例如 `rose-panel-bot-2`），并为其创建独立的 `TOPIC_MAP` KV 命名空间即可彻底隔离。
</details>

<details>
<summary><b>探针连不上，或者国内延迟线路不显示怎么办？</b></summary>

1. 确认探针地址可从公网 HTTPS 访问（Cloudflare Workers 无法直连被 CF 防火墙拦截或自签证书源站）；私有面板在设置里填入对应的 API Key / Token 并点「测试探针连接」。
2. 各线路延迟与丢包目前支持 **Komari**（需在 Komari 后台为节点配置好「延迟监测 / Ping Tasks」任务后自动展示）。
</details>

---

## <img src="docs/assets/stickers/flower.webp" width="22" height="22" align="absmiddle" /> 反馈与致谢

- **反馈与建议**：遇到部署问题、Bug 或功能建议，欢迎提交 **[GitHub Issues](https://github.com/mango0114/rose-panel-bot/issues/new/choose)**（提交时请勿粘贴 `BOT_TOKEN`、`WEBHOOK_SECRET` 等敏感凭证）。
- **协议兼容与开源栈**：[Komari Monitor](https://github.com/komari-monitor/komari) · [Combot Anti-Spam (CAS)](https://cas.chat/) · [jikssha/telegram_private_chatbot](https://github.com/jikssha/telegram_private_chatbot) · [Cloudflare Workers](https://workers.cloudflare.com/) · [React](https://react.dev/) · [Vite](https://vitejs.dev/) · [Lucide Icons](https://lucide.dev/) · [lottie-web](https://github.com/airbnb/lottie-web)
- **社区交流**：[LINUX DO](https://linux.do/) · [NodeSeek](https://www.nodeseek.com/)

---

<a id="sponsor"></a>
## <img src="docs/assets/stickers/heart.webp" width="24" height="24" align="absmiddle" /> 支持 RosePanel

<div align="center">

<sub>🌹 🌹 🌹</sub>

RosePanel Bot **免费、开源、零数据收集**。<br />
如果它帮你挡掉了恼人的 TG 广告骚扰，或者让你收获了一块称心的个人面板，欢迎请作者吃颗糖 / 投喂一点 AI 算力 🍬<br />
你的鼓励是持续迭代的动力。

<p>
  <a href="https://afdian.com/a/rose99"><img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-%E8%AF%B7%E4%BD%9C%E8%80%85%E5%90%83%E9%A2%97%E7%B3%96-6759A8?style=for-the-badge&logo=buymeacoffee&logoColor=white&labelColor=2E3136" alt="爱发电赞助" /></a>
  <img src="https://img.shields.io/badge/USDT-BEP20-2D8A68?style=for-the-badge&logo=tether&logoColor=white&labelColor=2E3136" alt="USDT BEP20" />
</p>

| 爱发电（微信 / 支付宝） | USDT（BNB Smart Chain / BEP20） | 支付宝口令红包（零手续费） |
| :---: | :---: | :---: |
| [**afdian.com/a/rose99**](https://afdian.com/a/rose99)<br /><sub>按月赞助或一次性支持<br />留言昵称即可上赞助墙</sub> | <img src="docs/assets/usdt-bep20.png" width="160" alt="USDT BEP20 收款二维码" /><br /><code>0x4e93f3cbdd3f36c9c1d78cf89aa9d0e065dd5e7d</code> | 私聊 [**@Rose202_bot**](https://t.me/Rose202_bot)<br /><sub>发任意金额口令 + 昵称留言<br />支持匿名，保护双方隐私</sub> |

<sub>转账 USDT 前请务必核对网络为 <b>BEP20（BNB Smart Chain）</b>、地址完全一致，其他网络或币种转入可能无法找回。<br />点一颗 ⭐ Star、分享给朋友或提交改进建议，同样是莫大的支持。</sub>

</div>

<br />

<details open>
<summary><b>🏆 赞助者名单（感谢每一位支持者 🌸）</b></summary>

| 序号 | 赞助者 | 金额 | 留言 |
| :---: | :---: | :---: | :--- |
| 1 | 匿名 | ¥6.66 | 机器人很好用，感谢 |

</details>

---

## <img src="docs/assets/stickers/star.webp" width="22" height="22" align="absmiddle" /> Star History

<a href="https://www.star-history.com/#mango0114/rose-panel-bot&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=mango0114/rose-panel-bot&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=mango0114/rose-panel-bot&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=mango0114/rose-panel-bot&type=Date" width="100%" />
 </picture>
</a>

---

## <img src="docs/assets/stickers/hug.webp" width="22" height="22" align="absmiddle" /> 贡献者

<a href="https://github.com/mango0114/rose-panel-bot/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=mango0114/rose-panel-bot&columns=12" alt="Contributors" />
</a>

---

<div align="center">
  <br />
  <img src="docs/assets/stickers/star.webp" width="20" height="20" align="absmiddle" /> <b>如果这个项目对您有帮助，请给个 Star 支持一下！</b> <img src="docs/assets/stickers/sakura.webp" width="20" height="20" align="absmiddle" /><br /><br />
  <sub>MIT License © 2026 <a href="https://github.com/mango0114">mango0114</a></sub>
</div>
