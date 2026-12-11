/**
 * ProseMirror schema for a screenplay. The document is a flat list of element
 * nodes (one node type per element type) plus non-printing comment nodes. A scene
 * is everything from a scene heading to the next one, as in the script model.
 *
 * Text uses `whitespace: 'pre'`: spaces and '\n' (Shift+Enter) are kept, and the
 * pagination engine, not the browser, decides where lines wrap.
 */
import { Schema, type AttributeSpec, type NodeSpec } from 'prosemirror-model';
import { ELEMENTS, type ElementType } from '../screenplay/elements';

const common: Record<string, AttributeSpec> = {
  id: { default: null },
  pageBreakBefore: { default: false },
};

const extraAttrs: Partial<Record<ElementType, Record<string, AttributeSpec>>> = {
  // A scene's timeline fields: its storyline's id and a short title (not printed).
  sceneHeading: {
    sceneNumber: { default: null },
    storyline: { default: null },
    title: { default: null },
  },
  action: { centered: { default: false } },
  general: { centered: { default: false } },
  character: { dual: { default: false } },
};

function elementSpec(type: ElementType, uppercase: boolean): NodeSpec {
  return {
    group: 'block element',
    content: 'text*',
    marks: '_',
    whitespace: 'pre',
    defining: true,
    attrs: { ...common, ...extraAttrs[type] },
    parseDOM: [
      {
        tag: `p.el-${type}`,
        getAttrs: (dom: HTMLElement) => ({
          id: dom.getAttribute('data-id'),
          pageBreakBefore: dom.hasAttribute('data-page-break'),
          ...(type === 'character' ? { dual: dom.hasAttribute('data-dual') } : {}),
        }),
      },
    ],
    toDOM: (node) => {
      const attrs: Record<string, string> = { class: `el el-${type}` };
      if (node.attrs.id) attrs['data-id'] = node.attrs.id as string;
      if (node.attrs.pageBreakBefore) attrs['data-page-break'] = '';
      if (node.attrs.centered) attrs.class += ' el-centered';
      if (node.attrs.dual) attrs['data-dual'] = '';
      // Upper-case names and headings would all be flagged by the spell checker.
      if (uppercase) attrs.spellcheck = 'false';
      return ['p', attrs, 0];
    },
  };
}

// Action first: it is the default block (e.g. after select all + delete).
const ordered = [...ELEMENTS].sort((a, b) =>
  a.type === 'action' ? -1 : b.type === 'action' ? 1 : 0,
);

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },
  text: { group: 'inline' },
};
for (const info of ordered) nodes[info.type] = elementSpec(info.type, info.uppercase);

nodes.comment = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: {
    id: { default: null },
    kind: { default: 'note' },
    text: { default: '' },
    depth: { default: null },
    // Cards (scenes planned on the timeline): a short title and a storyline.
    title: { default: null },
    storyline: { default: null },
  },
  parseDOM: [
    {
      tag: 'div.el-comment',
      getAttrs: (dom: HTMLElement) => ({
        id: dom.getAttribute('data-id'),
        kind: dom.getAttribute('data-kind') ?? 'note',
        text: dom.getAttribute('data-text') ?? '',
      }),
    },
  ],
  // Non-printing: drawn as a marker in the margin, taking no height on the page.
  toDOM: (node) => [
    'div',
    {
      class: `el-comment el-comment-${node.attrs.kind as string}`,
      'data-id': (node.attrs.id as string | null) ?? '',
      'data-kind': node.attrs.kind as string,
      'data-text': node.attrs.text as string,
      title: `${commentLabel(node.attrs.kind as string)}: ${node.attrs.text as string}`,
      contenteditable: 'false',
    },
  ],
};

export function commentLabel(kind: string): string {
  return (
    {
      note: 'Note',
      section: 'Section',
      synopsis: 'Synopsis',
      boneyard: 'Cut text',
      card: 'Card, not written yet',
    }[kind] ?? 'Note'
  );
}

export const schema = new Schema({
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

export function isElementNode(name: string): name is ElementType {
  return name !== 'comment' && name !== 'doc' && name !== 'text';
}
