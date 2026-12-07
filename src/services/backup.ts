import {
  GoogleTaskItem,
  GoogleTaskList,
  ParaBucket,
  ParaDriveFile,
  ParaFolderMap,
} from '../types/para';
import {
  createHtmlFile,
  createMarkdownFile,
  type DriveBackupFileSummary,
  listDriveBackups,
  readMarkdownFile,
  uploadDriveBackupJson,
} from './googleDrive';
import { listTaskLists, listTasks } from './googleTasks';

export const AUTO_BACKUP_INTERVAL_MS = 3 * 24 * 60 * 60 * 1000; // 每 3 天（72 小時）
const AUTO_BACKUP_ENABLED_KEY = 'para_auto_cloud_backup_enabled';
const LAST_CLOUD_BACKUP_TS_KEY = 'para_last_cloud_backup_ts';

export interface ParaBackupNoteEntry {
  id: string;
  name: string;
  bucket: ParaBucket;
  mimeType: string;
  modifiedTime?: string;
  isHtml: boolean;
  isMarkdown: boolean;
  rawContent: string;
}

export interface ParaBackupTaskListEntry {
  id: string;
  title: string;
  tasks: GoogleTaskItem[];
}

export interface ParaBackupPayload {
  version: '1.0';
  app: 'para-workspace';
  exportedAt: string;
  notesCount: number;
  taskListsCount: number;
  notes: ParaBackupNoteEntry[];
  taskLists: ParaBackupTaskListEntry[];
}

/** 將整個 PARA 系統筆記（含 Metadata）與 Google Tasks 清單打包為單一 JSON 備份 */
export async function buildParaBackupPayload(
  token: string,
  files: ParaDriveFile[],
  onProgress?: (message: string) => void
): Promise<ParaBackupPayload> {
  const notes: ParaBackupNoteEntry[] = [];
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    onProgress?.(`正在備份筆記 (${i + 1}/${files.length})：${file.name}`);
    try {
      const rawContent = await readMarkdownFile(token, file.id);
      notes.push({
        id: file.id,
        name: file.name,
        bucket: file.bucket,
        mimeType: file.mimeType,
        modifiedTime: file.modifiedTime,
        isHtml: file.isHtml,
        isMarkdown: file.isMarkdown,
        rawContent,
      });
    } catch (err) {
      console.warn(`備份筆記失敗 (${file.name}):`, err);
    }
  }

  onProgress?.('正在讀取 Google Tasks 待辦清單...');
  let taskLists: ParaBackupTaskListEntry[] = [];
  try {
    const lists: GoogleTaskList[] = await listTaskLists(token);
    const listResults = await Promise.all(
      lists.map(async (list) => {
        try {
          const tasks = await listTasks(token, list.id);
          return { id: list.id, title: list.title, tasks };
        } catch {
          return { id: list.id, title: list.title, tasks: [] };
        }
      })
    );
    taskLists = listResults;
  } catch (err) {
    console.warn('讀取 Google Tasks 失敗，略過任務備份:', err);
  }

  return {
    version: '1.0',
    app: 'para-workspace',
    exportedAt: new Date().toISOString(),
    notesCount: notes.length,
    taskListsCount: taskLists.length,
    notes,
    taskLists,
  };
}

