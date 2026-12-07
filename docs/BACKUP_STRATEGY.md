# PARA 個人工作空間｜備份機制與災難復原指南

本系統比照個人品牌網站的「源頭可攜、多層備援、隨時重建」原則，建立三層備份保護機制，確保所有筆記、專案結構、備忘卡片、甘特圖排程與待辦任務不會因單一裝置或平台異常而遺失。

---

## 一、三層備份架構總覽

| 層級 | 保護範圍 | 儲存位置 | 觸發方式 | 復原能力 |
| :--- | :--- | :--- | :--- | :--- |
| **L1 本機草稿防遺失** | 編輯中尚未寫回雲端的筆記內容 | 瀏覽器 `localStorage` | 即時自動暫存 | 重新開啟頁面時提示或接續編輯 |
| **L2 雲端原生版本紀錄** | 每篇 `.html` / `.md` 筆記與附件檔案 | Google 雲端硬碟 `PARA_System/` | 每次儲存（`⌘S` / 自動同步） | 於 Google Drive 右鍵「管理版本」回溯 |
| **L3 定期雲端全庫快照** | 全部分類筆記、Metadata、備忘小卡、里程碑與 Google Tasks | Google 雲端硬碟 `PARA_System/_Backups/` | **每 3 天（72 小時）自動執行**，或手動「立即備份至 Google Drive」 | 於備份視窗清單一鍵「還原」 |
| **L4 全庫 JSON 離線下載** | 同 L3 完整快照 + 系統原始碼封裝 | 本機下載 `para-backup-YYYY-MM-DD.json` | 系統左側「備份與手冊」→「匯出完整備份」 | 透過「從 JSON 還原」一鍵寫回雲端 |

---

## 二、全庫離線備份（L3 JSON 快照）

### 1. 備份內容結構
匯出檔案命名為 `para-backup-YYYY-MM-DD.json`（由 [backup.ts](../src/services/backup.ts) 的 `buildParaBackupPayload` 產生），包含：
- `version` / `app`：格式版本（`1.0`）與識別標籤（`para-workspace`）。
- `exportedAt`：ISO 8601 匯出時間戳記。
- `notes`：五大分類（`inbox`、`projects`、`areas`、`resources`、`archives`）所有筆記的原始內容（完整保留 HTML/Markdown 本文、YAML/HTML 註解 Metadata、專案備忘小卡片 `memos`、里程碑 `milestones`、任務排程相依 `taskSchedules` 與公開分享設定 `isPublicShared`）。
- `taskLists`：使用者 Google Tasks 的所有清單與任務項目（含 `showHidden=true` 保留之已完成任務與完成時間）。

### 2. 操作步驟
1. 登入 PARA 系統後，點擊左側導覽列底部 **「備份與手冊」**（手機版請先點左上角選單圖示）。
2. 在 **「備份與還原」** 分頁點擊 **「匯出完整備份」**。
3. 系統將依序讀取所有雲端筆記與待辦清單，完成後自動下載 `para-backup-YYYY-MM-DD.json` 至本機，並記錄上次備份時間。

---

## 三、備份還原與防覆蓋機制

1. 於 **「備份與手冊」→「備份與還原」** 分頁點擊 **「從 JSON 還原」**，選取先前下載的備份檔。
2. 系統驗證 `app === 'para-workspace'` 與 `notes` 陣列格式後，彈出確認視窗顯示預計還原的筆記篇數。
3. 執行 `restoreParaBackupNotes` 時：
   - 依據每篇筆記的 `bucket` 對應至 Google Drive `PARA_System/` 下的 `00_Inbox` ~ `40_Archives` 資料夾。
   - **安全不覆蓋原則**：若目標資料夾已存在同名檔案，系統會自動加上 `_還原_YYYYMMDD` 後綴建立新檔案，絕不覆蓋現有筆記。

---

## 四、系統程式碼與部署備份

- **原始碼版本控制**：完整前端程式碼託管於 GitHub 儲存庫（`https://github.com/deediaoyeh/para.git`，`main` 分支）。
- **附件與圖片實體**：上傳至筆記的圖片與檔案集中儲存於 Google 雲端硬碟 `PARA_System/_Attachments/`，可定期於 Google Drive 直接打包下載該資料夾作為媒體資產冷備份。
- **災難復原（Disaster Recovery）**：
  - 若線上託管（GitHub Pages）暫時異常，可於本機執行 `npm install && npm run build` 產生 `dist/` 靜態包，或部署至任一靜態託管服務（Netlify、Cloudflare Pages、Vercel），並在 GCP OAuth 授權來源加入新網域即可在數分鐘內恢復運作。
