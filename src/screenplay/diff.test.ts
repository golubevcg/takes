import { describe, expect, it } from 'vitest';
import { changedSceneCount, diffBlocks, diffScenes, takeScene } from './diff';
import { syntheticScript } from './fixtures/synthetic';
import { parseFountain } from './fountain/parse';
import type { ScriptBlock } from './model';

const el = (id: string, type: ScriptBlock['type'], text: string): ScriptBlock =>
  type === 'comment' ? { id, type, kind: 'note', text } : { id, type, content: [{ text }] };
const H = (id: string, text = `INT. ${id.toUpperCase()} - DAY`) => el(id, 'sceneHeading', text);
const A = (id: string, text = `Action ${id}.`) => el(id, 'action', text);

const plain = (block: ScriptBlock) =>
  block.type === 'comment' ? `#${block.text}` : block.content.map((r) => r.text).join('');
const rows = (a: ScriptBlock[], b: ScriptBlock[]) =>
  diffBlocks(a, b).map(
    (r) => `${r.status === 'same' ? ' ' : r.status === 'onlyA' ? '-' : '+'}${r.block.id}`,
  );

describe('diffBlocks', () => {
  it('marks nothing when the versions are the same', () => {
    const v = [H('s1'), A('a'), A('b')];
    expect(rows(v, v)).toEqual([' s1', ' a', ' b']);
  });

  it('shows an edited element as its old version then its new one', () => {
    const before = [H('s1'), A('a'), A('b')];
    const after = [H('s1'), A('a', 'Changed.'), A('b')];
    expect(rows(before, after)).toEqual([' s1', '-a', '+a', ' b']);
  });

  it('shows added and removed elements in reading order', () => {
    expect(rows([A('a'), A('b'), A('c')], [A('a'), A('x'), A('c'), A('y')])).toEqual([
      ' a',
      '-b',
      '+x',
      ' c',
      '+y',
    ]);
  });

  it('alternates old and new, keeping each speech together', () => {
    const speech = (id: string) => [
      el(`${id}c`, 'character', id.toUpperCase()),
      el(`${id}d`, 'dialogue', 'Hi.'),
    ];
    const before = [H('s1'), A('a'), A('old1'), ...speech('dev'), A('z')];
    const after = [H('s1'), A('a'), A('new1'), ...speech('maya'), A('z')];
    expect(rows(before, after)).toEqual([
      ' s1',
      ' a',
      '-old1',
      '+new1',
      '-devc',
      '-devd',
      '+mayac',
      '+mayad',
      ' z',
    ]);
  });

  it('shows a moved element as removed in one place and added in another', () => {
    expect(rows([A('a'), A('b'), A('c'), A('d')], [A('b'), A('c'), A('a'), A('d')])).toEqual([
      '-a',
      ' b',
      ' c',
      '+a',
      ' d',
    ]);
  });

  it('ignores comments', () => {
    expect(rows([A('a'), el('n', 'comment', 'note')], [A('a')])).toEqual([' a']);
  });

  it("ignores a scene's storyline and timeline title, which don't print", () => {
    const after = [{ ...H('s1'), storyline: 'maya', title: 'Night dive' }, A('a')];
    expect(rows([H('s1'), A('a')], after)).toEqual([' s1', ' a']);
    expect(changedSceneCount([H('s1'), A('a')], after)).toBe(0);
  });
});

describe('diffScenes', () => {
  const before = [A('o'), H('s1'), A('a'), A('b'), H('s2'), A('c'), H('s3'), A('d')];

  it('groups rows into scenes and marks which changed', () => {
    const after = [A('o'), H('s1'), A('a'), A('b', 'Edited.'), H('s2'), A('c'), H('s3'), A('d')];
    const scenes = diffScenes(before, after);
    expect(scenes.map((s) => [s.id, s.status])).toEqual([
      ['', 'same'],
      ['s1', 'changed'],
      ['s2', 'same'],
      ['s3', 'same'],
    ]);
    expect(changedSceneCount(before, after)).toBe(1);
    expect(scenes[1]!.a).toEqual({ start: 1, end: 4 });
  });

  it('keeps an edited heading in its own scene', () => {
    const after = [
      A('o'),
      H('s1'),
      A('a'),
      A('b'),
      H('s2', 'EXT. YARD - NIGHT'),
      A('c'),
      H('s3'),
      A('d'),
    ];
    const scenes = diffScenes(before, after);
    expect(scenes.map((s) => [s.id, s.status])).toEqual([
      ['', 'same'],
      ['s1', 'same'],
      ['s2', 'changed'],
      ['s3', 'same'],
    ]);
    expect(scenes[2]!.rows.map((r) => r.status)).toEqual(['onlyA', 'onlyB', 'same']);
  });

  it('finds added and removed scenes and where they go', () => {
    const after = [A('o'), H('s1'), A('a'), A('b'), H('new'), A('n'), H('s3'), A('d')];
    const scenes = diffScenes(before, after);
    expect(scenes.map((s) => [s.id, s.status])).toEqual([
      ['', 'same'],
      ['s1', 'same'],
      ['s2', 'onlyA'],
      ['new', 'onlyB'],
      ['s3', 'same'],
    ]);
    expect(scenes[2]!.b).toEqual({ start: 4, end: 4 });
    expect(scenes[3]!.a).toEqual({ start: 6, end: 6 });
  });

  it('gives comments to the scene before them', () => {
    const withNote = [H('s1'), A('a'), el('n', 'comment', 'later'), H('s2'), A('c')];
    const scenes = diffScenes(withNote, withNote);
    expect(scenes.map((s) => s.a)).toEqual([
      { start: 0, end: 3 },
      { start: 3, end: 5 },
    ]);
  });
});

