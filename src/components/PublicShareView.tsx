import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Compass,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Flag,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Paperclip,
  Printer,
  ShieldAlert,
  Sparkles,
  Tag,
  Target,
} from 'lucide-react';
import type { NotionTableData, ParaNoteMeta } from '../types/para';
import { readPublicDriveFile } from '../services/googleDrive';
import { getStoredToken } from '../services/googleAuth';
import { parseHtmlWithMeta } from '../utils/htmlMeta';
import { parseMarkdownWithFrontmatter } from '../utils/frontmatter';
import { extractAllNoteAssets } from '../utils/htmlAttachments';
import { decodeNotionTablePayload } from '../utils/notionTablePresets';
import {
  PROJECT_STATUS_OPTIONS,
  getDeadlineCountdown,
  stripFileExtension,
} from '../utils/paraHelpers';
import {
  ImageLightboxModal,
  downloadImageFile,
} from './ImageLightboxModal';
import { ProjectMemoCards } from './ProjectMemoCards';
import { NotionDataTableCard } from './NotionDataTableView';

interface PublicShareViewProps {
  fileId: string;
  apiKey: string;
}

/** 將公開 HTML 內的 Google Drive 圖片與 YouTube 卡片轉換為外部免登入可直接顯示的格式 */
function preparePublicHtml(rawHtml: string): {
  html: string;
  tables: NotionTableData[];
} {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const tables: NotionTableData[] = [];
  doc.querySelectorAll<HTMLElement>('div[data-para-table]').forEach((el) => {
    const payload = el.getAttribute('data-table-payload') || '';
    const parsed = decodeNotionTablePayload(payload);
    if (parsed) {
      tables.push(parsed);
      el.remove();
    }
  });
  doc.querySelectorAll<HTMLImageElement>('img[data-drive-file-id]').forEach((img) => {
    const id = img.getAttribute('data-drive-file-id');
    if (id) {
      img.setAttribute('src', `https://lh3.googleusercontent.com/d/${id}=s0`);
      img.setAttribute('data-fallback-step', '0');
      img.setAttribute(
        'onerror',
        `const s=this.dataset.fallbackStep||'0';if(s==='0'){this.dataset.fallbackStep='1';this.src='https://drive.google.com/thumbnail?id=${id}&sz=w2000';}else if(s==='1'){this.dataset.fallbackStep='2';this.src='https://drive.google.com/uc?export=view&id=${id}';}`
      );
      img.setAttribute('title', '雙擊可放大至原尺寸並儲存圖片');
      img.classList.add('cursor-zoom-in');
    }
  });
  doc.querySelectorAll<HTMLElement>('[data-youtube-video]').forEach((el) => {
    const videoId = el.getAttribute('data-youtube-video');
    if (videoId && !el.querySelector('iframe')) {
      const iframe = doc.createElement('iframe');
      iframe.setAttribute('src', `https://www.youtube.com/embed/${videoId}`);
      iframe.setAttribute('allowfullscreen', 'true');
      iframe.setAttribute(
        'style',
        'width: 100%; aspect-ratio: 16 / 9; border: 0; border-radius: 0.75rem;'
      );
      el.appendChild(iframe);
    }
  });
  return { html: doc.body.innerHTML, tables };
}

