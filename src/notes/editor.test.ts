import { history, undo } from 'prosemirror-history';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { uniqueIds } from '../editor/shared';
import { newId } from '../screenplay/model';
import {
  backspaceToText,
  enter,
  indentList,
  setNoteBlockType,
  softBreak,
  typedShortcut,
} from './commands';
import { changedNotes, docToNotes, notesToDoc } from './convert';
import { MAX_INDENT, type NoteBlock, type NoteBlockType } from './model';

const block = (type: NoteBlockType, text: string, indent?: number): NoteBlock => {
  const b: NoteBlock = { id: newId(), type, content: text ? [{ text }] : [] };
  if (indent) b.indent = indent;
  return b;
};

function stateOf(blocks: NoteBlock[], at: 'end' | 'start' = 'end') {
  const doc = notesToDoc(blocks);
  return EditorState.create({
    doc,
    selection: at === 'end' ? TextSelection.atEnd(doc) : TextSelection.atStart(doc),
    plugins: [history(), uniqueIds],
  });
}

function run(state: EditorState, command: Command): EditorState {
  let next = state;
  expect(command(state, (tr) => (next = state.apply(tr)))).toBe(true);
  return next;
}

const type = (state: EditorState, text: string) => state.apply(state.tr.insertText(text));

const summary = (state: EditorState) =>
  docToNotes(state.doc).map(
    (b) => `${b.type}${b.indent ? `+${b.indent}` : ''}:${b.content.map((r) => r.text).join('')}`,
  );

describe('note editing', () => {
  it('continues a list on Enter and ends it on an empty item', () => {
    let s = stateOf([block('bullet', 'Maya')]);
    s = run(s, enter);
    s = type(s, 'Dev');
    s = run(s, indentList(1));
    s = run(s, enter);
    expect(summary(s)).toEqual(['bullet:Maya', 'bullet+1:Dev', 'bullet+1:']);
    // Enter on an empty item steps out a level, then leaves the list.
    s = run(s, enter);
    expect(summary(s).at(-1)).toBe('bullet:');
    s = run(s, enter);
    expect(summary(s).at(-1)).toBe('paragraph:');
  });

  it('follows a heading with text, and splits text in the middle', () => {
    let s = stateOf([block('heading', 'Maya Ortega')]);
    s = run(s, enter);
    s = type(s, 'Harbour pilot.');
    expect(summary(s)).toEqual(['heading:Maya Ortega', 'paragraph:Harbour pilot.']);
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 3)));
    s = run(s, enter);
    expect(summary(s)).toEqual(['heading:Ma', 'heading:ya Ortega', 'paragraph:Harbour pilot.']);
  });

  it('gives every block its own id after a split', () => {
    let s = stateOf([block('paragraph', 'One two')]);
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 4)));
    s = run(s, enter);
    const ids = docToNotes(s.doc).map((b) => b.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('adds an item above when Enter is pressed at the start of one', () => {
    let s = stateOf([block('numbered', 'First', 1)], 'start');
    s = run(s, enter);
    expect(summary(s)).toEqual(['numbered+1:', 'numbered+1:First']);
  });

  it('indents list items only, within limits', () => {
    let s = stateOf([block('paragraph', 'Text')]);
    expect(indentList(1)(s)).toBe(false);
    s = stateOf([block('bullet', 'Item')]);
    for (let i = 0; i < MAX_INDENT + 2; i++) s = run(s, indentList(1));
    expect(summary(s)).toEqual([`bullet+${MAX_INDENT}:Item`]);
    for (let i = 0; i < MAX_INDENT + 2; i++) s = run(s, indentList(-1));
    expect(summary(s)).toEqual(['bullet:Item']);
  });

  it('switches block types, and a list button on its own list turns it back into text', () => {
    let s = stateOf([block('paragraph', 'Cast')]);
    s = run(s, setNoteBlockType('heading'));
    expect(summary(s)).toEqual(['heading:Cast']);
    s = run(s, setNoteBlockType('numbered'));
    s = run(s, indentList(1));
    s = run(s, setNoteBlockType('bullet'));
    // Between list types the indent stays.
    expect(summary(s)).toEqual(['bullet+1:Cast']);
    s = run(s, setNoteBlockType('bullet'));
    expect(summary(s)).toEqual(['paragraph:Cast']);
  });

  it('turns a heading or an item back into text with Backspace at its start', () => {
    let s = stateOf([block('paragraph', 'Intro'), block('bullet', 'Item', 2)]);
    const start = s.doc.child(0).nodeSize + 1;
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, start)));
    s = run(s, backspaceToText);
    expect(summary(s)).toEqual(['paragraph:Intro', 'paragraph:Item']);
    // Text joins as usual.
    expect(backspaceToText(s)).toBe(false);
  });

  it('keeps a line break inside the block', () => {
    let s = stateOf([block('paragraph', 'Line one')]);
    s = run(s, softBreak);
    s = type(s, 'Line two');
    expect(summary(s)).toEqual(['paragraph:Line one\nLine two']);
  });

  it('recognises typed shortcuts', () => {
    expect(typedShortcut('-')).toBe('bullet');
    expect(typedShortcut('*')).toBe('bullet');
    expect(typedShortcut('1.')).toBe('numbered');
    expect(typedShortcut('12)')).toBe('numbered');
    expect(typedShortcut('#')).toBe('heading');
    expect(typedShortcut('##')).toBe('subheading');
    expect(typedShortcut('###')).toBeNull();
    expect(typedShortcut('Note')).toBeNull();
  });

  it('reports each edit as a window of blocks, and undoes it', () => {
    const blocks = [block('heading', 'Places'), block('bullet', 'Harbour'), block('bullet', 'Pub')];
    const before = stateOf(blocks);
    const after = type(before, ' Anchor');
    expect(changedNotes(before.doc, after.doc)).toEqual({
      from: 2,
      to: 3,
      blocks: [{ ...blocks[2], content: [{ text: 'Pub Anchor' }] }],
    });
    let undone = after;
    undo(after, (tr) => (undone = after.apply(tr)));
    expect(docToNotes(undone.doc)).toEqual(blocks);
  });

  it('round-trips marks and indents', () => {
    const blocks: NoteBlock[] = [
      {
        id: newId(),
        type: 'paragraph',
        content: [{ text: 'Bold', bold: true }, { text: ' and ' }],
      },
      {
        id: newId(),
        type: 'bullet',
        content: [{ text: 'deep', italic: true, underline: true }],
        indent: 2,
      },
      // Indents belong to list items only.
      { id: newId(), type: 'subheading', content: [{ text: 'Flat' }], indent: 1 },
    ];
    const read = docToNotes(notesToDoc(blocks));
    expect(read.slice(0, 2)).toEqual(blocks.slice(0, 2));
    expect(read[2]!.indent).toBeUndefined();
    expect(docToNotes(notesToDoc([]))).toHaveLength(1);
  });
});
