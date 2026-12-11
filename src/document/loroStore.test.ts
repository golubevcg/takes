import { describe, expect, it } from 'vitest';
import { syntheticScript } from '../screenplay/fixtures/synthetic';
import { parseFountain } from '../screenplay/fountain/parse';
import { writeFountain } from '../screenplay/fountain/write';
import type { ElementType } from '../screenplay/elements';
import {
  newId,
  type ScriptBlock,
  type ScriptDocument,
  type ScriptElement,
} from '../screenplay/model';
import { LoroDocumentStore, SESSION_GAP_SECONDS, decodeVersion, encodeVersion } from './loroStore';

const el = (type: ElementType, text: string, id = newId()): ScriptElement => ({
  id,
  type,
  content: text ? [{ text }] : [],
});

const text = (doc: ScriptDocument) =>
  doc.blocks.map((b) =>
    b.type === 'comment' ? `#${b.text}` : b.content.map((r) => r.text).join(''),
  );

/** A Fountain script as the store reads it back: with an empty timeline. */
const withTimeline = (doc: ScriptDocument): ScriptDocument => ({
  ...doc,
  storylines: [],
  ideas: [],
});

describe('LoroDocumentStore', () => {
  it('stores and reads back a whole script, title page and all', () => {
    const script = parseFountain(syntheticScript());
    const store = LoroDocumentStore.create(script);
    expect(store.read()).toEqual(withTimeline(script));
    expect(writeFountain(store.read())).toBe(writeFountain(script));
  });

  it('survives export and reopening', () => {
    const script = parseFountain(syntheticScript(5, 20));
    const store = LoroDocumentStore.create(script);
    const reopened = LoroDocumentStore.open(store.export());
    expect(reopened.read()).toEqual(withTimeline(script));
    expect(reopened.id).toBe(store.id);
  });

  it('refuses files that are not Takes scripts', () => {
    expect(() => LoroDocumentStore.open(new Uint8Array([1, 2, 3]))).toThrow();
  });

  it('replaces a range of blocks by id: edit, insert, delete, move', () => {
    const [a, b, c, d] = [
      el('action', 'A'),
      el('action', 'B'),
      el('action', 'C'),
      el('action', 'D'),
    ];
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [a, b, c, d] });

    store.replaceBlocks(1, 2, [{ ...b, type: 'character', content: [{ text: 'BEE' }] }]);
    expect(text(store.read())).toEqual(['A', 'BEE', 'C', 'D']);
    expect(store.read().blocks[1]!.type).toBe('character');

    const e = el('dialogue', 'E');
    store.replaceBlocks(2, 3, [c, e]); // insert after C
    expect(text(store.read())).toEqual(['A', 'BEE', 'C', 'E', 'D']);

    store.replaceBlocks(0, 2, [store.read().blocks[1]!]); // delete A
    expect(text(store.read())).toEqual(['BEE', 'C', 'E', 'D']);

    const blocks = store.read().blocks;
    store.replaceBlocks(0, 4, [blocks[3]!, blocks[0]!, blocks[1]!, blocks[2]!]); // move D first
    expect(text(store.read())).toEqual(['D', 'BEE', 'C', 'E']);
    expect(store.read().blocks.map((x) => x.id)).toEqual([d.id, b.id, c.id, e.id]);
  });

  it('keeps bold, italic and underline', () => {
    const a = el('action', 'x');
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [a] });
    const content = [{ text: 'She ' }, { text: 'never', italic: true }, { text: ' lies.' }];
    store.replaceBlocks(0, 1, [{ ...a, content }]);
    expect(store.read().blocks[0]).toMatchObject({ content });
    const bold = [{ text: 'She never lies.', bold: true }];
    store.replaceBlocks(0, 1, [{ ...a, content: bold }]);
    expect(store.read().blocks[0]).toMatchObject({ content: bold });
  });

  it('keeps element attributes and comments', () => {
    const heading: ScriptBlock = { ...el('sceneHeading', 'INT. HOUSE - DAY'), sceneNumber: '4A' };
    const note: ScriptBlock = {
      id: newId(),
      type: 'comment',
      kind: 'section',
      text: 'Act two',
      depth: 2,
    };
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [heading, note] });
    expect(store.read().blocks).toEqual([heading, note]);
    store.replaceBlocks(0, 1, [{ ...heading, sceneNumber: undefined, pageBreakBefore: true }]);
    expect(store.read().blocks[0]).toEqual({
      ...el('sceneHeading', 'INT. HOUSE - DAY', heading.id),
      pageBreakBefore: true,
    });
  });

  it("keeps a scene's storyline and title, and cards", () => {
    const heading: ScriptBlock = {
      ...el('sceneHeading', 'EXT. THE NARROWS - NIGHT'),
      storyline: 'maya',
      title: 'Night dive',
    };
    const card: ScriptBlock = {
      id: newId(),
      type: 'comment',
      kind: 'card',
      text: 'Dev lies to the coastguard.',
      title: 'Statement',
      storyline: 'dev',
    };
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [heading, card] });
    expect(LoroDocumentStore.open(store.export()).read().blocks).toEqual([heading, card]);
    store.replaceBlocks(0, 1, [{ ...heading, storyline: undefined }]);
    expect(store.read().blocks[0]).not.toHaveProperty('storyline');
    expect(store.read().blocks[0]).toHaveProperty('title', 'Night dive');
  });

  it('keeps storylines and ideas, writing only what changed', () => {
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [el('action', 'x')] });
    const maya = { id: 'maya', name: 'Maya', description: 'The wreck', color: 'blue' as const };
    const dev = { id: 'dev', name: 'Dev', description: '', color: 'orange' as const };
    store.setStorylines([maya, dev]);
    const v1 = store.version();
    expect(store.storylines()).toEqual([maya, dev]);

    // The same list again changes nothing.
    let saves = 0;
    store.onChange(() => saves++);
    store.setStorylines([maya, dev]);
    expect(saves).toBe(0);
    expect(store.version()).toBe(v1);

    // Reorder, edit and remove.
    store.setStorylines([{ ...dev, name: 'Dev Halloran' }, maya]);
    expect(store.storylines().map((s) => s.name)).toEqual(['Dev Halloran', 'Maya']);
    store.setStorylines([maya]);
    expect(store.storylines()).toEqual([maya]);
    expect(saves).toBe(2);
    expect(store.readAt(v1).storylines).toEqual([maya, dev]);

    store.setIdeas([{ id: 'i1', text: 'Flashback: 1998 wreck' }]);
    const reopened = LoroDocumentStore.open(store.export());
    expect(reopened.ideas()).toEqual([{ id: 'i1', text: 'Flashback: 1998 wreck' }]);
    expect(reopened.storylines()).toEqual([maya]);
  });

  it('reads any earlier version', () => {
    const a = el('action', 'First.');
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [a] });
    const v1 = store.version();
    store.replaceBlocks(0, 1, [{ ...a, content: [{ text: 'Second.' }] }]);
    expect(text(store.readAt(v1))).toEqual(['First.']);
    expect(text(store.read())).toEqual(['Second.']);
    expect(decodeVersion(encodeVersion(decodeVersion(v1)))).toEqual(decodeVersion(v1));
  });

  it('creates snapshots and numbers drafts', () => {
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [el('action', 'x')] });
    const one = store.createSnapshot('First pass', { draft: true });
    const two = store.createSnapshot('  ');
    const three = store.createSnapshot('Second pass', { draft: true });
    expect([one.draft, two.draft, three.draft]).toEqual([1, null, 2]);
    expect(two.name).toBe('Untitled snapshot');
    store.renameSnapshot(two.id, 'Tightened cold open');
    expect(store.snapshots().map((s) => s.name)).toEqual([
      'First pass',
      'Tightened cold open',
      'Second pass',
    ]);
    // A snapshot names a version of the script, not of the snapshot list.
    expect(text(store.readAt(one.version))).toEqual(['x']);
    const reopened = LoroDocumentStore.open(store.export());
    expect(reopened.snapshots()).toEqual(store.snapshots());
  });

  it('notifies listeners on every change', () => {
    const store = LoroDocumentStore.create();
    let calls = 0;
    const off = store.onChange(() => calls++);
    store.createSnapshot('a');
    store.setTitlePage([{ key: 'Title', lines: ['Low Tide'] }]);
    off();
    store.createSnapshot('b');
    expect(calls).toBe(2);
    expect(store.read().titlePage).toEqual([{ key: 'Title', lines: ['Low Tide'] }]);
  });
});

