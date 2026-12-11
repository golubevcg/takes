/**
 * Comparing two versions of a script, scene by scene. Pure: no UI.
 *
 * Elements are matched by their stable ids, not by text: an element with the same
 * id in both versions is the same element, so a moved scene shows as moved and an
 * edited line shows as its old version followed by its new one. Non-printing
 * comments are left out of the comparison.
 */
import { newId, type ScriptBlock, type ScriptElement } from './model';

/** Only in A ("removed" when A is the newer side), only in B, or in both unchanged. */
export type RowStatus = 'same' | 'onlyA' | 'onlyB';

export interface DiffRow {
  block: ScriptElement;
  status: RowStatus;
}

export interface SceneDiff {
  /** The heading's id; '' for the part before the first scene heading. */
  id: string;
  rows: DiffRow[];
  status: 'same' | 'changed' | 'onlyA' | 'onlyB';
  /** Range of this scene in each version's full block list (comments included). */
  a: { start: number; end: number };
  b: { start: number; end: number };
}

/**
 * What a comparison sees of a block: everything printed. A scene's storyline and
 * timeline title don't print, so changing them doesn't show as an edited line.
 */
function key(block: ScriptBlock): string {
  if (block.type === 'comment' || (block.storyline === undefined && block.title === undefined)) {
    return JSON.stringify(block);
  }
  const printed: Partial<ScriptElement> = { ...block };
  delete printed.storyline;
  delete printed.title;
  return JSON.stringify(printed);
}

/** Indices (into `values`) of a longest strictly increasing subsequence. */
export function longestIncreasing(values: readonly number[]): number[] {
  const tails: number[] = []; // index into values of the smallest tail per length
  const previous: number[] = new Array<number>(values.length);
  values.forEach((value, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]!]! < value) lo = mid + 1;
      else hi = mid;
    }
    previous[i] = lo > 0 ? tails[lo - 1]! : -1;
    tails[lo] = i;
  });
  const out: number[] = [];
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]!) out.push(i);
  return out.reverse();
}

interface Indexed {
  block: ScriptElement;
  /** Index in the full block list. */
  index: number;
}

function printing(blocks: readonly ScriptBlock[]): Indexed[] {
  const out: Indexed[] = [];
  blocks.forEach((block, index) => {
    if (block.type !== 'comment') out.push({ block, index });
  });
  return out;
}

interface MergedRow extends DiffRow {
  aIndex: number | null;
  bIndex: number | null;
}

function merge(a: readonly Indexed[], b: readonly Indexed[]): MergedRow[] {
  const bPosition = new Map(b.map((item, j) => [item.block.id, j]));
  // Elements in both versions, in A's order, with their position in B.
  const common: Array<{ i: number; j: number }> = [];
  a.forEach((item, i) => {
    const j = bPosition.get(item.block.id);
    if (j !== undefined) common.push({ i, j });
  });
  // The largest set that kept its order; the others moved.
  const anchors = longestIncreasing(common.map((c) => c.j)).map((k) => common[k]!);

  const rows: MergedRow[] = [];
  const onlyA = (item: Indexed) =>
    rows.push({ block: item.block, status: 'onlyA', aIndex: item.index, bIndex: null });
  const onlyB = (item: Indexed) =>
    rows.push({ block: item.block, status: 'onlyB', aIndex: null, bIndex: item.index });
  /**
   * What lies between two anchors, only in A or only in B. Within the current
   * scene the two sides alternate unit by unit (an element, or a whole speech):
   * the old action, then its replacement, as on a marked-up page. Whole scenes
   * that differ follow, A's then B's, so each keeps its own rows.
   */
  const gap = (fromA: number, toA: number, fromB: number, toB: number) => {
    const sideA = a.slice(fromA, toA);
    const sideB = b.slice(fromB, toB);
    const cutA = firstHeading(sideA);
    const cutB = firstHeading(sideB);
    const unitsA = units(sideA.slice(0, cutA));
    const unitsB = units(sideB.slice(0, cutB));
    for (let k = 0; k < Math.max(unitsA.length, unitsB.length); k++) {
      unitsA[k]?.forEach(onlyA);
      unitsB[k]?.forEach(onlyB);
    }
    sideA.slice(cutA).forEach(onlyA);
    sideB.slice(cutB).forEach(onlyB);
  };

  let i = 0;
  let j = 0;
  for (const anchor of anchors) {
    gap(i, anchor.i, j, anchor.j);
    i = anchor.i;
    j = anchor.j;
    const before = a[i++]!;
    const after = b[j++]!;
    if (key(before.block) === key(after.block)) {
      rows.push({ block: after.block, status: 'same', aIndex: before.index, bIndex: after.index });
    } else {
      onlyA(before);
      onlyB(after);
    }
  }
  gap(i, a.length, j, b.length);
  return rows;
}

