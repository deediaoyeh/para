import JSZip from 'jszip';
import type {
  GoogleTaskItem,
  ParaDriveFile,
  ParaNoteMeta,
} from '../types/para';
import {
  downloadDriveFileBlob,
  readMarkdownFile,
} from './googleDrive';
import { extractAllNoteAssets } from '../utils/htmlAttachments';
import { parseHtmlWithMeta } from '../utils/htmlMeta';
import { parseMarkdownWithFrontmatter } from '../utils/frontmatter';
import { stripFileExtension } from '../utils/paraHelpers';

// ── File System Access API 型別補充 ──
interface FileSystemPermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

interface DirHandleWithPermission extends FileSystemDirectoryHandle {
  queryPermission?: (
    desc?: FileSystemPermissionDescriptor
  ) => Promise<PermissionState>;
  requestPermission?: (
    desc?: FileSystemPermissionDescriptor
  ) => Promise<PermissionState>;
}

const IDB_NAME = 'para_obsidian_handles';
const IDB_STORE = 'handles';
const IDB_KEY = 'vault_dir';

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showDirectoryPicker' in window &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === 'function'
  );
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getSavedObsidianVaultHandle(): Promise<DirHandleWithPermission | null> {
  try {
    const db = await openHandleDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () =>
        resolve((req.result as DirHandleWithPermission) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveObsidianVaultHandle(
  handle: DirHandleWithPermission
): Promise<void> {
  const db = await openHandleDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function pickObsidianVaultDirectory(): Promise<DirHandleWithPermission> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: {
        id?: string;
        mode?: 'read' | 'readwrite';
      }) => Promise<DirHandleWithPermission>;
    }
  ).showDirectoryPicker;
  const handle = await picker({ id: 'para-obsidian-vault', mode: 'readwrite' });
  await saveObsidianVaultHandle(handle);
  return handle;
}

