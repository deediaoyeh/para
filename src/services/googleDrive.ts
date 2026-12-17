import {
  PARA_BUCKETS,
  type ParaBucket,
  type ParaDriveFile,
  type ParaFolderMap,
  type UploadedDriveAttachment,
} from '../types/para';
import { googleFetch } from './googleAuth';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const ROOT_FOLDER_NAME = 'PARA_System';
const ATTACHMENTS_FOLDER_NAME = '_Attachments';
const BACKUPS_FOLDER_NAME = '_Backups';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function findFolderByName(
  token: string,
  name: string,
  parentId?: string
): Promise<string | null> {
  const parentFilter = parentId ? `'${parentId}' in parents` : `'root' in parents`;
  const q = encodeURIComponent(
    `name = '${name}' and mimeType = '${FOLDER_MIME}' and ${parentFilter} and trashed = false`
  );
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name)&spaces=drive`,
    token
  );
  if (!res.ok) {
    throw new Error(`查詢資料夾失敗 (${res.status})`);
  }
  const data = (await res.json()) as { files?: { id: string; name: string }[] };
  return data.files?.[0]?.id ?? null;
}

async function createFolder(
  token: string,
  name: string,
  parentId?: string
): Promise<string> {
  const body: Record<string, unknown> = {
    name,
    mimeType: FOLDER_MIME,
  };
  if (parentId) {
    body.parents = [parentId];
  }

  const res = await googleFetch(`${DRIVE_API}/files`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`建立資料夾 ${name} 失敗 (${res.status})`);
  }
  const data = (await res.json()) as { id: string };
  return data.id;
}

export async function ensureParaFolders(token: string): Promise<ParaFolderMap> {
  let rootId = await findFolderByName(token, ROOT_FOLDER_NAME);
  if (!rootId) {
    rootId = await createFolder(token, ROOT_FOLDER_NAME);
  }

  let attachmentsId = await findFolderByName(
    token,
    ATTACHMENTS_FOLDER_NAME,
    rootId
  );
  if (!attachmentsId) {
    attachmentsId = await createFolder(token, ATTACHMENTS_FOLDER_NAME, rootId);
  }

  let backupsId = await findFolderByName(
    token,
    BACKUPS_FOLDER_NAME,
    rootId
  );
  if (!backupsId) {
    backupsId = await createFolder(token, BACKUPS_FOLDER_NAME, rootId);
  }

  const folderEntries = await Promise.all(
    PARA_BUCKETS.map(async (b) => {
      let id = await findFolderByName(token, b.folderName, rootId);
      if (!id) {
        id = await createFolder(token, b.folderName, rootId);
      }
      return [b.key, id] as const;
    })
  );

  const folders = Object.fromEntries(folderEntries) as Record<ParaBucket, string>;
  return { rootId, attachmentsId, backupsId, folders };
}

export async function listBucketFiles(
  token: string,
  folderId: string,
  bucket: ParaBucket
): Promise<ParaDriveFile[]> {
  const q = encodeURIComponent(
    `'${folderId}' in parents and mimeType != '${FOLDER_MIME}' and trashed = false`
  );
  const fields = encodeURIComponent(
    'files(id,name,mimeType,modifiedTime,webViewLink)'
  );
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=100`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取資料夾檔案失敗 (${res.status})`);
  }
  const data = (await res.json()) as {
    files?: {
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      webViewLink?: string;
    }[];
  };

  return (data.files ?? []).map((f) => {
    const lower = f.name.toLowerCase();
    const isHtml =
      lower.endsWith('.html') ||
      lower.endsWith('.htm') ||
      f.mimeType === 'text/html';
    const isMarkdown =
      !isHtml &&
      (lower.endsWith('.md') ||
        f.mimeType === 'text/markdown' ||
        f.mimeType === 'text/plain');
    return {
      ...f,
      bucket,
      isMarkdown,
      isHtml,
    };
  });
}

export async function readMarkdownFile(
  token: string,
  fileId: string
): Promise<string> {
  const res = await googleFetch(`${DRIVE_API}/files/${fileId}?alt=media`, token);
  if (!res.ok) {
    throw new Error(`讀取筆記內容失敗 (${res.status})`);
  }
  return res.text();
}

export async function createMarkdownFile(
  token: string,
  folderId: string,
  fileName: string,
  content: string
): Promise<ParaDriveFile & { bucket: ParaBucket }> {
  const normalizedName = fileName.endsWith('.md') ? fileName : `${fileName}.md`;
  const metadata = {
    name: normalizedName,
    parents: [folderId],
    mimeType: 'text/markdown',
  };

  const boundary = 'para_boundary_' + Math.random().toString(36).slice(2);
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/markdown; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    throw new Error(`建立筆記失敗 (${res.status})`);
  }

  const created = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    webViewLink?: string;
  };

  return {
    ...created,
    bucket: 'inbox',
    isMarkdown: true,
    isHtml: false,
  };
}

export async function createHtmlFile(
  token: string,
  folderId: string,
  fileName: string,
  htmlContent: string
): Promise<ParaDriveFile & { bucket: ParaBucket }> {
  const normalizedName = fileName.toLowerCase().endsWith('.html')
    ? fileName
    : `${fileName}.html`;
  const metadata = {
    name: normalizedName,
    parents: [folderId],
    mimeType: 'text/html',
  };

  const boundary = 'para_html_boundary_' + Math.random().toString(36).slice(2);
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/html; charset=UTF-8\r\n\r\n` +
    `${htmlContent}\r\n` +
    `--${boundary}--`;

  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    throw new Error(`建立 HTML 筆記失敗 (${res.status})`);
  }

  const created = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    modifiedTime?: string;
    webViewLink?: string;
  };

  return {
    ...created,
    bucket: 'inbox',
    isMarkdown: false,
    isHtml: true,
  };
}

