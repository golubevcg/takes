import { describe, expect, it } from 'vitest';
import type { TimelineEntry } from '../editor/scenes';
import type { Storyline } from '../screenplay/model';
import {
  buildTimeline,
  dropBefore,
  formatLength,
  nextStorylineColor,
  pageRange,
  pageScale,
  placeItems,
  placeOf,
  stepBefore,
  storylineName,
  type Timeline,
} from './model';

const maya: Storyline = { id: 'maya', name: 'Maya', description: 'The wreck', color: 'blue' };
const dev: Storyline = { id: 'dev', name: 'Dev', description: 'The inquiry', color: 'orange' };

const scene = (id: string, number: number, heading: string, storyline: string | null = null) =>
  ({ kind: 'scene', id, number, heading, title: null, summary: '', storyline }) as const;

// Act One: s1 (p1–3), card c1, s2 (p3–10); Act Two: s3 (p10–12).
const entries: TimelineEntry[] = [
  { kind: 'act', id: 'one', name: 'Act One' },
  scene('s1', 1, 'EXT. HARBOUR WALL - NIGHT', 'maya'),
  { kind: 'card', id: 'c1', title: 'Night dive', summary: 'Maya dives.', storyline: 'maya' },
  scene('s2', 2, 'INT. OFFICE - DAY', 'dev'),
  { kind: 'act', id: 'two', name: 'Act Two' },
  scene('s3', 3, 'INT. THE ANCHOR - NIGHT', 'gone'),
];
const starts = new Map([
  ['one', 0],
  ['s1', 0],
  ['c1', 2.5],
  ['s2', 2.5],
  ['two', 9],
  ['s3', 9],
]);

function build(storylines: Storyline[] = [maya, dev]): Timeline {
  return buildTimeline(entries, starts, 11, storylines);
}

describe('buildTimeline', () => {
  it('puts scenes and cards in rows by storyline, with lengths in pages', () => {
    const t = build();
    expect(t.rows.map((r) => `${r.letter ?? '-'}:${r.items.map((i) => i.id).join(',')}`)).toEqual([
      'A:s1,c1',
      'B:s2',
      // A storyline that no longer exists counts as none.
      '-:s3',
    ]);
    expect(t.items.map((i) => [i.id, i.start, i.length])).toEqual([
      ['s1', 0, 2.5],
      ['c1', 2.5, 0],
      ['s2', 2.5, 6.5],
      ['s3', 9, 2],
    ]);
    expect(t.items.map((i) => i.label)).toEqual([
      'Harbour wall',
      'Night dive',
      'Office',
      'The anchor',
    ]);
    expect(t.acts.map((a) => [a.name, a.first, a.order])).toEqual([
      ['Act One', 's1', 0],
      ['Act Two', 's3', 3],
    ]);
  });

  it('shows one row for everything when there are no storylines', () => {
    const t = build([]);
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0]!.id).toBeNull();
    expect(t.rows[0]!.items).toHaveLength(4);
  });
});

describe('placing blocks', () => {
  it('places by page, pushing tiny blocks apart, or one column per scene', () => {
    const t = build();
    const byPage = placeItems(t, 'page', 20);
    expect(byPage.get('s1')).toEqual({ x: 0, width: 50 });
    // The card takes no pages: it gets the smallest block, just after s1.
    expect(byPage.get('c1')).toEqual({ x: 52, width: 28 });
    expect(byPage.get('s2')).toEqual({ x: 50, width: 130 });
    const byScene = placeItems(t, 'scene', 20);
    expect([...byScene.values()].map((p) => p.x)).toEqual([0, 140, 280, 420]);
    // The script fits the width, within limits…
    const scale = (end: number, width: number) =>
      pageScale(buildTimeline([], new Map(), end, []), width);
    expect(scale(100, 1000)).toBe(12);
    expect(scale(50, 1000)).toBe(20);
    expect(scale(2, 1000)).toBe(96);
    // …unless a row is crowded: Maya's scene and card share 2.5 pages, 30 px each.
    expect(pageScale(t, 100)).toBeCloseTo((2 * 30) / 2.5);
    expect(pageScale(t, 1000)).toBeCloseTo(1000 / 11);
  });

  it('drops before the block whose middle is to the right, or at the end of the act before', () => {
    const t = build();
    const placed = placeItems(t, 'page', 20);
    // s1 is 0–50, c1 52–80, s2 50–180, s3 180–220; Act Two starts at 180.
    expect(dropBefore(t, 's3', 10, 'page', 20, placed)).toBe('s1');
    expect(dropBefore(t, 's1', 100, 'page', 20, placed)).toBe('s2');
    // Between s2's middle and Act Two's start: the end of Act One.
    expect(dropBefore(t, 's1', 170, 'page', 20, placed)).toBe('two');
    // Past Act Two's start: the start of Act Two.
    expect(dropBefore(t, 's1', 190, 'page', 20, placed)).toBe('s3');
    expect(dropBefore(t, 's1', 500, 'page', 20, placed)).toBeNull();
  });

  it('steps a block past one scene, card or act break with the keyboard', () => {
    const t = build();
    expect(stepBefore(t, 's2', 1)).toBe('s3'); // past Act Two's break: its first scene
    expect(stepBefore(t, 's2', -1)).toBe('c1');
    expect(stepBefore(t, 's1', -1)).toBe('one'); // before Act One: outside any act
    expect(stepBefore(t, 's3', 1)).toBeUndefined();
    expect(stepBefore(t, 'two', 1)).toBeNull();
  });
});

describe('words', () => {
  it('counts pages in eighths and names page ranges', () => {
    expect(formatLength(0)).toBe('1/8 p');
    expect(formatLength(0.37)).toBe('3/8 p');
    expect(formatLength(1)).toBe('1 p');
    expect(formatLength(5)).toBe('5 pp');
    expect(formatLength(2.4)).toBe('2 3/8 pp');
    const t = build();
    expect(pageRange(t.items[0]!)).toBe('Pages 1–3');
    expect(pageRange(t.items[3]!)).toBe('Pages 10–11');
    expect(pageRange({ ...t.items[3]!, start: 9, length: 1 })).toBe('Page 10');
  });

  it('names storylines and gives new ones a colour not used yet', () => {
    expect(storylineName([maya, dev], 'dev')).toBe('B · Dev');
    expect(storylineName([maya, dev], null)).toBe('No storyline');
    expect(nextStorylineColor([maya, dev])).toBe('grey');
    expect(placeOf('INT./EXT. ORTEGA KITCHEN — DAY')).toBe('Ortega kitchen');
    expect(placeOf('')).toBe('');
  });
});
