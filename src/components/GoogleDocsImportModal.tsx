import { useCallback, useEffect, useState } from 'react';
import {
  CheckSquare,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  exportGoogleDocAsHtml,
  listGoogleDocs,
  trashDriveFile,
  type GoogleDocSummary,
} from '../services/googleDrive';

interface GoogleDocsImportModalProps {
  isOpen: boolean;
  token: string;
  onClose: () => void;
  onImportDoc: (
    title: string,
    htmlBody: string,
    sourceUrl?: string
  ) => Promise<void>;
  onError: (err: unknown) => void;
}

export function GoogleDocsImportModal({
  isOpen,
  token,
  onClose,
  onImportDoc,
  onError,
}: GoogleDocsImportModalProps) {
  const [docs, setDocs] = useState<GoogleDocSummary[]>([]);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [trashSourceAfterImport, setTrashSourceAfterImport] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const fetchDocs = useCallback(
    async (search = '') => {
      setIsLoading(true);
      try {
        const items = await listGoogleDocs(token, search);
        setDocs(items);
      } catch (err) {
        onError(err);
      } finally {
        setIsLoading(false);
      }
    },
    [token, onError]
  );

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIds(new Set());
      void fetchDocs('');
    }
  }, [isOpen, fetchDocs]);

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleImportSelected = async (targetDocs: GoogleDocSummary[]) => {
    if (targetDocs.length === 0 || isImporting) return;
    setIsImporting(true);
    try {
      for (const docItem of targetDocs) {
        const bodyHtml = await exportGoogleDocAsHtml(token, docItem.id);
        await onImportDoc(
          docItem.name,
          bodyHtml,
          trashSourceAfterImport ? undefined : docItem.webViewLink
        );
        if (trashSourceAfterImport) {
          await trashDriveFile(token, docItem.id);
        }
      }
      onClose();
    } catch (err) {
      onError(err);
    } finally {
      setIsImporting(false);
    }
  };

  const selectedDocs = docs.filter((d) => selectedIds.has(d.id));

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl border border-stone-200 shadow-xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-stone-200 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              從 Google 文件 / Keep 匯入收集箱
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              在手機或網頁版 Google Keep 點「更多 →{' '}
              <strong>複製到 Google 文件</strong>」後，即可於此一鍵匯入收集箱。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-400 hover:text-stone-700 p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="px-5 py-3 border-b border-stone-100 bg-stone-50/70 flex items-center gap-2">
          <div className="flex-1 relative">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void fetchDocs(query);
              }}
              placeholder="搜尋 Google 文件標題（按 Enter 查詢）..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-stone-200 rounded-lg focus:outline-none focus:border-amber-600"
            />
          </div>
          <button
            type="button"
            onClick={() => void fetchDocs(query)}
            disabled={isLoading}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs bg-white border border-stone-200 hover:border-amber-500 text-stone-700 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            重新整理
          </button>
        </div>

        {/* Doc List */}
        <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-stone-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              正在讀取雲端硬碟 Google 文件...
            </div>
          ) : docs.length === 0 ? (
            <div className="py-12 text-center text-xs text-stone-400">
              找不到符合的 Google 文件
            </div>
          ) : (
            docs.map((docItem) => {
              const checked = selectedIds.has(docItem.id);
              return (
                <div
                  key={docItem.id}
                  className={`px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-stone-50 ${
                    checked ? 'bg-amber-50/60' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSelect(docItem.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-amber-700 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-stone-300 shrink-0" />
                    )}
                    <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-stone-800 truncate">
                        {docItem.name}
                      </div>
                      {docItem.modifiedTime && (
                        <div className="text-[10px] text-stone-400">
                          修改時間：
                          {new Date(docItem.modifiedTime).toLocaleString('zh-TW')}
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {docItem.webViewLink && (
                      <a
                        href={docItem.webViewLink}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 text-stone-400 hover:text-stone-700 rounded"
                        title="在 Google 文件開啟"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => void handleImportSelected([docItem])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-stone-100 hover:bg-amber-100 text-stone-700 hover:text-amber-900 rounded-md cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      匯入
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer">
            <input
              type="checkbox"
              checked={trashSourceAfterImport}
              onChange={(e) => setTrashSourceAfterImport(e.target.checked)}
              className="rounded border-stone-300"
            />
            匯入後將原 Google 文件移至垃圾桶
          </label>

          <button
            type="button"
            disabled={selectedDocs.length === 0 || isImporting}
            onClick={() => void handleImportSelected(selectedDocs)}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            {isImporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                匯入中...
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                批次匯入已選 ({selectedDocs.length})
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
