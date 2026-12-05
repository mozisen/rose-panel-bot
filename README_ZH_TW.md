<div align="center">

<img src="docs/assets/banner.webp" alt="RosePanel Bot Banner" width="100%" />

**免建群即可收發私訊、在面板裡直接聊天傳圖的防廣告 Telegram 機器人。**  
支援手機 / 摺疊螢幕 / iPad / 桌面全端雙欄 · 0.2 秒啟動個人面板 · Cloudflare Workers 免費部署。

✨ **[v2.6.1](CHANGELOG.md) `/settop` 頂部圖片橫幅 · 神評樓中樓互動簽名 · 首則外鏈靜默攔截與本地 D1 AI 自學習 · 站長 API 額度看板**

[![最新版本](https://img.shields.io/github/v/release/mango0114/rose-panel-bot?label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&logo=github&logoColor=white&labelColor=2E3136&color=A32952)](https://github.com/mango0114/rose-panel-bot/releases/latest)
[![Stars](https://img.shields.io/github/stars/mango0114/rose-panel-bot?label=Stars&logo=github&logoColor=white&labelColor=2E3136&color=E56B92)](https://github.com/mango0114/rose-panel-bot/stargazers)
[![線上體驗](https://img.shields.io/badge/%E7%B7%9A%E4%B8%8A%E9%AB%94%E9%A9%97-%40Rose202__bot-C93B6B?logo=telegram&logoColor=white&labelColor=2E3136)](https://t.me/Rose202_bot)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-D96B27?logo=cloudflare&logoColor=white&labelColor=2E3136)](https://workers.cloudflare.com/)
[![Telegram Mini App](https://img.shields.io/badge/Telegram-Mini%20App-2C82A9?logo=telegram&logoColor=white&labelColor=2E3136)](https://core.telegram.org/bots/webapps)
[![License: MIT](https://img.shields.io/badge/License-MIT-525D73?labelColor=2E3136)](LICENSE)

<p>
  <a href="#sponsor"><img src="https://img.shields.io/badge/%E6%94%AF%E6%8C%81%20RosePanel-%E5%85%8D%E8%B2%BB%E9%96%8B%E6%BA%90%20%C2%B7%20%E8%AB%8B%E4%BD%9C%E8%80%85%E5%90%83%E9%A1%86%E7%B3%96-B0436E?style=for-the-badge&logo=githubsponsors&logoColor=white&labelColor=2E3136" alt="支持 RosePanel" /></a>
  <a href="https://afdian.com/a/rose99"><img src="https://img.shields.io/badge/%E6%84%9B%E7%99%BC%E9%9B%BB-%E8%B4%8A%E5%8A%A9%E6%94%AF%E6%8C%81-6759A8?style=for-the-badge&logo=buymeacoffee&logoColor=white&labelColor=2E3136" alt="愛發電贊助支持" /></a>
</p>

[🇨🇳 简体中文](README.md) · **🇭🇰 繁體中文** · [🇺🇸 English](README_EN.md)

[極簡部署](#deploy) · [零基礎教學](docs/SETUP_GUIDE_ZH_TW.md) · [線上體驗](https://t.me/Rose202_bot) · [老用戶升級](#upgrade) · [更新日誌](CHANGELOG.md) · [常見問題](#faq) · ❤️ [**贊助支持**](#sponsor)

</div>

> [!TIP]
> **部署前建議先點右上角 `Fork` 再匯入 Cloudflare Workers**：只有透過 Fork 部署，後續才能在 TG 面板 **⚙️ 設定 → 版本更新** 內一鍵同步升級（KV / D1 資料 100% 保留）。

---

## <img src="docs/assets/stickers/tulip.webp" width="22" height="22" align="absmiddle" /> 能做什麼

| 能力 | 一句話看懂 |
| :--- | :--- |
| **🛡️ 五層護盾 + 本地 D1 自學習** | CAS 黑名單、深度去混淆、5 種驗證（含自託管曲線拖曳 / 貼圖題）、**陌生人首則外鏈靜默攔截、30 天可恢復攔截箱與零外部大模型本地 D1 自學習**（永不擅自封鎖，連續誤攔 3 次自動熔斷） |
| **🪪 頂部圖片橫幅 & 神評樓中樓** | `/settop` 設全寬內嵌圓角橫幅（支援三聯圖與人像焦點微調）；可選抖音/小紅書風 **神評樓中樓互動簽名**（點 `✎` 2 秒改上下兩句、訪客可點 `♡ +1`、點回覆直達私訊） |
| **💬 免建群私訊 & 面板直聊** | 填好 `ADMIN_IDS` 就能 Bot 私訊直推回覆，高頻用戶可 `/bind` 切話題群；面板內直接聊天傳圖收回，接 D1 提速 400%+ |
| **🎵 隨身歌單 & 首屏黑膠留聲機** | 轉發任意 TG 音訊給機器人自動成歌單；≤20MB 在右欄首屏迷你黑膠跨頁播，超 20MB 無損自動切私訊原音質 |
| **📡 多協定探針 & 站長 API 額度** | 支援 Komari（含帳單、12 格延遲波動條與丟包）、哪吒 v1/v0、NodeGet 與通用 JSON；內建預設關閉、僅站長可見的 **API 額度看板**（Fish Audio / DeepSeek / OpenRouter / New-API / 手動記帳） |
| **🌐 雙層小站 · 桌布 & 5 套主題** | 公開 / 私密雙層導覽書籤；適配手機 / 摺疊螢幕 / iPad / 桌面寬螢幕，內建中英雙語、`/setbg` 隨機桌布、頂欄晝夜滑塊與可選像素小寵物 |
| **🌸 群簽到積分與徽章（可選）** | 預設關閉零負擔；開啟後支援群內 `/checkin` 連續簽到、7 階等級、8 枚向量琺瑯徽章與排行榜 |

---

## <img src="docs/assets/stickers/mail.webp" width="24" height="24" align="absmiddle" /> 核心功能動態展示

### 1 · v2.6.1 全景示範：頂部圖片橫幅 · 神評樓中樓 · API 額度看板 & 30 天攔截箱

<div align="center">
  <img src="docs/assets/demo-v26-highlights.webp" alt="v2.6.1 超清動態示範：/settop 頂部三聯橫幅、神評樓中樓點讚與快捷改詞、站長 API 額度看板與 30 天可恢復攔截箱" width="96%" />
</div>

### 2 · 面板內直接聊天與手機相簿選圖傳圖

<div align="center">
  <img src="docs/assets/demo-chat.webp" alt="面板內直接聊天、相簿選圖傳送與管理群主題同步" width="94%" />
</div>

- 點開任意訪客資料卡的 **「💬 聊過」** 即可查看雙向對話氣泡，**直接在小程序內打字、從手機相簿選圖（JPG / PNG / WebP / GIF，單張 ≤ 10 MB）傳送、渲染靜/動態/影片貼圖並一鍵雙向收回**；接入 Cloudflare D1 後同步提速 400%+，支援無限歷史翻頁與站內全文搜尋。

### 3 · 陌生人首次 `/start` 表情包雙題驗證（答錯換新題）

<div align="center">
  <img src="docs/assets/demo-verify.webp" alt="陌生人首次 /start 進門表情包看圖驗證、答錯換新題與自動回覆" width="94%" />
</div>

- 陌生人點「開始」傳 `/start` 立即出題：私訊傳 `/add` 三秒（或在面板拉貼圖包）即可用**靜態 / 動態貼圖**出專屬看圖題；答錯立刻洗牌並受步驟原子鎖保護，通過後 1–3650 天免驗證直通私訊。

### 4 · 0.2 秒啟動個人面板 & 像素無級晝夜滑塊

<div align="center">
  <img src="docs/assets/demo-panel.webp" alt="玫瑰瓷個人面板、站內黑膠留聲機、像素無級晝夜調光與多協定探針" width="94%" />
</div>

### 5 · 零指令隨身歌單：轉發音訊 → 自動成單 & 原音質直發

<div align="center">
  <img src="docs/assets/demo-music.webp" alt="轉發音訊自動成歌單、站內試聽與原音質直發示範" width="94%" />
</div>

### 6 · 全端自適應（iOS / Android 窄螢幕 · 摺疊螢幕 · iPad · 桌面）& 中英雙語

自動適配 iOS / Android（含 360px 窄螢幕）與大螢幕摺疊機（iPhone Duo、iPad、桌面寬螢幕）：大螢幕下告別 520px 置中留白，名片、訪客 Split View 直聊、小站、探針與設定側邊欄自動雙欄展開；面板原生支援簡體中文 / English 雙語（自動跟隨系統 + 頂欄 `EN / 中` 隨時切換），窄螢幕英文零溢位。

<div align="center">
  <img src="docs/assets/duo/duo-before-after.webp" alt="摺疊螢幕與大螢幕原生雙欄適配前後對比" width="96%" />
</div>

<details>
<summary><b>📱 展開查看更多高清實機畫廊（v2.6.1 名片與神評 / API 額度與本地 AI 攔截箱 / 探針 / 主題設定 / 四大選單）</b></summary>

<br />
<div align="center">
  <p><b>🖼️ v2.6.1 新版名片：<code>/settop</code> 頂部三聯橫幅 · 神評樓中樓互動簽名 & 首屏黑膠留聲機</b></p>
  <img src="docs/assets/duo/duo-v26-card-comment.webp" alt="v2.6.1 名片頂部圖片橫幅、神評樓中樓互動簽名與首屏黑膠留聲機" width="96%" />
  <br /><br />
  <p><b>📊 v2.6.1 站長工具箱：管理員專屬 API 額度看板 · 首則外鏈靜默攔截 & 30 天攔截箱（本地 D1 AI）</b></p>
  <img src="docs/assets/duo/duo-v26-quota-ai.webp" alt="v2.6.1 站長專屬 API 額度看板與 30 天可恢復攔截箱、本地 D1 AI 自學習面板" width="96%" />
  <br /><br />
  <p><b>🛡️ 防廣告全家桶：表情包題庫 · 五層護盾 · 6 組屏蔽詞預設 & Split View 直聊</b></p>
  <img src="docs/assets/duo/duo-shield-all.webp" alt="防廣告全家桶：表情包題庫、五層護盾、6 組屏蔽詞預設與 Split View 直聊" width="96%" />
  <br /><br />
  <p><b>📡 雙列多線路探針 & 頂欄可拖動晝夜滑塊</b></p>
  <img src="docs/assets/duo/duo-probe-daynight.webp" alt="雙列多線路探針與深夜星空小站可拖動晝夜滑塊" width="96%" />
  <br /><br />
  <p><b>🎨 5 套瓷感主題 · 留聲機與小寵物開關 · 12 張場景動圖 & D1 一鍵同步</b></p>
  <img src="docs/assets/duo/duo-visuals-details.webp" alt="5 套瓷感主題、留聲機與小寵物開關、12 張場景動圖與 D1 一鍵同步" width="96%" />
  <br /><br />
  <p><b>🪪 淺/深色二維碼名片分享海報 · <code>/set</code> 自訂貼圖徽章 · 站內版本更新</b></p>
  <img src="docs/assets/showcase-share.png" alt="淺色與深色玫瑰瓷名片二維碼分享海報" width="96%" />
  <br /><br />
  <img src="docs/assets/showcase-badges.png" alt="名片自訂貼圖徽章與場景動圖彈窗" width="96%" />
  <br /><br />
  <img src="docs/assets/showcase-updater.png" alt="Fork 部署新版站內檢查、意見回饋與一鍵同步更新" width="96%" />
  <br /><br />
  <p><b>📱 豎屏四大選單實機（名片 · 小站 · 探針 · 暗黑主題與圖片歸檔）</b></p>
  <img src="docs/assets/preview-row1.png" alt="1 名片與來信禮儀 · 2 公開與私密雙層小站" width="96%" />
  <br /><br />
  <img src="docs/assets/preview-row2.png" alt="3 多合一節點探針 · 4 訪客與五層防廣告管理" width="96%" />
  <br /><br />
  <img src="docs/assets/preview-row3.png" alt="暗黑玫瑰瓷主題 · 往來圖片相簿與連結分類歸檔" width="96%" />
</div>
</details>

---

## <img src="docs/assets/stickers/rose.webp" width="24" height="24" align="absmiddle" /> 五層防騷擾架構 & 5 種人機驗證

<div align="center">
  <img src="docs/assets/shield-5layers.png" alt="RosePanel 五層防廣告護盾思維導圖" width="100%" />
  <br /><br />
  <img src="docs/assets/duo/showcase-curve-verify.webp" alt="v2.3.0 本機自託管曲線缺口拖曳驗證" width="88%" />
</div>

---

<a id="deploy"></a>
## <img src="docs/assets/stickers/comet.webp" width="22" height="22" align="absmiddle" /> 極簡部署（免費上線）

> 零基礎首次部署約需 **10～20 分鐘**（老手或沿用原有 TG 私訊機器人 Token 約 **3～5 分鐘**），更詳細圖文請開啟 **[零基礎保姆教學](docs/SETUP_GUIDE_ZH_TW.md)**。

### 動手前：1 分鐘先備齊這 4 樣（其餘全部自動建立）

| 要準備的東西 | Cloudflare 變數類型 | 從哪裡拿（1 分鐘備齊） | ⚠️ 避坑重點 |
| :--- | :---: | :--- | :--- |
| **`BOT_TOKEN`** | **Secret（加密）** | TG 搜尋官方藍標 **[@BotFather](https://t.me/BotFather)** → 傳 `/newbot` 建立取得 | **切勿傳到公開群組或提交到 GitHub** |
| **`BOT_USERNAME`** | **Text（純文字）** | 剛在 `@BotFather` 為機器人取的英文使用者名稱（以 `bot` 結尾） | **不要帶開頭的 `@`** |
| **`ADMIN_IDS`** | **Text（純文字）** | TG 搜尋 **[@userinfobot](https://t.me/userinfobot)** 點 **Start**，複製 `Id:` 後的**純數字** | 是**你本人**的數字 ID；**務必選 Text 不能選 Secret** |
| **`WEBHOOK_SECRET`** | **Secret（加密）** | **自己隨手編一串密碼即可**（如 `rose2026pass`） | 僅用**字母、數字、`-`、`_`**，第 4 步啟用會用到 |

1. **先 Fork 倉庫**：點本頁右上角 **Fork** 複製到自己的 GitHub 帳號下。
2. **匯入 Cloudflare 部署**：開啟 Cloudflare Dashboard → **Workers & Pages → Create → Workers → Import a repository**，選剛 Fork 的倉庫，保持 Build 為 `npm run build`、Deploy 為 `npx wrangler deploy`，點 **Save and Deploy**。
3. **填入上面的 4 個變數**：進入 Worker **Settings → Variables & Bindings**，依上表類型填入並儲存部署。
4. **開啟 `/setup` 啟用上線**：瀏覽器開啟一次 `https://<你的Worker網域>/setup?secret=<你的WEBHOOK_SECRET>`，看到 **`"ok": true`** 即正式上線！

---

<a id="upgrade"></a>
## <img src="docs/assets/stickers/butterfly.webp" width="22" height="22" align="absmiddle" /> 老用戶升級（資料 100% 保留）

> [!WARNING]
> ① **切勿重新點擊一鍵部署或新建 Worker**；  
> ② **同一 Cloudflare 帳號下部署 2 個以上實例**時，請修改各自倉庫 `wrangler.toml` 中的 `database_name`（如 `rose-panel-bot-2`）以免共用同一個 D1 資料庫。

- **🔀 Fork 部署用戶**：開啟小程序 **⚙️ 設定 → 版本更新** 點 **「檢查新版本」** 或直接到 GitHub Fork 頁點 **`Sync fork → Update branch`**，Cloudflare 約 30 秒自動重建上線。
- **💻 本機 CLI 用戶**：執行 `git pull && npm ci && npm run build && npx wrangler deploy --keep-vars`。

---

<a id="privacy"></a>
## <img src="docs/assets/stickers/lock.webp" width="22" height="22" align="absmiddle" /> 你的資料與安全

- **零資料收集、零第三方中轉**：所有 Token、面板設定、私密小站、訪客檔案與聊天紀錄 **100% 儲存在你自己的 Cloudflare Workers + KV / D1**。
- **全鏈路權限隔離**：Mini App 全量校驗 Telegram `initData` HMAC-SHA256 簽名；私密聊天照片與貼圖使用短效簽名代理，`/api/sticker` 與 `/api/avatar` 嚴格白名單與隱私保護。

---

<a id="faq"></a>
## <img src="docs/assets/stickers/ok.webp" width="22" height="22" align="absmiddle" /> 常見問題

<details>
<summary><b>沒有 Telegram 大會員關不掉主號私訊，部署了還有用嗎？</b></summary>

先說實話：Telegram 的「僅聯絡人/會員可私訊」確實是 Premium 專屬開關，如果拿免費主號頻繁在公開大群發言，同群爬蟲仍能直接私訊主號。但非會員可以**刪掉主號 `@username`、關閉手機號查找與轉發溯源，對外所有公開場合只留 `@你的機器人`**——站外爬蟲找不到你的主號，陌生人必須過五層防廣告盾且雙向聊天全程不暴露主號資訊；同時也能當個人名片、VPS 探針、私密書籤與自動回覆接待台。面板「名片 → 分享」和「⚙️ 設定 → 歡迎與回覆」內已內建一鍵複製範本。
</details>

<details>
<summary><b>不建群也能用嗎？</b></summary>

可以！配好 `ADMIN_IDS` 即可用 Bot 私訊直推回覆，也能直接在面板「💬 聊過」裡聊天傳圖；需要按訪客分獨立話題時隨時在私密話題群傳 `/bind` 即可切換。
</details>

<details>
<summary><b>看不到 ⚙️ 設定按鈕，或 `/setup` 後 Bot 沒有回覆？</b></summary>

看不到 ⚙️ 設定多半是 `ADMIN_IDS` 誤選成 Secret（請改為 **Text**）或填成 Bot ID；無回覆請確認 `/setup?secret=<WEBHOOK_SECRET>` 回傳 `"ok": true`。
</details>

<details>
<summary><b>Cloudflare 免費版每日 1,000 次 KV 寫入會不會超額？</b></summary>

保持預設綁定 **Cloudflare D1（`DB`）** 後，聊天紀錄、原子鎖與屏蔽詞攔截計數全走 D1（免費版每日 10 萬次寫入），日常幾乎零 KV 寫入。
</details>

---

<a id="sponsor"></a>
<a id="-贊助與支持"></a>
## <img src="docs/assets/stickers/heart.webp" width="24" height="24" align="absmiddle" /> 支持 RosePanel

<div align="center">

<sub>🌹 🌹 🌹</sub>

RosePanel Bot **免費、開源、零資料收集**。<br />
如果它幫你擋掉了惱人的 TG 廣告騷擾，或帶給你一塊稱心的個人面板，歡迎請作者吃顆糖 / 投餵一點 AI 算力 🍬

<p>
  <a href="https://afdian.com/a/rose99"><img src="https://img.shields.io/badge/%E6%84%9B%E7%99%BC%E9%9B%BB-%E8%AB%8B%E4%BD%9C%E8%80%85%E5%90%83%E9%A1%86%E7%B3%96-6759A8?style=for-the-badge&logo=buymeacoffee&logoColor=white&labelColor=2E3136" alt="愛發電贊助" /></a>
  <img src="https://img.shields.io/badge/USDT-BEP20-2D8A68?style=for-the-badge&logo=tether&logoColor=white&labelColor=2E3136" alt="USDT BEP20" />
</p>

| 愛發電（微信 / 支付寶） | USDT（BNB Smart Chain / BEP20） | 支付寶口令紅包（零手續費） |
| :---: | :---: | :---: |
| [**afdian.com/a/rose99**](https://afdian.com/a/rose99)<br /><sub>按月贊助或一次性支持<br />留言暱稱即可上贊助牆</sub> | <img src="docs/assets/usdt-bep20.png" width="160" alt="USDT BEP20 收款二維碼" /><br /><code>0x4e93f3cbdd3f36c9c1d78cf89aa9d0e065dd5e7d</code> | 私訊 [**@Rose202_bot**](https://t.me/Rose202_bot)<br /><sub>傳任意金額口令 + 暱稱留言<br />支援匿名，保護雙方隱私</sub> |

<sub>轉帳 USDT 前請務必核對網路為 <b>BEP20（BNB Smart Chain）</b>、地址完全一致，其他網路或幣種轉入可能無法找回。<br />點一顆 ⭐ Star、分享給朋友或提交改進建議，同樣是莫大的支持。</sub>

</div>

<br />

<details open>
<summary><b>🏆 贊助者名單（感謝每一位支持者 🌸）</b></summary>

| 序號 | 贊助者 | 金額 | 留言 |
| :---: | :---: | :---: | :--- |
| 1 | 匿名 | ¥6.66 | 机器人很好用，感谢 |

</details>

---

## <img src="docs/assets/stickers/hug.webp" width="22" height="22" align="absmiddle" /> 貢獻者

<a href="https://github.com/mango0114/rose-panel-bot/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=mango0114/rose-panel-bot&columns=12" alt="Contributors" />
</a>

---

<div align="center">
  <br />
  <img src="docs/assets/stickers/star.webp" width="20" height="20" align="absmiddle" /> <b>如果這個專案對您有幫助，請給個 Star 支持一下！</b> <img src="docs/assets/stickers/sakura.webp" width="20" height="20" align="absmiddle" /><br /><br />
  <sub>MIT License © 2026 <a href="https://github.com/mango0114">mango0114</a></sub>
</div>
