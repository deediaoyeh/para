# PARA 個人工作空間｜系統架構說明

本系統採用**純前端無伺服器（Serverless / Zero-Backend）SPA 架構**，所有業務邏輯與介面渲染皆在瀏覽器執行，個人資料直接讀寫使用者自己的 Google 雲端硬碟、Google Tasks 與 Google Calendar，不經過任何第三方中介資料庫。

---

## 一、整體架構圖

```mermaid
flowchart TB
  User["使用者裝置 (桌機 / 手機直式 RWD)"] --> WebApp["GitHub Pages 靜態前端 (https://deediao.tw/para/)"]
  WebApp --> Auth["Google Identity Services (OAuth 2.0 Token)"]
  WebApp --> Gate["SecurityGate (PBKDF2-600k + TOTP 2FA)"]
  WebApp --> Drive["Google Drive API v3 (PARA_System/ 筆記與附件)"]
  WebApp --> Tasks["Google Tasks API v1 (待辦任務與完成紀錄)"]
  WebApp --> Cal["Google Calendar API v3 (死線與專注時間塊)"]
  WebApp --> Local["瀏覽器 localStorage (草稿暫存 / Token / 備份時間)"]
  Public["外部訪客 (?share=fileId)"] --> ShareView["PublicShareView (API Key 唯讀檢視)"]
  ShareView --> Drive
```

---

## 二、技術棧與核心套件

| 層級 | 技術與版本 | 用途說明 |
| :--- | :--- | :--- |
| **前端框架** | React `18.3.1` + TypeScript `5.6.2` | 元件化狀態管理與嚴格型別檢查 |
| **建置工具** | Vite `6.0.3` | 快速開發伺服器與靜態資源打包 |
| **樣式系統** | Tailwind CSS `v4` (`@tailwindcss/vite`) | 響應式直式/手機優先 RWD 排版 |
| **富文本編輯** | TipTap `v3.35.1` | 所見即所得 HTML 編輯器（含表格、縮排、圖片縮放、YouTube 嵌入） |
| **Markdown 解析** | `react-markdown` + `remark-gfm` + `js-yaml` | 支援舊版 `.md` 筆記與 Frontmatter Metadata 解析 |
| **條碼產生** | `qrcode` | TOTP 2FA 綁定與公開分享 QR Code 生成 |
| **CI/CD 部署** | GitHub Actions (`deploy.yml`) | 推送 `main` 自動編譯並發布至 GitHub Pages |

---

## 三、原始碼模組與職責對照

