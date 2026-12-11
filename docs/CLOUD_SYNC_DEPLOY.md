# 賜豪「閲」遊記 — 跨 iPad 學生帳户與進度雲端同步部署指南

本專案採用「**教師預先開立帳户（無公開註冊）**」模式，學生於登入頁輸入學號（`4A01`–`4A30`）及 4–6 位數密碼即可跨 iPad 同步等級、修為 XP、賜豪幣、賜豪存摺明細、已購裝備及男／女角色形象。

## 方案一（推薦・完全免費）：Google Apps Script + Google Sheets

1. 前往 [Google Sheets](https://sheets.google.com/) 建立一份新試算表，命名為 **`賜豪閲遊記_4A雲端資料庫`**。
2. 點擊上方選單 **擴充功能 → Apps Script**，刪除預設程式碼，完整貼上本專案 [backend/Code.gs](file:///C:/Users/hungwk/.gemini/antigravity/scratch/chihao-4a-chinese/backend/Code.gs) 內容並儲存。
3. （建議）於 Apps Script 左側 **專案設定 → 指令碼屬性** 新增屬性 `TEACHER_PIN`，設為你自訂的教師管理密碼（未設定時預設為 `2026`）。
4. 點擊右上角 **部署 → 新增部署作業**：
   - 類型選擇：**網頁應用程式（Web app）**
   - 執行身分：**我（教師帳户）**
   - 誰可以存取：**所有人（Anyone）**（讓教室 iPad 無須登入 Google 帳户即可呼叫）
5. 複製生成的 `https://script.google.com/macros/s/.../exec` 網址。
6. 開啟《賜豪「閲」遊記》→ 右上角 **⚙️ 教師後台** → **「☁️ 雲端同步」** 分頁貼上網址並儲存，首次有學生登入即會自動建立四個工作表：
   - `4A_Accounts`（預建 `4A01`–`4A30`，預設初始密碼 `0401`–`0430`）
   - `4A_Profiles`（完整跨 iPad 進度與性別）
   - `4A_Leaderboard`（全班龍虎榜）
   - `4A_QuestionBank`（教師上傳之雲端題庫）

## 方案二（選配）：切換至 Firebase Auth / Firestore

如學校已有 Firebase 專案，可於 `js/cloud-sync.js` 內替換四個標準介面函式：
- `cloudStudentLogin(studentId, passwordHash)` → 讀取 `students/{studentId}` 文件驗證 `passwordHash` 並回傳 `profile`
- `cloudSaveStudentProfile(profile)` → 寫入 `students/{studentId}`
- `cloudTeacherSyncAccounts(accounts, teacherPin)` → 批次寫入 `accounts/{studentId}`
- `cloudTeacherResetAccount(studentId, options, teacherPin)` → 更新密碼雜湊或清除 `gender`

Firestore 安全規則建議僅允許驗證後讀寫對應 `4A01`–`4A30` 文件，並停用公開註冊功能（`allow create: if false`）。
