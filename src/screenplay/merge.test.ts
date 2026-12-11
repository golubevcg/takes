import { describe, expect, it } from 'vitest';
import { applyMerge, decidedCount, defaultChoice, planMerge, type MergeChoice } from './merge';
import type { ScriptBlock, ScriptElement } from './model';

/** A scene: a heading with id `id`, then action lines with ids `id.1`, `id.2`… */
function scene(id: string, ...lines: string[]): ScriptElement[] {
  return [
    { id, type: 'sceneHeading', content: [{ text: `INT. ${id.toUpperCase()} - DAY` }] },
    ...lines.map((line, k): ScriptElement => ({
      id: `${id}.${k + 1}`,
      type: 'action',
      content: [{ text: line }],
    })),
  ];
}

/** The script as "heading: lines" per scene, for reading results. */
function outline(blocks: readonly ScriptBlock[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    const text = b.type === 'comment' ? `#${b.text}` : b.content.map((r) => r.text).join('');
    if (b.type === 'sceneHeading') out.push(b.id);
    else out[out.length - 1] += ` ${text}`;
  }
  return out;
}

const BASE = [...scene('a', 'A'), ...scene('b', 'B'), ...scene('c', 'C'), ...scene('d', 'D')];

/** BASE with scene `id` rewritten as `lines`. */
function rewrite(blocks: readonly ScriptBlock[], id: string, ...lines: string[]): ScriptBlock[] {
  const start = blocks.findIndex((b) => b.id === id);
  let end = start + 1;
  while (end < blocks.length && blocks[end]!.type !== 'sceneHeading') end++;
  return [...blocks.slice(0, start), ...scene(id, ...lines), ...blocks.slice(end)];
}

function without(blocks: readonly ScriptBlock[], id: string): ScriptBlock[] {
  const start = blocks.findIndex((b) => b.id === id);
  let end = start + 1;
  while (end < blocks.length && blocks[end]!.type !== 'sceneHeading') end++;
  return [...blocks.slice(0, start), ...blocks.slice(end)];
}

const choose = (entries: Array<[string, MergeChoice]>) => new Map(entries);

