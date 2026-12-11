import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Archive,
  Bold,
  BookOpenCheck,
  Check,
  CheckSquare,
  Code,
  Code2,
  Eye,
  FileCode2,
  Film,
  FolderInput,
  HardDrive,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Mic,
  MicOff,
  Minus,
  Paperclip,
  Pencil,
  Quote,
  Redo2,
  RemoveFormatting,
  Save,
  Strikethrough,
  Table2,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  X,
  Youtube,
} from 'lucide-react';
import {
  PARA_BUCKETS,
  type NoteAttachmentItem,
  type NotionTableData,
  type ParaBucket,
  type ParaDriveFile,
  type ParaNoteMeta,
} from '../types/para';
import {
  fetchDriveFileBlobUrl,
  uploadAttachmentFile,
} from '../services/googleDrive';
import { getSpeechRecognitionCtor, stripFileExtension } from '../utils/paraHelpers';
import {
  DataTableExtension,
  DriveImageExtension,
  IndentExtension,
  ParaLinkExtension,
  YoutubeEmbedExtension,
  extractYouTubeVideoId,
} from '../utils/tiptapIndent';
import {
  createBlankNotionTable,
  createWorkshopScheduleExampleTable,
  decodeNotionTablePayload,
  encodeNotionTablePayload,
} from '../utils/notionTablePresets';
import { NoteMetaHeader } from './NoteMetaHeader';
import { ProjectMemoCards } from './ProjectMemoCards';
import { GoogleDrivePickerModal } from './GoogleDrivePickerModal';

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
  onAttachToParent?: (
    targetBucket: ParaBucket,
    parentFileId: string
  ) => Promise<void>;
  onCreateChildNote?: (
    bucket: ParaBucket,
    parentFileId: string
  ) => Promise<void>;
  onRenameFile: (newTitle: string) => Promise<void>;
  onTrash: () => Promise<void>;
  onOpenFile: (file: ParaDriveFile) => void;
  onCreateProjectFromArea?: (areaName: string) => Promise<void>;
  onTogglePublicShare?: (isPublic: boolean) => Promise<void>;
  onFinishAndExportObsidian?: (
    onProgress: (msg: string) => void
  ) => Promise<void>;
  onLockItem?: () => void;
  onMarkItemUnlocked?: () => void;
  onToggleBidirectionalLink?: (
    targetFileId: string,
    action: 'add' | 'remove',
    overrideHtml?: string
  ) => Promise<void>;
  onError: (err: unknown) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 儲存前將暫時性的 blob: URL 還原為可持久化的 Google Drive 參照 */
