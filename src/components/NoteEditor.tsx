import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Archive,
  Columns2,
  Eye,
  ExternalLink,
  FolderInput,
  PenLine,
  Save,
  Trash2,
} from 'lucide-react';
import {
  PARA_BUCKETS,
  type ParaBucket,
  type ParaDriveFile,
  type ParaNoteMeta,
} from '../types/para';

interface NoteEditorProps {
  file: ParaDriveFile | null;
  meta: ParaNoteMeta;
  body: string;
  isDirty: boolean;
  isSaving: boolean;
  onChangeBody: (next: string) => void;
  onChangeMeta: (patch: Partial<ParaNoteMeta>) => void;
  onSave: () => Promise<void>;
  onMoveBucket: (target: ParaBucket) => Promise<void>;
  onTrash: () => Promise<void>;
}

type ViewMode = 'edit' | 'split' | 'preview';

export function NoteEditor({
  file,
  meta,
  body,
  isDirty,
  isSaving,
  onChangeBody,
  onChangeMeta,
  onSave,
  onMoveBucket,
  onTrash,
}: NoteEditorProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('split');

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
            此檔案為 Google Drive 原生格式或二進位附件（{file.mimeType}）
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
                在 Google Drive 開啟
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
      <div className="px-5 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold text-stone-900 truncate">
            {file.name.replace(/\.md$/i, '')}
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-stone-500">
            <label className="flex items-center gap-1">
              <span>死線:</span>
              <input
                type="date"
                value={meta.deadline ?? ''}
                onChange={(e) => onChangeMeta({ deadline: e.target.value })}
                className="border border-stone-200 rounded px-1.5 py-0.5 text-xs text-stone-700"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>領域:</span>
              <input
                type="text"
                value={meta.area ?? ''}
                onChange={(e) => onChangeMeta({ area: e.target.value })}
                placeholder="例如：職涯 / 健康"
                className="border border-stone-200 rounded px-2 py-0.5 text-xs text-stone-700 w-28"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
              title="一鍵封存至 Archives"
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
            title="移至 Google Drive 垃圾桶"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Editor + Preview Area */}
      <div className="flex-1 flex min-h-0">
        {(viewMode === 'edit' || viewMode === 'split') && (
          <textarea
            value={body}
            onChange={(e) => onChangeBody(e.target.value)}
            placeholder="開始撰寫 Markdown 筆記..."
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
