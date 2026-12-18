import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CloudOff,
  Compass,
  CornerDownRight,
  Download,
  FileText,
  FolderKanban,
  HardDriveDownload,
  Inbox,
  Kanban,
  Layers,
  ListTodo,
  Lock,
  LogOut,
  Menu,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  PARA_BUCKETS,
  type GoogleTaskItem,
  type NoteAttachmentItem,
  type ParaBucket,
  type ParaDriveFile,
  type ParaFolderMap,
  type ParaNoteMeta,
} from './types/para';
import {
  AuthExpiredError,
  clearStoredToken,
  getGoogleApiKey,
  getStoredToken,
  requestGoogleAccessToken,
} from './services/googleAuth';
import * as driveApi from './services/googleDrive';
import * as tasksApi from './services/googleTasks';
import { checkAndRunAutoCloudBackup } from './services/backup';
import { exportProjectToObsidian } from './services/obsidianExport';
import {
  parseMarkdownWithFrontmatter,
  serializeMarkdownWithFrontmatter,
} from './utils/frontmatter';
import { parseHtmlWithMeta, serializeHtmlWithMeta } from './utils/htmlMeta';
import {
  extractDriveAttachmentsFromHtml,
  removeDriveAttachmentFromHtml,
} from './utils/htmlAttachments';
import { LoginScreen } from './components/LoginScreen';
import { SecurityGate } from './components/SecurityGate';
import { PublicShareView } from './components/PublicShareView';
import { ItemLockScreen } from './components/ItemLockScreen';
import { BackupHelpModal } from './components/BackupHelpModal';
import { RevisionHistoryModal } from './components/RevisionHistoryModal';
import {
  type LocalDataStatus,
  getLocalDataStatus,
  writeLocalNoteFile,
  writeLocalWorkspaceIndex,
} from './services/localDataBridge';
import { NoteEditor } from './components/NoteEditor';
import { HtmlInboxEditor } from './components/HtmlInboxEditor';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { TasksCalendarPanel } from './components/TasksCalendarPanel';
import { ReviewView } from './components/ReviewView';
import { ProjectGanttView } from './components/ProjectGanttView';
import { ProjectKanbanView } from './components/ProjectKanbanView';
import { SingleProjectGantt } from './components/SingleProjectGantt';
import { GoogleDocsImportModal } from './components/GoogleDocsImportModal';
import {
  buildStandardProjectTemplateHtml,
  getDeadlineCountdown,
  stripFileExtension,
} from './utils/paraHelpers';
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

const IS_LOCAL_HOST =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname === '::1';

