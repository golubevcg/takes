/**
 * The note editor without React: owns the ProseMirror view, loads and reads back
 * the note model, and reports what the UI needs after every change.
 */
import { history } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { nativeHistory, replaceDocTransaction, uniqueIds } from '../editor/shared';
import { noteKeymap, setNoteBlockType, typedShortcuts } from './commands';
import { changedNotes, docToNotes, notesToDoc, type NoteChange } from './convert';
import { isNoteBlockType, listNumbers, type NoteBlock, type NoteBlockType } from './model';

export interface NoteSnapshot {
  /** The block type at the caret. */
  block: NoteBlockType;
  /** Different from the baseline: the latest snapshot (see setBaseline). */
  dirty: boolean;
}

export interface NoteEditorOptions {
  blocks: readonly NoteBlock[];
  onUpdate: (snapshot: NoteSnapshot) => void;
  /** Every change to the note, as a window of blocks (not called for load()). */
  onChange?: (change: NoteChange) => void;
  /** Escape: Tab belongs to the note, so this is the way out. */
  onEscape?: () => void;
}

function numberDecorations(doc: PMNode): DecorationSet {
  const blocks: Array<{ type: NoteBlockType; indent: number }> = [];
  doc.forEach((node) => {
    const type = isNoteBlockType(node.type.name) ? node.type.name : 'paragraph';
    blocks.push({ type, indent: node.attrs.indent as number });
  });
  const numbers = listNumbers(blocks);
  const decorations: Decoration[] = [];
  doc.forEach((node, pos, i) => {
    const n = numbers[i];
    if (n !== null && n !== undefined) {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-number': `${n}.` }));
    }
  });
  return DecorationSet.create(doc, decorations);
}

/** Numbers for numbered items, worked out from the whole list (a CSS counter can't). */
const listNumbering = new Plugin<DecorationSet>({
  state: {
    init: (_config, state) => numberDecorations(state.doc),
    apply: (tr, old) => (tr.docChanged ? numberDecorations(tr.doc) : old),
  },
  props: {
    decorations(state) {
      return this.getState(state);
    },
  },
});

function createState(blocks: readonly NoteBlock[], escape: Plugin): EditorState {
  const doc = notesToDoc(blocks);
  return EditorState.create({
    doc,
    selection: TextSelection.atStart(doc),
    plugins: [
      escape,
      typedShortcuts,
      ...noteKeymap(),
      history(),
      uniqueIds,
      nativeHistory,
      listNumbering,
    ],
  });
}

export class NoteEditorController {
  readonly view: EditorView;
  private saved: PMNode;
  private readonly onUpdate: (snapshot: NoteSnapshot) => void;
  private readonly escape: Plugin;

  /** `mount` becomes the editable element. */
  constructor(mount: HTMLElement, options: NoteEditorOptions) {
    this.onUpdate = options.onUpdate;
    this.escape = new Plugin({
      props: {
        handleKeyDown: (_view, event) => {
          if (event.key !== 'Escape' || !options.onEscape) return false;
          options.onEscape();
          return true;
        },
      },
    });
    const state = createState(options.blocks, this.escape);
    this.saved = state.doc;
    this.view = new EditorView(
      { mount },
      {
        state,
        attributes: {
          class: 'note-text',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Note text',
          spellcheck: 'true',
        },
        dispatchTransaction: (tr) => {
          const view = this.view;
          const before = view.state.doc;
          view.updateState(view.state.apply(tr));
          if (options.onChange && view.state.doc !== before) {
            const change = changedNotes(before, view.state.doc);
            if (change) options.onChange(change);
          }
          this.notify();
        },
      },
    );
    this.notify();
  }

  /** Shows another note. Clears undo history; the baseline is `baseline`, else the note. */
  load(blocks: readonly NoteBlock[], baseline?: readonly NoteBlock[]): void {
    const state = createState(blocks, this.escape);
    this.saved = baseline ? notesToDoc(baseline) : state.doc;
    this.view.updateState(state);
    this.notify();
  }

  /** Makes the note read `blocks` (restoring a version) with one undoable change. */
  replaceContent(blocks: readonly NoteBlock[]): void {
    const tr = replaceDocTransaction(this.view.state, notesToDoc(blocks));
    if (tr) this.view.dispatch(tr.scrollIntoView());
  }

  get blocks(): NoteBlock[] {
    return docToNotes(this.view.state.doc);
  }

  get snapshot(): NoteSnapshot {
    const { state } = this.view;
    const name = state.selection.$head.node(1)?.type.name ?? 'paragraph';
    return {
      block: isNoteBlockType(name) ? name : 'paragraph',
      dirty: !state.doc.eq(this.saved),
    };
  }

  /** The baseline: the latest snapshot's note, or the current note if omitted. */
  setBaseline(blocks?: readonly NoteBlock[]): void {
    this.saved = blocks ? notesToDoc(blocks) : this.view.state.doc;
    this.notify();
  }

  get baseline(): NoteBlock[] {
    return docToNotes(this.saved);
  }

  setBlockType(type: NoteBlockType): void {
    setNoteBlockType(type)(this.view.state, this.view.dispatch);
    this.view.focus();
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.view.destroy();
  }

  private notify(): void {
    this.onUpdate(this.snapshot);
  }
}
