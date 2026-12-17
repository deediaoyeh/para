import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Archive,
  Check,
  Columns2,
  Eye,
  ExternalLink,
  FolderInput,
  History,
  Pencil,
  PenLine,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  PARA_BUCKETS,
  type ParaBucket,
  type ParaDriveFile,
  type ParaNoteMeta,
} from '../types/para';
import { stripFileExtension } from '../utils/paraHelpers';
import { NoteMetaHeader } from './NoteMetaHeader';

interface NoteEditorProps {
  file: ParaDriveFile | null;
  meta: ParaNoteMeta;
  body: string;
  allFiles: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  isDirty: boolean;
  isSaving: boolean;
  onChangeBody: (next: string) => void;
  onChangeMeta: (patch: Partial<ParaNoteMeta>) => void;
  onSave: () => Promise<void>;
  onMoveBucket: (target: ParaBucket) => Promise<void>;
  onAttachToParent?: (
    targetBucket: ParaBucket,
    parentFileId: string
  ) => Promise<void>;
  onCreateChildNote?: (
    bucket: ParaBucket,
    parentFileId: string
  ) => Promise<void>;
  onRenameFile: (newTitle: string) => Promise<void>;
  onTrash: () => Promise<void>;
  onOpenFile: (file: ParaDriveFile) => void;
  onCreateProjectFromArea?: (areaName: string) => Promise<void>;
  onTogglePublicShare?: (isPublic: boolean) => Promise<void>;
  onFinishAndExportObsidian?: (
    onProgress: (msg: string) => void
  ) => Promise<void>;
  onLockItem?: () => void;
  onMarkItemUnlocked?: () => void;
  onToggleBidirectionalLink?: (
    targetFileId: string,
    action: 'add' | 'remove',
    overrideHtml?: string
  ) => Promise<void>;
  onOpenHistory?: () => void;
}

type ViewMode = 'edit' | 'split' | 'preview';