export function App() {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // 雙重驗證安全閘門狀態（本機 localhost 免 2FA，公開雲端啟用 PBKDF2-600k + TOTP 2FA）
  const [securityLoading, setSecurityLoading] = useState(false);
  const [securityConfig, setSecurityConfig] = useState<ParaSecurityConfig | null>(null);
  const [securityFileId, setSecurityFileId] = useState<string | undefined>(undefined);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(
    () => IS_LOCAL_HOST || isSecuritySessionValid()
  );
  const [isResettingSecurity, setIsResettingSecurity] = useState(false);

  const [folderMap, setFolderMap] = useState<ParaFolderMap | null>(null);
  const [files, setFiles] = useState<ParaDriveFile[]>([]);
  const [metaMap, setMetaMap] = useState<Record<string, ParaNoteMeta>>({});
  const [isScanningMeta, setIsScanningMeta] = useState(false);
  const [activeBucket, setActiveBucket] = useState<ParaBucket>('projects');
  const [mainView, setMainView] = useState<'notes' | 'review'>('notes');
  const [projectViewMode, setProjectViewMode] = useState<'notes' | 'gantt' | 'kanban'>('notes');
  const [singleProjectTab, setSingleProjectTab] = useState<'editor' | 'gantt'>('editor');
  const [activeProjectTasks, setActiveProjectTasks] = useState<GoogleTaskItem[]>([]);
  const [showArchivesNav, setShowArchivesNav] = useState(false);
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedResourceTag, setSelectedResourceTag] = useState<string>('');
  const [listSearchQuery, setListSearchQuery] = useState<string>('');
  const [listSortMode, setListSortMode] = useState<
    | 'modified_desc'
    | 'modified_asc'
    | 'name_asc'
    | 'name_desc'
    | 'deadline_asc'
    | 'priority_desc'
    | 'area_asc'
  >(() => {
    const saved = localStorage.getItem('para_list_sort_mode');
    if (
      saved === 'modified_desc' ||
      saved === 'modified_asc' ||
      saved === 'name_asc' ||
      saved === 'name_desc' ||
      saved === 'deadline_asc' ||
      saved === 'priority_desc' ||
      saved === 'area_asc'
    ) {
      return saved;
    }
    return 'modified_desc';
  });
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);

  const [activeFile, setActiveFile] = useState<ParaDriveFile | null>(null);
  const [noteMeta, setNoteMeta] = useState<ParaNoteMeta>({});
  const [noteBody, setNoteBody] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [isQuickOpen, setIsQuickOpen] = useState(false);
  const [isDocsImportOpen, setIsDocsImportOpen] = useState(false);
  const [isBackupHelpOpen, setIsBackupHelpOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [showRightPanel, setShowRightPanel] = useState(
    () => window.innerWidth >= 1280
  );
  const userRightPanelOverrideRef = useRef<boolean | null>(null);

  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      if (w < 1100) {
        setShowRightPanel(false);
        return;
      }
      if (userRightPanelOverrideRef.current !== null) {
        setShowRightPanel(userRightPanelOverrideRef.current);
        return;
      }
      setShowRightPanel(w >= 1280);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'list' | 'editor'>('list');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('para_auto_sync_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [localDataStatus, setLocalDataStatus] = useState<LocalDataStatus>({
    portable: false,
  });
  const [lastLocalWriteAt, setLastLocalWriteAt] = useState<Date | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncTick, setSyncTick] = useState(0);
  const [unlockedItemIds, setUnlockedItemIds] = useState<Set<string>>(() => {
    try {
      const raw = sessionStorage.getItem('para_unlocked_items');
      const arr = raw ? (JSON.parse(raw) as string[]) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  });

  const markItemUnlocked = useCallback((id: string) => {
    setUnlockedItemIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      try {
        sessionStorage.setItem('para_unlocked_items', JSON.stringify([...next]));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const lockItem = useCallback((id: string) => {
    setUnlockedItemIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      try {
        sessionStorage.setItem('para_unlocked_items', JSON.stringify([...next]));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const isActiveFileLocked = Boolean(
    activeFile &&
      noteMeta.lockPasswordHash &&
      !unlockedItemIds.has(activeFile.id)
  );
  const activeFileRef = useRef<ParaDriveFile | null>(null);
  const openingFileIdRef = useRef<string | null>(null);
  const loadedFileIdRef = useRef<string | null>(null);
  const lastLocalEditAtRef = useRef<number>(0);
  const lastSavedAtRef = useRef<number>(0);
  const folderMapRef = useRef<ParaFolderMap | null>(null);
  const metaScannedTimeRef = useRef<Record<string, string>>({});
  const publicAssetIdsRef = useRef<Set<string>>(new Set());
  const noteBodyRef = useRef(noteBody);
  const isDirtyRef = useRef(false);
  const isSavingRef = useRef(false);

  useEffect(() => {
    activeFileRef.current = activeFile;
  }, [activeFile]);

  useEffect(() => {
    noteBodyRef.current = noteBody;
  }, [noteBody]);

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

  const scanAllMetadata = useCallback(
    async (accessToken: string, targetFiles: ParaDriveFile[]) => {
      const readable = targetFiles.filter(
        (f) =>
          f.bucket !== 'archives' &&
          (f.isHtml || f.isMarkdown) &&
          (!f.modifiedTime || metaScannedTimeRef.current[f.id] !== f.modifiedTime)
      );
      if (readable.length === 0) return;
      setIsScanningMeta(true);
      try {
        const entries = await Promise.all(
          readable.map(async (f) => {
            try {
              const raw = await driveApi.readMarkdownFile(accessToken, f.id);
              const meta = f.isHtml
                ? parseHtmlWithMeta(raw).meta
                : parseMarkdownWithFrontmatter(raw).meta;
              if (f.modifiedTime) {
                metaScannedTimeRef.current[f.id] = f.modifiedTime;
              }
              return [f.id, meta] as const;
            } catch {
              return [f.id, {}] as const;
            }
          })
        );
        setMetaMap((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
      } finally {
        setIsScanningMeta(false);
      }
    },
    []
  );

  const loadWorkspace = useCallback(
    async (accessToken: string, options?: { silent?: boolean; refreshTasks?: boolean }) => {
      if (!options?.silent) {
        setIsSyncingDrive(true);
        setStatusBanner(null);
      }
      try {
        const map =
          folderMapRef.current ?? (await driveApi.ensureParaFolders(accessToken));
        folderMapRef.current = map;
        setFolderMap(map);
        const results = await Promise.all(
          PARA_BUCKETS.map((b) =>
            driveApi.listBucketFiles(accessToken, map.folders[b.key], b.key)
          )
        );
        const allFiles = results.flat();
        setFiles(allFiles);
        setLastSyncedAt(new Date());

        if (!options?.silent) {
          void scanAllMetadata(accessToken, allFiles);
          void checkAndRunAutoCloudBackup(accessToken, map, allFiles)
            .then((res) => {
              if (res.executed && res.file) {
                setStatusBanner(
                  `已自動完成每 3 日雲端備份：PARA_System/_Backups/${res.file.name}`
                );
              }
            })
            .catch((err) => {
              console.warn('背景自動雲端備份略過:', err);
            });
        }

        // 若目前正在檢視的筆記未處於編輯或剛存檔狀態，且雲端版本確實較新，才自動拉取最新內容
        const current = activeFileRef.current;
        const recentlyEdited = Date.now() - lastLocalEditAtRef.current < 6000;
        const recentlySaved = Date.now() - lastSavedAtRef.current < 8000;
        if (
          current &&
          !isDirtyRef.current &&
          !isSavingRef.current &&
          !recentlyEdited &&
          !recentlySaved
        ) {
          const latest = allFiles.find((f) => f.id === current.id);
          if (
            latest &&
            latest.modifiedTime &&
            latest.modifiedTime !== current.modifiedTime &&
            (latest.isHtml || latest.isMarkdown)
          ) {
            const raw = await driveApi.readMarkdownFile(accessToken, latest.id);
            // 抓取完畢後再次確認使用者沒有在等待期間開始編輯或切換筆記
            if (
              isDirtyRef.current ||
              isSavingRef.current ||
              Date.now() - lastLocalEditAtRef.current < 6000 ||
              activeFileRef.current?.id !== current.id
            ) {
              return;
            }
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

  // 登入 Google 後先檢查雲端硬碟安全設定檔 (_security.json)；本機 localhost 直接解鎖免輸 2FA
  useEffect(() => {
    if (!token) return;
    if (IS_LOCAL_HOST) {
      setSecurityLoading(false);
      setIsUnlocked(true);
      return;
    }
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

  // 通過雙重驗證（或本機 localhost 模式）後才載入所有筆記與工作空間資料
  useEffect(() => {
    if (
      token &&
      (IS_LOCAL_HOST || (isUnlocked && securityConfig && !isResettingSecurity))
    ) {
      void loadWorkspace(token);
    }
  }, [token, isUnlocked, securityConfig, isResettingSecurity, loadWorkspace]);

  // 確保單一專案甘特圖隨時擁有最新的 Google Tasks 任務清單（即使右側面板收合或剛切換分頁）
  useEffect(() => {
    if (
      !token ||
      !activeFile ||
      activeFile.bucket !== 'projects' ||
      !noteMeta.taskListId
    ) {
      return;
    }
    let cancelled = false;
    tasksApi
      .listTasks(token, noteMeta.taskListId)
      .then((items) => {
        if (!cancelled) {
          setActiveProjectTasks(items);
        }
      })
      .catch(() => {
        // 由 TasksCalendarPanel 統一處理授權錯誤提示
      });
    return () => {
      cancelled = true;
    };
  }, [token, activeFile?.id, activeFile?.bucket, noteMeta.taskListId, singleProjectTab, syncTick]);

  // 每分鐘檢查 2 小時工作階段憑證是否過期，到期自動重新上鎖（僅公開雲端環境）
  useEffect(() => {
    if (IS_LOCAL_HOST || !token || !isUnlocked) return;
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
    folderMapRef.current = null;
    metaScannedTimeRef.current = {};
    setFiles([]);
    setActiveFile(null);
  };

  const openFile = async (file: ParaDriveFile) => {
    if (!token) return;
    // 若切換前有未儲存變更，先將上一篇筆記完整存檔，避免遺失或錯寫入新筆記
    if (
      isDirtyRef.current &&
      activeFileRef.current &&
      activeFileRef.current.id !== file.id &&
      loadedFileIdRef.current === activeFileRef.current.id
    ) {
      await saveCurrentNote();
    }

    openingFileIdRef.current = file.id;
    loadedFileIdRef.current = null;
    setMainView('notes');
    setActiveBucket(file.bucket);
    setSingleProjectTab('editor');
    setActiveProjectTasks([]);
    setIsDirty(false);
    setMobilePane('editor');
    setMobileNavOpen(false);

    if (!file.isMarkdown && !file.isHtml) {
      setActiveFile(file);
      setNoteMeta({});
      setNoteBody('');
      loadedFileIdRef.current = file.id;
      return;
    }

    const draftKey = `para_draft_${file.id}`;
    const savedDraft = localStorage.getItem(draftKey);

    try {
      const raw = savedDraft ?? (await driveApi.readMarkdownFile(token, file.id));
      // 防止快速切換筆記時，較晚返回的舊請求覆蓋目前選取的筆記
      if (openingFileIdRef.current !== file.id) return;

      if (file.isHtml) {
        const { meta, html } = parseHtmlWithMeta(raw);
        setActiveFile(file);
        setNoteMeta(meta);
        setNoteBody(html);
        setMetaMap((prev) => ({ ...prev, [file.id]: meta }));
      } else {
        const { meta, body } = parseMarkdownWithFrontmatter(raw);
        setActiveFile(file);
        setNoteMeta(meta);
        setNoteBody(body);
        setMetaMap((prev) => ({ ...prev, [file.id]: meta }));
      }
      loadedFileIdRef.current = file.id;
      if (savedDraft) {
        setIsDirty(true);
        setStatusBanner('已還原尚未同步的本機草稿');
      }
    } catch (err) {
      handleApiError(err);
    }
  };


  const handleUpdateSpecificFileMeta = useCallback(
    async (targetFile: ParaDriveFile, patch: Partial<ParaNoteMeta>) => {
      if (!token) return;
      try {
        const raw = await driveApi.readMarkdownFile(token, targetFile.id);
        let nextMeta: ParaNoteMeta;
        if (targetFile.isHtml) {
          const { meta, html } = parseHtmlWithMeta(raw);
          nextMeta = { ...meta, ...patch };
          await driveApi.updateHtmlFile(
            token,
            targetFile.id,
            serializeHtmlWithMeta(nextMeta, html)
          );
        } else {
          const { meta, body } = parseMarkdownWithFrontmatter(raw);
          nextMeta = { ...meta, ...patch };
          await driveApi.updateMarkdownFile(
            token,
            targetFile.id,
            serializeMarkdownWithFrontmatter(nextMeta, body)
          );
        }
        setMetaMap((prev) => ({ ...prev, [targetFile.id]: nextMeta }));
        if (activeFileRef.current?.id === targetFile.id) {
          setNoteMeta(nextMeta);
        }
        setLastSyncedAt(new Date());
      } catch (err) {
        handleApiError(err);
      }
    },
    [token, handleApiError]
  );

  const handleTasksProgressChange = useCallback(
    (completed: number, total: number) => {
      if (!activeFileRef.current || !noteMeta.autoProgress || total === 0) {
        return;
      }
      const nextProgress = Math.round((completed / total) * 100);
      if (nextProgress !== noteMeta.progress) {
        setNoteMeta((prev) => ({ ...prev, progress: nextProgress }));
        setIsDirty(true);
      }
    },
    [noteMeta.autoProgress, noteMeta.progress]
  );

  const handleUpdateSingleTaskDue = useCallback(
    async (taskId: string, nextDueDate: string) => {
      if (!token || !noteMeta.taskListId) return;
      try {
        const updated = await tasksApi.updateTaskDue(
          token,
          noteMeta.taskListId,
          taskId,
          nextDueDate
        );
        setActiveProjectTasks((prev) =>
          prev.map((t) => (t.id === taskId ? updated : t))
        );
        setSyncTick((p) => p + 1);
      } catch (err) {
        handleApiError(err);
      }
    },
    [token, noteMeta.taskListId, handleApiError]
  );

  const handleToggleSingleTask = useCallback(
    async (task: GoogleTaskItem) => {
      if (!token || !noteMeta.taskListId) return;
      const nextCompleted = task.status !== 'completed';
      try {
        const updated = await tasksApi.toggleTaskStatus(
          token,
          noteMeta.taskListId,
          task.id,
          nextCompleted
        );
        setActiveProjectTasks((prev) =>
          prev.map((t) => (t.id === task.id ? updated : t))
        );
        setSyncTick((p) => p + 1);
      } catch (err) {
        handleApiError(err);
      }
    },
    [token, noteMeta.taskListId, handleApiError]
  );

  const saveCurrentNote = useCallback(
    async (overrideMeta?: ParaNoteMeta, overrideBody?: string) => {
      if (!token || !activeFile || (!activeFile.isMarkdown && !activeFile.isHtml)) {
        return;
      }
      // 嚴格防護：確認目前狀態已對應此 activeFile，避免切換筆記瞬間把舊內容覆寫至新檔案
      if (
        !overrideBody &&
        !overrideMeta &&
        loadedFileIdRef.current !== activeFile.id
      ) {
        return;
      }
      setIsSaving(true);
      try {
        const bodyToSave = overrideBody ?? noteBodyRef.current;
        const savedMeta = overrideMeta ?? noteMeta;
        let serializedContent: string;
        if (activeFile.isHtml) {
          serializedContent = serializeHtmlWithMeta(savedMeta, bodyToSave);
          await driveApi.updateHtmlFile(token, activeFile.id, serializedContent);
        } else {
          serializedContent = serializeMarkdownWithFrontmatter(savedMeta, bodyToSave);
          await driveApi.updateMarkdownFile(token, activeFile.id, serializedContent);
        }
        localStorage.removeItem(`para_draft_${activeFile.id}`);
        setMetaMap((prev) => ({
          ...prev,
          [activeFile.id]: savedMeta,
        }));
        setIsDirty(false);
        setStatusBanner(null);
        const now = new Date();
        setLastSyncedAt(now);
        lastSavedAtRef.current = now.getTime();
        const savedModifiedIso = now.toISOString();
        setActiveFile((prev) =>
          prev && prev.id === activeFile.id
            ? { ...prev, modifiedTime: savedModifiedIso }
            : prev
        );
        setFiles((prev) =>
          prev.map((f) =>
            f.id === activeFile.id ? { ...f, modifiedTime: savedModifiedIso } : f
          )
        );

        if (localDataStatus.portable) {
          void writeLocalNoteFile({
            file: activeFile,
            rawContent: serializedContent,
            meta: savedMeta,
          }).then((r) => {
            if (r.ok) setLastLocalWriteAt(new Date());
          });
        }

        // 若此筆記處於公開分享狀態，同步寫入 Drive description 並確保新圖片具備公開權限
        if (savedMeta.isPublicShared) {
          void driveApi.updateDriveFileDescription(
            token,
            activeFile.id,
            serializedContent
          );
          const htmlAttIds = activeFile.isHtml
            ? extractDriveAttachmentsFromHtml(bodyToSave).map((a) => a.id)
            : [];
          const metaAttIds = (savedMeta.attachments ?? []).map((a) => a.id);
          const unsharedIds = Array.from(
            new Set([...htmlAttIds, ...metaAttIds])
          ).filter((id) => !publicAssetIdsRef.current.has(id));
          if (unsharedIds.length > 0) {
            void Promise.all(
              unsharedIds.map(async (assetId) => {
                try {
                  await driveApi.setDriveFilePublicReadable(token, assetId, true);
                  publicAssetIdsRef.current.add(assetId);
                } catch {
                  // ignore individual permission errors
                }
              })
            );
          }
        }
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
      if (localDataStatus.portable) {
        const res = await writeLocalWorkspaceIndex({ files, metaMap });
        if (res.ok) setLastLocalWriteAt(new Date());
      }
    } finally {
      setIsSyncingDrive(false);
    }
  }, [token, isSyncingDrive, saveCurrentNote, loadWorkspace, localDataStatus.portable, files, metaMap]);

  // 免安裝本機模式：偵測本地寫入服務並每 60 秒定期自動寫入 PARA_LocalData
  useEffect(() => {
    void getLocalDataStatus().then((st) => {
      setLocalDataStatus(st);
      if (st.lastWrittenAt) {
        setLastLocalWriteAt(new Date(st.lastWrittenAt));
      }
    });
  }, []);

  useEffect(() => {
    if (!localDataStatus.portable || files.length === 0) return;
    const flushLocal = async () => {
      const idxRes = await writeLocalWorkspaceIndex({ files, metaMap });
      if (idxRes.ok) {
        setLastLocalWriteAt(new Date());
      }
      if (
        activeFileRef.current &&
        loadedFileIdRef.current === activeFileRef.current.id &&
        (activeFileRef.current.isHtml || activeFileRef.current.isMarkdown)
      ) {
        const raw = activeFileRef.current.isHtml
          ? serializeHtmlWithMeta(noteMeta, noteBodyRef.current)
          : serializeMarkdownWithFrontmatter(noteMeta, noteBodyRef.current);
        await writeLocalNoteFile({
          file: activeFileRef.current,
          rawContent: raw,
          meta: noteMeta,
        });
      }
    };
    void flushLocal();
    const timer = window.setInterval(() => void flushLocal(), 60_000);
    return () => window.clearInterval(timer);
  }, [localDataStatus.portable, files, metaMap, noteMeta]);

  // 自動儲存（停止輸入 0.8 秒後自動同步上 Google 雲端硬碟）
  useEffect(() => {
    if (!token || !autoSyncEnabled || !isDirty || isSaving || !activeFile) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveCurrentNote();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [token, autoSyncEnabled, isDirty, isSaving, activeFile, noteMeta, noteBody, saveCurrentNote]);

  // 自動拉取同步：視窗切回焦點時 + 每 15 秒定期背景同步（讓 localhost 與線上雲端平台即時保持一致）
  useEffect(() => {
    if (!token || !autoSyncEnabled || !isUnlocked || isResettingSecurity) return;

    const triggerPull = () => {
      if (document.visibilityState === 'visible') {
        void loadWorkspace(token, { silent: true, refreshTasks: true });
      }
    };

    const intervalId = window.setInterval(triggerPull, 15_000);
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
    if (
      !activeFile ||
      (!activeFile.isMarkdown && !activeFile.isHtml) ||
      !isDirty ||
      loadedFileIdRef.current !== activeFile.id
    ) {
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

  const createNoteInBucket = async (
    bucket: ParaBucket,
    titleInput?: string,
    extraMeta?: Partial<ParaNoteMeta>
  ) => {
    if (!token || !folderMap) return;
    const title =
      titleInput?.trim() || window.prompt('請輸入新筆記標題：')?.trim();
    if (!title) return;

    const initialMeta: ParaNoteMeta = {
      ...(bucket === 'projects'
        ? {
            status: 'active' as const,
            priority: 'medium' as const,
            startDate: new Date().toISOString().slice(0, 10),
            progress: 0,
          }
        : {}),
      ...extraMeta,
    };

    const useTemplate =
      bucket === 'projects'
        ? window.confirm('是否套用「標準專案範本」（包含專案目標、交付成果、風險評估與復盤區塊）？')
        : false;

    try {
      const initialHtml = useTemplate
        ? buildStandardProjectTemplateHtml(title)
        : `<h1>${title}</h1><p><br></p>`;
      const content = serializeHtmlWithMeta(initialMeta, initialHtml);
      const created = await driveApi.createHtmlFile(
        token,
        folderMap.folders[bucket],
        title,
        content
      );
      const newFile: ParaDriveFile = { ...created, bucket };
      setFiles((prev) => [newFile, ...prev]);
      setMetaMap((prev) => ({ ...prev, [newFile.id]: initialMeta }));
      setMainView('notes');
      if (bucket === 'projects') {
        setProjectViewMode('notes');
      }
      setActiveBucket(bucket);
      setActiveFile(newFile);
      setNoteMeta(initialMeta);
      setNoteBody(initialHtml);
      setIsDirty(false);
      setMobilePane('editor');
      setMobileNavOpen(false);
    } catch (err) {
      handleApiError(err);
    }
  };


  const handleImportGoogleDocToInbox = async (
    title: string,
    htmlBody: string,
    sourceUrl?: string
  ) => {
    if (!token || !folderMap) return;
    const initialMeta: ParaNoteMeta = sourceUrl ? { sourceUrl } : {};
    const fullHtml = `<h1>${title}</h1>\n${htmlBody}`;
    const content = serializeHtmlWithMeta(initialMeta, fullHtml);
    const created = await driveApi.createHtmlFile(
      token,
      folderMap.folders.inbox,
      title,
      content
    );
    const newFile: ParaDriveFile = { ...created, bucket: 'inbox' };
    setFiles((prev) => [newFile, ...prev]);
    setMetaMap((prev) => ({ ...prev, [newFile.id]: initialMeta }));
    setMainView('notes');
    setActiveBucket('inbox');
    setActiveFile(newFile);
    setNoteMeta(initialMeta);
    setNoteBody(fullHtml);
    setIsDirty(false);
    setLastSyncedAt(new Date());
  };

  const handleCreateProjectFromArea = async (areaName: string) => {
    const title = window
      .prompt(`於「${areaName}」領域下衍生新專案名稱：`)
      ?.trim();
    if (!title) return;
    await createNoteInBucket('projects', title, { area: areaName });
  };

  const handleArchiveSpecificFile = async (targetFile: ParaDriveFile) => {
    if (!token || !folderMap || targetFile.bucket === 'archives') return;
    try {
      if (activeFile?.id === targetFile.id && isDirty) {
        await saveCurrentNote();
      }
      const childFiles = files.filter(
        (f) => f.bucket !== 'archives' && metaMap[f.id]?.parentId === targetFile.id
      );
      const toArchive = [targetFile, ...childFiles];
      for (const item of toArchive) {
        await driveApi.moveDriveFile(
          token,
          item.id,
          folderMap.folders[item.bucket],
          folderMap.folders.archives
        );
      }
      const archivedIds = new Set(toArchive.map((f) => f.id));
      setFiles((prev) =>
        prev.map((f) =>
          archivedIds.has(f.id) ? { ...f, bucket: 'archives' as const } : f
        )
      );
      if (activeFile && archivedIds.has(activeFile.id)) {
        setActiveFile({ ...activeFile, bucket: 'archives' as const });
      }
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleFinishAndExportObsidian = async (
    onProgress: (msg: string) => void
  ) => {
    if (!token || !folderMap || !activeFile) return;
    try {
      // 若有未存變更，先寫回雲端再打包
      if (isDirty) {
        onProgress('正在儲存最新筆記內容...');
        await saveCurrentNote();
      }
      const result = await exportProjectToObsidian({
        token,
        projectFile: activeFile,
        projectMeta: noteMeta,
        projectBody: noteBody,
        allFiles: files,
        metaMap,
        tasks: activeProjectTasks,
        onProgress,
      });

      // 匯出成功後標記完成並將主專案與子事件一併移至 40_Archives
      onProgress('匯出成功，正在標記完成並封存雲端專案...');
      const finishedMeta: ParaNoteMeta = {
        ...noteMeta,
        status: 'done',
        progress: 100,
      };
      setNoteMeta(finishedMeta);
      await saveCurrentNote(finishedMeta);

      const toArchive = [activeFile, ...result.exportedSubFiles].filter(
        (f) => f.bucket !== 'archives'
      );
      for (const item of toArchive) {
        await driveApi.moveDriveFile(
          token,
          item.id,
          folderMap.folders[item.bucket],
          folderMap.folders.archives
        );
      }
      const archivedIds = new Set(toArchive.map((f) => f.id));
      setFiles((prev) =>
        prev.map((f) =>
          archivedIds.has(f.id) ? { ...f, bucket: 'archives' as const } : f
        )
      );
      setActiveFile((prev) =>
        prev && archivedIds.has(prev.id)
          ? { ...prev, bucket: 'archives' as const }
          : prev
      );

      const doneMsg = `已匯出至 Obsidian（${result.targetLabel}｜${result.notesCount} 篇筆記、${result.assetsCount} 個圖片/附件）並完成封存`;
      onProgress(doneMsg);
      setStatusBanner(doneMsg);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onProgress('已取消選取 Obsidian Vault，專案未封存。');
        return;
      }
      onProgress(
        `匯出失敗（專案尚未封存）：${err instanceof Error ? err.message : '未知錯誤'}`
      );
      handleApiError(err);
    }
  };

  const handleToggleBidirectionalLink = async (
    targetFileId: string,
    action: 'add' | 'remove',
    overrideHtml?: string
  ) => {
    if (!token || !activeFile || targetFileId === activeFile.id) return;
    const targetFile = files.find((f) => f.id === targetFileId);
    if (!targetFile) return;

    if (overrideHtml !== undefined) {
      noteBodyRef.current = overrideHtml;
    }

    const currentIds = Array.isArray(noteMeta.linkedNoteIds)
      ? noteMeta.linkedNoteIds
      : [];
    const nextCurrentIds =
      action === 'add'
        ? Array.from(new Set([...currentIds, targetFileId]))
        : currentIds.filter((id) => id !== targetFileId);

    const nextSelfMeta: ParaNoteMeta = {
      ...noteMeta,
      linkedNoteIds: nextCurrentIds,
    };
    setNoteMeta(nextSelfMeta);
    await saveCurrentNote(nextSelfMeta, overrideHtml);

    // 同步寫入對方筆記的 linkedNoteIds，實現真正雙向關聯
    const targetCurrentIds = Array.isArray(metaMap[targetFileId]?.linkedNoteIds)
      ? metaMap[targetFileId].linkedNoteIds!
      : [];
    const nextTargetIds =
      action === 'add'
        ? Array.from(new Set([...targetCurrentIds, activeFile.id]))
        : targetCurrentIds.filter((id) => id !== activeFile.id);

    await handleUpdateSpecificFileMeta(targetFile, {
      linkedNoteIds: nextTargetIds,
    });
  };


  const handleMarkAreaReviewed = async (areaFile: ParaDriveFile) => {
    if (!token) return;
    const todayStr = new Date().toISOString().slice(0, 10);
    try {
      const raw = await driveApi.readMarkdownFile(token, areaFile.id);
      if (areaFile.isHtml) {
        const { meta, html } = parseHtmlWithMeta(raw);
        const nextMeta = { ...meta, lastReviewedAt: todayStr };
        await driveApi.updateHtmlFile(
          token,
          areaFile.id,
          serializeHtmlWithMeta(nextMeta, html)
        );
        setMetaMap((prev) => ({ ...prev, [areaFile.id]: nextMeta }));
        if (activeFile?.id === areaFile.id) setNoteMeta(nextMeta);
      } else {
        const { meta, body } = parseMarkdownWithFrontmatter(raw);
        const nextMeta = { ...meta, lastReviewedAt: todayStr };
        await driveApi.updateMarkdownFile(
          token,
          areaFile.id,
          serializeMarkdownWithFrontmatter(nextMeta, body)
        );
        setMetaMap((prev) => ({ ...prev, [areaFile.id]: nextMeta }));
        if (activeFile?.id === areaFile.id) setNoteMeta(nextMeta);
      }
    } catch (err) {
      handleApiError(err);
    }
  };


  const handleMoveBucket = async (target: ParaBucket) => {
    if (!token || !folderMap || !activeFile || activeFile.bucket === target) {
      return;
    }
    try {
      // 移動前先將尚未儲存的內文與屬性完整寫回雲端，確保資料不遺失
      if (isDirty) {
        await saveCurrentNote();
      }

      const childFilesToArchive =
        target === 'archives'
          ? files.filter(
              (f) =>
                f.bucket !== 'archives' && metaMap[f.id]?.parentId === activeFile.id
            )
          : [];

      await driveApi.moveDriveFile(
        token,
        activeFile.id,
        folderMap.folders[activeFile.bucket],
        folderMap.folders[target]
      );

      for (const child of childFilesToArchive) {
        await driveApi.moveDriveFile(
          token,
          child.id,
          folderMap.folders[child.bucket],
          folderMap.folders.archives
        );
      }

      const movedChildIds = new Set(childFilesToArchive.map((c) => c.id));
      const updated = { ...activeFile, bucket: target };
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id === activeFile.id) return updated;
          if (movedChildIds.has(f.id)) return { ...f, bucket: 'archives' as const };
          return f;
        })
      );
      setActiveFile(updated);
      setActiveBucket(target);

      // 若此筆記已綁定專屬 Google Tasks 清單，同步更新清單分類前綴（如 [專案] -> [領域]）
      if (noteMeta.taskListId) {
        const prefix =
          target === 'projects'
            ? '[專案]'
            : target === 'areas'
            ? '[領域]'
            : target === 'resources'
            ? '[資源]'
            : target === 'archives'
            ? '[封存]'
            : '[收集箱]';
        const cleanTitle = updated.name.replace(/\.(md|html?)$/i, '');
        void tasksApi
          .updateTaskListTitle(
            token,
            noteMeta.taskListId,
            `${prefix} ${cleanTitle}`
          )
          .then(() => setSyncTick((n) => n + 1))
          .catch((err) => console.warn('同步任務清單分類前綴失敗:', err));
      }
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleAttachToParent = async (
    targetBucket: ParaBucket,
    parentFileId: string
  ) => {
    if (!token || !folderMap || !activeFile) return;
    try {
      if (activeFile.bucket !== targetBucket) {
        await driveApi.moveDriveFile(
          token,
          activeFile.id,
          folderMap.folders[activeFile.bucket],
          folderMap.folders[targetBucket]
        );
      }
      const nextMeta = { ...noteMeta, parentId: parentFileId };
      setNoteMeta(nextMeta);
      await saveCurrentNote(nextMeta);
      const updated = { ...activeFile, bucket: targetBucket };
      setFiles((prev) =>
        prev.map((f) => (f.id === activeFile.id ? updated : f))
      );
      setActiveFile(updated);
      setActiveBucket(targetBucket);
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleCreateChildNote = async (
    bucket: ParaBucket,
    parentFileId: string
  ) => {
    const title = window.prompt('請輸入子事件名稱：')?.trim();
    if (!title) return;
    await createNoteInBucket(bucket, title, { parentId: parentFileId });
  };


  const handleRenameActiveFile = async (newTitle: string) => {
    if (!token || !activeFile) return;
    const ext = activeFile.isHtml
      ? '.html'
      : activeFile.isMarkdown
      ? '.md'
      : '';
    const nextFileName =
      ext && !newTitle.toLowerCase().endsWith(ext)
        ? `${newTitle}${ext}`
        : newTitle;
    try {
      await driveApi.renameDriveFile(token, activeFile.id, nextFileName);
      const updated = { ...activeFile, name: nextFileName };
      setFiles((prev) =>
        prev.map((f) => (f.id === activeFile.id ? updated : f))
      );
      setActiveFile(updated);
      setLastSyncedAt(new Date());

      // 若此筆記已綁定專屬 Google Tasks 清單，同步更新清單名稱
      if (noteMeta.taskListId) {
        const prefix =
          updated.bucket === 'projects'
            ? '[專案]'
            : updated.bucket === 'areas'
            ? '[領域]'
            : updated.bucket === 'resources'
            ? '[資源]'
            : updated.bucket === 'archives'
            ? '[封存]'
            : '[收集箱]';
        const cleanTitle = updated.name.replace(/\.(md|html?)$/i, '');
        void tasksApi
          .updateTaskListTitle(
            token,
            noteMeta.taskListId,
            `${prefix} ${cleanTitle}`
          )
          .then(() => setSyncTick((n) => n + 1))
          .catch((err) => console.warn('同步任務清單名稱失敗:', err));
      }
    } catch (err) {
      handleApiError(err);
    }
  };

  const handleTrashActiveFile = async () => {
    if (!token || !activeFile) return;
    const htmlAtts = activeFile.isHtml
      ? extractDriveAttachmentsFromHtml(noteBody)
      : [];
    const metaAttIds = (noteMeta.attachments ?? []).map((a) => a.id);
    const allAttachmentIds = Array.from(
      new Set([...htmlAtts.map((a) => a.id), ...metaAttIds])
    );
    const confirmMsg =
      allAttachmentIds.length > 0
        ? `確定刪除「${activeFile.name}」並同時永久清除此筆記內的 ${allAttachmentIds.length} 個雲端硬碟附件嗎？`
        : `確定將「${activeFile.name}」移至雲端硬碟垃圾桶？`;
    if (!window.confirm(confirmMsg)) {
      return;
    }
    try {
      if (allAttachmentIds.length > 0) {
        await Promise.all(
          allAttachmentIds.map((attId) =>
            driveApi.deleteDriveFilePermanently(token, attId)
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

  const handleDeleteDriveAssetFromSidebar = useCallback(
    async (fileId: string, label: string) => {
      if (!token || !activeFile) return;
      const confirmed = window.confirm(
        `確定刪除「${label}」並永久清除 Google 雲端硬碟中的對應檔案？（此動作無法復原，可立即釋放雲端空間）`
      );
      if (!confirmed) return;
      try {
        await driveApi.deleteDriveFilePermanently(token, fileId);
        const nextAttachments = (noteMeta.attachments ?? []).filter(
          (a) => a.id !== fileId
        );
        const nextMeta = { ...noteMeta, attachments: nextAttachments };
        setNoteMeta(nextMeta);
        if (activeFile.isHtml) {
          const nextHtml = removeDriveAttachmentFromHtml(noteBody, fileId);
          setNoteBody(nextHtml);
          await saveCurrentNote(nextMeta, nextHtml);
        } else {
          await saveCurrentNote(nextMeta);
        }
      } catch (err) {
        handleApiError(err);
      }
    },
    [token, activeFile, noteBody, noteMeta, saveCurrentNote, handleApiError]
  );

  const handleMoveDriveAssetToNote = useCallback(
    async (
      asset: {
        id: string;
        label: string;
        kind: NoteAttachmentItem['kind'];
        url: string;
      },
      targetNoteId: string
    ) => {
      if (!token || !activeFile || targetNoteId === activeFile.id) return;
      const targetFile = files.find((f) => f.id === targetNoteId);
      if (!targetFile) return;

      try {
        // 1. 取得完整附件資訊（若原本在 meta.attachments 則沿用，否則依目前資料補齊）
        const existingItem = (noteMeta.attachments ?? []).find(
          (a) => a.id === asset.id
        );
        const movingItem: NoteAttachmentItem = existingItem ?? {
          id: asset.id,
          name: asset.label,
          kind: asset.kind,
          mimeType:
            asset.kind === 'image'
              ? 'image/*'
              : asset.kind === 'video'
              ? 'video/*'
              : 'application/octet-stream',
          size: 0,
          webViewLink: asset.url,
        };

        // 2. 寫入目標筆記（或子項目）的 meta.attachments
        const targetRaw = await driveApi.readMarkdownFile(token, targetFile.id);
        if (targetFile.isHtml) {
          const { meta: tMeta, html: tHtml } = parseHtmlWithMeta(targetRaw);
          const prevList = tMeta.attachments ?? [];
          const nextList = prevList.some((a) => a.id === movingItem.id)
            ? prevList
            : [...prevList, movingItem];
          const nextTargetMeta = { ...tMeta, attachments: nextList };
          await driveApi.updateHtmlFile(
            token,
            targetFile.id,
            serializeHtmlWithMeta(nextTargetMeta, tHtml)
          );
          setMetaMap((prev) => ({ ...prev, [targetFile.id]: nextTargetMeta }));
        } else {
          const { meta: tMeta, body: tBody } =
            parseMarkdownWithFrontmatter(targetRaw);
          const prevList = tMeta.attachments ?? [];
          const nextList = prevList.some((a) => a.id === movingItem.id)
            ? prevList
            : [...prevList, movingItem];
          const nextTargetMeta = { ...tMeta, attachments: nextList };
          await driveApi.updateMarkdownFile(
            token,
            targetFile.id,
            serializeMarkdownWithFrontmatter(nextTargetMeta, tBody)
          );
          setMetaMap((prev) => ({ ...prev, [targetFile.id]: nextTargetMeta }));
        }

        // 3. 從目前筆記移除該附件參照（保留雲端硬碟本體）
        const nextSourceAttachments = (noteMeta.attachments ?? []).filter(
          (a) => a.id !== asset.id
        );
        const nextSourceMeta = {
          ...noteMeta,
          attachments: nextSourceAttachments,
        };
        setNoteMeta(nextSourceMeta);
        if (activeFile.isHtml) {
          const nextHtml = removeDriveAttachmentFromHtml(noteBody, asset.id);
          setNoteBody(nextHtml);
          await saveCurrentNote(nextSourceMeta, nextHtml);
        } else {
          await saveCurrentNote(nextSourceMeta);
        }
        setLastSyncedAt(new Date());
      } catch (err) {
        handleApiError(err);
      }
    },
    [
      token,
      activeFile,
      files,
      noteBody,
      noteMeta,
      saveCurrentNote,
      handleApiError,
    ]
  );

  const handleTogglePublicShare = useCallback(
    async (isPublic: boolean) => {
      if (!token || !activeFile) return;
      try {
        // 1. 切換專案主檔公開唯讀權限
        await driveApi.setDriveFilePublicReadable(token, activeFile.id, isPublic);

        // 2. 一併切換此專案附帶的雲端圖片與檔案權限（讓外部使用者也能看見圖片與下載附件）
        const htmlAtts = activeFile.isHtml
          ? extractDriveAttachmentsFromHtml(noteBody)
          : [];
        const metaAttIds = (noteMeta.attachments ?? []).map((a) => a.id);
        const allAssetIds = Array.from(
          new Set([...htmlAtts.map((a) => a.id), ...metaAttIds])
        );
        if (allAssetIds.length > 0) {
          await Promise.all(
            allAssetIds.map((assetId) =>
              driveApi.setDriveFilePublicReadable(token, assetId, isPublic)
            )
          );
        }

        // 3. 更新並儲存 isPublicShared 狀態（同時於 saveCurrentNote 自動同步 description 公開快取）
        const nextMeta = { ...noteMeta, isPublicShared: isPublic };
        setNoteMeta(nextMeta);
        await saveCurrentNote(nextMeta);
        if (!isPublic) {
          void driveApi.updateDriveFileDescription(token, activeFile.id, '');
        }
      } catch (err) {
        handleApiError(err);
      }
    },
    [token, activeFile, noteBody, noteMeta, saveCurrentNote, handleApiError]
  );

  const resourceTagOptions = useMemo(() => {
    const tagSet = new Set<string>();
    files
      .filter((f) => f.bucket === 'resources')
      .forEach((f) => {
        (metaMap[f.id]?.tags ?? []).forEach((t) => tagSet.add(t));
      });
    return Array.from(tagSet).sort();
  }, [files, metaMap]);

  // 外部唯讀分享模式（免登入 Google、完全不觸及安全閘門或其他筆記）
  const sharedFileId = useMemo(
    () => new URLSearchParams(window.location.search).get('share'),
    []
  );

  if (sharedFileId) {
    return (
      <PublicShareView fileId={sharedFileId} apiKey={getGoogleApiKey()} />
    );
  }

  if (!token) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        errorMessage={authError}
        isLoading={isLoggingIn}
      />
    );
  }

  if (!IS_LOCAL_HOST && securityLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-100 text-xs text-stone-500">
        正在驗證雲端安全閘門狀態...
      </div>
    );
  }

  if (!IS_LOCAL_HOST && (!securityConfig || isResettingSecurity)) {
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

  if (!IS_LOCAL_HOST && !isUnlocked) {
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

  const bucketFiles = files
    .filter((f) => f.bucket === activeBucket)
    .filter((f) => {
      if (activeBucket !== 'resources' || !selectedResourceTag) return true;
      return (metaMap[f.id]?.tags ?? []).includes(selectedResourceTag);
    });

  const sortParaFiles = useCallback(
    (list: ParaDriveFile[]) => {
      const priorityRank = (p?: string) =>
        p === 'high' ? 3 : p === 'medium' ? 2 : p === 'low' ? 1 : 0;
      const toTime = (iso?: string) => {
        if (!iso) return 0;
        const ms = new Date(iso).getTime();
        return Number.isFinite(ms) ? ms : 0;
      };
      const cleanName = (f: ParaDriveFile) => stripFileExtension(f.name);

      return [...list].sort((a, b) => {
        const ma = metaMap[a.id];
        const mb = metaMap[b.id];
        switch (listSortMode) {
          case 'modified_asc':
            return toTime(a.modifiedTime) - toTime(b.modifiedTime);
          case 'name_asc':
            return cleanName(a).localeCompare(cleanName(b), 'zh-TW', {
              numeric: true,
              sensitivity: 'base',
            });
          case 'name_desc':
            return cleanName(b).localeCompare(cleanName(a), 'zh-TW', {
              numeric: true,
              sensitivity: 'base',
            });
          case 'deadline_asc': {
            const da = ma?.deadline ? new Date(ma.deadline).getTime() : Infinity;
            const db = mb?.deadline ? new Date(mb.deadline).getTime() : Infinity;
            if (da !== db) return da - db;
            return toTime(b.modifiedTime) - toTime(a.modifiedTime);
          }
          case 'priority_desc': {
            const diff = priorityRank(mb?.priority) - priorityRank(ma?.priority);
            if (diff !== 0) return diff;
            return toTime(b.modifiedTime) - toTime(a.modifiedTime);
          }
          case 'area_asc': {
            const aa = (ma?.area || '').trim();
            const ab = (mb?.area || '').trim();
            if (aa !== ab) {
              if (!aa) return 1;
              if (!ab) return -1;
              return aa.localeCompare(ab, 'zh-TW', { numeric: true });
            }
            return cleanName(a).localeCompare(cleanName(b), 'zh-TW', {
              numeric: true,
              sensitivity: 'base',
            });
          }
          case 'modified_desc':
          default:
            return toTime(b.modifiedTime) - toTime(a.modifiedTime);
        }
      });
    },
    [listSortMode, metaMap]
  );

  // 甘特圖與看板聚焦於頂層主專案（不含子事件）
  const topLevelBucketFiles = sortParaFiles(
    bucketFiles.filter(
      (f) =>
        !metaMap[f.id]?.parentId ||
        !bucketFiles.some((p) => p.id === metaMap[f.id]?.parentId)
    )
  );
  const inboxCount = files.filter((f) => f.bucket === 'inbox').length;
  const archivesCount = files.filter((f) => f.bucket === 'archives').length;
  const coreBuckets = PARA_BUCKETS.filter(
    (b) => b.key === 'projects' || b.key === 'areas' || b.key === 'resources'
  );

  return (
    <div className="h-dvh w-screen flex flex-col bg-stone-50 overflow-hidden">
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

      {/* 手機 / 平板頂部導覽列 (< lg) */}
      <header className="lg:hidden px-3.5 py-2.5 bg-white/90 backdrop-blur-md border-b border-stone-200/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="p-1.5 rounded-lg bg-stone-100 text-stone-700 hover:bg-stone-200 cursor-pointer shrink-0"
            title="開啟分類選單"
          >
            <Menu className="w-4 h-4" />
          </button>
          {mainView === 'notes' &&
          mobilePane === 'editor' &&
          !(activeBucket === 'projects' && projectViewMode !== 'notes') ? (
            <button
              type="button"
              onClick={() => setMobilePane('list')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-stone-100 text-stone-700 hover:bg-stone-200 lg:hidden cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              列表
            </button>
          ) : null}
          <span className="font-bold text-sm text-stone-900 truncate">
            {mainView === 'review'
              ? '週 / 月覆盤'
              : PARA_BUCKETS.find((b) => b.key === activeBucket)?.label ??
                'PARA 工作空間'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsQuickOpen(true)}
            className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 cursor-pointer"
            title="快速擷取 / 搜尋"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={isSyncingDrive || isSaving}
            className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 cursor-pointer"
            title="立即同步"
          >
            <RefreshCw
              className={`w-4 h-4 ${isSyncingDrive ? 'animate-spin text-amber-700' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => setMobileRightOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium cursor-pointer"
            title="開啟任務、附件與行事曆"
          >
            <ListTodo className="w-3.5 h-3.5" />
            <span>任務與附件</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        {/* 手機 / 平板左側抽屜遮罩 */}
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-30 bg-stone-900/40 lg:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        {/* Left Navigation Sidebar */}
        <nav
          className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#F5F3EE] border-r border-[#E6E2DA] flex flex-col shrink-0 transition-transform duration-200 lg:static lg:w-48 xl:w-56 2xl:w-60 lg:translate-x-0 ${
            mobileNavOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full'
          }`}
        >
          <div className="p-3.5 border-b border-[#E6E2DA] space-y-2.5 bg-[#FAF9F6]/70">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-stone-800 text-stone-100 flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5 text-stone-300" />
                </div>
                <span className="font-semibold text-sm text-stone-800 tracking-tight truncate">
                  PARA 工作空間
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => void handleManualSync()}
                  disabled={isSyncingDrive || isSaving}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white border border-stone-200 hover:border-amber-500 hover:bg-amber-50/40 text-stone-700 rounded-md disabled:opacity-50 cursor-pointer transition-colors duration-150"
                  title="立即與 Google 雲端雙向同步（上傳變更並拉取最新版本）"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isSyncingDrive ? 'animate-spin text-amber-700' : ''}`}
                  />
                  {isSyncingDrive ? '同步中' : '同步'}
                </button>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="lg:hidden p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-stone-500">
              <button
                type="button"
                onClick={() => setAutoSyncEnabled((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 hover:text-stone-800 cursor-pointer transition-colors ${
                  autoSyncEnabled ? 'text-emerald-700 font-medium' : 'text-stone-400'
                }`}
                title="切換自動同步（停止輸入 0.8 秒自動上傳，切回視窗或每 15 秒自動拉取）"
              >
                {autoSyncEnabled ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5" />
                )}
                {autoSyncEnabled ? '自動同步中' : '自動同步：關'}
              </button>
              <span className="text-[10px] text-stone-400 font-mono">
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
            {localDataStatus.portable && (
              <div
                className="text-[10px] text-stone-500 flex items-center justify-between bg-stone-100/80 px-2 py-1 rounded"
                title={`本機自動寫入資料夾：${localDataStatus.dataDir ?? 'PARA_LocalData'}`}
              >
                <span>本機定期自動寫入</span>
                <span className="font-mono text-stone-400">
                  {lastLocalWriteAt
                    ? lastLocalWriteAt.toLocaleTimeString('zh-TW', {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '待命中'}
                </span>
              </div>
            )}
          </div>

          <div className="p-2.5">
            <button
              onClick={() => setIsQuickOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2 bg-white border border-stone-200/90 hover:border-amber-500/70 rounded-xl text-xs text-stone-500 hover:text-stone-800 shadow-2xs transition-all duration-150 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-amber-700" />
                快速擷取 / 搜尋
              </span>
              <kbd className="text-[10px] font-mono bg-stone-100 border border-stone-200/80 text-stone-600 px-1.5 py-0.5 rounded">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex-1 px-2 space-y-3 overflow-y-auto">
            {/* 層級 1：資訊輸入與捕獲層 */}
            <div>
              <div className="px-2.5 mb-1 text-[10px] font-semibold text-stone-400 tracking-wider">
                輸入與捕獲層
              </div>
              <button
                onClick={() => {
                  setMainView('notes');
                  setActiveBucket('inbox');
                  setMobilePane('list');
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mainView === 'notes' && activeBucket === 'inbox'
                    ? 'bg-stone-900 text-white'
                    : 'text-stone-700 hover:bg-stone-200/60'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Inbox className="w-4 h-4" />
                  收集箱
                </span>
                <span
                  className={`text-[11px] px-1.5 py-0.2 rounded-full ${
                    inboxCount === 0
                      ? 'bg-emerald-100 text-emerald-700 font-medium'
                      : mainView === 'notes' && activeBucket === 'inbox'
                      ? 'bg-amber-500 text-white font-semibold'
                      : 'bg-amber-200 text-amber-900 font-semibold'
                  }`}
                >
                  {inboxCount === 0 ? '清空' : inboxCount}
                </span>
              </button>
            </div>

            {/* 層級 2：核心運作與知識層 (行動性高 → 低) */}
            <div className="space-y-0.5">
              <div className="px-2.5 mb-1 text-[10px] font-semibold text-stone-400 tracking-wider">
                PARA 核心運作層
              </div>
              {coreBuckets.map((b, idx) => {
                const Icon = BUCKET_ICONS[b.key];
                const isSelected =
                  mainView === 'notes' && activeBucket === b.key;
                const count = files.filter((f) => f.bucket === b.key).length;
                return (
                  <button
                    key={b.key}
                    onClick={() => {
                      setMainView('notes');
                      setActiveBucket(b.key);
                      if (b.key !== 'resources') setSelectedResourceTag('');
                      setMobilePane('list');
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-stone-900 text-white'
                        : 'text-stone-700 hover:bg-stone-200/60'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-4 h-4" />
                      {idx + 1}. {b.label}
                    </span>
                    <span
                      className={`text-[11px] ${
                        isSelected ? 'text-stone-300' : 'text-stone-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}

              <button
                onClick={() => {
                  setMainView('review');
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mainView === 'review'
                    ? 'bg-stone-800 text-white'
                    : 'text-stone-700 bg-[#EFECE6]/70 hover:bg-[#E7E2D8]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <RotateCw className="w-4 h-4" />
                  週 / 月覆盤
                </span>
              </button>
            </div>

            {/* 層級 3：沉澱與冷儲存層（預設收折） */}
            <div>
              <button
                type="button"
                onClick={() => setShowArchivesNav((prev) => !prev)}
                className="w-full flex items-center justify-between px-2.5 mb-1 text-[10px] font-semibold text-stone-400 hover:text-stone-600 cursor-pointer"
              >
                <span>沉澱與冷儲存層</span>
                {showArchivesNav ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </button>
              {showArchivesNav && (
                <button
                  onClick={() => {
                    setMainView('notes');
                    setActiveBucket('archives');
                    setMobilePane('list');
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    mainView === 'notes' && activeBucket === 'archives'
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-600 hover:bg-stone-200/60'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Archive className="w-4 h-4" />
                    4. 封存
                  </span>
                  <span className="text-[11px] text-stone-400">
                    {archivesCount}
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="p-2.5 border-t border-stone-200/80 space-y-1">
            {!IS_LOCAL_HOST && (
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
            )}
            <button
              type="button"
              onClick={() => {
                setIsBackupHelpOpen(true);
                setMobileNavOpen(false);
              }}
              className="w-full flex items-center gap-1.5 text-xs text-stone-600 hover:text-stone-900 hover:bg-stone-200/60 px-2 py-1.5 rounded cursor-pointer font-medium"
            >
              <HardDriveDownload className="w-3.5 h-3.5 text-amber-700" />
              備份與手冊
            </button>
            <div className="flex items-center justify-between">
              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-800 px-2 py-1 rounded cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                登出
              </button>
              <button
                onClick={() => {
                  const next = !showRightPanel;
                  userRightPanelOverrideRef.current = next;
                  setShowRightPanel(next);
                }}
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

        {mainView === 'review' ? (
          <ReviewView
            files={files}
            metaMap={metaMap}
            isLoadingMeta={isScanningMeta}
            onRefreshMeta={() => scanAllMetadata(token, files)}
            onOpenFile={(f) => void openFile(f)}
            onGoToInbox={() => {
              setMainView('notes');
              setActiveBucket('inbox');
            }}
            onArchiveProject={handleArchiveSpecificFile}
            onMarkAreaReviewed={handleMarkAreaReviewed}
          />
        ) : activeBucket === 'projects' && projectViewMode !== 'notes' ? (
          <div className="flex-1 flex flex-col min-w-0 h-full">
            {/* 專案視圖切換列 */}
            <div className="px-4 py-2 bg-white border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-1 bg-stone-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => setProjectViewMode('notes')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  筆記清單
                </button>
                <button
                  type="button"
                  onClick={() => setProjectViewMode('gantt')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    projectViewMode === 'gantt'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5 text-amber-700" />
                  甘特圖
                </button>
                <button
                  type="button"
                  onClick={() => setProjectViewMode('kanban')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    projectViewMode === 'kanban'
                      ? 'bg-white text-stone-900 shadow-2xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Kanban className="w-3.5 h-3.5 text-amber-700" />
                  看板
                </button>
              </div>
              <span className="text-[11px] text-stone-400">
                所有調整將自動寫回 Google 雲端硬碟
              </span>
            </div>

            {projectViewMode === 'gantt' ? (
              <ProjectGanttView
                projects={topLevelBucketFiles}
                metaMap={metaMap}
                onOpenProject={(f) => {
                  setProjectViewMode('notes');
                  void openFile(f);
                }}
                onUpdateProjectMeta={handleUpdateSpecificFileMeta}
              />
            ) : (
              <ProjectKanbanView
                projects={topLevelBucketFiles}
                metaMap={metaMap}
                onOpenProject={(f) => {
                  setProjectViewMode('notes');
                  void openFile(f);
                }}
                onUpdateProjectMeta={handleUpdateSpecificFileMeta}
                onArchiveProject={handleArchiveSpecificFile}
                onCreateProject={() => createNoteInBucket('projects')}
              />
            )}
          </div>
        ) : (
          <>
            {/* Middle File List Column */}
            <section
              className={`border-r border-stone-200/90 bg-white flex-col shrink-0 ${
                mobilePane === 'list'
                  ? 'flex w-full lg:w-52 xl:w-64 2xl:w-72'
                  : 'hidden lg:flex lg:w-52 xl:w-64 2xl:w-72'
              }`}
            >
              <div className="px-4 py-3 border-b border-stone-200/80 flex items-center justify-between gap-2 bg-stone-50/40">
                <div className="min-w-0">
                  <h2 className="text-xs font-bold text-stone-900 tracking-wide">
                    {PARA_BUCKETS.find((b) => b.key === activeBucket)?.label}
                  </h2>
                  <p className="text-[11px] text-stone-400 truncate">
                    {PARA_BUCKETS.find((b) => b.key === activeBucket)?.description}
                  </p>
                </div>
                <button
                  onClick={() => void createNoteInBucket(activeBucket)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-[11px] font-medium shadow-2xs transition-colors cursor-pointer shrink-0"
                  title="於此分類新增筆記"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新增
                </button>
              </div>

              {/* 目前分類即時篩選與排序 */}
              {bucketFiles.length > 0 && (
                <div className="px-3 py-2 border-b border-stone-100 space-y-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={listSearchQuery}
                      onChange={(e) => setListSearchQuery(e.target.value)}
                      placeholder="篩選目前分類筆記..."
                      className="w-full pl-8 pr-6 py-1 text-xs bg-stone-50 border border-stone-200/80 rounded-lg focus:outline-none focus:bg-white focus:border-amber-500 transition-colors"
                    />
                    {listSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setListSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] text-stone-500">
                    <ArrowUpDown className="w-3 h-3 text-stone-400 shrink-0" />
                    <select
                      value={listSortMode}
                      onChange={(e) => {
                        const next = e.target.value as typeof listSortMode;
                        setListSortMode(next);
                        localStorage.setItem('para_list_sort_mode', next);
                      }}
                      className="flex-1 min-w-0 bg-stone-50 border border-stone-200/80 rounded-md px-2 py-0.5 text-[11px] text-stone-700 focus:outline-none focus:border-amber-500 cursor-pointer"
                      title="選擇筆記清單排序方式"
                    >
                      <option value="modified_desc">排序：最近更新（新 → 舊）</option>
                      <option value="modified_asc">排序：最早更新（舊 → 新）</option>
                      <option value="name_asc">排序：名稱順序（A → Z / 數字）</option>
                      <option value="name_desc">排序：名稱倒序（Z → A / 數字）</option>
                      <option value="deadline_asc">排序：死線急迫（近 → 遠）</option>
                      <option value="priority_desc">排序：優先級（高 → 低）</option>
                      <option value="area_asc">排序：隸屬領域分組</option>
                    </select>
                  </label>
                </div>
              )}

              {/* 收集箱快速匯入 Keep / Google 文件 */}
              {activeBucket === 'inbox' && (
                <div className="px-2.5 py-1.5 border-b border-stone-100 bg-amber-50/50">
                  <button
                    type="button"
                    onClick={() => setIsDocsImportOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[11px] font-medium bg-white border border-amber-200 hover:border-amber-500 text-amber-900 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-700" />
                    從 Google 文件 / Keep 匯入
                  </button>
                </div>
              )}

              {/* 專案視圖快速切換 */}
              {activeBucket === 'projects' && (
                <div className="px-2.5 py-1.5 border-b border-stone-100 bg-stone-50/70 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setProjectViewMode('notes')}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium bg-stone-900 text-white cursor-pointer"
                  >
                    <FileText className="w-3 h-3" />
                    筆記
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectViewMode('gantt')}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium text-stone-600 hover:bg-stone-200/70 cursor-pointer"
                  >
                    <BarChart3 className="w-3 h-3 text-amber-700" />
                    甘特圖
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectViewMode('kanban')}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium text-stone-600 hover:bg-stone-200/70 cursor-pointer"
                  >
                    <Kanban className="w-3 h-3 text-amber-700" />
                    看板
                  </button>
                </div>
              )}

              {/* 資源庫標籤篩選列 */}
              {activeBucket === 'resources' && resourceTagOptions.length > 0 && (
                <div className="px-3 py-2 border-b border-stone-100 flex flex-wrap gap-1 bg-stone-50/70">
                  <button
                    type="button"
                    onClick={() => setSelectedResourceTag('')}
                    className={`text-[10px] px-2 py-0.5 rounded-full cursor-pointer ${
                      !selectedResourceTag
                        ? 'bg-stone-900 text-white'
                        : 'bg-white border border-stone-200 text-stone-600'
                    }`}
                  >
                    全部
                  </button>
                  {resourceTagOptions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setSelectedResourceTag((prev) =>
                          prev === tag ? '' : tag
                        )
                      }
                      className={`text-[10px] px-2 py-0.5 rounded-full cursor-pointer ${
                        selectedResourceTag === tag
                          ? 'bg-amber-700 text-white'
                          : 'bg-white border border-stone-200 text-stone-600'
                      }`}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
                {bucketFiles.length === 0 ? (
                  <div className="p-6 text-center text-xs text-stone-400">
                    此分類尚無筆記
                  </div>
                ) : (
                  topLevelBucketFiles
                    .filter((file) => {
                      const q = listSearchQuery.trim().toLowerCase();
                      if (!q) return true;
                      if (file.name.toLowerCase().includes(q)) return true;
                      return bucketFiles.some(
                        (c) =>
                          metaMap[c.id]?.parentId === file.id &&
                          c.name.toLowerCase().includes(q)
                      );
                    })
                    .map((file) => {
                    const isActive = activeFile?.id === file.id;
                    const fMeta = metaMap[file.id];
                    const countdown =
                      activeBucket === 'projects'
                        ? getDeadlineCountdown(fMeta?.deadline)
                        : null;
                    const children = sortParaFiles(
                      bucketFiles.filter(
                        (c) => metaMap[c.id]?.parentId === file.id
                      )
                    );
                    const isCollapsed = collapsedParents.has(file.id);

                    return (
                      <div key={file.id}>
                        <div
                          className={`flex items-stretch border-l-[3px] transition-colors duration-150 ${
                            isActive
                              ? 'border-l-stone-700 bg-[#EFECE6]/85'
                              : 'border-l-transparent hover:bg-[#F8F7F4]'
                          }`}
                        >
                          {children.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCollapsedParents((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(file.id)) next.delete(file.id);
                                  else next.add(file.id);
                                  return next;
                                });
                              }}
                              className="pl-2 pr-0.5 text-stone-400 hover:text-stone-700 cursor-pointer flex items-center"
                              title={isCollapsed ? '展開子事件' : '收合子事件'}
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => void openFile(file)}
                            className={`flex-1 min-w-0 text-left py-2.5 pr-3.5 cursor-pointer ${
                              children.length > 0 ? 'pl-1.5' : 'pl-3.5'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div
                                className={`text-xs font-medium truncate flex items-center gap-1 ${
                                  isActive ? 'text-amber-950' : 'text-stone-800'
                                }`}
                              >
                                {fMeta?.lockPasswordHash && (
                                  <Lock
                                    className={`w-3 h-3 shrink-0 ${
                                      unlockedItemIds.has(file.id)
                                        ? 'text-stone-400'
                                        : 'text-amber-700'
                                    }`}
                                  />
                                )}
                                <span className="truncate">
                                  {stripFileExtension(file.name)}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {children.length > 0 && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-stone-100 text-stone-600 font-medium">
                                    {children.length}
                                  </span>
                                )}
                                {countdown && (
                                  <span
                                    className={`text-[9px] px-1.5 py-0.2 rounded-full font-medium ${
                                      countdown.tone === 'overdue'
                                        ? 'bg-red-100 text-red-700'
                                        : countdown.tone === 'soon'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-stone-100 text-stone-500'
                                    }`}
                                  >
                                    {countdown.label}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center justify-between text-[10px] text-stone-400 mt-0.5">
                              <span>
                                {file.modifiedTime
                                  ? new Date(
                                      file.modifiedTime
                                    ).toLocaleDateString('zh-TW')
                                  : ''}
                              </span>
                              {fMeta?.area && (
                                <span className="truncate max-w-[100px] text-stone-500">
                                  {fMeta.area}
                                </span>
                              )}
                            </div>
                          </button>
                        </div>

                        {/* 子事件縮排樹狀列 */}
                        {children.length > 0 && !isCollapsed && (
                          <div className="bg-stone-50/70 border-t border-stone-100 divide-y divide-stone-100">
                            {children.map((child) => {
                              const isChildActive = activeFile?.id === child.id;
                              return (
                                <button
                                  key={child.id}
                                  onClick={() => void openFile(child)}
                                  className={`w-full text-left pl-6 pr-3.5 py-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
                                    isChildActive
                                      ? 'bg-amber-50 text-amber-950'
                                      : 'hover:bg-stone-100/70 text-stone-700'
                                  }`}
                                >
                                  <CornerDownRight className="w-3 h-3 text-stone-400 shrink-0" />
                                  <span className="text-[11px] font-medium truncate flex-1">
                                    {stripFileExtension(child.name)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Main Editor / Single Project Gantt */}
            <div
              className={`flex-1 flex-col min-w-0 h-full ${
                mobilePane === 'editor' ? 'flex' : 'hidden lg:flex'
              }`}
            >
              {isActiveFileLocked && activeFile ? (
                <ItemLockScreen
                  title={stripFileExtension(activeFile.name)}
                  bucketLabel={
                    PARA_BUCKETS.find((b) => b.key === activeFile.bucket)?.label ||
                    '項目'
                  }
                  passwordHash={noteMeta.lockPasswordHash || ''}
                  passwordSalt={noteMeta.lockPasswordSalt || ''}
                  onUnlocked={() => markItemUnlocked(activeFile.id)}
                  onBackMobile={() => setMobilePane('list')}
                />
              ) : (
                <>
                  {activeFile?.bucket === 'projects' && (
                <div className="px-4 py-1.5 bg-stone-50 border-b border-stone-200 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSingleProjectTab('editor')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      singleProjectTab === 'editor'
                        ? 'bg-white text-stone-900 border border-stone-200 shadow-2xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    專案筆記
                  </button>
                  <button
                    type="button"
                    onClick={() => setSingleProjectTab('gantt')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      singleProjectTab === 'gantt'
                        ? 'bg-white text-amber-900 border border-amber-300 shadow-2xs'
                        : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-amber-700" />
                    本專案甘特圖（任務與里程碑）
                  </button>
                </div>
              )}

              {activeFile?.bucket === 'projects' &&
              singleProjectTab === 'gantt' ? (
                <SingleProjectGantt
                  file={activeFile}
                  meta={noteMeta}
                  tasks={activeProjectTasks}
                  onUpdateMeta={handleUpdateMetaAndSave}
                  onUpdateTaskDue={handleUpdateSingleTaskDue}
                  onToggleTask={handleToggleSingleTask}
                />
              ) : activeFile?.isHtml && folderMap ? (
                <HtmlInboxEditor
                  token={token}
                  attachmentsFolderId={folderMap.attachmentsId}
                  file={activeFile}
                  meta={noteMeta}
                  html={noteBody}
                  allFiles={files}
                  metaMap={metaMap}
                  isDirty={isDirty}
                  isSaving={isSaving}
                  onChangeHtml={(next) => {
                    lastLocalEditAtRef.current = Date.now();
                    setNoteBody(next);
                    setIsDirty(true);
                  }}
                  onChangeMeta={(patch) => {
                    lastLocalEditAtRef.current = Date.now();
                    setNoteMeta((prev) => ({ ...prev, ...patch }));
                    setIsDirty(true);
                  }}
                  onSave={(overrideHtml) =>
                    saveCurrentNote(undefined, overrideHtml)
                  }
                  onMoveBucket={handleMoveBucket}
                  onAttachToParent={handleAttachToParent}
                  onCreateChildNote={handleCreateChildNote}
                  onRenameFile={handleRenameActiveFile}
                  onTrash={handleTrashActiveFile}
                  onOpenFile={(f) => void openFile(f)}
                  onCreateProjectFromArea={handleCreateProjectFromArea}
                  onTogglePublicShare={handleTogglePublicShare}
                  onFinishAndExportObsidian={handleFinishAndExportObsidian}
                  onLockItem={
                    activeFile ? () => lockItem(activeFile.id) : undefined
                  }
                  onMarkItemUnlocked={
                    activeFile ? () => markItemUnlocked(activeFile.id) : undefined
                  }
                  onToggleBidirectionalLink={handleToggleBidirectionalLink}
                  onOpenHistory={() => setIsHistoryModalOpen(true)}
                  onError={handleApiError}
                />
              ) : (
                <NoteEditor
                  file={activeFile}
                  meta={noteMeta}
                  body={noteBody}
                  allFiles={files}
                  metaMap={metaMap}
                  isDirty={isDirty}
                  isSaving={isSaving}
                  onChangeBody={(next) => {
                    lastLocalEditAtRef.current = Date.now();
                    setNoteBody(next);
                    setIsDirty(true);
                  }}
                  onChangeMeta={(patch) => {
                    lastLocalEditAtRef.current = Date.now();
                    setNoteMeta((prev) => ({ ...prev, ...patch }));
                    setIsDirty(true);
                  }}
                  onSave={() => saveCurrentNote()}
                  onMoveBucket={handleMoveBucket}
                  onAttachToParent={handleAttachToParent}
                  onCreateChildNote={handleCreateChildNote}
                  onRenameFile={handleRenameActiveFile}
                  onTrash={handleTrashActiveFile}
                  onOpenFile={(f) => void openFile(f)}
                  onCreateProjectFromArea={handleCreateProjectFromArea}
                  onTogglePublicShare={handleTogglePublicShare}
                  onFinishAndExportObsidian={handleFinishAndExportObsidian}
                  onLockItem={
                    activeFile ? () => lockItem(activeFile.id) : undefined
                  }
                  onMarkItemUnlocked={
                    activeFile ? () => markItemUnlocked(activeFile.id) : undefined
                  }
                  onToggleBidirectionalLink={handleToggleBidirectionalLink}
                  onOpenHistory={() => setIsHistoryModalOpen(true)}
                />
              )}
                </>
              )}
            </div>
          </>
        )}

        {/* 手機 / 平板右側抽屜遮罩 */}
        {mobileRightOpen && (
          <div
            className="fixed inset-0 z-30 bg-stone-900/40 lg:hidden"
            onClick={() => setMobileRightOpen(false)}
          />
        )}

        {/* Right Tasks & Calendar Panel */}
        {(showRightPanel || mobileRightOpen) && (
          <div
            className={
              mobileRightOpen
                ? 'fixed inset-y-0 right-0 z-40 w-[88vw] max-w-sm shadow-xl lg:static lg:w-80 lg:shadow-none flex'
                : 'hidden lg:flex'
            }
          >
            <TasksCalendarPanel
              token={token}
              syncTick={syncTick}
              activeFile={isActiveFileLocked ? null : activeFile}
              meta={isActiveFileLocked ? {} : noteMeta}
              noteBody={isActiveFileLocked ? '' : noteBody}
              allFiles={files}
              metaMap={metaMap}
              onOpenFile={(f) => {
                setMobileRightOpen(false);
                void openFile(f);
              }}
              onDeleteDriveAsset={handleDeleteDriveAssetFromSidebar}
              onMoveDriveAsset={handleMoveDriveAssetToNote}
              onUpdateMeta={handleUpdateMetaAndSave}
              onUpdateSpecificFileMeta={handleUpdateSpecificFileMeta}
              onTasksProgressChange={handleTasksProgressChange}
              onTasksLoaded={setActiveProjectTasks}
              onAuthError={handleApiError}
            />
          </div>
        )}
      </div>

      {/* 手機 / 平板單手底部快捷導覽列 (< lg) */}
      <nav
        aria-label="手機快捷導覽"
        className="lg:hidden bg-white/95 backdrop-blur-md border-t border-stone-200 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] flex items-center justify-around shrink-0 z-20"
      >
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
        >
          <Menu className="w-4 h-4" />
          <span>分類</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMainView('notes');
            setMobilePane('list');
          }}
          className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium cursor-pointer ${
            mainView === 'notes' && mobilePane === 'list'
              ? 'text-amber-800 bg-amber-50'
              : 'text-stone-600 hover:text-stone-900'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>清單</span>
        </button>
        <button
          type="button"
          onClick={() => setIsQuickOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium text-stone-800 bg-[#EFECE6] hover:bg-[#E5E0D7] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>快記/搜尋</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileRightOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-3 py-1 rounded-lg text-[10px] font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
        >
          <ListTodo className="w-4 h-4" />
          <span>任務附件</span>
        </button>
      </nav>

      <QuickCaptureModal
        isOpen={isQuickOpen}
        onClose={() => setIsQuickOpen(false)}
        files={files}
        onSelectFile={(f) => void openFile(f)}
        onQuickCreateInbox={(title) => createNoteInBucket('inbox', title)}
      />

      <GoogleDocsImportModal
        isOpen={isDocsImportOpen}
        token={token}
        onClose={() => setIsDocsImportOpen(false)}
        onImportDoc={handleImportGoogleDocToInbox}
        onError={handleApiError}
      />

      <BackupHelpModal
        isOpen={isBackupHelpOpen}
        onClose={() => setIsBackupHelpOpen(false)}
        token={token}
        files={files}
        folderMap={folderMap}
        onReloadFiles={async () => {
          await loadWorkspace(token, { refreshTasks: true });
        }}
      />

      <RevisionHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
        token={token}
        activeFile={activeFile}
        onRestoreRawContent={async (rawContent) => {
          if (!activeFile) return;
          if (activeFile.isHtml) {
            const { meta, html } = parseHtmlWithMeta(rawContent);
            setNoteMeta(meta);
            setNoteBody(html);
            loadedFileIdRef.current = activeFile.id;
            await saveCurrentNote(meta, html);
          } else {
            const { meta, body } = parseMarkdownWithFrontmatter(rawContent);
            setNoteMeta(meta);
            setNoteBody(body);
            loadedFileIdRef.current = activeFile.id;
            await saveCurrentNote(meta, body);
          }
          setStatusBanner('已從 Google Drive 歷史版本還原此筆記內容！');
        }}
        onReloadFiles={async () => {
          await loadWorkspace(token, { refreshTasks: true });
        }}
      />
    </div>
  );
}

export default App;