describe('sessions', () => {
  /** A store whose edits happen at chosen times (seconds), each reopened as a new session. */
  function storyOf(steps: Array<{ at: number; reopen?: boolean; snapshotOnly?: boolean }>) {
    const a = el('action', '');
    let store = LoroDocumentStore.create(
      { titlePage: [], blocks: [a] },
      { importedFrom: 'Pilot.fountain' },
    );
    let n = 0;
    for (const step of steps) {
      if (step.reopen) store = LoroDocumentStore.open(store.export());
      // Loro stamps commits with the wall clock; set the time of the next one.
      (
        store as unknown as { doc: { setNextCommitTimestamp(t: number): void } }
      ).doc.setNextCommitTimestamp(step.at);
      if (step.snapshotOnly) store.createSnapshot(`s${n++}`);
      else store.replaceBlocks(0, 1, [{ ...a, content: [{ text: `edit ${n++}` }] }]);
    }
    return store;
  }

  it('splits history at long pauses and at each reopening', () => {
    const t = Math.floor(Date.now() / 1000) + 2 * SESSION_GAP_SECONDS;
    const store = storyOf([
      { at: t },
      { at: t + 600 },
      { at: t + 600 + SESSION_GAP_SECONDS + 1 }, // pause: new session
      { at: t + 5000, reopen: true }, // app reopened: new session
      { at: t + 5100 },
    ]);
    const sessions = store.sessions();
    expect(sessions.map((s) => s.label)).toEqual([
      'Imported from Pilot.fountain',
      null,
      null,
      null,
    ]);
    expect(sessions.slice(1).map((s) => [s.start / 1000 - t, s.end / 1000 - t])).toEqual([
      [0, 600],
      [600 + SESSION_GAP_SECONDS + 1, 600 + SESSION_GAP_SECONDS + 1],
      [5000, 5100],
    ]);
    expect(text(store.readAt(sessions[1]!.version))).toEqual(['edit 1']);
    expect(text(store.readAt(sessions[3]!.version))).toEqual(['edit 4']);
    expect(sessions.map((s) => s.current)).toEqual([false, false, false, true]);
  });

  it('makes an import a point of its own, and knows where the script began', () => {
    const a = el('action', 'As imported.');
    const store = LoroDocumentStore.create(
      { titlePage: [], blocks: [a] },
      { importedFrom: 'Pilot.fountain' },
    );
    store.replaceBlocks(0, 1, [{ ...a, content: [{ text: 'Edited at once.' }] }]);
    const sessions = store.sessions();
    expect(sessions.map((s) => s.label)).toEqual(['Imported from Pilot.fountain', null]);
    expect(text(store.readAt(sessions[0]!.version))).toEqual(['As imported.']);
    expect(text(store.readAt(store.origin()))).toEqual(['As imported.']);

    const fresh = LoroDocumentStore.create({ titlePage: [], blocks: [a] });
    fresh.replaceBlocks(0, 1, [{ ...a, content: [{ text: 'Typed.' }] }]);
    expect(fresh.sessions()).toHaveLength(1);
    expect(text(fresh.readAt(fresh.origin()))).toEqual(['As imported.']);
  });

  it('treats a large import as one point, however Loro splits it', () => {
    const script = parseFountain(syntheticScript());
    const store = LoroDocumentStore.create(script, { importedFrom: 'Low Tide.fountain' });
    const first = store.read().blocks.findIndex((b) => b.type === 'action');
    const block = store.read().blocks[first] as ScriptElement;
    store.replaceBlocks(first, first + 1, [{ ...block, content: [{ text: 'Edited.' }] }]);
    const sessions = store.sessions();
    expect(sessions.map((s) => s.label)).toEqual(['Imported from Low Tide.fountain', null]);
    expect(store.readAt(store.origin())).toEqual(withTimeline(script));
    expect(store.readAt(sessions[0]!.version)).toEqual(withTimeline(script));
  });

  it('leaves out sessions that only made snapshots, and snapshots inside a session', () => {
    const t = Math.floor(Date.now() / 1000) + 2 * SESSION_GAP_SECONDS;
    const store = storyOf([
      { at: t },
      { at: t + 60, snapshotOnly: true },
      { at: t + 9000, reopen: true, snapshotOnly: true },
    ]);
    const sessions = store.sessions();
    expect(sessions).toHaveLength(2); // the import and the first edit session
    expect(sessions[1]!.end / 1000 - t).toBe(0); // the snapshot a minute later isn't an edit
    expect(sessions[1]!.current).toBe(false);
  });

  it('gives snapshots the version of the script, however many are made in a row', () => {
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [el('action', 'x')] });
    const one = store.createSnapshot('One');
    const two = store.createSnapshot('Two');
    expect(two.version).toBe(one.version);
    expect(store.sessions()[0]!.version).toBe(one.version);
  });

  it('keeps an earlier version as a snapshot', () => {
    const a = el('action', 'One.');
    const store = LoroDocumentStore.create({ titlePage: [], blocks: [a] });
    const v1 = store.version();
    store.replaceBlocks(0, 1, [{ ...a, content: [{ text: 'Two.' }] }]);
    const kept = store.createSnapshot('Before the rewrite', { version: v1 });
    expect(text(store.readAt(kept.version))).toEqual(['One.']);
  });
});

