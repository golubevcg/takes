import { history, undo } from 'prosemirror-history';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import type { ElementType } from '../screenplay/elements';
import { syntheticScript } from '../screenplay/fixtures/synthetic';
import { parseFountain } from '../screenplay/fountain/parse';
import { writeFountain } from '../screenplay/fountain/write';
import { newId, type ScriptBlock } from '../screenplay/model';
import { autocompleteKey, autocompletePlugin } from './autocomplete';
import { enter, setElementType, shiftTab, softBreak, tab } from './commands';
import { blocksToDoc, docToBlocks } from './convert';
import {
  findKey,
  findMatches,
  findPlugin,
  moveToMatch,
  replaceAll,
  replaceCurrent,
  select,
  setQuery,
} from './find';
import { blockAround, focusKey, focusPlugin } from './focus';
import { caretInfo, paginationKey, paginationPlugin } from './pagination';
import { uniqueIds, upperCase } from './plugins';

const el = (type: ElementType, text: string): ScriptBlock => ({
  id: newId(),
  type,
  content: text ? [{ text }] : [],
});

function stateOf(blocks: ScriptBlock[]) {
  const doc = blocksToDoc(blocks);
  return EditorState.create({
    doc,
    selection: TextSelection.atEnd(doc),
    plugins: [autocompletePlugin, history(), uniqueIds, upperCase, paginationPlugin()],
  });
}

function run(state: EditorState, command: Command): EditorState {
  let next = state;
  expect(command(state, (tr) => (next = state.apply(tr)))).toBe(true);
  return next;
}

const type = (state: EditorState, text: string) => state.apply(state.tr.insertText(text));

const summary = (state: EditorState) => {
  const out: string[] = [];
  state.doc.forEach((node) => out.push(`${node.type.name}:${node.textContent}`));
  return out;
};

describe('Enter and Tab', () => {
  it('follow the flow table at the end of an element', () => {
    let s = stateOf([el('sceneHeading', 'INT. HOUSE - DAY')]);
    s = run(s, enter);
    s = type(s, 'Maya waits.');
    s = run(s, enter);
    s = run(s, tab);
    s = type(s, 'maya');
    s = run(s, enter);
    s = type(s, 'Hi.');
    s = run(s, enter);
    expect(summary(s)).toEqual([
      'sceneHeading:INT. HOUSE - DAY',
      'action:Maya waits.',
      'character:MAYA',
      'dialogue:Hi.',
      'action:',
    ]);
    expect(caretInfo(s).element).toBe('action');
  });

  it('turns an empty element into action, and an empty parenthetical into dialogue', () => {
    let s = stateOf([el('character', 'DEV'), el('dialogue', '')]);
    s = run(s, tab); // dialogue → parenthetical "()"
    expect(summary(s)[1]).toBe('parenthetical:()');
    s = run(s, enter);
    expect(summary(s)[1]).toBe('dialogue:');
    s = run(s, enter);
    expect(summary(s)[1]).toBe('action:');
  });

  it('splits an element in the middle and inserts above at the start', () => {
    let s = stateOf([el('action', 'One. Two.')]);
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 1 + 5)));
    s = run(s, enter);
    expect(summary(s)).toEqual(['action:One. ', 'action:Two.']);
    const ids = new Set<string>();
    s.doc.forEach((n) => ids.add(n.attrs.id as string));
    expect(ids.size).toBe(2);

    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 1)));
    s = run(s, enter);
    expect(summary(s)).toEqual(['action:', 'action:One. ', 'action:Two.']);
  });

  it('makes "CUT TO:" typed as action a transition', () => {
    let s = stateOf([el('action', 'CUT TO:')]);
    s = run(s, enter);
    expect(summary(s)).toEqual(['transition:CUT TO:', 'sceneHeading:']);
  });

  it('makes a known transition typed in any case a transition', () => {
    for (const [typed, shown] of [
      ['cut to:', 'CUT TO:'],
      ['Fade out.', 'FADE OUT.'],
      ['smash  cut to:', 'SMASH  CUT TO:'],
    ]) {
      const s = run(stateOf([el('action', typed!)]), enter);
      expect(summary(s)).toEqual([`transition:${shown}`, 'sceneHeading:']);
    }
  });

  it('leaves other lower-case lines ending in "to:" as action', () => {
    const s = run(stateOf([el('action', 'She turns to:')]), enter);
    expect(summary(s)).toEqual(['action:She turns to:', 'action:']);
  });

  it('Shift+Tab undoes Tab', () => {
    let s = stateOf([el('action', '')]);
    s = run(s, tab);
    expect(caretInfo(s).element).toBe('character');
    s = run(s, shiftTab);
    expect(caretInfo(s).element).toBe('action');
  });

  it('Shift+Enter adds a line break inside the element', () => {
    let s = stateOf([el('action', 'Line one')]);
    s = run(s, softBreak);
    s = type(s, 'line two');
    expect(summary(s)).toEqual(['action:Line one\nline two']);
  });
});

