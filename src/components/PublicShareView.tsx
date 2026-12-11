import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Download,
  ExternalLink,
  Eye,
  Film,
  Flag,
  Image as ImageIcon,
  Link2,
  Loader2,
  Paperclip,
  ShieldAlert,
} from 'lucide-react';
import type { ParaNoteMeta } from '../types/para';
import {
  fetchPublicDriveImageBlobUrl,
  readPublicDriveFile,
} from '../services/googleDrive';
import { getStoredToken } from '../services/googleAuth';
import {
  ImageLightboxModal,
  downloadImageFile,
} from './ImageLightboxModal';
import { parseHtmlWithMeta } from '../utils/htmlMeta';
import { parseMarkdownWithFrontmatter } from '../utils/frontmatter';
import { extractAllNoteAssets } from '../utils/htmlAttachments';
import {
  PROJECT_STATUS_OPTIONS,
  getDeadlineCountdown,
  stripFileExtension,
} from '../utils/paraHelpers';

interface PublicShareViewProps {
  fileId: string;
  apiKey: string;
}

/** 將公開 HTML 內的 Google Drive 圖片與 YouTube 卡片轉換為外部免登入可直接顯示的格式 */
function preparePublicHtml(
  rawHtml: string,
  resolvedMap?: Map<string, string>
): string {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll<HTMLImageElement>('img[data-drive-file-id]').forEach((img) => {
    const id = img.getAttribute('data-drive-file-id');
    if (id) {
      const resolved = resolvedMap?.get(id);
      img.setAttribute(
        'src',
        resolved || `https://lh3.googleusercontent.com/d/${id}=s0`
      );
      img.setAttribute('data-fallback-step', '0');
      img.setAttribute(
        'onerror',
        `const s=this.dataset.fallbackStep||'0';if(s==='0'){this.dataset.fallbackStep='1';this.src='https://drive.google.com/thumbnail?id=${id}&sz=w2000';}else if(s==='1'){this.dataset.fallbackStep='2';this.src='https://drive.google.com/uc?export=view&id=${id}';}`
      );
      img.setAttribute(
        'title',
        '雙擊可放大至原尺寸並儲存圖片'
      );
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
  return doc.body.innerHTML;
}

export function PublicShareView({ fileId, apiKey }: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [modifiedTime, setModifiedTime] = useState<string | undefined>();
  const [isHtml, setIsHtml] = useState(true);
  const [meta, setMeta] = useState<ParaNoteMeta>({});
  const [content, setContent] = useState('');
  const [lightboxImg, setLightboxImg] = useState<{
    src: string;
    alt?: string;
  } | null>(null);
  const [publicImgUrlMap, setPublicImgUrlMap] = useState<Record<string, string>>(
    {}
  );

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    setLoading(true);
    setErrorMsg(null);

    if (!apiKey) {
      setErrorMsg('尚未設定公開唯讀讀取金鑰（API Key），請通知專案擁有者完成設定。');
      setLoading(false);
      return;
    }

    readPublicDriveFile(fileId, apiKey, getStoredToken())
      .then(async (res) => {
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
          const initialHtml = preparePublicHtml(parsed.html);
          setContent(initialHtml);

          // 透過 Drive API v3 + API Key 將公開圖片轉為穩定的本地 Blob URL，避免 Drive 轉址或縮圖失效破圖
          const doc = new DOMParser().parseFromString(parsed.html, 'text/html');
          const driveIds = Array.from(
            new Set([
              ...Array.from(
                doc.querySelectorAll<HTMLElement>('img[data-drive-file-id]')
              )
                .map((el) => el.getAttribute('data-drive-file-id'))
                .filter((id): id is string => Boolean(id)),
              ...(parsed.meta.attachments ?? [])
                .filter((a) => a.kind === 'image' && a.id)
                .map((a) => a.id),
            ])
          );
          if (driveIds.length > 0) {
            const resolvedMap = new Map<string, string>();
            await Promise.all(
              driveIds.map(async (id) => {
                try {
                  const blobUrl = await fetchPublicDriveImageBlobUrl(id, apiKey);
                  if (cancelled) {
                    URL.revokeObjectURL(blobUrl);
                    return;
                  }
                  createdUrls.push(blobUrl);
                  resolvedMap.set(id, blobUrl);
                } catch {
                  // fallback 由 img onError 接手處理
                }
              })
            );
            if (!cancelled && resolvedMap.size > 0) {
              setPublicImgUrlMap(Object.fromEntries(resolvedMap));
              setContent(preparePublicHtml(parsed.html, resolvedMap));
            }
          }
        } else {
          const parsed = parseMarkdownWithFrontmatter(res.raw);
          setMeta(parsed.meta);
          setContent(parsed.body);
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
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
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

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-stone-50 text-xs text-stone-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-amber-700" />
        正在載入公開唯讀專案...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-stone-100 p-4">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
          <h1 className="text-base font-bold text-stone-900">
            無法檢視此分享內容
          </h1>
          <p className="text-xs text-stone-500 leading-relaxed">{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-stone-50 text-stone-900">
      {/* Top Banner */}
      <header className="bg-white border-b border-stone-200 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 shrink-0">
              <Eye className="w-3 h-3" />
              公開唯讀檢視
            </span>
            <span className="text-xs text-stone-400 truncate">
              {modifiedTime
                ? `最後更新：${new Date(modifiedTime).toLocaleDateString('zh-TW')}`
                : ''}
            </span>
          </div>
          <span className="text-[11px] text-stone-400 shrink-0">
            PARA 專案分享
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Project Header Card */}
        <section className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-xl sm:text-2xl font-bold text-stone-900">
              {title}
            </h1>
            {statusOpt && (
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${statusOpt.badgeClass}`}
              >
                {statusOpt.label}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-600">
            {meta.startDate && (
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-stone-400" />
                起始：{meta.startDate}
              </span>
            )}
            {meta.deadline && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-700" />
                死線：{meta.deadline}
                {countdown && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                      countdown.tone === 'overdue'
                        ? 'bg-red-100 text-red-700'
                        : countdown.tone === 'soon'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {countdown.label}
                  </span>
                )}
              </span>
            )}
            {meta.deliverable && (
              <span>
                <strong>交付成果：</strong>
                {meta.deliverable}
              </span>
            )}
          </div>

          {typeof meta.progress === 'number' && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-stone-500">
                <span>目前完成進度</span>
                <span className="font-semibold text-stone-700">{progress}%</span>
              </div>
              <div className="h-2 bg-stone-100 rounded-full overflow-hidden">
                <div
                  style={{ width: `${progress}%` }}
                  className="h-full bg-amber-500 rounded-full"
                />
              </div>
            </div>
          )}

          {milestones.length > 0 && (
            <div className="pt-3 border-t border-stone-100 space-y-2">
              <div className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                <Flag className="w-3.5 h-3.5 text-amber-700" />
                專案里程碑（{milestones.filter((m) => m.done).length}/
                {milestones.length}）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {milestones.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-stone-50 border border-stone-200/80 text-xs"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {m.done ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                      )}
                      <span
                        className={`truncate ${
                          m.done ? 'line-through text-stone-400' : 'text-stone-800'
                        }`}
                      >
                        {m.title}
                      </span>
                    </span>
                    <span className="text-[11px] text-stone-400 shrink-0">
                      {m.date}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Main Content */}
        <article
          className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-8 shadow-2xs"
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
          {isHtml ? (
            <div
              className="ProseMirror"
              dangerouslySetInnerHTML={{ __html: content }}
            />
          ) : (
            <div className="markdown-preview text-sm sm:text-base text-stone-800">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
            </div>
          )}
        </article>

        {/* Public Attachments & Links */}
        {totalAssets > 0 && (
          <section className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3 shadow-2xs">
            <h2 className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
              <Paperclip className="w-4 h-4 text-amber-700" />
              相關附加檔案與連結（{totalAssets}）
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {assets.files.map((f, i) => (
                <a
                  key={`f-${i}`}
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 hover:border-amber-500 text-xs text-stone-800"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Paperclip className="w-3.5 h-3.5 text-amber-700 shrink-0" />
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
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 hover:border-amber-500 text-xs text-stone-800"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Film className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span className="truncate">{v.label}</span>
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                </a>
              ))}
              {assets.images.map((img, i) => {
                const resolvedImgUrl =
                  (img.id && publicImgUrlMap[img.id]) ||
                  (img.id
                    ? `https://lh3.googleusercontent.com/d/${img.id}=s0`
                    : img.url);
                return (
                  <div
                    key={`img-${i}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 hover:border-amber-500 text-xs text-stone-800"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImg({ src: resolvedImgUrl, alt: img.label })
                      }
                      className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer hover:text-amber-900"
                      title="點擊檢視原尺寸圖片"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span className="truncate">{img.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadImageFile(resolvedImgUrl, img.label)
                      }
                      className="p-1 text-stone-500 hover:text-amber-700 cursor-pointer shrink-0"
                      title="儲存圖片"
                    >
                      <Download className="w-3.5 h-3.5" />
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
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 hover:border-amber-500 text-xs text-stone-800"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Link2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span className="truncate">{lnk.label}</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  </a>
                ))}
            </div>
          </section>
        )}
      </main>
      <ImageLightboxModal
        src={lightboxImg?.src ?? null}
        alt={lightboxImg?.alt}
        onClose={() => setLightboxImg(null)}
      />
    </div>
  );
}
