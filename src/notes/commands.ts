/**
 * Editing commands for notes: block types, list indents, Enter and Backspace
 * around lists, and shortcuts typed at the start of a line ("- ", "1. ", "# ").
 * Commands follow ProseMirror's (state, dispatch) convention.
 */
import { baseKeymap, splitBlockAs, toggleMark } from 'prosemirror-commands';
import { closeHistory, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { clampIndent } from './convert';
import { isListType, isNoteBlockType, NOTE_BLOCKS, type NoteBlockType } from './model';
import { noteSchema } from './schema';

function typeOf(node: PMNode): NoteBlockType {
  return isNoteBlockType(node.type.name) ? node.type.name : 'paragraph';
}

/** The block around the selection head. */
export function currentBlock(state: EditorState): { node: PMNode; pos: number } | null {
  const { $head } = state.selection;
  if ($head.depth < 1) return null;
  return { node: $head.node(1), pos: $head.before(1) };
}

/** Every block the selection touches, in order. */
function selectedBlocks(state: EditorState): Array<{ node: PMNode; pos: number }> {
  const { from, to } = state.selection;
  const blocks: Array<{ node: PMNode; pos: number }> = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    blocks.push({ node, pos });
    return false;
  });
  return blocks;
}

/**
 * Makes the selected blocks `type`. A list type on blocks that are all that list
 * already turns them back into text, as list buttons do elsewhere.
 */
export function setNoteBlockType(type: NoteBlockType): Command {
  return (state, dispatch) => {
    const blocks = selectedBlocks(state);
    if (!blocks.length) return false;
    const target =
      isListType(type) && blocks.every(({ node }) => typeOf(node) === type) ? 'paragraph' : type;
    if (dispatch) {
      const tr = state.tr;
      for (const { node, pos } of blocks) {
        const keepIndent = isListType(target) && isListType(typeOf(node));
        tr.setNodeMarkup(pos, noteSchema.nodes[target], {
          id: node.attrs.id as string,
          indent: keepIndent ? (node.attrs.indent as number) : 0,
        });
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/** Tab and Shift+Tab: one level in or out for the selected list items. */
export function indentList(delta: 1 | -1): Command {
  return (state, dispatch) => {
    const items = selectedBlocks(state).filter(({ node }) => isListType(typeOf(node)));
    if (!items.length) return false;
    if (dispatch) {
      const tr = state.tr;
      for (const { node, pos } of items) {
        tr.setNodeAttribute(pos, 'indent', clampIndent((node.attrs.indent as number) + delta));
      }
      dispatch(tr);
    }
    return true;
  };
}

/** Enter: a new block like this one; an empty list item ends the list (a level at a time). */
export const enter: Command = (state, dispatch) => {
  const current = currentBlock(state);
  if (!current) return false;
  const { node, pos } = current;
  const type = typeOf(node);
  const list = isListType(type);
  if (list && node.content.size === 0 && state.selection.empty) {
    if (dispatch) {
      const indent = node.attrs.indent as number;
      const tr =
        indent > 0
          ? state.tr.setNodeAttribute(pos, 'indent', indent - 1)
          : state.tr.setNodeMarkup(pos, noteSchema.nodes.paragraph, {
              id: node.attrs.id as string,
              indent: 0,
            });
      dispatch(tr.scrollIntoView());
    }
    return true;
  }
  // At the start of a list item, a new empty item goes above it.
  const { $from } = state.selection;
  if (list && state.selection.empty && $from.parentOffset === 0) {
    if (dispatch) {
      const above = node.type.create({ indent: node.attrs.indent as number });
      dispatch(state.tr.insert(pos, above).scrollIntoView());
    }
    return true;
  }
  return splitBlockAs((parent, atEnd) => {
    const t = typeOf(parent);
    if (isListType(t))
      return { type: parent.type, attrs: { indent: parent.attrs.indent as number } };
    // After a heading comes text.
    if (atEnd) return { type: noteSchema.nodes.paragraph! };
    return null;
  })(state, dispatch);
};

/** Backspace at the start of a heading or a list item makes it text first. */
export const backspaceToText: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parentOffset > 0 || $cursor.depth < 1) return false;
  const node = $cursor.parent;
  if (typeOf(node) === 'paragraph') return false;
  if (dispatch) {
    const pos = $cursor.before(1);
    dispatch(
      state.tr.setNodeMarkup(pos, noteSchema.nodes.paragraph, {
        id: node.attrs.id as string,
        indent: 0,
      }),
    );
  }
  return true;
};

/** Shift+Enter: a line break inside the block. */
export const softBreak: Command = (state, dispatch) => {
  if (!currentBlock(state)) return false;
  if (dispatch) dispatch(state.tr.insertText('\n').scrollIntoView());
  return true;
};

/** What typing a space after this text at the start of a line turns the line into. */
export function typedShortcut(text: string): NoteBlockType | null {
  if (text === '-' || text === '*' || text === '+') return 'bullet';
  if (/^\d+[.)]$/.test(text)) return 'numbered';
  if (text === '#') return 'heading';
  if (text === '##') return 'subheading';
  return null;
}

/**
 * "- ", "1. ", "# " and "## " typed at the start of a line of text make it a list
 * item or a heading; in a list item, "- " and "1. " switch the kind of list. The
 * space is typed first, so undo brings the typed text back.
 */
export const typedShortcuts = new Plugin({
  props: {
    handleTextInput(view, from, to, text) {
      if (text !== ' ' || from !== to) return false;
      const $from = view.state.doc.resolve(from);
      if ($from.depth < 1) return false;
      const current = typeOf($from.parent);
      const before = $from.parent.textBetween(0, $from.parentOffset);
      const target = typedShortcut(before);
      if (!target) return false;
      const list = isListType(current);
      if (current !== 'paragraph' && !(list && isListType(target))) return false;
      view.dispatch(view.state.tr.insertText(' ', from, to));
      const { state } = view;
      const start = state.selection.$from.start();
      const node = state.selection.$from.parent;
      const tr = state.tr
        .delete(start, start + before.length + 1)
        .setNodeMarkup(start - 1, noteSchema.nodes[target], {
          id: node.attrs.id as string,
          indent: list ? (node.attrs.indent as number) : 0,
        });
      tr.setSelection(TextSelection.create(tr.doc, start));
      view.dispatch(closeHistory(tr).scrollIntoView());
      return true;
    },
  },
});

export function noteKeymap(): Plugin[] {
  const keys: Record<string, Command> = {
    Enter: enter,
    'Shift-Enter': softBreak,
    Backspace: backspaceToText,
    // Tab belongs to the note (Escape is the way out), as in the script.
    Tab: (state, dispatch) => indentList(1)(state, dispatch) || true,
    'Shift-Tab': (state, dispatch) => indentList(-1)(state, dispatch) || true,
    'Mod-b': toggleMark(noteSchema.marks.bold),
    'Mod-i': toggleMark(noteSchema.marks.italic),
    'Mod-u': toggleMark(noteSchema.marks.underline),
    'Mod-z': undo,
    'Shift-Mod-z': redo,
    'Mod-y': redo,
  };
  // Cmd/Ctrl+1…5 follow the toolbar order.
  NOTE_BLOCKS.forEach((info, i) => {
    keys[`Mod-${i + 1}`] = setNoteBlockType(info.type);
  });
  return [keymap(keys), keymap(baseKeymap)];
}
