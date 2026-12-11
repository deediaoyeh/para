import { useEffect, useState } from 'react';
import {
  Check,
  ChevronRight,
  File as FileIcon,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Search,
  Video,
  X,
} from 'lucide-react';
import {
  type DriveBrowserItem,
  listDriveFolderFilesRecursive,
  listDriveFolderItems,
} from '../services/googleDrive';
import type { NoteAttachmentItem } from '../types/para';

interface GoogleDrivePickerModalProps {
  isOpen: boolean;
  token: string;
  onClose: () => void;
  onAttachItems: (items: NoteAttachmentItem[]) => void;
  onError: (err: unknown) => void;
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';

function toNoteAttachment(item: DriveBrowserItem): NoteAttachmentItem {
  const mime = item.mimeType || 'application/octet-stream';
  const kind: NoteAttachmentItem['kind'] = mime.startsWith('image/')
    ? 'image'
    : mime.startsWith('video/')
    ? 'video'
    : 'file';
  return {
    id: item.id,
    name: item.name,
    kind,
    mimeType: mime,
    size: Number(item.size ?? 0),
    webViewLink:
      item.webViewLink || `https://drive.google.com/file/d/${item.id}/view`,
  };
}

export function GoogleDrivePickerModal({
  isOpen,
  token,
  onClose,
  onAttachItems,
  onError,
}: GoogleDrivePickerModalProps) {
  const [breadcrumbs, setBreadcrumbs] = useState<
    { id: string; name: string }[]
  >([{ id: 'root', name: '我的雲端硬碟' }]);
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<DriveBrowserItem[]>([]);
  const [selectedMap, setSelectedMap] = useState<
    Record<string, DriveBrowserItem>
  >({});
  const [isLoading, setIsLoading] = useState(false);
  const [isImportingFolder, setIsImportingFolder] = useState<string | null>(
    null
  );

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  useEffect(() => {
    if (!isOpen || !token) return;
    let cancelled = false;
    setIsLoading(true);
    listDriveFolderItems(token, currentFolder.id, searchQuery)
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch((err) => {
        if (!cancelled) onError(err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, token, currentFolder.id, searchQuery]);

  if (!isOpen) return null;

  const selectedCount = Object.keys(selectedMap).length;
  const currentFiles = items.filter((i) => i.mimeType !== FOLDER_MIME);

  const toggleSelectFile = (item: DriveBrowserItem) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = item;
      }
      return next;
    });
  };

  const handleSelectAllInFolder = () => {
    if (currentFiles.length === 0) return;
    setSelectedMap((prev) => {
      const allSelected = currentFiles.every((f) => Boolean(prev[f.id]));
      const next = { ...prev };
      if (allSelected) {
        for (const f of currentFiles) delete next[f.id];
      } else {
        for (const f of currentFiles) next[f.id] = f;
      }
      return next;
    });
  };

  const handleImportWholeFolder = async (
    folderId: string,
    folderName: string
  ) => {
    setIsImportingFolder(folderId);
    try {
      const files = await listDriveFolderFilesRecursive(token, folderId, 150);
      if (files.length === 0) {
        window.alert(`資料夾「${folderName}」內沒有可加入的檔案。`);
        return;
      }
      onAttachItems(files.map(toNoteAttachment));
      setSelectedMap({});
      onClose();
    } catch (err) {
      onError(err);
    } finally {
      setIsImportingFolder(null);
    }
  };

  const handleConfirmSelected = () => {
    const list = Object.values(selectedMap).map(toNoteAttachment);
    if (list.length === 0) return;
    onAttachItems(list);
    setSelectedMap({});
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-stone-200 rounded-2xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-amber-700" />
            <h2 className="text-sm font-bold text-stone-900">
              從 Google Drive 加入檔案或資料夾
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 hover:bg-stone-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Breadcrumbs */}
        <div className="px-4 py-2.5 border-b border-stone-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 text-xs overflow-x-auto">
              {breadcrumbs.map((bc, idx) => (
                <div key={bc.id} className="flex items-center gap-1 shrink-0">
                  {idx > 0 && (
                    <ChevronRight className="w-3 h-3 text-stone-400" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setBreadcrumbs((prev) => prev.slice(0, idx + 1));
                    }}
                    className={`px-1.5 py-0.5 rounded hover:bg-stone-100 cursor-pointer ${
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-stone-900'
                        : 'text-stone-500'
                    }`}
                  >
                    {bc.name}
                  </button>
                </div>
              ))}
            </div>

