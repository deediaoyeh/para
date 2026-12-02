import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bold,
  BookOpen,
  Code2,
  Eye,
  Film,
  FolderInput,
  Heading1,
  Heading2,
  Image as ImageIcon,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Quote,
  RemoveFormatting,
  Save,
  Strikethrough,
  Trash2,
  Underline,
  X,
} from 'lucide-react';
import {
  PARA_BUCKETS,
  type ParaBucket,
  type ParaDriveFile,
  type ParaNoteMeta,
} from '../types/para';
import {
  deleteDriveFilePermanently,
  fetchDriveFileBlobUrl,
  uploadAttachmentFile,
} from '../services/googleDrive';
import {
  extractDriveAttachmentsFromHtml,
  removeDriveAttachmentFromHtml,
} from '../utils/htmlAttachments';
import { getSpeechRecognitionCtor, stripFileExtension } from '../utils/paraHelpers';
import { NoteMetaHeader } from './NoteMetaHeader';

interface HtmlInboxEditorProps {
  token: string;
  attachmentsFolderId: string;
  file: ParaDriveFile;
  meta: ParaNoteMeta;
  html: string;
  allFiles: ParaDriveFile[];
  metaMap: Record<string, ParaNoteMeta>;
  isDirty: boolean;
  isSaving: boolean;
  onChangeHtml: (nextHtml: string) => void;
  onChangeMeta: (patch: Partial<ParaNoteMeta>) => void;
  onSave: (overrideHtml?: string) => Promise<void>;
  onMoveBucket: (target: ParaBucket) => Promise<void>;
  onTrash: () => Promise<void>;
  onOpenFile: (file: ParaDriveFile) => void;
  onCreateProjectFromArea?: (areaName: string) => Promise<void>;
  onError: (err: unknown) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 將編輯器 DOM 中暫時性的 blob: URL 還原為可持久化的 Google Drive 參照，保留 data-drive-file-id */
function serializeCleanHtml(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  clone.querySelectorAll<HTMLImageElement>('img[data-drive-file-id]').forEach((img) => {
    const fileId = img.getAttribute('data-drive-file-id');
    if (fileId) {
      img.setAttribute('src', `https://drive.google.com/uc?export=view&id=${fileId}`);
    }
  });
  return clone.innerHTML;
}

export function HtmlInboxEditor({
  token,
  attachmentsFolderId,
  file,
  meta,
  html,
  allFiles,
  metaMap,
  isDirty,
  isSaving,
  onChangeHtml,
  onChangeMeta,
  onSave,
  onMoveBucket,
  onTrash,
  onOpenFile,
  onCreateProjectFromArea,
  onError,
}: HtmlInboxEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());
  const isInternalChangeRef = useRef(false);
  const dragCounterRef = useRef(0);

