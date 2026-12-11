/**
 * Scene numbers in the margins, when the script's settings ask for them: the writer's own
 * number where set (Fountain "#7A#"), else the scene's place in the script. As in the PDF
 * (src/export/pdf.ts), they sit three columns out from the text on both sides (script.css).
 */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { paginationKey } from './pagination';

export const sceneNumbersKey = new PluginKey<DecorationSet | null>('sceneNumbers');

function shown(state: EditorState): boolean {
  return !!paginationKey.getState(state)?.settings.sceneNumbers;
}

function decorate(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = [];
  let count = 0;
  doc.forEach((node, pos) => {
    if (node.type.name !== 'sceneHeading') return;
    count++;
    const number = (node.attrs.sceneNumber as string | null) ?? String(count);
    decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-scene-number': number }));
  });
  return DecorationSet.create(doc, decorations);
}

/** Goes after the pagination plugin, whose settings it reads. */
export const sceneNumbersPlugin = new Plugin<DecorationSet | null>({
  key: sceneNumbersKey,
  state: {
    init: (_config, state) => (shown(state) ? decorate(state.doc) : null),
    apply(tr, value, _old, state) {
      if (!shown(state)) return null;
      return value && !tr.docChanged ? value : decorate(state.doc);
    },
  },
  props: {
    decorations: (state) => sceneNumbersKey.getState(state) ?? undefined,
  },
});
