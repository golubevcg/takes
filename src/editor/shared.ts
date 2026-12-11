/**
 * Editor pieces that work for any flat block document (a script or a note): stable
 * block ids, undo from the native Edit menu, finding what changed, and replacing the
 * content with one undoable step.
 */
import { closeHistory, redo, undo } from 'prosemirror-history';
import type { Mark, Node as PMNode, Schema } from 'prosemirror-model';
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state';
import { newId, normalizeRuns, type TextRun } from '../screenplay/model';

/** Styled text as text nodes of `schema` (which has bold, italic and underline marks). */
export function runsToNodes(schema: Schema, runs: readonly TextRun[]): PMNode[] {
  return normalizeRuns(runs).map((run) => {
    const marks: Mark[] = [];
    if (run.bold) marks.push(schema.marks.bold!.create());
    if (run.italic) marks.push(schema.marks.italic!.create());
    if (run.underline) marks.push(schema.marks.underline!.create());
    return schema.text(run.text, marks);
  });
}

/** A text block's styled text. */
export function nodeRuns(node: PMNode): TextRun[] {
  const runs: TextRun[] = [];
  node.forEach((child) => {
    const run: TextRun = { text: child.text ?? '' };
    for (const mark of child.marks) {
      if (mark.type.name === 'bold') run.bold = true;
      if (mark.type.name === 'italic') run.italic = true;
      if (mark.type.name === 'underline') run.underline = true;
    }
    runs.push(run);
  });
  return normalizeRuns(runs);
}

/**
 * Every block has a unique id. Splitting a node copies its attributes, so after any
 * change the later duplicate gets a fresh id.
 */
export const uniqueIds = new Plugin({
  appendTransaction(transactions, _old, state) {
    if (!transactions.some((tr) => tr.docChanged)) return null;
    const seen = new Set<string>();
    let tr: Transaction | null = null;
    state.doc.forEach((node, pos) => {
      const id = node.attrs.id as string | null | undefined;
      if (id === undefined) return;
      if (id && !seen.has(id)) {
        seen.add(id);
        return;
      }
      const fresh = newId();
      seen.add(fresh);
      tr = (tr ?? state.tr).setNodeAttribute(pos, 'id', fresh);
    });
    return tr;
  },
});

/**
 * Undo/redo from the native Edit menu (macOS) arrive as beforeinput events,
 * not key presses; route them to the editor's history.
 */
export const nativeHistory = new Plugin({
  props: {
    handleDOMEvents: {
      beforeinput(view, event) {
        if (event.inputType === 'historyUndo') {
          event.preventDefault();
          return undo(view.state, view.dispatch);
        }
        if (event.inputType === 'historyRedo') {
          event.preventDefault();
          return redo(view.state, view.dispatch);
        }
        return false;
      },
    },
  },
});

/**
 * Which top-level nodes changed between two versions of a document: [from, to) of
 * the old one became [from, end) of the new one. ProseMirror shares unchanged nodes
 * between versions, so comparing them by identity from both ends finds the window
 * without reading any text.
 */
export function changedWindow(
  before: PMNode,
  after: PMNode,
): { from: number; to: number; end: number } | null {
  const a = before.childCount;
  const b = after.childCount;
  let start = 0;
  while (start < a && start < b && before.child(start) === after.child(start)) start++;
  if (start === a && start === b) return null;
  let endA = a;
  let endB = b;
  while (endA > start && endB > start && before.child(endA - 1) === after.child(endB - 1)) {
    endA--;
    endB--;
  }
  return { from: start, to: endA, end: endB };
}

/**
 * A transaction that makes the document read `next`, replacing only the part that
 * differs (so undo, the caret and the scroll position stay sensible). Null when
 * nothing differs. Its own undo step, never merged with the typing just before it.
 */
export function replaceDocTransaction(state: EditorState, next: PMNode): Transaction | null {
  const start = state.doc.content.findDiffStart(next.content);
  if (start === null) return null;
  let { a: endA, b: endB } = state.doc.content.findDiffEnd(next.content)!;
  // When the same text repeats, the two ends can cross; widen to cover both.
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  return closeHistory(state.tr.replace(start, endA, next.slice(start, endB)));
}