describe('takeScene', () => {
  const before = [A('o'), H('s1'), A('a'), A('b'), H('s2'), A('c'), H('s3'), A('d')];
  const take = (now: ScriptBlock[], other: ScriptBlock[], id: string) =>
    takeScene(
      now,
      other,
      diffScenes(now, other).find((s) => s.id === id)!,
      'a',
    );

  it('brings one scene back and leaves the others', () => {
    const now = [
      A('o'),
      H('s1'),
      A('a', 'Rewritten.'),
      H('s2'),
      A('c', 'Also rewritten.'),
      H('s3'),
      A('d'),
    ];
    const result = take(now, before, 's1');
    expect(result.map(plain)).toEqual(
      before.map(plain).map((t, i) => (i === 5 ? 'Also rewritten.' : t)),
    );
  });

  it('puts back a deleted scene where it was, and removes an added one', () => {
    const now = [A('o'), H('s1'), A('a'), A('b'), H('s3'), A('d'), H('x'), A('xx')];
    expect(take(now, before, 's2').map((b) => b.id)).toEqual([
      'o',
      's1',
      'a',
      'b',
      's2',
      'c',
      's3',
      'd',
      'x',
      'xx',
    ]);
    expect(take(now, before, 'x').map((b) => b.id)).toEqual(['o', 's1', 'a', 'b', 's3', 'd']);
  });

  it('copies an element that has since moved to another scene', () => {
    const now = [A('o'), H('s1'), A('a'), H('s2'), A('c'), A('b'), H('s3'), A('d')];
    const result = take(now, before, 's1');
    expect(result.map(plain)).toEqual([
      'Action o.',
      'INT. S1 - DAY',
      'Action a.',
      'Action b.',
      'INT. S2 - DAY',
      'Action c.',
      'Action b.',
      'INT. S3 - DAY',
      'Action d.',
    ]);
    expect(new Set(result.map((b) => b.id)).size).toBe(result.length);
  });

  it('turns any version into any other, one scene at a time', () => {
    const script = parseFountain(syntheticScript(6, 12)).blocks;
    const other = script
      .filter((_, i) => i % 7 !== 3)
      .map((b, i) =>
        i % 11 === 5 && b.type !== 'comment'
          ? { ...b, content: [{ text: `${plain(b)} more` }] }
          : b,
      );
    let now: ScriptBlock[] = other;
    for (let guard = 0; guard < 50; guard++) {
      const changed = diffScenes(now, script).find((s) => s.status !== 'same');
      if (!changed) break;
      now = takeScene(now, script, changed, 'a');
    }
    expect(changedSceneCount(now, script)).toBe(0);
    expect(now.filter((b) => b.type !== 'comment').map(plain)).toEqual(
      script.filter((b) => b.type !== 'comment').map(plain),
    );
  });
});

describe('speed', () => {
  it('compares two 100-page versions quickly', () => {
    const script = parseFountain(syntheticScript()).blocks;
    const edited = script.map((b, i) =>
      i % 50 === 0 && b.type !== 'comment' ? { ...b, content: [{ text: 'x' }] } : b,
    );
    const start = performance.now();
    const count = changedSceneCount(script, edited);
    const time = performance.now() - start;
    console.info(
      `diff of ${script.length} elements: ${time.toFixed(1)} ms, ${count} scenes changed`,
    );
    expect(count).toBeGreaterThan(0);
    expect(time).toBeLessThan(100);
  });
});
