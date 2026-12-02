import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  Compass,
  FolderKanban,
  Inbox,
  LogOut,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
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
import { NoteEditor } from './components/NoteEditor';
import { HtmlInboxEditor } from './components/HtmlInboxEditor';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { TasksCalendarPanel } from './components/TasksCalendarPanel';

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
    async (accessToken: string) => {
      setIsSyncingDrive(true);
      setStatusBanner(null);
      try {
        const map = await driveApi.ensureParaFolders(accessToken);
        setFolderMap(map);
        const results = await Promise.all(
          PARA_BUCKETS.map((b) =>
            driveApi.listBucketFiles(accessToken, map.folders[b.key], b.key)
          )
        );
        setFiles(results.flat());
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [handleApiError]
  );

  useEffect(() => {
    if (token) {
      void loadWorkspace(token);
    }
  }, [token, loadWorkspace]);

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
    setToken(null);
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
      } catch (err) {
        handleApiError(err);
      } finally {
        setIsSaving(false);
      }
    },
    [token, activeFile, noteMeta, noteBody, handleApiError]
  );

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
          <div className="p-3.5 border-b border-stone-200/80 flex items-center justify-between">
            <span className="font-bold text-sm text-stone-900 tracking-tight">
              PARA 工作空間
            </span>
            <button
              onClick={() => void loadWorkspace(token)}
              disabled={isSyncingDrive}
              className="p-1 text-stone-500 hover:text-stone-800 rounded cursor-pointer"
              title="重新同步雲端硬碟"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingDrive ? 'animate-spin' : ''}`}
              />
            </button>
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

          <div className="p-2.5 border-t border-stone-200/80 flex items-center justify-between">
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
