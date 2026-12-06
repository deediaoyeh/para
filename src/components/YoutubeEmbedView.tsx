import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { ExternalLink, Trash2 } from 'lucide-react';

export function YoutubeEmbedView({
  node,
  selected,
  updateAttributes,
  deleteNode,
}: NodeViewProps) {
  const videoId = node.attrs.videoId as string;
  const width = (node.attrs.width as string | null) || '100%';
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const embedUrl = `https://www.youtube.com/embed/${videoId}`;

  return (
    <NodeViewWrapper
      as="div"
      className="my-3 group relative"
      style={{ width, maxWidth: '100%' }}
    >
      <div
        className={`rounded-xl overflow-hidden border bg-stone-950 transition-shadow ${
          selected ? 'ring-2 ring-amber-500 border-amber-500' : 'border-stone-200'
        }`}
      >
        <div
          data-drag-handle
          className="px-3 py-1.5 bg-stone-900 text-stone-300 text-[11px] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none"
        >
          <span className="truncate">▶ YouTube 影片（拖曳此列可移動位置）</span>
          <div className="flex items-center gap-1 shrink-0">
            {['50%', '75%', '100%'].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => updateAttributes({ width: pct })}
                className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                  width === pct
                    ? 'bg-amber-600 text-white font-semibold'
                    : 'hover:bg-stone-700 text-stone-300'
                }`}
              >
                {pct}
              </button>
            ))}
            <a
              href={watchUrl}
              target="_blank"
              rel="noreferrer"
              className="p-1 hover:text-white"
              title="在 YouTube 開啟"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={deleteNode}
              className="p-1 text-stone-400 hover:text-red-400 cursor-pointer"
              title="移除嵌入影片"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
        <div className="relative w-full aspect-video">
          <iframe
            src={embedUrl}
            title={`YouTube video ${videoId}`}
            className="absolute inset-0 w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
      </div>
    </NodeViewWrapper>
  );
}