| 路徑 | 模組角色 | 核心職責 |
| :--- | :--- | :--- |
| [src/App.tsx](../src/App.tsx) | 主控台與狀態中樞 | 管理登入授權、PARA 五大分類導覽、三欄/手機單欄切換、自動同步與全域快捷鍵 |
| [src/services/googleAuth.ts](../src/services/googleAuth.ts) | OAuth 授權層 | 封裝 GIS Token 申請、本機儲存、過期偵測（`AuthExpiredError`）與 `googleFetch` |
| [src/services/googleDrive.ts](../src/services/googleDrive.ts) | 雲端硬碟層 | 初始化 `PARA_System/` 目錄、讀寫 `.html`/`.md` 筆記、上傳附件、Google Docs 匯入與公開權限切換 |
| [src/services/googleTasks.ts](../src/services/googleTasks.ts) | 待辦任務層 | 讀寫專案專屬 Google Tasks 清單；透過 `showHidden=true` 保留於 Calendar 勾選完成的任務 |
| [src/services/googleCalendar.ts](../src/services/googleCalendar.ts) | 行事曆層 | 建立/更新專案死線事件與一小時專注時間塊 |
| [src/services/security.ts](../src/services/security.ts) | 安全驗證層 | 實作 PBKDF2（600,000 次迭代）密碼雜湊、TOTP 2FA 驗證、復原碼與失敗鎖定機制 |
| [src/services/backup.ts](../src/services/backup.ts) | 備份與還原層 | 全庫筆記與 Tasks JSON 匯出（`buildParaBackupPayload`）及防覆蓋安全還原（`restoreParaBackupNotes`） |
| [src/components/HtmlInboxEditor.tsx](../src/components/HtmlInboxEditor.tsx) | 富文本編輯器 | TipTap 編輯器整合圖片上傳、YouTube 嵌入、附件管理與語音輸入 |
| [src/components/NoteMetaHeader.tsx](../src/components/NoteMetaHeader.tsx) | 專案屬性標頭 | 狀態、優先級、起訖日、進度條、里程碑、跨分類流動與公開分享開關 |
| [src/components/ProjectMemoCards.tsx](../src/components/ProjectMemoCards.tsx) | 專案備忘小卡片 | 多色便利貼式專案備忘卡片新增、釘選與編輯 |
| [src/components/SingleProjectGantt.tsx](../src/components/SingleProjectGantt.tsx) | 單專案甘特圖 | 整合專案總期程、里程碑與 Google Tasks 時間條、拖曳排程、前置相依連線與已完成標記 |
| [src/components/ProjectGanttView.tsx](../src/components/ProjectGanttView.tsx) | 全專案甘特圖 | 跨專案時間軸總覽與期程調整 |
| [src/components/ProjectKanbanView.tsx](../src/components/ProjectKanbanView.tsx) | 專案看板 | 依狀態分欄檢視與拖曳變更專案狀態 |
| [src/components/TasksCalendarPanel.tsx](../src/components/TasksCalendarPanel.tsx) | 右側任務與行事曆 | 管理 Google Tasks 清單、任務刪除線顯示、附件總覽與 Calendar 排程 |
| [src/components/PublicShareView.tsx](../src/components/PublicShareView.tsx) | 唯讀分享頁 | 透過 URL `?share=<fileId>` 以唯讀模式呈現指定專案（含備忘卡片、甘特圖摘要與本文） |
| [src/components/BackupHelpModal.tsx](../src/components/BackupHelpModal.tsx) | 備份與手冊視窗 | 系統內建一鍵備份/還原介面與四合一手冊快速查閱 |

---

## 四、Google 雲端硬碟資料結構

系統登入後會於個人 Google Drive 根目錄自動建立 `PARA_System/` 並維護以下子目錄：

- `00_Inbox`：收集箱筆記
- `10_Projects`：專案筆記
- `20_Areas`：領域筆記
- `30_Resources`：資源筆記
- `40_Archives`：封存筆記
- `_Attachments`：筆記內嵌入的圖片與上傳檔案實體
- `.para_security.json`：加密後的安全鎖設定檔（僅存密碼雜湊與 TOTP 密鑰，不存明文密碼）

### 筆記檔案儲存格式
- **HTML 筆記（預設）**：以 `<!-- PARA_META {...} -->` 將專案屬性 JSON 嵌入 HTML 檔案開頭（由 [htmlMeta.ts](../src/utils/htmlMeta.ts) 序列化與解析），確保單一檔案即可攜帶完整資訊，即使脫離本系統也能用瀏覽器直接開啟閱讀。
- **Markdown 筆記（相容）**：使用標準 YAML Frontmatter 儲存 Metadata（由 [frontmatter.ts](../src/utils/frontmatter.ts) 處理）。

---

## 五、RWD 與直式手機閱讀設計

- 針對直式螢幕與手機閱讀優先設計：窄螢幕（`< 1024px`）自動切換為單欄專注閱讀視圖，透過頂部返回鍵與滑出式側邊欄（左欄分類導覽、右欄任務與行事曆）切換，避免多欄擠壓文字閱讀區。
- 桌機寬螢幕（`>= 1024px`）維持左導覽、中清單/編輯區、右待辦行事曆之三欄工作流。