function normalizeHtmlForStorage(rawHtml: string): string {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll<HTMLImageElement>('img[data-drive-file-id]').forEach((img) => {
    const fileId = img.getAttribute('data-drive-file-id');
    if (fileId) {
      img.setAttribute('src', `https://drive.google.com/uc?export=view&id=${fileId}`);
    }
  });
  return doc.body.innerHTML;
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
  onAttachToParent,
  onCreateChildNote,
  onRenameFile,
  onTrash,
  onOpenFile,
  onCreateProjectFromArea,
  onTogglePublicShare,
  onFinishAndExportObsidian,
  onLockItem,
  onMarkItemUnlocked,
  onToggleBidirectionalLink,
  onError,
}: HtmlInboxEditorProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());
  const isInternalUpdateRef = useRef(false);
  const dragCounterRef = useRef(0);

  const [showSource, setShowSource] = useState(false);
  const [isReadingMode, setIsReadingMode] = useState(
    () => window.innerWidth < 1024
  );
  const [showMobileMeta, setShowMobileMeta] = useState(false);
  const [uploadingLabel, setUploadingLabel] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showResourcePicker, setShowResourcePicker] = useState(false);
  const [resourceQuery, setResourceQuery] = useState('');
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  const hasSpeechSupport = Boolean(getSpeechRecognitionCtor());
  const linkableNotes = useMemo(() => {
    const q = resourceQuery.trim().toLowerCase();
    const order: Record<ParaBucket, number> = {
      projects: 0,
      areas: 1,
      resources: 2,
      archives: 3,
      inbox: 4,
    };
    return allFiles
      .filter(
        (f) =>
          f.id !== file.id &&
          f.bucket !== 'inbox' &&
          (!q || f.name.toLowerCase().includes(q))
      )
      .sort((a, b) => order[a.bucket] - order[b.bucket]);
  }, [allFiles, file.id, resourceQuery]);

  const tokenRef = useRef(token);
  tokenRef.current = token;
  const allFilesRef = useRef(allFiles);
  allFilesRef.current = allFiles;
  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;
  const savedSelectionRef = useRef<{ from: number; to: number } | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      IndentExtension,
      DriveImageExtension.configure({
        getToken: () => tokenRef.current,
      } as Record<string, unknown>),
      YoutubeEmbedExtension,
      DataTableExtension,
      ParaLinkExtension.configure({
        openOnClick: false,
      }),
    ],
    content: html || '<p></p>',
    onUpdate: ({ editor: ed }) => {
      isInternalUpdateRef.current = true;
      savedSelectionRef.current = {
        from: ed.state.selection.from,
        to: ed.state.selection.to,
      };
      const cleanHtml = normalizeHtmlForStorage(ed.getHTML());
      onChangeHtml(cleanHtml);

      // 同步收集正文內的資料表至 meta.dataTables，供其他筆記引用
      const doc = new DOMParser().parseFromString(cleanHtml, 'text/html');
      const found: Record<string, NotionTableData> = {};
      doc.querySelectorAll<HTMLElement>('div[data-para-table]').forEach((el) => {
        const payload = el.getAttribute('data-table-payload') || '';
        const parsed = decodeNotionTablePayload(payload);
        if (parsed) {
          found[parsed.id] = parsed;
        }
      });
      const prevKeys = Object.keys(meta.dataTables ?? {}).join(',');
      const nextKeys = Object.keys(found).join(',');
      if (
        prevKeys !== nextKeys ||
        JSON.stringify(meta.dataTables ?? {}) !== JSON.stringify(found)
      ) {
        onChangeMeta({ dataTables: found });
      }
    },
    onSelectionUpdate: ({ editor: ed }) => {
      savedSelectionRef.current = {
        from: ed.state.selection.from,
        to: ed.state.selection.to,
      };
    },
    editorProps: {
      attributes: {
        class: 'px-4 py-5 sm:p-6 min-h-full focus:outline-none',
      },
      handleClick: (_view, _pos, event) => {
        const target = event.target as HTMLElement | null;
        const noteLink =
          target?.closest<HTMLElement>('[data-para-note-id]') ||
          target?.closest<HTMLAnchorElement>('a[href^="#para-note-"]');
        if (noteLink) {
          event.preventDefault();
          const noteId =
            noteLink.getAttribute('data-para-note-id') ||
            (noteLink.getAttribute('href') || '').replace(/^#para-note-/, '');
          const targetFile = allFilesRef.current.find((f) => f.id === noteId);
          if (targetFile) onOpenFileRef.current(targetFile);
          return true;
        }
        return false;
      },
    },
  });

  // 載入帶 data-drive-file-id 的私人雲端圖片成授權 Blob URL
  const hydrateDriveImages = useCallback(async () => {
    const dom = editor?.view?.dom;
    if (!dom) return;
    const imgs = Array.from(
      dom.querySelectorAll<HTMLImageElement>('img[data-drive-file-id]')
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
        // 單張讀取失敗不中斷整體編輯
      }
    }
  }, [editor, token]);

  // 切換閱讀 / 編輯模式時同步 TipTap editable 狀態（閱讀模式下手機不會誤觸鍵盤）
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!isReadingMode && !showSource);
  }, [editor, isReadingMode, showSource]);

  // 切換筆記或由原始碼切回視覺化編輯時同步內容
  useEffect(() => {
    if (!editor || showSource) return;
    if (isInternalUpdateRef.current) {
      isInternalUpdateRef.current = false;
      return;
    }
    editor.commands.setContent(html || '<p></p>', { emitUpdate: false });
    setTimeout(() => void hydrateDriveImages(), 30);
  }, [editor, file.id, html, showSource, hydrateDriveImages]);

  useEffect(() => {
    setIsEditingTitle(false);
    setTitleDraft(stripFileExtension(file.name));
    savedSelectionRef.current = null;
  }, [file.id, file.name]);

  useEffect(() => {
    const cache = blobUrlCacheRef.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const commitTitleRename = async () => {
    const trimmed = titleDraft.trim();
    const current = stripFileExtension(file.name);
    if (!trimmed || trimmed === current) {
      setIsEditingTitle(false);
      setTitleDraft(current);
      return;
    }
    await onRenameFile(trimmed);
    setIsEditingTitle(false);
  };

  const handleInsertLink = () => {
    if (!editor) return;
    const prevUrl = editor.getAttributes('link').href || '';
    const url = window.prompt('請輸入超連結網址（含 https://）：', prevUrl);
    if (url === null) return;
    if (url.trim() === '') {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor.chain().focus().setLink({ href: url.trim() }).run();
  };

  const handleInsertNotionTable = (tableData: NotionTableData) => {
    const cloned: NotionTableData = {
      ...tableData,
      id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    const payload = encodeNotionTablePayload(cloned);
    if (showSource) {
      onChangeHtml(
        `${html}\n<div data-para-table="true" data-table-id="${cloned.id}" data-table-payload="${payload}"></div>`
      );
    } else if (editor) {
      const savedSel = savedSelectionRef.current;
      const maxPos = editor.state.doc.content.size;
      const nodeSpec = {
        type: 'notionDataTable',
        attrs: { tableId: cloned.id, payload },
      };
      let ok = false;
      if (savedSel) {
        ok = editor
          .chain()
          .focus()
          .setTextSelection({
            from: Math.max(0, Math.min(savedSel.from, maxPos)),
            to: Math.max(0, Math.min(savedSel.to, maxPos)),
          })
          .insertContent(nodeSpec)
          .run();
      }
      if (!ok) {
        editor.chain().focus('end').insertContent(nodeSpec).run();
      }
      savedSelectionRef.current = null;
    }
    setShowTablePicker(false);
  };

  const handleInsertYouTube = () => {
    const url = window.prompt(
      '請貼上 YouTube 影片網址（支援一般連結、youtu.be 短網址與 Shorts）：'
    );
    if (!url) return;
    const videoId = extractYouTubeVideoId(url);
    if (!videoId) {
      window.alert('無法辨識此網址為有效的 YouTube 影片連結，請確認網址格式。');
      return;
    }
    if (showSource) {
      onChangeHtml(
        `${html}\n<div data-youtube-video="${videoId}" data-width="100%"></div>`
      );
    } else if (editor) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'youtubeEmbed',
          attrs: { videoId, width: '100%' },
        })
        .run();
    }
  };

  const handleInsertBidirectionalLink = async (targetFile: ParaDriveFile) => {
    const plainLabel = stripFileExtension(targetFile.name);
    const label = escapeHtml(plainLabel);
    const bucketLabel =
      targetFile.bucket === 'projects'
        ? '專案'
        : targetFile.bucket === 'areas'
        ? '領域'
        : targetFile.bucket === 'resources'
        ? '資源'
        : targetFile.bucket === 'archives'
        ? '封存'
        : '收集箱';
    const inlineSnippet = `<a href="#para-note-${targetFile.id}" data-para-note-id="${targetFile.id}">🔗 [${bucketLabel}] ${label}</a>&nbsp;`;

    let latestHtml: string | undefined;
    if (showSource) {
      latestHtml = `${html}\n<p>${inlineSnippet}</p>`;
      onChangeHtml(latestHtml);
    } else if (editor) {
      if (isReadingMode) {
        setIsReadingMode(false);
        editor.setEditable(true);
      }
      const savedSel = savedSelectionRef.current;
      const maxPos = editor.state.doc.content.size;
      const targetRange = savedSel
        ? {
            from: Math.max(0, Math.min(savedSel.from, maxPos)),
            to: Math.max(0, Math.min(savedSel.to, maxPos)),
          }
        : null;

      const linkNodes = [
        {
          type: 'text',
          text: `🔗 [${bucketLabel}] ${plainLabel}`,
          marks: [
            {
              type: 'link',
              attrs: {
                href: `#para-note-${targetFile.id}`,
                'data-para-note-id': targetFile.id,
                class: 'text-amber-700 underline cursor-pointer font-medium',
              },
            },
          ],
        },
        { type: 'text', text: ' ' },
      ];

      let ok = false;
      if (targetRange) {
        ok = editor
          .chain()
          .focus()
          .setTextSelection(targetRange)
          .insertContent(linkNodes)
          .run();
      }
      if (!ok) {
        ok = editor.chain().focus('end').insertContent(linkNodes).run();
      }
      latestHtml = normalizeHtmlForStorage(editor.getHTML());
    }

    setShowResourcePicker(false);
    setResourceQuery('');

    if (onToggleBidirectionalLink) {
      await onToggleBidirectionalLink(targetFile.id, 'add', latestHtml);
    }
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
      if (chunk.trim() && editor) {
        editor
          .chain()
          .focus()
          .insertContent(`<p>${escapeHtml(chunk.trim())}</p>`)
          .run();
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
    const newAttachments: NoteAttachmentItem[] = [];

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
        const kind: NoteAttachmentItem['kind'] = uploaded.mimeType.startsWith(
          'image/'
        )
          ? 'image'
          : uploaded.mimeType.startsWith('video/')
          ? 'video'
          : 'file';

        newAttachments.push({
          id: uploaded.id,
          name: uploaded.name,
          kind,
          mimeType: uploaded.mimeType,
          size: uploaded.size,
          webViewLink: uploaded.webViewLink,
        });

        if (kind === 'image') {
          const localBlobUrl = URL.createObjectURL(item);
          blobUrlCacheRef.current.set(uploaded.id, localBlobUrl);
          visualSnippets.push(
            `<img src="${localBlobUrl}" data-drive-file-id="${uploaded.id}" alt="${safeName}" />`
          );
          sourceSnippets.push(
            `<p><img src="https://drive.google.com/uc?export=view&id=${uploaded.id}" data-drive-file-id="${uploaded.id}" alt="${safeName}" /></p>`
          );
        }
      } catch (err) {
        onError(err);
      }
    }

    if (newAttachments.length > 0) {
      const merged = [...(meta.attachments ?? []), ...newAttachments];
      onChangeMeta({ attachments: merged });
    }

    if (visualSnippets.length > 0) {
      if (showSource) {
        onChangeHtml(`${html}\n${sourceSnippets.join('\n')}`);
      } else if (editor) {
        editor.chain().focus().insertContent(visualSnippets.join('')).run();
        setTimeout(() => void hydrateDriveImages(), 30);
      }
    }

    setUploadingLabel(null);
  };

  const handleAttachExistingDriveItems = (items: NoteAttachmentItem[]) => {
    if (items.length === 0) return;
    const existing = meta.attachments ?? [];
    const existingIds = new Set(existing.map((a) => a.id));
    const uniqueNew = items.filter((a) => !existingIds.has(a.id));
    if (uniqueNew.length > 0) {
      onChangeMeta({ attachments: [...existing, ...uniqueNew] });
    }

    const snippets: string[] = [];
    for (const item of items) {
      const safeName = escapeHtml(item.name);
      if (item.kind === 'image') {
        snippets.push(
          `<p><img src="https://drive.google.com/uc?export=view&id=${item.id}" data-drive-file-id="${item.id}" alt="${safeName}" /></p>`
        );
      } else {
        snippets.push(
          `<p><a href="${escapeHtml(item.webViewLink)}" target="_blank" rel="noreferrer">📎 ${safeName}</a></p>`
        );
      }
    }

    if (snippets.length > 0) {
      if (showSource) {
        onChangeHtml(`${html}\n${snippets.join('\n')}`);
      } else if (editor) {
        editor.chain().focus().insertContent(snippets.join('')).run();
        setTimeout(() => void hydrateDriveImages(), 40);
      }
    }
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
      return;
    }
    if (!showSource && editor && !editor.isActive('codeBlock')) {
      const text = e.clipboardData.getData('text/plain')?.trim();
      const videoId = text ? extractYouTubeVideoId(text) : null;
      if (videoId && editor.state.selection.empty) {
        e.preventDefault();
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'youtubeEmbed',
            attrs: { videoId, width: '100%' },
          })
          .run();
      }
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    const droppedFiles = extractDroppedFiles(e.dataTransfer);
    if (droppedFiles.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    await uploadAndInsertFiles(droppedFiles);
  };

  const toolBtn = (active: boolean) =>
    `p-1.5 rounded cursor-pointer transition-colors ${
      active
        ? 'bg-stone-900 text-white'
        : 'text-stone-700 hover:bg-stone-200/70'
    }`;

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
      <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {isEditingTitle ? (
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void commitTitleRename();
                    if (e.key === 'Escape') {
                      setIsEditingTitle(false);
                      setTitleDraft(stripFileExtension(file.name));
                    }
                  }}
                  autoFocus
                  className="flex-1 min-w-0 px-2 py-0.5 text-sm font-bold text-stone-900 border border-amber-500 rounded-md focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void commitTitleRename()}
                  className="p-1 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                  title="儲存標題"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingTitle(false);
                    setTitleDraft(stripFileExtension(file.name));
                  }}
                  className="p-1 text-stone-400 hover:text-stone-700 rounded cursor-pointer"
                  title="取消"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                <h2 className="text-base font-bold text-stone-900 truncate">
                  {stripFileExtension(file.name)}
                </h2>
                {!isReadingMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(stripFileExtension(file.name));
                      setIsEditingTitle(true);
                    }}
                    className="p-1 text-stone-400 hover:text-amber-700 rounded hover:bg-stone-100 cursor-pointer shrink-0"
                    title="編輯標題"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}
            <span className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium shrink-0">
              HTML 富文本
            </span>
          </div>

          {isReadingMode && !showMobileMeta && (
            <div className="mt-2">
              <ProjectMemoCards
                memos={Array.isArray(meta.memos) ? meta.memos : []}
                onChangeMemos={(nextMemos) => onChangeMeta({ memos: nextMemos })}
                readOnlyPinnedOnly
              />
            </div>
          )}

          {(!isReadingMode || showMobileMeta) && (
            <NoteMetaHeader
              file={file}
              meta={meta}
              allFiles={allFiles}
              metaMap={metaMap}
              onChangeMeta={onChangeMeta}
              onMoveBucket={onMoveBucket}
              onAttachToParent={onAttachToParent}
              onCreateChildNote={onCreateChildNote}
              onOpenFile={onOpenFile}
              onCreateProjectFromArea={onCreateProjectFromArea}
              onTogglePublicShare={onTogglePublicShare}
              onFinishAndExportObsidian={onFinishAndExportObsidian}
              onLockItem={onLockItem}
              onMarkItemUnlocked={onMarkItemUnlocked}
              onToggleBidirectionalLink={onToggleBidirectionalLink}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          {isReadingMode && (
            <button
              type="button"
              onClick={() => setShowMobileMeta((prev) => !prev)}
              className="px-2 py-1 border border-stone-200 rounded-lg text-xs text-stone-600 hover:bg-stone-100 cursor-pointer"
            >
              {showMobileMeta ? '收合屬性' : '屬性/分流'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsReadingMode((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 border rounded-lg text-xs font-medium cursor-pointer ${
              isReadingMode
                ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
            }`}
            title={isReadingMode ? '切換為編輯模式' : '切換為純淨閱讀模式'}
          >
            {isReadingMode ? (
              <>
                <Pencil className="w-3.5 h-3.5" />
                編輯筆記
              </>
            ) : (
              <>
                <BookOpenCheck className="w-3.5 h-3.5 text-amber-700" />
                閱讀模式
              </>
            )}
          </button>

          {!isReadingMode && (
            <>
              <div className="flex items-center gap-1 border border-stone-200 rounded-lg px-2 py-1 bg-stone-50">
                <FolderInput className="w-3.5 h-3.5 text-stone-500" />
                <select
                  value={file.bucket}
                  onChange={(e) =>
                    void onMoveBucket(e.target.value as ParaBucket)
                  }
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
                className={`hidden sm:flex items-center gap-1 px-2.5 py-1.5 border rounded-lg text-xs cursor-pointer ${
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
            </>
          )}

          {(isDirty || !isReadingMode) && (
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
              {isSaving ? '儲存中...' : isDirty ? '儲存' : '已同步'}
            </button>
          )}

          {!isReadingMode && (
            <button
              onClick={() => void onTrash()}
              className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
              title="移至雲端硬碟垃圾桶"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Full HTML Rich Editor Toolbar (hidden in Reading Mode for maximum mobile screen space) */}
      {!isReadingMode && (
        <div className="px-3 sm:px-4 py-2 border-b border-stone-200 bg-stone-50/80 flex flex-nowrap overflow-x-auto sm:overflow-visible sm:flex-wrap items-center gap-1 [&>*]:shrink-0">
        {!showSource && editor && (
          <>
            {/* Undo / Redo */}
            <button
              type="button"
              onClick={() => editor.chain().focus().undo().run()}
              disabled={!editor.can().undo()}
              className="p-1.5 rounded text-stone-700 hover:bg-stone-200/70 disabled:opacity-30 cursor-pointer"
              title="復原 (⌘Z)"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().redo().run()}
              disabled={!editor.can().redo()}
              className="p-1.5 rounded text-stone-700 hover:bg-stone-200/70 disabled:opacity-30 cursor-pointer"
              title="重做 (⌘⇧Z)"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />

            {/* Headings */}
            <button
              type="button"
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 1 }).run()
              }
              className={toolBtn(editor.isActive('heading', { level: 1 }))}
              title="大標題 (H1)"
            >
              <Heading1 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 2 }).run()
              }
              className={toolBtn(editor.isActive('heading', { level: 2 }))}
              title="中標題 (H2)"
            >
              <Heading2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor.chain().focus().toggleHeading({ level: 3 }).run()
              }
              className={toolBtn(editor.isActive('heading', { level: 3 }))}
              title="小標題 (H3)"
            >
              <Heading3 className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />

            {/* Inline Marks */}
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBold().run()}
              className={toolBtn(editor.isActive('bold'))}
              title="粗體 (⌘B)"
            >
              <Bold className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleItalic().run()}
              className={toolBtn(editor.isActive('italic'))}
              title="斜體 (⌘I)"
            >
              <Italic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              className={toolBtn(editor.isActive('underline'))}
              title="底線 (⌘U)"
            >
              <UnderlineIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleStrike().run()}
              className={toolBtn(editor.isActive('strike'))}
              title="刪除線"
            >
              <Strikethrough className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleHighlight().run()}
              className={toolBtn(editor.isActive('highlight'))}
              title="螢光重點標記"
            >
              <Highlighter className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleCode().run()}
              className={toolBtn(editor.isActive('code'))}
              title="行內程式碼"
            >
              <Code className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />

            {/* Indent & Alignment */}
            <button
              type="button"
              onClick={() => {
                if (editor.isActive('listItem')) {
                  editor.chain().focus().liftListItem('listItem').run();
                } else if (editor.isActive('taskItem')) {
                  editor.chain().focus().liftListItem('taskItem').run();
                } else {
                  editor.chain().focus().outdent().run();
                }
              }}
              className="p-1.5 rounded text-stone-700 hover:bg-stone-200/70 cursor-pointer"
              title="減少縮排 (Shift + Tab)"
            >
              <IndentDecrease className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (editor.isActive('listItem')) {
                  editor.chain().focus().sinkListItem('listItem').run();
                } else if (editor.isActive('taskItem')) {
                  editor.chain().focus().sinkListItem('taskItem').run();
                } else {
                  editor.chain().focus().indent().run();
                }
              }}
              className="p-1.5 rounded text-stone-700 hover:bg-stone-200/70 cursor-pointer"
              title="增加縮排 (Tab)"
            >
              <IndentIncrease className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().setTextAlign('left').run()}
              className={toolBtn(editor.isActive({ textAlign: 'left' }))}
              title="靠左對齊"
            >
              <AlignLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor.chain().focus().setTextAlign('center').run()
              }
              className={toolBtn(editor.isActive({ textAlign: 'center' }))}
              title="置中對齊"
            >
              <AlignCenter className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().setTextAlign('right').run()}
              className={toolBtn(editor.isActive({ textAlign: 'right' }))}
              title="靠右對齊"
            >
              <AlignRight className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />

            {/* Lists & Blocks */}
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              className={toolBtn(editor.isActive('bulletList'))}
              title="項目清單"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              className={toolBtn(editor.isActive('orderedList'))}
              title="編號清單"
            >
              <ListOrdered className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleTaskList().run()}
              className={toolBtn(editor.isActive('taskList'))}
              title="待辦核取方塊清單"
            >
              <CheckSquare className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              className={toolBtn(editor.isActive('blockquote'))}
              title="引用區塊"
            >
              <Quote className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().toggleCodeBlock().run()}
              className={toolBtn(editor.isActive('codeBlock'))}
              title="程式碼區塊"
            >
              <FileCode2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().setHorizontalRule().run()}
              className="p-1.5 rounded text-stone-700 hover:bg-stone-200/70 cursor-pointer"
              title="插入分隔線"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleInsertLink}
              className={toolBtn(editor.isActive('link'))}
              title="插入/編輯超連結"
            >
              <Link2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor
                  .chain()
                  .focus()
                  .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                  .run()
              }
              className={toolBtn(editor.isActive('table'))}
              title="插入 3×3 表格"
            >
              <Table2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor.chain().focus().unsetAllMarks().clearNodes().run()
              }
              className="p-1.5 rounded text-stone-700 hover:bg-stone-200/70 cursor-pointer"
              title="清除選取文字格式"
            >
              <RemoveFormatting className="w-4 h-4" />
            </button>
            <span className="w-px h-4 bg-stone-300 mx-1" />
          </>
        )}

        {/* Table Contextual Controls */}
        {!showSource && editor && editor.isActive('table') && (
          <div className="flex items-center gap-1 bg-amber-50 border border-amber-200 rounded-md px-1.5 py-0.5 mr-1 text-[11px]">
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="px-1.5 py-0.5 hover:bg-amber-100 rounded text-amber-900 cursor-pointer"
            >
              +列
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="px-1.5 py-0.5 hover:bg-amber-100 rounded text-amber-900 cursor-pointer"
            >
              +欄
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteRow().run()}
              className="px-1.5 py-0.5 hover:bg-red-100 rounded text-red-700 cursor-pointer"
            >
              刪列
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteColumn().run()}
              className="px-1.5 py-0.5 hover:bg-red-100 rounded text-red-700 cursor-pointer"
            >
              刪欄
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="px-1.5 py-0.5 hover:bg-red-100 rounded text-red-700 cursor-pointer"
            >
              刪表
            </button>
          </div>
        )}

        {/* Media & Attachment Upload Buttons */}
        <button
          type="button"
          disabled={Boolean(uploadingLabel)}
          onClick={() => imageInputRef.current?.click()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 disabled:opacity-50 cursor-pointer"
          title="上傳圖片至 Google 雲端硬碟並插入筆記"
        >
          <ImagePlus className="w-3.5 h-3.5 text-amber-700" />
          圖片
        </button>

        <button
          type="button"
          disabled={Boolean(uploadingLabel)}
          onClick={() => videoInputRef.current?.click()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 disabled:opacity-50 cursor-pointer"
          title="上傳影片至 Google 雲端硬碟並整理於右側總覽"
        >
          <Film className="w-3.5 h-3.5 text-amber-700" />
          影片
        </button>

        <button
          type="button"
          onClick={handleInsertYouTube}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-red-400 text-stone-700 cursor-pointer"
          title="貼上 YouTube 連結並嵌入播放器"
        >
          <Youtube className="w-3.5 h-3.5 text-red-600" />
          YouTube
        </button>

        <button
          type="button"
          disabled={Boolean(uploadingLabel)}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 disabled:opacity-50 cursor-pointer"
          title="從本機上傳檔案至 Google 雲端硬碟並整理於右側總覽"
        >
          <Paperclip className="w-3.5 h-3.5 text-amber-700" />
          檔案
        </button>

        <button
          type="button"
          onClick={() => setShowDrivePicker(true)}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 cursor-pointer"
          title="從 Google Drive 挑選多個檔案或一整個資料夾加入筆記"
        >
          <HardDrive className="w-3.5 h-3.5 text-amber-700" />
          Drive 檔案/資料夾
        </button>

        {/* 資料表（Notion 範例與跨筆記引用） */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={() => {
              if (editor && !showTablePicker) {
                savedSelectionRef.current = {
                  from: editor.state.selection.from,
                  to: editor.state.selection.to,
                };
              }
            }}
            onClick={() => setShowTablePicker((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-stone-400 text-stone-700 cursor-pointer"
            title="插入 Notion 風格互動資料表或引用其他筆記的資料表"
          >
            <Table2 className="w-3.5 h-3.5 text-stone-600" />
            範例資料表
          </button>
          {showTablePicker && (
            <div
              className="fixed inset-0 z-50 bg-stone-900/25 backdrop-blur-[1px] flex items-center justify-center p-4"
              onClick={() => setShowTablePicker(false)}
            >
              <div
                className="w-full max-w-sm bg-white border border-stone-200 rounded-2xl shadow-xl p-3.5 space-y-2.5 text-xs"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between pb-1.5 border-b border-stone-100">
                  <span className="font-bold text-stone-800 flex items-center gap-1.5">
                    <Table2 className="w-4 h-4 text-stone-600" />
                    插入或引用 Notion 資料表
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTablePicker(false)}
                    className="p-1 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-[10px] font-semibold text-stone-400 px-1">
                  內建範本
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleInsertNotionTable(createWorkshopScheduleExampleTable())
                  }
                  className="w-full text-left px-3 py-2.5 rounded-xl bg-[#FAF9F6] border border-[#E6E2DA] hover:border-stone-400 text-stone-800 cursor-pointer space-y-0.5"
                >
                  <div className="font-semibold">🧨 研習時程安排（Notion 範例）</div>
                  <div className="text-[11px] text-stone-500">
                    含研習時間、完成檢核、時數加總、準備度與多視圖
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertNotionTable(createBlankNotionTable())}
                  className="w-full text-left px-3 py-2 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 cursor-pointer font-medium"
                >
                  ＋ 建立空白資料表
                </button>

                {(() => {
                  const otherTables: {
                    noteName: string;
                    table: NotionTableData;
                  }[] = [];
                  allFiles.forEach((f) => {
                    const tables = metaMap[f.id]?.dataTables;
                    if (!tables) return;
                    Object.values(tables).forEach((tbl) => {
                      if (tbl && tbl.title) {
                        otherTables.push({
                          noteName: stripFileExtension(f.name),
                          table: tbl,
                        });
                      }
                    });
                  });
                  if (otherTables.length === 0) return null;
                  return (
                    <div className="pt-2 border-t border-stone-100 space-y-1.5">
                      <div className="text-[10px] font-semibold text-stone-400 px-1">
                        引用現有筆記資料表（{otherTables.length}）
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-stone-100">
                        {otherTables.map((item) => (
                          <button
                            key={item.table.id}
                            type="button"
                            onClick={() => handleInsertNotionTable(item.table)}
                            className="w-full text-left px-2.5 py-2 hover:bg-stone-50 rounded-lg cursor-pointer"
                          >
                            <div className="font-medium text-stone-800 truncate">
                              {item.table.title}
                            </div>
                            <div className="text-[10px] text-stone-400 truncate">
                              來源：{item.noteName}（{item.table.rows.length} 筆）
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* 雙向關聯 Picker（專案 / 領域 / 資源 / 封存，關聯後同步插入游標位置） */}
        <div className="relative">
          {(() => {
            const directIds = Array.isArray(meta.linkedNoteIds)
              ? meta.linkedNoteIds
              : [];
            const backlinkIds = allFiles
              .filter(
                (f) =>
                  f.id !== file.id &&
                  Array.isArray(metaMap[f.id]?.linkedNoteIds) &&
                  metaMap[f.id].linkedNoteIds!.includes(file.id)
              )
              .map((f) => f.id);
            const allLinkedIds = Array.from(
              new Set([...directIds, ...backlinkIds])
            );
            const linkedSet = new Set(allLinkedIds);
            const linkedItems = allLinkedIds
              .map((id) => allFiles.find((f) => f.id === id))
              .filter((f): f is ParaDriveFile => Boolean(f));
            const bucketBadge = (b: ParaBucket) =>
              b === 'projects'
                ? '專案'
                : b === 'areas'
                ? '領域'
                : b === 'resources'
                ? '資源'
                : b === 'archives'
                ? '封存'
                : '收集箱';

            return (
              <>
                <button
                  type="button"
                  onMouseDown={() => {
                    if (editor && !showResourcePicker) {
                      savedSelectionRef.current = {
                        from: editor.state.selection.from,
                        to: editor.state.selection.to,
                      };
                    }
                  }}
                  onClick={() => setShowResourcePicker((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white border border-stone-200 hover:border-amber-500 text-stone-700 cursor-pointer"
                  title="建立跨分類雙向關聯（專案 / 領域 / 資源 / 封存），並於游標處插入連結"
                >
                  <Link2 className="w-3.5 h-3.5 text-amber-700" />
                  雙向關聯{linkedItems.length > 0 ? ` (${linkedItems.length})` : ''}
                </button>
                {showResourcePicker && (
                  <div
                    className="fixed inset-0 z-50 bg-stone-900/25 backdrop-blur-[1px] flex items-center justify-center p-4"
                    onClick={() => setShowResourcePicker(false)}
                  >
                    <div
                      className="w-full max-w-sm bg-white border border-stone-200 rounded-2xl shadow-xl p-3.5 space-y-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-between pb-1.5 border-b border-stone-100 text-xs">
                        <span className="font-bold text-stone-800 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 text-amber-700" />
                          雙向關聯（選擇後於游標插入連結）
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowResourcePicker(false)}
                          className="p-1 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    {linkedItems.length > 0 && (
                      <div className="space-y-1 pb-1.5 border-b border-stone-100">
                        <div className="text-[10px] font-semibold text-stone-400">
                          已雙向關聯（點擊開啟）
                        </div>
                        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                          {linkedItems.map((item) => (
                            <div
                              key={item.id}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50/80 border border-amber-200 text-[11px] text-stone-700"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setShowResourcePicker(false);
                                  onOpenFile(item);
                                }}
                                className="hover:text-amber-900 cursor-pointer truncate max-w-[160px]"
                              >
                                [{bucketBadge(item.bucket)}]{' '}
                                {stripFileExtension(item.name)}
                              </button>
                              {onToggleBidirectionalLink && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onToggleBidirectionalLink(
                                      item.id,
                                      'remove'
                                    )
                                  }
                                  className="text-stone-400 hover:text-red-600 cursor-pointer"
                                  title="解除雙向關聯"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      value={resourceQuery}
                      onChange={(e) => setResourceQuery(e.target.value)}
                      placeholder="搜尋專案 / 領域 / 資源 / 封存..."
                      autoFocus
                      className="w-full px-2.5 py-1 text-xs border border-stone-200 rounded-lg focus:outline-none focus:border-amber-600"
                    />
                    <div className="max-h-52 overflow-y-auto divide-y divide-stone-100">
                      {linkableNotes.length === 0 ? (
                        <p className="text-[11px] text-stone-400 text-center py-3">
                          無符合的項目
                        </p>
                      ) : (
                        linkableNotes.map((target) => {
                          const already = linkedSet.has(target.id);
                          return (
                            <button
                              key={target.id}
                              type="button"
                              onClick={() =>
                                void handleInsertBidirectionalLink(target)
                              }
                              className="w-full text-left px-2 py-1.5 text-xs text-stone-700 hover:bg-amber-50 rounded cursor-pointer flex items-center justify-between gap-1.5"
                            >
                              <span className="truncate">
                                <span
                                  className={`text-[10px] font-semibold mr-1 px-1 rounded ${
                                    target.bucket === 'archives'
                                      ? 'bg-stone-100 text-stone-500'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {bucketBadge(target.bucket)}
                                </span>
                                {stripFileExtension(target.name)}
                              </span>
                              {already && (
                                <span className="text-[10px] text-emerald-700 shrink-0">
                                  已關聯
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>

        {/* Voice Dictation */}
        {hasSpeechSupport && !showSource && (
          <button
            type="button"
            onClick={toggleDictation}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border cursor-pointer ${
              isDictating
                ? 'bg-red-50 border-red-300 text-red-700 animate-pulse'
                : 'bg-white border-stone-200 hover:border-amber-500 text-stone-700'
            }`}
            title="語音速記（繁體中文）"
          >
            {isDictating ? (
              <>
                <MicOff className="w-3.5 h-3.5" />
                停止
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-amber-700" />
                語音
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
      )}

      {/* Main Editable Area */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto relative ${
          isDragging ? 'ring-2 ring-inset ring-amber-500 bg-amber-50/30' : ''
        }`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={(e) => void handleDrop(e)}
        onPaste={(e) => void handlePaste(e)}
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
          <EditorContent editor={editor} className="h-full" />
        )}
      </div>

      <GoogleDrivePickerModal
        isOpen={showDrivePicker}
        token={token}
        onClose={() => setShowDrivePicker(false)}
        onAttachItems={handleAttachExistingDriveItems}
        onError={onError}
      />
    </div>
  );
}