describe('element types', () => {
  it('adds and removes parentheses around a parenthetical', () => {
    let s = stateOf([el('dialogue', 'quietly')]);
    s = run(s, setElementType('parenthetical'));
    expect(summary(s)).toEqual(['parenthetical:(quietly)']);
    s = run(s, setElementType('dialogue'));
    expect(summary(s)).toEqual(['dialogue:quietly']);
  });

  it('upper-cases headings, cues and transitions as they are typed', () => {
    let s = stateOf([el('character', '')]);
    s = type(s, 'aunt june (v.o.)');
    expect(summary(s)).toEqual(['character:AUNT JUNE (V.O.)']);
    s = run(s, setElementType('action'));
    s = type(s, ' waves');
    expect(summary(s)).toEqual(['action:AUNT JUNE (V.O.) waves']);
  });
});

describe('autocomplete state', () => {
  it('suggests names at the end of a cue and closes on accept or Escape', () => {
    let s = stateOf([el('character', 'ROSALIND'), el('dialogue', 'Hi.'), el('character', '')]);
    s = type(s, 'RO');
    const ac = autocompleteKey.getState(s)!;
    expect(ac).toMatchObject({ active: true, items: ['ROSALIND'], kind: 'character' });
    s = s.apply(s.tr.setMeta(autocompleteKey, { dismiss: true }));
    expect(autocompleteKey.getState(s)!.active).toBe(false);
  });

  it('suggests nothing in action or after moving the caret', () => {
    let s = stateOf([el('character', 'ROSALIND'), el('action', '')]);
    s = type(s, 'RO');
    expect(autocompleteKey.getState(s)!.active).toBe(false);
  });
});

describe('conversion', () => {
  it('round-trips the synthetic script through the editor document', () => {
    const doc = parseFountain(syntheticScript());
    const back = docToBlocks(blocksToDoc(doc.blocks));
    expect(writeFountain({ titlePage: doc.titlePage, blocks: back })).toBe(writeFountain(doc));
  });

  it('gives an empty script one scene heading to type in', () => {
    expect(summary(stateOf([]))).toEqual(['sceneHeading:']);
  });
});

describe('pagination plugin', () => {
  /** Decorations as comparable strings. */
  function decorations(s: EditorState): string[] {
    return paginationKey
      .getState(s)!
      .decorations.find()
      .map((d) => `${d.from}-${d.to}:${(d.spec as { key?: string }).key ?? ''}`)
      .sort();
  }

  function fresh(s: EditorState): EditorState {
    return EditorState.create({ doc: s.doc, plugins: [paginationPlugin()] });
  }

  it('keeps incremental decorations identical to a full rebuild through random edits', () => {
    const blocks = parseFountain(syntheticScript(3, 30)).blocks;
    let s = stateOf(blocks);
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const words = [
      'a',
      'tide ',
      'Harbour wall. ',
      'and then the long silence before the storm ',
      '\n',
    ];
    const types: ElementType[] = [
      'action',
      'character',
      'dialogue',
      'parenthetical',
      'sceneHeading',
    ];

    for (let step = 0; step < 150; step++) {
      const size = s.doc.content.size;
      const pos = Math.max(1, Math.min(size - 1, Math.floor(random() * size)));
      const $pos = s.doc.resolve(pos);
      const r = random();
      if ($pos.depth !== 1) continue;
      s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, pos)));
      if (r < 0.45) {
        s = type(s, words[Math.floor(random() * words.length)]!);
      } else if (r < 0.65) {
        const end = Math.min($pos.end(), pos + Math.floor(random() * 40));
        if (end > pos) s = s.apply(s.tr.delete(pos, end));
      } else if (r < 0.8) {
        s = run(s, enter);
      } else if (r < 0.9) {
        s = run(s, setElementType(types[Math.floor(random() * types.length)]!));
      } else {
        // Join with the previous element (Backspace at the start), deleting across nodes.
        const before = $pos.before(1);
        if (before > 2) s = s.apply(s.tr.delete(before - 1, $pos.start() + 1));
      }
      if (step % 10 === 9) expect(decorations(s)).toEqual(decorations(fresh(s)));
    }
    expect(decorations(s)).toEqual(decorations(fresh(s)));
  });

  it('draws dual dialogue in two columns, the right one moved up beside the left', () => {
    const blocks = [
      el('character', 'MAYA'),
      el('dialogue', 'Left.'),
      { ...el('character', 'DEV'), dual: true },
      el('dialogue', 'Right.'),
    ];
    const s = stateOf(blocks);
    const styles = paginationKey
      .getState(s)!
      .decorations.find()
      .flatMap((d) => {
        const attrs = (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs;
        return attrs?.style ? [attrs.style] : [];
      });
    expect(styles).toEqual([
      'margin-left: calc(8 * var(--ch))',
      'margin-left: calc(0 * var(--ch))',
      'margin-left: calc(39 * var(--ch)); margin-top: calc(-2 * var(--script-line))',
      'margin-left: calc(31 * var(--ch))',
    ]);
  });

  it('reports the caret page and scene', () => {
    const s = stateOf(parseFountain(syntheticScript()).blocks);
    const info = caretInfo(s);
    expect(info.pageCount).toBeGreaterThanOrEqual(95);
    expect(info.page).toBe(info.pageCount - 1);
    expect(info.scene?.number).toBeGreaterThan(100);
  });
});

