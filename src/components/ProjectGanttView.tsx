import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Crosshair, Layers, Plus } from 'lucide-react';
import type { ParaDriveFile, ParaNoteMeta } from '../types/para';
import {
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  stripFileExtension,
} from '../utils/paraHelpers';

interface ProjectGanttViewProps {
  projects: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  onOpenProject: (file: ParaDriveFile) => void;
  onUpdateProjectMeta: (
    file: ParaDriveFile,
    patch: Partial<ParaNoteMeta>
  ) => Promise<void>;
}

type ScaleMode = 'day' | 'week' | 'month';

const SCALE_PX_PER_DAY: Record<ScaleMode, number> = {
  day: 32,
  week: 16,
  month: 7,
};

const ROW_HEIGHT = 44;
const LEFT_COL_WIDTH = 240;

function parseDate(str?: string): Date | null {
  if (!str) return null;
  const d = new Date(`${str}T00:00:00`);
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

interface DragState {
  file: ParaDriveFile;
  mode: 'move' | 'start' | 'end';
  originX: number;
  origStart: Date;
  origEnd: Date;
  deltaDays: number;
}

export function ProjectGanttView({
  projects,
  metaMap,
  onOpenProject,
  onUpdateProjectMeta,
}: ProjectGanttViewProps) {
  const [scale, setScale] = useState<ScaleMode>('day');
  const [groupByArea, setGroupByArea] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const pxPerDay = SCALE_PX_PER_DAY[scale];
  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);
  const todayStr = formatDate(today);

  // 計算甘特圖起訖時間軸範圍
  const { timelineStart, totalDays } = useMemo(() => {
    let minDate = addDays(today, -10);
    let maxDate = addDays(today, 35);

    projects.forEach((p) => {
      const m = metaMap[p.id] ?? {};
      const s = parseDate(m.startDate);
      const e = parseDate(m.deadline);
      if (s && s < minDate) minDate = addDays(s, -7);
      if (e && e > maxDate) maxDate = addDays(e, 14);
      (m.milestones ?? []).forEach((ms) => {
        const md = parseDate(ms.date);
        if (md && md < minDate) minDate = addDays(md, -7);
        if (md && md > maxDate) maxDate = addDays(md, 14);
      });
    });

    const days = Math.max(45, diffDays(maxDate, minDate) + 1);
    return { timelineStart: minDate, totalDays: days };
  }, [projects, metaMap, today]);

  const timelineWidth = totalDays * pxPerDay;
  const todayOffsetPx = diffDays(today, timelineStart) * pxPerDay;

  // 產生時間軸標記（日期格 / 週標 / 月標）
  const dayTicks = useMemo(() => {
    const ticks: { date: Date; label: string; isMonthStart: boolean; isWeekend: boolean }[] = [];
    for (let i = 0; i < totalDays; i++) {
      const d = addDays(timelineStart, i);
      const dow = d.getDay();
      ticks.push({
        date: d,
        label:
          scale === 'day'
            ? `${d.getDate()}`
            : scale === 'week' && dow === 1
            ? `${d.getMonth() + 1}/${d.getDate()}`
            : scale === 'month' && d.getDate() === 1
            ? `${d.getFullYear()}/${d.getMonth() + 1}`
            : '',
        isMonthStart: d.getDate() === 1,
        isWeekend: dow === 0 || dow === 6,
      });
    }
    return ticks;
  }, [timelineStart, totalDays, scale]);

  // 整理專案列（支援依領域分組或平坦排序）
  type GanttRow =
    | { type: 'group'; title: string }
    | { type: 'project'; file: ParaDriveFile };

  const rows: GanttRow[] = useMemo(() => {
    const sorted = [...projects].sort((a, b) => {
      const da = metaMap[a.id]?.deadline || '9999-12-31';
      const db = metaMap[b.id]?.deadline || '9999-12-31';
      return da.localeCompare(db);
    });

    if (!groupByArea) {
      return sorted.map((file) => ({ type: 'project', file }));
    }

    const groups = new Map<string, ParaDriveFile[]>();
    sorted.forEach((f) => {
      const areaName = metaMap[f.id]?.area?.trim() || '未指定領域';
      const list = groups.get(areaName) ?? [];
      list.push(f);
      groups.set(areaName, list);
    });

    const output: GanttRow[] = [];
    groups.forEach((list, title) => {
      output.push({ type: 'group', title });
      list.forEach((file) => output.push({ type: 'project', file }));
    });
    return output;
  }, [projects, metaMap, groupByArea]);

  // 計算每個專案的橫向位置（用於相依連線 SVG）
  const projectCoords = useMemo(() => {
    const map = new Map<
      string,
      { rowIndex: number; startX: number; endX: number; hasBar: boolean }
    >();
    rows.forEach((row, idx) => {
      if (row.type !== 'project') return;
      const m = metaMap[row.file.id] ?? {};
      const s = parseDate(m.startDate) ?? parseDate(m.deadline);
      const e = parseDate(m.deadline) ?? parseDate(m.startDate);
      if (!s || !e) {
        map.set(row.file.id, { rowIndex: idx, startX: 0, endX: 0, hasBar: false });
        return;
      }
      const startDate = s <= e ? s : e;
      const endDate = e >= s ? e : s;
      const startX = diffDays(startDate, timelineStart) * pxPerDay;
      const endX = (diffDays(endDate, timelineStart) + 1) * pxPerDay;
      map.set(row.file.id, { rowIndex: idx, startX, endX, hasBar: true });
    });
    return map;
  }, [rows, metaMap, timelineStart, pxPerDay]);

  const scrollToToday = () => {
    if (!scrollRef.current) return;
    const targetLeft = Math.max(0, todayOffsetPx - 180);
    scrollRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToToday();
  }, [scale]);

  // 處理甘特條拖曳移動或調整起訖日
  useEffect(() => {
    if (!dragState) return;

    const onMouseMove = (e: MouseEvent) => {
      const dx = e.clientX - dragState.originX;
      const deltaDays = Math.round(dx / pxPerDay);
      setDragState((prev) => (prev ? { ...prev, deltaDays } : null));
    };

    const onMouseUp = () => {
      const { file, mode, origStart, origEnd, deltaDays } = dragState;
      setDragState(null);
      if (deltaDays === 0) return;

      let nextStart = origStart;
      let nextEnd = origEnd;
      if (mode === 'move') {
        nextStart = addDays(origStart, deltaDays);
        nextEnd = addDays(origEnd, deltaDays);
      } else if (mode === 'start') {
        const candidate = addDays(origStart, deltaDays);
        nextStart = candidate <= origEnd ? candidate : origEnd;
      } else if (mode === 'end') {
        const candidate = addDays(origEnd, deltaDays);
        nextEnd = candidate >= origStart ? candidate : origStart;
      }

      void onUpdateProjectMeta(file, {
        startDate: formatDate(nextStart),
        deadline: formatDate(nextEnd),
      });
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dragState, pxPerDay, onUpdateProjectMeta]);

  const handleQuickScheduleThisWeek = (file: ParaDriveFile) => {
    void onUpdateProjectMeta(file, {
      startDate: todayStr,
      deadline: formatDate(addDays(today, 7)),
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-white">
      {/* Gantt Toolbar */}
      <div className="px-4 py-2.5 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-stone-600">
          <Calendar className="w-4 h-4 text-amber-700" />
          <span className="font-semibold text-stone-800">
            專案甘特圖（共 {projects.length} 個專案）
          </span>
          <span className="text-[11px] text-stone-400 hidden sm:inline">
            · 可直接拖曳時間條或左右端點調整起訖日期
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGroupByArea((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs border cursor-pointer ${
              groupByArea
                ? 'bg-amber-50 border-amber-300 text-amber-900 font-medium'
                : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            依領域分組
          </button>

          <button
            type="button"
            onClick={scrollToToday}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-white border border-stone-200 hover:border-amber-500 text-stone-700 cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-red-500" />
            定位今日
          </button>

          <div className="flex border border-stone-200 rounded-md overflow-hidden bg-white">
            {(['day', 'week', 'month'] as ScaleMode[]).map((m) => (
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
                {m === 'day' ? '日' : m === 'week' ? '週' : '月'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split Gantt Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Project Name Column */}
        <div
          className="border-r border-stone-200 bg-white shrink-0 flex flex-col"
          style={{ width: LEFT_COL_WIDTH }}
        >
          <div className="h-10 border-b border-stone-200 px-3 flex items-center text-[11px] font-semibold text-stone-500 bg-stone-50">
            專案名稱 / 優先級 / 進度
          </div>
          <div className="flex-1 overflow-y-hidden">
            {rows.map((row, idx) => {
              if (row.type === 'group') {
                return (
                  <div
                    key={`grp-${row.title}-${idx}`}
                    style={{ height: ROW_HEIGHT }}
                    className="px-3 flex items-center bg-stone-100/80 border-b border-stone-200 text-xs font-bold text-stone-700"
                  >
                    🧭 {row.title}
                  </div>
                );
              }
              const { file } = row;
              const m = metaMap[file.id] ?? {};
              const priOpt =
                PROJECT_PRIORITY_OPTIONS.find((p) => p.value === (m.priority ?? 'medium')) ??
                PROJECT_PRIORITY_OPTIONS[1];
              const progress = Math.max(0, Math.min(100, Number(m.progress ?? 0)));

              return (
                <div
                  key={file.id}
                  style={{ height: ROW_HEIGHT }}
                  className="px-3 flex items-center justify-between gap-1.5 border-b border-stone-100 hover:bg-stone-50"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProject(file)}
                    className="text-xs font-medium text-stone-800 hover:text-amber-700 truncate text-left flex-1 cursor-pointer"
                    title={stripFileExtension(file.name)}
                  >
                    {stripFileExtension(file.name)}
                  </button>
                  <span
                    className={`text-[9px] px-1.5 py-0.2 rounded font-medium shrink-0 ${priOpt.badgeClass}`}
                  >
                    {priOpt.value === 'high' ? 'P0' : priOpt.value === 'medium' ? 'P1' : 'P2'}
                  </span>
                  <span className="text-[10px] text-stone-400 w-8 text-right shrink-0">
                    {progress}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Scrollable Timeline Grid */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-auto relative select-none"
        >
          <div style={{ width: timelineWidth, minHeight: '100%' }} className="relative">
            {/* Timeline Header */}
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

            {/* Today Vertical Line */}
            <div
              style={{ left: todayOffsetPx + pxPerDay / 2 }}
              className="absolute top-10 bottom-0 w-0.5 bg-red-500/80 z-10 pointer-events-none"
            />

            {/* Dependency Curves SVG Overlay */}
            <svg
              width={timelineWidth}
              height={Math.max(rows.length * ROW_HEIGHT, 100)}
              className="absolute top-10 left-0 pointer-events-none z-10"
            >
              <defs>
                <marker
                  id="gantt-arrow"
                  markerWidth="6"
                  markerHeight="6"
                  refX="5"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L6,3 L0,6 Z" fill="#d97706" />
                </marker>
              </defs>
              {rows.map((row) => {
                if (row.type !== 'project') return null;
                const targetCoord = projectCoords.get(row.file.id);
                if (!targetCoord || !targetCoord.hasBar) return null;
                const deps = metaMap[row.file.id]?.dependsOn ?? [];
                return deps.map((depId) => {
                  const srcCoord = projectCoords.get(depId);
                  if (!srcCoord || !srcCoord.hasBar) return null;
                  const x1 = srcCoord.endX;
                  const y1 = srcCoord.rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
                  const x2 = targetCoord.startX;
                  const y2 = targetCoord.rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
                  const ctrlOffset = Math.max(24, Math.abs(x2 - x1) * 0.4);
                  const d = `M ${x1} ${y1} C ${x1 + ctrlOffset} ${y1}, ${x2 - ctrlOffset} ${y2}, ${x2} ${y2}`;
                  return (
                    <path
                      key={`${depId}->${row.file.id}`}
                      d={d}
                      fill="none"
                      stroke="#d97706"
                      strokeWidth="1.5"
                      strokeDasharray="4 2"
                      markerEnd="url(#gantt-arrow)"
                    />
                  );
                });
              })}
            </svg>

            {/* Rows */}
            <div className="relative">
              {rows.map((row, idx) => {
                if (row.type === 'group') {
                  return (
                    <div
                      key={`tgrp-${row.title}-${idx}`}
                      style={{ height: ROW_HEIGHT }}
                      className="bg-stone-100/60 border-b border-stone-200"
                    />
                  );
                }

                const { file } = row;
                const m = metaMap[file.id] ?? {};
                const isBeingDragged = dragState?.file.id === file.id;

                let startDate = parseDate(m.startDate) ?? parseDate(m.deadline);
                let endDate = parseDate(m.deadline) ?? parseDate(m.startDate);

                if (startDate && endDate && isBeingDragged) {
                  if (dragState.mode === 'move') {
                    startDate = addDays(dragState.origStart, dragState.deltaDays);
                    endDate = addDays(dragState.origEnd, dragState.deltaDays);
                  } else if (dragState.mode === 'start') {
                    const cand = addDays(dragState.origStart, dragState.deltaDays);
                    startDate = cand <= dragState.origEnd ? cand : dragState.origEnd;
                  } else if (dragState.mode === 'end') {
                    const cand = addDays(dragState.origEnd, dragState.deltaDays);
                    endDate = cand >= dragState.origStart ? cand : dragState.origStart;
                  }
                }

                const hasDates = Boolean(startDate && endDate);
                const normalizedStart =
                  startDate && endDate && startDate > endDate ? endDate : startDate;
                const normalizedEnd =
                  startDate && endDate && endDate < startDate ? startDate : endDate;

                const barLeft = normalizedStart
                  ? diffDays(normalizedStart, timelineStart) * pxPerDay
                  : 0;
                const barWidth =
                  normalizedStart && normalizedEnd
                    ? Math.max(
                        pxPerDay,
                        (diffDays(normalizedEnd, normalizedStart) + 1) * pxPerDay
                      )
                    : 0;

                const status = m.status ?? 'active';
                const statusLabel =
                  PROJECT_STATUS_OPTIONS.find((s) => s.value === status)?.label ??
                  '進行中';
                const isOverdue =
                  normalizedEnd &&
                  status !== 'done' &&
                  normalizedEnd < today;
                const progress = Math.max(0, Math.min(100, Number(m.progress ?? 0)));

                const barColorClass = isOverdue
                  ? 'bg-red-100 border-red-400 text-red-900'
                  : status === 'done'
                  ? 'bg-amber-100 border-amber-400 text-amber-900'
                  : status === 'blocked'
                  ? 'bg-rose-100 border-rose-400 text-rose-900'
                  : status === 'planning'
                  ? 'bg-sky-100 border-sky-400 text-sky-900'
                  : status === 'on_hold'
                  ? 'bg-stone-200 border-stone-400 text-stone-700'
                  : 'bg-emerald-100 border-emerald-400 text-emerald-900';

                const fillClass = isOverdue
                  ? 'bg-red-400/40'
                  : status === 'done'
                  ? 'bg-amber-400/45'
                  : status === 'blocked'
                  ? 'bg-rose-400/40'
                  : status === 'planning'
                  ? 'bg-sky-400/40'
                  : status === 'on_hold'
                  ? 'bg-stone-400/40'
                  : 'bg-emerald-500/35';

                return (
                  <div
                    key={file.id}
                    style={{ height: ROW_HEIGHT }}
                    className="border-b border-stone-100 relative flex items-center"
                  >
                    {hasDates ? (
                      <div
                        style={{ left: barLeft, width: barWidth }}
                        onMouseDown={(e) => {
                          if (!normalizedStart || !normalizedEnd) return;
                          e.stopPropagation();
                          setDragState({
                            file,
                            mode: 'move',
                            originX: e.clientX,
                            origStart: normalizedStart,
                            origEnd: normalizedEnd,
                            deltaDays: 0,
                          });
                        }}
                        onDoubleClick={() => onOpenProject(file)}
                        className={`absolute h-7 rounded-md border flex items-center overflow-hidden cursor-grab active:cursor-grabbing shadow-xs group ${barColorClass}`}
                        title={`${stripFileExtension(file.name)} (${statusLabel} · ${progress}%)\n雙擊開啟筆記，拖曳可調整日期`}
                      >
                        {/* 進度填充 */}
                        <div
                          style={{ width: `${progress}%` }}
                          className={`absolute inset-y-0 left-0 pointer-events-none ${fillClass}`}
                        />

                        {/* 左側調整起始日把手 */}
                        <div
                          onMouseDown={(e) => {
                            if (!normalizedStart || !normalizedEnd) return;
                            e.stopPropagation();
                            setDragState({
                              file,
                              mode: 'start',
                              originX: e.clientX,
                              origStart: normalizedStart,
                              origEnd: normalizedEnd,
                              deltaDays: 0,
                            });
                          }}
                          className="w-2 h-full cursor-ew-resize hover:bg-black/15 z-10 shrink-0"
                        />

                        <span className="relative z-10 px-1.5 text-[11px] font-medium truncate flex-1 pointer-events-none">
                          {stripFileExtension(file.name)}
                        </span>

                        {/* 右側調整死線把手 */}
                        <div
                          onMouseDown={(e) => {
                            if (!normalizedStart || !normalizedEnd) return;
                            e.stopPropagation();
                            setDragState({
                              file,
                              mode: 'end',
                              originX: e.clientX,
                              origStart: normalizedStart,
                              origEnd: normalizedEnd,
                              deltaDays: 0,
                            });
                          }}
                          className="w-2 h-full cursor-ew-resize hover:bg-black/15 z-10 shrink-0"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleQuickScheduleThisWeek(file)}
                        style={{ left: Math.max(8, todayOffsetPx) }}
                        className="absolute inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-dashed border-stone-300 bg-stone-50 hover:border-amber-500 text-[11px] text-stone-500 hover:text-amber-800 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        尚未排期（點此排入本週）
                      </button>
                    )}

                    {/* 里程碑菱形標記 ◆ */}
                    {(m.milestones ?? []).map((ms) => {
                      const md = parseDate(ms.date);
                      if (!md) return null;
                      const msLeft =
                        diffDays(md, timelineStart) * pxPerDay + pxPerDay / 2;
                      return (
                        <div
                          key={ms.id}
                          style={{ left: msLeft - 6 }}
                          className={`absolute w-3 h-3 rotate-45 border z-20 ${
                            ms.done
                              ? 'bg-emerald-500 border-emerald-700'
                              : 'bg-amber-400 border-amber-700'
                          }`}
                          title={`◆ 里程碑：${ms.title} (${ms.date})${ms.done ? ' [已完成]' : ''}`}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