export async function updateHtmlFile(
  token: string,
  fileId: string,
  htmlContent: string
): Promise<void> {
  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files/${fileId}?uploadType=media`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'text/html; charset=UTF-8' },
      body: htmlContent,
    }
  );
  if (!res.ok) {
    throw new Error(`儲存 HTML 筆記失敗 (${res.status})`);
  }
}

export async function uploadAttachmentFile(
  token: string,
  attachmentsFolderId: string,
  file: File
): Promise<UploadedDriveAttachment> {
  const safeName = `${Date.now()}_${file.name}`;
  const mimeType = file.type || 'application/octet-stream';
  const metadata = {
    name: safeName,
    parents: [attachmentsFolderId],
    mimeType,
  };

  const boundary = 'para_bin_boundary_' + Math.random().toString(36).slice(2);
  const multipartBlob = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      file,
      `\r\n--${boundary}--`,
    ],
    { type: `multipart/related; boundary=${boundary}` }
  );

  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBlob,
    }
  );

  if (!res.ok) {
    throw new Error(`上傳檔案「${file.name}」至雲端硬碟失敗 (${res.status})`);
  }

  const uploaded = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    webViewLink?: string;
  };

  return {
    id: uploaded.id,
    name: file.name,
    mimeType: uploaded.mimeType || mimeType,
    size: Number(uploaded.size ?? file.size),
    webViewLink:
      uploaded.webViewLink ||
      `https://drive.google.com/file/d/${uploaded.id}/view`,
  };
}

