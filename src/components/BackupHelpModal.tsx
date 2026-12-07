import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CloudUpload,
  Cpu,
  Download,
  ExternalLink,
  HardDriveDownload,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { ParaDriveFile, ParaFolderMap } from '../types/para';
import {
  AUTO_BACKUP_INTERVAL_MS,
  buildParaBackupPayload,
  downloadBackupJson,
  getLastCloudBackupTimestamp,
  isAutoCloudBackupEnabled,
  ParaBackupPayload,
  restoreFromDriveBackupFile,
  restoreParaBackupNotes,
  runCloudBackupToDrive,
  setAutoCloudBackupEnabled,
} from '../services/backup';
import {
  type DriveBackupFileSummary,
  listDriveBackups,
} from '../services/googleDrive';

interface BackupHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  files: ParaDriveFile[];
  folderMap: ParaFolderMap | null;
  onReloadFiles: () => Promise<void>;
}

type ModalTab = 'backup' | 'user' | 'admin' | 'arch';

const LAST_BACKUP_STORAGE_KEY = 'para_last_backup_at';

export function BackupHelpModal({
  isOpen,
  onClose,
  token,
  files,
  folderMap,
  onReloadFiles,
}: BackupHelpModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('backup');
  const [isBusy, setIsBusy] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [lastBackupAt, setLastBackupAt] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_BACKUP_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [autoCloudEnabled, setAutoCloudEnabled] = useState<boolean>(() =>
    isAutoCloudBackupEnabled()
  );
  const [lastCloudTs, setLastCloudTs] = useState<number | null>(() =>
    getLastCloudBackupTimestamp()
  );
  const [cloudBackups, setCloudBackups] = useState<DriveBackupFileSummary[]>(
    []
  );
  const [loadingCloudList, setLoadingCloudList] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadCloudBackups = async () => {
    if (!token || !folderMap?.backupsId) return;
    setLoadingCloudList(true);
    try {
      const list = await listDriveBackups(token, folderMap.backupsId);
      setCloudBackups(list);
    } catch (err) {
      console.warn('讀取雲端備份清單失敗:', err);
    } finally {
      setLoadingCloudList(false);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === 'backup' && folderMap?.backupsId) {
      void loadCloudBackups();
    }
  }, [isOpen, activeTab, folderMap?.backupsId]);

  if (!isOpen) return null;

  const handleCloudBackupNow = async () => {
    if (!token || !folderMap || isBusy) return;
    setIsBusy(true);
    setStatusMsg('');
    setProgressMsg('準備備份至 Google Drive...');
    try {
      const uploaded = await runCloudBackupToDrive(
        token,
        folderMap,
        files,
        (msg) => setProgressMsg(msg)
      );
      setLastCloudTs(Date.now());
      await loadCloudBackups();
      setStatusMsg(
        `已成功備份至 Google Drive：PARA_System/_Backups/${uploaded.name}`
      );
    } catch (err) {
      setStatusMsg(
        `雲端備份失敗：${err instanceof Error ? err.message : '未知錯誤'}`
      );
    } finally {
      setProgressMsg('');
      setIsBusy(false);
    }
  };

  const handleRestoreFromCloud = async (backup: DriveBackupFileSummary) => {
    if (!token || !folderMap || isBusy) return;
    if (
      !window.confirm(
        `確定從雲端備份「${backup.name}」還原筆記嗎？\n（遇同名檔案將自動加上「_還原_日期」後綴，不會覆蓋現有筆記）`
      )
    ) {
      return;
    }
    setIsBusy(true);
    setStatusMsg('');
    try {
      const result = await restoreFromDriveBackupFile(
        token,
        folderMap,
        files,
        backup.id,
        (msg) => setProgressMsg(msg)
      );
      await onReloadFiles();
      setStatusMsg(
        `雲端還原完成：成功 ${result.restored} 篇${
          result.failed > 0 ? `，失敗 ${result.failed} 篇` : ''
        }。`
      );
    } catch (err) {
      setStatusMsg(
        `雲端還原失敗：${err instanceof Error ? err.message : '未知錯誤'}`
      );
    } finally {
      setProgressMsg('');
      setIsBusy(false);
    }
  };

  const handleExportBackup = async () => {
    if (!token || isBusy) return;
    setIsBusy(true);
    setStatusMsg('');
    setProgressMsg('準備匯出備份...');
    try {
      const payload = await buildParaBackupPayload(token, files, (msg) =>
        setProgressMsg(msg)
      );
      const fileName = downloadBackupJson(payload);
      const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
      try {
        localStorage.setItem(LAST_BACKUP_STORAGE_KEY, nowStr);
      } catch {
        // ignore storage quota errors
      }
      setLastBackupAt(nowStr);
      setStatusMsg(
        `已完成備份匯出：${fileName}（共 ${payload.notesCount} 篇筆記、${payload.taskListsCount} 組待辦清單）`
      );
    } catch (err) {
      setStatusMsg(
        `備份匯出失敗：${err instanceof Error ? err.message : '未知錯誤'}`
      );
    } finally {
      setProgressMsg('');
      setIsBusy(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !token || !folderMap || isBusy) return;

    setIsBusy(true);
    setStatusMsg('');
    setProgressMsg('正在解析備份檔案...');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ParaBackupPayload;
      if (
        parsed.app !== 'para-workspace' ||
        !Array.isArray(parsed.notes)
      ) {
        throw new Error('非有效的 PARA 備份 JSON 檔案');
      }
      if (
        !window.confirm(
          `確定從「${file.name}」還原 ${parsed.notes.length} 篇筆記至 Google 雲端硬碟嗎？\n（若同分類已有同名檔案，系統將自動加上「_還原_日期」後綴，不會覆蓋現有筆記）`
        )
      ) {
        setProgressMsg('');
        setIsBusy(false);
        return;
      }

      const result = await restoreParaBackupNotes(
        token,
        folderMap,
        files,
        parsed,
        (msg) => setProgressMsg(msg)
      );
      await onReloadFiles();
      setStatusMsg(
        `還原完成：成功 ${result.restored} 篇${
          result.failed > 0 ? `，失敗 ${result.failed} 篇` : ''
        }。`
      );
    } catch (err) {
      setStatusMsg(
        `還原失敗：${err instanceof Error ? err.message : 'JSON 格式錯誤'}`
      );
    } finally {
      setProgressMsg('');
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-stone-200 rounded-2xl shadow-xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-stone-200 flex items-center justify-between bg-stone-50">
          <div className="flex items-center gap-2">
            <HardDriveDownload className="w-4 h-4 text-amber-700" />
            <h2 className="text-sm font-bold text-stone-900">
              系統備份與使用／管理手冊
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 cursor-pointer"
            title="關閉"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-5 pt-2.5 border-b border-stone-200 flex gap-1 overflow-x-auto bg-white">
          {(
            [
              { id: 'backup', label: '備份與還原', icon: HardDriveDownload },
              { id: 'user', label: '使用手冊', icon: BookOpen },
              { id: 'admin', label: '管理者手冊', icon: ShieldCheck },
              { id: 'arch', label: '系統架構', icon: Cpu },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-amber-700 text-amber-900'
                    : 'border-transparent text-stone-500 hover:text-stone-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 text-xs text-stone-700 space-y-4 leading-relaxed">
          {activeTab === 'backup' && (
            <div className="space-y-4">
              {/* 每 3 天自動雲端備份區塊 */}
              <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-stone-900">
                        每 3 天自動備份至 Google Drive
                      </p>
                      <label className="inline-flex items-center gap-1 text-[11px] text-stone-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoCloudEnabled}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setAutoCloudEnabled(next);
                            setAutoCloudBackupEnabled(next);
                          }}
                          className="accent-emerald-700"
                        />
                        啟用
                      </label>
                    </div>
                    <p className="text-[11px] text-stone-600 mt-0.5">
                      儲存位置：<code className="px-1 bg-white rounded">PARA_System/_Backups/</code>
                      {lastCloudTs
                        ? `｜上次雲端備份：${new Date(lastCloudTs).toLocaleString('zh-TW', { hour12: false })}｜下次預計：${new Date(lastCloudTs + AUTO_BACKUP_INTERVAL_MS).toLocaleDateString('zh-TW')}`
                        : '｜尚未執行過自動雲端備份'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy || !folderMap}
                      onClick={() => void handleCloudBackupNow()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <CloudUpload className="w-3.5 h-3.5" />
                      立即備份至 Google Drive
                    </button>
                    <button
                      type="button"
                      disabled={loadingCloudList || !folderMap}
                      onClick={() => void loadCloudBackups()}
                      className="p-1.5 rounded-lg bg-white border border-stone-300 hover:border-emerald-600 text-stone-600 cursor-pointer"
                      title="重新整理雲端備份清單"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingCloudList ? 'animate-spin' : ''}`}
                      />
                    </button>
                  </div>
                </div>

                {cloudBackups.length > 0 && (
                  <div className="bg-white/90 border border-emerald-200/80 rounded-lg divide-y divide-stone-100 max-h-40 overflow-y-auto">
                    {cloudBackups.map((item) => (
                      <div
                        key={item.id}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-stone-800 truncate block">
                            {item.name}
                          </span>
                          <span className="text-[10px] text-stone-400">
                            {item.modifiedTime
                              ? new Date(item.modifiedTime).toLocaleString('zh-TW', {
                                  hour12: false,
                                })
                              : ''}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.webViewLink && (
                            <a
                              href={item.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1 text-stone-500 hover:text-stone-900"
                              title="於 Google Drive 開啟"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRestoreFromCloud(item)}
                            className="px-2 py-0.5 rounded bg-stone-100 hover:bg-amber-100 text-stone-700 hover:text-amber-900 font-medium cursor-pointer"
                          >
                            還原
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-stone-900">
                      全庫離線備份（JSON 快照）
                    </p>
                    <p className="text-[11px] text-stone-600 mt-0.5">
                      目前雲端筆記共 <strong>{files.length}</strong> 篇
                      {lastBackupAt ? `｜上次匯出：${lastBackupAt}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleExportBackup()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      匯出完整備份
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || !folderMap}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-stone-300 hover:border-amber-600 text-stone-800 font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      從 JSON 還原
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={(e) => void handleRestoreFile(e)}
                    />
                  </div>
                </div>
                {progressMsg && (
                  <p className="text-[11px] text-amber-800 font-medium">
                    {progressMsg}
                  </p>
                )}
                {statusMsg && (
                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                    {statusMsg}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="font-bold text-stone-900">三層備份保護機制</h3>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong>L1 本機草稿防遺失</strong>：編輯中內容即時寫入瀏覽器{' '}
                    <code className="px-1 bg-stone-100 rounded">localStorage</code>
                    ，斷網或誤關分頁重新開啟可恢復未存內容。
                  </li>
                  <li>
                    <strong>L2 Google Drive 原生版本紀錄</strong>：所有筆記以獨立{' '}
                    <code className="px-1 bg-stone-100 rounded">.html</code> /{' '}
                    <code className="px-1 bg-stone-100 rounded">.md</code>{' '}
                    檔案存於{' '}
                    <code className="px-1 bg-stone-100 rounded">PARA_System/</code>
                    ，可於 Google 雲端硬碟右鍵「管理版本」回溯歷史。
                  </li>
                  <li>
                    <strong>L3 全庫 JSON 離線快照</strong>：一鍵打包五大分類筆記、專案
                    Metadata、備忘小卡、里程碑與 Google Tasks 清單（含已完成任務），供異地封存與快速重建。
                  </li>
                </ul>
              </div>
            </div>
          )}

          {activeTab === 'user' && (
            <div className="space-y-3">
              <h3 className="font-bold text-stone-900">PARA 使用手冊重點</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>收集箱與快速擷取</strong>：按{' '}
                  <code className="px-1 bg-stone-100 rounded">⌘K</code> /{' '}
                  <code className="px-1 bg-stone-100 rounded">Ctrl+K</code>{' '}
                  隨時新增靈感；支援從 Google Docs / Keep 匯入。
                </li>
                <li>
                  <strong>專案管理三視圖</strong>：於「1. 專案」可切換
                  <strong>筆記</strong>、<strong>甘特圖</strong>（支援拖曳排程與橘點前置相依連線）與
                  <strong>看板</strong>。
                </li>
                <li>
                  <strong>多媒體與備忘小卡</strong>：編輯器支援圖片上傳、YouTube 連結嵌入、檔案附件與顏色釘選的「專案備忘小卡片」。
                </li>
                <li>
                  <strong>Google Tasks & Calendar 同步</strong>：右側面板綁定專案清單；於 Google Calendar 勾選完成的任務會保留並顯示刪除線與甘特圖「已完成」標記。
                </li>
                <li>
                  <strong>唯讀外部公開分享</strong>：開啟專案「公開分享」即可產生{' '}
                  <code className="px-1 bg-stone-100 rounded">?share=&lt;fileId&gt;</code>{' '}
                  唯讀連結供外部檢視。
                </li>
              </ul>
              <p className="text-[11px] text-stone-500">
                完整圖文說明請參閱專案庫內{' '}
                <code className="px-1 bg-stone-100 rounded">docs/USER_MANUAL.md</code>。
              </p>
            </div>
          )}

          {activeTab === 'admin' && (
            <div className="space-y-3">
              <h3 className="font-bold text-stone-900">管理者與維運手冊重點</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>GCP OAuth 2.0 授權來源</strong>：須於 Google Cloud Console 註冊{' '}
                  <code className="px-1 bg-stone-100 rounded">https://deediao.tw</code> 與{' '}
                  <code className="px-1 bg-stone-100 rounded">http://localhost:5173</code>{' '}
                  並啟用 Drive、Tasks、Calendar API。
                </li>
                <li>
                  <strong>安全鎖（SecurityGate）</strong>：線上版預設啟用 PBKDF2（600,000 次迭代）密碼驗證與 TOTP 兩步驟驗證，連續失敗 5 次鎖定 15 分鐘。
                </li>
                <li>
                  <strong>自動化部署</strong>：推送至 GitHub{' '}
                  <code className="px-1 bg-stone-100 rounded">main</code> 分支即觸發{' '}
                  <code className="px-1 bg-stone-100 rounded">.github/workflows/deploy.yml</code>{' '}
                  建置並發布至 <code className="px-1 bg-stone-100 rounded">https://deediao.tw/para/</code>。
                </li>
              </ul>
              <p className="text-[11px] text-stone-500">
                完整維運與故障排除 SOP 請參閱{' '}
                <code className="px-1 bg-stone-100 rounded">docs/ADMIN_MANUAL.md</code>。
              </p>
            </div>
          )}

          {activeTab === 'arch' && (
            <div className="space-y-3">
              <h3 className="font-bold text-stone-900">純前端無伺服器系統架構</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>前端應用層</strong>：React 18 + TypeScript + Vite 6 + Tailwind CSS v4 + TipTap 富文本編輯器，全靜態託管於 GitHub Pages。
                </li>
                <li>
                  <strong>個人資料儲存層</strong>：直接透過使用者瀏覽器 OAuth Access Token 呼叫 Google Drive API，所有筆記與附件皆存於個人雲端{' '}
                  <code className="px-1 bg-stone-100 rounded">PARA_System/</code> 目錄，不經過任何第三方後端。
                </li>
                <li>
                  <strong>時間與任務層</strong>：Google Tasks API（待辦與子項目狀態、`showHidden=true` 保留已完成）與 Google Calendar API（死線與專注時間塊）。
                </li>
              </ul>
              <p className="text-[11px] text-stone-500">
                完整架構圖與檔案模組對照表請參閱{' '}
                <code className="px-1 bg-stone-100 rounded">docs/SYSTEM_ARCHITECTURE.md</code>。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
