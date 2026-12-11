import { describe, expect, it } from 'vitest';
import {
  addBranch,
  deleteBranch,
  deletedBranches,
  addNode,
  branchNameProblem,
  canMoveNode,
  findNode,
  moveNode,
  newBranchFile,
  renameBranch,
  restoreBranch,
  newDocumentFile,
  newScriptManifest,
  newSeriesManifest,
  nextEpisodeNumber,
  nodeLabel,
  parseManifest,
  pathTo,
  renameNode,
  restoreNode,
  serializeManifest,
  slugify,
  trashNode,
  usedFiles,
  type BranchEntry,
  type Manifest,
} from './manifest';

function series(): Manifest {
  return newSeriesManifest('Low Tide', 'episodes/101-pilot.takes');
}

const season = (m: Manifest) => m.items[0]!;

describe('project manifest', () => {
  it('starts a series with Season 1, its pilot, and the standard notes', () => {
    const m = series();
    expect(m.kind).toBe('series');
    expect(m.items.map((n) => n.title)).toEqual([
      'Season 1',
      'Series bible',
      'Characters',
      'Locations',
      'Research',
    ]);
    expect(season(m).children!.map(nodeLabel)).toEqual(['101 · Pilot']);
    expect(m.items.filter((n) => n.kind === 'note').map((n) => n.file)).toEqual([
      'notes/series-bible.takes',
      'notes/characters.takes',
      'notes/locations.takes',
      'notes/research.takes',
    ]);
  });

  it('starts a single script with the script and its notes, no series bible', () => {
    const m = newScriptManifest('Low Tide', 'episodes/script.takes');
    expect(m.kind).toBe('script');
    expect(m.items.map((n) => `${n.kind}:${n.title}`)).toEqual([
      'episode:Low Tide',
      'note:Characters',
      'note:Locations',
      'note:Research',
    ]);
  });

  it('round-trips through takes.json and refuses damaged or newer files', () => {
    const m = series();
    expect(parseManifest(serializeManifest(m))).toEqual(m);
    expect(() => parseManifest('{')).toThrow(/damaged/);
    expect(() => parseManifest(JSON.stringify({ ...m, format: 99 }))).toThrow(/newer version/);
    const escaping = { ...m, items: [{ ...m.items[1]!, file: '../../secret.takes' }] };
    expect(() => parseManifest(JSON.stringify(escaping))).toThrow(/damaged/);
  });

  it('numbers new episodes after the last one in their season', () => {
    let m = series();
    expect(nextEpisodeNumber(m, season(m).id)).toBe('102');
    const s2 = { id: 's2', kind: 'season' as const, title: 'Season 2', children: [] };
    m = addNode(m, null, s2, 1);
    expect(nextEpisodeNumber(m, 's2')).toBe('201');
  });

  it('renames, and a single script carries its script name', () => {
    let m = series();
    const pilot = season(m).children![0]!;
    m = renameNode(m, pilot.id, 'Undertow', '102');
    expect(nodeLabel(findNode(m, pilot.id)!)).toBe('102 · Undertow');
    expect(renameNode(m, pilot.id, '   ')).toBe(m);

    let script = newScriptManifest('Untitled', 'episodes/script.takes');
    script = renameNode(script, script.items[0]!.id, 'Harbour');
    expect(script.title).toBe('Harbour');
  });

  it('moves items to the bin and puts them back where they were', () => {
    let m = series();
    const pilot = season(m).children![0]!;
    const bible = m.items[1]!;
    m = trashNode(m, pilot.id);
    m = trashNode(m, bible.id);
    expect(findNode(m, pilot.id)).toBeNull();
    expect(m.trash.map((t) => t.node.title)).toEqual(['Pilot', 'Series bible']);
    m = restoreNode(m, bible.id);
    m = restoreNode(m, pilot.id);
    expect(m.items[1]!.id).toBe(bible.id);
    expect(pathTo(m, pilot.id).map((n) => n.title)).toEqual(['Season 1', 'Pilot']);
    expect(m.trash).toEqual([]);
  });

  it('moves items, but not a folder into itself', () => {
    let m = series();
    const folder = { id: 'f', kind: 'folder' as const, title: 'Ideas', children: [] };
    m = addNode(m, null, folder);
    const pilot = season(m).children![0]!;
    m = moveNode(m, pilot.id, 'f', 0);
    expect(pathTo(m, pilot.id).map((n) => n.title)).toEqual(['Ideas', 'Pilot']);
    m = moveNode(m, season(m).id, season(m).id, 0);
    expect(m.items[0]!.title).toBe('Season 1');
  });

  it('keeps seasons at the top, and only folders and seasons hold things', () => {
    let m = series();
    m = addNode(m, null, { id: 'f', kind: 'folder', title: 'Ideas', children: [] });
    m = addNode(m, 'f', { id: 'g', kind: 'folder', title: 'Older', children: [] });
    const s1 = season(m).id;
    const pilot = season(m).children![0]!.id;
    const bible = m.items.find((n) => n.role === 'bible')!.id;
    expect(canMoveNode(m, s1, 'f')).toBe(false);
    expect(canMoveNode(m, s1, null)).toBe(true);
    expect(canMoveNode(m, 'f', 'g')).toBe(false); // into its own folder
    expect(canMoveNode(m, 'g', s1)).toBe(true);
    expect(canMoveNode(m, bible, pilot)).toBe(false); // an episode holds nothing
    expect(canMoveNode(m, bible, 'f')).toBe(true);
    expect(canMoveNode(m, 'missing', null)).toBe(false);
    // Moving within the same list counts the index after taking the node out.
    const before = m.items.map((n) => n.id);
    m = moveNode(m, before[0]!, null, 2);
    expect(m.items.map((n) => n.id)).toEqual([before[1], before[2], before[0], ...before.slice(3)]);
    expect(moveNode(m, s1, 'f', 0)).toBe(m);
  });

  it('names new files after their titles, never reusing one', () => {
    const m = series();
    expect(slugify('101 · Pilot')).toBe('101-pilot');
    expect(slugify('Маяк — ночь')).toBe('маяк-ночь');
    expect(slugify('Café')).toBe('cafe');
    expect(slugify('  ')).toBe('untitled');
    expect(slugify('CON')).toBe('con-1');
    expect(newDocumentFile(m, 'episodes', '101 Pilot')).toBe('episodes/101-pilot-2.takes');
    expect(
      newDocumentFile(m, 'episodes', '102 Undertow', new Set(['episodes/102-undertow.takes'])),
    ).toBe('episodes/102-undertow-2.takes');
  });

  it('keeps branches beside their episode, with names of their own', () => {
    let m = series();
    const pilot = season(m).children![0]!;
    const entry = (name: string): BranchEntry => ({
      id: name,
      name,
      file: newBranchFile(m, findNode(m, pilot.id)!, name),
      from: { branch: null, version: '1:4' },
      createdAt: 1,
    });
    const alt = entry('Alt ending');
    expect(alt.file).toBe('episodes/101-pilot.branches/alt-ending.takes');
    m = addBranch(m, pilot.id, alt);
    expect(findNode(m, pilot.id)!.branches).toEqual([alt]);
    expect(usedFiles(m).has(alt.file)).toBe(true);
    // Another branch with the same slug gets its own file.
    expect(entry('alt-ending').file).toBe('episodes/101-pilot.branches/alt-ending-2.takes');

    const node = findNode(m, pilot.id)!;
    expect(branchNameProblem(node, ' ')).toMatch(/name/);
    expect(branchNameProblem(node, 'Main')).toMatch(/script itself/);
    expect(branchNameProblem(node, 'ALT ENDING')).toMatch(/already/);
    expect(branchNameProblem(node, 'maya-lives')).toBeNull();

    // Branches survive takes.json, and a branch file outside the project is refused.
    expect(parseManifest(serializeManifest(m))).toEqual(m);
    const outside = addBranch(m, pilot.id, { ...alt, id: 'x', file: '../elsewhere.takes' });
    expect(() => parseManifest(serializeManifest(outside))).toThrow(/damaged/);
  });

  it('renames branches, and keeps deleted ones in the bin to put back', () => {
    let m = series();
    const pilot = season(m).children![0]!;
    const entry = (id: string, name: string, createdAt: number): BranchEntry => ({
      id,
      name,
      file: newBranchFile(m, findNode(m, pilot.id)!, name),
      from: { branch: null, version: '1:4' },
      createdAt,
    });
    m = addBranch(m, pilot.id, entry('a', 'alt-ending', 1));
    m = addBranch(m, pilot.id, entry('b', 'maya-lives', 2));
    const branches = () => findNode(m, pilot.id)!.branches!.map((b) => b.name);

    // A branch may keep its own name; the file keeps its own.
    expect(branchNameProblem(findNode(m, pilot.id)!, 'Alt-Ending', 'a')).toBeNull();
    expect(branchNameProblem(findNode(m, pilot.id)!, 'maya-lives', 'a')).toMatch(/already/);
    m = renameBranch(m, pilot.id, 'a', ' Storm ending ');
    expect(branches()).toEqual(['Storm ending', 'maya-lives']);
    expect(findNode(m, pilot.id)!.branches![0]!.file).toBe(
      'episodes/101-pilot.branches/alt-ending.takes',
    );

    m = deleteBranch(m, pilot.id, 'a');
    expect(branches()).toEqual(['maya-lives']);
    expect(deletedBranches(m).map((d) => [d.episode.id, d.branch.name])).toEqual([
      [pilot.id, 'Storm ending'],
    ]);
    // Its file is still taken, and it survives takes.json.
    expect(usedFiles(m).has('episodes/101-pilot.branches/alt-ending.takes')).toBe(true);
    expect(parseManifest(serializeManifest(m))).toEqual(m);

    // Meanwhile another branch took its name: it comes back as "Storm ending 2", first.
    m = addBranch(m, pilot.id, entry('c', 'Storm ending', 3));
    m = restoreBranch(m, 'a');
    expect(branches()).toEqual(['Storm ending 2', 'maya-lives', 'Storm ending']);
    expect(deletedBranches(m)).toEqual([]);
    expect(findNode(m, pilot.id)!.branches![0]).not.toHaveProperty('deletedAt');
  });
});
