# 賜豪「閲」遊記｜保良局王賜豪（田心谷）小學 4A 中文科互動教學遊戲網站（V2）

**保良局王賜豪（田心谷）小學・2026–2027 學年 4A 班（`4A01`–`4A30`）第二學期中文科互動學習遊戲網站**

- **GitHub 倉庫**：https://github.com/hungwk1125/chineseteaching
- **GitHub Pages 正式遊玩網址**：https://hungwk1125.github.io/chineseteaching/

---

## V2 核心升級特色

1. **學生個人帳户系統（教師開帳＋登入選男／女 3D 角色）**
   - 不設公開註冊；教師預設開立 `4A01`–`4A30` 及 4–6 位數密碼（預設初始密碼 `0401`–`0430`）。
   - 首次登入進入「入學登記」雙 3D 預覽畫面選擇**男同學（書院少俠）**或**女同學（靈韻仙童）**，支援接駁 Google Apps Script + Google Sheets（[backend/Code.gs](backend/Code.gs)）跨 iPad 同步進度、賜豪存摺與裝備。
2. **仙山天宮 × 日系動漫手遊級 UI/UX**
   - 全屏動態書院背景與飄落金色靈點／靈葉粒子，配備青玉金邊琉璃狀態卡、每日任務、靈山傳書公告、圓形操作塢與發光「取經出征」主鍵，支援 iPad 橫屏（1024×768）、直屏（768×1024）及桌面視口（觸控熱區 `>= 44px`）。
3. **Three.js `GLTFLoader` + `@pixiv/three-vrm` 卡通 3D 引擎＋Notion CMS**
   - 載入 `assets/models/` 真實骨骼動畫 `.glb`／`.vrm` 男女雙角色、守護神獸與右手文具神兵，套用三階 **Toon Shading**、賽璐珞外描邊、三點打光（含 Rim Light）及發光青玉蓮花底座，支援 360° 旋轉、歡呼動作與教師後台即時拖放 `.vrm`／`.glb` 預覽替換。
   - 附標準 Notion 資料庫規格（[docs/NOTION_CMS_SPEC.md](docs/NOTION_CMS_SPEC.md)）與 Cloudflare Worker 安全代理（[backend/cloudflare-worker/notion-proxy.js](backend/cloudflare-worker/notion-proxy.js)）。
4. **SheetJS（`.xlsx`）Excel 題庫範本下載與一鍵匯入驗證**
   - 於教師後台（預設管理密碼 `2026`）一鍵下載四分頁 `4A_題庫範本.xlsx`（詞語／語基／標點／成語）。
   - 上傳後即時檢查必填與答案格式、總結性選項是否已放於 **D 選項**及香港繁體五字形（`裏`、`羣`、`峯`、`説`、`閲`），支援一鍵自動修正、即時預覽、套用遊戲與匯出 `questions.json`。

---

## 本機驗證與部署指引

```powershell
# 香港規範五字形、GLB 模型、鎖定 D 選項與 Excel 驗證測試
node scripts/validate.mjs

# 無頭瀏覽器 E2E 與三視口實機截圖測試
node scripts/e2e.mjs
```

- 跨 iPad 帳户同步部署指南：[docs/CLOUD_SYNC_DEPLOY.md](docs/CLOUD_SYNC_DEPLOY.md)
- Notion CMS 代理部署指南：[docs/NOTION_CMS_SPEC.md](docs/NOTION_CMS_SPEC.md)
- 3D 開源 VRM／GLB 模型替換指引：[assets/models/README_MODELS.md](assets/models/README_MODELS.md)
