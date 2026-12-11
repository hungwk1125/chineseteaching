# 賜豪文學院｜4A 中文勇者試煉

**保良局王賜豪（田心谷）小學・2026–2027 學年 4A 班（`4A01`–`4A30`）第二學期中文科互動學習遊戲網站**

本專案為純靜態前端架構，免登入帳户，專為教室 **iPad Safari** 與桌面瀏覽器優化，可直接透過 **GitHub Pages**、**Cloudflare Pages** 或 **Netlify** 部署。

- **GitHub 倉庫**：https://github.com/hungwk1125/chineseteaching
- **GitHub Pages 預覽網址（啟用 Pages 後）**：https://hungwk1125.github.io/chineseteaching/

---

## 主要特色

1. **四大核心試煉模式＋雙預留擴充範疇**
   - **詞語快閃戰**（`data/questions/vocab.json`，24 題，涵蓋第 13、20、23、25、26、29 課）
   - **語基大偵探**（`data/questions/grammar.json`，16 題，涵蓋正襯／反襯／非襯托陷阱、舉例／數字／比較／比喻説明手法及明喻／暗喻／借喻）
   - **標點空降兵**（`data/questions/punctuation.json`，12 題，100% 覆蓋小四 13 種必考標點符號）
   - **成語擂台賽**（`data/questions/idiom.json`，12 題，100% 覆蓋第二學期 12 個指定成語）
   - **選擇題洗牌防呆**：含「沒有使用上述手法」、「沒有上述答案」、「以上皆非」、「以上皆是」等總結性選項自動鎖定於 **D 選項**。
   - **擴充槽**：預留「錯別字診療室」（`typo.json`）與「閲讀理解快問快答」（`reading.json`），教師於右上角 ⚙️ 匯入 JSON 即可啟用。

2. **Three.js Q 版 3D 全身形象＋即時換裝系統**
   - 使用本機打包之 `vendor/three.module.min.js` 與輕量程式幾何建模（無大型外部 `.glb`），支援 iPad 觸控 360° 旋轉不與頁面捲動衝突。
   - 支援**學院服飾**（4 款新購服飾＋預設制服）、**右手文具神兵**（4 款）及**腳邊三階進化神獸**（書靈小龍／星墨小狐）即時換裝，並附 WebGL 降級 2D 保護。

3. **賜豪存摺、防誤選保護與全班雲端龍虎榜**
   - 嚴禁任何學生自由文字輸入框，僅限下拉選擇 `4A01`–`4A30`，切換學號須二次確認並支援選設 **4 位純數字按鈕 PIN 碼**。
   - 支援 **Base64 跨裝置備份碼**與 **Google Sheets 雲端龍虎榜**（見 [docs/GOOGLE_SHEETS_DEPLOY.md](docs/GOOGLE_SHEETS_DEPLOY.md) 與 `backend/Code.gs`）。

4. **嚴格香港繁體中文規範**
   - 全站介面、題庫、解析與文件一律使用香港規範字形：**裏、羣、峯、説、閲**。

---

## 本機預覽與自動化驗證

由於網站採用 ES Modules 並透過 `fetch()` 載入 JSON 題庫，請於專案目錄透過本機靜態伺服器開啟：

```bash
python -m http.server 8080
```

然後於瀏覽器前往 `http://localhost:8080`。

### 品質與用字驗證指令

```bash
# 1. 驗證題庫 Schema、13 種標點／12 個成語覆蓋、選擇題鎖定 D 選項及全專案香港規範字形
node scripts/validate.mjs

# 2. 啟動本機伺服器並以無頭瀏覽器執行完整 E2E、3D 換裝與 iPad 響應式測試
node scripts/e2e.mjs
```

---

## 啟用 GitHub Pages（讓 4A 同學 iPad 直接遊玩）

1. 將本專案檔案推送至 `https://github.com/hungwk1125/chineseteaching` 的 `main` 分支。
2. 進入倉庫的 **Settings → Pages**。
3. 於 **Build and deployment → Source** 選擇 **Deploy from a branch**，分支選擇 `main`、資料夾選擇 `/ (root)`，點擊 **Save**。
4. 等待約 1–2 分鐘，即可透過 `https://hungwk1125.github.io/chineseteaching/` 讓 4A 同學於 iPad Safari 開啟使用。
