import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Link2,
  ListTodo,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  GoogleCalendarEvent,
  GoogleTaskItem,
  GoogleTaskList,
  NoteAttachmentItem,
  ParaBucket,
  ParaDriveFile,
  ParaNoteMeta,
} from '../types/para';
import * as tasksApi from '../services/googleTasks';
import * as calendarApi from '../services/googleCalendar';
import { extractAllNoteAssets } from '../utils/htmlAttachments';
import { stripFileExtension } from '../utils/paraHelpers';

interface TasksCalendarPanelProps {
  token: string;
  syncTick: number;
  activeFile: ParaDriveFile | null;
  meta: ParaNoteMeta;
  noteBody: string;
  allFiles: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  onOpenFile: (file: ParaDriveFile) => void;
  onDeleteDriveAsset?: (fileId: string, label: string) => Promise<void>;
  onMoveDriveAsset?: (
    asset: {
      id: string;
      label: string;
      kind: NoteAttachmentItem['kind'];
      url: string;
    },
    targetNoteId: string
  ) => Promise<void>;
  onUpdateMeta: (patch: Partial<ParaNoteMeta>) => Promise<void>;
  onUpdateSpecificFileMeta?: (
    targetFile: ParaDriveFile,
    patch: Partial<ParaNoteMeta>
  ) => Promise<void>;
  onTasksProgressChange?: (completed: number, total: number) => void;
  onTasksLoaded?: (tasks: GoogleTaskItem[]) => void;
  onAuthError: (err: unknown) => void;
}

