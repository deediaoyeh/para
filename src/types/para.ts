export type ParaBucket = 'inbox' | 'projects' | 'areas' | 'resources' | 'archives';

export const PARA_BUCKETS: {
  key: ParaBucket;
  label: string;
  folderName: string;
  description: string;
}[] = [
  { key: 'inbox', label: 'Inbox', folderName: '00_Inbox', description: '快速收集箱' },
  { key: 'projects', label: 'Projects', folderName: '10_Projects', description: '有明確截止日的進行中專案' },
  { key: 'areas', label: 'Areas', folderName: '20_Areas', description: '需長期維持標準的責任領域' },
  { key: 'resources', label: 'Resources', folderName: '30_Resources', description: '主題參考資料與知識庫' },
  { key: 'archives', label: 'Archives', folderName: '40_Archives', description: '已結案或封存項目' },
];

export interface ParaNoteMeta {
  status?: 'active' | 'on_hold' | 'done';
  deadline?: string;
  area?: string;
  taskListId?: string;
  calendarEventId?: string;
  tags?: string[];
  [key: string]: unknown;
}

export interface ParaDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
  bucket: ParaBucket;
  isMarkdown: boolean;
}

export interface ParaFolderMap {
  rootId: string;
  folders: Record<ParaBucket, string>;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
  completed?: string;
}

export interface GoogleTaskList {
  id: string;
  title: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  htmlLink?: string;
  start: { date?: string; dateTime?: string };
  end: { date?: string; dateTime?: string };
}
