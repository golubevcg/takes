/** Conversion between the note model and the ProseMirror document. */
import type { Node as PMNode } from 'prosemirror-model';
import { changedWindow, nodeRuns, runsToNodes } from '../editor/shared';
import { newId } from '../screenplay/model';
import { isListType, isNoteBlockType, MAX_INDENT, type NoteBlock } from './model';
import { noteSchema } from './schema';

export function notesToDoc(blocks: readonly NoteBlock[]): PMNode {
  const children = blocks.map((block) =>
    noteSchema.nodes[block.type]!.create(
      { id: block.id, indent: isListType(block.type) ? clampIndent(block.indent) : 0 },
      runsToNodes(noteSchema, block.content),
    ),
  );
  // A note always has somewhere to type.
  if (!children.length) children.push(noteSchema.nodes.paragraph!.create({ id: newId() }));
  return noteSchema.nodes.doc!.create(null, children);
}

export function clampIndent(indent: number | undefined): number {
  return Math.max(0, Math.min(MAX_INDENT, Math.round(indent ?? 0)));
}

function nodeToNote(node: PMNode): NoteBlock | null {
  const type = node.type.name;
  if (!isNoteBlockType(type)) return null;
  const block: NoteBlock = {
    id: (node.attrs.id as string | null) ?? newId(),
    type,
    content: nodeRuns(node),
  };
  const indent = node.attrs.indent as number;
  if (isListType(type) && indent) block.indent = indent;
  return block;
}

function notesIn(doc: PMNode, from: number, to: number): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  for (let i = from; i < to; i++) {
    const block = nodeToNote(doc.child(i));
    if (block) blocks.push(block);
  }
  return blocks;
}

export function docToNotes(doc: PMNode): NoteBlock[] {
  return notesIn(doc, 0, doc.childCount);
}

/** Blocks [from, to) of the old note were replaced by `blocks`. */
export interface NoteChange {
  from: number;
  to: number;
  blocks: NoteBlock[];
}

/** What changed between two versions of a note, as one window of blocks. */
export function changedNotes(before: PMNode, after: PMNode): NoteChange | null {
  const window = changedWindow(before, after);
  return (
    window && { from: window.from, to: window.to, blocks: notesIn(after, window.from, window.end) }
  );
}
