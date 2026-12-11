/**
 * The story timeline as plain data: rows per
 * storyline, blocks placed by page or by scene, act markers, and where a dragged
 * block lands. Pure: no DOM, no React. What it reads comes from the script itself
 * (editor/scenes.ts) and the script's storylines.
 */
import type { TimelineEntry } from '../editor/scenes';
import { parseHeading } from '../screenplay/autocomplete';
import { STORYLINE_COLORS, type Storyline, type StorylineColor } from '../screenplay/model';

export type TimelineMode = 'page' | 'scene';

export interface TimelineItem {
  id: string;
  /** A written scene, or a card: planned on the timeline, not in the script yet. */
  kind: 'scene' | 'card';
  /** The scene number; null for cards. */
  number: number | null;
  heading: string;
  /** The title set on the timeline, if any. */
  title: string | null;
  /** What the block shows: its title, else the place in its heading. */
  label: string;
  summary: string;
  /** Its storyline, or null (none, or one that was deleted). */
  storyline: string | null;
  /** Position among all scenes and cards, 0-based. */
  order: number;
  /** Where it starts and how long it is, in pages (cards take no pages). */
  start: number;
  length: number;
}

export interface TimelineAct {
  id: string;
  name: string;
  /** The first scene or card in the act; null for an act with nothing in it yet. */
  first: string | null;
  /** Where it starts, in pages. */
  start: number;
  /** The order of its first scene or card (the number of scenes and cards before it). */
  order: number;
}

export interface TimelineRow {
  /** The storyline's id; null for the row of scenes with no storyline. */
  id: string | null;
  storyline: Storyline | null;
  /** "A", "B"…; null for no storyline. */
  letter: string | null;
  items: TimelineItem[];
}

export interface Timeline {
  /** Every scene and card, in script order. */
  items: TimelineItem[];
  acts: TimelineAct[];
  rows: TimelineRow[];
  /** Acts, scenes and cards in script order: what keyboard moves step over. */
  sequence: Array<{ kind: 'act' | 'item'; id: string }>;
  /** Where the script ends, in pages. */
  end: number;
}

/** "A" … "Z", then "27", "28"… */
export function storylineLetter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/** "A · Maya". */
export function storylineName(storylines: readonly Storyline[], id: string | null): string {
  const index = storylines.findIndex((s) => s.id === id);
  if (index < 0) return 'No storyline';
  return `${storylineLetter(index)} · ${storylines[index]!.name || 'Untitled'}`;
}

/** The first colour no storyline has yet (they repeat after eight). */
export function nextStorylineColor(storylines: readonly Storyline[]): StorylineColor {
  const used = new Set(storylines.map((s) => s.color));
  return (
    STORYLINE_COLORS.find((c) => !used.has(c)) ??
    STORYLINE_COLORS[storylines.length % STORYLINE_COLORS.length]!
  );
}

/** A heading's place, as a block label: "EXT. HARBOUR WALL - NIGHT" → "Harbour wall". */
export function placeOf(heading: string): string {
  const { location } = parseHeading(heading.trim());
  const text = location.trim();
  if (!text) return '';
  const lower = text.toLocaleLowerCase();
  return lower.charAt(0).toLocaleUpperCase() + lower.slice(1);
}

export function buildTimeline(
  entries: readonly TimelineEntry[],
  starts: ReadonlyMap<string, number>,
  end: number,
  storylines: readonly Storyline[],
): Timeline {
  const known = new Set(storylines.map((s) => s.id));
  const items: TimelineItem[] = [];
  const acts: TimelineAct[] = [];
  const sequence: Timeline['sequence'] = [];
  for (const entry of entries) {
    if (entry.kind === 'act') {
      acts.push({
        id: entry.id,
        name: entry.name,
        first: null,
        start: starts.get(entry.id) ?? end,
        order: items.length,
      });
      sequence.push({ kind: 'act', id: entry.id });
      continue;
    }
    const act = acts.at(-1);
    if (act && act.first === null) act.first = entry.id;
    const scene = entry.kind === 'scene' ? entry : null;
    const heading = scene?.heading ?? '';
    items.push({
      id: entry.id,
      kind: entry.kind,
      number: scene?.number ?? null,
      heading,
      title: entry.title,
      label:
        entry.title ||
        placeOf(heading) ||
        (scene ? `Scene ${scene.number}` : entry.summary || 'New card'),
      summary: entry.summary,
      storyline: entry.storyline && known.has(entry.storyline) ? entry.storyline : null,
      order: items.length,
      start: starts.get(entry.id) ?? end,
      length: 0,
    });
    sequence.push({ kind: 'item', id: entry.id });
  }
  // A scene runs until the next scene starts; cards take no room.
  let next = end;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === 'scene') {
      item.length = Math.max(0, next - item.start);
      next = item.start;
    } else {
      item.start = Math.min(item.start, next);
    }
  }

  const rows: TimelineRow[] = storylines.map((s, i) => ({
    id: s.id,
    storyline: s,
    letter: storylineLetter(i),
    items: items.filter((it) => it.storyline === s.id),
  }));
  const loose = items.filter((it) => it.storyline === null);
  if (loose.length || rows.length === 0) {
    rows.push({ id: null, storyline: null, letter: null, items: loose });
  }
  return { items, acts, rows, sequence, end };
}

// ---- Placing blocks ----------------------------------------------------------------

/** Sizes of the two views, in CSS pixels. */
export const LAYOUT = {
  /** By page: the narrowest block, so a one-line scene can still be clicked. */
  minBlock: 28,
  /** By page: between blocks pushed apart in a row. */
  blockGap: 2,
  minPerPage: 12,
  maxPerPage: 96,
  /** By page: how far the scale grows so crowded rows keep blocks near their pages. */
  crowdedPerPage: 40,
  /** By scene: one column per scene or card. */
  column: 140,
  card: 130,
} as const;