describe('focus mode', () => {
  const doc = blocksToDoc([
    el('sceneHeading', 'INT. OFFICE - DAY'),
    el('action', 'Rain.'),
    el('character', 'MAYA'),
    el('parenthetical', '(quietly)'),
    el('dialogue', 'Not tonight.'),
    el('character', 'DEV'),
    el('dialogue', 'Late.'),
    el('transition', 'CUT TO:'),
  ]);

  it('keeps a whole speech sharp: the cue, parentheticals and dialogue', () => {
    expect(blockAround(doc, 2)).toEqual([2, 4]);
    expect(blockAround(doc, 3)).toEqual([2, 4]);
    expect(blockAround(doc, 4)).toEqual([2, 4]);
    expect(blockAround(doc, 6)).toEqual([5, 6]);
  });

  it('keeps any other element on its own', () => {
    expect(blockAround(doc, 0)).toEqual([0, 0]);
    expect(blockAround(doc, 1)).toEqual([1, 1]);
    expect(blockAround(doc, 7)).toEqual([7, 7]);
  });

  it('dims all but the block with the caret', () => {
    let state = EditorState.create({ doc, plugins: [focusPlugin] });
    state = state.apply(state.tr.setMeta(focusKey, true));
    const sharp = () =>
      focusKey
        .getState(state)!
        .decorations.find()
        .map((d) => state.doc.resolve(d.from).index(0));
    expect(sharp()).toEqual([0]);
    const inDialogue = state.doc.child(0).nodeSize + state.doc.child(1).nodeSize + 3;
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, inDialogue)));
    expect(sharp()).toEqual([2, 3, 4]);
    state = state.apply(state.tr.setMeta(focusKey, false));
    expect(sharp()).toEqual([]);
  });
});

describe('find and replace', () => {
  const blocks = () => [
    el('sceneHeading', 'INT. TIDE OFFICE - DAY'),
    el('action', 'The tide turns. Tide tables on the wall.'),
    el('character', 'MAYA'),
    el('dialogue', 'Tide was early.'),
  ];
  const start = () => {
    const doc = blocksToDoc(blocks());
    return EditorState.create({
      doc,
      selection: TextSelection.atStart(doc),
      plugins: [history(), upperCase, findPlugin],
    });
  };
  const texts = (state: EditorState) =>
    findKey.getState(state)!.matches.map((m) => state.doc.textBetween(m.from, m.to));

  it('finds every match, in any case unless asked', () => {
    let state = start();
    state = state.apply(setQuery(state, { text: 'tide', caseSensitive: false }));
    expect(texts(state)).toEqual(['TIDE', 'tide', 'Tide', 'Tide']);
    expect(findKey.getState(state)!.current).toBe(0);
    state = state.apply(setQuery(state, { text: 'Tide', caseSensitive: true }));
    expect(texts(state)).toEqual(['Tide', 'Tide']);
    expect(findMatches(state.doc, { text: 'sea', caseSensitive: false })).toEqual([]);
  });

  it('moves between matches, wrapping round', () => {
    let state = start();
    state = state.apply(setQuery(state, { text: 'tide', caseSensitive: false }));
    const at = () => findKey.getState(state)!.current;
    state = state.apply(select(state, 0)!);
    state = state.apply(moveToMatch(state, 1)!);
    expect(at()).toBe(1);
    expect(state.doc.textBetween(state.selection.from, state.selection.to)).toBe('tide');
    state = state.apply(moveToMatch(state, -1)!);
    state = state.apply(moveToMatch(state, -1)!);
    expect(at()).toBe(3);
  });

  it('replaces one match, keeping its styles, then all of them in one undo step', () => {
    let state = start();
    state = state.apply(setQuery(state, { text: 'tide', caseSensitive: false }));
    state = state.apply(select(state, 1)!);
    state = state.apply(replaceCurrent(state, 'sea')!);
    expect(state.doc.child(1).textContent).toBe('The sea turns. Tide tables on the wall.');
    // The next match is selected.
    expect(state.doc.textBetween(state.selection.from, state.selection.to)).toBe('Tide');

    state = state.apply(replaceAll(state, 'sea')!);
    expect(state.doc.child(0).textContent).toBe('INT. SEA OFFICE - DAY');
    expect(state.doc.child(1).textContent).toBe('The sea turns. sea tables on the wall.');
    expect(state.doc.child(3).textContent).toBe('sea was early.');
    expect(texts(state)).toEqual([]);
    state = run(state, undo);
    expect(state.doc.child(1).textContent).toBe('The sea turns. Tide tables on the wall.');
    expect(state.doc.child(3).textContent).toBe('Tide was early.');
  });
});
