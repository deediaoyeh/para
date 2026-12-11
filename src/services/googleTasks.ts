import type { GoogleTaskItem, GoogleTaskList } from '../types/para';
import { googleFetch } from './googleAuth';

const TASKS_API = 'https://tasks.googleapis.com/tasks/v1';

export async function listTaskLists(token: string): Promise<GoogleTaskList[]> {
  const res = await googleFetch(`${TASKS_API}/users/@me/lists?maxResults=100`, token);
  if (!res.ok) {
    throw new Error(`讀取任務清單失敗 (${res.status})`);
  }
  const data = (await res.json()) as { items?: GoogleTaskList[] };
  return data.items ?? [];
}

export async function createTaskList(
  token: string,
  title: string
): Promise<GoogleTaskList> {
  const res = await googleFetch(`${TASKS_API}/users/@me/lists`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) {
    throw new Error(`建立任務清單失敗 (${res.status})`);
  }
  return (await res.json()) as GoogleTaskList;
}

/** 更新 Google Tasks 清單名稱（例如筆記切換分類或改名時同步前綴） */
export async function updateTaskListTitle(
  token: string,
  taskListId: string,
  title: string
): Promise<GoogleTaskList> {
  const res = await googleFetch(
    `${TASKS_API}/users/@me/lists/${encodeURIComponent(taskListId)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: taskListId, title }),
    }
  );
  if (!res.ok) {
    throw new Error(`更新任務清單名稱失敗 (${res.status})`);
  }
  return (await res.json()) as GoogleTaskList;
}

export async function listTasks(
  token: string,
  taskListId: string
): Promise<GoogleTaskItem[]> {
  const res = await googleFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks?showCompleted=true&showHidden=true&maxResults=100`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取待辦事項失敗 (${res.status})`);
  }
  const data = (await res.json()) as { items?: GoogleTaskItem[] };
  return data.items ?? [];
}

export async function createTask(
  token: string,
  taskListId: string,
  title: string,
  dueDate?: string
): Promise<GoogleTaskItem> {
  const payload: Record<string, string> = { title };
  if (dueDate) {
    payload.due = new Date(`${dueDate}T00:00:00.000Z`).toISOString();
  }

  const res = await googleFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    throw new Error(`新增待辦事項失敗 (${res.status})`);
  }
  return (await res.json()) as GoogleTaskItem;
}

export async function toggleTaskStatus(
  token: string,
  taskListId: string,
  taskId: string,
  completed: boolean
): Promise<GoogleTaskItem> {
  const payload = completed
    ? { status: 'completed', completed: new Date().toISOString() }
    : { status: 'needsAction', completed: null };

  const res = await googleFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    throw new Error(`更新任務狀態失敗 (${res.status})`);
  }
  return (await res.json()) as GoogleTaskItem;
}

export async function deleteTask(
  token: string,
  taskListId: string,
  taskId: string
): Promise<void> {
  const res = await googleFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    token,
    { method: 'DELETE' }
  );
  if (!res.ok) {
    throw new Error(`刪除任務失敗 (${res.status})`);
  }
}

export async function moveTaskToList(
  token: string,
  fromListId: string,
  task: GoogleTaskItem,
  toListId: string
): Promise<GoogleTaskItem> {
  const payload: Record<string, unknown> = {
    title: task.title,
    status: task.status,
  };
  if (task.notes) payload.notes = task.notes;
  if (task.due) payload.due = task.due;
  if (task.status === 'completed' && task.completed) {
    payload.completed = task.completed;
  }

  const createRes = await googleFetch(
    `${TASKS_API}/lists/${encodeURIComponent(toListId)}/tasks`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!createRes.ok) {
    throw new Error(`移動任務至目標清單失敗 (${createRes.status})`);
  }
  const created = (await createRes.json()) as GoogleTaskItem;

  await deleteTask(token, fromListId, task.id);
  return created;
}

export async function updateTaskDue(
  token: string,
  taskListId: string,
  taskId: string,
  dueDate: string
): Promise<GoogleTaskItem> {
  return updateTaskDetails(token, taskListId, taskId, { dueDate });
}

export async function updateTaskDetails(
  token: string,
  taskListId: string,
  taskId: string,
  patch: { title?: string; dueDate?: string | null }
): Promise<GoogleTaskItem> {
  const payload: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    payload.title = patch.title;
  }
  if (patch.dueDate !== undefined) {
    payload.due = patch.dueDate
      ? new Date(`${patch.dueDate}T00:00:00.000Z`).toISOString()
      : null;
  }

  const res = await googleFetch(
    `${TASKS_API}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok) {
    throw new Error(`更新任務內容失敗 (${res.status})`);
  }
  return (await res.json()) as GoogleTaskItem;
}
