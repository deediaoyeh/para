import { useEffect, useState } from 'react';
import { Download, Maximize2, Minimize2, X } from 'lucide-react';

interface ImageLightboxModalProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

export async function downloadImageFile(src: string, filename?: string) {
  const safeName =
    (filename || 'image')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim() || 'image';
  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error('fetch failed');
    const blob = await res.blob();
    const extMatch = blob.type.match(/^image\/([a-z0-9+.-]+)/i);
    let finalName = safeName;
    if (!/\.[a-z0-9]{2,5}$/i.test(finalName) && extMatch) {
      const ext = extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1].replace('+xml', '');
      finalName = `${finalName}.${ext}`;
    }
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch {
    // 若跨網域無法 fetch，改為直接另開原圖連結讓使用者儲存
    window.open(src, '_blank', 'noreferrer');
  }
}

export function ImageLightboxModal({
  src,
  alt,
  onClose,
}: ImageLightboxModalProps) {
  const [actualSize, setActualSize] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth >= 768 : true)
  );
  const [naturalDim, setNaturalDim] = useState<{ w: number; h: number } | null>(
    null
  );
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    if (!src) return;
    setActualSize(
      typeof window !== 'undefined' ? window.innerWidth >= 768 : true
    );
    setNaturalDim(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [src, onClose]);

  if (!src) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/90 backdrop-blur-xs flex flex-col"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="px-4 py-3 flex items-center justify-between gap-3 text-white bg-black/40 border-b border-white/10 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium truncate">{alt || '圖片檢視'}</div>
          {naturalDim && (
            <div className="text-[11px] text-stone-400">
              原始尺寸：{naturalDim.w} × {naturalDim.h} px
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActualSize((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
            title={actualSize ? '切換為符合視窗大小' : '切換為 1:1 原始尺寸'}
          >
            {actualSize ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                符合視窗
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                1:1 原尺寸
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isDownloading}
            onClick={async () => {
              setIsDownloading(true);
              try {
                await downloadImageFile(src, alt);
              } finally {
                setIsDownloading(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {isDownloading ? '儲存中...' : '儲存圖片'}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
            title="關閉 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Image Viewport */}
      <div
        className={`flex-1 overflow-auto p-4 flex ${
          actualSize ? 'items-start justify-start sm:justify-center' : 'items-center justify-center'
        }`}
      >
        <img
          src={src}
          alt={alt || ''}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setActualSize((prev) => !prev);
          }}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              setNaturalDim({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          className={
            actualSize
              ? 'max-w-none max-h-none shadow-2xl rounded cursor-zoom-out'
              : 'max-w-full max-h-full object-contain shadow-2xl rounded cursor-zoom-in'
          }
          title="雙擊可切換 1:1 原尺寸 / 符合視窗"
        />
      </div>
    </div>
  );
}
