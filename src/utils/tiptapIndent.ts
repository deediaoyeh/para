import { Extension, Node, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { ResizableImageView } from '../components/ResizableImageView';
import { YoutubeEmbedView } from '../components/YoutubeEmbedView';
import { NotionDataTableNodeView } from '../components/NotionDataTableView';
import { decodeNotionTablePayload } from './notionTablePresets';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    indent: {
      indent: () => ReturnType;
      outdent: () => ReturnType;
    };
  }
}

const MAX_INDENT = 8;
const INDENT_STEP_REM = 2;

export const IndentExtension = Extension.create({
  name: 'indent',

  addOptions() {
    return {
      types: ['paragraph', 'heading'],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const attr = element.getAttribute('data-indent');
              if (attr) return Math.min(MAX_INDENT, Math.max(0, Number(attr) || 0));
              const pl = element.style.paddingLeft;
              if (pl && pl.endsWith('rem')) {
                return Math.min(
                  MAX_INDENT,
                  Math.max(0, Math.round(parseFloat(pl) / INDENT_STEP_REM))
                );
              }
              return 0;
            },
            renderHTML: (attributes) => {
              const level = Number(attributes.indent || 0);
              if (level <= 0) return {};
              return {
                'data-indent': String(level),
                style: `padding-left: ${level * INDENT_STEP_REM}rem`,
              };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    const updateIndent =
      (delta: number) =>
      ({ tr, state, dispatch }: { tr: any; state: any; dispatch: any }) => {
        const { selection } = state;
        let changed = false;

        state.doc.nodesBetween(
          selection.from,
          selection.to,
          (node: any, pos: number) => {
            if (this.options.types.includes(node.type.name)) {
              const current = Number(node.attrs.indent || 0);
              const next = Math.min(MAX_INDENT, Math.max(0, current + delta));
              if (next !== current) {
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  indent: next,
                });
                changed = true;
              }
            }
          }
        );

        if (changed && dispatch) dispatch(tr);
        return changed;
      };

    return {
      indent: () => updateIndent(1),
      outdent: () => updateIndent(-1),
    };
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('listItem')) {
          return this.editor.commands.sinkListItem('listItem');
        }
        if (this.editor.isActive('taskItem')) {
          return this.editor.commands.sinkListItem('taskItem');
        }
        return this.editor.commands.indent();
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('listItem')) {
          return this.editor.commands.liftListItem('listItem');
        }
        if (this.editor.isActive('taskItem')) {
          return this.editor.commands.liftListItem('taskItem');
        }
        return this.editor.commands.outdent();
      },
    };
  },
});

export const DriveImageExtension = Image.extend({
  draggable: true,

  addOptions() {
    const parentOpts = this.parent?.();
    return {
      inline: parentOpts?.inline ?? false,
      allowBase64: parentOpts?.allowBase64 ?? true,
      HTMLAttributes: parentOpts?.HTMLAttributes ?? {},
      resize: false as const,
      getToken: undefined as (() => string) | undefined,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      'data-drive-file-id': {
        default: null,
        parseHTML: (el) => el.getAttribute('data-drive-file-id'),
        renderHTML: (attrs) =>
          attrs['data-drive-file-id']
            ? { 'data-drive-file-id': attrs['data-drive-file-id'] }
            : {},
      },
      width: {
        default: null,
        parseHTML: (el) =>
          el.style.width || el.getAttribute('width') || null,
        renderHTML: (attrs) =>
          attrs.width
            ? {
                width: attrs.width,
                style: `width: ${attrs.width}; height: auto;`,
              }
            : {},
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(ResizableImageView);
  },
});

export const ParaLinkExtension = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      'data-para-note-id': {
        default: null,
        parseHTML: (el) => el.getAttribute('data-para-note-id'),
        renderHTML: (attrs) =>
          attrs['data-para-note-id']
            ? { 'data-para-note-id': attrs['data-para-note-id'] }
            : {},
      },
      class: {
        default: null,
        parseHTML: (el) => el.getAttribute('class'),
        renderHTML: (attrs) => (attrs.class ? { class: attrs.class } : {}),
      },
    };
  },
});

export function extractYouTubeVideoId(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{6,20}$/.test(v) ? v : null;
      }
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')) {
        const id = parts[1];
        return id && /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const YoutubeEmbedExtension = Node.create({
  name: 'youtubeEmbed',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      videoId: {
        default: null,
        parseHTML: (el) => {
          const attr = el.getAttribute('data-youtube-video');
          if (attr) return attr;
          const iframe = el.querySelector('iframe');
          const src = iframe?.getAttribute('src') || el.getAttribute('src') || '';
          return extractYouTubeVideoId(src);
        },
      },
      width: {
        default: '100%',
        parseHTML: (el) => el.getAttribute('data-width') || el.style.width || '100%',
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-youtube-video]' },
      {
        tag: 'iframe[src*="youtube.com/embed/"]',
        getAttrs: (el) => {
          const src = (el as HTMLElement).getAttribute('src') || '';
          const videoId = extractYouTubeVideoId(src);
          return videoId ? { videoId } : false;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const videoId = HTMLAttributes.videoId as string;
    const width = (HTMLAttributes.width as string) || '100%';
    return [
      'div',
      mergeAttributes({
        'data-youtube-video': videoId,
        'data-width': width,
        style: `width: ${width}; max-width: 100%; margin: 0.75rem 0;`,
      }),
      [
        'iframe',
        {
          src: `https://www.youtube.com/embed/${videoId}`,
          allowfullscreen: 'true',
          style: 'width: 100%; aspect-ratio: 16 / 9; border: 0; border-radius: 0.75rem;',
        },
      ],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(YoutubeEmbedView);
  },
});

export const DataTableExtension = Node.create({
  name: 'notionDataTable',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      tableId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-table-id'),
      },
      payload: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-table-payload') || '',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-para-table]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const tableId = (HTMLAttributes.tableId as string) || '';
    const payload = (HTMLAttributes.payload as string) || '';
    const parsed = decodeNotionTablePayload(payload);
    if (!parsed) {
      return [
        'div',
        mergeAttributes({
          'data-para-table': 'true',
          'data-table-id': tableId,
          'data-table-payload': payload,
        }),
        ['p', {}, 'Notion 資料表'],
      ];
    }

    const headCells = parsed.columns.map((c) => ['th', {}, c.name]);
    const bodyRows = parsed.rows.map((r) => [
      'tr',
      {},
      ...parsed.columns.map((c) => {
        const val = r.cells[c.id];
        const text =
          c.type === 'checkbox'
            ? val
              ? '☑'
              : '☐'
            : String(val ?? '');
        return ['td', {}, text];
      }),
    ]);

    return [
      'div',
      mergeAttributes({
        'data-para-table': 'true',
        'data-table-id': tableId,
        'data-table-payload': payload,
      }),
      ['p', {}, ['strong', {}, parsed.title]],
      [
        'table',
        {},
        ['thead', {}, ['tr', {}, ...headCells]],
        ['tbody', {}, ...bodyRows],
      ],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(NotionDataTableNodeView);
  },
});
