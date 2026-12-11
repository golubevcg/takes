/**
 * Bringing one branch into another, scene by scene. Pure: no UI.
 *
 * Three versions take part: the base (the version both branches share), ours (the
 * branch being merged into) and theirs (the branch coming in). Scenes are matched
 * by their heading's id, so a scene keeps its identity however it was edited or
 * moved; what comes before the first heading is a scene of its own, with the id ''.
 * A scene is everything from its heading to the next one, comments included (its
 * summary, notes, cards and act breaks after it).
 *
 * A scene changed only in theirs (or new there, or moved there) comes in by itself.
 * One changed on both sides, or cut on one side and changed on the other, is the
 * writer's to decide; so is a scene cut in theirs, since nothing is cut silently.
 * A scene changed only in ours, or cut in ours and left alone in theirs, stays as
 * ours has it and isn't listed.
 */
import { longestIncreasing } from './diff';
import { newId, type ScriptBlock } from './model';

/** Why a scene is in the merge. */
export type MergeKind =
  /** Changed only in theirs: taken. */
  | 'theirs'
  /** New in theirs: taken. */
  | 'added'
  /** Moved in theirs, not otherwise changed there: moved. */
  | 'moved'
  /** Changed on both sides. */
  | 'both'
  /** Cut in theirs (whether or not ours changed it). */
  | 'cutTheirs'
  /** Changed in theirs, cut in ours. */
  | 'cutOurs';

export interface MergeScene {
  /** The heading's id; '' for what comes before the first heading. */
  id: string;
  kind: MergeKind;
  /** Decided without asking (theirs, added, moved). */
  auto: boolean;
  /** The scene in each version; null where it isn't. */
  base: ScriptBlock[] | null;
  ours: ScriptBlock[] | null;
  theirs: ScriptBlock[] | null;
  /** Its number among the scenes of ours, or of theirs when ours hasn't got it; null for ''. */
  number: number | null;
  /** Ours changed it too (for a scene cut in theirs). */
  changedInOurs: boolean;
}

export type MergeChoice =
  | { take: 'ours' }
  | { take: 'theirs' }
  /** Combined by hand: these blocks (none at all cuts the scene). */
  | { take: 'combined'; blocks: ScriptBlock[] };

export interface MergePlan {
  /** The scenes that differ, in the order they will have. */
  scenes: MergeScene[];
  base: readonly ScriptBlock[];
  ours: readonly ScriptBlock[];
  theirs: readonly ScriptBlock[];
}

interface Slice {
  id: string;
  blocks: ScriptBlock[];
}

/** The scenes of a version, the opening ('') first and always there (perhaps empty). */
function scenesOf(blocks: readonly ScriptBlock[]): Slice[] {
  const slices: Slice[] = [{ id: '', blocks: [] }];
  for (const block of blocks) {
    if (block.type === 'sceneHeading') slices.push({ id: block.id, blocks: [] });
    slices.at(-1)!.blocks.push(block);
  }
  return slices;
}

/** A block as data, whatever order its fields were written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const fields = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`);
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(value);
}

function same(a: readonly ScriptBlock[], b: readonly ScriptBlock[]): boolean {
  return a.length === b.length && canonical(a) === canonical(b);
}

/** Scenes whose place among the others changed between `from` and `to` (both orders of ids). */
function movedScenes(from: readonly string[], to: readonly string[]): Set<string> {
  const position = new Map(from.map((id, i) => [id, i]));
  const common = to.filter((id) => position.has(id));
  const kept = new Set(
    longestIncreasing(common.map((id) => position.get(id)!)).map((k) => common[k]!),
  );
  return new Set(common.filter((id) => !kept.has(id)));
}

/** Where each version's scenes are, by id, and the numbers of ours and theirs. */
function index(blocks: readonly ScriptBlock[]) {
  const slices = scenesOf(blocks);
  const byId = new Map(slices.map((s) => [s.id, s.blocks]));
  const numbers = new Map(slices.slice(1).map((s, k) => [s.id, k + 1]));
  return { slices, byId, ids: slices.map((s) => s.id), numbers };
}

