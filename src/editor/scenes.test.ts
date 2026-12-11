import { history, undo } from 'prosemirror-history';
import { EditorState } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { parseFountain } from '../screenplay/fountain/parse';
import { blocksToDoc, docToBlocks } from './convert';
import {
  insertActTransaction,
  insertCardTransaction,
  isOutlineDoc,
  moveSceneTransaction,
  removeTimelineItemTransaction,
  renameActTransaction,
  sameScenes,
  sceneEntries,
  setSceneFieldsTransaction,
  timelineEntries,
  writeCardTransaction,
  type TimelineEntry,
} from './scenes';

const SCRIPT = `FADE IN:

EXT. HARBOUR WALL - NIGHT

Rain.

INT. OFFICE - CONTINUOUS

A kettle.

[[Too long?]]

EXT. COAST ROAD - DAWN

Gulls.
`;

function stateOf(text: string) {
  return EditorState.create({ doc: blocksToDoc(parseFountain(text).blocks), plugins: [history()] });
}

const texts = (state: EditorState) =>
  docToBlocks(state.doc).map((b) => (b.type === 'comment' ? `[${b.text}]` : b.content[0]?.text));

describe('scenes in the editor', () => {
  it('lists scenes with their numbers and headings', () => {
    const scenes = sceneEntries(stateOf(SCRIPT).doc);
    expect(scenes.map((s) => `${s.number} ${s.heading}`)).toEqual([
      '1 EXT. HARBOUR WALL - NIGHT',
      '2 INT. OFFICE - CONTINUOUS',
      '3 EXT. COAST ROAD - DAWN',
    ]);
    expect(sameScenes(scenes, sceneEntries(stateOf(SCRIPT).doc))).toBe(false); // new ids
    expect(sameScenes(scenes, [...scenes])).toBe(true);
  });

  it('moves a whole scene, comments included, as one undoable step', () => {
    const state = stateOf(SCRIPT);
    const [harbour, office, coast] = sceneEntries(state.doc);
    // The office scene (with its note) to the end.
    const tr = moveSceneTransaction(state, office!.id, null)!;
    const moved = state.apply(tr);
    expect(texts(moved)).toEqual([
      'FADE IN:',
      'EXT. HARBOUR WALL - NIGHT',
      'Rain.',
      'EXT. COAST ROAD - DAWN',
      'Gulls.',
      'INT. OFFICE - CONTINUOUS',
      'A kettle.',
      '[Too long?]',
    ]);
    // The caret goes to the moved heading.
    expect(moved.selection.$head.parent.textContent).toBe('INT. OFFICE - CONTINUOUS');
    // The last scene to the front: the opening stays where it is.
    const front = state.apply(moveSceneTransaction(state, coast!.id, harbour!.id)!);
    expect(texts(front).slice(0, 4)).toEqual([
      'FADE IN:',
      'EXT. COAST ROAD - DAWN',
      'Gulls.',
      'EXT. HARBOUR WALL - NIGHT',
    ]);
    // Ids survive the move.
    expect(sceneEntries(front.doc).map((s) => s.id)).toEqual([coast!.id, harbour!.id, office!.id]);
    let undone = moved;
    undo(moved, (t) => (undone = moved.apply(t)));
    expect(texts(undone)).toEqual(texts(state));
  });

  it('does nothing for a move to where the scene already is', () => {
    const state = stateOf(SCRIPT);
    const [harbour, office, coast] = sceneEntries(state.doc);
    expect(moveSceneTransaction(state, office!.id, office!.id)).toBeNull();
    expect(moveSceneTransaction(state, office!.id, coast!.id)).toBeNull();
    expect(moveSceneTransaction(state, coast!.id, null)).toBeNull();
    expect(moveSceneTransaction(state, 'missing', harbour!.id)).toBeNull();
  });
});

