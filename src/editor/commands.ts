/**
 * Editing commands: element types, the Enter/Tab flow, soft line breaks. Commands follow ProseMirror's (state, dispatch) convention.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import {
  elementInfo,
  isTransitionLine,
  shiftTabTarget,
  type ElementType,
} from '../screenplay/elements';
import { newId, type ScriptBlock } from '../screenplay/model';
import { blocksToDoc } from './convert';
import { isElementNode, schema } from './schema';
import { replaceDocTransaction } from './shared';

/** The element node around the selection head, with its position. */
export function currentElement(
  state: EditorState,
): { node: PMNode; pos: number; type: ElementType } | null {
  const { $head } = state.selection;
  if ($head.depth < 1) return null;
  const node = $head.node(1);
  if (!isElementNode(node.type.name)) return null;
  return { node, pos: $head.before(1), type: node.type.name };
}

/** Attributes that carry over when an element changes type. */
function carriedAttrs(node: PMNode, to: ElementType): Record<string, unknown> {
  const target = schema.nodes[to]!;
  const attrs: Record<string, unknown> = {};
  for (const name of Object.keys(target.spec.attrs ?? {})) {
    if (name in node.attrs) attrs[name] = node.attrs[name];
  }
  return attrs;
}

const isWrappedInParens = (text: string) => /^\(.*\)$/s.test(text);

/**
 * Changes the element at `pos` to `to` inside `tr`, adjusting its text the way a
 * writer expects: upper case for headings, cues and transitions; parentheses
 * added for a parenthetical and removed when leaving one. Returns the caret
 * position inside the element if it should move, else null.
 */
function retype(tr: Transaction, pos: number, to: ElementType): number | null {
  const node = tr.doc.nodeAt(pos);
  if (!node || !isElementNode(node.type.name)) return null;
  const from = node.type.name;
  tr.setNodeMarkup(pos, schema.nodes[to], carriedAttrs(node, to));
  const start = pos + 1;
  const text = node.textContent;

  if (elementInfo(to).uppercase && text !== text.toUpperCase()) {
    node.forEach((child, offset) => {
      const upper = (child.text ?? '').toUpperCase();
      if (upper.length === child.nodeSize) {
        tr.replaceWith(
          start + offset,
          start + offset + child.nodeSize,
          schema.text(upper, child.marks),
        );
      }
    });
  }
  if (to === 'parenthetical' && from !== 'parenthetical') {
    if (!text) {
      tr.insertText('()', start);
      return start + 1;
    }
    if (!isWrappedInParens(text.trim())) {
      tr.insertText(')', start + node.content.size);
      tr.insertText('(', start);
    }
  }
  if (from === 'parenthetical' && to !== 'parenthetical' && isWrappedInParens(text)) {
    tr.delete(start + node.content.size - 1, start + node.content.size);
    tr.delete(start, start + 1);
  }
  return null;
}

/** Sets the type of every element touched by the selection. */
export function setElementType(to: ElementType): Command {
  return (state, dispatch) => {
    const { from, to: end } = state.selection;
    const positions: number[] = [];
    state.doc.nodesBetween(from, end, (node, pos) => {
      if (isElementNode(node.type.name)) positions.push(pos);
      return false;
    });
    if (!positions.length) return false;
    if (dispatch) {
      const tr = state.tr;
      let caret: number | null = null;
      for (const pos of positions) {
        const mapped = tr.mapping.map(pos);
        caret = retype(tr, mapped, to) ?? caret;
      }
      if (caret !== null && positions.length === 1) {
        tr.setSelection(TextSelection.create(tr.doc, caret));
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/** Inserts a new, empty element of `type` after the one at `pos` and puts the caret in it. */
function insertAfter(tr: Transaction, pos: number, type: ElementType): void {
  const node = tr.doc.nodeAt(pos)!;
  const at = pos + node.nodeSize;
  tr.insert(at, schema.nodes[type]!.create({ id: newId() }));
  tr.setSelection(TextSelection.create(tr.doc, at + 1));
  if (type === 'parenthetical') {
    tr.insertText('()', at + 1);
    tr.setSelection(TextSelection.create(tr.doc, at + 2));
  }
}

/** Enter: the next element per the flow table, or split the element in the middle. */
export const enter: Command = (state, dispatch) => {
  const current = currentElement(state);
  if (!current) return false;
  if (!dispatch) return true;

  const tr = state.tr;
  if (!state.selection.empty) tr.deleteSelection();
  const $head = tr.selection.$head;
  const node = $head.parent;
  const pos = $head.before(1);
  let type = node.type.name as ElementType;
  const text = node.textContent;
  const offset = $head.parentOffset;
  const size = node.content.size;

  // Enter on an empty element: it becomes action (an empty "()" counts as empty).
  if (!text || (type === 'parenthetical' && text === '()')) {
    if (type !== 'action') {
      if (type === 'parenthetical') tr.delete(pos + 1, pos + 1 + size);
      retype(tr, pos, type === 'parenthetical' ? 'dialogue' : 'action');
      tr.setSelection(TextSelection.create(tr.doc, pos + 1));
      dispatch(tr.scrollIntoView());
      return true;
    }
  }

  // At the end (a parenthetical's caret sits before its ")"): the next element in the flow.
  const atEnd =
    offset === size || (type === 'parenthetical' && offset === size - 1 && text.endsWith(')'));
  if (atEnd) {
    // "CUT TO:" or "cut to:" typed as action becomes a transition.
    if (type === 'action' && !text.includes('\n') && isTransitionLine(text)) {
      retype(tr, pos, 'transition');
      type = 'transition';
    }
    insertAfter(tr, pos, elementInfo(type).enter);
    dispatch(tr.scrollIntoView());
    return true;
  }

  // At the start: a new empty element of the same type above, keeping this one's id.
  if (offset === 0) {
    tr.insert(pos, schema.nodes[type]!.create({ id: newId() }));
    dispatch(tr.scrollIntoView());
    return true;
  }

  // In the middle: split into two elements of the same type. A heading split in two
  // is a new scene: it keeps the storyline, not the timeline title.
  const attrs: Record<string, unknown> = {
    ...carriedAttrs(node, type),
    id: newId(),
    pageBreakBefore: false,
  };
  if (type === 'sceneHeading') attrs.title = null;
  tr.split(tr.selection.from, 1, [{ type: schema.nodes[type]!, attrs }]);
  dispatch(tr.scrollIntoView());
  return true;
};

/** Tab: change the element per the flow table. Always handled, so focus stays here. */
export const tab: Command = (state, dispatch) => {
  const current = currentElement(state);
  if (!current) return true;
  const target = elementInfo(current.type).tab;
  if (!target) return true;
  return setElementType(target)(state, dispatch);
};

/** Shift+Tab: undo what Tab does. */
export const shiftTab: Command = (state, dispatch) => {
  const current = currentElement(state);
  if (!current) return true;
  const target = shiftTabTarget(current.type);
  if (!target) return true;
  return setElementType(target)(state, dispatch);
};

/** Shift+Enter: a line break inside the element. */
export const softBreak: Command = (state, dispatch) => {
  if (!currentElement(state)) return false;
  if (dispatch) dispatch(state.tr.insertText('\n').scrollIntoView());
  return true;
};

/**
 * A transaction that makes the document read `blocks`, replacing only the part
 * that differs (so undo, the caret and the scroll position stay sensible).
 * Null when nothing differs.
 */
export function replaceContentTransaction(
  state: EditorState,
  blocks: readonly ScriptBlock[],
): Transaction | null {
  return replaceDocTransaction(state, blocksToDoc(blocks));
}