export async function fetchDriveFileBlobUrl(
  token: string,
  fileId: string
): Promise<string> {
  const res = await googleFetch(`${DRIVE_API}/files/${fileId}?alt=media`, token);
  if (!res.ok) {
    throw new Error(`讀取雲端媒體失敗 (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

/** 公開唯讀模式免登入透過 API Key 下載公開圖片為穩定的 Blob URL（避免 Drive thumbnail 破圖） */
export async function fetchPublicDriveImageBlobUrl(
  fileId: string,
  apiKey: string
): Promise<string> {
  const res = await fetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(apiKey)}`
  );
  if (!res.ok) {
    throw new Error(`讀取公開圖片失敗 (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

/** 下載 Google Drive 檔案二進位內容與原始檔名/MIME（用於打包匯出至 Obsidian） */
export async function downloadDriveFileBlob(
  token: string,
  fileId: string
): Promise<{ blob: Blob; mimeType: string; name?: string }> {
  const [metaRes, mediaRes] = await Promise.all([
    googleFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=name,mimeType`, token),
    googleFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, token),
  ]);
  if (!mediaRes.ok) {
    throw new Error(`下載雲端附件失敗 (${mediaRes.status})`);
  }
  const blob = await mediaRes.blob();
  let name: string | undefined;
  let mimeType = blob.type || 'application/octet-stream';
  if (metaRes.ok) {
    const meta = (await metaRes.json()) as { name?: string; mimeType?: string };
    name = meta.name;
    if (meta.mimeType) mimeType = meta.mimeType;
  }
  return { blob, mimeType, name };
}

export async function updateMarkdownFile(
  token: string,
  fileId: string,
  content: string
): Promise<void> {
  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files/${fileId}?uploadType=media`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'text/markdown; charset=UTF-8' },
      body: content,
    }
  );
  if (!res.ok) {
    throw new Error(`儲存筆記失敗 (${res.status})`);
  }
}

/** 更新 Google Drive 檔案的 description 欄位（用於公開唯讀分享免觸發 alt=media 風控） */
export async function updateDriveFileDescription(
  token: string,
  fileId: string,
  description: string
): Promise<void> {
  const safeDesc = description.length > 60000 ? description.slice(0, 60000) : description;
  const res = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: safeDesc }),
    }
  );
  if (!res.ok) {
    console.warn(`更新公開快取 description 失敗 (${res.status})`);
  }
}

export async function moveDriveFile(
  token: string,
  fileId: string,
  fromFolderId: string,
  toFolderId: string
): Promise<void> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${fileId}?addParents=${toFolderId}&removeParents=${fromFolderId}&fields=id,parents`,
    token,
    { method: 'PATCH' }
  );
  if (!res.ok) {
    throw new Error(`移動檔案失敗 (${res.status})`);
  }
}

