import { useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CornerDownRight,
  ExternalLink,
  Flag,
  FolderKanban,
  FolderOutput,
  FolderTree,
  GitBranch,
  Globe,
  KeyRound,
  Link2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ParaBucket,
  ParaDriveFile,
  ParaNoteMeta,
  ProjectMilestone,
  ProjectPriority,
  ProjectStatus,
} from '../types/para';
import {
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  getDeadlineCountdown,
  stripFileExtension,
} from '../utils/paraHelpers';
import { ProjectMemoCards } from './ProjectMemoCards';
import {
  pickObsidianVaultDirectory,
  supportsDirectoryPicker,
} from '../services/obsidianExport';
import {
  createItemLockCredentials,
  verifyItemLockPassword,
} from '../services/security';

interface NoteMetaHeaderProps {
  file: ParaDriveFile;
  meta: ParaNoteMeta;
  allFiles: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  onChangeMeta: (patch: Partial<ParaNoteMeta>) => void;
  onMoveBucket: (target: ParaBucket) => Promise<void>;
  onAttachToParent?: (
    targetBucket: ParaBucket,
    parentFileId: string
  ) => Promise<void>;
  onCreateChildNote?: (
    bucket: ParaBucket,
    parentFileId: string
  ) => Promise<void>;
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
    action: 'add' | 'remove'
  ) => Promise<void>;
}

