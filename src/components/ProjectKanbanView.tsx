import { useState } from 'react';
import { Archive, GitBranch, Plus } from 'lucide-react';
import type {
  ParaDriveFile,
  ParaNoteMeta,
  ProjectStatus,
} from '../types/para';
import {
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  getDeadlineCountdown,
  stripFileExtension,
} from '../utils/paraHelpers';

interface ProjectKanbanViewProps {
  projects: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  onOpenProject: (file: ParaDriveFile) => void;
  onUpdateProjectMeta: (
    file: ParaDriveFile,
    patch: Partial<ParaNoteMeta>
  ) => Promise<void>;
  onArchiveProject: (file: ParaDriveFile) => Promise<void>;
  onCreateProject: () => Promise<void>;
}

export function ProjectKanbanView({
  projects,
  metaMap,
  onOpenProject,
  onUpdateProjectMeta,
  onArchiveProject,
  onCreateProject,
}: ProjectKanbanViewProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<ProjectStatus | null>(null);

  const handleDropToColumn = async (targetStatus: ProjectStatus) => {
    setDragOverCol(null);
    if (!draggingId) return;
    const file = projects.find((p) => p.id === draggingId);
    setDraggingId(null);
    if (!file) return;
    const currentStatus = metaMap[file.id]?.status ?? 'active';
    if (currentStatus === targetStatus) return;
    await onUpdateProjectMeta(file, { status: targetStatus });
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-stone-100/60">
      <div className="px-4 py-2.5 border-b border-stone-200 bg-white flex items-center justify-between">
        <span className="text-xs font-semibold text-stone-700">
          專案看板（拖曳卡片即可切換專案狀態）
        </span>
        <button
          type="button"
          onClick={() => void onCreateProject()}
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium rounded-md cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          新增專案
        </button>
      </div>

      <div className="flex-1 overflow-x-auto p-4 flex gap-3.5 items-start">
        {PROJECT_STATUS_OPTIONS.map((col) => {
          const colProjects = projects.filter(
            (p) => (metaMap[p.id]?.status ?? 'active') === col.value
          );
          const isOver = dragOverCol === col.value;

          return (
            <div
              key={col.value}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverCol(col.value);
              }}
              onDragLeave={() => setDragOverCol(null)}
              onDrop={(e) => {
                e.preventDefault();
                void handleDropToColumn(col.value);
              }}
              className={`w-64 shrink-0 rounded-xl border p-2.5 flex flex-col max-h-full transition-colors ${
                isOver
                  ? 'bg-amber-50/80 border-amber-400'
                  : 'bg-stone-50 border-stone-200'
              }`}
            >
              <div className="flex items-center justify-between px-1 pb-2 mb-2 border-b border-stone-200/80">
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${col.badgeClass}`}
                >
                  {col.label}
                </span>
                <span className="text-[11px] text-stone-400 font-medium">
                  {colProjects.length}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                {colProjects.length === 0 ? (
                  <div className="py-6 text-center text-[11px] text-stone-400 border border-dashed border-stone-200 rounded-lg">
                    拖曳專案至此欄
                  </div>
                ) : (
                  colProjects.map((proj) => {
                    const m = metaMap[proj.id] ?? {};
                    const priOpt =
                      PROJECT_PRIORITY_OPTIONS.find(
                        (p) => p.value === (m.priority ?? 'medium')
                      ) ?? PROJECT_PRIORITY_OPTIONS[1];
                    const countdown = getDeadlineCountdown(m.deadline);
                    const progress = Math.max(
                      0,
                      Math.min(100, Number(m.progress ?? 0))
                    );
                    const depCount = (m.dependsOn ?? []).length;

                    return (
                      <div
                        key={proj.id}
                        draggable
                        onDragStart={() => setDraggingId(proj.id)}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverCol(null);
                        }}
                        onClick={() => onOpenProject(proj)}
                        className="bg-white border border-stone-200 hover:border-amber-500 rounded-lg p-3 shadow-2xs cursor-pointer space-y-2"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="text-xs font-semibold text-stone-900 leading-snug">
                            {stripFileExtension(proj.name)}
                          </div>
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded shrink-0 font-medium ${priOpt.badgeClass}`}
                          >
                            {priOpt.value === 'high'
                              ? 'P0'
                              : priOpt.value === 'medium'
                              ? 'P1'
                              : 'P2'}
                          </span>
                        </div>

                        {m.deliverable && (
                          <div className="text-[11px] text-stone-500 line-clamp-2">
                            交付：{m.deliverable}
                          </div>
                        )}

                        {/* Progress Bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] text-stone-400">
                            <span>進度</span>
                            <span>{progress}%</span>
                          </div>
                          <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${progress}%` }}
                              className="h-full bg-amber-500 rounded-full transition-all"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-1 pt-1 text-[10px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {m.area && (
                              <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 truncate max-w-[90px]">
                                {m.area}
                              </span>
                            )}
                            {depCount > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5 text-amber-700"
                                title={`相依 ${depCount} 個前置專案`}
                              >
                                <GitBranch className="w-3 h-3" />
                                {depCount}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {countdown && (
                              <span
                                className={`px-1.5 py-0.5 rounded-full font-medium ${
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
                            {col.value === 'done' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onArchiveProject(proj);
                                }}
                                className="p-1 text-stone-400 hover:text-amber-700 rounded hover:bg-amber-50 cursor-pointer"
                                title="專案已完成，移至封存區"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