  const [showSource, setShowSource] = useState(false);
  const [uploadingLabel, setUploadingLabel] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showResourcePicker, setShowResourcePicker] = useState(false);
  const [resourceQuery, setResourceQuery] = useState('');
  const [isDictating, setIsDictating] = useState(false);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  const hasSpeechSupport = Boolean(getSpeechRecognitionCtor());
  const resourceFiles = useMemo(
    () =>
      allFiles.filter(
        (f) =>
          f.bucket === 'resources' &&
          f.id !== file.id &&
          (!resourceQuery.trim() ||
            f.name.toLowerCase().includes(resourceQuery.trim().toLowerCase()))
      ),
    [allFiles, file.id, resourceQuery]
  );

  const embeddedAttachments = useMemo(
    () => extractDriveAttachmentsFromHtml(html),
    [html]
  );

  const handleDeleteAttachment = useCallback(
    async (fileId: string, label: string) => {
      if (deletingFileId) return;
      const confirmed = window.confirm(
        `確定刪除「${label}」並永久清除 Google 雲端硬碟中的對應檔案？（此動作無法復原，可立即釋放雲端空間）`
      );
      if (!confirmed) return;

      setDeletingFileId(fileId);
      try {
        await deleteDriveFilePermanently(token, fileId);

        const cachedBlob = blobUrlCacheRef.current.get(fileId);
        if (cachedBlob) {
          URL.revokeObjectURL(cachedBlob);
          blobUrlCacheRef.current.delete(fileId);
        }

        const currentHtml =
          !showSource && editorRef.current
            ? serializeCleanHtml(editorRef.current)
            : html;
        const nextHtml = removeDriveAttachmentFromHtml(currentHtml, fileId);

        isInternalChangeRef.current = false;
        onChangeHtml(nextHtml);
        await onSave(nextHtml);
      } catch (err) {
        onError(err);
      } finally {
        setDeletingFileId(null);
      }
    },
    [deletingFileId, token, showSource, html, onChangeHtml, onSave, onError]
  );

  // 將編輯器中帶有 data-drive-file-id 的圖片載入成授權後的 Blob URL，確保私有雲端圖片不破圖
  const hydrateDriveImages = useCallback(async () => {
    const container = editorRef.current;
    if (!container) return;
    const imgs = Array.from(
      container.querySelectorAll<HTMLImageElement>('img[data-drive-file-id]')
    );
    for (const img of imgs) {
      const fileId = img.getAttribute('data-drive-file-id');
      if (!fileId) continue;
      const cached = blobUrlCacheRef.current.get(fileId);
      if (cached) {
        if (img.src !== cached) img.src = cached;
        continue;
      }
      try {
        const blobUrl = await fetchDriveFileBlobUrl(token, fileId);
        blobUrlCacheRef.current.set(fileId, blobUrl);
        img.src = blobUrl;
      } catch {
        // 若單張圖片讀取失敗則保留原連結，不中斷整體編輯
      }
    }
  }, [token]);

  // 切換檔案或由原始碼切回視覺化編輯時同步 DOM
  useEffect(() => {
    if (showSource) return;
    const container = editorRef.current;
    if (!container) return;
    if (isInternalChangeRef.current) {
      isInternalChangeRef.current = false;
      return;
    }
    container.innerHTML = html || '<p><br></p>';
    void hydrateDriveImages();
  }, [file.id, html, showSource, hydrateDriveImages]);

  // 元件卸載時釋放 Blob URLs
  useEffect(() => {
    const cache = blobUrlCacheRef.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const syncDomToParent = useCallback(() => {
    const container = editorRef.current;
    if (!container) return;
    isInternalChangeRef.current = true;
    onChangeHtml(serializeCleanHtml(container));
  }, [onChangeHtml]);

  const execCmd = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncDomToParent();
  };

  const handleInsertLink = () => {
    const url = window.prompt('請輸入超連結網址（含 https://）：')?.trim();
    if (!url) return;
    execCmd('createLink', url);
  };

  const insertHtmlAtCursor = (snippet: string) => {
    const container = editorRef.current;
    if (!container) return;
    container.focus();
    const inserted = document.execCommand('insertHTML', false, snippet);
    if (!inserted) {
      container.insertAdjacentHTML('beforeend', snippet);
    }
    syncDomToParent();
  };

  const handleInsertResourceRef = (resFile: ParaDriveFile) => {
    const label = escapeHtml(stripFileExtension(resFile.name));
    const snippet = `<p><a href="#para-note-${resFile.id}" data-para-note-id="${resFile.id}" class="drive-attachment-card" contenteditable="false">📚 引用資源：<span>${label}</span></a></p><p><br></p>`;
    if (showSource) {
      onChangeHtml(`${html}\n${snippet}`);
    } else {
      insertHtmlAtCursor(snippet);
    }
    setShowResourcePicker(false);
    setResourceQuery('');
  };

  const toggleDictation = () => {
    if (isDictating && speechRecRef.current) {
      speechRecRef.current.stop();
      setIsDictating(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (e) => {
      let chunk = '';
      for (let i = 0; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          chunk += e.results[i][0].transcript;
        }
      }
      if (chunk.trim()) {
        insertHtmlAtCursor(`<p>${escapeHtml(chunk.trim())}</p>`);
      }
    };
    rec.onerror = () => setIsDictating(false);
    rec.onend = () => setIsDictating(false);
    speechRecRef.current = rec;
    setIsDictating(true);
    rec.start();
  };

  const uploadAndInsertFiles = async (fileList: FileList | File[]) => {
    const items = Array.from(fileList).filter((f) => f.size > 0 || f.type !== '');
    if (items.length === 0) return;

    const visualSnippets: string[] = [];
    const sourceSnippets: string[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      setUploadingLabel(
        `正在上傳 (${i + 1}/${items.length})：「${item.name}」至雲端硬碟...`
      );
      try {
        const uploaded = await uploadAttachmentFile(
          token,
          attachmentsFolderId,
          item
        );
        const safeName = escapeHtml(uploaded.name);
        const safeLink = escapeHtml(uploaded.webViewLink);
        const sizeLabel = formatBytes(uploaded.size);

        if (uploaded.mimeType.startsWith('image/')) {
          const localBlobUrl = URL.createObjectURL(item);
          blobUrlCacheRef.current.set(uploaded.id, localBlobUrl);
          const deleteBtn = `<button type="button" class="drive-delete-btn" data-delete-drive-id="${uploaded.id}" data-delete-drive-label="${safeName}" contenteditable="false">刪除雲端檔</button>`;
          visualSnippets.push(
            `<figure data-drive-file-id="${uploaded.id}">` +
              `<img src="${localBlobUrl}" data-drive-file-id="${uploaded.id}" alt="${safeName}" />` +
              `<figcaption>${safeName}（${sizeLabel}）· <a href="${safeLink}" target="_blank" rel="noreferrer">雲端原檔</a>${deleteBtn}</figcaption>` +
              `</figure>`
          );
          sourceSnippets.push(
            `<figure data-drive-file-id="${uploaded.id}"><img src="https://drive.google.com/uc?export=view&id=${uploaded.id}" data-drive-file-id="${uploaded.id}" alt="${safeName}" /><figcaption>${safeName}（${sizeLabel}）· <a href="${safeLink}" target="_blank" rel="noreferrer">雲端原檔</a>${deleteBtn}</figcaption></figure>`
          );
        } else if (uploaded.mimeType.startsWith('video/')) {
          const previewUrl = `https://drive.google.com/file/d/${uploaded.id}/preview`;
          const deleteBtn = `<button type="button" class="drive-delete-btn" data-delete-drive-id="${uploaded.id}" data-delete-drive-label="${safeName}" contenteditable="false">刪除雲端檔</button>`;
          const snippet =
            `<div class="drive-video-card" data-drive-video-id="${uploaded.id}" contenteditable="false">` +
            `<iframe class="drive-video-frame" src="${previewUrl}" allow="autoplay; fullscreen" allowfullscreen></iframe>` +
            `<div class="drive-video-meta">` +
            `<span>🎬 ${safeName}（${sizeLabel}）</span>` +
            `<div><a href="${safeLink}" target="_blank" rel="noreferrer">在雲端硬碟開啟影片</a>${deleteBtn}</div>` +
            `</div></div>`;
          visualSnippets.push(snippet);
          sourceSnippets.push(snippet);
        } else {
          const deleteBtn = `<button type="button" class="drive-delete-btn" data-delete-drive-id="${uploaded.id}" data-delete-drive-label="${safeName}" contenteditable="false">刪除雲端檔</button>`;
          const snippet =
            `<p class="drive-attachment-row"><a class="drive-attachment-card" data-drive-attachment-id="${uploaded.id}" href="${safeLink}" target="_blank" rel="noreferrer" contenteditable="false">` +
            `📎 <span>${safeName}</span> <span style="color:#78716c;font-size:0.75rem;">（${sizeLabel}）</span>` +
            `</a>${deleteBtn}</p>`;
          visualSnippets.push(snippet);
          sourceSnippets.push(snippet);
        }
      } catch (err) {
        onError(err);
      }
    }

    if (visualSnippets.length > 0) {
      if (showSource) {
        onChangeHtml(`${html}\n${sourceSnippets.join('\n')}\n<p><br></p>`);
      } else {
        insertHtmlAtCursor(`${visualSnippets.join('')}<p><br></p>`);
      }
    }

    setUploadingLabel(null);
  };

  const extractDroppedFiles = (dataTransfer: DataTransfer): File[] => {
    const collected: File[] = [];
    if (dataTransfer.items && dataTransfer.items.length > 0) {
      for (const item of Array.from(dataTransfer.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) collected.push(f);
        }
      }
    }
    if (collected.length === 0 && dataTransfer.files.length > 0) {
      collected.push(...Array.from(dataTransfer.files));
    }
    return collected;
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const pastedFiles = Array.from(e.clipboardData.files);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      await uploadAndInsertFiles(pastedFiles);
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    const droppedFiles = extractDroppedFiles(e.dataTransfer);
    if (droppedFiles.length > 0) {
      await uploadAndInsertFiles(droppedFiles);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-white">
      {/* Hidden File Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void uploadAndInsertFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void uploadAndInsertFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void uploadAndInsertFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Metadata & Action Bar */}
      <div className="px-5 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-stone-900 truncate">
              {file.name.replace(/\.html?$/i, '')}
            </h2>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium shrink-0">
              HTML 富文本
            </span>
          </div>
          <NoteMetaHeader
            file={file}
            meta={meta}
            allFiles={allFiles}
            metaMap={metaMap}
            onChangeMeta={onChangeMeta}
            onMoveBucket={onMoveBucket}
            onOpenFile={onOpenFile}
            onCreateProjectFromArea={onCreateProjectFromArea}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 border border-stone-200 rounded-lg px-2 py-1 bg-stone-50">
            <FolderInput className="w-3.5 h-3.5 text-stone-500" />
            <select
              value={file.bucket}
              onChange={(e) => void onMoveBucket(e.target.value as ParaBucket)}
              className="text-xs bg-transparent text-stone-700 focus:outline-none cursor-pointer"
              title="移動至其他 PARA 分類"
            >
              {PARA_BUCKETS.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          {file.bucket !== 'archives' && (
            <button
              onClick={() => void onMoveBucket('archives')}
              className="p-1.5 border border-stone-200 rounded-lg text-stone-600 hover:bg-stone-100 cursor-pointer"
              title="一鍵移至封存區"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={() => setShowSource((prev) => !prev)}
            className={`flex items-center gap-1 px-2.5 py-1.5 border rounded-lg text-xs cursor-pointer ${
              showSource
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
            }`}
            title="切換視覺化編輯與 HTML 原始碼"
          >
            {showSource ? (
              <>
                <Eye className="w-3.5 h-3.5" />
                視覺化編輯
              </>
            ) : (
              <>
                <Code2 className="w-3.5 h-3.5" />
                HTML 原始碼
              </>
            )}
          </button>

          <button
            onClick={() => void onSave()}
            disabled={!isDirty || isSaving}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              isDirty
                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                : 'bg-stone-100 text-stone-400'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving ? '儲存中...' : isDirty ? '儲存 (⌘S)' : '已同步'}
          </button>

          <button
            onClick={() => void onTrash()}
            className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
            title="移至雲端硬碟垃圾桶"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* HTML Formatting & Media Upload Toolbar */}
      <div className="px-4 py-2 border-b border-stone-200 bg-stone-50/80 flex flex-wrap items-center gap-1">
        {!showSource && (
          <>
            <button
              type="button"
              onClick={() => execCmd('formatBlock', 'H1')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="大標題 (H1)"
            >
              <Heading1 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('formatBlock', 'H2')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="中標題 (H2)"
            >
              <Heading2 className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />
            <button
              type="button"
              onClick={() => execCmd('bold')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="粗體"
            >
              <Bold className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('italic')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="斜體"
            >
              <Italic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('underline')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="底線"
            >
              <Underline className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('strikeThrough')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="刪除線"
            >
              <Strikethrough className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />
            <button
              type="button"
              onClick={() => execCmd('insertUnorderedList')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="項目清單"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('insertOrderedList')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="編號清單"
            >
              <ListOrdered className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('formatBlock', 'BLOCKQUOTE')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="引用區塊"
            >
              <Quote className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleInsertLink}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="插入超連結"
            >
              <Link2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execCmd('removeFormat')}
              className="p-1.5 rounded hover:bg-stone-200/70 text-stone-700 cursor-pointer"
              title="清除文字格式"
            >
              <RemoveFormatting className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1.5" />
          </>
        )}

        {/* Media & Attachment Upload Buttons */}
        <button
          type="button"
          disabled={Boolean(uploadingLabel)}
          onClick={() => imageInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 disabled:opacity-50 cursor-pointer"
          title="上傳圖片至 Google 雲端硬碟並插入筆記"
        >
          <ImagePlus className="w-3.5 h-3.5 text-amber-700" />
          匯入圖片
        </button>

        <button
          type="button"
          disabled={Boolean(uploadingLabel)}
          onClick={() => videoInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 disabled:opacity-50 cursor-pointer"
          title="上傳影片至 Google 雲端硬碟並嵌入播放器"
        >
          <Film className="w-3.5 h-3.5 text-amber-700" />
          匯入影片
        </button>

        <button
          type="button"
          disabled={Boolean(uploadingLabel)}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 disabled:opacity-50 cursor-pointer"
          title="上傳任意檔案（PDF、文件、壓縮檔等）至 Google 雲端硬碟"
        >
          <Paperclip className="w-3.5 h-3.5 text-amber-700" />
          附加檔案
        </button>

        {/* Resource Reference Picker */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowResourcePicker((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 cursor-pointer"
            title="搜尋並插入 3. 資源庫內的筆記連結"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-700" />
            引用資源
          </button>
          {showResourcePicker && (
            <div className="absolute left-0 top-full mt-1 z-20 w-64 bg-white border border-stone-200 rounded-xl shadow-lg p-2 space-y-1.5">
              <input
                type="text"
                value={resourceQuery}
                onChange={(e) => setResourceQuery(e.target.value)}
                placeholder="搜尋資源庫筆記..."
                autoFocus
                className="w-full px-2.5 py-1 text-xs border border-stone-200 rounded-lg focus:outline-none focus:border-amber-600"
              />
              <div className="max-h-44 overflow-y-auto divide-y divide-stone-100">
                {resourceFiles.length === 0 ? (
                  <p className="text-[11px] text-stone-400 text-center py-3">
                    無符合的資源筆記
                  </p>
                ) : (
                  resourceFiles.map((rf) => (
                    <button
                      key={rf.id}
                      type="button"
                      onClick={() => handleInsertResourceRef(rf)}
                      className="w-full text-left px-2 py-1.5 text-xs text-stone-700 hover:bg-amber-50 rounded cursor-pointer truncate"
                    >
                      📚 {stripFileExtension(rf.name)}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Voice Dictation */}
        {hasSpeechSupport && !showSource && (
          <button
            type="button"
            onClick={toggleDictation}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer ${
              isDictating
                ? 'bg-red-50 border-red-300 text-red-700 animate-pulse'
                : 'bg-white border-stone-200 hover:border-amber-500 text-stone-700'
            }`}
            title="語音速記（繁體中文）"
          >
            {isDictating ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                停止語音
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-amber-700" />
                語音速記
              </>
            )}
          </button>
        )}

        {uploadingLabel && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {uploadingLabel}
          </span>
        )}
      </div>

      {/* Main Editable Area */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto relative ${
          isDragging ? 'ring-2 ring-inset ring-amber-500 bg-amber-50/30' : ''
        }`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={(e) => void handleDrop(e)}
      >
        {isDragging && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-amber-50/85 pointer-events-none">
            <div className="px-6 py-4 rounded-xl bg-white border-2 border-dashed border-amber-500 text-sm font-medium text-amber-900 shadow-sm text-center">
              放開滑鼠即可一次上傳多個圖片、影片或附加檔案至 Google 雲端硬碟
            </div>
          </div>
        )}

        {showSource ? (
          <textarea
            value={html}
            onChange={(e) => onChangeHtml(e.target.value)}
            placeholder="輸入或編輯 HTML 原始碼..."
            className="w-full h-full resize-none p-6 text-sm leading-relaxed text-stone-800 font-mono focus:outline-none"
          />
        ) : (
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={syncDomToParent}
            onPaste={(e) => void handlePaste(e)}
            onClick={(e) => {
              const target = e.target as HTMLElement | null;
              const delBtn = target?.closest<HTMLElement>(
                '[data-delete-drive-id]'
              );
              if (delBtn) {
                e.preventDefault();
                e.stopPropagation();
                const id = delBtn.getAttribute('data-delete-drive-id');
                const label =
                  delBtn.getAttribute('data-delete-drive-label') || '此檔案';
                if (id) {
                  void handleDeleteAttachment(id, label);
                }
                return;
              }
              const noteLink = target?.closest<HTMLElement>('[data-para-note-id]');
              if (noteLink) {
                e.preventDefault();
                e.stopPropagation();
                const noteId = noteLink.getAttribute('data-para-note-id');
                const targetFile = allFiles.find((f) => f.id === noteId);
                if (targetFile) {
                  onOpenFile(targetFile);
                }
              }
            }}
            className="html-editor-content min-h-full p-6 text-sm"
          />
        )}
      </div>

      {/* 本篇雲端附件管理列（可一鍵刪除筆記項目並永久移除 Google 雲端硬碟對應檔案） */}
      {embeddedAttachments.length > 0 && (
        <div className="px-4 py-2.5 border-t border-stone-200 bg-stone-50/90">
          <div className="text-[11px] font-medium text-stone-600 mb-1.5">
            本篇雲端附件（{embeddedAttachments.length} 個 · 點擊 × 可同步永久刪除雲端硬碟原檔）
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {embeddedAttachments.map((att) => {
              const isDeleting = deletingFileId === att.id;
              return (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-1.5 bg-white border border-stone-200 rounded-md px-2 py-1 text-xs text-stone-700"
                >
                  {att.kind === 'image' ? (
                    <ImageIcon className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  ) : att.kind === 'video' ? (
                    <Film className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  ) : (
                    <Paperclip className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  )}
                  <span className="max-w-[160px] truncate" title={att.label}>
                    {att.label}
                  </span>
                  <button
                    type="button"
                    disabled={Boolean(deletingFileId)}
                    onClick={() => void handleDeleteAttachment(att.id, att.label)}
                    className="p-0.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded disabled:opacity-40 cursor-pointer"
                    title="刪除並永久移除 Google 雲端硬碟檔案"
                  >
                    {isDeleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-red-600" />
                    ) : (
                      <X className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