export function PublicShareView({ fileId, apiKey }: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [modifiedTime, setModifiedTime] = useState<string | undefined>();
  const [isHtml, setIsHtml] = useState(true);
  const [meta, setMeta] = useState<ParaNoteMeta>({});
  const [content, setContent] = useState('');
  const [publicTables, setPublicTables] = useState<NotionTableData[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<{
    src: string;
    alt?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    if (!apiKey) {
      setErrorMsg('尚未設定公開唯讀讀取金鑰（API Key），請通知專案擁有者完成設定。');
      setLoading(false);
      return;
    }

    readPublicDriveFile(fileId, apiKey, getStoredToken())
      .then((res) => {
        if (cancelled) return;
        const htmlFlag =
          res.name.toLowerCase().endsWith('.html') ||
          res.name.toLowerCase().endsWith('.htm') ||
          res.mimeType === 'text/html';
        setTitle(stripFileExtension(res.name));
        setModifiedTime(res.modifiedTime);
        setIsHtml(htmlFlag);

        if (htmlFlag) {
          const parsed = parseHtmlWithMeta(res.raw);
          setMeta(parsed.meta);
          const prepped = preparePublicHtml(parsed.html);
          setContent(prepped.html);
          setPublicTables(prepped.tables);
        } else {
          const parsed = parseMarkdownWithFrontmatter(res.raw);
          setMeta(parsed.meta);
          setContent(parsed.body);
          setPublicTables([]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : '無法讀取此公開唯讀專案'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fileId, apiKey]);

  const assets = useMemo(
    () => extractAllNoteAssets(content, isHtml, meta.sourceUrl, meta.attachments),
    [content, isHtml, meta.sourceUrl, meta.attachments]
  );

  const totalAssets =
    assets.images.length +
    assets.videos.length +
    assets.files.length +
    assets.links.filter((l) => !l.noteId).length;

  const statusOpt = PROJECT_STATUS_OPTIONS.find(
    (s) => s.value === (meta.status ?? 'active')
  );
  const countdown = getDeadlineCountdown(meta.deadline);
  const progress = Math.max(0, Math.min(100, Number(meta.progress ?? 0)));
  const milestones = Array.isArray(meta.milestones) ? meta.milestones : [];
  const doneMilestones = milestones.filter((m) => m.done).length;
  const pinnedMemos = Array.isArray(meta.memos)
    ? meta.memos.filter((m) => m.pinned)
    : [];
  const tags = Array.isArray(meta.tags) ? meta.tags : [];

  const handleCopyCurrentUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-stone-50 text-stone-500 gap-3 p-4">
        <div className="w-11 h-11 rounded-2xl bg-white border border-stone-200 shadow-xs flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-amber-700" />
        </div>
        <div className="text-xs font-medium tracking-wide text-stone-600">
          正在載入公開唯讀專案...
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-stone-100 p-4">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-bold text-stone-900">
              無法檢視此分享內容
            </h1>
            <p className="text-xs text-stone-600 leading-relaxed">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium transition-colors duration-200 cursor-pointer"
          >
            重新整理頁面
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#FAF9F6] text-stone-800 flex flex-col overflow-x-hidden">
      {/* Top Sticky Glass Header */}
      <header className="bg-[#FAF9F6]/90 backdrop-blur-md border-b border-[#E8E4DC] sticky top-0 z-20 print:hidden">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-stone-800 text-stone-100 flex items-center justify-center shrink-0">
              <Layers className="w-3.5 h-3.5 text-stone-300" />
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#EFECE6] border border-[#E2DDD3] text-stone-700 shrink-0">
              <Eye className="w-3 h-3 text-stone-500" />
              公開唯讀檢視
            </span>
            {modifiedTime && (
              <span className="hidden sm:inline text-xs text-stone-500 truncate">
                更新於 {new Date(modifiedTime).toLocaleDateString('zh-TW')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyCurrentUrl()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 hover:border-stone-300 hover:bg-stone-50 text-xs font-medium text-stone-700 transition-colors duration-200 cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  已複製
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-stone-500" />
                  <span className="hidden sm:inline">複製連結</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium transition-colors duration-200 cursor-pointer"
              title="列印或另存 PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">列印 / PDF</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-10 space-y-4 sm:space-y-6">
        {/* Hero Project Overview Card */}
        <section className="bg-white border border-[#E8E4DC] rounded-2xl overflow-hidden shadow-2xs">
          <div className="h-[2px] bg-[#D6CFC2]" />
          <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-stone-500">
                  <span className="uppercase tracking-widest text-stone-500 font-medium">
                    PARA Project Brief
                  </span>
                  {modifiedTime && (
                    <span className="sm:hidden">
                      · 更新於 {new Date(modifiedTime).toLocaleDateString('zh-TW')}
                    </span>
                  )}
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight leading-snug">
                  {title}
                </h1>
              </div>
              {statusOpt && (
                <span
                  className={`text-xs font-semibold px-3 py-1 rounded-full shrink-0 ${statusOpt.badgeClass}`}
                >
                  {statusOpt.label}
                </span>
              )}
            </div>

            {/* Tags */}
            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-stone-100 text-stone-700 text-[11px] font-medium"
                  >
                    <Tag className="w-3 h-3 text-stone-400" />
                    {tag}
                  </span>
                ))}
              </div>
            )}

            {/* Structured Metadata Grid */}
            {(meta.startDate ||
              meta.deadline ||
              meta.deliverable ||
              meta.area ||
              meta.sourceUrl) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {(meta.startDate || meta.deadline) && (
                  <div className="p-3 rounded-xl bg-stone-50/80 border border-stone-200/70 flex items-start gap-2.5">
                    <Calendar className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-medium text-stone-500">
                        專案期程
                      </div>
                      <div className="text-xs font-semibold text-stone-800 flex flex-wrap items-center gap-1.5">
                        <span>
                          {meta.startDate || '未定'} → {meta.deadline || '未定'}
                        </span>
                        {countdown && (
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              countdown.tone === 'overdue'
                                ? 'bg-red-100 text-red-700'
                                : countdown.tone === 'soon'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-stone-200/80 text-stone-700'
                            }`}
                          >
                            {countdown.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {meta.deliverable && (
                  <div className="p-3 rounded-xl bg-stone-50/80 border border-stone-200/70 flex items-start gap-2.5">
                    <Target className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-medium text-stone-500">
                        預期交付成果
                      </div>
                      <div className="text-xs font-semibold text-stone-800 break-words">
                        {meta.deliverable}
                      </div>
                    </div>
                  </div>
                )}

                {meta.area && (
                  <div className="p-3 rounded-xl bg-stone-50/80 border border-stone-200/70 flex items-start gap-2.5">
                    <Compass className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-medium text-stone-500">
                        隸屬領域
                      </div>
                      <div className="text-xs font-semibold text-stone-800">
                        {meta.area}
                      </div>
                    </div>
                  </div>
                )}

                {meta.sourceUrl && (
                  <div className="p-3 rounded-xl bg-stone-50/80 border border-stone-200/70 flex items-start gap-2.5">
                    <Globe className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[11px] font-medium text-stone-500">
                        來源參考網址
                      </div>
                      <a
                        href={meta.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-amber-800 hover:underline truncate block"
                      >
                        {meta.sourceUrl}
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Progress Bar */}
            {typeof meta.progress === 'number' && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-stone-500">整體完成進度</span>
                  <span className="font-semibold text-stone-800">{progress}%</span>
                </div>
                <div className="h-2 bg-[#EFECE6] rounded-full overflow-hidden">
                  <div
                    style={{ width: `${progress}%` }}
                    className="h-full bg-stone-700 rounded-full transition-all duration-300"
                  />
                </div>
              </div>
            )}

            {/* Milestones */}
            {milestones.length > 0 && (
              <div className="pt-4 border-t border-stone-100 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-stone-800 flex items-center gap-1.5">
                    <Flag className="w-3.5 h-3.5 text-amber-700" />
                    專案關鍵里程碑
                  </span>
                  <span className="text-[11px] font-medium text-stone-500">
                    已完成 {doneMilestones} / {milestones.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {milestones.map((m) => (
                    <div
                      key={m.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                        m.done
                          ? 'bg-emerald-50/50 border-emerald-200/80'
                          : 'bg-stone-50/80 border-stone-200/80'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {m.done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-stone-400 shrink-0" />
                        )}
                        <span
                          className={`truncate font-medium ${
                            m.done ? 'line-through text-stone-400' : 'text-stone-800'
                          }`}
                        >
                          {m.title}
                        </span>
                      </span>
                      <span className="text-[11px] text-stone-500 shrink-0 font-mono">
                        {m.date}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Pinned Project Memo Cards */}
        {pinnedMemos.length > 0 && (
          <section className="space-y-2.5">
            <div className="text-xs font-bold text-stone-700 flex items-center gap-1.5 px-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-700" />
              重點備忘摘要
            </div>
            <ProjectMemoCards
              memos={pinnedMemos}
              onChangeMemos={() => undefined}
              readOnlyPinnedOnly
            />
          </section>
        )}

        {/* Interactive Notion-style Data Tables */}
        {publicTables.length > 0 && (
          <section className="space-y-4">
            {publicTables.map((tbl) => (
              <NotionDataTableCard key={tbl.id} data={tbl} readOnly />
            ))}
          </section>
        )}

        {/* Editorial Main Content */}
        <article
          className="bg-white border border-stone-200/90 rounded-2xl shadow-xs overflow-hidden"
          onDoubleClick={(e) => {
            const target = e.target as HTMLElement | null;
            const img = target?.closest('img');
            if (img) {
              e.preventDefault();
              setLightboxImg({
                src: img.currentSrc || img.src,
                alt: img.alt || '圖片',
              });
            }
          }}
        >
          {assets.images.length > 0 && (
            <div className="px-6 py-2 bg-stone-50/80 border-b border-stone-100 flex items-center justify-between text-[11px] text-stone-500 print:hidden">
              <span className="inline-flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-amber-700" />
                提示：對內文圖片「點兩下」可開啟 1:1 原始尺寸並下載儲存
              </span>
            </div>
          )}

          <div className="p-4 sm:p-10">
            {isHtml ? (
              <div
                className="ProseMirror max-w-none leading-relaxed text-stone-800"
                dangerouslySetInnerHTML={{ __html: content }}
              />
            ) : (
              <div className="markdown-preview text-sm sm:text-base text-stone-800 leading-relaxed">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
              </div>
            )}
          </div>
        </article>

        {/* Public Attachments & Links */}
        {totalAssets > 0 && (
          <section className="bg-white border border-stone-200/90 rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-stone-800 flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-amber-700" />
                附加檔案、圖片與參考資源
              </h2>
              <span className="text-xs font-medium text-stone-400">
                共 {totalAssets} 項
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {assets.files.map((f, i) => (
                <a
                  key={`f-${i}`}
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-stone-50/80 border border-stone-200 hover:border-amber-500 hover:bg-amber-50/40 text-xs text-stone-800 transition-colors duration-200 cursor-pointer"
                >
                  <span className="flex items-center gap-2 truncate font-medium">
                    <Paperclip className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="truncate">{f.label}</span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                </a>
              ))}
              {assets.videos.map((v, i) => (
                <a
                  key={`v-${i}`}
                  href={v.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-stone-50/80 border border-stone-200 hover:border-amber-500 hover:bg-amber-50/40 text-xs text-stone-800 transition-colors duration-200 cursor-pointer"
                >
                  <span className="flex items-center gap-2 truncate font-medium">
                    <Film className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="truncate">{v.label}</span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                </a>
              ))}
              {assets.images.map((img, i) => {
                const resolvedImgUrl = img.id
                  ? `https://lh3.googleusercontent.com/d/${img.id}=s0`
                  : img.url;
                return (
                  <div
                    key={`img-${i}`}
                    className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-stone-50/80 border border-stone-200 hover:border-amber-500 hover:bg-amber-50/40 text-xs text-stone-800 transition-colors duration-200"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImg({ src: resolvedImgUrl, alt: img.label })
                      }
                      className="flex items-center gap-2 truncate flex-1 text-left font-medium cursor-pointer hover:text-amber-900"
                      title="點擊檢視原尺寸圖片"
                    >
                      <ImageIcon className="w-4 h-4 text-amber-700 shrink-0" />
                      <span className="truncate">{img.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadImageFile(resolvedImgUrl, img.label)
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-stone-200 hover:border-amber-500 text-[11px] font-medium text-stone-700 hover:text-amber-900 cursor-pointer shrink-0 transition-colors duration-200"
                      title="儲存原圖"
                    >
                      <Download className="w-3 h-3" />
                      儲存
                    </button>
                  </div>
                );
              })}
              {assets.links
                .filter((l) => !l.noteId)
                .map((lnk, i) => (
                  <a
                    key={`lnk-${i}`}
                    href={lnk.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-stone-50/80 border border-stone-200 hover:border-amber-500 hover:bg-amber-50/40 text-xs text-stone-800 transition-colors duration-200 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 truncate font-medium">
                      <Link2 className="w-4 h-4 text-amber-700 shrink-0" />
                      <span className="truncate">{lnk.label}</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  </a>
                ))}
            </div>
          </section>
        )}
      </main>

      {/* Clean Editorial Footer */}
      <footer className="border-t border-stone-200/80 bg-white/70 mt-8 print:hidden">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between text-[11px] text-stone-500">
          <span>PARA 個人工作空間 · 唯讀分享視圖</span>
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="inline-flex items-center gap-1 text-stone-600 hover:text-stone-900 font-medium cursor-pointer"
          >
            <ArrowUp className="w-3 h-3" />
            回到頂端
          </button>
        </div>
      </footer>

      <ImageLightboxModal
        src={lightboxImg?.src ?? null}
        alt={lightboxImg?.alt}
        onClose={() => setLightboxImg(null)}
      />
    </div>
  );
}