describe('branches', () => {
  /** Three action lines, A B C. */
  function script() {
    const blocks = [el('action', 'A'), el('action', 'B'), el('action', 'C')];
    return { blocks, store: LoroDocumentStore.create({ titlePage: [], blocks }) };
  }
  const retype = (store: LoroDocumentStore, index: number, words: string) => {
    const block = store.read().blocks[index] as ScriptElement;
    store.replaceBlocks(index, index + 1, [{ ...block, content: [{ text: words }] }]);
  };

  it('starts a branch from now, and the two go on separately', () => {
    const { store: main } = script();
    main.createSnapshot('Before the branch', { draft: true });
    const branch = main.fork();
    expect(branch.read()).toEqual(main.read());
    expect(branch.snapshots()).toEqual(main.snapshots());
    expect(branch.id).toBe(main.id);

    retype(main, 0, 'A on main');
    retype(branch, 2, 'C on the branch');
    expect(text(main.read())).toEqual(['A on main', 'B', 'C']);
    expect(text(branch.read())).toEqual(['A', 'B', 'C on the branch']);
    // Where they parted.
    expect(text(main.readAt(main.commonVersion(branch)))).toEqual(['A', 'B', 'C']);
    expect(text(branch.readAt(branch.commonVersion(main)))).toEqual(['A', 'B', 'C']);
    // Each file reopens as its own line.
    const reopened = LoroDocumentStore.open(branch.export());
    expect(text(reopened.read())).toEqual(['A', 'B', 'C on the branch']);
  });

  it('numbers a draft as asked: the next across branches, never below its own', () => {
    const { store } = script();
    expect(store.createSnapshot('One', { draft: true }).draft).toBe(1);
    // Another branch is at Draft 3 already.
    expect(store.createSnapshot('Four', { draft: 4 }).draft).toBe(4);
    expect(store.createSnapshot('Stale', { draft: 2 }).draft).toBe(5);
    expect(store.createSnapshot('Plain', { draft: false }).draft).toBeNull();
  });

  it('knows which versions of the other line it holds', () => {
    const { store: main } = script();
    const branch = main.fork();
    const parted = main.version();
    retype(main, 0, 'A on main');
    retype(branch, 2, 'C on the branch');
    expect(branch.holds(parted)).toBe(true);
    expect(branch.holds(main.version())).toBe(false);
    expect(main.holds(branch.version())).toBe(false);
    expect(main.holds('not a version')).toBe(false);
    main.bringIn(branch, main.read().blocks);
    expect(main.holds(branch.version())).toBe(true);
  });

  it('starts a branch from an earlier version, with the snapshots it holds', () => {
    const { store: main } = script();
    retype(main, 0, 'A1');
    const first = main.createSnapshot('First');
    retype(main, 0, 'A2');
    const second = main.createSnapshot('Second');
    // Kept later, but of a version before First.
    const early = main.createSnapshot('Early', { version: main.origin() });

    const branch = main.fork(first.version);
    expect(text(branch.read())).toEqual(['A1', 'B', 'C']);
    expect(branch.snapshots().map((s) => s.name)).toEqual(['First', 'Early']);
    expect(branch.snapshots().map((s) => s.id)).not.toContain(second.id);
    expect(branch.contentVersion()).toBe(first.version);
    expect(early.version).toBe(main.origin());
  });

  it('brings a branch in: its history and the content the writer chose', () => {
    const { store: main } = script();
    const branch = main.fork();
    expect(main.holdsAll(branch)).toBe(true);
    retype(main, 0, 'A on main');
    retype(branch, 2, 'C on the branch');
    branch.createSnapshot('Branch idea', { branch: 'alt' });
    expect(main.holdsAll(branch)).toBe(false);

    const before = main.contentVersion();
    const merged = main.read().blocks.map((b, i) => (i === 2 ? branch.read().blocks[2]! : b));
    main.bringIn(branch, merged);
    expect(text(main.read())).toEqual(['A on main', 'B', 'C on the branch']);
    expect(main.holdsAll(branch)).toBe(true);
    // The branch's snapshots come too, marked with their branch.
    expect(main.snapshots().map((s) => [s.name, s.branch])).toEqual([['Branch idea', 'alt']]);

    // The merge's snapshot names the merged content, with both lines' heads.
    const snap = main.createSnapshot('Brought alt into main', {
      merged: { branch: 'alt', version: branch.contentVersion(), before },
    });
    expect(decodeVersion(snap.version)).toHaveLength(2);
    expect(text(main.readAt(snap.version))).toEqual(['A on main', 'B', 'C on the branch']);
    expect(main.snapshots().at(-1)!.merged).toEqual({
      branch: 'alt',
      version: branch.contentVersion(),
      before,
    });

    // Next time, the branch is only compared from where it was brought in.
    retype(branch, 1, 'B later');
    expect(text(main.readAt(main.commonVersion(branch)))).toEqual(['A', 'B', 'C on the branch']);
  });

  it('marks the sessions a merge brought in', () => {
    const { store: main } = script();
    const branch = LoroDocumentStore.open(main.fork().export());
    retype(branch, 2, 'C on the branch');
    const before = main.contentVersion();
    main.bringIn(branch, branch.read().blocks);
    main.createSnapshot('Merged', {
      merged: { branch: 'alt', version: branch.contentVersion(), before },
    });
    const sessions = main.sessions();
    expect(sessions.map((s) => s.broughtFrom)).toEqual([undefined, 'alt']);
  });

  it('keeps one element where both lines added the same one', () => {
    const { store: main, blocks } = script();
    const branch = main.fork();
    const restored = el('action', 'Restored on both sides');
    main.replaceBlocks(3, 3, [restored]);
    branch.replaceBlocks(3, 3, [restored]);
    main.bringIn(branch, [...blocks, restored]);
    expect(text(main.read())).toEqual(['A', 'B', 'C', 'Restored on both sides']);
    expect(new Set(main.read().blocks.map((b) => b.id)).size).toBe(4);
  });

  it('combines a run of snapshots into one, keeping the edits', () => {
    const { store } = script();
    const one = store.createSnapshot('One', { draft: true });
    retype(store, 0, 'A1');
    const two = store.createSnapshot('Two', { draft: true });
    retype(store, 0, 'A2');
    const three = store.createSnapshot('Three');
    const combined = store.combineSnapshots(
      [one, two, three].map((s) => ({ snapshot: s.id, version: s.version, time: s.createdAt })),
      'One to three',
    );
    expect(store.snapshots().map((s) => s.name)).toEqual(['One to three']);
    expect(combined.version).toBe(three.version);
    expect(combined.createdAt).toBe(three.createdAt);
    // The highest draft stays, so draft numbers don't repeat.
    expect(combined.draft).toBe(2);
    expect(store.nextDraft()).toBe(3);
    expect(combined.combined).toEqual([one.version, two.version]);
    // The history is all there.
    expect(text(store.readAt(one.version))).toEqual(['A', 'B', 'C']);
  });
});

