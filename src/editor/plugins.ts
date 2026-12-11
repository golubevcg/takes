/** Small script editor plugins: upper case and smart typing. */
import { Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { elementInfo, type ElementType } from '../screenplay/elements';
import { isElementNode, schema } from './schema';

export { nativeHistory, uniqueIds } from './shared';

/** Scene headings, cues, transitions and shots are always upper case. */
export const upperCase = new Plugin({
  appendTransaction(transactions, _old, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    // Only look at elements the transactions touched.
    const touched = new Set<number>();
    for (const t of transactions) {
      for (const map of t.mapping.maps) {
        map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
          touched.add(newStart);
          touched.add(newEnd);
        });
      }
    }
    let tr: Transaction | null = null;
    const positions = new Set<number>();
    for (const p of touched) {
      const clamped = Math.min(Math.max(p, 0), state.doc.content.size);
      const $p = state.doc.resolve(clamped);
      // The element at this position, or the ones just before/after a boundary.
      for (const index of [$p.index(0) - 1, $p.index(0)]) {
        if (index < 0 || index >= state.doc.childCount) continue;
        positions.add($p.posAtIndex(index, 0));
      }
    }
    for (const pos of positions) {
      const node = state.doc.nodeAt(pos);
      if (!node || !isElementNode(node.type.name) || !elementInfo(node.type.name).uppercase)
        continue;
      node.forEach((child, offset) => {
        const text = child.text ?? '';
        const upper = text.toUpperCase();
        if (upper === text || upper.length !== text.length) return;
        tr = tr ?? state.tr;
        const from = pos + 1 + offset;
        tr.replaceWith(from, from + text.length, schema.text(upper, child.marks));
      });
    }
    return tr;
  },
});

/** "INT." / "EXT." / "EST." / "INT./EXT." / "I/E" at the start of an action. */
const HEADING_START = /^(?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT)\.$|^I\/E[. ]$/i;

/**
 * Smart typing:
 * - typing a scene heading prefix at the start of an action turns it into a heading;
 * - "(" in an empty dialogue starts a parenthetical;
 * - ")" steps over a closing parenthesis that is already there;
 * - "^" at the end of a character cue makes it the second speech of dual dialogue (as in
 *   Fountain), or undoes that.
 */
export const smartTyping = new Plugin({
  props: {
    handleTextInput(view, from, to, text) {
      const { state } = view;
      const $from = state.doc.resolve(from);
      if ($from.depth !== 1) return false;
      const node = $from.parent;
      const type = node.type.name as ElementType;
      const before = node.textBetween(0, $from.parentOffset) + text;

      if (
        type === 'action' &&
        from === to &&
        HEADING_START.test(before) &&
        node.textContent.length === $from.parentOffset
      ) {
        const pos = $from.before(1);
        const tr = state.tr.insertText(text, from, to);
        tr.setNodeMarkup(pos, schema.nodes.sceneHeading, { id: node.attrs.id as string });
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      if (type === 'dialogue' && text === '(' && node.content.size === 0) {
        const pos = $from.before(1);
        const tr = state.tr.setNodeMarkup(pos, schema.nodes.parenthetical, {
          id: node.attrs.id as string,
        });
        tr.insertText('()', pos + 1);
        tr.setSelection(TextSelection.create(tr.doc, pos + 2));
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      if (
        type === 'character' &&
        text === '^' &&
        from === to &&
        $from.parentOffset === node.content.size
      ) {
        const tr = state.tr.setNodeAttribute($from.before(1), 'dual', !node.attrs.dual);
        view.dispatch(tr.scrollIntoView());
        return true;
      }

      if (
        text === ')' &&
        from === to &&
        state.doc.textBetween(from, Math.min(from + 1, $from.end())) === ')'
      ) {
        view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from + 1)));
        return true;
      }
      return false;
    },
  },
});