export function NoteEditor({
  file,
  meta,
  body,
  allFiles,
  metaMap,
  isDirty,
  isSaving,
  onChangeBody,
  onChangeMeta,
  onSave,
  onMoveBucket,
  onAttachToParent,
  onCreateChildNote,
  onRenameFile,
  onTrash,
  onOpenFile,
  onCreateProjectFromArea,
  onTogglePublicShare,
  onFinishAndExportObsidian,
  onLockItem,
  onMarkItemUnlocked,
  onToggleBidirectionalLink,
  onOpenHistory,
}: NoteEditorProps) {
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    window.innerWidth < 1024 ? 'preview' : 'split'
  );
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  useEffect(() => {
    setIsEditingTitle(false);
    setTitleDraft(file ? stripFileExtension(file.name) : '');
  }, [file?.id, file?.name]);

  const commitTitleRename = async () => {
    if (!file) return;
    const trimmed = titleDraft.trim();
    const current = stripFileExtension(file.name);
    if (!trimmed || trimmed === current) {
      setIsEditingTitle(false);
      setTitleDraft(current);
      return;
    }
    await onRenameFile(trimmed);
    setIsEditingTitle(false);
  };

  if (!file) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-stone-400 bg-stone-50/40 p-8">
        <p className="text-sm font-medium text-stone-500">
          從左側選擇筆記，或按 <kbd className="px-1.5 py-0.5 bg-white border border-stone-200 rounded text-xs">⌘K</kbd> 快速擷取靈感
        </p>
      </div>
    );
  }

  if (!file.isMarkdown) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-stone-50/40 p-8">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-xl p-6 text-center space-y-4">
          <h2 className="text-base font-semibold text-stone-800 break-all">
            {file.name}
          </h2>
          <p className="text-xs text-stone-500">
            此檔案為 Google 雲端硬碟原生格式或附件檔案（{file.mimeType}）
          </p>
          <div className="flex items-center justify-center gap-3">
            {file.webViewLink && (
              <a
                href={file.webViewLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-stone-900 text-white text-xs font-medium rounded-lg hover:bg-stone-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                在 Google 雲端硬碟開啟
              </a>
            )}
            <button
              onClick={() => void onTrash()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-200 text-red-600 text-xs font-medium rounded-lg hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              移至垃圾桶
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-white">
      {/* Top Toolbar */}
      <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-b border-stone-200 flex flex-col gap-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex items-center gap-2">
            {isEditingTitle ? (
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void commitTitleRename();
                    if (e.key === 'Escape') {
                      setIsEditingTitle(false);
                      setTitleDraft(stripFileExtension(file.name));
                    }
                  }}
                  autoFocus
                  className="flex-1 min-w-0 px-2 py-0.5 text-sm font-bold text-stone-900 border border-amber-500 rounded-md focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void commitTitleRename()}
                  className="p-1 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                  title="儲存標題"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingTitle(false);
                    setTitleDraft(stripFileExtension(file.name));
                  }}
                  className="p-1 text-stone-400 hover:text-stone-700 rounded cursor-pointer"
                  title="取消"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                <h2 className="text-base font-bold text-stone-900 truncate">
                  {stripFileExtension(file.name)}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(stripFileExtension(file.name));
                    setIsEditingTitle(true);
                  }}
                  className="p-1 text-stone-400 hover:text-amber-700 rounded hover:bg-stone-100 cursor-pointer shrink-0"
                  title="編輯標題"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Move Bucket */}
          <div className="flex items-center gap-1 border border-stone-200 rounded-lg px-2 py-1 bg-stone-50">
            <FolderInput className="w-3.5 h-3.5 text-stone-500" />
            <select
              value={file.bucket}
              onChange={(e) => void onMoveBucket(e.target.value as ParaBucket)}
              className="text-xs bg-transparent text-stone-700 focus:outline-none cursor-pointer"
              title="移動至其他 PARA 分類"
            >
              {PARA_BUCKETS.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          {file.bucket !== 'archives' && (
            <button
              onClick={() => void onMoveBucket('archives')}
              className="p-1.5 border border-stone-200 rounded-lg text-stone-600 hover:bg-stone-100 cursor-pointer"
              title="一鍵移至封存區"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>
          )}

          {/* View Mode */}
          <div className="flex border border-stone-200 rounded-lg overflow-hidden">
            <button
              onClick={() => setViewMode('edit')}
              className={`p-1.5 cursor-pointer ${
                viewMode === 'edit'
                  ? 'bg-stone-900 text-white'
                  : 'bg-white text-stone-600 hover:bg-stone-50'
              }`}
              title="純編輯"
            >
              <PenLine className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewMode('split')}
              className={`p-1.5 cursor-pointer ${
                viewMode === 'split'
                  ? 'bg-stone-900 text-white'
                  : 'bg-white text-stone-600 hover:bg-stone-50'
              }`}
              title="雙欄"
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setViewMode('preview')}
              className={`p-1.5 cursor-pointer ${
                viewMode === 'preview'
                  ? 'bg-stone-900 text-white'
                  : 'bg-white text-stone-600 hover:bg-stone-50'
              }`}
              title="純預覽"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
          </div>

          {onOpenHistory && (
            <button
              type="button"
              onClick={onOpenHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-stone-200 rounded-lg text-xs font-medium bg-white text-stone-700 hover:bg-stone-50 cursor-pointer"
              title="查看 Google Drive 歷史版本並一鍵還原"
            >
              <History className="w-3.5 h-3.5 text-amber-700" />
              <span className="hidden sm:inline">歷史版本</span>
            </button>
          )}

          <button
            onClick={() => void onSave()}
            disabled={!isDirty || isSaving}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              isDirty
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-stone-100 text-stone-400'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? '儲存中...' : isDirty ? '儲存 (⌘S)' : '已同步'}
          </button>

          <button
            onClick={() => void onTrash()}
            className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
            title="移至雲端硬碟垃圾桶"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          </div>
        </div>

        <div className="max-h-[34vh] overflow-y-auto pr-0.5">
          <NoteMetaHeader
            file={file}
            meta={meta}
            allFiles={allFiles}
            metaMap={metaMap}
            onChangeMeta={onChangeMeta}
            onMoveBucket={onMoveBucket}
            onAttachToParent={onAttachToParent}
            onCreateChildNote={onCreateChildNote}
            onOpenFile={onOpenFile}
            onCreateProjectFromArea={onCreateProjectFromArea}
            onTogglePublicShare={onTogglePublicShare}
            onFinishAndExportObsidian={onFinishAndExportObsidian}
            onLockItem={onLockItem}
            onMarkItemUnlocked={onMarkItemUnlocked}
            onToggleBidirectionalLink={onToggleBidirectionalLink}
          />
        </div>
      </div>

      {/* Editor + Preview Area */}
      <div className="flex-1 flex min-h-0">
        {(viewMode === 'edit' || viewMode === 'split') && (
          <textarea
            value={body}
            onChange={(e) => onChangeBody(e.target.value)}
            placeholder="開始撰寫筆記（支援 Markdown 語法）..."
            className={`h-full resize-none p-6 text-sm leading-relaxed text-stone-800 focus:outline-none font-mono ${
              viewMode === 'split'
                ? 'w-1/2 border-r border-stone-200'
                : 'w-full'
            }`}
          />
        )}
        {(viewMode === 'preview' || viewMode === 'split') && (
          <div
            className={`h-full overflow-y-auto p-6 markdown-preview text-sm text-stone-800 ${
              viewMode === 'split' ? 'w-1/2 bg-stone-50/40' : 'w-full'
            }`}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {body || '*（空白筆記）*'}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}