/** 觸發瀏覽器下載 JSON 備份檔案 */
export function downloadBackupJson(payload: ParaBackupPayload): string {
  const dateTag = new Date().toISOString().slice(0, 10);
  const fileName = `para-backup-${dateTag}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return fileName;
}

/** 從備份 JSON 還原筆記至 Google Drive（遇同名檔案自動加上還原時間戳記，不覆蓋現有資料） */
export async function restoreParaBackupNotes(
  token: string,
  folderMap: ParaFolderMap,
  existingFiles: ParaDriveFile[],
  payload: ParaBackupPayload,
  onProgress?: (message: string) => void
): Promise<{ restored: number; failed: number }> {
  let restored = 0;
  let failed = 0;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const existingNamesByBucket = new Map<ParaBucket, Set<string>>();
  for (const f of existingFiles) {
    const set = existingNamesByBucket.get(f.bucket) ?? new Set<string>();
    set.add(f.name);
    existingNamesByBucket.set(f.bucket, set);
  }

  for (let i = 0; i < payload.notes.length; i += 1) {
    const entry = payload.notes[i];
    const targetFolderId =
      folderMap.folders[entry.bucket] ?? folderMap.folders.inbox;
    onProgress?.(
      `正在還原筆記 (${i + 1}/${payload.notes.length})：${entry.name}`
    );

    const bucketNames =
      existingNamesByBucket.get(entry.bucket) ?? new Set<string>();
    let targetName = entry.name;
    if (bucketNames.has(targetName)) {
      const dotIdx = targetName.lastIndexOf('.');
      targetName =
        dotIdx > 0
          ? `${targetName.slice(0, dotIdx)}_還原_${stamp}${targetName.slice(dotIdx)}`
          : `${targetName}_還原_${stamp}`;
    }
    bucketNames.add(targetName);
    existingNamesByBucket.set(entry.bucket, bucketNames);

    try {
      if (entry.isHtml) {
        await createHtmlFile(token, targetFolderId, targetName, entry.rawContent);
      } else {
        await createMarkdownFile(
          token,
          targetFolderId,
          targetName,
          entry.rawContent
        );
      }
      restored += 1;
    } catch (err) {
      console.error(`還原筆記失敗 (${entry.name}):`, err);
      failed += 1;
    }
  }

  return { restored, failed };
}

export function isAutoCloudBackupEnabled(): boolean {
  try {
    const val = localStorage.getItem(AUTO_BACKUP_ENABLED_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setAutoCloudBackupEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_BACKUP_ENABLED_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

export function getLastCloudBackupTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(LAST_CLOUD_BACKUP_TS_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function setLastCloudBackupTimestamp(ts: number): void {
  try {
    localStorage.setItem(LAST_CLOUD_BACKUP_TS_KEY, String(ts));
  } catch {
    // ignore storage errors
  }
}

/** 檢查是否距離上次雲端備份已超過 3 天（72 小時） */
export async function checkAndRunAutoCloudBackup(
  token: string,
  folderMap: ParaFolderMap,
  files: ParaDriveFile[]
): Promise<{ executed: boolean; file?: DriveBackupFileSummary }> {
  if (!isAutoCloudBackupEnabled() || files.length === 0) {
    return { executed: false };
  }
  const now = Date.now();
  const localLast = getLastCloudBackupTimestamp();
  if (localLast && now - localLast < AUTO_BACKUP_INTERVAL_MS) {
    return { executed: false };
  }

  // 再比對 Google Drive _Backups 資料夾內最新備份時間，避免換裝置重複備份
  const existing = await listDriveBackups(token, folderMap.backupsId);
  const latestRemote = existing
    .filter((f) => f.name.startsWith('para-backup-') && f.name.endsWith('.json'))
    .map((f) => (f.modifiedTime ? Date.parse(f.modifiedTime) : 0))
    .filter((t) => Number.isFinite(t) && t > 0)
    .sort((a, b) => b - a)[0];

  if (latestRemote && now - latestRemote < AUTO_BACKUP_INTERVAL_MS) {
    setLastCloudBackupTimestamp(latestRemote);
    return { executed: false };
  }

  const uploaded = await runCloudBackupToDrive(token, folderMap, files);
  return { executed: true, file: uploaded };
}

/** 立即打包所有資料並上傳至 Google Drive PARA_System/_Backups/ */
export async function runCloudBackupToDrive(
  token: string,
  folderMap: ParaFolderMap,
  files: ParaDriveFile[],
  onProgress?: (message: string) => void
): Promise<DriveBackupFileSummary> {
  const payload = await buildParaBackupPayload(token, files, onProgress);
  const dateTag = new Date().toISOString().slice(0, 10);
  const fileName = `para-backup-${dateTag}.json`;
  onProgress?.(`正在上傳至 Google 雲端硬碟 (_Backups/${fileName})...`);
  const uploaded = await uploadDriveBackupJson(
    token,
    folderMap.backupsId,
    fileName,
    JSON.stringify(payload, null, 2)
  );
  setLastCloudBackupTimestamp(Date.now());
  return uploaded;
}

/** 直接從 Google Drive _Backups/ 指定檔案讀取並還原 */
export async function restoreFromDriveBackupFile(
  token: string,
  folderMap: ParaFolderMap,
  existingFiles: ParaDriveFile[],
  backupFileId: string,
  onProgress?: (message: string) => void
): Promise<{ restored: number; failed: number }> {
  onProgress?.('正在從 Google Drive 讀取備份快照...');
  const raw = await readMarkdownFile(token, backupFileId);
  const parsed = JSON.parse(raw) as ParaBackupPayload;
  if (parsed.app !== 'para-workspace' || !Array.isArray(parsed.notes)) {
    throw new Error('非有效的 PARA 備份 JSON 檔案');
  }
  return restoreParaBackupNotes(
    token,
    folderMap,
    existingFiles,
    parsed,
    onProgress
  );
}