export async function renameDriveFile(
  token: string,
  fileId: string,
  newName: string
): Promise<string> {
  const res = await googleFetch(`${DRIVE_API}/files/${fileId}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });
  if (!res.ok) {
    throw new Error(`重新命名失敗 (${res.status})`);
  }
  return newName;
}

export async function trashDriveFile(
  token: string,
  fileId: string
): Promise<void> {
  const res = await googleFetch(`${DRIVE_API}/files/${fileId}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  if (!res.ok) {
    throw new Error(`刪除檔案失敗 (${res.status})`);
  }
}

export async function deleteDriveFilePermanently(
  token: string,
  fileId: string
): Promise<void> {
  const res = await googleFetch(`${DRIVE_API}/files/${fileId}`, token, {
    method: 'DELETE',
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`永久刪除雲端檔案失敗 (${res.status})`);
  }
}

const SECURITY_FILE_NAME = '_security.json';

export async function readSecurityConfigFile(
  token: string,
  rootFolderId: string
): Promise<{ fileId: string; raw: string } | null> {
  const q = encodeURIComponent(
    `name = '${SECURITY_FILE_NAME}' and '${rootFolderId}' in parents and trashed = false`
  );
  const listRes = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id)&spaces=drive`,
    token
  );
  if (!listRes.ok) {
    throw new Error(`查詢安全設定檔失敗 (${listRes.status})`);
  }
  const listData = (await listRes.json()) as { files?: { id: string }[] };
  const fileId = listData.files?.[0]?.id;
  if (!fileId) return null;

  const contentRes = await googleFetch(
    `${DRIVE_API}/files/${fileId}?alt=media`,
    token
  );
  if (!contentRes.ok) {
    throw new Error(`讀取安全設定檔失敗 (${contentRes.status})`);
  }
  return { fileId, raw: await contentRes.text() };
}

export async function saveSecurityConfigFile(
  token: string,
  rootFolderId: string,
  jsonContent: string,
  existingFileId?: string
): Promise<string> {
  if (existingFileId) {
    const patchRes = await googleFetch(
      `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=media`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: jsonContent,
      }
    );
    if (!patchRes.ok) {
      throw new Error(`更新安全設定檔失敗 (${patchRes.status})`);
    }
    return existingFileId;
  }

  const metadata = {
    name: SECURITY_FILE_NAME,
    parents: [rootFolderId],
    mimeType: 'application/json',
  };
  const boundary = 'para_sec_boundary_' + Math.random().toString(36).slice(2);
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const postRes = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (!postRes.ok) {
    throw new Error(`建立安全設定檔失敗 (${postRes.status})`);
  }
  const created = (await postRes.json()) as { id: string };
  return created.id;
}

export async function setDriveFilePublicReadable(
  token: string,
  fileId: string,
  isPublic: boolean
): Promise<void> {
  if (isPublic) {
    const res = await googleFetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'reader', type: 'anyone' }),
      }
    );
    if (!res.ok) {
      throw new Error(`開啟公開唯讀權限失敗 (${res.status})`);
    }
    return;
  }

  const listRes = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,type)`,
    token
  );
  if (!listRes.ok) return;
  const data = (await listRes.json()) as {
    permissions?: { id: string; type: string }[];
  };
  const anyonePerms = (data.permissions ?? []).filter(
    (p) => p.type === 'anyone'
  );
  for (const perm of anyonePerms) {
    await googleFetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(perm.id)}`,
      token,
      { method: 'DELETE' }
    );
  }
}

export async function readPublicDriveFile(
  fileId: string,
  apiKey: string,
  fallbackToken?: string | null
): Promise<{ name: string; mimeType: string; modifiedTime?: string; raw: string }> {
  // 若本人瀏覽器已有有效 OAuth Token，優先使用授權端點，避免純 API Key 觸發 Google 匿名風控
  if (fallbackToken) {
    try {
      const authHeaders = { Authorization: `Bearer ${fallbackToken}` };
      const [mRes, cRes] = await Promise.all([
        fetch(
          `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=name,mimeType,modifiedTime`,
          { headers: authHeaders }
        ),
        fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
          headers: authHeaders,
        }),
      ]);
      if (mRes.ok && cRes.ok) {
        const meta = (await mRes.json()) as {
          name: string;
          mimeType: string;
          modifiedTime?: string;
        };
        const raw = await cRes.text();
        return {
          name: meta.name,
          mimeType: meta.mimeType,
          modifiedTime: meta.modifiedTime,
          raw,
        };
      }
    } catch {
      // 失敗則繼續嘗試公開 API Key
    }
  }

  const keyParam = `key=${encodeURIComponent(apiKey)}`;
  const metaUrl = `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=name,mimeType,modifiedTime,description&${keyParam}`;
  const mediaUrl = `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&${keyParam}`;

  const metaRes = await fetch(metaUrl);
  if (!metaRes.ok) {
    if (metaRes.status === 404 || metaRes.status === 403) {
      throw new Error('此專案尚未開放公開唯讀檢視，或連結已失效。');
    }
    throw new Error(`讀取公開專案失敗 (${metaRes.status})`);
  }

  const meta = (await metaRes.json()) as {
    name: string;
    mimeType: string;
    modifiedTime?: string;
    description?: string;
  };

  if (meta.description && meta.description.trim().length > 0) {
    return {
      name: meta.name,
      mimeType: meta.mimeType,
      modifiedTime: meta.modifiedTime,
      raw: meta.description,
    };
  }

  try {
    const mediaRes = await fetch(mediaUrl);
    if (mediaRes.ok) {
      const raw = await mediaRes.text();
      return {
        name: meta.name,
        mimeType: meta.mimeType,
        modifiedTime: meta.modifiedTime,
        raw,
      };
    }
  } catch {
    // 匿名 alt=media 遭 Google 風控阻擋時引導擁有者重存一次即可同步 description
  }

  throw new Error(
    'Google 暫時限制匿名下載此檔案內容，請專案擁有者在系統內開啟此專案並按一次「儲存」（或重新開啟唯讀分享），即可永久解決。'
  );
}

export interface GoogleDocSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export async function listGoogleDocs(
  token: string,
  searchQuery = ''
): Promise<GoogleDocSummary[]> {
  const escaped = searchQuery.trim().replace(/'/g, "\\'");
  const nameFilter = escaped ? ` and name contains '${escaped}'` : '';
  const q = encodeURIComponent(
    `mimeType = 'application/vnd.google-apps.document' and trashed = false${nameFilter}`
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=30`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取 Google 文件清單失敗 (${res.status})`);
  }
  const data = (await res.json()) as { files?: GoogleDocSummary[] };
  return data.files ?? [];
}

/** 匯出 Google 文件為 HTML 並萃取 <body> 內容與淨化多餘樣式 */
export async function exportGoogleDocAsHtml(
  token: string,
  docId: string
): Promise<string> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(docId)}/export?mimeType=text/html`,
    token
  );
  if (!res.ok) {
    throw new Error(`匯出 Google 文件內容失敗 (${res.status})`);
  }
  const rawHtml = await res.text();
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  // 清除 Google Docs 匯出時自帶的 inline font-family / margin / span 空樣式，保留語意標籤與圖片
  doc.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
    el.removeAttribute('style');
  });
  return doc.body?.innerHTML?.trim() || '<p><br></p>';
}

