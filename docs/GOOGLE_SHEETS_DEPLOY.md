# 4A 班 Google Sheets 雲端龍虎榜部署指引（教師專用）

本指引協助老師在 **5 分鐘內** 以零成本方式，將「賜豪文學院」接駁至 Google Sheets，讓 4A 全班同學於不同 iPad 完成試煉後，自動同步至全班即時龍虎榜。

> **私隱與內容安全保證**：後端腳本僅接受固定學號白名單（`4A01` 至 `4A30`）、經驗值增量與最高連擊數字，絕不儲存或顯示任何學生姓名或自由輸入文字。

---

## 步驟一：建立試算表與貼上後端腳本

1. 登入老師的 Google 帳戶，開啟 [Google Sheets](https://sheets.google.com/) 並建立一份空白試算表，命名為例如 `賜豪文學院_4A龍虎榜`。
2. 點擊上方選單 **擴充功能（Extensions） → Apps Script**。
3. 刪除編輯器內預設的 `function myFunction() {}` 內容。
4. 開啟本專案內的 `backend/Code.gs`，完整複製並貼上到 Apps Script 編輯器。
5. 按下 **儲存**（💾 圖示），專案名稱可設為 `4A_Leaderboard_API`。

---

## 步驟二：部署為網路應用程式（Web App）

1. 點擊右上角藍色按鈕 **部署（Deploy） → 新增部署作業（New deployment）**。
2. 點擊左側齒輪圖示，類型選擇 **網路應用程式（Web app）**。
3. 按以下設定填寫：
   - **説明**：`4A 班中文勇者龍虎榜 v1`
   - **執行身分（Execute as）**：**我（Me）**
   - **誰可以存取（Who has access）**：**所有人（Anyone）**（讓教室 iPad Safari 無須登入 Google 帳戶即可提交與讀取榜單）
4. 點擊 **部署（Deploy）**。首次部署時 Google 會要求授權：
   - 點擊 **授予存取權（Authorize access）** → 選擇老師的 Google 帳戶。
   - 如出現「Google 尚未驗證這個應用程式」畫面，請點擊左下角 **進階（Advanced）** → **前往 4A_Leaderboard_API（不安全）** → **允許（Allow）**。
5. 部署成功後，複製產生的 **網路應用程式網址**（格式如 `https://script.google.com/macros/s/AKfycb.../exec`）。

---

## 步驟三：於「賜豪文學院」啟用雲端龍虎榜

### 方法 A：於平板端即時設定（適合快速試用）
1. 在 iPad Safari 開啟「賜豪文學院」。
2. 點擊右上角 **⚙️ 教師設定**。
3. 在「2. Google Sheets 雲端全班龍虎榜」欄位貼上剛複製的 `https://script.google.com/macros/s/.../exec` 網址，點擊 **儲存雲端網址**。
4. 切換至「🏆 4A 龍虎榜」分頁，右上角徽章會由「本機離線模式」變為 **☁️ 4A 雲端龍虎榜**。

### 方法 B：寫入預設設定（推薦全班統一部署）
1. 若希望全班同學一開啟網站即自動連接雲端榜單（無須逐部 iPad 貼上網址），請開啟 `js/config.js`。
2. 將 `DEFAULT_CLOUD_ENDPOINT` 改為你的 Web App 網址：
   ```js
   export const DEFAULT_CLOUD_ENDPOINT = "https://script.google.com/macros/s/你的部署代碼/exec";
   ```
3. 重新上載至 Cloudflare Pages、Netlify 或 GitHub Pages 即可生效。

---

## 常見問題排解

- **問：如果課室 Wi-Fi 暫時不穩怎麼辦？**
  - 答：系統採用離線優先設計。學生的賜豪幣、存摺明細、神獸與進度一律先儲存在本機 `localStorage`，若雲端連線逾時，龍虎榜會自動降級顯示本機資料，絕不影響作答體驗。
- **問：全班 30 位同學同時交卷會否令試算表資料錯亂？**
  - 答：`backend/Code.gs` 已內建 `LockService.getScriptLock()` 併發寫入鎖，確保每次寫入排隊原子更新，不會互相覆寫。
- **問：如何於新學期清空全班龍虎榜？**
  - 答：直接打開 Google Sheets 的 `4A_Leaderboard` 工作表，保留第 1 列標題（`studentId`, `xp`, `bestCombo`, `updatedAt`），刪除第 2 列起的資料列即可。
- **問：更新 `Code.gs` 後為何沒有生效？**
  - 答：修改程式碼後，必須點擊 **部署 → 管理部署作業 → 編輯（鉛筆圖示）→ 版本選「新版本」→ 部署**，原有網址才會套用最新程式碼。
