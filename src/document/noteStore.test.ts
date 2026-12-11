import { describe, expect, it } from 'vitest';
import type { NoteBlock } from '../notes/model';
import { LoroNoteStore } from './noteStore';

const block = (id: string, type: NoteBlock['type'], text: string, indent?: number): NoteBlock => {
  const b: NoteBlock = { id, type, content: text ? [{ text }] : [] };
  if (indent) b.indent = indent;
  return b;
};

describe('LoroNoteStore', () => {
  it('keeps headings, lists, indents and styles through a reopen', () => {
    const blocks: NoteBlock[] = [
      block('h', 'heading', 'Maya Ortega'),
      { id: 'p', type: 'paragraph', content: [{ text: 'Lifeboat ' }, { text: 'cox', bold: true }] },
      block('b1', 'bullet', 'Swims every morning'),
      block('b2', 'bullet', 'Even in winter', 1),
      block('n1', 'numbered', 'First'),
    ];
    const store = LoroNoteStore.create({ blocks });
    expect(store.read().blocks).toEqual(blocks);
    expect(LoroNoteStore.open(store.export()).read().blocks).toEqual(blocks);
  });

  it('edits by block id, with history and snapshots like a script', () => {
    const store = LoroNoteStore.create({ blocks: [block('a', 'paragraph', 'One')] });
    const first = store.createSnapshot('Before', { draft: true });
    store.replaceBlocks(0, 1, [block('a', 'bullet', 'One', 2), block('b', 'paragraph', 'Two')]);
    expect(store.read().blocks.map((b) => [b.id, b.type, b.indent])).toEqual([
      ['a', 'bullet', 2],
      ['b', 'paragraph', undefined],
    ]);
    store.replaceBlocks(0, 1, [block('a', 'paragraph', 'One')]);
    expect(store.read().blocks[0]!.indent).toBeUndefined();
    expect(store.readAt(first.version).blocks).toEqual([block('a', 'paragraph', 'One')]);
    expect(store.snapshots().map((s) => [s.name, s.draft])).toEqual([['Before', 1]]);
  });
});
