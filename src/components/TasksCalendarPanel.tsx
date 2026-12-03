import { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  ListTodo,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  GoogleCalendarEvent,
  GoogleTaskItem,
  GoogleTaskList,
  ParaDriveFile,
  ParaNoteMeta,
} from '../types/para';
import * as tasksApi from '../services/googleTasks';
import * as calendarApi from '../services/googleCalendar';

interface TasksCalendarPanelProps {
  token: string;
  syncTick: number;
  activeFile: ParaDriveFile | null;
  meta: ParaNoteMeta;
  onUpdateMeta: (patch: Partial<ParaNoteMeta>) => Promise<void>;
  onTasksProgressChange?: (completed: number, total: number) => void;
  onTasksLoaded?: (tasks: GoogleTaskItem[]) => void;
  onAuthError: (err: unknown) => void;
}

export function TasksCalendarPanel({
  token,
  syncTick,
  activeFile,
  meta,
  onUpdateMeta,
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

  // Sync selectedListId when switching note
  useEffect(() => {
    if (meta.taskListId) {
      setSelectedListId(meta.taskListId);
    } else if (taskLists.length > 0 && !selectedListId) {
      setSelectedListId(taskLists[0].id);
    }
  }, [activeFile?.id, meta.taskListId, taskLists]);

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
  }, [token, selectedListId, syncTick]);

  const handleBindProjectList = async () => {
    if (!activeFile) return;
    const cleanName = activeFile.name.replace(/\.md$/i, '');
    try {
      const created = await tasksApi.createTaskList(token, `[P] ${cleanName}`);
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
    <aside className="w-80 border-l border-stone-200 bg-white flex flex-col h-full shrink-0">
      {/* Tasks Section */}
      <div className="p-4 border-b border-stone-200 flex-1 flex flex-col min-h-0">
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
              + 綁定專案清單
            </button>
          )}
        </div>

        <select
          value={selectedListId}
          onChange={(e) => setSelectedListId(e.target.value)}
          className="w-full text-xs border border-stone-200 rounded-lg px-2.5 py-1.5 mb-3 bg-stone-50 text-stone-700 focus:outline-none focus:border-amber-600"
        >
          {taskLists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.title}
              {meta.taskListId === list.id ? ' (已綁定)' : ''}
            </option>
          ))}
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

        <div className="flex-1 overflow-y-auto space-y-1 pr-1">
          {isLoadingTasks ? (
            <p className="text-xs text-stone-400 py-4 text-center">
              載入任務中...
            </p>
          ) : tasks.length === 0 ? (
            <p className="text-xs text-stone-400 py-4 text-center">
              目前無待辦事項
            </p>
          ) : (
            tasks.map((task) => {
              const done = task.status === 'completed';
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
                  <button
                    onClick={() => void handleDeleteTask(task.id)}
                    className="opacity-0 group-hover:opacity-100 text-stone-400 hover:text-red-600 p-0.5 cursor-pointer"
                    title="刪除任務"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Calendar Section */}
      <div className="p-4 bg-stone-50/70 max-h-64 flex flex-col">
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
