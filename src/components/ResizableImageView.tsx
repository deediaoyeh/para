import { useEffect, useRef, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Download, Maximize2 } from 'lucide-react';
import { fetchDriveFileBlobUrl } from '../services/googleDrive';
import {
  ImageLightboxModal,
  downloadImageFile,
} from './ImageLightboxModal';

const sharedBlobCache = new Map<string, string>();

export function ResizableImageView({
  node,
  selected,
  updateAttributes,
  extension,
}: NodeViewProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [resizingWidth, setResizingWidth] = useState<number | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string>(node.attrs.src || '');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const retriedRef = useRef(false);

  const driveFileId = node.attrs['data-drive-file-id'] as string | null;
  const widthAttr = node.attrs.width as string | null;
  const getToken = extension.options.getToken as (() => string) | undefined;

  useEffect(() => {
    const rawSrc = (node.attrs.src as string) || '';
    if (!driveFileId) {
      setResolvedSrc(rawSrc);
      return;
    }
    if (rawSrc.startsWith('blob:')) {
      sharedBlobCache.set(driveFileId, rawSrc);
      setResolvedSrc(rawSrc);
      return;
    }
    const cached = sharedBlobCache.get(driveFileId);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }
    const token = getToken?.();
    if (!token) {
      setResolvedSrc(rawSrc);
      return;
    }
    let cancelled = false;
    fetchDriveFileBlobUrl(token, driveFileId)
      .then((blobUrl) => {
        if (cancelled) return;
        sharedBlobCache.set(driveFileId, blobUrl);
        setResolvedSrc(blobUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedSrc(rawSrc);
      });
    return () => {
      cancelled = true;
    };
  }, [node.attrs.src, driveFileId, getToken]);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const imgEl = imgRef.current;
    if (!imgEl) return;

    const startX = e.clientX;
    const startWidth = imgEl.getBoundingClientRect().width;

    const onMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const nextWidth = Math.max(60, Math.round(startWidth + deltaX));
      setResizingWidth(nextWidth);
    };

    const onUp = (upEvent: MouseEvent) => {
      const deltaX = upEvent.clientX - startX;
      const finalWidth = Math.max(60, Math.round(startWidth + deltaX));
      setResizingWidth(null);
      updateAttributes({ width: `${finalWidth}px` });
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const displayWidth =
    resizingWidth !== null ? `${resizingWidth}px` : widthAttr || undefined;

  return (
    <NodeViewWrapper
      as="div"
      className="relative inline-block max-w-full my-2 group"
      style={{ width: displayWidth }}
    >
      <img
        ref={imgRef}
        src={resolvedSrc}
        alt={node.attrs.alt || ''}
        data-drive-file-id={driveFileId || undefined}
        data-drag-handle
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setLightboxOpen(true);
        }}
        onError={() => {
          if (retriedRef.current || !driveFileId) return;
          retriedRef.current = true;
          const token = getToken?.();
          if (token) {
            void fetchDriveFileBlobUrl(token, driveFileId)
              .then((blobUrl) => {
                sharedBlobCache.set(driveFileId, blobUrl);
                setResolvedSrc(blobUrl);
              })
              .catch(() => {
                setResolvedSrc(
                  `https://lh3.googleusercontent.com/d/${driveFileId}=s0`
                );
              });
          } else {
            setResolvedSrc(
              `https://lh3.googleusercontent.com/d/${driveFileId}=s0`
            );
          }
        }}
        title="雙擊可放大至原尺寸並儲存圖片"
        style={{
          width: displayWidth ? '100%' : undefined,
          height: 'auto',
          margin: 0,
        }}
        className={`block rounded-lg border transition-shadow cursor-zoom-in ${
          selected || resizingWidth !== null
            ? 'ring-2 ring-amber-500 border-amber-500'
            : 'border-stone-200'
        }`}
      />

      {/* 快速比例調整列（選取或懸停時顯示） */}
      <div
        className={`absolute top-2 left-2 flex items-center gap-1 bg-stone-900/80 text-white rounded-md px-1.5 py-1 text-[10px] backdrop-blur-xs transition-opacity ${
          selected || resizingWidth !== null
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        {['25%', '50%', '75%', '100%'].map((pct) => (
          <button
            key={pct}
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              updateAttributes({ width: pct });
            }}
            className={`px-1.5 py-0.5 rounded hover:bg-amber-600 cursor-pointer ${
              widthAttr === pct ? 'bg-amber-600 font-semibold' : ''
            }`}
          >
            {pct}
          </button>
        ))}
        {widthAttr && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              updateAttributes({ width: null });
            }}
            className="px-1.5 py-0.5 rounded hover:bg-stone-700 text-stone-300 cursor-pointer"
          >
            原圖
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setLightboxOpen(true);
          }}
          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-amber-600 text-white cursor-pointer"
          title="放大檢視 1:1 原尺寸"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void downloadImageFile(resolvedSrc, node.attrs.alt || 'image');
          }}
          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-amber-600 text-white cursor-pointer"
          title="儲存圖片"
        >
          <Download className="w-3 h-3" />
        </button>
      </div>

      {/* 右下角自由拖曳縮放把手 */}
      <div
        onMouseDown={handleResizeStart}
        className={`absolute -right-1.5 -bottom-1.5 w-4 h-4 rounded-full bg-amber-600 border-2 border-white shadow-sm cursor-nwse-resize transition-opacity ${
          selected || resizingWidth !== null
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100'
        }`}
        title="按住拖曳自由調整圖片大小"
      />

      {/* 右側中段水平拖曳把手 */}
      <div
        onMouseDown={handleResizeStart}
        className={`absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-8 rounded-full bg-amber-600/90 border border-white shadow-sm cursor-ew-resize transition-opacity ${
          selected || resizingWidth !== null
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100'
        }`}
        title="按住拖曳自由調整圖片寬度"
      />

      {resizingWidth !== null && (
        <div className="absolute bottom-2 right-3 bg-stone-900/85 text-white text-[10px] px-1.5 py-0.5 rounded font-mono">
          {resizingWidth} px
        </div>
      )}

      <ImageLightboxModal
        src={lightboxOpen ? resolvedSrc : null}
        alt={node.attrs.alt || '圖片'}
        onClose={() => setLightboxOpen(false)}
      />
    </NodeViewWrapper>
  );
}
