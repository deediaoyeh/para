import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Crosshair,
  Flag,
  GitBranch,
  ListTodo,
  Plus,
} from 'lucide-react';
import type {
  GoogleTaskItem,
  ParaDriveFile,
  ParaNoteMeta,
  ProjectMilestone,
} from '../types/para';
import { stripFileExtension } from '../utils/paraHelpers';

interface SingleProjectGanttProps {
  file: ParaDriveFile;
  meta: ParaNoteMeta;
  tasks: GoogleTaskItem[];
  onUpdateMeta: (patch: Partial<ParaNoteMeta>) => Promise<void>;
  onUpdateTaskDue: (taskId: string, nextDueDate: string) => Promise<void>;
  onToggleTask: (task: GoogleTaskItem) => Promise<void>;
  onBindTaskList?: () => void;
}

type ScaleMode = 'day' | 'week';

const SCALE_PX: Record<ScaleMode, number> = {
  day: 32,
  week: 16,
};

const ROW_HEIGHT = 42;
const SUB_HEADER_HEIGHT = 27;

function parseDate(str?: string): Date | null {
  if (!str) return null;
  const normalized = str.slice(0, 10);
  const d = new Date(`${normalized}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

function diffDays(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
}

interface DragInfo {
  targetType: 'project' | 'task';
  taskId?: string;
  mode: 'move' | 'start' | 'end';
  originX: number;
  origStart: Date;
  origEnd: Date;
  deltaDays: number;
}

interface LinkDragInfo {
  fromTaskId: string;
  fromX: number;
  fromY: number;
  currX: number;
  currY: number;
  hoverTargetTaskId: string | null;
}

export function SingleProjectGantt({
  file,
  meta,
  tasks,
  onUpdateMeta,
  onUpdateTaskDue,
  onToggleTask,
}: SingleProjectGanttProps) {
  const [scale, setScale] = useState<ScaleMode>('day');
  const [dragInfo, setDragInfo] = useState<DragInfo | null>(null);
  const [linkDrag, setLinkDrag] = useState<LinkDragInfo | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridBodyRef = useRef<HTMLDivElement>(null);

  const pxPerDay = SCALE_PX[scale];
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayStr = formatDate(today);

  const milestones = Array.isArray(meta.milestones) ? meta.milestones : [];
  const taskSchedules = meta.taskSchedules ?? {};
  const projectProgress = Math.max(
    0,
    Math.min(100, Number(meta.progress ?? 0))
  );

  // 計算時間軸涵蓋範圍（專案起訖、里程碑、所有任務到期日、今日）
  const { timelineStart, totalDays } = useMemo(() => {
    let minDate = addDays(today, -7);
    let maxDate = addDays(today, 30);

    const checkDate = (d: Date | null) => {
      if (!d) return;
      if (d < minDate) minDate = addDays(d, -5);
      if (d > maxDate) maxDate = addDays(d, 10);
    };

    checkDate(parseDate(meta.startDate));
    checkDate(parseDate(meta.deadline));
    milestones.forEach((ms) => checkDate(parseDate(ms.date)));
    tasks.forEach((t) => {
      checkDate(parseDate(taskSchedules[t.id]?.startDate));
      checkDate(parseDate(t.due));
    });

    const days = Math.max(35, diffDays(maxDate, minDate) + 1);
    return { timelineStart: minDate, totalDays: days };
  }, [meta.startDate, meta.deadline, milestones, tasks, taskSchedules, today]);

  const timelineWidth = totalDays * pxPerDay;
  const todayOffsetPx = diffDays(today, timelineStart) * pxPerDay;

  const dayTicks = useMemo(() => {
    const arr: { date: Date; label: string; isMonthStart: boolean; isWeekend: boolean }[] = [];
    for (let i = 0; i < totalDays; i++) {
      const d = addDays(timelineStart, i);
      const dow = d.getDay();
      arr.push({
        date: d,
        label:
          scale === 'day'
            ? `${d.getDate()}`
            : dow === 1
            ? `${d.getMonth() + 1}/${d.getDate()}`
            : '',
        isMonthStart: d.getDate() === 1,
        isWeekend: dow === 0 || dow === 6,
      });
    }
    return arr;
  }, [timelineStart, totalDays, scale]);

  const scrollToToday = () => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTo({
      left: Math.max(0, todayOffsetPx - 140),
      behavior: 'smooth',
    });
  };

  useEffect(() => {
    scrollToToday();
  }, [file.id, scale]);

  // 處理專案條與任務條的指標拖曳
  useEffect(() => {
    if (!dragInfo) return;

    const onMove = (e: MouseEvent) => {
      const deltaDays = Math.round((e.clientX - dragInfo.originX) / pxPerDay);
      setDragInfo((prev) => (prev ? { ...prev, deltaDays } : null));
    };

    const onUp = () => {
      const { targetType, taskId, mode, origStart, origEnd, deltaDays } =
        dragInfo;
      setDragInfo(null);
      if (deltaDays === 0) return;

      let nextStart = origStart;
      let nextEnd = origEnd;
      if (mode === 'move') {
        nextStart = addDays(origStart, deltaDays);
        nextEnd = addDays(origEnd, deltaDays);
      } else if (mode === 'start') {
        const cand = addDays(origStart, deltaDays);
        nextStart = cand <= origEnd ? cand : origEnd;
      } else if (mode === 'end') {
        const cand = addDays(origEnd, deltaDays);
        nextEnd = cand >= origStart ? cand : origStart;
      }

      if (targetType === 'project') {
        void onUpdateMeta({
          startDate: formatDate(nextStart),
          deadline: formatDate(nextEnd),
        });
      } else if (targetType === 'task' && taskId) {
        const nextSchedules = {
          ...taskSchedules,
          [taskId]: {
            ...taskSchedules[taskId],
            startDate: formatDate(nextStart),
          },
        };
        void onUpdateMeta({ taskSchedules: nextSchedules });
        if (formatDate(nextEnd) !== formatDate(origEnd)) {
          void onUpdateTaskDue(taskId, formatDate(nextEnd));
        }
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragInfo, pxPerDay, taskSchedules, onUpdateMeta, onUpdateTaskDue]);

  // 檢查是否會形成循環依賴 (若 targetId 已經直接或間接依賴于 candidateDepId，則不可再讓 candidateDepId 依賴 targetId)
  const wouldCreateCycle = (
    targetTaskId: string,
    newPredecessorId: string
  ): boolean => {
    if (targetTaskId === newPredecessorId) return true;
    const visited = new Set<string>();
    const stack = [newPredecessorId];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      if (curr === targetTaskId) return true;
      if (visited.has(curr)) continue;
      visited.add(curr);
      const preds = taskSchedules[curr]?.dependsOn ?? [];
      preds.forEach((p) => stack.push(p));
    }
    return false;
  };

  const handleAddDependency = (
    targetTaskId: string,
    predecessorTaskId: string
  ) => {
    if (wouldCreateCycle(targetTaskId, predecessorTaskId)) return;
    const prevDeps = taskSchedules[targetTaskId]?.dependsOn ?? [];
    if (prevDeps.includes(predecessorTaskId)) return;
    void onUpdateMeta({
      taskSchedules: {
        ...taskSchedules,
        [targetTaskId]: {
          ...taskSchedules[targetTaskId],
          dependsOn: [...prevDeps, predecessorTaskId],
        },
      },
    });
  };

  const handleRemoveDependency = (
    targetTaskId: string,
    predecessorTaskId: string
  ) => {
    const prevDeps = taskSchedules[targetTaskId]?.dependsOn ?? [];
    void onUpdateMeta({
      taskSchedules: {
        ...taskSchedules,
        [targetTaskId]: {
          ...taskSchedules[targetTaskId],
          dependsOn: prevDeps.filter((id) => id !== predecessorTaskId),
        },
      },
    });
  };

  // 處理拖曳連線（建立前置任務）
  useEffect(() => {
    if (!linkDrag) return;

    const onMove = (e: MouseEvent) => {
      const container = gridBodyRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const currX = e.clientX - rect.left;
      const currY = e.clientY - rect.top;

      // 偵測滑鼠目前停留在哪一個任務列
      const targetEl = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('[data-gantt-task-id]');
      const hoverId = targetEl?.getAttribute('data-gantt-task-id') || null;

      setLinkDrag((prev) =>
        prev
          ? {
              ...prev,
              currX,
              currY,
              hoverTargetTaskId:
                hoverId && hoverId !== prev.fromTaskId ? hoverId : null,
            }
          : null
      );
    };

    const onUp = () => {
      if (linkDrag.hoverTargetTaskId) {
        handleAddDependency(linkDrag.hoverTargetTaskId, linkDrag.fromTaskId);
      }
      setLinkDrag(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [linkDrag, taskSchedules]);

  // 計算所有任務列於時間軸的座標（供繪製前置相依 SVG 箭頭）
  const milestonesRowCount = Math.max(1, milestones.length);
  const tasksSectionTopY =
    ROW_HEIGHT + SUB_HEADER_HEIGHT + milestonesRowCount * ROW_HEIGHT + SUB_HEADER_HEIGHT;

  const taskCoords = useMemo(() => {
    const map = new Map<
      string,
      { centerY: number; startX: number; endX: number; hasDates: boolean }
    >();
    tasks.forEach((task, idx) => {
      const due = parseDate(task.due);
      const customStart = parseDate(taskSchedules[task.id]?.startDate);
      const tStart = customStart ?? (due ? addDays(due, -2) : null);
      const tEnd = due ?? customStart;
      const centerY = tasksSectionTopY + idx * ROW_HEIGHT + ROW_HEIGHT / 2;

      if (tStart && tEnd) {
        const s = tStart <= tEnd ? tStart : tEnd;
        const e = tEnd >= tStart ? tEnd : tStart;
        const startX = diffDays(s, timelineStart) * pxPerDay;
        const endX =
          startX + Math.max(pxPerDay, (diffDays(e, s) + 1) * pxPerDay);
        map.set(task.id, { centerY, startX, endX, hasDates: true });
      } else {
        const fallbackX = Math.max(8, todayOffsetPx);
        map.set(task.id, {
          centerY,
          startX: fallbackX,
          endX: fallbackX + 80,
          hasDates: false,
        });
      }
    });
    return map;
  }, [tasks, taskSchedules, tasksSectionTopY, timelineStart, pxPerDay, todayOffsetPx]);

  const totalBodyHeight =
    tasksSectionTopY + Math.max(1, tasks.length) * ROW_HEIGHT;

  const handleToggleMilestone = (ms: ProjectMilestone) => {
    const next = milestones.map((m) =>
      m.id === ms.id ? { ...m, done: !m.done } : m
    );
    void onUpdateMeta({ milestones: next });
  };

  const handleQuickScheduleProject = () => {
    void onUpdateMeta({
      startDate: todayStr,
      deadline: formatDate(addDays(today, 14)),
    });
  };

  const handleQuickScheduleTask = (taskId: string) => {
    const dueStr = formatDate(addDays(today, 3));
    void onUpdateMeta({
      taskSchedules: {
        ...taskSchedules,
        [taskId]: {
          ...taskSchedules[taskId],
          startDate: todayStr,
        },
      },
    });
    void onUpdateTaskDue(taskId, dueStr);
  };

  // 計算專案條位置
  let projStart = parseDate(meta.startDate) ?? parseDate(meta.deadline);
  let projEnd = parseDate(meta.deadline) ?? parseDate(meta.startDate);
  if (projStart && projEnd && dragInfo?.targetType === 'project') {
    if (dragInfo.mode === 'move') {
      projStart = addDays(dragInfo.origStart, dragInfo.deltaDays);
      projEnd = addDays(dragInfo.origEnd, dragInfo.deltaDays);
    } else if (dragInfo.mode === 'start') {
      const c = addDays(dragInfo.origStart, dragInfo.deltaDays);
      projStart = c <= dragInfo.origEnd ? c : dragInfo.origEnd;
    } else if (dragInfo.mode === 'end') {
      const c = addDays(dragInfo.origEnd, dragInfo.deltaDays);
      projEnd = c >= dragInfo.origStart ? c : dragInfo.origStart;
    }
  }

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-white">
      {/* Toolbar */}
      <div className="px-4 py-2.5 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-stone-700">
          <Calendar className="w-4 h-4 text-amber-700" />
          <span className="font-semibold">
            {stripFileExtension(file.name)} · 專案排程甘特圖
          </span>
          <span className="text-[11px] text-stone-400">
            （里程碑 {milestones.length} · 任務 {tasks.length}）
          </span>
          <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full hidden md:inline">
            拖曳任務右側橘色圓點至另一任務，可設為前置任務
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={scrollToToday}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-white border border-stone-200 hover:border-amber-500 text-stone-700 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-red-500" />
            定位今日
          </button>
          <div className="flex border border-stone-200 rounded-md overflow-hidden bg-white">
            {(['day', 'week'] as ScaleMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setScale(m)}
                className={`px-2.5 py-1 text-xs cursor-pointer ${
                  scale === m
                    ? 'bg-stone-900 text-white font-medium'
                    : 'text-stone-600 hover:bg-stone-50'
                }`}
              >
                {m === 'day' ? '日' : '週'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split Timeline */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Labels Column */}
        <div className="w-36 sm:w-60 border-r border-stone-200 bg-white shrink-0 flex flex-col">
          <div className="h-10 border-b border-stone-200 px-3 flex items-center text-[11px] font-semibold text-stone-500 bg-stone-50">
            專案 / 里程碑 / 任務項目
          </div>
          <div className="flex-1 overflow-y-auto">
            {/* Row 1: Project Summary */}
            <div
              style={{ height: ROW_HEIGHT }}
              className="px-3 flex items-center justify-between border-b border-stone-200 bg-amber-50/40 text-xs font-bold text-stone-900"
            >
              <span className="truncate">📌 專案總期程</span>
              <span className="text-[11px] text-amber-800 shrink-0">
                {projectProgress}%
              </span>
            </div>

            {/* Milestones Header & Rows */}
            <div className="px-3 py-1.5 bg-stone-100/80 border-b border-stone-200 text-[10px] font-semibold text-stone-500 flex items-center gap-1">
              <Flag className="w-3 h-3 text-amber-700" />
              里程碑（{milestones.length}）
            </div>
            {milestones.length === 0 ? (
              <div
                style={{ height: ROW_HEIGHT }}
                className="px-3 flex items-center text-[11px] text-stone-400 border-b border-stone-100"
              >
                尚未設定里程碑（可於筆記頁新增）
              </div>
            ) : (
              milestones.map((ms) => (
                <div
                  key={ms.id}
                  style={{ height: ROW_HEIGHT }}
                  className="px-3 flex items-center justify-between gap-1.5 border-b border-stone-100 hover:bg-stone-50 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleMilestone(ms)}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {ms.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span
                      className={`truncate ${
                        ms.done ? 'line-through text-stone-400' : 'text-stone-800'
                      }`}
                    >
                      {ms.title}
                    </span>
                  </button>
                  <span className="text-[10px] text-stone-400 shrink-0">
                    {ms.date.slice(5)}
                  </span>
                </div>
              ))
            )}

            {/* Tasks Header & Rows */}
            <div className="px-3 py-1.5 bg-stone-100/80 border-b border-stone-200 text-[10px] font-semibold text-stone-500 flex items-center gap-1">
              <ListTodo className="w-3 h-3 text-amber-700" />
              Google Tasks 任務（{tasks.length}）
            </div>
            {!meta.taskListId ? (
              <div
                style={{ height: ROW_HEIGHT }}
                className="px-3 flex items-center text-[11px] text-stone-400 border-b border-stone-100"
              >
                請先於右側「+ 綁定專案清單」
              </div>
            ) : tasks.length === 0 ? (
              <div
                style={{ height: ROW_HEIGHT }}
                className="px-3 flex items-center text-[11px] text-stone-400 border-b border-stone-100"
              >
                目前無任務（可於右側新增）
              </div>
            ) : (
              tasks.map((task) => {
                const done = task.status === 'completed';
                const deps = taskSchedules[task.id]?.dependsOn ?? [];
                return (
                  <div
                    key={task.id}
                    style={{ height: ROW_HEIGHT }}
                    className="px-3 flex items-center justify-between gap-1.5 border-b border-stone-100 hover:bg-stone-50 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => void onToggleTask(task)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                      title={
                        done
                          ? `已完成${task.completed ? `於 ${task.completed.slice(0, 10)}` : ''}（點擊可恢復為未完成）`
                          : '點擊標記為已完成'
                      }
                    >
                      {done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                      )}
                      <span
                        className={`truncate ${
                          done ? 'line-through text-stone-400' : 'text-stone-800'
                        }`}
                      >
                        {task.title}
                      </span>
                    </button>
                    {done && (
                      <span
                        className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-medium shrink-0"
                        title={
                          task.completed
                            ? `完成日期：${task.completed.slice(0, 10)}`
                            : '已完成'
                        }
                      >
                        已完成
                      </span>
                    )}
                    {deps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const depNames = deps
                            .map((id) => tasks.find((t) => t.id === id)?.title || id)
                            .join('、');
                          if (
                            window.confirm(
                              `此任務「${task.title}」的前置任務為：${depNames}\n\n是否清除所有前置相依？`
                            )
                          ) {
                            void onUpdateMeta({
                              taskSchedules: {
                                ...taskSchedules,
                                [task.id]: {
                                  ...taskSchedules[task.id],
                                  dependsOn: [],
                                },
                              },
                            });
                          }
                        }}
                        className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 hover:bg-red-50 hover:border-red-200 hover:text-red-700 shrink-0 cursor-pointer"
                        title="點擊可檢視或清除前置任務"
                      >
                        <GitBranch className="w-2.5 h-2.5" />
                        {deps.length}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Timeline Grid */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto relative select-none"
        >
          <div style={{ width: timelineWidth, minHeight: '100%' }} className="relative">
            {/* Header Ticks */}
            <div className="h-10 border-b border-stone-200 bg-stone-50 flex sticky top-0 z-20">
              {dayTicks.map((tick, i) => (
                <div
                  key={i}
                  style={{ width: pxPerDay }}
                  className={`shrink-0 border-r text-[10px] flex flex-col justify-center items-center ${
                    tick.isMonthStart
                      ? 'border-stone-300 font-semibold text-stone-700'
                      : 'border-stone-100 text-stone-400'
                  } ${tick.isWeekend && scale === 'day' ? 'bg-stone-100/60' : ''}`}
                >
                  {tick.isMonthStart && scale === 'day' && (
                    <span className="text-[9px] text-amber-800 leading-none">
                      {tick.date.getMonth() + 1}月
                    </span>
                  )}
                  <span>{tick.label}</span>
                </div>
              ))}
            </div>

            {/* Today Red Line */}
            <div
              style={{ left: todayOffsetPx + pxPerDay / 2 }}
              className="absolute top-10 bottom-0 w-0.5 bg-red-500/80 z-10 pointer-events-none"
            />

            {/* Grid Body Wrapper (SVG 連線座標基準) */}
            <div ref={gridBodyRef} className="relative">
              {/* SVG 相依箭頭與即時連線拖曳線 */}
              <svg
                width={timelineWidth}
                height={totalBodyHeight}
                className="absolute inset-0 pointer-events-none z-20"
              >
                <defs>
                  <marker
                    id="single-gantt-arrow"
                    markerWidth="6"
                    markerHeight="6"
                    refX="5"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0,0 L6,3 L0,6 Z" fill="#d97706" />
                  </marker>
                </defs>

                {/* 已建立的前置任務相依曲線（可點擊解除） */}
                {tasks.map((task) => {
                  const targetCoord = taskCoords.get(task.id);
                  if (!targetCoord) return null;
                  const deps = taskSchedules[task.id]?.dependsOn ?? [];
                  return deps.map((depId) => {
                    const srcCoord = taskCoords.get(depId);
                    if (!srcCoord) return null;
                    const x1 = srcCoord.endX;
                    const y1 = srcCoord.centerY;
                    const x2 = targetCoord.startX;
                    const y2 = targetCoord.centerY;
                    const ctrlOffset = Math.max(24, Math.abs(x2 - x1) * 0.4);
                    const d = `M ${x1} ${y1} C ${x1 + ctrlOffset} ${y1}, ${x2 - ctrlOffset} ${y2}, ${x2} ${y2}`;
                    const depTitle =
                      tasks.find((t) => t.id === depId)?.title || '前置任務';
                    return (
                      <g
                        key={`${depId}->${task.id}`}
                        className="pointer-events-auto cursor-pointer group"
                        onClick={() => {
                          if (
                            window.confirm(
                              `確定解除「${depTitle}」→「${task.title}」的前置依賴關係？`
                            )
                          ) {
                            handleRemoveDependency(task.id, depId);
                          }
                        }}
                      >
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth="12"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="#d97706"
                          strokeWidth="1.75"
                          strokeDasharray="4 2"
                          markerEnd="url(#single-gantt-arrow)"
                        />
                        <title>{`前置關係：${depTitle} → ${task.title}（點擊可解除）`}</title>
                      </g>
                    );
                  });
                })}

                {/* 拖曳中的即時虛線 */}
                {linkDrag && (
                  <line
                    x1={linkDrag.fromX}
                    y1={linkDrag.fromY}
                    x2={linkDrag.currX}
                    y2={linkDrag.currY}
                    stroke="#ea580c"
                    strokeWidth="2"
                    strokeDasharray="5 3"
                    markerEnd="url(#single-gantt-arrow)"
                  />
                )}
              </svg>

              {/* Row 1: Project Summary Bar */}
            <div
              style={{ height: ROW_HEIGHT }}
              className="border-b border-stone-200 bg-amber-50/20 relative flex items-center"
            >
              {projStart && projEnd ? (
                (() => {
                  const s = projStart <= projEnd ? projStart : projEnd;
                  const e = projEnd >= projStart ? projEnd : projStart;
                  const left = diffDays(s, timelineStart) * pxPerDay;
                  const width = Math.max(
                    pxPerDay,
                    (diffDays(e, s) + 1) * pxPerDay
                  );
                  return (
                    <div
                      style={{ left, width }}
                      onMouseDown={(ev) => {
                        ev.stopPropagation();
                        setDragInfo({
                          targetType: 'project',
                          mode: 'move',
                          originX: ev.clientX,
                          origStart: s,
                          origEnd: e,
                          deltaDays: 0,
                        });
                      }}
                      className="absolute h-7 rounded-md border border-amber-500 bg-amber-100 text-amber-950 flex items-center overflow-hidden cursor-grab active:cursor-grabbing"
                      title={`專案總期程：${formatDate(s)} ~ ${formatDate(e)}（拖曳可調整）`}
                    >
                      <div
                        style={{ width: `${projectProgress}%` }}
                        className="absolute inset-y-0 left-0 bg-amber-400/45 pointer-events-none"
                      />
                      <div
                        onMouseDown={(ev) => {
                          ev.stopPropagation();
                          setDragInfo({
                            targetType: 'project',
                            mode: 'start',
                            originX: ev.clientX,
                            origStart: s,
                            origEnd: e,
                            deltaDays: 0,
                          });
                        }}
                        className="w-2 h-full cursor-ew-resize hover:bg-black/15 z-10 shrink-0"
                      />
                      <span className="relative z-10 px-1.5 text-[11px] font-semibold truncate flex-1 pointer-events-none">
                        {formatDate(s)} → {formatDate(e)}
                      </span>
                      <div
                        onMouseDown={(ev) => {
                          ev.stopPropagation();
                          setDragInfo({
                            targetType: 'project',
                            mode: 'end',
                            originX: ev.clientX,
                            origStart: s,
                            origEnd: e,
                            deltaDays: 0,
                          });
                        }}
                        className="w-2 h-full cursor-ew-resize hover:bg-black/15 z-10 shrink-0"
                      />
                    </div>
                  );
                })()
              ) : (
                <button
                  type="button"
                  onClick={handleQuickScheduleProject}
                  style={{ left: Math.max(8, todayOffsetPx) }}
                  className="absolute inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-dashed border-amber-400 bg-amber-50 text-[11px] text-amber-900 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  設定專案兩週期程
                </button>
              )}

              {/* All Milestones Diamonds on Summary Bar */}
              {milestones.map((ms) => {
                const md = parseDate(ms.date);
                if (!md) return null;
                const left = diffDays(md, timelineStart) * pxPerDay + pxPerDay / 2;
                return (
                  <div
                    key={`sum-${ms.id}`}
                    style={{ left: left - 6 }}
                    className={`absolute w-3 h-3 rotate-45 border z-20 ${
                      ms.done
                        ? 'bg-emerald-500 border-emerald-700'
                        : 'bg-amber-400 border-amber-700'
                    }`}
                    title={`◆ ${ms.title} (${ms.date})`}
                  />
                );
              })}
            </div>

            {/* Milestones Sub-header */}
            <div className="h-[27px] bg-stone-100/60 border-b border-stone-200" />

            {/* Milestone Rows */}
            {milestones.length === 0 ? (
              <div
                style={{ height: ROW_HEIGHT }}
                className="border-b border-stone-100"
              />
            ) : (
              milestones.map((ms) => {
                const md = parseDate(ms.date);
                const left = md
                  ? diffDays(md, timelineStart) * pxPerDay + pxPerDay / 2
                  : 0;
                return (
                  <div
                    key={`row-${ms.id}`}
                    style={{ height: ROW_HEIGHT }}
                    className="border-b border-stone-100 relative flex items-center"
                  >
                    {md && (
                      <div
                        style={{ left: left - 7 }}
                        onClick={() => handleToggleMilestone(ms)}
                        className={`absolute flex items-center gap-2 cursor-pointer group`}
                        title={`◆ ${ms.title} (${ms.date}) · 點擊切換完成狀態`}
                      >
                        <div
                          className={`w-3.5 h-3.5 rotate-45 border ${
                            ms.done
                              ? 'bg-emerald-500 border-emerald-700'
                              : 'bg-amber-400 border-amber-700'
                          }`}
                        />
                        <span className="text-[11px] text-stone-600 whitespace-nowrap bg-white/80 px-1 rounded">
                          {ms.title}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Tasks Sub-header */}
            <div className="h-[27px] bg-stone-100/60 border-b border-stone-200" />

            {/* Task Rows */}
            {!meta.taskListId || tasks.length === 0 ? (
              <div
                style={{ height: ROW_HEIGHT }}
                className="border-b border-stone-100"
              />
            ) : (
              tasks.map((task) => {
                const isBeingDragged =
                  dragInfo?.targetType === 'task' && dragInfo.taskId === task.id;
                const due = parseDate(task.due);
                const customStart = parseDate(taskSchedules[task.id]?.startDate);

                let tStart =
                  customStart ?? (due ? addDays(due, -2) : null);
                let tEnd = due ?? customStart;

                if (tStart && tEnd && isBeingDragged) {
                  if (dragInfo.mode === 'move') {
                    tStart = addDays(dragInfo.origStart, dragInfo.deltaDays);
                    tEnd = addDays(dragInfo.origEnd, dragInfo.deltaDays);
                  } else if (dragInfo.mode === 'start') {
                    const c = addDays(dragInfo.origStart, dragInfo.deltaDays);
                    tStart = c <= dragInfo.origEnd ? c : dragInfo.origEnd;
                  } else if (dragInfo.mode === 'end') {
                    const c = addDays(dragInfo.origEnd, dragInfo.deltaDays);
                    tEnd = c >= dragInfo.origStart ? c : dragInfo.origStart;
                  }
                }

                const s = tStart && tEnd && tStart > tEnd ? tEnd : tStart;
                const e = tStart && tEnd && tEnd < tStart ? tStart : tEnd;
                const done = task.status === 'completed';
                const isLinkTarget = linkDrag?.hoverTargetTaskId === task.id;
                const taskCoord = taskCoords.get(task.id);

                return (
                  <div
                    key={`trow-${task.id}`}
                    data-gantt-task-id={task.id}
                    style={{ height: ROW_HEIGHT }}
                    className={`border-b border-stone-100 relative flex items-center transition-colors ${
                      isLinkTarget ? 'bg-amber-100/80 ring-1 ring-inset ring-amber-500' : ''
                    }`}
                  >
                    {s && e ? (
                      (() => {
                        const left = diffDays(s, timelineStart) * pxPerDay;
                        const width = Math.max(
                          pxPerDay,
                          (diffDays(e, s) + 1) * pxPerDay
                        );
                        return (
                          <div
                            style={{ left, width }}
                            onMouseDown={(ev) => {
                              ev.stopPropagation();
                              setDragInfo({
                                targetType: 'task',
                                taskId: task.id,
                                mode: 'move',
                                originX: ev.clientX,
                                origStart: s,
                                origEnd: e,
                                deltaDays: 0,
                              });
                            }}
                            className={`absolute h-6 rounded border flex items-center cursor-grab active:cursor-grabbing group ${
                              done
                                ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                                : 'bg-sky-100 border-sky-400 text-sky-900'
                            }`}
                            title={`${done ? `[已完成${task.completed ? `於 ${task.completed.slice(0, 10)}` : ''}] ` : ''}${task.title}\n${formatDate(s)} ~ ${formatDate(e)}（拖曳可調整日期；拖曳右側橘點至另一任務可設為前置任務）`}
                          >
                            <div
                              onMouseDown={(ev) => {
                                ev.stopPropagation();
                                setDragInfo({
                                  targetType: 'task',
                                  taskId: task.id,
                                  mode: 'start',
                                  originX: ev.clientX,
                                  origStart: s,
                                  origEnd: e,
                                  deltaDays: 0,
                                });
                              }}
                              className="w-2 h-full cursor-ew-resize hover:bg-black/15 shrink-0"
                            />
                            <span className="px-1.5 text-[11px] truncate flex-1 pointer-events-none flex items-center gap-1">
                              {done && (
                                <span className="font-semibold text-emerald-800 shrink-0">
                                  ✓ 已完成
                                </span>
                              )}
                              <span className={done ? 'line-through opacity-80 truncate' : 'truncate'}>
                                {task.title}
                              </span>
                            </span>
                            <div
                              onMouseDown={(ev) => {
                                ev.stopPropagation();
                                setDragInfo({
                                  targetType: 'task',
                                  taskId: task.id,
                                  mode: 'end',
                                  originX: ev.clientX,
                                  origStart: s,
                                  origEnd: e,
                                  deltaDays: 0,
                                });
                              }}
                              className="w-2 h-full cursor-ew-resize hover:bg-black/15 shrink-0"
                            />

                            {/* 拖曳連線把手（設為其他任務的前置任務） */}
                            <div
                              onMouseDown={(ev) => {
                                ev.stopPropagation();
                                if (!gridBodyRef.current || !taskCoord) return;
                                const rect =
                                  gridBodyRef.current.getBoundingClientRect();
                                setLinkDrag({
                                  fromTaskId: task.id,
                                  fromX: taskCoord.endX,
                                  fromY: taskCoord.centerY,
                                  currX: ev.clientX - rect.left,
                                  currY: ev.clientY - rect.top,
                                  hoverTargetTaskId: null,
                                });
                              }}
                              className="absolute -right-2.5 w-3.5 h-3.5 rounded-full bg-amber-500 border-2 border-white shadow-xs hover:scale-125 cursor-crosshair z-30 opacity-75 group-hover:opacity-100 transition-transform"
                              title="按住拖曳至另一個任務，將此任務設為其前置任務"
                            />
                          </div>
                        );
                      })()
                    ) : (
                      <div
                        style={{ left: Math.max(8, todayOffsetPx) }}
                        className="absolute inline-flex items-center gap-1.5"
                      >
                        {done && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 border border-emerald-400 text-emerald-900 text-[10px] font-medium"
                            title={
                              task.completed
                                ? `完成日期：${task.completed.slice(0, 10)}`
                                : '已完成'
                            }
                          >
                            ✓ 已完成{task.completed ? ` (${task.completed.slice(0, 10)})` : ''}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleQuickScheduleTask(task.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-dashed border-stone-300 bg-stone-50 hover:border-sky-500 text-[10px] text-stone-500 hover:text-sky-800 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          排入本週
                        </button>
                        <div
                          onMouseDown={(ev) => {
                            ev.stopPropagation();
                            if (!gridBodyRef.current || !taskCoord) return;
                            const rect =
                              gridBodyRef.current.getBoundingClientRect();
                            setLinkDrag({
                              fromTaskId: task.id,
                              fromX: taskCoord.endX,
                              fromY: taskCoord.centerY,
                              currX: ev.clientX - rect.left,
                              currY: ev.clientY - rect.top,
                              hoverTargetTaskId: null,
                            });
                          }}
                          className="w-3 h-3 rounded-full bg-amber-500 border border-white shadow-xs hover:scale-125 cursor-crosshair"
                          title="按住拖曳至另一個任務，將此任務設為其前置任務"
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
