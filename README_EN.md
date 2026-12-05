<div align="center">

<img src="docs/assets/banner-en.webp" alt="RosePanel Bot Banner" width="100%" />

**Zero-group anti-spam Telegram PM bot where you chat, view stickers, and send photos right inside a 0.2s personal panel.**  
Responsive dual-column layout across phones, foldables, iPad, and desktop — hosted free on Cloudflare Workers.

✨ **[v2.6.1](CHANGELOG.md) `/settop` Profile Banner · Comment-Reply Signature · Silent 1st-Link Hold & Local D1 AI Learner · Owner API Quota Board**

[![Latest Release](https://img.shields.io/github/v/release/mango0114/rose-panel-bot?label=Release&logo=github&logoColor=white&labelColor=2E3136&color=A32952)](https://github.com/mango0114/rose-panel-bot/releases/latest)
[![Stars](https://img.shields.io/github/stars/mango0114/rose-panel-bot?label=Stars&logo=github&logoColor=white&labelColor=2E3136&color=E56B92)](https://github.com/mango0114/rose-panel-bot/stargazers)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-%40Rose202__bot-C93B6B?logo=telegram&logoColor=white&labelColor=2E3136)](https://t.me/Rose202_bot)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-D96B27?logo=cloudflare&logoColor=white&labelColor=2E3136)](https://workers.cloudflare.com/)
[![Telegram Mini App](https://img.shields.io/badge/Telegram-Mini%20App-2C82A9?logo=telegram&logoColor=white&labelColor=2E3136)](https://core.telegram.org/bots/webapps)
[![License: MIT](https://img.shields.io/badge/License-MIT-525D73?labelColor=2E3136)](LICENSE)

<p>
  <a href="#sponsor"><img src="https://img.shields.io/badge/Support%20RosePanel-Free%20%26%20Open%20Source-B0436E?style=for-the-badge&logo=githubsponsors&logoColor=white&labelColor=2E3136" alt="Support RosePanel" /></a>
  <a href="https://afdian.com/a/rose99"><img src="https://img.shields.io/badge/Afdian-Sponsor%20Creator-6759A8?style=for-the-badge&logo=buymeacoffee&logoColor=white&labelColor=2E3136" alt="Sponsor on Afdian" /></a>
</p>

[🇨🇳 简体中文](README.md) · [🇭🇰 繁體中文](README_ZH_TW.md) · **🇺🇸 English**

[Quick Deploy](#deploy) · [Beginner Guide (ZH)](docs/SETUP_GUIDE.md) · [Live Demo](https://t.me/Rose202_bot) · [Upgrade](#upgrade) · [Changelog](CHANGELOG.md) · [FAQ](#faq) · ❤️ [**Sponsors**](#sponsor)

</div>

> [!TIP]
> **Always click `Fork` at the top right before importing into Cloudflare Workers**: only Fork-based deployments support 1-click in-panel Fork sync updates inside **⚙️ Settings → Updates** (100% KV / D1 data preserved).

---

## <img src="docs/assets/stickers/tulip.webp" width="22" height="22" align="absmiddle" /> What It Does

| Feature | At a Glance |
| :--- | :--- |
| **🛡️ 5-Layer Shield + Local D1 AI** | CAS blacklist, deep de-obfuscation, 5 verification modes (Curve Drag / Sticker Quiz / Emoji / Quiz / Turnstile), **silent 1st-message link holds, 30-day recovery inbox & zero-LLM local D1 self-learning** (never auto-bans; 3-FP auto circuit breaker) |
| **🪪 `/settop` Banner & Comment Signature** | Full-width rounded profile photo banner with focal picker & lightbox, plus an optional **Douyin/Xiaohongshu-style comment-reply signature** (`✎` 2-second quick edit, interactive local `♡ +1`, "Reply" DM shortcut) |
| **💬 Zero-Group PM & In-Panel Chat** | Push DMs straight to `ADMIN_IDS` or `/bind` a Forum Topic group; reply with photos & recall inside the panel (+400% faster on D1) |
| **🎵 Playlist & Above-the-Fold Turntable** | Forward Telegram audio to auto-build your playlist; ≤20MB streams in the right-column vinyl turntable, >20MB lossless auto-routes to Bot DM |
| **📡 Multi-Probe & Owner API Quota** | Komari (billing, 12-slot ping heatmap & packet loss), Nezha v1/v0, NodeGet & generic JSON; optional owner-only **API Quota Board** (Fish Audio / DeepSeek / OpenRouter / New-API / manual credits) |
| **🌐 Dual-Layer Sites · Wallpapers & Themes** | Public + server-isolated private bookmarks; adapts from phones to foldables, iPad & desktop with EN / 中文 toggle, `/setbg` random wallpapers & stepless daylight slider |
| **🌸 Group Check-in & Badges (Optional)** | Off by default with zero overhead; toggle on for `/checkin` streaks, 7 tiers, 8 SVG enamel badges & leaderboard |

---

## <img src="docs/assets/stickers/mail.webp" width="24" height="24" align="absmiddle" /> Live Demos

### 1 · v2.6.1 Full Walkthrough: `/settop` Banner · Comment-Reply Signature · API Quota & 30-Day Recovery Inbox

<div align="center">
  <img src="docs/assets/demo-v26-highlights.webp" alt="v2.6.1 HD animated walkthrough: /settop banner, interactive comment-reply signature, owner-only API quota board, and 30-day recoverable blocked logs with local D1 AI" width="96%" />
</div>

- **Profile Top Banner & Comment-Reply Signature**: Send `/settop` (or paste a URL in Settings) for an inset rounded photo banner and balanced above-the-fold vinyl turntable; toggle on the witty comment-reply card to edit top/bottom lines in 2 seconds via `✎` right on your card.
- **Silent 1st-Link Hold & Local D1 Self-Learning**: Stranger first-message links and multi-family promo blasts are held silently in a **30-day recoverable inbox** (zero group spam; 1-tap restore). Local D1 learns from your review decisions with zero external LLM APIs and never auto-bans.
- **Owner-Only API Quota Board (Off by Default)**: Track Fish Audio, DeepSeek, OpenRouter, New-API gateways, and manual credits with 20-cell half-step bars—keys stay isolated in server-side `quota:keys` or `QUOTA_KEY_*` Worker Secrets, invisible to visitors.

### 2 · In-Panel Direct Chat & Photo Sending

<div align="center">
  <img src="docs/assets/demo-chat.webp" alt="In-panel direct visitor chat, photo uploads, and Forum Topic sync" width="94%" />
</div>

- Open **💬 聊过** on any visitor card to read conversation bubbles, **send text or photos (JPG / PNG / WebP / GIF, ≤10 MB), view static/animated/video stickers, and 1-tap recall**; Cloudflare D1 boosts sync speed by 400%+ with unlimited pagination and full-history search.
- **Zero-group out of the box**: set `ADMIN_IDS` for Bot DM push & quote-reply, or send `/bind` in a private Forum Topic supergroup for isolated topics with `/del` recall and bidirectional Emoji reactions.

### 3 · First-Contact `/start` Sticker Verification

<div align="center">
  <img src="docs/assets/demo-verify.webp" alt="First-contact /start sticker quiz verification, reshuffle on wrong answer, and auto-reply" width="94%" />
</div>

- Saving your welcome message automatically syncs to Telegram's pre-Start description box; send `/add` (or browse sticker packs in-panel) to turn any static/animated sticker into a visual quiz.
- Wrong answers immediately reshuffle (protected by atomic step locks + honeypot cooldown), and verified visitors get 1–3650 days of direct PM access with busy/offline auto-reply and up to 50 keyword rules.

### 4 · 0.2-Second Personal Panel & Stepless Day/Night Slider

<div align="center">
  <img src="docs/assets/demo-panel.webp" alt="RosePanel personal card, in-panel vinyl turntable, stepless day/night slider, and server probe" width="94%" />
</div>

- **5 low-saturation porcelain themes** (`Rose Porcelain`, `Sea-Salt Blue`, `Celadon Bamboo`, `Dusk Lavender`, `Ink Mono`) with a frosted-glass bottom dock, draggable pixel bunny daylight slider, `/set` animated sticker emblems, 12 built-in status stickers, and 4 optional pixel pets (off by default).
- Built-in **Komari / Nezha (v1·v0) / NodeGet / generic JSON** server probe and **Public / 🔒 Private** site bookmarks.

### 5 · Zero-Command Audio Playlist & In-Panel Vinyl Turntable

<div align="center">
  <img src="docs/assets/demo-music.webp" alt="Forward Telegram audio to auto-build playlist with in-panel streaming and DM lossless fallback" width="94%" />
</div>

- Forward any Telegram audio file (multi-select supported) to your Bot DM to build your **🎵 最近在听** playlist (auto-hidden when empty); ≤20MB streams across tabs in the mini turntable while >20MB lossless tracks auto-route to **🎧 私聊听** via zero-egress `sendAudio`.

### 6 · Responsive Across Phones (iOS / Android), Foldables, iPad & Desktop + Bilingual UI

Adapts seamlessly from compact 360px iOS / Android screens to wide-screen foldables (iPhone Duo), iPad, and desktop — dual-column cards & Split View visitor chat on wide screens, with built-in Simplified Chinese / English UI (`Auto` + top-bar `EN / 中` toggle) and zero-overflow narrow-screen layouts.

<div align="center">
  <img src="docs/assets/duo/duo-before-after.webp" alt="Before and after wide-screen dual-column layout on foldables and tablets" width="96%" />
</div>

<details>
<summary><b>📱 Expand Full Screenshot Gallery (v2.6.1 Card & Comment / API Quota & Local AI / Probe / Themes / Mobile 4-Tab)</b></summary>

<br />
<div align="center">
  <p><b>🖼️ v2.6.1 Card Upgrade: <code>/settop</code> Triptych Banner · Comment-Reply Signature & Above-the-Fold Turntable</b></p>
  <img src="docs/assets/duo/duo-v26-card-comment.webp" alt="v2.6.1 Profile Top Banner, Interactive Comment-Reply Signature, Quick Edit Sheet, and Above-the-Fold Vinyl Turntable" width="96%" />
  <br /><br />
  <p><b>📊 v2.6.1 Owner Toolkit: Private API Quota Board · Silent 1st-Link Hold & 30-Day Recovery Inbox (Local D1 AI)</b></p>
  <img src="docs/assets/duo/duo-v26-quota-ai.webp" alt="v2.6.1 Owner-Only API Quota Board and 30-Day Recoverable Blocked Logs with Local D1 AI Self-Learning" width="96%" />
  <br /><br />
  <p><b>🛡️ Anti-Spam Suite: Sticker Quizzes · 5-Layer Shield · 6 Ad-Keyword Presets & Split View Chat</b></p>
  <img src="docs/assets/duo/duo-shield-all.webp" alt="Anti-Spam Suite: Sticker Quizzes, 5-Layer Shield, 6 Ad-Keyword Presets and Split View Chat" width="96%" />
  <br /><br />
  <p><b>📡 2-Column Multi-Protocol Probe & Draggable Day/Night Slider</b></p>
  <img src="docs/assets/duo/duo-probe-daynight.webp" alt="2-Column Multi-Protocol Probe and Midnight Sites with Draggable Day/Night Slider" width="96%" />
  <br /><br />
  <p><b>🎨 5 Porcelain Palettes · Turntable & Optional Pixel Pets · 12 Animated Statuses & D1 Sync</b></p>
  <img src="docs/assets/duo/duo-visuals-details.webp" alt="5 Porcelain Palettes, Turntable & Pixel Pets, 12 Animated Statuses and D1 1-Click Sync" width="96%" />
  <br /><br />
  <p><b>🪪 Light & Dark QR Share Posters · <code>/set</code> Custom Sticker Emblems · In-Panel 1-Click Fork Sync</b></p>
  <img src="docs/assets/showcase-share.png" alt="Light and dark rose-porcelain QR card share posters" width="96%" />
  <br /><br />
  <img src="docs/assets/showcase-badges.png" alt="Custom sticker emblem on Personal Card and animated status presets" width="96%" />
  <br /><br />
  <img src="docs/assets/showcase-updater.png" alt="In-panel update check, feedback entry, and one-click Fork sync" width="96%" />
  <br /><br />
  <p><b>📱 Mobile 4-Tab Gallery (Card · Sites · Probe · Dark Theme & Media Archive)</b></p>
  <img src="docs/assets/preview-row1.png" alt="1 Personal Card & Contact Etiquette · 2 Public & Private Sites" width="96%" />
  <br /><br />
  <img src="docs/assets/preview-row2.png" alt="3 Multi-Protocol Server Probe · 4 Visitors & 5-Layer Anti-Spam Shield" width="96%" />
  <br /><br />
  <img src="docs/assets/preview-row3.png" alt="Dark Rose-Obsidian Theme & Exchanged Photos Gallery" width="96%" />
</div>
</details>

---

## <img src="docs/assets/stickers/rose.webp" width="24" height="24" align="absmiddle" /> 5-Layer Anti-Spam Architecture & 5 Verification Modes

<div align="center">
  <img src="docs/assets/shield-5layers-en.png" alt="RosePanel 5-Layer Anti-Spam Shield Mindmap" width="100%" />
  <br /><br />
  <img src="docs/assets/duo/showcase-curve-verify.webp" alt="Self-Hosted Broken-Curve Drag-to-Connect Verification: Light pending and Dark solved" width="88%" />
</div>

Switch anytime inside **⚙️ Settings → 防骚扰验证** (or disable verification for direct forwarding), with visual controls for **Zero-Key High-Risk Auto-Escalation**, **New Visitor Probation** (holds links, `@username` mentions, contact info, or forwards for silent approval with domain allowlists and ordered replay), and **6 grouped ad-phrase blocked keyword presets**:

| Mode | Experience & Mechanism | Anti-Abuse Protection |
| :--- | :--- | :--- |
| **〰️ Broken-Curve Drag (Zero-Key High Defense)** | 100% self-hosted on Workers: dynamically renders 1.5× Retina indexed PNGs of a multi-bend broken curve & draggable missing segment (auto thumb-lift on touch). **Auto-triggers on high-risk spam whenever Turnstile keys are not set** | Same-color/width decoy broken arcs + server-only target coordinates + timing & drag sanity checks; D1 (`DB`) enforces cross-isolate atomic single-use nonces & failure budgets |
| **🎭 Custom Sticker Quiz (Recommended)** | Use `/add` or the in-panel pack browser to turn animated/static stickers into visual quizzes — **1s for humans** | Reshuffle on error + atomic step lock against concurrent blasts + honeypot & cooldown |
| **🎯 Emoji Odd-One-Out / Pick (Default)** | 3×3 pure-icon inline grid — **zero latency** | Reshuffles on mistake + atomic concurrency lock; consecutive failures trigger silent cooldown |
| **📝 Local Quiz** | 2×2 local commonsense buttons, zero external calls | New question with reshuffled options + atomic lock + honeypot & cooldown |
| **🛡️ CF Turnstile Strict Mode** | Native Cloudflare Turnstile inside Telegram WebApp with server-side `siteverify` | Auto-falls back to self-hosted Broken-Curve Drag if Turnstile keys aren't set |

---

<a id="deploy"></a>
## <img src="docs/assets/stickers/comet.webp" width="22" height="22" align="absmiddle" /> Fast Deploy (Free Tier)

> First-time setup takes ~**10–20 minutes** (~**3–5 minutes** if migrating an existing Telegram PM bot token).

### Before You Start: Prepare These 4 Values in 1 Minute

| Variable | Cloudflare Type | Where to Get It | ⚠️ Watch Out |
| :--- | :---: | :--- | :--- |
| **`BOT_TOKEN`** | **Secret** | Official **[@BotFather](https://t.me/BotFather)** → `/newbot` (or `/mybots → API Token`) | **Never share publicly or commit to GitHub** |
| **`BOT_USERNAME`** | **Text** | Your bot's username ending in `bot` (e.g., `my_rose_bot`) | **No leading `@`** |
| **`ADMIN_IDS`** | **Text** | Official **[@userinfobot](https://t.me/userinfobot)** → copy your numeric `Id:` | Your **own** numeric UID; **must be Text, not Secret** |
| **`WEBHOOK_SECRET`** | **Secret** | **Make up any password yourself** (e.g., `rose2026pass`) | Letters, digits, `-`, `_` only (no spaces or `& ? #`) |

### Option 1: Fork + Cloudflare Git Integration (Recommended ★ · 4 Steps)

1. **Fork this repository** via the top-right **Fork** button (required for 1-click in-panel Fork sync updates).
2. **Import into Cloudflare Workers**: Cloudflare Dashboard → **Workers & Pages → Create → Workers → Import a repository** → select your Fork → Build: `npm run build`, Deploy: `npx wrangler deploy` → **Save and Deploy** (Wrangler v4 auto-provisions `TOPIC_MAP` KV and `rose-panel-bot` D1).
3. **Add the 4 variables** in Worker **Settings → Variables & Bindings** with the exact types above (**Secret / Text**) and deploy.
4. **Activate once** in your browser:
   ```text
   https://<your-worker-domain>/setup?secret=<YOUR_WEBHOOK_SECRET>
   ```
   Seeing **`"ok": true`** means you're **🎉 live!** Message `/start` to your Bot to start receiving PMs and open your personal panel.

<details>
<summary><b>✨ Optional Post-Setup (/newapp Direct Links · /bind Forum Topics · AI & CLI Deploy)</b></summary>

- **Direct Mini App links & QR posters**: run `/newapp` in `@BotFather` with URL `https://<your-worker-domain>/` and short name `panel`, then add Text var `APP_SHORT_NAME = panel`.
- **High-volume Forum Topic inbox**: create a private group with **Topics** enabled, add your Bot as admin (Manage Topics + Delete Messages), and send `/bind` inside the group (`/unbind` switches back to Bot DM push).
- **AI-assisted deploy**: open this repo in Antigravity / Claude Code / Codex / Cursor and say: `Read AGENTS.md first, ask which modules I want, then deploy RosePanel Bot step by step.`
- **CLI deploy**:
  ```bash
  git clone https://github.com/mango0114/rose-panel-bot.git && cd rose-panel-bot && npm ci
  npx wrangler login
  npm run build && npx wrangler deploy --var ADMIN_IDS:YOUR_UID --var BOT_USERNAME:your_bot
  npx wrangler secret put BOT_TOKEN && npx wrangler secret put WEBHOOK_SECRET
  curl -s "https://<your-worker-domain>/setup?secret=<YOUR_WEBHOOK_SECRET>"
  ```
</details>

---

<a id="upgrade"></a>
## <img src="docs/assets/stickers/butterfly.webp" width="22" height="22" align="absmiddle" /> Safe In-Place Upgrade (100% Data Preserved)

> [!WARNING]
> ① **Never click Deploy to Cloudflare again or create a new Worker** — that spawns an empty duplicate instance;  
> ② **Deploying 2+ instances on the same Cloudflare account**: change `database_name` in each repo's `wrangler.toml` (e.g., `rose-panel-bot-2`) so instances never share one D1 database.

- **Fork deployments**: Open Mini App **⚙️ Settings → 版本更新**, check for updates, and click **Sync fork** (zero secrets) or 1-click sync (with a single-repo Fine-grained Token). KV data stays untouched and chat history migrates automatically to D1.
- **CLI deployments**: `git pull && npm ci && npm run build && npx wrangler deploy --keep-vars`.

---

<a id="privacy"></a>
## <img src="docs/assets/stickers/lock.webp" width="22" height="22" align="absmiddle" /> Your Data & Security

- **Zero Telemetry & Zero Third-Party Relays**: Your Bot Token, config, private sites, and visitor archive stay **100% inside your own Cloudflare Workers + KV / D1**.
- **Strict Access Control**: All Mini App endpoints verify Telegram `initData` HMAC-SHA256 signatures; visitor chat photos/stickers use short-lived signed proxies; `/api/sticker` and `/api/avatar` enforce allowlists and owner avatar privacy; `BOT_TOKEN` never touches the frontend.

---

<a id="faq"></a>
## <img src="docs/assets/stickers/ok.webp" width="22" height="22" align="absmiddle" /> FAQ

<details>
<summary><b>Free Telegram accounts can't block direct DMs — is this still useful without Premium?</b></summary>

To be transparent: Telegram's "My Contacts & Premium Users only" DM lock does require Telegram Premium, so chatting loudly in public big groups on your main account can still attract group scrapers. Even without Premium, RosePanel is still genuinely useful:
1. **Hide your main account from external scrapers**: clear your main `@username`, disable phone lookup & forwarded-message linking, and only share `@your_bot` publicly (forums, GitHub, blog, channels). Strangers must pass the 5-layer shield and two-way replies never expose your main UID or handle.
2. **Zero-Premium placements**: `@your_bot` is natively clickable inside a free 70-char profile bio, and free accounts can also attach a 1-person Personal Channel for long intros & links (1-tap templates are built into **Share** and **⚙️ Settings → Welcome**).
3. **Private console & auto-reply desk**: pin the bot for your Komari/Nezha probe dashboard (with billing & 12-slot ping heatmap), private bookmarks, audio playlist, and keyword auto-replies regardless of Premium status.
</details>

<details>
<summary><b>Can I use it without creating a Telegram group?</b></summary>

Yes! Setting `ADMIN_IDS` enables Bot DM push out of the box (quote-reply to respond, plus direct chat/photos inside the Mini App). You can optionally `/bind` a Forum Topic supergroup anytime for isolated per-visitor threads.
</details>

<details>
<summary><b>I don't see the ⚙️ Settings button, or the Bot doesn't reply after `/setup`</b></summary>

Missing ⚙️ Settings almost always means `ADMIN_IDS` was saved as a **Secret** instead of **Text**, or contains the Bot ID instead of your personal numeric UID. If the Bot isn't replying, verify `https://<domain>/setup?secret=<WEBHOOK_SECRET>` returned `"ok": true`.
</details>

<details>
<summary><b>Will Cloudflare's 1,000/day free KV write limit run out?</b></summary>

Keep the default **D1 (`DB`)** binding enabled: chat history, message maps, atomic rate-limit locks, and spam counters all run in D1 (100k writes/day free). Even on KV-only deployments, normal panel loads use 2 KV reads / 0 writes, and keyword-spam cooldowns prevent flood exhaustion.
</details>

<details>
<summary><b>How do I run multiple bots on one Cloudflare account?</b></summary>

Give each repository a distinct `name` and `database_name` in `wrangler.toml` (e.g., `rose-panel-bot-2`) and a separate `TOPIC_MAP` KV namespace.
</details>

---

## <img src="docs/assets/stickers/flower.webp" width="22" height="22" align="absmiddle" /> Feedback & Credits

- **Issues & Feature Requests**: Open a ticket on **[GitHub Issues](https://github.com/mango0114/rose-panel-bot/issues/new/choose)** (never paste `BOT_TOKEN` or `WEBHOOK_SECRET`).
- **Credits & Stack**: [Komari Monitor](https://github.com/komari-monitor/komari) · [Combot Anti-Spam (CAS)](https://cas.chat/) · [jikssha/telegram_private_chatbot](https://github.com/jikssha/telegram_private_chatbot) · [Cloudflare Workers](https://workers.cloudflare.com/) · [React](https://react.dev/) · [Vite](https://vitejs.dev/) · [Lucide Icons](https://lucide.dev/) · [lottie-web](https://github.com/airbnb/lottie-web)

---

<a id="sponsor"></a>
## <img src="docs/assets/stickers/heart.webp" width="24" height="24" align="absmiddle" /> Support RosePanel

<div align="center">

<sub>🌹 🌹 🌹</sub>

RosePanel Bot is **100% free, open-source, and zero-telemetry**.<br />
If it blocked Telegram spam for you or gave you a personal panel you enjoy, feel free to treat the author to a candy or AI compute credits 🍬

<p>
  <a href="https://afdian.com/a/rose99"><img src="https://img.shields.io/badge/Afdian-Sponsor%20Creator-6759A8?style=for-the-badge&logo=buymeacoffee&logoColor=white&labelColor=2E3136" alt="Sponsor on Afdian" /></a>
  <img src="https://img.shields.io/badge/USDT-BEP20-2D8A68?style=for-the-badge&logo=tether&logoColor=white&labelColor=2E3136" alt="USDT BEP20" />
</p>

| Afdian (WeChat Pay / Alipay) | USDT (BNB Smart Chain / BEP20) | Alipay Password Red Packet |
| :---: | :---: | :---: |
| [**afdian.com/a/rose99**](https://afdian.com/a/rose99)<br /><sub>Monthly or one-time support<br />Leave a nickname for the Sponsors Wall</sub> | <img src="docs/assets/usdt-bep20.png" width="160" alt="USDT BEP20 QR Code" /><br /><code>0x4e93f3cbdd3f36c9c1d78cf89aa9d0e065dd5e7d</code> | Message [**@Rose202_bot**](https://t.me/Rose202_bot)<br /><sub>Send passcode + display name & note<br />Zero fee · Anonymous welcome</sub> |

<sub>Before sending USDT, verify the network is <b>BEP20 (BNB Smart Chain)</b> and the address matches exactly; transfers on other networks or assets may be unrecoverable.<br />Starring the repo, sharing it, or opening helpful issues is equally appreciated!</sub>

</div>

<br />

<details open>
<summary><b>🏆 Sponsors Wall (Thank you to every supporter 🌸)</b></summary>

| # | Sponsor | Amount | Note |
| :---: | :---: | :---: | :--- |
| 1 | Anonymous | ¥6.66 | 机器人很好用，感谢 (The bot works great, thanks!) |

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

## <img src="docs/assets/stickers/hug.webp" width="22" height="22" align="absmiddle" /> Contributors

<a href="https://github.com/mango0114/rose-panel-bot/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=mango0114/rose-panel-bot&columns=12" alt="Contributors" />
</a>

---

<div align="center">
  <br />
  <img src="docs/assets/stickers/star.webp" width="20" height="20" align="absmiddle" /> <b>If you find RosePanel Bot useful, please consider giving it a Star!</b> <img src="docs/assets/stickers/sakura.webp" width="20" height="20" align="absmiddle" /><br /><br />
  <sub>MIT License © 2026 <a href="https://github.com/mango0114">mango0114</a></sub>
</div>
