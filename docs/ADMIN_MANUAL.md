# PARA 個人工作空間｜管理者手冊

本手冊適用於系統擁有者與維運開發者，涵蓋 Google Cloud Platform (GCP) OAuth 設定、安全閘門管理、GitHub Pages 自動化部署與常見故障排除。

---

## 一、GCP 憑證與 API 設定

本系統透過前端 OAuth 2.0（Google Identity Services）與 Google API Key 運作，請於 [Google Cloud Console](https://console.cloud.google.com/) 確認以下設定：

### 1. 必備啟用 API
- **Google Drive API**（核心筆記、資料夾與附件儲存）
- **Google Tasks API**（專案待辦清單與任務狀態同步）
- **Google Calendar API**（專案死線與專注時間塊）

### 2. OAuth 2.0 用戶端設定
- **應用程式類型**：網頁應用程式（Web application）
- **已授權的 JavaScript 來源（Authorized JavaScript origins）**：
  - 線上正式環境：`https://deediao.tw`
  - 本機開發環境：`http://localhost:5173`
  - （注意：不可填寫子路徑如 `/para/`，僅填寫 `協定 + 網域 + 連接埠`）
- **已授權的重新導向 URI**：依 GIS Token 模式需求可保留空白或設定對應 Origin。

### 3. API Key 與公開分享權限
- 若需使用 `?share=<fileId>` 唯讀外部觀看模式，須於環境變數或 [googleAuth.ts](../src/services/googleAuth.ts) 設定具備 Google Drive API 唯讀權限的 API Key，並建議於 GCP 限制 HTTP Referrer 為 `https://deediao.tw/*`。

---

## 二、安全閘門（SecurityGate）維運

為防止公用電腦或公開網路環境誤用，線上正式環境（非 `localhost` / `127.0.0.1`）預設啟用雙重安全閘門（實作於 [security.ts](../src/services/security.ts) 與 [SecurityGate.tsx](../src/components/SecurityGate.tsx)）：

- **密碼雜湊演算法**：PBKDF2-SHA256，迭代次數 `600,000` 次（`PBKDF2_ITERATIONS`），隨機鹽值（Salt）。
- **兩步驟驗證（TOTP 2FA）**：標準 6 碼動態驗證碼（可搭配 Google Authenticator / 1Password / Bitwarden）與 6 組一次性復原碼。
- **防護機制**：
  - 連續驗證失敗 `5` 次自動鎖定 `15` 分鐘（`MAX_AUTH_FAILURES` / `AUTH_LOCKOUT_MS`）。
  - 解鎖工作階段有效期限為 `2` 小時（`SECURITY_SESSION_TTL_MS`），逾時需重新驗證。
- **設定檔位置**：儲存於使用者 Google Drive `PARA_System/.para_security.json`。若遺失 2FA 裝置且復原碼用罄，可於 Google Drive 刪除該檔案後重新登入設定（不會影響任何筆記資料）。

---

## 三、部署與網域設定（GitHub Pages）

### 1. 自動化 CI/CD 流程
推送程式碼至 `main` 分支時，[.github/workflows/deploy.yml](../.github/workflows/deploy.yml) 會自動執行：
1. `npm ci` 安裝相依套件。
2. `npm run build`（執行 `tsc -b && vite build` 產出 `./dist`）。
3. 透過 `actions/deploy-pages@v4` 部署至 GitHub Pages。

### 2. 子路徑與自訂網域
- `vite.config.ts` 中 `base` 設定須與線上路徑 `/para/` 一致，確保 `https://deediao.tw/para/` 靜態資源路徑正確載入。
- DNS 設定由 `deediao.tw` 指向 GitHub Pages，並確認 GitHub Repository Settings → Pages 已啟用 HTTPS 強制加密。

---

## 四、系統開發與發布指令

```bash
# 1. 本機啟動開發伺服器（預設 http://localhost:5173）
npm run dev

# 2. TypeScript 型別檢查與正式版建置
npm run build

# 3. 預覽正式版建置結果
npm run preview

# 4. 本機常駐服務（macOS LaunchAgent，固定監聽 http://localhost:5173）
npm run daemon:status    # 檢查 5173 連接埠常駐程序
npm run daemon:restart   # 強制重啟 LaunchAgent 常駐服務

# 5. 提交並觸發線上自動部署
git add -A
git commit -m "chore: update para workspace"
git push origin main
```

### 本機常駐守護架構（防止 `localhost:5173` 拒絕連線）
- 由 macOS 原生 `launchd` 託管（設定檔：`~/Library/LaunchAgents/tw.deediao.para.local.plist`，範本存於 [scripts/tw.deediao.para.local.plist](../scripts/tw.deediao.para.local.plist)）。
- 啟動腳本：[scripts/serve-local.mjs](../scripts/serve-local.mjs)（直接透過 Vite `createServer` Node API 鎖定 `port: 5173` 與 `strictPort: true`，避免 CLI 因無 TTY / stdin 關閉而自動退出）。
- 具備 `RunAtLoad`（開機自動啟動）與 `KeepAlive`（程序崩潰或被關閉後 2 秒內自動重啟），完全不依賴終端機或編輯器視窗。

---

## 五、常見故障排除（Troubleshooting）

| 現象 / 錯誤訊息 | 可能原因 | 處理方式 |
| :--- | :--- | :--- |
| `錯誤 400：origin_mismatch` | 目前網址未列入 GCP OAuth JavaScript 來源 | 至 GCP Console → 憑證 → 加入目前 Origin（如 `https://deediao.tw` 或 `http://localhost:5173`），等待 5 分鐘生效 |
| 外部唯讀連結無法載入筆記 | 該檔案未開啟「公開分享」或 API Key 未啟用 Drive API | 確認該專案已開啟公開分享開關，並檢查 GCP API Key 限制設定 |
| Google Calendar 勾選完成後任務消失 | 舊版查詢帶入 `showHidden=false` | 確認 [googleTasks.ts](../src/services/googleTasks.ts) `listTasks` 使用 `showCompleted=true&showHidden=true` |
| 無法讀取/寫入 Google 雲端硬碟（401） | OAuth Access Token 已過期（預設 1 小時） | 重新點擊登入按鈕取得新 Token；未存草稿會保留於 `localStorage` |
| 部署後頁面空白或資源 404 | `vite.config.ts` 的 `base` 與實際 URL 子路徑不符 | 確認 `base` 為 `/para/` 並重新執行 `npm run build` 部署 |
