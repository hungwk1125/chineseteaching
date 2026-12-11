# 賜豪「閲」遊記 — Notion CMS 資料庫規格與 Cloudflare Worker 部署指南

透過 **Notion Database ＋ Cloudflare Worker 安全代理**，中文科教師只需在 Notion 表格增刪題目、道具或學院公告，全班同學的 GitHub Pages 遊戲網站即可自動拉取或由教師一鍵同步，且 **Notion Integration Token 完全不會暴露於前端程式碼**。

---

## 1. Notion 資料庫欄位規格

### 資料庫 A：4A 中文題庫表（`NOTION_QUESTIONS_DB_ID`）
| Notion 欄位名稱 | 欄位型別（Type） | 必填 | 填寫説明與範例 |
| :--- | :--- | :---: | :--- |
| `題目內容` | **Title** | 選擇題必填 | 例：`桂林的山十分（　　），像巨人般矗立在灕江兩旁。` |
| `模式` | **Select** | 是 | 選項固定為：`詞語`、`語基`、`標點`、`成語`、`錯別字`、`閲讀` |
| `課次來源` | **Rich Text** | 是 | 例：`第13課《桂林山水》`、`語基：説明手法` |
| `選項A` | **Rich Text** | 選擇題必填 | A 選項文字 |
| `選項B` | **Rich Text** | 選擇題必填 | B 選項文字 |
| `選項C` | **Rich Text** | 選擇題必填 | C 選項文字 |
| `選項D` | **Rich Text** | 選擇題必填 | D 選項文字（若含「沒有使用上述手法」等總結選項，務必放此欄） |
| `正確答案` | **Select** | 選擇題必填 | `A` / `B` / `C` / `D` |
| `標點分段` | **Rich Text** | 標點題必填 | 以 `\|` 分隔，例：`老師笑着問大家\|\|今天的遊戲好玩嗎\|\|` |
| `標點答案` | **Rich Text** | 標點題必填 | 以 `\|` 分隔，例：`：\|「\|？\|」` |
| `標點候選` | **Rich Text** | 標點題必填 | 以 `\|` 分隔，例：`：\|「\|」\|？\|，\|。` |
| `解析` | **Rich Text** | 是 | 嚴格使用香港五字形（`裏、羣、峯、説、閲`） |
| `啟用` | **Checkbox** | 建議 | 勾選才會同步至遊戲前端 |

### 資料庫 B：天宮寶庫道具表（`NOTION_SHOP_DB_ID`，選配）
| Notion 欄位名稱 | 型別 | 範例 |
| :--- | :--- | :--- |
| `名稱` | **Title** | `翠竹書院儒衫` |
| `道具ID` | **Rich Text** | `outfit_jade_hanfu` |
| `類別` | **Select** | `服飾` / `神獸` / `神兵` / `精品` |
| `價格` | **Number** | `85` |
| `圖示` | **Rich Text** | `🎋` |
| `加成説明` | **Rich Text** | `連擊時額外 +2 賜豪幣` |
| `金幣加成` | **Number** | `2` |
| `XP加成` | **Number** | `0` |
| `啟用` | **Checkbox** | `✓` |

### 資料庫 C：靈山傳書公告表（`NOTION_ANNOUNCEMENTS_DB_ID`，選配）
| Notion 欄位名稱 | 型別 | 範例 |
| :--- | :--- | :--- |
| `公告內容` | **Title** | `學校最新活動：4A 中文科「閲」遊挑戰週現已開始！` |
| `啟用` | **Checkbox** | `✓` |

---

## 2. Cloudflare Worker 安全代理 5 分鐘部署步驟

1. 前往 [Notion Integrations](https://www.notion.so/my-integrations) 建立一個新的 Internal Integration（例如 `Chihao4A-CMS`），勾選 **Read content** 權限並複製 Secret Token（`ntn_...`）。
2. 在上述每個 Notion 資料庫頁面右上角點擊 **`•••` → Connections → Connect to `Chihao4A-CMS`**，並記下網址中的 32 位 Database ID。
3. 進入 `backend/cloudflare-worker/` 目錄，填入 `wrangler.toml` 的 Database ID 並執行：
   ```bash
   npx wrangler login
   npx wrangler secret put NOTION_TOKEN
   npx wrangler deploy
   ```
4. 取得部署網址（如 `https://chihao-notion-proxy.<你的帳號>.workers.dev`）。
5. 開啟《賜豪「閲」遊記》→ 右上角 **⚙️ 教師後台** → **「📝 Notion CMS 同步」** 分頁，貼上代理網址並點擊 **「🔄 一鍵同步 Notion 最新內容」**！