describe('speed on a 100-page script', () => {
  it('imports, edits, exports and reads old versions quickly', () => {
    const script = parseFountain(syntheticScript());
    let start = performance.now();
    const store = LoroDocumentStore.create(script);
    const create = performance.now() - start;

    const target = script.blocks.findIndex((b) => b.type === 'action' && b.content.length);
    const block = script.blocks[target] as Extract<ScriptBlock, { content: unknown }>;
    const original = block.content.map((r) => r.text).join('');
    start = performance.now();
    for (let i = 1; i <= 200; i++) {
      store.replaceBlocks(target, target + 1, [
        { ...block, content: [{ text: original + 'x'.repeat(i) }] },
      ]);
    }
    const perKeystroke = (performance.now() - start) / 200;

    start = performance.now();
    const bytes = store.export();
    const exportTime = performance.now() - start;

    start = performance.now();
    store.readAt(store.sessions()[0]!.version);
    const readOld = performance.now() - start;

    console.info(
      `create ${create.toFixed(0)} ms, keystroke ${perKeystroke.toFixed(2)} ms, ` +
        `export ${exportTime.toFixed(1)} ms (${(bytes.length / 1024).toFixed(0)} KB), readAt ${readOld.toFixed(0)} ms`,
    );
    expect(perKeystroke).toBeLessThan(2);
    // Generous: other test files run alongside this one.
    expect(exportTime).toBeLessThan(200);
    expect(readOld).toBeLessThan(300);
  });
});
