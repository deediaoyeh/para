export type ParaBucket = 'inbox' | 'projects' | 'areas' | 'resources' | 'archives';

export const PARA_BUCKETS: {
  key: ParaBucket;
  label: string;
  folderName: string;
  description: string;
}[] = [
  { key: 'inbox', label: '收集箱', folderName: '00_Inbox', description: '臨時靈感與未分類資訊' },
  { key: 'projects', label: '專案', folderName: '10_Projects', description: '有明確截止日與交付成果' },
  { key: 'areas', label: '領域', folderName: '20_Areas', description: '長期維持標準的責任範疇' },
  { key: 'resources', label: '資源', folderName: '30_Resources', description: '主題參考資料與知識庫' },
  { key: 'archives', label: '封存', folderName: '40_Archives', description: '已結案或暫停的歷史項目' },
];

export type ProjectStatus =
  | 'planning'
  | 'active'
  | 'blocked'
  | 'on_hold'
  | 'done';

export type ProjectPriority = 'high' | 'medium' | 'low';

export interface ProjectMilestone {
  id: string;
  title: string;
  date: string;
  done: boolean;
}

export interface NoteAttachmentItem {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'file';
  mimeType: string;
  size: number;
  webViewLink: string;
}

export type MemoCardColor = 'amber' | 'sky' | 'emerald' | 'rose' | 'stone';

export interface ProjectMemoCard {
  id: string;
  text: string;
  color: MemoCardColor;
  pinned?: boolean;
  updatedAt: string;
}

export type NotionColumnType = 'text' | 'date' | 'checkbox' | 'number' | 'status';

export interface NotionTableColumn {
  id: string;
  name: string;
  type: NotionColumnType;
}

export interface NotionTableRow {
  id: string;
  cells: Record<string, string | number | boolean>;
}

export interface NotionTableData {
  id: string;
  title: string;
  description?: string;
  columns: NotionTableColumn[];
  rows: NotionTableRow[];
  updatedAt?: string;
}

export interface ParaNoteMeta {
  status?: ProjectStatus;
  priority?: ProjectPriority;
  startDate?: string;
  deadline?: string;
  progress?: number;
  autoProgress?: boolean;
  deliverable?: string;
  area?: string;
  parentId?: string;
  sourceUrl?: string;
  lastReviewedAt?: string;
  milestones?: ProjectMilestone[];
  dependsOn?: string[];
  taskSchedules?: Record<string, { startDate?: string; dependsOn?: string[] }>;
  attachments?: NoteAttachmentItem[];
  memos?: ProjectMemoCard[];
  isPublicShared?: boolean;
  lockPasswordHash?: string;
  lockPasswordSalt?: string;
  linkedNoteIds?: string[];
  dataTables?: Record<string, NotionTableData>;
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
  isHtml: boolean;
}

export interface ParaFolderMap {
  rootId: string;
  attachmentsId: string;
  backupsId: string;
  folders: Record<ParaBucket, string>;
}

export interface UploadedDriveAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink: string;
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
