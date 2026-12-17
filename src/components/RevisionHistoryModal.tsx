import { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  History,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { ParaDriveFile, ParaNoteMeta } from '../types/para';
import {
  type DriveRevisionSummary,
  listFileRevisions,
  listTrashedParaFiles,
  readFileRevision,
  untrashDriveFile,
} from '../services/googleDrive';
import { parseMarkdownWithFrontmatter } from '../utils/frontmatter';
import { parseHtmlWithMeta } from '../utils/htmlMeta';
import { stripFileExtension } from '../utils/paraHelpers';

interface RevisionHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  activeFile: ParaDriveFile | null;
  onRestoreRawContent: (rawContent: string) => Promise<void>;
  onReloadFiles: () => Promise<void>;
}

function formatBytes(sizeStr?: string): string {
  const bytes = Number(sizeStr ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '未知時間';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function stripHtmlTags(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]+>/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export function RevisionHistoryModal({
  isOpen,
  onClose,
  token,
  activeFile,
  onRestoreRawContent,
  onReloadFiles,
}: RevisionHistoryModalProps) {
  const [tab, setTab] = useState<'revisions' | 'trash'>('revisions');
  const [revisions, setRevisions] = useState<DriveRevisionSummary[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [selectedRevId, setSelectedRevId] = useState<string | null>(null);
  const [selectedRaw, setSelectedRaw] = useState<string>('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [trashedFiles, setTrashedFiles] = useState<
    { id: string; name: string; mimeType: string; modifiedTime?: string }[]
  >([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [untrashingId, setUntrashingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (tab === 'revisions' && activeFile) {
      setLoadingRevisions(true);
      setRevisions([]);
      setSelectedRevId(null);
      setSelectedRaw('');
      void listFileRevisions(token, activeFile.id)
        .then((list) => {
          setRevisions(list);
          if (list.length > 0) {
            setSelectedRevId(list[0].id);
          }
        })
        .catch((err) => {
          setErrorMsg(
            err instanceof Error ? err.message : '無法讀取檔案歷史版本'
          );
        })
        .finally(() => setLoadingRevisions(false));
    } else if (tab === 'trash') {
      setLoadingTrash(true);
      void listTrashedParaFiles(token)
        .then(setTrashedFiles)
        .catch((err) => {
          setErrorMsg(
            err instanceof Error ? err.message : '無法讀取雲端垃圾桶'
          );
        })
        .finally(() => setLoadingTrash(false));
    }
  }, [isOpen, tab, activeFile?.id, token]);

  useEffect(() => {
    if (!isOpen || tab !== 'revisions' || !activeFile || !selectedRevId) return;
    setLoadingPreview(true);
    setErrorMsg('');
    void readFileRevision(token, activeFile.id, selectedRevId)
      .then((raw) => setSelectedRaw(raw))
      .catch((err) => {
        setSelectedRaw('');
        setErrorMsg(
          err instanceof Error ? err.message : '讀取歷史版本內容失敗'
        );
      })
      .finally(() => setLoadingPreview(false));
  }, [isOpen, tab, activeFile?.id, selectedRevId, token]);

  const parsedPreview = useMemo<{ meta: ParaNoteMeta; text: string }>(() => {
    if (!selectedRaw || !activeFile) {
      return { meta: {}, text: '' };
    }
    if (activeFile.isHtml) {
      const { meta, html } = parseHtmlWithMeta(selectedRaw);
      return { meta, text: stripHtmlTags(html) };
    }
    const { meta, body } = parseMarkdownWithFrontmatter(selectedRaw);
    return { meta, text: body };
  }, [selectedRaw, activeFile]);

  if (!isOpen) return null;

  const handleRestore = async () => {
    if (!selectedRaw || isRestoring) return;
    setIsRestoring(true);
    setErrorMsg('');
    try {
      await onRestoreRawContent(selectedRaw);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '還原版本失敗');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleUntrash = async (fileId: string) => {
    if (untrashingId) return;
    setUntrashingId(fileId);
    setErrorMsg('');
    try {
      await untrashDriveFile(token, fileId);
      setTrashedFiles((prev) => prev.filter((f) => f.id !== fileId));
      await onReloadFiles();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '救回檔案失敗');
    } finally {
      setUntrashingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-stone-200 rounded-2xl shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-3 bg-[#FAF9F6]">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-amber-700 shrink-0" />
            <h3 className="text-sm font-bold text-stone-900 truncate">
              資料找回與版本還原
              {activeFile ? `：${stripFileExtension(activeFile.name)}` : ''}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 rounded-lg hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-2.5 border-b border-stone-200 flex items-center gap-2 bg-[#FAF9F6]">
          <button
            type="button"
            onClick={() => setTab('revisions')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              tab === 'revisions'
                ? 'border-amber-700 text-amber-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            Google Drive 歷史版本（{revisions.length}）
          </button>
          <button
            type="button"
            onClick={() => setTab('trash')}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              tab === 'trash'
                ? 'border-amber-700 text-amber-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            雲端垃圾桶救回
          </button>
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Body */}
        {tab === 'revisions' ? (
          !activeFile ? (
            <div className="p-8 text-center text-xs text-stone-500">
              請先於左側開啟一篇筆記，即可查看其 Google Drive 歷史修訂版本。
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
              {/* Revisions List */}
              <div className="w-full sm:w-72 border-b sm:border-b-0 sm:border-r border-stone-200 overflow-y-auto max-h-52 sm:max-h-none divide-y divide-stone-100">
                {loadingRevisions ? (
                  <div className="p-6 flex items-center justify-center gap-2 text-xs text-stone-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    讀取歷史版本中...
                  </div>
                ) : revisions.length === 0 ? (
                  <div className="p-6 text-center text-xs text-stone-500">
                    此檔案尚無更早的歷史修訂版本。
                  </div>
                ) : (
                  revisions.map((rev, idx) => {
                    const active = rev.id === selectedRevId;
                    return (
                      <button
                        key={rev.id}
                        type="button"
                        onClick={() => setSelectedRevId(rev.id)}
                        className={`w-full text-left px-4 py-2.5 text-xs transition-colors cursor-pointer ${
                          active ? 'bg-amber-50/90' : 'hover:bg-stone-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-stone-800 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-700" />
                            {idx === 0 ? '目前雲端版本' : `歷史版本 #${revisions.length - idx}`}
                          </span>
                          <span className="text-[11px] font-mono text-stone-500">
                            {formatBytes(rev.size)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-stone-500">
                          {formatDateTime(rev.modifiedTime)}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Revision Preview */}
              <div className="flex-1 min-w-0 flex flex-col bg-stone-50/40">
                <div className="px-4 py-2.5 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 bg-white">
                  <div className="text-xs text-stone-600">
                    {parsedPreview.meta.memos &&
                      parsedPreview.meta.memos.length > 0 && (
                        <span className="mr-3">
                          備忘小卡：{parsedPreview.meta.memos.length} 張
                        </span>
                      )}
                    {parsedPreview.meta.milestones &&
                      parsedPreview.meta.milestones.length > 0 && (
                        <span className="mr-3">
                          里程碑：{parsedPreview.meta.milestones.length} 項
                        </span>
                      )}
                    <span>字數：{parsedPreview.text.length} 字</span>
                  </div>
                  <button
                    type="button"
                    disabled={!selectedRaw || loadingPreview || isRestoring}
                    onClick={() => void handleRestore()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-stone-300 text-white text-xs font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {isRestoring ? '還原中...' : '一鍵還原此版本'}
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4">
                  {loadingPreview ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-stone-500">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      載入版本預覽中...
                    </div>
                  ) : !selectedRaw ? (
                    <div className="py-10 text-center text-xs text-stone-400">
                      請從左側選擇一個歷史版本預覽內容（容量較大的版本通常包含完整舊資料）。
                    </div>
                  ) : (
                    <pre className="whitespace-pre-wrap text-xs leading-relaxed text-stone-800 font-sans bg-white border border-stone-200 rounded-xl p-4">
                      {parsedPreview.text || '（此版本內文為空白）'}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="flex-1 overflow-y-auto p-5">
            {loadingTrash ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-stone-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                掃描 Google Drive 垃圾桶中...
              </div>
            ) : trashedFiles.length === 0 ? (
              <div className="py-10 text-center text-xs text-stone-500">
                Google Drive 垃圾桶內目前沒有已刪除的 PARA 筆記檔案。
              </div>
            ) : (
              <div className="space-y-2">
                {trashedFiles.map((tf) => (
                  <div
                    key={tf.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-50/50 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-stone-900 truncate">
                        {stripFileExtension(tf.name)}
                      </div>
                      <div className="text-[11px] text-stone-500">
                        修改時間：{formatDateTime(tf.modifiedTime)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={untrashingId === tf.id}
                      onClick={() => void handleUntrash(tf.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-medium shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {untrashingId === tf.id ? '救回中...' : '救回檔案'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
