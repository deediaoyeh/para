import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Cloud,
  CloudOff,
  Compass,
  FolderKanban,
  Inbox,
  Lock,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  PARA_BUCKETS,
  type ParaBucket,
  type ParaDriveFile,
  type ParaFolderMap,
  type ParaNoteMeta,
} from './types/para';
import {
  AuthExpiredError,
  clearStoredToken,
  getStoredToken,
  requestGoogleAccessToken,
} from './services/googleAuth';
import * as driveApi from './services/googleDrive';
import {
  parseMarkdownWithFrontmatter,
  serializeMarkdownWithFrontmatter,
} from './utils/frontmatter';
import { parseHtmlWithMeta, serializeHtmlWithMeta } from './utils/htmlMeta';
import { extractDriveAttachmentsFromHtml } from './utils/htmlAttachments';
import { LoginScreen } from './components/LoginScreen';
import { SecurityGate } from './components/SecurityGate';
import { NoteEditor } from './components/NoteEditor';
import { HtmlInboxEditor } from './components/HtmlInboxEditor';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { TasksCalendarPanel } from './components/TasksCalendarPanel';
import {
  clearSecuritySession,
  isSecuritySessionValid,
  type ParaSecurityConfig,
} from './services/security';

const BUCKET_ICONS: Record<ParaBucket, typeof Inbox> = {
  inbox: Inbox,
  projects: FolderKanban,
  areas: Compass,
  resources: BookOpen,
  archives: Archive,
};

