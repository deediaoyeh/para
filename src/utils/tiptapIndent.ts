import { Extension } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { ResizableImageView } from '../components/ResizableImageView';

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
