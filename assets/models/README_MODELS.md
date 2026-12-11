# 賜豪「閲」遊記 — 3D 角色模型掛載與開源 VRM／GLB 替換指引

本專案的 3D 渲染引擎（`js/avatar3d.js`）全面採用 **Three.js `GLTFLoader` + `@pixiv/three-vrm`** 雙標準管線，支援標準 `.glb`（glTF 2.0）與 `.vrm`（VRM 0.x / 1.0 日系動漫虛擬形象），並自動套用 **Toon Shading（卡通著色／MToon）、賽璐珞外描邊、三點打光（含輪廓光 Rim Light）與柔和地面陰影**。

## 1. 目前內建模型目錄結構

```text
assets/models/
├── manifest.json            # 模型掛載設定、縮放比例與骨骼掛點映射
├── hero-boy.glb             # 內建男同學（書院少俠）骨骼動畫模型
├── hero-girl.glb            # 內建女同學（靈韻仙童）骨骼動畫模型
├── pet-dragon.glb           # 內建 3D 守護神獸（書靈小龍／白龍駒）
├── pet-fox.glb              # 內建 3D 守護神獸（星墨小狐）
├── weapons/                 # 掛載於 RightHand 骨骼的 3D 文具神兵
│   ├── wp_basic.glb
│   ├── wp_jade_brush.glb
│   ├── wp_star_pen.glb
│   └── wp_dragon_ruler.glb
└── custom/                  # 可選：放入自行下載之高精細 .vrm 或 .glb
```

## 2. 如何即時預覽與替換為高精細開源 VRM／GLB 角色？

### 方法一：教師後台「即時預覽替換測試」（無須修改任何程式碼）
1. 登入網站並點擊右上角 **⚙️ 教師後台**，切換至 **「🎨 3D 模型預覽」** 分頁。
2. 選擇要測試的角色性別（男同學／女同學），直接拖放或選取本機的 `.vrm` 或 `.glb` 檔案。
3. 系統會於瀏覽器即時以 `GLTFLoader` + `VRMLoaderPlugin` 載入，自動縮放至合適高度並對齊發光蓮花底座，方便教師檢視外觀、外描邊與 360° 旋轉效果。

### 方法二：永久替換至 GitHub 倉庫（全班 iPad 同步生效）
- **使用 `.vrm`（如 VRoid Studio 製作）**：將模型命名為 `hero-boy.vrm` 或 `hero-girl.vrm` 放入 `assets/models/custom/`，再於 `manifest.json` 將對應 `preferredUrl` 改為 `"assets/models/custom/hero-boy.vrm"` 即可。
- **使用 `.glb`（如 Sketchfab / Blender 匯出）**：直接覆蓋 `assets/models/hero-boy.glb` 或 `assets/models/hero-girl.glb`。

## 3. 推薦免費／開源 Q 版動漫模型來源（教學用途）
1. **VRoid Studio（免費官方軟件）**：https://vroid.com/en/studio — 10 分鐘即可自訂香港小學生校服／古風書童造型並一鍵匯出 `.vrm`（內建 MToon 卡通材質與完整 Humanoid 骨骼）。
2. **VRoid Hub（授權過濾「可下載／非商業利用」）**：https://hub.vroid.com/ — 挑選標示允許下載及教學使用之 Q 版（Chibi）角色。
3. **Sketchfab（CC-BY / CC0 免費下載 `.glb`）**：https://sketchfab.com/ — 搜尋 `anime chibi student` 或 `stylized chinese scholar` 並勾選 Downloadable。

> **iPad 效能建議**：為確保學校 Wi-Fi 快速載入及 iPad Safari 流暢運行，建議單個角色 `.vrm`／`.glb` 檔案大小控制在 **8 MB 以內**，貼圖尺寸不超過 `1024×1024`。