export function TasksCalendarPanel({
  token,
  syncTick,
  activeFile,
  meta,
  noteBody,
  allFiles,
  metaMap,
  onOpenFile,
  onDeleteDriveAsset,
  onMoveDriveAsset,
  onUpdateMeta,
  onUpdateSpecificFileMeta,
  onTasksProgressChange,
  onTasksLoaded,
  onAuthError,
}: TasksCalendarPanelProps) {
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedListId, setSelectedListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [upcomingEvents, setUpcomingEvents] = useState<GoogleCalendarEvent[]>(
    []
  );
  const [isLoadingTasks, setIsLoadingTasks] = useState(false);
  const [isSyncingCal, setIsSyncingCal] = useState(false);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [movingAsset, setMovingAsset] = useState<{
    id: string;
    label: string;
    kind: NoteAttachmentItem['kind'];
    url: string;
  } | null>(null);
  const [assetTargetBucket, setAssetTargetBucket] =
    useState<ParaBucket>('projects');
  const [assetTargetNoteId, setAssetTargetNoteId] = useState('');
  const [isMovingAssetBusy, setIsMovingAssetBusy] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskDue, setEditTaskDue] = useState('');
  const [movingTaskId, setMovingTaskId] = useState<string | null>(null);
  const [moveTargetListId, setMoveTargetListId] = useState('');
  const [showCompletedTasks, setShowCompletedTasks] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('para_show_completed_tasks');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const assets = useMemo(() => {
    if (!activeFile) {
      return { images: [], videos: [], files: [], links: [] };
    }
    return extractAllNoteAssets(
      noteBody,
      activeFile.isHtml,
      meta.sourceUrl,
      meta.attachments
    );
  }, [activeFile, noteBody, meta.sourceUrl, meta.attachments]);

  const totalAssetsCount =
    assets.images.length +
    assets.videos.length +
    assets.files.length +
    assets.links.length;

  const handleDeleteAsset = async (fileId: string, label: string) => {
    if (!onDeleteDriveAsset || deletingAssetId) return;
    setDeletingAssetId(fileId);
    try {
      await onDeleteDriveAsset(fileId, label);
    } finally {
      setDeletingAssetId(null);
    }
  };

  // 依目標分類整理「頂層主項目 + 縮排子項目」選項，供附件移動選擇
  const assetTargetOptions = useMemo(() => {
    const bucketItems = allFiles.filter((f) => f.bucket === assetTargetBucket);
    const parents = bucketItems.filter(
      (f) =>
        !metaMap[f.id]?.parentId ||
        !bucketItems.some((p) => p.id === metaMap[f.id]?.parentId)
    );
    const ordered: { id: string; label: string }[] = [];
    parents.forEach((p) => {
      if (p.id !== activeFile?.id) {
        ordered.push({ id: p.id, label: stripFileExtension(p.name) });
      }
      const children = bucketItems.filter(
        (c) => metaMap[c.id]?.parentId === p.id
      );
      children.forEach((c) => {
        if (c.id !== activeFile?.id) {
          ordered.push({
            id: c.id,
            label: `↳ ${stripFileExtension(c.name)}`,
          });
        }
      });
    });
    return ordered;
  }, [allFiles, metaMap, assetTargetBucket, activeFile?.id]);

  const handleConfirmMoveAsset = async () => {
    if (!onMoveDriveAsset || !movingAsset || !assetTargetNoteId) return;
    setIsMovingAssetBusy(true);
    try {
      await onMoveDriveAsset(movingAsset, assetTargetNoteId);
      setMovingAsset(null);
      setAssetTargetNoteId('');
    } finally {
      setIsMovingAssetBusy(false);
    }
  };

  // Load all TaskLists and upcoming Calendar events on mount
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [lists, events] = await Promise.all([
          tasksApi.listTaskLists(token),
          calendarApi.listUpcomingEvents(token, 6),
        ]);
        if (cancelled) return;
        setTaskLists(lists);
        setUpcomingEvents(events);
        if (!meta.taskListId && lists.length > 0) {
          setSelectedListId(lists[0].id);
        }
      } catch (err) {
        onAuthError(err);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [token, syncTick]);

  // Sync selectedListId when switching note & auto-align bound list title prefix/name
  useEffect(() => {
    if (meta.taskListId) {
      setSelectedListId(meta.taskListId);
      if (activeFile) {
        const boundList = taskLists.find((l) => l.id === meta.taskListId);
        if (
          boundList &&
          /^\[(專案|領域|資源|封存|收集箱)\]\s*/.test(boundList.title)
        ) {
          const prefix =
            activeFile.bucket === 'projects'
              ? '[專案]'
              : activeFile.bucket === 'areas'
              ? '[領域]'
              : activeFile.bucket === 'resources'
              ? '[資源]'
              : activeFile.bucket === 'archives'
              ? '[封存]'
              : '[收集箱]';
          const expectedTitle = `${prefix} ${stripFileExtension(activeFile.name)}`;
          if (boundList.title !== expectedTitle) {
            void tasksApi
              .updateTaskListTitle(token, boundList.id, expectedTitle)
              .then((updated) => {
                setTaskLists((prev) =>
                  prev.map((l) => (l.id === updated.id ? updated : l))
                );
              })
              .catch((err) => console.warn('自動校正任務清單名稱失敗:', err));
          }
        }
      }
    } else if (taskLists.length > 0 && !selectedListId) {
      setSelectedListId(taskLists[0].id);
    }
  }, [activeFile?.id, activeFile?.bucket, activeFile?.name, meta.taskListId, taskLists, token]);

  // Load tasks for selected list
  useEffect(() => {
    if (!selectedListId) return;
    let cancelled = false;
    setIsLoadingTasks(true);
    tasksApi
      .listTasks(token, selectedListId)
      .then((items) => {
        if (!cancelled) {
          setTasks(items);
          if (meta.taskListId === selectedListId) {
            onTasksLoaded?.(items);
            if (onTasksProgressChange) {
              const doneCount = items.filter((t) => t.status === 'completed').length;
              onTasksProgressChange(doneCount, items.length);
            }
          } else {
            onTasksLoaded?.([]);
          }
        }
      })
      .catch(onAuthError)
      .finally(() => {
        if (!cancelled) setIsLoadingTasks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, selectedListId, syncTick, meta.taskListId]);

  // 確保當 tasks 或 meta.taskListId 異動時即時同步給單一專案甘特圖
  useEffect(() => {
    if (!selectedListId) return;
    if (meta.taskListId === selectedListId) {
      onTasksLoaded?.(tasks);
      if (onTasksProgressChange && tasks.length > 0) {
        const doneCount = tasks.filter((t) => t.status === 'completed').length;
        onTasksProgressChange(doneCount, tasks.length);
      }
    }
  }, [tasks, selectedListId, meta.taskListId]);

  const handleBindProjectList = async () => {
    if (!activeFile) return;
    const cleanName = activeFile.name.replace(/\.(md|html?)$/i, '');
    const prefix =
      activeFile.bucket === 'projects'
        ? '[專案]'
        : activeFile.bucket === 'areas'
        ? '[領域]'
        : activeFile.bucket === 'resources'
        ? '[資源]'
        : '[收集箱]';
    try {
      const created = await tasksApi.createTaskList(
        token,
        `${prefix} ${cleanName}`
      );
      setTaskLists((prev) => [...prev, created]);
      setSelectedListId(created.id);
      await onUpdateMeta({ taskListId: created.id });
    } catch (err) {
      onAuthError(err);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim() || !selectedListId) return;
    try {
      const created = await tasksApi.createTask(
        token,
        selectedListId,
        newTaskTitle.trim(),
        newTaskDue || undefined
      );
      const next = [created, ...tasks];
      setTasks(next);
      if (meta.taskListId === selectedListId) {
        onTasksLoaded?.(next);
      }
      setNewTaskTitle('');
      setNewTaskDue('');
    } catch (err) {
      onAuthError(err);
    }
  };

  const handleToggleTask = async (task: GoogleTaskItem) => {
    if (!selectedListId) return;
    const nextCompleted = task.status !== 'completed';
    const nextTasks = tasks.map((t) =>
      t.id === task.id
        ? { ...t, status: (nextCompleted ? 'completed' : 'needsAction') as GoogleTaskItem['status'] }
        : t
    );
    setTasks(nextTasks);
    if (meta.taskListId === selectedListId) {
      onTasksLoaded?.(nextTasks);
      if (onTasksProgressChange) {
        const doneCount = nextTasks.filter((t) => t.status === 'completed').length;
        onTasksProgressChange(doneCount, nextTasks.length);
      }
    }
    try {
      await tasksApi.toggleTaskStatus(
        token,
        selectedListId,
        task.id,
        nextCompleted
      );
    } catch (err) {
      onAuthError(err);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!selectedListId) return;
    const next = tasks.filter((t) => t.id !== taskId);
    setTasks(next);
    if (meta.taskListId === selectedListId) {
      onTasksLoaded?.(next);
    }
    try {
      await tasksApi.deleteTask(token, selectedListId, taskId);
    } catch (err) {
      onAuthError(err);
    }
  };

  const handleStartEditTask = (task: GoogleTaskItem) => {
    setEditingTaskId(task.id);
    setEditTaskTitle(task.title);
    setEditTaskDue(task.due ? task.due.slice(0, 10) : '');
  };

  const handleSaveEditTask = async (taskId: string) => {
    if (!selectedListId || !editTaskTitle.trim()) return;
    try {
      const updated = await tasksApi.updateTaskDetails(
        token,
        selectedListId,
        taskId,
        {
          title: editTaskTitle.trim(),
          dueDate: editTaskDue ? editTaskDue : null,
        }
      );
      const next = tasks.map((t) => (t.id === taskId ? updated : t));
      setTasks(next);
      if (meta.taskListId === selectedListId) {
        onTasksLoaded?.(next);
      }
      setEditingTaskId(null);
    } catch (err) {
      onAuthError(err);
    }
  };

  const handleMoveTaskToList = async (
    task: GoogleTaskItem,
    targetListId: string
  ) => {
    if (!selectedListId || !targetListId || targetListId === selectedListId) {
      return;
    }
    try {
      await tasksApi.moveTaskToList(token, selectedListId, task, targetListId);
      const next = tasks.filter((t) => t.id !== task.id);
      setTasks(next);
      if (meta.taskListId === selectedListId) {
        onTasksLoaded?.(next);
        if (onTasksProgressChange) {
          const doneCount = next.filter((t) => t.status === 'completed').length;
          onTasksProgressChange(doneCount, next.length);
        }
      }
      setMovingTaskId(null);
      setMoveTargetListId('');
    } catch (err) {
      onAuthError(err);
    }
  };

  const handleSyncDeadlineToCalendar = async () => {
    if (!activeFile || !meta.deadline) return;
    setIsSyncingCal(true);
    try {
      const title = activeFile.name.replace(/\.md$/i, '');
      const evt = await calendarApi.upsertDeadlineEvent(
        token,
        title,
        meta.deadline,
        meta.calendarEventId
      );
      await onUpdateMeta({ calendarEventId: evt.id });
      const events = await calendarApi.listUpcomingEvents(token, 6);
      setUpcomingEvents(events);
    } catch (err) {
      onAuthError(err);
    } finally {
      setIsSyncingCal(false);
    }
  };

  const handleQuickTimeBlock = async () => {
    if (!activeFile) return;
    setIsSyncingCal(true);
    try {
      const title = activeFile.name.replace(/\.md$/i, '');
      const start = new Date();
      start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
      await calendarApi.createTimeBlockEvent(
        token,
        `[專注] ${title}`,
        start.toISOString(),
        60
      );
      const events = await calendarApi.listUpcomingEvents(token, 6);
      setUpcomingEvents(events);
    } catch (err) {
      onAuthError(err);
    } finally {
      setIsSyncingCal(false);
    }
  };

  return (
    <aside className="w-full lg:w-64 xl:w-72 2xl:w-80 border-l border-stone-200 bg-white flex flex-col h-full shrink-0">
      {/* Tasks Section */}
      <div className="p-4 border-b border-stone-200 flex-1 flex flex-col min-h-[180px]">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700">
            <ListTodo className="w-4 h-4 text-amber-700" />
            待辦任務清單
          </div>
          {activeFile && !meta.taskListId && (
            <button
              onClick={() => void handleBindProjectList()}
              className="text-[11px] text-amber-700 hover:underline font-medium cursor-pointer"
              title="為目前筆記建立專屬的 Google 待辦任務清單"
            >
              + 綁定專屬清單
            </button>
          )}
        </div>

        <select
          value={selectedListId}
          onChange={async (e) => {
            const val = e.target.value;
            if (!val.startsWith('note:')) {
              setSelectedListId(val);
              return;
            }
            const noteId = val.slice(5);
            const targetFile = allFiles.find((f) => f.id === noteId);
            if (!targetFile) return;

            const existingListId =
              targetFile.id === activeFile?.id
                ? meta.taskListId
                : metaMap[targetFile.id]?.taskListId;
            if (
              existingListId &&
              taskLists.some((l) => l.id === existingListId)
            ) {
              setSelectedListId(existingListId);
              return;
            }

            const cleanName = stripFileExtension(targetFile.name);
            const prefix =
              targetFile.bucket === 'projects'
                ? '[專案]'
                : targetFile.bucket === 'areas'
                ? '[領域]'
                : '[資源]';
            const expectedTitle = `${prefix} ${cleanName}`;

            // 若 Google Tasks 已有同名清單則直接沿用，否則建立新清單並綁定
            const matchedList = taskLists.find(
              (l) => l.title.trim() === expectedTitle
            );
            try {
              const targetList =
                matchedList ??
                (await tasksApi.createTaskList(token, expectedTitle));
              if (!matchedList) {
                setTaskLists((prev) => [...prev, targetList]);
              }
              setSelectedListId(targetList.id);
              if (targetFile.id === activeFile?.id) {
                await onUpdateMeta({ taskListId: targetList.id });
              } else if (onUpdateSpecificFileMeta) {
                await onUpdateSpecificFileMeta(targetFile, {
                  taskListId: targetList.id,
                });
              }
            } catch (err) {
              onAuthError(err);
            }
          }}
          className="w-full text-xs border border-stone-200 rounded-lg px-2.5 py-1.5 mb-3 bg-stone-50 text-stone-700 focus:outline-none focus:border-amber-600"
        >
          <optgroup label="Google Tasks 清單">
            {taskLists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.title}
                {meta.taskListId === list.id ? ' (已綁定)' : ''}
              </option>
            ))}
          </optgroup>

          {(['areas', 'resources', 'projects'] as const).map((bucketKey) => {
            const bucketLabel =
              bucketKey === 'areas'
                ? '2. 領域（選擇即可建立/切換清單）'
                : bucketKey === 'resources'
                ? '3. 資源（選擇即可建立/切換清單）'
                : '1. 專案（選擇即可建立/切換清單）';
            const prefix =
              bucketKey === 'areas'
                ? '[領域]'
                : bucketKey === 'resources'
                ? '[資源]'
                : '[專案]';
            const listTitles = new Set(taskLists.map((l) => l.title.trim()));
            const listIds = new Set(taskLists.map((l) => l.id));
            const candidates = allFiles.filter((f) => {
              if (f.bucket !== bucketKey) return false;
              const boundId =
                f.id === activeFile?.id
                  ? meta.taskListId
                  : metaMap[f.id]?.taskListId;
              const expectedTitle = `${prefix} ${stripFileExtension(f.name)}`;
              return !(
                (boundId && listIds.has(boundId)) ||
                listTitles.has(expectedTitle)
              );
            });
            if (candidates.length === 0) return null;
            return (
              <optgroup key={bucketKey} label={bucketLabel}>
                {candidates.map((f) => (
                  <option key={`note-${f.id}`} value={`note:${f.id}`}>
                    {prefix} {stripFileExtension(f.name)}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>

        <form onSubmit={handleAddTask} className="space-y-1.5 mb-3">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="新增下一步行動..."
              className="flex-1 text-xs border border-stone-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-amber-600"
            />
            <button
              type="submit"
              disabled={!newTaskTitle.trim() || !selectedListId}
              className="px-2.5 py-1.5 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="date"
            value={newTaskDue}
            onChange={(e) => setNewTaskDue(e.target.value)}
            className="w-full text-[11px] text-stone-500 border border-stone-200 rounded-md px-2 py-1 focus:outline-none"
          />
        </form>

        {(() => {
          const completedCount = tasks.filter(
            (t) => t.status === 'completed'
          ).length;
          if (completedCount === 0) return null;
          return (
            <div className="flex items-center justify-between mb-2 px-1 text-[11px] text-stone-500">
              <span>已完成 {completedCount} 項</span>
              <button
                type="button"
                onClick={() => {
                  const next = !showCompletedTasks;
                  setShowCompletedTasks(next);
                  try {
                    localStorage.setItem(
                      'para_show_completed_tasks',
                      String(next)
                    );
                  } catch {
                    // ignore storage errors
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 hover:bg-stone-200/80 text-stone-700 font-medium cursor-pointer"
              >
                {showCompletedTasks ? (
                  <>
                    <EyeOff className="w-3 h-3" />
                    隱藏已完成
                  </>
                ) : (
                  <>
                    <Eye className="w-3 h-3 text-amber-700" />
                    顯示已完成
                  </>
                )}
              </button>
            </div>
          );
        })()}

        <div className="flex-1 overflow-y-auto space-y-1 pr-1">
          {isLoadingTasks ? (
            <p className="text-xs text-stone-400 py-4 text-center">
              載入任務中...
            </p>
          ) : tasks.length === 0 ? (
            <p className="text-xs text-stone-400 py-4 text-center">
              目前無待辦事項
            </p>
          ) : !showCompletedTasks &&
            tasks.every((t) => t.status === 'completed') ? (
            <p className="text-xs text-stone-400 py-4 text-center">
              尚無未完成事項（已隱藏 {tasks.length} 項已完成）
            </p>
          ) : (
            (showCompletedTasks
              ? tasks
              : tasks.filter((t) => t.status !== 'completed')
            ).map((task) => {
              const done = task.status === 'completed';
              const isEditing = editingTaskId === task.id;
              const isMoving = movingTaskId === task.id;
              if (isMoving) {
                const otherLists = taskLists.filter(
                  (l) => l.id !== selectedListId
                );
                return (
                  <div
                    key={task.id}
                    className="p-2 rounded-lg bg-sky-50/80 border border-sky-200 space-y-1.5 text-xs"
                  >
                    <div className="text-[11px] font-medium text-sky-900 truncate">
                      移動「{task.title}」至：
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={moveTargetListId}
                        onChange={(e) => setMoveTargetListId(e.target.value)}
                        className="flex-1 px-1.5 py-1 text-[11px] bg-white border border-stone-200 rounded focus:outline-none"
                      >
                        <option value="">選擇目標專案 / 領域 / 資源清單...</option>
                        {otherLists.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!moveTargetListId}
                        onClick={() =>
                          void handleMoveTaskToList(task, moveTargetListId)
                        }
                        className="p-1 bg-stone-900 disabled:bg-stone-300 text-white rounded cursor-pointer"
                        title="確認移動"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMovingTaskId(null);
                          setMoveTargetListId('');
                        }}
                        className="p-1 text-stone-500 hover:text-stone-800 rounded cursor-pointer"
                        title="取消"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              }
              if (isEditing) {
                return (
                  <div
                    key={task.id}
                    className="p-2 rounded-lg bg-amber-50/70 border border-amber-200 space-y-1.5 text-xs"
                  >
                    <input
                      type="text"
                      value={editTaskTitle}
                      onChange={(e) => setEditTaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveEditTask(task.id);
                        if (e.key === 'Escape') setEditingTaskId(null);
                      }}
                      autoFocus
                      className="w-full px-2 py-1 bg-white border border-stone-200 rounded focus:outline-none focus:border-amber-600"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={editTaskDue}
                        onChange={(e) => setEditTaskDue(e.target.value)}
                        className="flex-1 px-1.5 py-0.5 text-[11px] bg-white border border-stone-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEditTask(task.id)}
                        className="p-1 bg-stone-900 text-white rounded cursor-pointer"
                        title="儲存修改"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTaskId(null)}
                        className="p-1 text-stone-500 hover:text-stone-800 rounded cursor-pointer"
                        title="取消"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={task.id}
                  className="group flex items-start gap-2 p-1.5 rounded-lg hover:bg-stone-50 text-xs"
                >
                  <button
                    onClick={() => void handleToggleTask(task)}
                    className="mt-0.5 text-stone-400 hover:text-amber-700 shrink-0 cursor-pointer"
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Circle className="w-4 h-4" />
                    )}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div
                      className={`break-words ${
                        done ? 'line-through text-stone-400' : 'text-stone-800'
                      }`}
                    >
                      {task.title}
                    </div>
                    {task.due && (
                      <div className="text-[10px] text-stone-400 mt-0.5">
                        到期：{task.due.slice(0, 10)}
                      </div>
                    )}
                  </div>
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0">
                    {taskLists.length > 1 && (
                      <button
                        onClick={() => {
                          setMovingTaskId(task.id);
                          setMoveTargetListId('');
                        }}
                        className="text-stone-400 hover:text-sky-700 p-0.5 cursor-pointer"
                        title="移動至其他專案 / 領域 / 資源清單"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => handleStartEditTask(task)}
                      className="text-stone-400 hover:text-amber-700 p-0.5 cursor-pointer"
                      title="編輯任務"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => void handleDeleteTask(task.id)}
                      className="text-stone-400 hover:text-red-600 p-0.5 cursor-pointer"
                      title="刪除任務"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 本篇附加內容總覽（圖片 / 影片 / 檔案 / 連結與引用） */}
      <div className="p-4 border-b border-stone-200 bg-amber-50/25 max-h-60 flex flex-col min-h-[120px]">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700">
            <Paperclip className="w-4 h-4 text-amber-700" />
            本篇附加內容總覽
          </div>
          <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-900 font-medium">
            {totalAssetsCount}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
          {movingAsset && (
            <div className="p-2 rounded-lg bg-sky-50 border border-sky-200 space-y-1.5 text-[11px]">
              <div className="font-semibold text-sky-900 truncate">
                移動「{movingAsset.label}」至：
              </div>
              <div className="flex items-center gap-1">
                <select
                  value={assetTargetBucket}
                  onChange={(e) => {
                    setAssetTargetBucket(e.target.value as ParaBucket);
                    setAssetTargetNoteId('');
                  }}
                  className="px-1.5 py-1 bg-white border border-stone-200 rounded text-[11px] text-stone-700"
                >
                  <option value="projects">1. 專案</option>
                  <option value="areas">2. 領域</option>
                  <option value="resources">3. 資源</option>
                  <option value="inbox">收集箱</option>
                </select>
                <select
                  value={assetTargetNoteId}
                  onChange={(e) => setAssetTargetNoteId(e.target.value)}
                  className="flex-1 min-w-0 px-1.5 py-1 bg-white border border-stone-200 rounded text-[11px] text-stone-700"
                >
                  <option value="">選擇主項目或子項目...</option>
                  {assetTargetOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setMovingAsset(null);
                    setAssetTargetNoteId('');
                  }}
                  className="px-2 py-0.5 text-stone-500 hover:text-stone-800 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!assetTargetNoteId || isMovingAssetBusy}
                  onClick={() => void handleConfirmMoveAsset()}
                  className="px-2.5 py-0.5 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white rounded font-medium cursor-pointer"
                >
                  {isMovingAssetBusy ? '移動中...' : '確認移動'}
                </button>
              </div>
            </div>
          )}

          {!activeFile ? (
            <p className="text-[11px] text-stone-400 text-center py-3">
              請先於左側選擇一篇專案、領域或資源
            </p>
          ) : totalAssetsCount === 0 ? (
            <p className="text-[11px] text-stone-400 text-center py-3">
              本篇尚無附加圖片、檔案或連結
            </p>
          ) : (
            <>
              {assets.images.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-stone-500 flex items-center gap-1">
                    <ImageIcon className="w-3 h-3 text-amber-700" />
                    圖片（{assets.images.length}）
                  </div>
                  {assets.images.map((img, i) => (
                    <div
                      key={img.id ?? `img-${i}`}
                      className="flex items-center justify-between gap-1.5 bg-white border border-stone-200/90 rounded-md px-2 py-1 text-[11px]"
                    >
                      <a
                        href={img.url}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-stone-700 hover:text-amber-700 flex-1"
                        title={img.label}
                      >
                        {img.label}
                      </a>
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={img.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-stone-400 hover:text-stone-700 p-0.5"
                          title="開啟圖片"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {img.id && onMoveDriveAsset && (
                          <button
                            type="button"
                            onClick={() => {
                              setMovingAsset({
                                id: img.id!,
                                label: img.label,
                                kind: 'image',
                                url: img.url,
                              });
                              setAssetTargetNoteId('');
                            }}
                            className="text-stone-400 hover:text-sky-700 p-0.5 cursor-pointer"
                            title="移動圖片至其他專案 / 領域 / 資源或其子項目"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                          </button>
                        )}
                        {img.id && onDeleteDriveAsset && (
                          <button
                            type="button"
                            disabled={Boolean(deletingAssetId)}
                            onClick={() => void handleDeleteAsset(img.id!, img.label)}
                            className="text-stone-400 hover:text-red-600 p-0.5 cursor-pointer"
                            title="刪除並移除雲端硬碟圖片"
                          >
                            {deletingAssetId === img.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-red-600" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {assets.videos.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-stone-500 flex items-center gap-1">
                    <Film className="w-3 h-3 text-amber-700" />
                    影片（{assets.videos.length}）
                  </div>
                  {assets.videos.map((vid, i) => (
                    <div
                      key={vid.id ?? `vid-${i}`}
                      className="flex items-center justify-between gap-1.5 bg-white border border-stone-200/90 rounded-md px-2 py-1 text-[11px]"
                    >
                      <a
                        href={vid.url}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-stone-700 hover:text-amber-700 flex-1"
                        title={vid.label}
                      >
                        {vid.label}
                      </a>
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={vid.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-stone-400 hover:text-stone-700 p-0.5"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {vid.id && onMoveDriveAsset && (
                          <button
                            type="button"
                            onClick={() => {
                              setMovingAsset({
                                id: vid.id!,
                                label: vid.label,
                                kind: 'video',
                                url: vid.url,
                              });
                              setAssetTargetNoteId('');
                            }}
                            className="text-stone-400 hover:text-sky-700 p-0.5 cursor-pointer"
                            title="移動影片至其他專案 / 領域 / 資源或其子項目"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                          </button>
                        )}
                        {vid.id && onDeleteDriveAsset && (
                          <button
                            type="button"
                            disabled={Boolean(deletingAssetId)}
                            onClick={() => void handleDeleteAsset(vid.id!, vid.label)}
                            className="text-stone-400 hover:text-red-600 p-0.5 cursor-pointer"
                            title="刪除並移除雲端硬碟影片"
                          >
                            {deletingAssetId === vid.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-red-600" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {assets.files.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-stone-500 flex items-center gap-1">
                    <Paperclip className="w-3 h-3 text-amber-700" />
                    附加檔案（{assets.files.length}）
                  </div>
                  {assets.files.map((f, i) => (
                    <div
                      key={f.id ?? `file-${i}`}
                      className="flex items-center justify-between gap-1.5 bg-white border border-stone-200/90 rounded-md px-2 py-1 text-[11px]"
                    >
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-stone-700 hover:text-amber-700 flex-1"
                        title={f.label}
                      >
                        {f.label}
                      </a>
                      <div className="flex items-center gap-1 shrink-0">
                        <a
                          href={f.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-stone-400 hover:text-stone-700 p-0.5"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {f.id && onMoveDriveAsset && (
                          <button
                            type="button"
                            onClick={() => {
                              setMovingAsset({
                                id: f.id!,
                                label: f.label,
                                kind: 'file',
                                url: f.url,
                              });
                              setAssetTargetNoteId('');
                            }}
                            className="text-stone-400 hover:text-sky-700 p-0.5 cursor-pointer"
                            title="移動檔案至其他專案 / 領域 / 資源或其子項目"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                          </button>
                        )}
                        {f.id && onDeleteDriveAsset && (
                          <button
                            type="button"
                            disabled={Boolean(deletingAssetId)}
                            onClick={() => void handleDeleteAsset(f.id!, f.label)}
                            className="text-stone-400 hover:text-red-600 p-0.5 cursor-pointer"
                            title="刪除並移除雲端硬碟檔案"
                          >
                            {deletingAssetId === f.id ? (
                              <Loader2 className="w-3 h-3 animate-spin text-red-600" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {assets.links.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-stone-500 flex items-center gap-1">
                    <Link2 className="w-3 h-3 text-amber-700" />
                    連結與引用（{assets.links.length}）
                  </div>
                  {assets.links.map((lnk, i) => {
                    const targetNote = lnk.noteId
                      ? allFiles.find((f) => f.id === lnk.noteId)
                      : undefined;
                    if (targetNote) {
                      return (
                        <button
                          key={`lnk-${i}`}
                          type="button"
                          onClick={() => onOpenFile(targetNote)}
                          className="w-full flex items-center justify-between gap-1.5 bg-white border border-stone-200/90 hover:border-amber-500 rounded-md px-2 py-1 text-[11px] text-left cursor-pointer"
                        >
                          <span className="truncate text-amber-900 font-medium flex items-center gap-1">
                            <BookOpen className="w-3 h-3 shrink-0" />
                            {lnk.label}
                          </span>
                          <span className="text-[9px] text-stone-400 shrink-0">
                            站內開啟
                          </span>
                        </button>
                      );
                    }
                    return (
                      <a
                        key={`lnk-${i}`}
                        href={lnk.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-1.5 bg-white border border-stone-200/90 hover:border-stone-300 rounded-md px-2 py-1 text-[11px]"
                        title={lnk.url}
                      >
                        <span className="truncate text-stone-700">
                          {lnk.label}
                        </span>
                        <ExternalLink className="w-3 h-3 text-stone-400 shrink-0" />
                      </a>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Calendar Section */}
      <div className="p-4 bg-stone-50/70 max-h-52 flex flex-col">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700">
            <Calendar className="w-4 h-4 text-amber-700" />
            行事曆排程
          </div>
          {activeFile && (
            <button
              onClick={() => void handleQuickTimeBlock()}
              disabled={isSyncingCal}
              className="flex items-center gap-1 text-[11px] bg-white border border-stone-200 hover:border-amber-500 px-2 py-0.5 rounded-md text-stone-700 cursor-pointer"
              title="於下個整點排入 1 小時專注時間塊"
            >
              <Clock className="w-3 h-3" />
              排 1 小時專注
            </button>
          )}
        </div>

        {activeFile && meta.deadline && (
          <button
            onClick={() => void handleSyncDeadlineToCalendar()}
            disabled={isSyncingCal}
            className="w-full mb-2.5 text-xs bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg py-1.5 px-2.5 font-medium transition-colors cursor-pointer"
          >
            {isSyncingCal
              ? '同步中...'
              : meta.calendarEventId
              ? `更新死線至日曆 (${meta.deadline})`
              : `將死線寫入日曆 (${meta.deadline})`}
          </button>
        )}

        <div className="overflow-y-auto space-y-1.5">
          {upcomingEvents.length === 0 ? (
            <p className="text-[11px] text-stone-400 text-center py-2">
              近期無行程
            </p>
          ) : (
            upcomingEvents.map((evt) => {
              const when = evt.start.date
                ? evt.start.date
                : evt.start.dateTime
                ? new Date(evt.start.dateTime).toLocaleString('zh-TW', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';
              return (
                <a
                  key={evt.id}
                  href={evt.htmlLink}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2 text-[11px] bg-white border border-stone-200/80 rounded-md px-2.5 py-1.5 hover:border-stone-300"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-stone-800 truncate">
                      {evt.summary}
                    </div>
                    <div className="text-stone-400">{when}</div>
                  </div>
                  <ExternalLink className="w-3 h-3 text-stone-400 shrink-0" />
                </a>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