export interface DriveBackupFileSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

/** 列出 Google Drive PARA_System/_Backups/ 內的所有備份檔案 */
export async function listDriveBackups(
  token: string,
  backupsFolderId: string
): Promise<DriveBackupFileSummary[]> {
  const q = encodeURIComponent(
    `'${backupsFolderId}' in parents and trashed = false`
  );
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,modifiedTime,size,webViewLink)&orderBy=modifiedTime%20desc&pageSize=30`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取雲端備份清單失敗 (${res.status})`);
  }
  const data = (await res.json()) as { files?: DriveBackupFileSummary[] };
  return data.files ?? [];
}

/** 上傳或更新備份 JSON 檔案至 Google Drive PARA_System/_Backups/ */
export async function uploadDriveBackupJson(
  token: string,
  backupsFolderId: string,
  fileName: string,
  jsonText: string
): Promise<DriveBackupFileSummary> {
  const escaped = fileName.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `'${backupsFolderId}' in parents and name = '${escaped}' and trashed = false`
  );
  const searchRes = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=1`,
    token
  );
  let existingId: string | undefined;
  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as {
      files?: Array<{ id: string; name: string }>;
    };
    existingId = searchData.files?.[0]?.id;
  }

  if (existingId) {
    const updateRes = await googleFetch(
      `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingId)}?uploadType=media&fields=id,name,modifiedTime,size,webViewLink`,
      token,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: jsonText,
      }
    );
    if (!updateRes.ok) {
      throw new Error(`更新雲端備份失敗 (${updateRes.status})`);
    }
    return (await updateRes.json()) as DriveBackupFileSummary;
  }

  const metadata = {
    name: fileName,
    parents: [backupsFolderId],
    mimeType: 'application/json',
  };
  const boundary = 'para_backup_boundary_' + Math.random().toString(36).slice(2);
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonText}\r\n` +
    `--${boundary}--`;

  const createRes = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  if (!createRes.ok) {
    throw new Error(`上傳雲端備份失敗 (${createRes.status})`);
  }
  return (await createRes.json()) as DriveBackupFileSummary;
}

