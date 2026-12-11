/**
 * ProseMirror schema for a note: a flat list of blocks, one node type per block
 * type, like the script's. List items are blocks with an indent level, so a list is
 * just consecutive items; numbering is drawn by a decoration (editor.ts).
 *
 * Hard line breaks (Shift+Enter) are '\n' in the text, kept by `whitespace: 'pre'`.
 */
import { Schema, type NodeSpec } from 'prosemirror-model';
import { isListType, NOTE_BLOCKS, type NoteBlockType } from './model';

const TAGS: Record<NoteBlockType, string> = {
  paragraph: 'p',
  heading: 'h1',
  subheading: 'h2',
  bullet: 'p',
  numbered: 'p',
};

function blockSpec(type: NoteBlockType): NodeSpec {
  const list = isListType(type);
  return {
    group: 'block',
    content: 'text*',
    marks: '_',
    whitespace: 'pre',
    defining: true,
    attrs: { id: { default: null }, indent: { default: 0 } },
    parseDOM: [
      {
        tag: `${TAGS[type]}.note-${type}`,
        getAttrs: (dom: HTMLElement) => ({
          id: dom.getAttribute('data-id'),
          indent: Number(dom.getAttribute('data-indent')) || 0,
        }),
      },
    ],
    toDOM: (node) => {
      const attrs: Record<string, string> = { class: `note-block note-${type}` };
      if (node.attrs.id) attrs['data-id'] = node.attrs.id as string;
      if (list) attrs['data-indent'] = String(node.attrs.indent as number);
      return [TAGS[type], attrs, 0];
    },
  };
}

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },
  // Text first: the default block (after select all + delete, or Enter after a heading).
  paragraph: blockSpec('paragraph'),
};
for (const info of NOTE_BLOCKS) {
  if (info.type !== 'paragraph') nodes[info.type] = blockSpec(info.type);
}
nodes.text = { group: 'inline' };

export const noteSchema = new Schema({
  nodes,
  marks: {
    bold: {
      parseDOM: [{ tag: 'strong' }, { tag: 'b' }],
      toDOM: () => ['strong', 0],
    },
    italic: {
      parseDOM: [{ tag: 'em' }, { tag: 'i' }],
      toDOM: () => ['em', 0],
    },
    underline: {
      parseDOM: [{ tag: 'u' }],
      toDOM: () => ['u', 0],
    },
  },
});