describe('planMerge', () => {
  it('brings in scenes changed only in the branch, and keeps ours', () => {
    const ours = rewrite(BASE, 'a', 'A on main');
    const theirs = rewrite(BASE, 'c', 'C on the branch');
    const plan = planMerge(BASE, ours, theirs);
    expect(plan.scenes.map((s) => [s.id, s.kind, s.auto])).toEqual([['c', 'theirs', true]]);
    expect(decidedCount(plan, new Map())).toBe(1);
    expect(outline(applyMerge(plan, new Map()))).toEqual([
      'a A on main',
      'b B',
      'c C on the branch',
      'd D',
    ]);
  });

  it('asks about scenes changed on both sides', () => {
    const ours = rewrite(BASE, 'b', 'B on main');
    const theirs = rewrite(BASE, 'b', 'B on the branch');
    const plan = planMerge(BASE, ours, theirs);
    expect(plan.scenes.map((s) => [s.id, s.kind, s.auto, s.number])).toEqual([
      ['b', 'both', false, 2],
    ]);
    expect(defaultChoice(plan.scenes[0]!)).toBeNull();
    expect(decidedCount(plan, new Map())).toBe(0);

    const take = (choice: MergeChoice) => outline(applyMerge(plan, choose([['b', choice]])));
    expect(take({ take: 'ours' })[1]).toBe('b B on main');
    expect(take({ take: 'theirs' })[1]).toBe('b B on the branch');
    const combined = scene('b', 'B on main', 'and on the branch');
    expect(take({ take: 'combined', blocks: combined })[1]).toBe('b B on main and on the branch');
  });

  it('leaves out scenes both sides changed the same way', () => {
    const both = rewrite(BASE, 'b', 'B everywhere');
    expect(planMerge(BASE, both, both).scenes).toEqual([]);
  });

  it('never cuts a scene silently', () => {
    const theirs = without(BASE, 'c');
    const plan = planMerge(BASE, BASE, theirs);
    expect(plan.scenes.map((s) => [s.id, s.kind, s.auto, s.changedInOurs])).toEqual([
      ['c', 'cutTheirs', false, false],
    ]);
    expect(outline(applyMerge(plan, choose([['c', { take: 'theirs' }]])))).toEqual([
      'a A',
      'b B',
      'd D',
    ]);
    expect(outline(applyMerge(plan, choose([['c', { take: 'ours' }]])))).toHaveLength(4);

    // Cut in the branch after main rewrote it: still the writer's call.
    const ours = rewrite(BASE, 'c', 'C on main');
    expect(planMerge(BASE, ours, theirs).scenes[0]!.changedInOurs).toBe(true);
  });

  it('asks about a scene cut here but changed in the branch, and puts it back in place', () => {
    const ours = without(BASE, 'c');
    const theirs = rewrite(BASE, 'c', 'C on the branch');
    const plan = planMerge(BASE, ours, theirs);
    expect(plan.scenes.map((s) => [s.id, s.kind, s.number])).toEqual([['c', 'cutOurs', 3]]);
    expect(outline(applyMerge(plan, choose([['c', { take: 'theirs' }]])))).toEqual([
      'a A',
      'b B',
      'c C on the branch',
      'd D',
    ]);
    expect(outline(applyMerge(plan, choose([['c', { take: 'ours' }]])))).toEqual([
      'a A',
      'b B',
      'd D',
    ]);
    // Cut here and left alone in the branch: stays cut, without asking.
    expect(planMerge(BASE, ours, BASE).scenes).toEqual([]);
  });

  it('brings in new scenes after the scene before them in the branch', () => {
    const theirs = [
      ...scene('a', 'A'),
      ...scene('n1', 'New'),
      ...scene('n2', 'Newer'),
      ...BASE.slice(2),
    ];
    const ours = [...BASE, ...scene('m', 'Main only')];
    const plan = planMerge(BASE, ours, theirs);
    expect(plan.scenes.map((s) => [s.id, s.kind, s.number])).toEqual([
      ['n1', 'added', 2],
      ['n2', 'added', 3],
    ]);
    expect(outline(applyMerge(plan, new Map())).map((l) => l.split(' ')[0])).toEqual([
      'a',
      'n1',
      'n2',
      'b',
      'c',
      'd',
      'm',
    ]);
    // Keep main: the new scene stays out.
    const kept = applyMerge(plan, choose([['n1', { take: 'ours' }]]));
    expect(outline(kept).map((l) => l.split(' ')[0])).toEqual(['a', 'n2', 'b', 'c', 'd', 'm']);
  });

  it("follows the branch's moves, unless main moved the same scene", () => {
    // The branch moves d to the front; main edits d.
    const moved = [...scene('d', 'D'), ...BASE.slice(0, 6)];
    const ours = rewrite(BASE, 'd', 'D on main');
    const plan = planMerge(BASE, ours, moved);
    expect(plan.scenes.map((s) => [s.id, s.kind, s.auto])).toEqual([['d', 'moved', true]]);
    expect(outline(applyMerge(plan, new Map()))).toEqual(['d D on main', 'a A', 'b B', 'c C']);

    // Main moved d somewhere else: main's order stays.
    const oursMoved = [...BASE.slice(0, 2), ...scene('d', 'D'), ...BASE.slice(2, 6)];
    expect(planMerge(BASE, oursMoved, moved).scenes).toEqual([]);
  });

  it('merges what comes before the first scene like a scene', () => {
    const titled = (text: string): ScriptBlock[] => [
      { id: 'open', type: 'action', content: [{ text }] },
      ...BASE,
    ];
    const plan = planMerge(titled('FADE IN:'), titled('FADE IN:'), titled('BLACK.'));
    expect(plan.scenes.map((s) => [s.id, s.kind, s.number])).toEqual([['', 'theirs', null]]);
    expect(applyMerge(plan, new Map())[0]).toMatchObject({ content: [{ text: 'BLACK.' }] });
  });

  it('keeps scene notes and cards with their scene', () => {
    const theirs: ScriptBlock[] = [
      ...BASE.slice(0, 2),
      { id: 'card', type: 'comment', kind: 'card', text: 'Night dive' },
      ...BASE.slice(2),
    ];
    const plan = planMerge(BASE, BASE, theirs);
    expect(plan.scenes.map((s) => [s.id, s.kind])).toEqual([['a', 'theirs']]);
    expect(outline(applyMerge(plan, new Map()))[0]).toBe('a A #Night dive');
  });

  it("doesn't mistake the same block, written in another order, for a change", () => {
    const reordered = BASE.map((b) => ({ content: b.content, type: b.type, id: b.id }));
    expect(planMerge(BASE, reordered, BASE).scenes).toEqual([]);
  });

  it('keeps ids unique when a line ends up in two scenes', () => {
    // Main moved line b.1 into scene c; the branch rewrote scene b around it.
    const line = BASE.find((x) => x.id === 'b.1')!;
    const ours = [
      ...without(BASE, 'b').slice(0, 2),
      ...scene('b'),
      ...BASE.slice(4, 6),
      line,
      ...BASE.slice(6),
    ];
    const theirs = rewrite(BASE, 'b', 'B', 'More B');
    const plan = planMerge(BASE, ours, theirs);
    const merged = applyMerge(plan, choose([['b', { take: 'theirs' }]]));
    expect(new Set(merged.map((x) => x.id)).size).toBe(merged.length);
    expect(outline(merged)).toEqual(['a A', 'b B More B', 'c C B', 'd D']);
  });
});