export function App() {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // 雙重驗證安全閘門狀態（PBKDF2-600k + TOTP 2FA）
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityConfig, setSecurityConfig] = useState<ParaSecurityConfig | null>(null);
  const [securityFileId, setSecurityFileId] = useState<string | undefined>(undefined);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => isSecuritySessionValid());
  const [isResettingSecurity, setIsResettingSecurity] = useState(false);

  const [folderMap, setFolderMap] = useState<ParaFolderMap | null>(null);
  const [files, setFiles] = useState<ParaDriveFile[]>([]);
  const [activeBucket, setActiveBucket] = useState<ParaBucket>('projects');
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  const [activeFile, setActiveFile] = useState<ParaDriveFile | null>(null);
  const [noteMeta, setNoteMeta] = useState<ParaNoteMeta>({});
  const [noteBody, setNoteBody] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [isQuickOpen, setIsQuickOpen] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('para_auto_sync_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncTick, setSyncTick] = useState(0);
  const activeFileRef = useRef<ParaDriveFile | null>(null);
  const isDirtyRef = useRef(false);
  const isSavingRef = useRef(false);

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    isSavingRef.current = isSaving;
  }, [isSaving]);

  useEffect(() => {
    localStorage.setItem('para_auto_sync_enabled', String(autoSyncEnabled));
  }, [autoSyncEnabled]);

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof AuthExpiredError) {
      setToken(null);
      setAuthError(err.message);
      return;
    }
    const msg = err instanceof Error ? err.message : '發生未知錯誤';
    setStatusBanner(msg);
  }, []);

  const loadWorkspace = useCallback(
    async (accessToken: string, options?: { silent?: boolean; refreshTasks?: boolean }) => {
      if (!options?.silent) {
        setIsSyncingDrive(true);
        setStatusBanner(null);
      }
      try {
        const map = await driveApi.ensureParaFolders(accessToken);
        setFolderMap(map);
        const results = await Promise.all(
          PARA_BUCKETS.map((b) =>
            driveApi.listBucketFiles(accessToken, map.folders[b.key], b.key)
          )
        );
        const allFiles = results.flat();
        setFiles(allFiles);
        setLastSyncedAt(new Date());

        // 若目前正在檢視的筆記未處於未儲存編輯狀態，且雲端版本已更新（例如另一端剛修改），自動拉取最新內容
        const current = activeFileRef.current;
        if (current && !isDirtyRef.current && !isSavingRef.current) {
          const latest = allFiles.find((f) => f.id === current.id);
          if (
            latest &&
            latest.modifiedTime &&
            latest.modifiedTime !== current.modifiedTime &&
            (latest.isHtml || latest.isMarkdown)
          ) {
            const raw = await driveApi.readMarkdownFile(accessToken, latest.id);
            if (latest.isHtml) {
              const { meta, html } = parseHtmlWithMeta(raw);
              setNoteMeta(meta);
              setNoteBody(html);
            } else {
              const { meta, body } = parseMarkdownWithFrontmatter(raw);
              setNoteMeta(meta);
              setNoteBody(body);
            }
            setActiveFile(latest);
          }
        }

        if (options?.refreshTasks) {
          setSyncTick((prev) => prev + 1);
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        if (!options?.silent) {
          setIsSyncingDrive(false);
        }
      }
    },
    [handleApiError]
  );

  // 登入 Google 後先檢查雲端硬碟安全設定檔 (_security.json)
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setSecurityLoading(true);
    (async () => {
      try {
        const map = await driveApi.ensureParaFolders(token);
        if (cancelled) return;
        setFolderMap(map);
        const secFile = await driveApi.readSecurityConfigFile(token, map.rootId);
        if (cancelled) return;
        if (secFile) {
          setSecurityFileId(secFile.fileId);
          setSecurityConfig(JSON.parse(secFile.raw) as ParaSecurityConfig);
          setIsUnlocked(isSecuritySessionValid());
        } else {
          setSecurityFileId(undefined);
          setSecurityConfig(null);
          setIsUnlocked(false);
        }
      } catch (err) {
        if (!cancelled) handleApiError(err);
      } finally {
        if (!cancelled) setSecurityLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, handleApiError]);

  // 通過雙重驗證後才載入所有筆記與工作空間資料
  useEffect(() => {
    if (token && isUnlocked && securityConfig && !isResettingSecurity) {
      void loadWorkspace(token);
    }
  }, [token, isUnlocked, securityConfig, isResettingSecurity, loadWorkspace]);

  // 每分鐘檢查 2 小時工作階段憑證是否過期，到期自動重新上鎖
  useEffect(() => {
    if (!token || !isUnlocked) return;
    const id = window.setInterval(() => {
      if (!isSecuritySessionValid()) {
        setIsUnlocked(false);
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [token, isUnlocked]);

  const handleSaveSecurityConfig = useCallback(
    async (nextConfig: ParaSecurityConfig) => {
      if (!token || !folderMap) {
        throw new Error('尚未連線 Google 雲端硬碟');
      }
      const savedId = await driveApi.saveSecurityConfigFile(
        token,
        folderMap.rootId,
        JSON.stringify(nextConfig, null, 2),
        securityFileId
      );
      setSecurityFileId(savedId);
      setSecurityConfig(nextConfig);
    },
    [token, folderMap, securityFileId]
  );

  const handleLockWorkspace = () => {
    clearSecuritySession();
    setIsUnlocked(false);
    setIsResettingSecurity(false);
  };

  const handleLogin = async (clientId: string) => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const accessToken = await requestGoogleAccessToken(clientId, '');
      setToken(accessToken);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google 登入失敗');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    clearStoredToken();
    clearSecuritySession();
    setToken(null);
    setIsUnlocked(false);
    setSecurityConfig(null);
    setSecurityFileId(undefined);
    setIsResettingSecurity(false);
    setFolderMap(null);
    setFiles([]);
    setActiveFile(null);
  };

  const openFile = async (file: ParaDriveFile) => {
    if (!token) return;
    setActiveBucket(file.bucket);
    setActiveFile(file);
    setIsDirty(false);

    if (!file.isMarkdown && !file.isHtml) {
      setNoteMeta({});
      setNoteBody('');
      return;
    }

    const draftKey = `para_draft_${file.id}`;
    const savedDraft = localStorage.getItem(draftKey);

    try {
      const raw = savedDraft ?? (await driveApi.readMarkdownFile(token, file.id));
      if (file.isHtml) {
        const { meta, html } = parseHtmlWithMeta(raw);
        setNoteMeta(meta);
        setNoteBody(html);
      } else {
        const { meta, body } = parseMarkdownWithFrontmatter(raw);
        setNoteMeta(meta);
        setNoteBody(body);
      }
      if (savedDraft) {
        setIsDirty(true);
        setStatusBanner('已還原尚未同步的本機草稿');
      }
    } catch (err) {
      handleApiError(err);
    }
  };

  const saveCurrentNote = useCallback(
    async (overrideMeta?: ParaNoteMeta, overrideBody?: string) => {
      if (!token || !activeFile || (!activeFile.isMarkdown && !activeFile.isHtml)) {
        return;
      }
      setIsSaving(true);
      try {
        const bodyToSave = overrideBody ?? noteBody;
        if (activeFile.isHtml) {
          const content = serializeHtmlWithMeta(
            overrideMeta ?? noteMeta,
            bodyToSave
          );
          await driveApi.updateHtmlFile(token, activeFile.id, content);
        } else {
          const content = serializeMarkdownWithFrontmatter(
            overrideMeta ?? noteMeta,
            bodyToSave
          );
          await driveApi.updateMarkdownFile(token, activeFile.id, content);
        }
        localStorage.removeItem(`para_draft_${activeFile.id}`);
        setIsDirty(false);
        setStatusBanner(null);
        setLastSyncedAt(new Date());
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsSaving(false);
      }
    },
    [token, activeFile, noteMeta, noteBody, handleApiError]
  );

  // 手動立即同步：先上傳未儲存變更，再從雲端拉取最新筆記清單、目前筆記最新版本與 Tasks/Calendar
  const handleManualSync = useCallback(async () => {
    if (!token || isSyncingDrive) return;
    setIsSyncingDrive(true);
    try {
      if (isDirtyRef.current && activeFileRef.current) {
        await saveCurrentNote();
      }
      await loadWorkspace(token, { silent: false, refreshTasks: true });
    } finally {
      setIsSyncingDrive(false);
    }
  }, [token, isSyncingDrive, saveCurrentNote, loadWorkspace]);

  // 自動儲存（停止輸入 2 秒後自動同步上 Google 雲端硬碟）
  useEffect(() => {
    if (!token || !autoSyncEnabled || !isDirty || isSaving || !activeFile) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveCurrentNote();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [token, autoSyncEnabled, isDirty, isSaving, activeFile, noteMeta, noteBody, saveCurrentNote]);

  // 自動拉取同步：視窗切回焦點時 + 每 30 秒定期背景同步（讓 localhost 與線上雲端平台即時保持一致）
  useEffect(() => {
    if (!token || !autoSyncEnabled || !isUnlocked || isResettingSecurity) return;

    const triggerPull = () => {
      if (document.visibilityState === 'visible') {
        void loadWorkspace(token, { silent: true, refreshTasks: true });
      }
    };

    const intervalId = window.setInterval(triggerPull, 30_000);
    window.addEventListener('focus', triggerPull);
    document.addEventListener('visibilitychange', triggerPull);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', triggerPull);
      document.removeEventListener('visibilitychange', triggerPull);
    };
  }, [token, autoSyncEnabled, loadWorkspace]);

  // Persist local draft when dirty
  useEffect(() => {
    if (!activeFile || (!activeFile.isMarkdown && !activeFile.isHtml) || !isDirty) {
      return;
    }
    const serialized = activeFile.isHtml
      ? serializeHtmlWithMeta(noteMeta, noteBody)
      : serializeMarkdownWithFrontmatter(noteMeta, noteBody);
    localStorage.setItem(`para_draft_${activeFile.id}`, serialized);
  }, [activeFile, noteMeta, noteBody, isDirty]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, Cmd/Ctrl+S)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickOpen((prev) => !prev);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty) {
          void saveCurrentNote();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDirty, saveCurrentNote]);

  const createNoteInBucket = async (bucket: ParaBucket, titleInput?: string) => {
    if (!token || !folderMap) return;
    const title =
      titleInput?.trim() || window.prompt('請輸入新筆記標題：')?.trim();
    if (!title) return;

    const initialMeta: ParaNoteMeta =
      bucket === 'projects' ? { status: 'active' } : {};

    try {
      const initialHtml = `<h1>${title}</h1><p><br></p>`;
      const content = serializeHtmlWithMeta(initialMeta, initialHtml);
      const created = await driveApi.createHtmlFile(
        token,
        folderMap.folders[bucket],
        title,
        content
      );
      const newFile: ParaDriveFile = { ...created, bucket };
      setFiles((prev) => [newFile, ...prev]);
      setActiveBucket(bucket);
      setActiveFile(newFile);
      setNoteMeta(initialMeta);
      setNoteBody(initialHtml);
      setIsDirty(false);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleMoveBucket = async (target: ParaBucket) => {
    if (!token || !folderMap || !activeFile || activeFile.bucket === target) {
      return;
    }
    try {
      await driveApi.moveDriveFile(
        token,
        activeFile.id,
        folderMap.folders[activeFile.bucket],
        folderMap.folders[target]
      );
      const updated = { ...activeFile, bucket: target };
      setFiles((prev) =>
        prev.map((f) => (f.id === activeFile.id ? updated : f))
      );
      setActiveFile(updated);
      setActiveBucket(target);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleTrashActiveFile = async () => {
    if (!token || !activeFile) return;
    const attachments = activeFile.isHtml
      ? extractDriveAttachmentsFromHtml(noteBody)
      : [];
    const confirmMsg =
      attachments.length > 0
        ? `確定刪除「${activeFile.name}」並同時永久清除此筆記內的 ${attachments.length} 個雲端硬碟附件嗎？`
        : `確定將「${activeFile.name}」移至雲端硬碟垃圾桶？`;
    if (!window.confirm(confirmMsg)) {
      return;
    }
    try {
      if (attachments.length > 0) {
        await Promise.all(
          attachments.map((att) =>
            driveApi.deleteDriveFilePermanently(token, att.id)
          )
        );
      }
      await driveApi.trashDriveFile(token, activeFile.id);
      localStorage.removeItem(`para_draft_${activeFile.id}`);
      setFiles((prev) => prev.filter((f) => f.id !== activeFile.id));
      setActiveFile(null);
      setNoteMeta({});
      setNoteBody('');
      setIsDirty(false);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleUpdateMetaAndSave = async (patch: Partial<ParaNoteMeta>) => {
    const nextMeta = { ...noteMeta, ...patch };
    setNoteMeta(nextMeta);
    await saveCurrentNote(nextMeta);
  };

  if (!token) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        errorMessage={authError}
        isLoading={isLoggingIn}
      />
    );
  }

  if (securityLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-100 text-xs text-stone-500">
        正在驗證雲端安全閘門狀態...
      </div>
    );
  }

  if (!securityConfig || isResettingSecurity) {
    return (
      <SecurityGate
        mode="setup"
        config={securityConfig}
        onSaveConfig={handleSaveSecurityConfig}
        onUnlocked={() => {
          setIsResettingSecurity(false);
          setIsUnlocked(true);
        }}
        onLogout={handleLogout}
        onCancelSetup={
          securityConfig ? () => setIsResettingSecurity(false) : undefined
        }
      />
    );
  }

  if (!isUnlocked) {
    return (
      <SecurityGate
        mode="unlock"
        config={securityConfig}
        onSaveConfig={handleSaveSecurityConfig}
        onUnlocked={() => setIsUnlocked(true)}
        onLogout={handleLogout}
      />
    );
  }

  const bucketFiles = files.filter((f) => f.bucket === activeBucket);
  const inboxCount = files.filter((f) => f.bucket === 'inbox').length;

  return (
    <div className="h-screen w-screen flex flex-col bg-stone-50 overflow-hidden">
      {/* Top Status Banner if error */}
      {statusBanner && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-900 flex items-center justify-between">
          <span>{statusBanner}</span>
          <button
            onClick={() => setStatusBanner(null)}
            className="text-amber-700 hover:underline font-medium cursor-pointer"
          >
            關閉
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Left Navigation Sidebar */}
        <nav className="w-56 bg-stone-100/80 border-r border-stone-200 flex flex-col shrink-0">
          <div className="p-3.5 border-b border-stone-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-stone-900 tracking-tight">
                PARA 工作空間
              </span>
              <button
                onClick={() => void handleManualSync()}
                disabled={isSyncingDrive || isSaving}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 rounded-md disabled:opacity-50 cursor-pointer"
                title="立即與 Google 雲端雙向同步（上傳變更並拉取最新版本）"
              >
                <RefreshCw
                  className={`w-3 h-3 ${isSyncingDrive ? 'animate-spin text-amber-700' : ''}`}
                />
                {isSyncingDrive ? '同步中' : '手動同步'}
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] text-stone-500">
              <button
                type="button"
                onClick={() => setAutoSyncEnabled((prev) => !prev)}
                className={`inline-flex items-center gap-1 hover:text-stone-800 cursor-pointer ${
                  autoSyncEnabled ? 'text-emerald-700 font-medium' : 'text-stone-400'
                }`}
                title="切換自動同步（停止輸入 2 秒自動上傳，切回視窗或每 30 秒自動拉取）"
              >
                {autoSyncEnabled ? (
                  <Cloud className="w-3.5 h-3.5" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5" />
                )}
                {autoSyncEnabled ? '自動同步：開' : '自動同步：關'}
              </button>
              <span className="text-[10px] text-stone-400">
                {lastSyncedAt
                  ? lastSyncedAt.toLocaleTimeString('zh-TW', {
                      hour12: false,
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : '尚未同步'}
              </span>
            </div>
          </div>

          <div className="p-2.5">
            <button
              onClick={() => setIsQuickOpen(true)}
              className="w-full flex items-center justify-between px-2.5 py-1.5 bg-white border border-stone-200 rounded-lg text-xs text-stone-500 hover:border-stone-300 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5" />
                快速擷取 / 搜尋
              </span>
              <kbd className="text-[10px] bg-stone-100 px-1 rounded">⌘K</kbd>
            </button>
          </div>

          <div className="flex-1 px-2 space-y-0.5 overflow-y-auto">
            {PARA_BUCKETS.map((b) => {
              const Icon = BUCKET_ICONS[b.key];
              const isSelected = activeBucket === b.key;
              const count = files.filter((f) => f.bucket === b.key).length;
              return (
                <button
                  key={b.key}
                  onClick={() => setActiveBucket(b.key)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-700 hover:bg-stone-200/60'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-4 h-4" />
                    {b.label}
                  </span>
                  <span
                    className={`text-[11px] px-1.5 py-0.2 rounded-full ${
                      isSelected
                        ? 'bg-stone-700 text-stone-200'
                        : b.key === 'inbox' && inboxCount > 0
                        ? 'bg-amber-200 text-amber-900 font-semibold'
                        : 'text-stone-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="p-2.5 border-t border-stone-200/80 space-y-1">
            <div className="flex items-center justify-between">
              <button
                onClick={handleLockWorkspace}
                className="flex items-center gap-1.5 text-xs text-amber-800 hover:bg-amber-50 px-2 py-1 rounded cursor-pointer font-medium"
                title="立即鎖定工作空間（下次需重新輸入主密碼與 6 位數驗證碼）"
              >
                <Lock className="w-3.5 h-3.5" />
                立即鎖定
              </button>
              <button
                onClick={() => setIsResettingSecurity(true)}
                className="flex items-center gap-1 text-[11px] text-stone-500 hover:text-stone-800 px-1.5 py-1 rounded cursor-pointer"
                title="重設主管理密碼與重新綁定 2FA QR Code"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                重設 2FA
              </button>
            </div>
            <div className="flex items-center justify-between">
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-800 px-2 py-1 rounded cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                登出
              </button>
              <button
                onClick={() => setShowRightPanel((prev) => !prev)}
                className="p-1.5 text-stone-500 hover:text-stone-800 rounded cursor-pointer"
                title="切換待辦任務與行事曆面板"
              >
                {showRightPanel ? (
                  <PanelRightClose className="w-4 h-4" />
                ) : (
                  <PanelRightOpen className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </nav>

        {/* Middle File List Column */}
        <section className="w-64 border-r border-stone-200 bg-white flex flex-col shrink-0">
          <div className="px-3.5 py-3 border-b border-stone-200 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                {PARA_BUCKETS.find((b) => b.key === activeBucket)?.label}
              </h2>
              <p className="text-[11px] text-stone-400">
                {PARA_BUCKETS.find((b) => b.key === activeBucket)?.description}
              </p>
            </div>
            <button
              onClick={() => void createNoteInBucket(activeBucket)}
              className="p-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg cursor-pointer"
              title="於此分類新增筆記"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
            {bucketFiles.length === 0 ? (
              <div className="p-6 text-center text-xs text-stone-400">
                此分類尚無筆記
              </div>
            ) : (
              bucketFiles.map((file) => {
                const isActive = activeFile?.id === file.id;
                return (
                  <button
                    key={file.id}
                    onClick={() => void openFile(file)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                      isActive ? 'bg-amber-50/90' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div
                        className={`text-xs font-medium truncate ${
                          isActive ? 'text-amber-950' : 'text-stone-800'
                        }`}
                      >
                        {file.name.replace(/\.(md|html?)$/i, '')}
                      </div>
                      {file.isHtml && (
                        <span className="text-[9px] px-1 py-0.2 rounded bg-amber-100 text-amber-800 shrink-0">
                          HTML
                        </span>
                      )}
                    </div>
                    {file.modifiedTime && (
                      <div className="text-[10px] text-stone-400 mt-0.5">
                        {new Date(file.modifiedTime).toLocaleDateString('zh-TW')}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Main Editor (HTML Rich Editor for Inbox/HTML files, Markdown for others) */}
        {activeFile?.isHtml && folderMap ? (
          <HtmlInboxEditor
            token={token}
            attachmentsFolderId={folderMap.attachmentsId}
            file={activeFile}
            meta={noteMeta}
            html={noteBody}
            isDirty={isDirty}
            isSaving={isSaving}
            onChangeHtml={(next) => {
              setNoteBody(next);
              setIsDirty(true);
            }}
            onChangeMeta={(patch) => {
              setNoteMeta((prev) => ({ ...prev, ...patch }));
              setIsDirty(true);
            }}
            onSave={(overrideHtml) => saveCurrentNote(undefined, overrideHtml)}
            onMoveBucket={handleMoveBucket}
            onTrash={handleTrashActiveFile}
            onError={handleApiError}
          />
        ) : (
          <NoteEditor
            file={activeFile}
            meta={noteMeta}
            body={noteBody}
            isDirty={isDirty}
            isSaving={isSaving}
            onChangeBody={(next) => {
              setNoteBody(next);
              setIsDirty(true);
            }}
            onChangeMeta={(patch) => {
              setNoteMeta((prev) => ({ ...prev, ...patch }));
              setIsDirty(true);
            }}
            onSave={() => saveCurrentNote()}
            onMoveBucket={handleMoveBucket}
            onTrash={handleTrashActiveFile}
          />
        )}

        {/* Right Tasks & Calendar Panel */}
        {showRightPanel && (
          <TasksCalendarPanel
            token={token}
            syncTick={syncTick}
            activeFile={activeFile}
            meta={noteMeta}
            onUpdateMeta={handleUpdateMetaAndSave}
            onAuthError={handleApiError}
          />
        )}
      </div>

      <QuickCaptureModal
        isOpen={isQuickOpen}
        onClose={() => setIsQuickOpen(false)}
        files={files}
        onSelectFile={(f) => void openFile(f)}
        onQuickCreateInbox={(title) => createNoteInBucket('inbox', title)}
      />
    </div>
  );
}

export default App;