export interface DriveBrowserItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

/** 瀏覽 Google Drive 指定資料夾內容（或搜尋關鍵字），資料夾排於最前 */
export async function listDriveFolderItems(
  token: string,
  folderId = 'root',
  query = ''
): Promise<DriveBrowserItem[]> {
  const trimmed = query.trim();
  const qRaw = trimmed
    ? `name contains '${trimmed.replace(/'/g, "\\'")}' and trashed = false`
    : `'${folderId}' in parents and trashed = false`;
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(
      qRaw
    )}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&orderBy=folder,name&pageSize=100`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取 Google Drive 資料夾失敗 (${res.status})`);
  }
  const data = (await res.json()) as { files?: DriveBrowserItem[] };
  return data.files ?? [];
}

/** 遞迴收集 Google Drive 資料夾內的所有檔案（排除資料夾本身，上限預設 150 檔） */
export async function listDriveFolderFilesRecursive(
  token: string,
  rootFolderId: string,
  maxFiles = 150
): Promise<DriveBrowserItem[]> {
  const collected: DriveBrowserItem[] = [];
  const queue: string[] = [rootFolderId];
  const visited = new Set<string>();

  while (queue.length > 0 && collected.length < maxFiles) {
    const currentId = queue.shift()!;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const items = await listDriveFolderItems(token, currentId);
    for (const item of items) {
      if (item.mimeType === FOLDER_MIME) {
        queue.push(item.id);
      } else {
        collected.push(item);
        if (collected.length >= maxFiles) break;
      }
    }
  }
  return collected;
}

export interface DriveRevisionSummary {
  id: string;
  modifiedTime?: string;
  size?: string;
  lastModifyingUser?: { displayName?: string };
}

/** 列出 Google Drive 單一檔案的所有歷史修訂版本（由新到舊） */
export async function listFileRevisions(
  token: string,
  fileId: string
): Promise<DriveRevisionSummary[]> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/revisions?fields=revisions(id,modifiedTime,size,lastModifyingUser(displayName))&pageSize=100`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取檔案歷史版本失敗 (${res.status})`);
  }
  const data = (await res.json()) as { revisions?: DriveRevisionSummary[] };
  return [...(data.revisions ?? [])].reverse();
}

/** 讀取指定歷史版本的原始檔案內容 */
export async function readFileRevision(
  token: string,
  fileId: string,
  revisionId: string
): Promise<string> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/revisions/${encodeURIComponent(revisionId)}?alt=media`,
    token
  );
  if (!res.ok) {
    throw new Error(`讀取歷史版本內容失敗 (${res.status})`);
  }
  return await res.text();
}

/** 列出 Google Drive 垃圾桶中的筆記檔案（供誤刪救回） */
export async function listTrashedParaFiles(
  token: string
): Promise<{ id: string; name: string; mimeType: string; modifiedTime?: string }[]> {
  const q = encodeURIComponent(
    "trashed = true and (mimeType = 'text/html' or mimeType = 'text/markdown' or mimeType = 'text/plain')"
  );
  const res = await googleFetch(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,modifiedTime)&orderBy=modifiedTime desc&pageSize=50&spaces=drive`,
    token
  );
  if (!res.ok) {
    throw new Error(`查詢雲端垃圾桶失敗 (${res.status})`);
  }
  const data = (await res.json()) as {
    files?: { id: string; name: string; mimeType: string; modifiedTime?: string }[];
  };
  return data.files ?? [];
}

/** 將雲端垃圾桶中的檔案還原（取消刪除） */
export async function untrashDriveFile(
  token: string,
  fileId: string
): Promise<void> {
  const res = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: false }),
    }
  );
  if (!res.ok) {
    throw new Error(`還原垃圾桶檔案失敗 (${res.status})`);
  }
}