export async function ensureObsidianVaultDirectory(
  forceRepick = false
): Promise<DirHandleWithPermission> {
  if (!forceRepick) {
    const saved = await getSavedObsidianVaultHandle();
    if (saved) {
      try {
        const perm =
          (await saved.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
        if (perm === 'granted') return saved;
        const reqPerm =
          (await saved.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
        if (reqPerm === 'granted') return saved;
      } catch {
        // 若儲存的 handle 失效，改為重新選取
      }
    }
  }
  return pickObsidianVaultDirectory();
}

// ── 檔名與 YAML 安全清理 ──
function sanitizeFileName(raw: string): string {
  return (
    raw
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim() || 'untitled'
  );
}

function guessExtensionFromMime(mimeType: string): string {
  const map: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'application/pdf': '.pdf',
    'video/mp4': '.mp4',
    'text/plain': '.txt',
  };
  return map[mimeType.toLowerCase()] || '';
}

function yamlEscape(val: string): string {
  if (!val) return '""';
  if (/[:#[\]{}&*!|>'"%@`\n]/.test(val)) {
    return JSON.stringify(val);
  }
  return val;
}

// ── HTML 轉 Obsidian Markdown ──
export function htmlToObsidianMarkdown(
  html: string,
  assetPathMap: Map<string, string>
): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');

  const renderChildren = (node: Node): string =>
    Array.from(node.childNodes).map(renderNode).join('');

  const renderNode = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    // 處理內嵌 Drive 圖片
    const driveFileId = el.getAttribute('data-drive-file-id');
    if (driveFileId) {
      const localPath = assetPathMap.get(driveFileId);
      if (localPath) return `\n![[${localPath}]]\n`;
      return `\n![圖片](https://drive.google.com/file/d/${driveFileId}/view)\n`;
    }

    // 處理內嵌 Drive 影片或附件卡片
    const driveVideoId = el.getAttribute('data-drive-video-id');
    if (driveVideoId) {
      const localPath = assetPathMap.get(driveVideoId);
      if (localPath) return `\n![[${localPath}]]\n`;
    }
    const driveAttId = el.getAttribute('data-drive-attachment-id');
    if (driveAttId) {
      const localPath = assetPathMap.get(driveAttId);
      if (localPath) return `\n- 📎 [[${localPath}]]\n`;
    }

    // 處理 YouTube 嵌入
    if (el.hasAttribute('data-youtube-video')) {
      const src = el.getAttribute('data-src') || el.querySelector('iframe')?.getAttribute('src') || '';
      const vidMatch = src.match(/embed\/([A-Za-z0-9_-]{6,})/);
      const url = vidMatch
        ? `https://www.youtube.com/watch?v=${vidMatch[1]}`
        : src;
      return url ? `\n- 🎬 [YouTube 影片](${url})\n` : '';
    }

    if (tag === 'img') {
      const src = el.getAttribute('src') || '';
      const alt = el.getAttribute('alt') || '圖片';
      const idMatch = src.match(/[?&]id=([A-Za-z0-9_-]+)/);
      if (idMatch && assetPathMap.has(idMatch[1])) {
        return `\n![[${assetPathMap.get(idMatch[1])}]]\n`;
      }
      return src ? `![${alt}](${src})` : '';
    }

    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n---\n\n';
    if (tag === 'h1') return `# ${renderChildren(el).trim()}\n\n`;
    if (tag === 'h2') return `## ${renderChildren(el).trim()}\n\n`;
    if (tag === 'h3') return `### ${renderChildren(el).trim()}\n\n`;
    if (tag === 'h4') return `#### ${renderChildren(el).trim()}\n\n`;
    if (tag === 'strong' || tag === 'b') {
      const inner = renderChildren(el).trim();
      return inner ? `**${inner}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const inner = renderChildren(el).trim();
      return inner ? `*${inner}*` : '';
    }
    if (tag === 's' || tag === 'del' || tag === 'strike') {
      const inner = renderChildren(el).trim();
      return inner ? `~~${inner}~~` : '';
    }
    if (tag === 'u') {
      const inner = renderChildren(el).trim();
      return inner ? `<u>${inner}</u>` : '';
    }
    if (tag === 'mark') {
      const inner = renderChildren(el).trim();
      return inner ? `==${inner}==` : '';
    }
    if (tag === 'code') {
      if (el.parentElement?.tagName.toLowerCase() === 'pre') {
        return el.textContent || '';
      }
      return `\`${el.textContent || ''}\``;
    }
    if (tag === 'pre') {
      return `\n\`\`\`\n${(el.textContent || '').trim()}\n\`\`\`\n\n`;
    }
    if (tag === 'blockquote') {
      const lines = renderChildren(el)
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      return `${lines}\n\n`;
    }
    if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      const text = renderChildren(el).trim() || href;
      return href ? `[${text}](${href})` : text;
    }
    if (tag === 'ul' || tag === 'ol') {
      const isOrdered = tag === 'ol';
      const items = Array.from(el.children).map((li, idx) => {
        const isTask =
          li.getAttribute('data-type') === 'taskItem' ||
          li.hasAttribute('data-checked');
        const checked = li.getAttribute('data-checked') === 'true';
        const content = renderChildren(li).trim().replace(/\n+/g, '\n  ');
        if (isTask) {
          return `- [${checked ? 'x' : ' '}] ${content}`;
        }
        return `${isOrdered ? `${idx + 1}.` : '-'} ${content}`;
      });
      return `${items.join('\n')}\n\n`;
    }
    if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr'));
      if (rows.length === 0) return '';
      const mdRows = rows.map((tr) => {
        const cells = Array.from(tr.children).map((td) =>
          renderChildren(td).trim().replace(/\n+/g, ' ').replace(/\|/g, '\\|')
        );
        return `| ${cells.join(' | ')} |`;
      });
      if (mdRows.length >= 1) {
        const colCount = rows[0].children.length || 1;
        const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
        mdRows.splice(1, 0, sep);
      }
      return `\n${mdRows.join('\n')}\n\n`;
    }
    if (tag === 'p') {
      const inner = renderChildren(el).trim();
      return inner ? `${inner}\n\n` : '\n';
    }
    if (tag === 'div') {
      const inner = renderChildren(el).trim();
      return inner ? `${inner}\n` : '';
    }

    return renderChildren(el);
  };

  return renderChildren(doc.body)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildObsidianFrontmatter(
  title: string,
  meta: ParaNoteMeta,
  extra?: { parentProject?: string }
): string {
  const lines: string[] = ['---'];
  lines.push(`title: ${yamlEscape(title)}`);
  lines.push(`type: ${extra?.parentProject ? 'para-subnote' : 'para-project'}`);
  if (extra?.parentProject) {
    lines.push(`parent: ${yamlEscape(`[[${extra.parentProject}]]`)}`);
  }
  lines.push(`status: ${meta.status || 'done'}`);
  if (meta.priority) lines.push(`priority: ${meta.priority}`);
  if (meta.startDate) lines.push(`startDate: ${meta.startDate}`);
  if (meta.deadline) lines.push(`deadline: ${meta.deadline}`);
  if (typeof meta.progress === 'number') lines.push(`progress: ${meta.progress}`);
  if (meta.deliverable) lines.push(`deliverable: ${yamlEscape(meta.deliverable)}`);
  if (meta.area) lines.push(`area: ${yamlEscape(meta.area)}`);
  if (meta.sourceUrl) lines.push(`sourceUrl: ${yamlEscape(meta.sourceUrl)}`);
  if (Array.isArray(meta.tags) && meta.tags.length > 0) {
    lines.push('tags:');
    for (const t of meta.tags) {
      lines.push(`  - ${yamlEscape(t)}`);
    }
  }
  lines.push(`exportedAt: ${new Date().toISOString().slice(0, 10)}`);
  lines.push('---');
  return lines.join('\n');
}

