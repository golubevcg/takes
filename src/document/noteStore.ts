/**
 * A note's store: the same Loro block document as a script (blockStore.ts), marked
 * with kind "note". Blocks carry an optional indent.
 */
import type { LoroDoc } from 'loro-crdt';
import { isNoteBlockType, type NoteBlock, type NoteDocument } from '../notes/model';
import { normalizeRuns } from '../screenplay/model';
import { LoroBlockStore, newDoc, openDoc, type BlockCodec } from './blockStore';
import type { NoteStore } from './store';

const KIND = 'note';

const noteCodec: BlockCodec<NoteBlock> = {
  write(block) {
    return {
      type: block.type,
      runs: normalizeRuns(block.content),
      styled: true,
      attrs: { indent: block.indent || undefined },
    };
  },
  read(fields) {
    const block: NoteBlock = {
      id: fields.id,
      // A block type from a newer Takes reads as text.
      type: isNoteBlockType(fields.type) ? fields.type : 'paragraph',
      content: fields.runs(),
    };
    const indent = fields.get('indent') as number | undefined;
    if (indent) block.indent = indent;
    return block;
  },
};

export class LoroNoteStore extends LoroBlockStore<NoteDocument, NoteBlock> implements NoteStore {
  private constructor(doc: LoroDoc) {
    super(doc, noteCodec);
  }

  protected wrap(doc: LoroDoc): this {
    return new LoroNoteStore(doc) as this;
  }

  static create(content: NoteDocument = { blocks: [] }): LoroNoteStore {
    const store = new LoroNoteStore(newDoc({ kind: KIND }));
    store.begin(content.blocks);
    return store;
  }

  static open(bytes: Uint8Array): LoroNoteStore {
    return new LoroNoteStore(openDoc(bytes, KIND, 'note'));
  }

  protected readFrom(doc: LoroDoc): NoteDocument {
    return { blocks: this.readBlocks(doc) };
  }
}