/**
 * By page: pixels per page. The script fits `width` unless a row is so crowded that
 * its smallest blocks would be pushed far from their pages; then wider (it scrolls).
 */
export function pageScale(timeline: Timeline, width: number): number {
  const fit = width / Math.max(timeline.end, 1);
  let crowded = 0;
  for (const { items } of timeline.rows) {
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last || items.length < 2) continue;
    const span = last.start + last.length - first.start;
    if (span > 0) {
      crowded = Math.max(crowded, (items.length * (LAYOUT.minBlock + LAYOUT.blockGap)) / span);
    }
  }
  const wanted = Math.max(fit, Math.min(crowded, LAYOUT.crowdedPerPage));
  return Math.min(LAYOUT.maxPerPage, Math.max(LAYOUT.minPerPage, wanted));
}

export interface Placed {
  x: number;
  width: number;
}

/**
 * Where each block goes. By page: at its page position, as long as its pages, but
 * never narrower than a click target, and pushed right of the block before it in its
 * row. By scene: one equal column per scene or card, in script order.
 */
export function placeItems(
  timeline: Timeline,
  mode: TimelineMode,
  scale: number,
): Map<string, Placed> {
  const placed = new Map<string, Placed>();
  if (mode === 'scene') {
    for (const item of timeline.items) {
      placed.set(item.id, { x: item.order * LAYOUT.column, width: LAYOUT.card });
    }
    return placed;
  }
  for (const row of timeline.rows) {
    let right = -Infinity;
    for (const item of row.items) {
      const x = Math.max(item.start * scale, right + LAYOUT.blockGap);
      const width = Math.max(LAYOUT.minBlock, item.length * scale);
      placed.set(item.id, { x, width });
      right = x + width;
    }
  }
  return placed;
}

/** Where an act begins on the lane. */
export function actX(act: TimelineAct, mode: TimelineMode, scale: number): number {
  return mode === 'scene' ? act.order * LAYOUT.column : act.start * scale;
}

/** How wide the lanes are. */
export function laneWidth(
  timeline: Timeline,
  mode: TimelineMode,
  placed: ReadonlyMap<string, Placed>,
  scale: number,
): number {
  if (mode === 'scene') return Math.max(1, timeline.items.length) * LAYOUT.column;
  let right = Math.max(1, timeline.end) * scale;
  for (const p of placed.values()) right = Math.max(right, p.x + p.width);
  return right;
}

/**
 * Where a block dropped at `x` goes: before which scene, card or act break (null for
 * the end). Before the middle of a block puts it before that block; just left of an
 * act's start puts it at the end of the act before.
 */
export function dropBefore(
  timeline: Timeline,
  dragged: string | null,
  x: number,
  mode: TimelineMode,
  scale: number,
  placed: ReadonlyMap<string, Placed>,
): string | null {
  const others = timeline.items.filter((it) => it.id !== dragged);
  const centre = (it: TimelineItem) => {
    const p = placed.get(it.id)!;
    return p.x + p.width / 2;
  };
  const target = others.find((it) => centre(it) > x);
  if (!target) return null;
  // Is the target the first thing in an act (once the dragged block is taken out)?
  const order = timeline.sequence.filter((s) => s.id !== dragged);
  const at = order.findIndex((s) => s.id === target.id);
  const before = order[at - 1];
  if (before?.kind === 'act') {
    const act = timeline.acts.find((a) => a.id === before.id)!;
    const edge = mode === 'scene' ? placed.get(target.id)!.x : act.start * scale;
    if (x < edge) return act.id;
  }
  return target.id;
}

/**
 * Alt+Left/Right: one step earlier or later, past a scene, a card or an act break.
 * Returns what to move it before (null: the end), or undefined when it can't move.
 */
export function stepBefore(
  timeline: Timeline,
  id: string,
  direction: -1 | 1,
): string | null | undefined {
  const seq = timeline.sequence;
  const i = seq.findIndex((s) => s.id === id);
  if (i < 0) return undefined;
  if (direction === -1) return i > 0 ? seq[i - 1]!.id : undefined;
  if (i >= seq.length - 1) return undefined;
  return seq[i + 2]?.id ?? null;
}

/** What follows `id` in the script (for a new card after it), or null at the end. */
export function after(timeline: Timeline, id: string | null): string | null {
  if (id === null) return null;
  const i = timeline.sequence.findIndex((s) => s.id === id);
  return i < 0 ? null : (timeline.sequence[i + 1]?.id ?? null);
}

// ---- Words -----------------------------------------------------------------------

/** A length in pages, in eighths as writers count them: "3/8 p", "1 p", "2 3/8 pp". */
export function formatLength(pages: number): string {
  const eighths = Math.max(1, Math.round(pages * 8));
  const whole = Math.floor(eighths / 8);
  const rest = eighths % 8;
  if (whole === 0) return `${rest}/8 p`;
  const unit = whole === 1 && rest === 0 ? 'p' : 'pp';
  return rest ? `${whole} ${rest}/8 ${unit}` : `${whole} ${unit}`;
}

/** "Page 4" or "Pages 22–27": the printed pages a scene is on. */
export function pageRange(item: TimelineItem): string {
  const first = Math.floor(item.start) + 1;
  // A scene ending exactly at a page's top doesn't print on that page.
  const last = Math.max(first, Math.ceil(item.start + item.length - 1e-6));
  return first === last ? `Page ${first}` : `Pages ${first}–${last}`;
}