function buildObsidianSections(
  title: string,
  meta: ParaNoteMeta,
  bodyMd: string,
  options?: {
    tasks?: GoogleTaskItem[];
    childTitles?: string[];
    attachedPaths?: string[];
  }
): string {
  const parts: string[] = [`# ${title}`];

  // 備忘小卡片
  if (Array.isArray(meta.memos) && meta.memos.length > 0) {
    parts.push('## 備忘小卡片');
    for (const m of meta.memos) {
      const pinTag = m.pinned ? '📌 ' : '';
      const header = `> [!note] ${pinTag}${m.updatedAt || '備忘'}`;
      const bodyLines = m.text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
      parts.push(`${header}\n${bodyLines}`);
    }
  }

  // 里程碑
  if (Array.isArray(meta.milestones) && meta.milestones.length > 0) {
    parts.push('## 專案里程碑');
    parts.push(
      meta.milestones
        .map(
          (ms) =>
            `- [${ms.done ? 'x' : ' '}] ${ms.title}${ms.date ? ` (${ms.date})` : ''}`
        )
        .join('\n')
    );
  }

  // Google Tasks 待辦清單
  if (options?.tasks && options.tasks.length > 0) {
    parts.push('## 待辦任務清單');
    parts.push(
      options.tasks
        .map((t) => {
          const done = t.status === 'completed';
          const due = t.due ? ` 📅 ${t.due.slice(0, 10)}` : '';
          const comp =
            done && t.completed ? ` ✅ ${t.completed.slice(0, 10)}` : '';
          return `- [${done ? 'x' : ' '}] ${
            done ? `~~${t.title}~~` : t.title
          }${due}${comp}`;
        })
        .join('\n')
    );
  }

  // 筆記正文
  if (bodyMd) {
    parts.push('## 筆記內容');
    parts.push(bodyMd);
  }

  // 子事件連結
  if (options?.childTitles && options.childTitles.length > 0) {
    parts.push('## 底下子事件');
    parts.push(options.childTitles.map((c) => `- [[${c}]]`).join('\n'));
  }

  // 附件總覽
  if (options?.attachedPaths && options.attachedPaths.length > 0) {
    parts.push('## 打包附件與圖片');
    parts.push(options.attachedPaths.map((p) => `- [[${p}]]`).join('\n'));
  }

  return parts.join('\n\n') + '\n';
}

