import { history, redo, undo } from 'prosemirror-history';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { LoroDocumentStore } from '../document/loroStore';
import { ELEMENTS } from '../screenplay/elements';
import { syntheticScript } from '../screenplay/fixtures/synthetic';
import { parseFountain } from '../screenplay/fountain/parse';
import type { ScriptBlock } from '../screenplay/model';
import { enter, replaceContentTransaction, setElementType } from './commands';
import { blocksToDoc, changedBlocks, docToBlocks } from './convert';
import { uniqueIds, upperCase } from './plugins';

/** A small seeded random generator, so failures repeat. */
function random(seed: number) {
  let t = seed;
  const next = () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n) };
}

function stateOf(blocks: readonly ScriptBlock[]) {
  const doc = blocksToDoc(blocks);
  return EditorState.create({
    doc,
    selection: TextSelection.atStart(doc),
    plugins: [history(), uniqueIds, upperCase],
  });
}

/** An editor state whose every change is copied into a store, as the controller does. */
function bound(blocks: readonly ScriptBlock[]) {
  let state = stateOf(blocks);
  const store = LoroDocumentStore.create({ titlePage: [], blocks: docToBlocks(state.doc) });
  const apply = (tr: Transaction | null) => {
    if (!tr) return;
    const before = state.doc;
    state = state.apply(tr);
    const change = changedBlocks(before, state.doc);
    if (change) store.replaceBlocks(change.from, change.to, change.blocks);
  };
  const command = (cmd: (s: EditorState, d: (tr: Transaction) => void) => boolean) => {
    cmd(state, apply);
  };
  return {
    get state() {
      return state;
    },
    store,
    apply,
    command,
  };
}

describe('keeping the store in step with the editor', () => {
  it('reports only the window that changed', () => {
    const script = parseFountain(syntheticScript(4, 10)).blocks;
    const state = stateOf(script);
    let index = 1;
    while (!state.doc.child(index).isTextblock) index++;
    let pos = 1;
    for (let i = 0; i < index; i++) pos += state.doc.child(i).nodeSize;
    const next = state.apply(state.tr.insertText('x', pos));
    const change = changedBlocks(state.doc, next.doc)!;
    expect([change.from, change.to, change.blocks.length]).toEqual([index, index + 1, 1]);
    expect(changedBlocks(next.doc, next.doc)).toBeNull();
  });

  it('matches after any sequence of edits', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const rng = random(seed);
      const editor = bound(parseFountain(syntheticScript(3, 8)).blocks);
      const versions: ScriptBlock[][] = [];
      for (let step = 0; step < 100; step++) {
        const { doc } = editor.state;
        const pos = () => 1 + rng.int(doc.content.size - 1);
        const textPos = () => {
          // A position inside some textblock.
          for (let k = 0; k < 20; k++) {
            const $p = doc.resolve(pos());
            if ($p.parent.isTextblock) return $p.pos;
          }
          return 1;
        };
        const at = (p: number) =>
          editor.state.tr.setSelection(TextSelection.create(editor.state.doc, p));
        switch (rng.int(9)) {
          case 0:
          case 1:
            editor.apply(
              editor.state.tr.insertText(['a', 'Maya ', 'INT. ', '\n'][rng.int(4)]!, textPos()),
            );
            break;
          case 2: {
            const a = textPos();
            const b = Math.min(doc.content.size - 1, a + rng.int(40));
            if (b > a) editor.apply(editor.state.tr.delete(a, b));
            break;
          }
          case 3:
            editor.apply(at(textPos()));
            editor.command(enter);
            break;
          case 4:
            editor.apply(at(textPos()));
            editor.command(setElementType(ELEMENTS[rng.int(ELEMENTS.length)]!.type));
            break;
          case 5: {
            // Move a whole element elsewhere in one step.
            const from = rng.int(doc.childCount);
            const node = doc.child(from);
            let start = 0;
            for (let i = 0; i < from; i++) start += doc.child(i).nodeSize;
            if (doc.childCount < 2) break;
            const tr = editor.state.tr.delete(start, start + node.nodeSize);
            const to = rng.int(tr.doc.childCount + 1);
            let target = 0;
            for (let i = 0; i < to; i++) target += tr.doc.child(i).nodeSize;
            editor.apply(tr.insert(target, node));
            break;
          }
          case 6:
            editor.command(undo);
            break;
          case 7:
            editor.command(redo);
            break;
          case 8:
            // Restore an earlier version.
            if (versions.length) {
              const version = versions[rng.int(versions.length)]!;
              editor.apply(replaceContentTransaction(editor.state, version));
              expect(docToBlocks(editor.state.doc)).toEqual(version);
            } else {
              versions.push(docToBlocks(editor.state.doc));
            }
            break;
        }
        if (rng.int(10) === 0) versions.push(docToBlocks(editor.state.doc));
        const expected = docToBlocks(editor.state.doc);
        const actual = editor.store.read().blocks;
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          expect({ seed, step, blocks: actual }).toEqual({ seed, step, blocks: expected });
        }
      }
    }
  }, 30_000);
});