function firstHeading(items: readonly Indexed[]): number {
  const k = items.findIndex((item) => item.block.type === 'sceneHeading');
  return k < 0 ? items.length : k;
}

/** Parentheticals and dialogue continue the speech before them. */
function continuesSpeech(block: ScriptElement): boolean {
  return block.type === 'parenthetical' || block.type === 'dialogue';
}

/** Elements grouped so a speech (cue, parentheticals, dialogue) stays together. */
function units(items: readonly Indexed[]): Indexed[][] {
  const out: Indexed[][] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last && continuesSpeech(item.block)) last.push(item);
    else out.push([item]);
  }
  return out;
}

/** Every printing element of both versions, in reading order, marked same / only in A / only in B. */
export function diffBlocks(a: readonly ScriptBlock[], b: readonly ScriptBlock[]): DiffRow[] {
  return merge(printing(a), printing(b)).map(({ block, status }) => ({ block, status }));
}

/**
 * The comparison grouped into scenes, with where each scene sits in both versions.
 * A scene is a heading and what follows it; its id is the heading's id, and the
 * opening before the first heading has the id ''. Comments belong to the scene
 * before them. A scene missing on one side has an empty range there: the point
 * where it would go.
 */
export function diffScenes(a: readonly ScriptBlock[], b: readonly ScriptBlock[]): SceneDiff[] {
  const groups: Array<{ id: string; rows: MergedRow[] }> = [{ id: '', rows: [] }];
  for (const row of merge(printing(a), printing(b))) {
    const current = groups.at(-1)!;
    // A heading starts a scene, unless it is the other version of the heading just shown.
    const otherVersion = current.id === row.block.id && current.rows.length === 1;
    if (row.block.type === 'sceneHeading' && !otherVersion)
      groups.push({ id: row.block.id, rows: [] });
    groups.at(-1)!.rows.push(row);
  }
  if (groups[0]!.rows.length === 0) groups.shift();

  const ranges = (side: 'aIndex' | 'bIndex', length: number) => {
    const first = groups.map((g) => g.rows.find((r) => r[side] !== null)?.[side] ?? null);
    const starts: number[] = new Array<number>(groups.length);
    for (let k = groups.length - 1; k >= 0; k--) {
      starts[k] = k === 0 && first[0] !== null ? 0 : (first[k] ?? starts[k + 1] ?? length);
    }
    return starts.map((start, k) => ({
      start,
      end: first[k] === null ? start : (starts[k + 1] ?? length),
    }));
  };
  const aRanges = ranges('aIndex', a.length);
  const bRanges = ranges('bIndex', b.length);

  return groups.map((group, k) => {
    const statuses = new Set(group.rows.map((r) => r.status));
    const only = statuses.size === 1 ? [...statuses][0]! : null;
    return {
      id: group.id,
      rows: group.rows.map(({ block, status }) => ({ block, status })),
      status: only ?? 'changed',
      a: aRanges[k]!,
      b: bRanges[k]!,
    };
  });
}

/**
 * `target` (side `targetSide` of the comparison) with one scene made as it is in
 * `source` (the other side): the scene's blocks in `source` replace its blocks in
 * `target`. A scene only in `source` is inserted where it was; one only in
 * `target` is removed. Blocks that also stay elsewhere in `target` (moved out of
 * this scene) are copied with new ids, so ids stay unique.
 */
export function takeScene(
  target: readonly ScriptBlock[],
  source: readonly ScriptBlock[],
  scene: SceneDiff,
  targetSide: 'a' | 'b',
): ScriptBlock[] {
  const to = targetSide === 'a' ? scene.a : scene.b;
  const from = targetSide === 'a' ? scene.b : scene.a;
  const kept = [...target.slice(0, to.start), ...target.slice(to.end)];
  const ids = new Set(kept.map((block) => block.id));
  const taken = source
    .slice(from.start, from.end)
    .map((block) => (ids.has(block.id) ? { ...block, id: newId() } : block));
  return [...target.slice(0, to.start), ...taken, ...target.slice(to.end)];
}

/** How many scenes differ between two versions. */
export function changedSceneCount(a: readonly ScriptBlock[], b: readonly ScriptBlock[]): number {
  return diffScenes(a, b).filter((s) => s.status !== 'same').length;
}