export interface ObsidianExportResult {
  mode: 'vault' | 'zip';
  targetLabel: string;
  notesCount: number;
  assetsCount: number;
  exportedSubFiles: ParaDriveFile[];
}

export async function exportProjectToObsidian(params: {
  token: string;
  projectFile: ParaDriveFile;
  projectMeta: ParaNoteMeta;
  projectBody: string;
  allFiles: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  tasks: GoogleTaskItem[];
  onProgress?: (msg: string) => void;
}): Promise<ObsidianExportResult> {
  const {
    token,
    projectFile,
    projectMeta,
    projectBody,
    allFiles,
    metaMap,
    tasks,
    onProgress,
  } = params;

  const projectTitle = stripFileExtension(projectFile.name);
  const safeProjectFolder = sanitizeFileName(projectTitle);

  // 1. 提前取得寫入權限（若支援 File System Access API，需在使用者點擊當下優先呼叫）
  let vaultDir: DirHandleWithPermission | null = null;
  if (supportsDirectoryPicker()) {
    onProgress?.('請確認 Obsidian Vault 寫入權限...');
    vaultDir = await ensureObsidianVaultDirectory(false);
  }

  // 2. 讀取所有子事件（parentId === projectFile.id）
  const childFiles = allFiles.filter(
    (f) => metaMap[f.id]?.parentId === projectFile.id
  );
  const childRecords: {
    file: ParaDriveFile;
    title: string;
    meta: ParaNoteMeta;
    body: string;
  }[] = [];

  for (let i = 0; i < childFiles.length; i += 1) {
    const cf = childFiles[i];
    onProgress?.(`讀取子事件 (${i + 1}/${childFiles.length})：${cf.name}`);
    const raw = await readMarkdownFile(token, cf.id);
    if (cf.isHtml) {
      const parsed = parseHtmlWithMeta(raw);
      childRecords.push({
        file: cf,
        title: sanitizeFileName(stripFileExtension(cf.name)),
        meta: parsed.meta,
        body: parsed.html,
      });
    } else {
      const parsed = parseMarkdownWithFrontmatter(raw);
      childRecords.push({
        file: cf,
        title: sanitizeFileName(stripFileExtension(cf.name)),
        meta: parsed.meta,
        body: parsed.body,
      });
    }
  }

  // 3. 彙整主筆記與子事件的所有 Drive 圖片/影片/檔案附件
  const assetSpecs = new Map<string, { id: string; label: string }>();
  const collectAssets = (
    body: string,
    isHtml: boolean,
    meta: ParaNoteMeta
  ) => {
    const summary = extractAllNoteAssets(
      body,
      isHtml,
      meta.sourceUrl,
      Array.isArray(meta.attachments) ? meta.attachments : []
    );
    for (const item of [
      ...summary.images,
      ...summary.videos,
      ...summary.files,
    ]) {
      if (item.id && !assetSpecs.has(item.id)) {
        assetSpecs.set(item.id, { id: item.id, label: item.label });
      }
    }
  };

  collectAssets(projectBody, projectFile.isHtml, projectMeta);
  for (const child of childRecords) {
    collectAssets(child.body, child.file.isHtml, child.meta);
  }

  // 4. 下載所有圖片與附件二進位 Blob，並去重命名寫入 assets/
  const assetPathMap = new Map<string, string>(); // driveId -> "assets/filename"
  const downloadedAssets: { fileName: string; blob: Blob }[] = [];
  const usedAssetNames = new Set<string>();
  const specsList = Array.from(assetSpecs.values());

  for (let i = 0; i < specsList.length; i += 1) {
    const spec = specsList[i];
    onProgress?.(
      `正在打包圖片與附件 (${i + 1}/${specsList.length})：${spec.label}`
    );
    try {
      const { blob, mimeType, name } = await downloadDriveFileBlob(
        token,
        spec.id
      );
      let baseName = sanitizeFileName(name || spec.label || spec.id);
      if (!/\.[a-z0-9]{2,5}$/i.test(baseName)) {
        baseName += guessExtensionFromMime(mimeType);
      }

      let uniqueName = baseName;
      let counter = 2;
      while (usedAssetNames.has(uniqueName)) {
        const dotIdx = baseName.lastIndexOf('.');
        uniqueName =
          dotIdx > 0
            ? `${baseName.slice(0, dotIdx)}_${counter}${baseName.slice(dotIdx)}`
            : `${baseName}_${counter}`;
        counter += 1;
      }
      usedAssetNames.add(uniqueName);
      assetPathMap.set(spec.id, `assets/${uniqueName}`);
      downloadedAssets.push({ fileName: uniqueName, blob });
    } catch (err) {
      console.warn(`下載附件失敗 (${spec.label}):`, err);
    }
  }

  // 5. 組裝主筆記與子事件 Markdown 內容
  const mainBodyMd = projectFile.isHtml
    ? htmlToObsidianMarkdown(projectBody, assetPathMap)
    : projectBody;

  const mainMdFull =
    buildObsidianFrontmatter(projectTitle, {
      ...projectMeta,
      status: 'done',
      progress: 100,
    }) +
    '\n\n' +
    buildObsidianSections(projectTitle, projectMeta, mainBodyMd, {
      tasks,
      childTitles: childRecords.map((c) => c.title),
      attachedPaths: downloadedAssets.map((a) => `assets/${a.fileName}`),
    });

  const mdOutputs: { fileName: string; content: string }[] = [
    { fileName: `${safeProjectFolder}.md`, content: mainMdFull },
  ];

  for (const child of childRecords) {
    const childBodyMd = child.file.isHtml
      ? htmlToObsidianMarkdown(child.body, assetPathMap)
      : child.body;
    const childMdFull =
      buildObsidianFrontmatter(child.title, child.meta, {
        parentProject: safeProjectFolder,
      }) +
      '\n\n' +
      buildObsidianSections(child.title, child.meta, childBodyMd);
    mdOutputs.push({ fileName: `${child.title}.md`, content: childMdFull });
  }

  // 6. 寫入 Obsidian Vault 或匯出 ZIP
  if (vaultDir) {
    onProgress?.(`正在寫入 Obsidian Vault：PARA_Projects/${safeProjectFolder}/`);
    const rootProjectsDir = await vaultDir.getDirectoryHandle('PARA_Projects', {
      create: true,
    });
    const projectDir = await rootProjectsDir.getDirectoryHandle(
      safeProjectFolder,
      { create: true }
    );

    for (const md of mdOutputs) {
      const fh = await projectDir.getFileHandle(md.fileName, { create: true });
      const writable = await fh.createWritable();
      await writable.write(md.content);
      await writable.close();
    }

    if (downloadedAssets.length > 0) {
      const assetsDir = await projectDir.getDirectoryHandle('assets', {
        create: true,
      });
      for (const asset of downloadedAssets) {
        const fh = await assetsDir.getFileHandle(asset.fileName, {
          create: true,
        });
        const writable = await fh.createWritable();
        await writable.write(asset.blob);
        await writable.close();
      }
    }

    return {
      mode: 'vault',
      targetLabel: `${vaultDir.name}/PARA_Projects/${safeProjectFolder}`,
      notesCount: mdOutputs.length,
      assetsCount: downloadedAssets.length,
      exportedSubFiles: childFiles,
    };
  }

  // 非支援瀏覽器備援：打包為含 assets/ 的 .zip 下載
  onProgress?.('正在打包 ZIP 壓縮檔...');
  const zip = new JSZip();
  const baseFolder = zip.folder(`PARA_Projects/${safeProjectFolder}`);
  if (baseFolder) {
    for (const md of mdOutputs) {
      baseFolder.file(md.fileName, md.content);
    }
    if (downloadedAssets.length > 0) {
      const assetsFolder = baseFolder.folder('assets');
      for (const asset of downloadedAssets) {
        assetsFolder?.file(asset.fileName, asset.blob);
      }
    }
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const zipName = `${safeProjectFolder}-obsidian.zip`;
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = zipName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return {
    mode: 'zip',
    targetLabel: zipName,
    notesCount: mdOutputs.length,
    assetsCount: downloadedAssets.length,
    exportedSubFiles: childFiles,
  };
}
