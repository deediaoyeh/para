import type { ParaDriveFile, ParaNoteMeta } from '../types/para';

export interface LocalDataStatus {
  portable: boolean;
  dataDir?: string;
  lastWrittenAt?: string | null;
}

export interface LocalSnapshotNote {
  id: string;
  name: string;
  bucket: string;
  modifiedTime?: string;
  rawContent?: string;
  meta?: ParaNoteMeta;
}

export async function getLocalDataStatus(): Promise<LocalDataStatus> {
  try {
    const res = await fetch('/api/local-data/status', {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return { portable: false };
    const data = (await res.json()) as LocalDataStatus;
    return data?.portable ? data : { portable: false };
  } catch {
    return { portable: false };
  }
}

export async function writeLocalNoteFile(params: {
  file: ParaDriveFile;
  rawContent: string;
  meta: ParaNoteMeta;
}): Promise<{ ok: boolean; writtenAt?: string }> {
  try {
    const res = await fetch('/api/local-data/write-note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: params.file.id,
        name: params.file.name,
        bucket: params.file.bucket,
        modifiedTime: params.file.modifiedTime,
        rawContent: params.rawContent,
        meta: params.meta,
      }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; writtenAt?: string };
  } catch {
    return { ok: false };
  }
}

export async function writeLocalWorkspaceIndex(params: {
  files: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
}): Promise<{ ok: boolean; writtenAt?: string; dataDir?: string }> {
  try {
    const res = await fetch('/api/local-data/write-index', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exportedAt: new Date().toISOString(),
        files: params.files.map((f) => ({
          id: f.id,
          name: f.name,
          bucket: f.bucket,
          mimeType: f.mimeType,
          modifiedTime: f.modifiedTime,
          meta: params.metaMap[f.id] ?? {},
        })),
      }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      writtenAt?: string;
      dataDir?: string;
    };
  } catch {
    return { ok: false };
  }
}