const ACTS = `# Act One

EXT. HARBOUR WALL - NIGHT

= Maya lands in the rain.

Rain.

INT. OFFICE - CONTINUOUS

A kettle.

# Act Two

EXT. COAST ROAD - DAWN

Gulls.
`;

const label = (e: TimelineEntry) =>
  e.kind === 'act' ? `# ${e.name}` : e.kind === 'card' ? `[${e.title ?? ''}]` : `${e.number}`;

const apply = (state: EditorState, tr: ReturnType<typeof moveSceneTransaction>) => {
  expect(tr).not.toBeNull();
  return state.apply(tr!);
};

describe('the timeline in the script', () => {
  it('reads acts, scenes with their summaries, and cards', () => {
    const entries = timelineEntries(stateOf(ACTS).doc);
    expect(entries.map(label)).toEqual(['# Act One', '1', '2', '# Act Two', '3']);
    expect(entries[1]).toMatchObject({ summary: 'Maya lands in the rain.', storyline: null });
    expect(entries[2]).toMatchObject({ summary: '' });
  });

  it('keeps act breaks where they are when scenes move', () => {
    const state = stateOf(ACTS);
    const [, harbour, office, two, coast] = timelineEntries(state.doc);
    // The last scene of act one moves to the end: "# Act Two" stays before the coast road.
    const moved = apply(state, moveSceneTransaction(state, office!.id, null));
    expect(timelineEntries(moved.doc).map(label)).toEqual([
      '# Act One',
      '1',
      '# Act Two',
      '2',
      '3',
    ]);
    expect(timelineEntries(moved.doc)[4]!.id).toBe(office!.id);
    // Before the act break: the end of act one. Before the scene: the start of act two.
    const endOfOne = apply(state, moveSceneTransaction(state, coast!.id, two!.id));
    expect(timelineEntries(endOfOne.doc).map(label)).toEqual([
      '# Act One',
      '1',
      '2',
      '3',
      '# Act Two',
    ]);
    expect(moveSceneTransaction(state, harbour!.id, office!.id)).toBeNull();
  });

  it('moves a scene into another storyline as one undoable step', () => {
    const state = stateOf(ACTS);
    const [, harbour, , , coast] = timelineEntries(state.doc);
    const tr = moveSceneTransaction(state, coast!.id, harbour!.id, { storyline: 'dev' })!;
    const moved = state.apply(tr);
    expect(timelineEntries(moved.doc).map(label)).toEqual([
      '# Act One',
      '1',
      '2',
      '3',
      '# Act Two',
    ]);
    expect(timelineEntries(moved.doc)[1]).toMatchObject({ id: coast!.id, storyline: 'dev' });
    expect(undo(moved, (t) => expect(t.doc.eq(state.doc)).toBe(true))).toBe(true);
    // Staying put but changing row is still a change.
    const stay = apply(
      state,
      moveSceneTransaction(state, harbour!.id, harbour!.id, { storyline: 'dev' }),
    );
    expect(timelineEntries(stay.doc)[1]).toMatchObject({ id: harbour!.id, storyline: 'dev' });
    expect(moveSceneTransaction(stay, harbour!.id, harbour!.id, { storyline: 'dev' })).toBeNull();
  });

  it("sets a scene's storyline, title and summary as one step each", () => {
    let state = stateOf(ACTS);
    const [, harbour, office] = timelineEntries(state.doc);
    state = apply(
      state,
      setSceneFieldsTransaction(state, office!.id, { summary: 'One mug of tea.' }),
    );
    state = apply(
      state,
      setSceneFieldsTransaction(state, harbour!.id, {
        storyline: 'maya',
        title: 'Harbour wall',
        summary: 'Maya lands.',
      }),
    );
    const [, h, o] = timelineEntries(state.doc);
    expect(h).toMatchObject({ storyline: 'maya', title: 'Harbour wall', summary: 'Maya lands.' });
    expect(o).toMatchObject({ summary: 'One mug of tea.' });
    // The summary is a synopsis right after the heading, so Fountain keeps it.
    expect(texts(state).slice(1, 4)).toEqual([
      'EXT. HARBOUR WALL - NIGHT',
      '[Maya lands.]',
      'Rain.',
    ]);
    // An empty summary removes the synopsis; nothing to change, no step.
    state = apply(state, setSceneFieldsTransaction(state, office!.id, { summary: '' }));
    expect(texts(state)).not.toContain('[One mug of tea.]');
    expect(setSceneFieldsTransaction(state, harbour!.id, { storyline: 'maya' })).toBeNull();
  });

  it('plans a card, then writes it as a scene with its summary', () => {
    let state = stateOf(ACTS);
    const [, , office] = timelineEntries(state.doc);
    const card = { id: 'card1', title: 'Night dive', summary: 'Maya dives.', storyline: 'maya' };
    state = apply(state, insertCardTransaction(state, card, office!.id));
    expect(timelineEntries(state.doc).map(label)).toEqual([
      '# Act One',
      '1',
      '[Night dive]',
      '2',
      '# Act Two',
      '3',
    ]);
    // Cards don't count as scenes, and move like them.
    expect(sceneEntries(state.doc)).toHaveLength(3);
    const moved = apply(state, moveSceneTransaction(state, 'card1', null));
    expect(timelineEntries(moved.doc).at(-1)).toMatchObject({ kind: 'card', id: 'card1' });

    const written = apply(state, writeCardTransaction(state, 'card1'));
    const entries = timelineEntries(written.doc);
    expect(entries[2]).toMatchObject({
      kind: 'scene',
      id: 'card1',
      number: 2,
      heading: '',
      title: 'Night dive',
      summary: 'Maya dives.',
      storyline: 'maya',
    });
    expect(written.selection.$head.parent.type.name).toBe('sceneHeading');
    // One step back is the card again.
    let undone = written;
    undo(written, (t) => (undone = written.apply(t)));
    expect(timelineEntries(undone.doc)[2]).toMatchObject({ kind: 'card', id: 'card1' });

    state = apply(state, removeTimelineItemTransaction(state, 'card1'));
    expect(timelineEntries(state.doc).map(label)).not.toContain('[Night dive]');
  });

  it('starts, renames and removes acts', () => {
    let state = stateOf(ACTS);
    const [, , office] = timelineEntries(state.doc);
    state = apply(state, insertActTransaction(state, { id: 'teaser', name: 'Teaser' }, office!.id));
    state = apply(state, renameActTransaction(state, 'teaser', 'Act One B'));
    expect(timelineEntries(state.doc).map(label)).toEqual([
      '# Act One',
      '1',
      '# Act One B',
      '2',
      '# Act Two',
      '3',
    ]);
    expect(renameActTransaction(state, 'teaser', '  ')).toBeNull();
    state = apply(state, removeTimelineItemTransaction(state, 'teaser'));
    expect(timelineEntries(state.doc).map(label)).toEqual([
      '# Act One',
      '1',
      '2',
      '# Act Two',
      '3',
    ]);
  });
});

describe('an outline in the editor', () => {
  it('is planned (headings, cards) with nothing else written, as in the summary', () => {
    expect(
      isOutlineDoc(stateOf(['EXT. HARBOUR - NIGHT', '', '= Maya lands.'].join('\n')).doc),
    ).toBe(true);
    expect(isOutlineDoc(stateOf(['EXT. HARBOUR - NIGHT', '', 'Rain.'].join('\n')).doc)).toBe(false);
    let state = stateOf('');
    expect(isOutlineDoc(state.doc)).toBe(false);
    const card = { id: 'c1', title: null, summary: 'Maya dives.', storyline: null };
    state = state.apply(insertCardTransaction(state, card, null)!);
    expect(isOutlineDoc(state.doc)).toBe(true);
  });
});