/** The scenes that differ between the three versions, and how each will be decided. */
export function planMerge(
  base: readonly ScriptBlock[],
  ours: readonly ScriptBlock[],
  theirs: readonly ScriptBlock[],
): MergePlan {
  const b = index(base);
  const o = index(ours);
  const t = index(theirs);
  const movedInTheirs = movedScenes(b.ids, t.ids);
  const movedInOurs = movedScenes(b.ids, o.ids);

  const scenes: MergeScene[] = [];
  for (const id of new Set([...o.ids, ...t.ids, ...b.ids])) {
    const inBase = b.byId.get(id) ?? null;
    const inOurs = o.byId.get(id) ?? null;
    const inTheirs = t.byId.get(id) ?? null;
    let kind: MergeKind | null = null;
    if (!inBase) {
      if (inOurs && inTheirs) kind = same(inOurs, inTheirs) ? null : 'both';
      else if (inTheirs) kind = 'added';
    } else if (inOurs && inTheirs) {
      if (same(inTheirs, inBase) || same(inOurs, inTheirs)) {
        kind = movedInTheirs.has(id) && !movedInOurs.has(id) ? 'moved' : null;
      } else {
        kind = same(inOurs, inBase) ? 'theirs' : 'both';
      }
    } else if (inTheirs) {
      kind = same(inTheirs, inBase) ? null : 'cutOurs';
    } else if (inOurs) {
      kind = 'cutTheirs';
    }
    if (!kind) continue;
    scenes.push({
      id,
      kind,
      auto: kind === 'theirs' || kind === 'added' || kind === 'moved',
      base: inBase,
      ours: inOurs,
      theirs: inTheirs,
      number: id === '' ? null : (o.numbers.get(id) ?? t.numbers.get(id) ?? null),
      changedInOurs: !!inBase && !!inOurs && !same(inOurs, inBase),
    });
  }

  // Listed in the order the scenes will have, cut ones where they are now.
  const plan: MergePlan = { scenes, base, ours, theirs };
  const keepAll = new Map<string, MergeChoice>(
    scenes.map((s) => [s.id, { take: s.ours ? 'ours' : 'theirs' }]),
  );
  const order = new Map(sceneOrder(plan, keepAll).map((id, k) => [id, k]));
  scenes.sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  return plan;
}

/** What a scene becomes without asking: theirs for an automatic one, else nothing yet. */
export function defaultChoice(scene: MergeScene): MergeChoice | null {
  if (!scene.auto) return null;
  return scene.kind === 'moved' ? { take: 'ours' } : { take: 'theirs' };
}

/** A scene's blocks after the choice; null when it is cut. */
function chosen(scene: MergeScene, choice: MergeChoice | undefined): ScriptBlock[] | null {
  const pick = choice ?? defaultChoice(scene) ?? { take: 'ours' };
  if (pick.take === 'combined') return pick.blocks.length ? pick.blocks : null;
  return pick.take === 'ours' ? scene.ours : scene.theirs;
}

/**
 * The order of the merged scenes, by id: ours, with the scenes theirs moved (and ours
 * didn't) and the ones coming in from theirs placed after the scene before them there.
 */
function sceneOrder(plan: MergePlan, choices: ReadonlyMap<string, MergeChoice>): string[] {
  const o = index(plan.ours);
  const t = index(plan.theirs);
  const b = index(plan.base);
  const listed = new Map(plan.scenes.map((s) => [s.id, s]));
  const inOurs = new Set(o.ids);
  const movedInOurs = movedScenes(b.ids, o.ids);
  const relocate = new Set(
    [...movedScenes(b.ids, t.ids)].filter((id) => inOurs.has(id) && !movedInOurs.has(id)),
  );
  const comesIn = (id: string) => {
    const scene = listed.get(id);
    return !inOurs.has(id) && !!scene && chosen(scene, choices.get(id)) !== null;
  };

  const order = o.ids.filter((id) => !relocate.has(id));
  let after = ''; // the opening is first everywhere
  for (const id of t.ids) {
    if (id === '') continue;
    if (relocate.has(id) || comesIn(id)) {
      order.splice(order.indexOf(after) + 1, 0, id);
      after = id;
    } else if (order.includes(id)) {
      after = id;
    }
  }
  return order;
}

/** The merged script: every scene as chosen (automatic ones as planned), ids kept unique. */
export function applyMerge(
  plan: MergePlan,
  choices: ReadonlyMap<string, MergeChoice>,
): ScriptBlock[] {
  const o = index(plan.ours);
  const listed = new Map(plan.scenes.map((s) => [s.id, s]));
  const blocks: ScriptBlock[] = [];
  for (const id of sceneOrder(plan, choices)) {
    const scene = listed.get(id);
    const content = scene ? chosen(scene, choices.get(id)) : (o.byId.get(id) ?? null);
    if (content) blocks.push(...content);
  }
  // A block can be in two scenes now (moved between them on one side): the first keeps its id.
  const seen = new Set<string>();
  return blocks.map((block) => {
    if (!seen.has(block.id)) {
      seen.add(block.id);
      return block;
    }
    const copy = { ...block, id: newId() };
    seen.add(copy.id);
    return copy;
  });
}

/** How many scenes are decided: automatic ones, and those with a choice. */
export function decidedCount(plan: MergePlan, choices: ReadonlyMap<string, MergeChoice>): number {
  return plan.scenes.filter((s) => s.auto || choices.has(s.id)).length;
}