            {currentFolder.id !== 'root' && !searchQuery && (
              <button
                type="button"
                disabled={Boolean(isImportingFolder)}
                onClick={() =>
                  void handleImportWholeFolder(
                    currentFolder.id,
                    currentFolder.name
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-medium cursor-pointer disabled:opacity-50 shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                {isImportingFolder === currentFolder.id
                  ? '掃描中...'
                  : '加入整個目前資料夾'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋 Google Drive 檔案或資料夾..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-stone-200 rounded-lg focus:outline-none focus:border-amber-600"
              />
            </div>
            {currentFiles.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllInFolder}
                className="px-2.5 py-1.5 text-xs border border-stone-200 rounded-lg hover:bg-stone-50 text-stone-700 cursor-pointer shrink-0"
              >
                {currentFiles.every((f) => Boolean(selectedMap[f.id]))
                  ? '取消全選'
                  : '全選本層檔案'}
              </button>
            )}
          </div>
        </div>

        {/* File List */}
        <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-stone-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              載入雲端硬碟內容中...
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-xs text-stone-400">
              此資料夾目前無符合項目
            </div>
          ) : (
            items.map((item) => {
              const isFolder = item.mimeType === FOLDER_MIME;
              const checked = Boolean(selectedMap[item.id]);
              const isImage = item.mimeType.startsWith('image/');
              const isVideo = item.mimeType.startsWith('video/');

              if (isFolder) {
                return (
                  <div
                    key={item.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-amber-50/40"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setBreadcrumbs((prev) => [
                          ...prev,
                          { id: item.id, name: item.name },
                        ]);
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <Folder className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="text-xs font-medium text-stone-800 truncate">
                        {item.name}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(isImportingFolder)}
                      onClick={() =>
                        void handleImportWholeFolder(item.id, item.name)
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-200 bg-white hover:border-amber-500 text-[11px] text-stone-700 hover:text-amber-900 cursor-pointer shrink-0 disabled:opacity-50"
                      title="遞迴加入此資料夾內的所有檔案"
                    >
                      <FolderPlus className="w-3 h-3 text-amber-700" />
                      {isImportingFolder === item.id
                        ? '加入中...'
                        : '加入整個資料夾'}
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={item.id}
                  onClick={() => toggleSelectFile(item)}
                  className={`px-4 py-2 flex items-center gap-2.5 cursor-pointer hover:bg-stone-50 ${
                    checked ? 'bg-amber-50/70' : ''
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'bg-amber-700 border-amber-700 text-white'
                        : 'border-stone-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3" />}
                  </div>
                  {isImage ? (
                    <ImageIcon className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : isVideo ? (
                    <Video className="w-4 h-4 text-sky-600 shrink-0" />
                  ) : (
                    <FileIcon className="w-4 h-4 text-stone-500 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-stone-800 truncate">
                      {item.name}
                    </div>
                    {item.modifiedTime && (
                      <div className="text-[10px] text-stone-400">
                        {new Date(item.modifiedTime).toLocaleDateString('zh-TW')}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-stone-200 bg-stone-50 flex items-center justify-between text-xs">
          <span className="text-stone-500">
            已選取 <strong>{selectedCount}</strong> 個檔案（可跨資料夾累計多選）
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-stone-600 hover:text-stone-900 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={handleConfirmSelected}
              className="px-3.5 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white font-medium cursor-pointer"
            >
              加入已選檔案 ({selectedCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
