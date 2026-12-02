import { useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  FolderKanban,
  Globe,
  Plus,
  RotateCcw,
  Tag,
  X,
} from 'lucide-react';
import type { ParaBucket, ParaDriveFile, ParaNoteMeta } from '../types/para';
import { getDeadlineCountdown, stripFileExtension } from '../utils/paraHelpers';

interface NoteMetaHeaderProps {
  file: ParaDriveFile;
  meta: ParaNoteMeta;
  allFiles: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  onChangeMeta: (patch: Partial<ParaNoteMeta>) => void;
  onMoveBucket: (target: ParaBucket) => Promise<void>;
  onOpenFile: (file: ParaDriveFile) => void;
  onCreateProjectFromArea?: (areaName: string) => Promise<void>;
}

export function NoteMetaHeader({
  file,
  meta,
  allFiles,
  metaMap,
  onChangeMeta,
  onMoveBucket,
  onOpenFile,
  onCreateProjectFromArea,
}: NoteMetaHeaderProps) {
  const [tagInput, setTagInput] = useState('');

  const areaFiles = allFiles.filter((f) => f.bucket === 'areas');
  const areaNames = Array.from(
    new Set([
      ...areaFiles.map((f) => stripFileExtension(f.name)),
      ...(meta.area ? [meta.area] : []),
    ])
  );

  const currentTitle = stripFileExtension(file.name);
  const linkedProjects =
    file.bucket === 'areas'
      ? allFiles.filter(
          (f) =>
            f.bucket === 'projects' && metaMap[f.id]?.area === currentTitle
        )
      : [];

  const countdown = getDeadlineCountdown(meta.deadline);
  const tags = Array.isArray(meta.tags) ? meta.tags : [];

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const cleaned = tagInput.trim().replace(/^#/, '');
    if (!cleaned || tags.includes(cleaned)) {
      setTagInput('');
      return;
    }
    onChangeMeta({ tags: [...tags, cleaned] });
    setTagInput('');
  };

  const handleRemoveTag = (target: string) => {
    onChangeMeta({ tags: tags.filter((t) => t !== target) });
  };

  return (
    <div className="space-y-2 mt-2">
      {/* 收集箱一鍵分流條 (Triage Bar) */}
      {file.bucket === 'inbox' && (
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200/80 text-xs">
          <span className="font-semibold text-amber-900 mr-1">
            依行動性分流：
          </span>
          <button
            type="button"
            onClick={() => void onMoveBucket('projects')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-medium cursor-pointer"
          >
            轉為專案 <ArrowRight className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => void onMoveBucket('areas')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 cursor-pointer"
          >
            歸入領域
          </button>
          <button
            type="button"
            onClick={() => void onMoveBucket('resources')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 cursor-pointer"
          >
            存入資源
          </button>
          <button
            type="button"
            onClick={() => void onMoveBucket('archives')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:bg-stone-100 text-stone-500 cursor-pointer"
          >
            直接封存
          </button>
        </div>
      )}

      {/* 封存區一鍵喚醒條 */}
      {file.bucket === 'archives' && (
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-100 border border-stone-200 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-stone-700 mr-1">
            <RotateCcw className="w-3.5 h-3.5" />
            從冷儲存喚醒至：
          </span>
          <button
            type="button"
            onClick={() => void onMoveBucket('projects')}
            className="px-2 py-0.5 rounded bg-white border border-stone-300 hover:border-amber-500 text-stone-800 cursor-pointer"
          >
            1. 專案
          </button>
          <button
            type="button"
            onClick={() => void onMoveBucket('areas')}
            className="px-2 py-0.5 rounded bg-white border border-stone-300 hover:border-amber-500 text-stone-800 cursor-pointer"
          >
            2. 領域
          </button>
          <button
            type="button"
            onClick={() => void onMoveBucket('resources')}
            className="px-2 py-0.5 rounded bg-white border border-stone-300 hover:border-amber-500 text-stone-800 cursor-pointer"
          >
            3. 資源
          </button>
        </div>
      )}

      {/* 核心屬性列（死線、交付成果、隸屬領域、來源網址） */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-stone-500">
        {(file.bucket === 'projects' || meta.deadline) && (
          <label className="flex items-center gap-1">
            <span>死線:</span>
            <input
              type="date"
              value={meta.deadline ?? ''}
              onChange={(e) => onChangeMeta({ deadline: e.target.value })}
              className="border border-stone-200 rounded px-1.5 py-0.5 text-xs text-stone-700"
            />
            {countdown && (
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                  countdown.tone === 'overdue'
                    ? 'bg-red-100 text-red-700'
                    : countdown.tone === 'soon'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-stone-100 text-stone-600'
                }`}
              >
                {countdown.label}
              </span>
            )}
          </label>
        )}

        {file.bucket === 'projects' && (
          <label className="flex items-center gap-1">
            <span>交付成果:</span>
            <input
              type="text"
              value={meta.deliverable ?? ''}
              onChange={(e) => onChangeMeta({ deliverable: e.target.value })}
              placeholder="完成標準/產出..."
              className="border border-stone-200 rounded px-2 py-0.5 text-xs text-stone-700 w-36"
            />
          </label>
        )}

        {file.bucket !== 'areas' && (
          <label className="flex items-center gap-1">
            <span>隸屬領域:</span>
            <select
              value={meta.area ?? ''}
              onChange={(e) => onChangeMeta({ area: e.target.value })}
              className="border border-stone-200 rounded px-1.5 py-0.5 text-xs text-stone-700 bg-white max-w-[130px]"
            >
              <option value="">（未指定）</option>
              {areaNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="flex items-center gap-1">
          <Globe className="w-3.5 h-3.5 text-stone-400" />
          <input
            type="url"
            value={meta.sourceUrl ?? ''}
            onChange={(e) => onChangeMeta({ sourceUrl: e.target.value })}
            placeholder="來源網址 (https://...)"
            className="border border-stone-200 rounded px-2 py-0.5 text-xs text-stone-700 w-40"
          />
          {meta.sourceUrl && (
            <a
              href={meta.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="text-amber-700 hover:text-amber-800 p-0.5"
              title="開啟來源網頁"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* 標籤列 */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Tag className="w-3.5 h-3.5 text-stone-400" />
        {tags.map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[11px]"
          >
            #{t}
            <button
              type="button"
              onClick={() => handleRemoveTag(t)}
              className="text-stone-400 hover:text-red-600 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={handleAddTag}
          placeholder="+ 新增標籤 (Enter)"
          className="text-[11px] border border-dashed border-stone-300 rounded-full px-2 py-0.5 w-28 focus:outline-none focus:border-amber-600"
        />
      </div>

      {/* 領域專屬：顯示隸屬此領域的進行中專案 + 衍生新專案 */}
      {file.bucket === 'areas' && (
        <div className="px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700">
              <FolderKanban className="w-3.5 h-3.5 text-amber-700" />
              隸屬此領域的專案（{linkedProjects.length}）
              {meta.lastReviewedAt && (
                <span className="font-normal text-[11px] text-stone-400">
                  · 上次覆盤：{meta.lastReviewedAt}
                </span>
              )}
            </span>
            {onCreateProjectFromArea && (
              <button
                type="button"
                onClick={() => void onCreateProjectFromArea(currentTitle)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                從此領域衍生新專案
              </button>
            )}
          </div>
          {linkedProjects.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {linkedProjects.map((proj) => (
                <button
                  key={proj.id}
                  type="button"
                  onClick={() => onOpenFile(proj)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:border-amber-500 text-xs text-stone-700 cursor-pointer"
                >
                  {stripFileExtension(proj.name)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
