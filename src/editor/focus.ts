/**
 * Focus mode in the editor: the block with the caret stays sharp and the rest is dimmed
 * (script.css). A block is one element, or a whole speech: the cue, its parentheticals and
 * its dialogue.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

interface FocusState {
  on: boolean;
  /** First and last child index of the current block. */
  block: [number, number] | null;
  decorations: DecorationSet;
}

export const focusKey = new PluginKey<FocusState>('focus');

const SPEECH = new Set(['character', 'parenthetical', 'dialogue']);
const SPOKEN = new Set(['parenthetical', 'dialogue']);

/** The current block around the top-level child at `index`, as first and last indexes. */
export function blockAround(doc: PMNode, index: number): [number, number] {
  const type = (i: number) => doc.child(i).type.name;
  if (!SPEECH.has(type(index))) return [index, index];
  let first = index;
  while (first > 0 && type(first) !== 'character' && SPEECH.has(type(first - 1))) first--;
  let last = index;
  while (last + 1 < doc.childCount && SPOKEN.has(type(last + 1))) last++;
  return [first, last];
}

function currentBlock(state: EditorState): [number, number] | null {
  const { doc, selection } = state;
  if (doc.childCount === 0) return null;
  const index = Math.min(doc.resolve(selection.head).index(0), doc.childCount - 1);
  return blockAround(doc, index);
}

function decorate(doc: PMNode, block: [number, number] | null): DecorationSet {
  if (!block) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  let pos = 0;
  for (let i = 0; i <= block[1]; i++) {
    const node = doc.child(i);
    if (i >= block[0]) {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'focus-current' }));
    }
    pos += node.nodeSize;
  }
  return DecorationSet.create(doc, decorations);
}

const same = (a: [number, number] | null, b: [number, number] | null) =>
  a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);

/** Turn it on or off with `tr.setMeta(focusKey, true | false)`. */
export const focusPlugin = new Plugin<FocusState>({
  key: focusKey,
  state: {
    init: () => ({ on: false, block: null, decorations: DecorationSet.empty }),
    apply(tr, value, _old, state) {
      const meta = tr.getMeta(focusKey) as boolean | undefined;
      const on = meta ?? value.on;
      if (!on) return value.on ? { on, block: null, decorations: DecorationSet.empty } : value;
      if (meta === undefined && !tr.docChanged && !tr.selectionSet) return value;
      const block = currentBlock(state);
      if (!tr.docChanged && same(block, value.block)) return { ...value, on };
      return { on, block, decorations: decorate(state.doc, block) };
    },
  },
  props: {
    decorations: (state) => focusKey.getState(state)?.decorations,
    attributes: (state): Record<string, string> =>
      focusKey.getState(state)?.on ? { 'data-focus': '' } : {},
  },
});