export function NoteMetaHeader({
  file,
  meta,
  allFiles,
  metaMap,
  onChangeMeta,
  onMoveBucket,
  onAttachToParent,
  onCreateChildNote,
  onOpenFile,
  onCreateProjectFromArea,
  onTogglePublicShare,
  onFinishAndExportObsidian,
  onLockItem,
  onMarkItemUnlocked,
  onToggleBidirectionalLink,
}: NoteMetaHeaderProps) {
  const [tagInput, setTagInput] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editTagDraft, setEditTagDraft] = useState('');
  const [showMilestones, setShowMilestones] = useState(false);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [newMilestoneDate, setNewMilestoneDate] = useState('');
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
  const [editMilestoneTitle, setEditMilestoneTitle] = useState('');
  const [editMilestoneDate, setEditMilestoneDate] = useState('');
  const [triageTargetBucket, setTriageTargetBucket] =
    useState<ParaBucket>('projects');
  const [triageParentId, setTriageParentId] = useState('');
  const [isTogglingShare, setIsTogglingShare] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [isExportingObsidian, setIsExportingObsidian] = useState(false);
  const [exportObsidianProgress, setExportObsidianProgress] = useState('');
  const [lockMode, setLockMode] = useState<'idle' | 'set' | 'change' | 'remove'>(
    'idle'
  );
  const [lockOldPwd, setLockOldPwd] = useState('');
  const [lockNewPwd, setLockNewPwd] = useState('');
  const [lockConfirmPwd, setLockConfirmPwd] = useState('');
  const [lockError, setLockError] = useState('');
  const [isSavingLock, setIsSavingLock] = useState(false);
  const [biLinkTargetId, setBiLinkTargetId] = useState('');
  const [isUpdatingBiLink, setIsUpdatingBiLink] = useState(false);

  const shareUrl = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(file.id)}`;

  const handleCopyShareUrl = async () => {
    await navigator.clipboard.writeText(shareUrl);
    setCopiedShareLink(true);
    setTimeout(() => setCopiedShareLink(false), 2000);
  };

  const triageCandidates = (() => {
    const bucketItems = allFiles.filter(
      (f) => f.bucket === triageTargetBucket && f.id !== file.id
    );
    const parents = bucketItems.filter(
      (f) =>
        !metaMap[f.id]?.parentId ||
        !bucketItems.some((p) => p.id === metaMap[f.id]?.parentId)
    );
    const ordered: { id: string; label: string }[] = [];
    parents.forEach((p) => {
      ordered.push({ id: p.id, label: stripFileExtension(p.name) });
      bucketItems
        .filter((c) => metaMap[c.id]?.parentId === p.id)
        .forEach((c) => {
          ordered.push({ id: c.id, label: `↳ ${stripFileExtension(c.name)}` });
        });
    });
    return ordered;
  })();

  const parentFile = meta.parentId
    ? allFiles.find((f) => f.id === meta.parentId)
    : undefined;

  const childFiles = allFiles.filter(
    (f) => f.bucket === file.bucket && metaMap[f.id]?.parentId === file.id
  );

  const areaFiles = allFiles.filter((f) => f.bucket === 'areas');
  const otherProjects = allFiles.filter(
    (f) => f.bucket === 'projects' && f.id !== file.id
  );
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
  const milestones = Array.isArray(meta.milestones) ? meta.milestones : [];
  const dependsOn = Array.isArray(meta.dependsOn) ? meta.dependsOn : [];
  const progress = Math.max(0, Math.min(100, Number(meta.progress ?? 0)));

  const handleAddMilestone = () => {
    if (!newMilestoneTitle.trim() || !newMilestoneDate) return;
    const nextItem: ProjectMilestone = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: newMilestoneTitle.trim(),
      date: newMilestoneDate,
      done: false,
    };
    onChangeMeta({
      milestones: [...milestones, nextItem].sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
    });
    setNewMilestoneTitle('');
    setNewMilestoneDate('');
  };

  const handleToggleMilestone = (id: string) => {
    onChangeMeta({
      milestones: milestones.map((m) =>
        m.id === id ? { ...m, done: !m.done } : m
      ),
    });
  };

  const handleRemoveMilestone = (id: string) => {
    onChangeMeta({ milestones: milestones.filter((m) => m.id !== id) });
  };

  const handleStartEditMilestone = (m: ProjectMilestone) => {
    setEditingMilestoneId(m.id);
    setEditMilestoneTitle(m.title);
    setEditMilestoneDate(m.date);
  };

  const handleSaveEditMilestone = (id: string) => {
    if (!editMilestoneTitle.trim() || !editMilestoneDate) return;
    onChangeMeta({
      milestones: milestones
        .map((m) =>
          m.id === id
            ? { ...m, title: editMilestoneTitle.trim(), date: editMilestoneDate }
            : m
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    });
    setEditingMilestoneId(null);
  };

  const handleCommitEditTag = (oldTag: string) => {
    const nextTag = editTagDraft.trim().replace(/^#/, '');
    setEditingTag(null);
    if (!nextTag || nextTag === oldTag) return;
    const nextTags = Array.from(
      new Set(tags.map((t) => (t === oldTag ? nextTag : t)))
    );
    onChangeMeta({ tags: nextTags });
  };

  const handleToggleDependency = (projId: string) => {
    if (!projId) return;
    const next = dependsOn.includes(projId)
      ? dependsOn.filter((id) => id !== projId)
      : [...dependsOn, projId];
    onChangeMeta({ dependsOn: next });
  };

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
      {/* 備忘小卡片區（緊鄰專案標題下方） */}
      <ProjectMemoCards
        memos={Array.isArray(meta.memos) ? meta.memos : []}
        onChangeMemos={(nextMemos) => onChangeMeta({ memos: nextMemos })}
      />

      {/* 收集箱一鍵分流條 (Triage Bar) */}
      {file.bucket === 'inbox' && (
        <div className="px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200/80 text-xs space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-amber-900 mr-1">
              轉為頂層項目：
            </span>
            <button
              type="button"
              onClick={() => void onMoveBucket('projects')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-medium cursor-pointer"
            >
              獨立專案 <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => void onMoveBucket('areas')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 cursor-pointer"
            >
              獨立領域
            </button>
            <button
              type="button"
              onClick={() => void onMoveBucket('resources')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:bg-stone-100 text-stone-700 cursor-pointer"
            >
              獨立資源
            </button>
            <button
              type="button"
              onClick={() => void onMoveBucket('archives')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:bg-stone-100 text-stone-500 cursor-pointer"
            >
              直接封存
            </button>
          </div>
        </div>
      )}

      {/* 專案一鍵切換為獨立領域或獨立資源 */}
      {file.bucket === 'projects' && (
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-50 border border-stone-200/90 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-stone-700 mr-1">
            <ArrowRight className="w-3.5 h-3.5 text-amber-700" />
            切換專案分類為：
          </span>
          <button
            type="button"
            onClick={() => void onMoveBucket('areas')}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-white border border-stone-200 hover:border-amber-500 hover:bg-amber-50 text-stone-800 font-medium cursor-pointer"
          >
            2. 領域
          </button>
          <button
            type="button"
            onClick={() => void onMoveBucket('resources')}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-white border border-stone-200 hover:border-amber-500 hover:bg-amber-50 text-stone-800 font-medium cursor-pointer"
          >
            3. 資源
          </button>
        </div>
      )}

      {/* 跨分類 / 跨項目流動工具（將目前筆記或子事件轉移至任意專案、領域或資源底下） */}
      {onAttachToParent && childFiles.length === 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-50 border border-stone-200/90 text-xs">
          <span className="inline-flex items-center gap-1 font-medium text-stone-700">
            <FolderTree className="w-3.5 h-3.5 text-amber-700" />
            {file.bucket === 'inbox' ? '轉入既有項目：' : '流動至其他項目：'}
          </span>
          <select
            value={triageTargetBucket}
            onChange={(e) => {
              setTriageTargetBucket(e.target.value as ParaBucket);
              setTriageParentId('');
            }}
            className="px-2 py-0.5 bg-white border border-stone-200 rounded text-xs text-stone-700"
          >
            <option value="projects">1. 專案</option>
            <option value="areas">2. 領域</option>
            <option value="resources">3. 資源</option>
          </select>
          <select
            value={triageParentId}
            onChange={(e) => setTriageParentId(e.target.value)}
            className="px-2 py-0.5 bg-white border border-stone-200 rounded text-xs text-stone-700 max-w-[190px]"
          >
            <option value="">選擇目標主項目...</option>
            {triageCandidates
              .filter((cand) => cand.id !== meta.parentId)
              .map((cand) => (
                <option key={cand.id} value={cand.id}>
                  {cand.label}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!triageParentId}
            onClick={() => {
              if (!triageParentId) return;
              void onAttachToParent(triageTargetBucket, triageParentId).then(
                () => setTriageParentId('')
              );
            }}
            className="px-2.5 py-0.5 rounded bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-xs font-medium cursor-pointer"
          >
            {file.bucket === 'inbox' ? '轉換為子事件' : '移動至此項目'}
          </button>
        </div>
      )}

      {/* 分層麵包屑：若此文件為子事件，顯示所屬父層與「升級為獨立項目」按鈕 */}
      {parentFile && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-sky-50/80 border border-sky-200 text-xs">
          <div className="flex items-center gap-1.5 text-sky-900">
            <CornerDownRight className="w-3.5 h-3.5 text-sky-700" />
            <span>隸屬主項目：</span>
            <button
              type="button"
              onClick={() => onOpenFile(parentFile)}
              className="font-semibold underline hover:text-amber-800 cursor-pointer"
            >
              {stripFileExtension(parentFile.name)}
            </button>
          </div>
          <button
            type="button"
            onClick={() => onChangeMeta({ parentId: '' })}
            className="text-[11px] px-2 py-0.5 bg-white border border-sky-300 hover:bg-sky-100 text-sky-900 rounded cursor-pointer"
          >
            升為頂層獨立項目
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

      {/* 核心屬性列（狀態、優先級、起訖日、交付成果、隸屬領域、來源網址） */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-stone-500">
        {file.bucket === 'projects' && (
          <>
            <label className="flex items-center gap-1">
              <span>狀態:</span>
              <select
                value={meta.status ?? 'active'}
                onChange={(e) =>
                  onChangeMeta({ status: e.target.value as ProjectStatus })
                }
                className="border border-stone-200 rounded px-1.5 py-0.5 text-xs text-stone-700 bg-white"
              >
                {PROJECT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1">
              <span>優先級:</span>
              <select
                value={meta.priority ?? 'medium'}
                onChange={(e) =>
                  onChangeMeta({ priority: e.target.value as ProjectPriority })
                }
                className="border border-stone-200 rounded px-1.5 py-0.5 text-xs text-stone-700 bg-white"
              >
                {PROJECT_PRIORITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1">
              <span>起始:</span>
              <input
                type="date"
                value={meta.startDate ?? ''}
                onChange={(e) => onChangeMeta({ startDate: e.target.value })}
                className="border border-stone-200 rounded px-1.5 py-0.5 text-xs text-stone-700"
              />
            </label>
          </>
        )}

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
        {tags.map((t) =>
          editingTag === t ? (
            <input
              key={t}
              type="text"
              value={editTagDraft}
              onChange={(e) => setEditTagDraft(e.target.value)}
              onBlur={() => handleCommitEditTag(t)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCommitEditTag(t);
                if (e.key === 'Escape') setEditingTag(null);
              }}
              autoFocus
              className="text-[11px] border border-amber-500 rounded-full px-2 py-0.5 w-24 focus:outline-none"
            />
          ) : (
            <span
              key={t}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 text-[11px]"
            >
              <button
                type="button"
                onClick={() => {
                  setEditingTag(t);
                  setEditTagDraft(t);
                }}
                className="hover:text-amber-800 cursor-pointer"
                title="點擊編輯標籤"
              >
                #{t}
              </button>
              <button
                type="button"
                onClick={() => handleRemoveTag(t)}
                className="text-stone-400 hover:text-red-600 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )
        )}
        <input
          type="text"
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={handleAddTag}
          placeholder="+ 新增標籤 (Enter)"
          className="text-[11px] border border-dashed border-stone-300 rounded-full px-2 py-0.5 w-28 focus:outline-none focus:border-amber-600"
        />
      </div>

      {/* 專案進度條、前置相依與里程碑管理 */}
      {file.bucket === 'projects' && (
        <div className="px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <span className="text-stone-600 font-medium shrink-0">
                進度 {progress}%
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                disabled={Boolean(meta.autoProgress)}
                value={progress}
                onChange={(e) =>
                  onChangeMeta({ progress: Number(e.target.value) })
                }
                className="flex-1 accent-amber-600 cursor-pointer disabled:opacity-50"
              />
              <label
                className="inline-flex items-center gap-1 text-[11px] text-stone-500 shrink-0 cursor-pointer"
                title="開啟後將自動依右側綁定的 Google Tasks 完成比例計算進度"
              >
                <input
                  type="checkbox"
                  checked={Boolean(meta.autoProgress)}
                  onChange={(e) =>
                    onChangeMeta({ autoProgress: e.target.checked })
                  }
                  className="rounded border-stone-300"
                />
                連動任務進度
              </label>
            </div>

            {otherProjects.length > 0 && (
              <div className="flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5 text-stone-400" />
                <select
                  value=""
                  onChange={(e) => handleToggleDependency(e.target.value)}
                  className="border border-stone-200 rounded px-1.5 py-0.5 text-[11px] bg-white text-stone-700 max-w-[150px]"
                >
                  <option value="">+ 設定前置相依專案</option>
                  {otherProjects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {dependsOn.includes(proj.id) ? '✓ ' : ''}
                      {stripFileExtension(proj.name)}
                    </option>
                  ))}
                </select>
                {dependsOn.map((depId) => {
                  const dep = allFiles.find((f) => f.id === depId);
                  if (!dep) return null;
                  return (
                    <span
                      key={depId}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-900"
                    >
                      等：{stripFileExtension(dep.name)}
                      <button
                        type="button"
                        onClick={() => handleToggleDependency(depId)}
                        className="hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* 里程碑摺疊區 */}
          <div>
            <button
              type="button"
              onClick={() => setShowMilestones((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-700 hover:text-amber-800 cursor-pointer"
            >
              {showMilestones ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <Flag className="w-3 h-3 text-amber-700" />
              專案里程碑（{milestones.filter((m) => m.done).length}/
              {milestones.length}）
            </button>

            {showMilestones && (
              <div className="mt-2 space-y-1.5 pl-1">
                {milestones.map((m) =>
                  editingMilestoneId === m.id ? (
                    <div
                      key={m.id}
                      className="flex items-center gap-1.5 bg-amber-50/70 border border-amber-200 rounded px-2 py-1"
                    >
                      <input
                        type="text"
                        value={editMilestoneTitle}
                        onChange={(e) => setEditMilestoneTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEditMilestone(m.id);
                          if (e.key === 'Escape') setEditingMilestoneId(null);
                        }}
                        autoFocus
                        className="flex-1 px-2 py-0.5 text-[11px] bg-white border border-stone-200 rounded focus:outline-none focus:border-amber-600"
                      />
                      <input
                        type="date"
                        value={editMilestoneDate}
                        onChange={(e) => setEditMilestoneDate(e.target.value)}
                        className="px-1.5 py-0.5 text-[11px] bg-white border border-stone-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveEditMilestone(m.id)}
                        className="p-1 bg-stone-900 text-white rounded cursor-pointer"
                        title="儲存修改"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMilestoneId(null)}
                        className="p-1 text-stone-400 hover:text-stone-700 rounded cursor-pointer"
                        title="取消"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 bg-white border border-stone-200 rounded px-2 py-1"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleMilestone(m.id)}
                        className="flex items-center gap-1.5 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        {m.done ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        )}
                        <span
                          className={`truncate ${
                            m.done
                              ? 'line-through text-stone-400'
                              : 'text-stone-800'
                          }`}
                        >
                          {m.title}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] text-stone-400">
                          {m.date}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleStartEditMilestone(m)}
                          className="text-stone-400 hover:text-amber-700 cursor-pointer"
                          title="編輯里程碑"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveMilestone(m.id)}
                          className="text-stone-400 hover:text-red-600 cursor-pointer"
                          title="刪除里程碑"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newMilestoneTitle}
                    onChange={(e) => setNewMilestoneTitle(e.target.value)}
                    placeholder="新增里程碑名稱..."
                    className="flex-1 px-2 py-1 text-[11px] bg-white border border-stone-200 rounded focus:outline-none focus:border-amber-600"
                  />
                  <input
                    type="date"
                    value={newMilestoneDate}
                    onChange={(e) => setNewMilestoneDate(e.target.value)}
                    className="px-1.5 py-1 text-[11px] bg-white border border-stone-200 rounded"
                  />
                  <button
                    type="button"
                    onClick={handleAddMilestone}
                    disabled={!newMilestoneTitle.trim() || !newMilestoneDate}
                    className="px-2 py-1 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-[11px] rounded cursor-pointer"
                  >
                    新增
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 專案對外唯讀分享控制 */}
      {file.bucket === 'projects' && onTogglePublicShare && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
            meta.isPublicShared
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-stone-50 border-stone-200 text-stone-700'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {meta.isPublicShared ? (
              <Globe className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            )}
            <span className="font-medium">
              {meta.isPublicShared
                ? '已開放外部唯讀檢視'
                : '僅限本人存取（未對外開放）'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {meta.isPublicShared && (
              <button
                type="button"
                onClick={() => void handleCopyShareUrl()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-medium cursor-pointer"
              >
                <Share2 className="w-3 h-3" />
                {copiedShareLink ? '已複製連結！' : '複製唯讀連結'}
              </button>
            )}
            <button
              type="button"
              disabled={isTogglingShare}
              onClick={async () => {
                setIsTogglingShare(true);
                try {
                  await onTogglePublicShare(!meta.isPublicShared);
                } finally {
                  setIsTogglingShare(false);
                }
              }}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer disabled:opacity-50 ${
                meta.isPublicShared
                  ? 'bg-white border border-stone-300 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-stone-700'
                  : 'bg-stone-900 hover:bg-stone-800 text-white'
              }`}
            >
              {isTogglingShare
                ? '處理中...'
                : meta.isPublicShared
                ? '關閉分享'
                : '開放唯讀分享'}
            </button>
          </div>
        </div>
      )}

      {/* 項目進入密碼保護（專案 / 領域 / 資源皆可設定） */}
      {(file.bucket === 'projects' ||
        file.bucket === 'areas' ||
        file.bucket === 'resources') && (
        <div
          className={`px-3 py-2 rounded-lg border text-xs space-y-2 ${
            meta.lockPasswordHash
              ? 'bg-amber-50/70 border-amber-200 text-amber-950'
              : 'bg-stone-50 border-stone-200 text-stone-700'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {meta.lockPasswordHash ? (
                <ShieldCheck className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              ) : (
                <KeyRound className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              )}
              <span className="font-medium">
                {meta.lockPasswordHash
                  ? '已啟用項目進入密碼保護'
                  : '未設定進入密碼（開放直接閱讀）'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {meta.lockPasswordHash ? (
                <>
                  {onLockItem && (
                    <button
                      type="button"
                      onClick={onLockItem}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-medium cursor-pointer"
                    >
                      <Lock className="w-3 h-3" />
                      立即上鎖
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setLockMode(lockMode === 'change' ? 'idle' : 'change');
                      setLockOldPwd('');
                      setLockNewPwd('');
                      setLockConfirmPwd('');
                      setLockError('');
                    }}
                    className="px-2 py-1 rounded bg-white border border-stone-300 hover:bg-stone-100 text-stone-700 cursor-pointer"
                  >
                    變更密碼
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLockMode(lockMode === 'remove' ? 'idle' : 'remove');
                      setLockOldPwd('');
                      setLockError('');
                    }}
                    className="px-2 py-1 rounded bg-white border border-stone-300 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-stone-700 cursor-pointer"
                  >
                    移除密碼
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setLockMode(lockMode === 'set' ? 'idle' : 'set');
                    setLockNewPwd('');
                    setLockConfirmPwd('');
                    setLockError('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-stone-900 hover:bg-stone-800 text-white font-medium cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" />
                  設定進入密碼
                </button>
              )}
            </div>
          </div>

          {lockMode !== 'idle' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setLockError('');
                setIsSavingLock(true);
                try {
                  if (lockMode === 'change' || lockMode === 'remove') {
                    const ok = await verifyItemLockPassword(
                      lockOldPwd,
                      meta.lockPasswordHash || '',
                      meta.lockPasswordSalt || ''
                    );
                    if (!ok) {
                      setLockError('目前密碼不正確');
                      return;
                    }
                  }
                  if (lockMode === 'remove') {
                    onChangeMeta({
                      lockPasswordHash: undefined,
                      lockPasswordSalt: undefined,
                    });
                    setLockMode('idle');
                    return;
                  }
                  if (lockNewPwd.trim().length < 4) {
                    setLockError('新密碼長度至少需 4 個字元');
                    return;
                  }
                  if (lockNewPwd !== lockConfirmPwd) {
                    setLockError('兩次輸入的新密碼不一致');
                    return;
                  }
                  const creds = await createItemLockCredentials(lockNewPwd);
                  onChangeMeta(creds);
                  onMarkItemUnlocked?.();
                  setLockMode('idle');
                  setLockOldPwd('');
                  setLockNewPwd('');
                  setLockConfirmPwd('');
                } finally {
                  setIsSavingLock(false);
                }
              }}
              className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-black/10"
            >
              {(lockMode === 'change' || lockMode === 'remove') && (
                <input
                  type="password"
                  value={lockOldPwd}
                  onChange={(e) => setLockOldPwd(e.target.value)}
                  placeholder="輸入目前密碼"
                  autoFocus
                  className="px-2 py-1 bg-white border border-stone-300 rounded text-xs w-36 focus:outline-none focus:border-amber-600"
                />
              )}
              {(lockMode === 'set' || lockMode === 'change') && (
                <>
                  <input
                    type="password"
                    value={lockNewPwd}
                    onChange={(e) => setLockNewPwd(e.target.value)}
                    placeholder="設定新密碼（至少 4 碼）"
                    autoFocus={lockMode === 'set'}
                    className="px-2 py-1 bg-white border border-stone-300 rounded text-xs w-40 focus:outline-none focus:border-amber-600"
                  />
                  <input
                    type="password"
                    value={lockConfirmPwd}
                    onChange={(e) => setLockConfirmPwd(e.target.value)}
                    placeholder="再次確認密碼"
                    className="px-2 py-1 bg-white border border-stone-300 rounded text-xs w-36 focus:outline-none focus:border-amber-600"
                  />
                </>
              )}
              <button
                type="submit"
                disabled={isSavingLock}
                className="px-2.5 py-1 rounded bg-stone-900 hover:bg-stone-800 text-white font-medium cursor-pointer disabled:opacity-50"
              >
                {isSavingLock
                  ? '處理中...'
                  : lockMode === 'remove'
                  ? '確認移除'
                  : '確認儲存'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLockMode('idle');
                  setLockError('');
                }}
                className="px-2 py-1 text-stone-500 hover:text-stone-800 cursor-pointer"
              >
                取消
              </button>
              {lockError && (
                <span className="text-[11px] text-red-600 font-medium w-full">
                  {lockError}
                </span>
              )}
            </form>
          )}
        </div>
      )}

      {/* 專案結束匯出至 Obsidian（含圖片/附件打包與自動封存） */}
      {file.bucket === 'projects' && !meta.parentId && onFinishAndExportObsidian && (
        <div className="px-3 py-2 rounded-lg border border-purple-200 bg-purple-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 font-medium text-purple-950">
              <FolderOutput className="w-3.5 h-3.5 text-purple-700 shrink-0" />
              <span>結案匯出至 Obsidian（含筆記、備忘、任務、圖片與檔案）並自動封存</span>
            </div>
            {exportObsidianProgress && (
              <p className="text-[11px] text-purple-700 mt-0.5 truncate">
                {exportObsidianProgress}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {supportsDirectoryPicker() && (
              <button
                type="button"
                disabled={isExportingObsidian}
                onClick={async () => {
                  try {
                    const dir = await pickObsidianVaultDirectory();
                    setExportObsidianProgress(`已綁定 Vault：${dir.name}`);
                  } catch {
                    // user cancelled
                  }
                }}
                className="px-2 py-1 rounded border border-purple-200 bg-white hover:bg-purple-100 text-purple-900 text-[11px] cursor-pointer disabled:opacity-50"
                title="選取或更換本機 Obsidian Vault 資料夾"
              >
                指定 Vault
              </button>
            )}
            <button
              type="button"
              disabled={isExportingObsidian}
              onClick={async () => {
                if (
                  !window.confirm(
                    '確定將此專案（含子事件、圖片與上傳檔案）打包匯出至 Obsidian，並將雲端專案一併標記完成與封存嗎？'
                  )
                ) {
                  return;
                }
                setIsExportingObsidian(true);
                setExportObsidianProgress('準備打包專案資料...');
                try {
                  await onFinishAndExportObsidian((msg) =>
                    setExportObsidianProgress(msg)
                  );
                } finally {
                  setIsExportingObsidian(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-purple-700 hover:bg-purple-800 text-white font-medium cursor-pointer disabled:opacity-50"
            >
              <FolderOutput className="w-3.5 h-3.5" />
              {isExportingObsidian ? '打包匯出中...' : '專案結束匯出'}
            </button>
          </div>
        </div>
      )}

      {/* 主項目專屬：底下子事件列表與新增子事件 */}
      {(file.bucket === 'projects' ||
        file.bucket === 'areas' ||
        file.bucket === 'resources') &&
        !meta.parentId && (
          <div className="px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700">
                <FolderTree className="w-3.5 h-3.5 text-amber-700" />
                底下子事件（{childFiles.length}）
              </span>
              {onCreateChildNote && (
                <button
                  type="button"
                  onClick={() => void onCreateChildNote(file.bucket, file.id)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  新增子事件
                </button>
              )}
            </div>
            {childFiles.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {childFiles.map((cf) => (
                  <button
                    key={cf.id}
                    type="button"
                    onClick={() => onOpenFile(cf)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-stone-200 hover:border-amber-500 text-xs text-stone-700 cursor-pointer"
                  >
                    <CornerDownRight className="w-3 h-3 text-stone-400" />
                    {stripFileExtension(cf.name)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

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

      {/* 跨分類雙向連結（專案 / 領域 / 資源 / 封存皆可互連） */}
      {(() => {
        const directIds = Array.isArray(meta.linkedNoteIds)
          ? meta.linkedNoteIds
          : [];
        const backlinkIds = allFiles
          .filter(
            (f) =>
              f.id !== file.id &&
              Array.isArray(metaMap[f.id]?.linkedNoteIds) &&
              metaMap[f.id].linkedNoteIds!.includes(file.id)
          )
          .map((f) => f.id);
        const allLinkedIds = Array.from(new Set([...directIds, ...backlinkIds]));
        const linkedItems = allLinkedIds
          .map((id) => allFiles.find((f) => f.id === id))
          .filter((f): f is ParaDriveFile => Boolean(f));
        const linkedSet = new Set(allLinkedIds);

        const bucketBadge = (b: ParaBucket) =>
          b === 'projects'
            ? '專案'
            : b === 'areas'
            ? '領域'
            : b === 'resources'
            ? '資源'
            : b === 'archives'
            ? '封存'
            : '收集箱';

        const linkableGroups: { bucket: ParaBucket; label: string; items: ParaDriveFile[] }[] = (
          [
            { bucket: 'projects', label: '1. 專案' },
            { bucket: 'areas', label: '2. 領域' },
            { bucket: 'resources', label: '3. 資源' },
            { bucket: 'archives', label: '4. 封存' },
          ] as const
        ).map((g) => ({
          bucket: g.bucket,
          label: g.label,
          items: allFiles.filter(
            (f) =>
              f.bucket === g.bucket &&
              f.id !== file.id &&
              !linkedSet.has(f.id)
          ),
        }));

        return (
          <div className="px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-stone-700">
                <Link2 className="w-3.5 h-3.5 text-amber-700" />
                雙向關聯（{linkedItems.length}）
              </span>

              {onToggleBidirectionalLink && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={biLinkTargetId}
                    onChange={(e) => setBiLinkTargetId(e.target.value)}
                    className="px-2 py-1 text-[11px] bg-white border border-stone-200 rounded max-w-[200px] focus:outline-none focus:border-amber-600"
                  >
                    <option value="">選擇關聯 專案 / 領域 / 資源 / 封存...</option>
                    {linkableGroups.map(
                      (g) =>
                        g.items.length > 0 && (
                          <optgroup key={g.bucket} label={g.label}>
                            {g.items.map((cand) => (
                              <option key={cand.id} value={cand.id}>
                                [{bucketBadge(cand.bucket)}] {stripFileExtension(cand.name)}
                              </option>
                            ))}
                          </optgroup>
                        )
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={!biLinkTargetId || isUpdatingBiLink}
                    onClick={async () => {
                      if (!biLinkTargetId) return;
                      setIsUpdatingBiLink(true);
                      try {
                        await onToggleBidirectionalLink(biLinkTargetId, 'add');
                        setBiLinkTargetId('');
                      } finally {
                        setIsUpdatingBiLink(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-[11px] font-medium cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {isUpdatingBiLink ? '連結中...' : '雙向連結'}
                  </button>
                </div>
              )}
            </div>

            {linkedItems.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {linkedItems.map((item) => (
                  <div
                    key={item.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-stone-200 hover:border-amber-500 text-xs text-stone-700"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFile(item)}
                      className="inline-flex items-center gap-1 hover:text-amber-900 cursor-pointer"
                      title={`點擊開啟「${stripFileExtension(item.name)}」`}
                    >
                      <span
                        className={`text-[10px] font-semibold px-1 rounded ${
                          item.bucket === 'archives'
                            ? 'bg-stone-100 text-stone-500'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {bucketBadge(item.bucket)}
                      </span>
                      <span>{stripFileExtension(item.name)}</span>
                    </button>
                    {onToggleBidirectionalLink && (
                      <button
                        type="button"
                        disabled={isUpdatingBiLink}
                        onClick={() =>
                          void onToggleBidirectionalLink(item.id, 'remove')
                        }
                        className="text-stone-400 hover:text-red-600 ml-0.5 cursor-pointer"
                        title="解除雙向連結"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
