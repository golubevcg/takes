import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage, storageDisk } from '../files/disk';
import { parseFountain } from '../screenplay/fountain/parse';
import { writeFountain } from '../screenplay/fountain/write';
import type { ScriptElement } from '../screenplay/model';
import { findNode, MANIFEST_FILE, nodeLabel } from './manifest';
import { ProjectSession, SCRIPT_FILE } from './project';

const PILOT = 'Title: Low Tide\n\nINT. BOATHOUSE - NIGHT\n\nMAYA\nWhere is he?\n';

function setup() {
  const storage = memoryStorage();
  return { storage, disk: storageDisk(storage) };
}

describe('ProjectSession', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps a new script in the untitled folder until it is saved', async () => {
    const { disk, storage } = setup();
    const { project, script } = await ProjectSession.createScript(disk, {
      title: 'Low Tide',
      content: parseFountain(PILOT),
      importedFrom: 'pilot.fountain',
    });
    expect(project.untitled).toBe(true);
    const root = `/untitled/${project.manifest.id}`;
    expect(project.root).toBe(root);
    expect(storage.keys().sort()).toEqual(
      [
        `${root}/${MANIFEST_FILE}`,
        `${root}/episodes/script.fountain`,
        `${root}/${SCRIPT_FILE}`,
      ].sort(),
    );
    expect(script.path).toBe(`${root}/${SCRIPT_FILE}`);

    const reopened = await ProjectSession.open(disk, root);
    expect(reopened.untitled).toBe(true);
    expect(reopened.manifest).toEqual(project.manifest);
  });

  it('moves an untitled project on Save As, and copies a named one', async () => {
    const { disk, storage } = setup();
    const { project, script } = await ProjectSession.createScript(disk);
    const untitledRoot = project.root;
    await script.closeAndFlush();
    await project.saveAs('/Documents/Harbour', 'Harbour');
    expect(project.untitled).toBe(false);
    expect(project.title).toBe('Harbour');
    expect(project.manifest.items[0]!.title).toBe('Harbour');
    expect(storage.keys().some((k) => k.startsWith(untitledRoot))).toBe(false);
    const saved = await ProjectSession.open(disk, '/Documents/Harbour');
    expect(saved.untitled).toBe(false);
    expect(saved.title).toBe('Harbour');

    await project.saveAs('/Documents/Harbour copy', 'Harbour copy');
    // A named project keeps its name and its original folder.
    expect(project.title).toBe('Harbour');
    expect(await disk.exists('/Documents/Harbour/takes.json')).toBe(true);
    expect(await disk.exists('/Documents/Harbour copy/takes.json')).toBe(true);
    await expect(project.saveAs('/Documents/Harbour', 'Harbour')).rejects.toThrow(/exists/);
  });

  it('creates notes and episodes when first opened, in their folders', async () => {
    const { disk } = setup();
    const project = await ProjectSession.createSeries(disk, 'Low Tide');
    const bible = project.manifest.items.find((n) => n.role === 'bible')!;
    expect(await disk.exists(project.documentPath(bible))).toBe(false);
    const note = await project.openNote(bible);
    expect(note.store.read().blocks).toHaveLength(1);
    expect(await disk.exists(project.documentPath(bible))).toBe(true);
    expect(await disk.exists(`${project.root}/notes/series-bible.md`)).toBe(true);

    const season = project.manifest.items[0]!;
    const episode = await project.addEpisode(season.id, 'Undertow');
    expect(episode.number).toBe('102');
    expect(episode.file).toBe('episodes/102-undertow.takes');
    const script = await project.openScript(episode);
    expect(script.path).toBe(`${project.root}/episodes/102-undertow.takes`);
    const reopened = await ProjectSession.open(disk, project.root);
    expect(findNode(reopened.manifest, episode.id)?.title).toBe('Undertow');
  });

  it("never gives a new document a file that's already on disk", async () => {
    const { disk } = setup();
    const project = await ProjectSession.createSeries(disk, 'Low Tide');
    // A Fountain file the writer put there themselves.
    await disk.writeText(`${project.root}/episodes/102-undertow.fountain`, 'MINE');
    const episode = await project.addEpisode(project.manifest.items[0]!.id, 'Undertow');
    expect(episode.file).toBe('episodes/102-undertow-2.takes');
  });

  it('names a file after its document until the document is first written', async () => {
    const { disk } = setup();
    const project = await ProjectSession.createSeries(disk, 'Low Tide');
    const season = project.manifest.items[0]!;
    const episode = await project.addEpisode(season.id);
    expect(episode.file).toBe('episodes/102-untitled.takes');
    await project.rename(episode.id, 'Undertow', '102');
    const named = findNode(project.manifest, episode.id)!;
    expect(named.file).toBe('episodes/102-undertow.takes');
    // Its own file name doesn't count as taken.
    await project.rename(episode.id, 'Undertow', '102');
    expect(findNode(project.manifest, episode.id)!.file).toBe('episodes/102-undertow.takes');

    // Once written, the file stays whatever the episode is called.
    await (await project.openScript(named)).closeAndFlush();
    await project.rename(episode.id, 'Ebb', '102');
    const renamed = findNode(project.manifest, episode.id)!;
    expect(nodeLabel(renamed)).toBe('102 · Ebb');
    expect(renamed.file).toBe('episodes/102-undertow.takes');

    // A single script's file is always script.takes.
    const { project: single } = await ProjectSession.createScript(disk, { title: 'Pilot' });
    await single.rename(single.manifest.items[0]!.id, 'Harbour');
    expect(single.manifest.items[0]!.file).toBe(SCRIPT_FILE);
  });

  it('turns a single script into a series when it gets a second episode', async () => {
    const { disk } = setup();
    const { project } = await ProjectSession.createScript(disk, { title: 'Pilot' });
    const second = await project.addEpisode(null, 'Second');
    expect(project.manifest.kind).toBe('series');
    // Both episodes in Season 1, numbered; a series bible before the other notes.
    const [season, bible, ...notes] = project.manifest.items;
    expect(season!.title).toBe('Season 1');
    expect(season!.children!.map(nodeLabel)).toEqual(['101 · Pilot', '102 · Second']);
    expect(season!.children![0]!.file).toBe('episodes/script.takes');
    expect(second.file).toBe('episodes/102-second.takes');
    expect(bible!.role).toBe('bible');
    expect(notes.map((n) => n.title)).toEqual(['Characters', 'Locations', 'Research']);
  });

  it('caches summaries, and counts names across episodes', async () => {
    const { disk } = setup();
    const project = await ProjectSession.createSeries(disk, 'Low Tide');
    const season = project.manifest.items[0]!;
    const pilot = season.children![0]!;
    const second = await project.addEpisode(season.id, 'Undertow');
    expect(project.hasContent()).toBe(false);
    project.setSummary(pilot, {
      empty: false,
      pages: 58,
      characters: ['MAYA', 'DEV'],
      locations: ['HARBOUR WALL'],
    });
    project.setSummary(second, {
      empty: false,
      pages: 52,
      characters: ['MAYA', 'ROSA'],
      locations: ['HARBOUR WALL', 'KITCHEN'],
    });
    expect(project.names()).toEqual({
      characters: ['MAYA', 'DEV', 'ROSA'],
      locations: ['HARBOUR WALL', 'KITCHEN'],
    });
    expect(project.hasContent()).toBe(true);
    await project.flush();
    const reopened = await ProjectSession.open(disk, project.root);
    expect(reopened.summary(pilot)?.pages).toBe(58);
  });

  it('throws away an untitled project, and refuses folders that are not projects', async () => {
    const { disk, storage } = setup();
    const project = await ProjectSession.createSeries(disk);
    await project.discard();
    expect(storage.keys()).toEqual([]);
    await expect(ProjectSession.open(disk, '/Documents/Nothing')).rejects.toThrow(
      /Nothing: it isn't a Takes project/,
    );
  });

  it('keeps branches of a script in files beside it', async () => {
    const { disk } = setup();
    const { project, script } = await ProjectSession.createScript(disk, {
      content: parseFountain(PILOT),
    });
    const node = project.manifest.items[0]!;
    const main = script.store;
    const start = main.contentVersion();
    const alt = await project.createBranch(node, 'Alt ending', main, { branch: null });
    expect(alt.file).toBe('episodes/script.branches/alt-ending.takes');
    expect(alt.from).toEqual({ branch: null, version: start });
    expect(project.branches(node)).toEqual([alt]);
    await expect(project.createBranch(node, 'alt ending', main, { branch: null })).rejects.toThrow(
      /already/,
    );

    // A branch opens and saves like main, with a Fountain copy beside it.
    const copy = `${project.root}/episodes/script.branches/alt-ending.fountain`;
    expect(await disk.readText(copy)).toBe(writeFountain(main.read()));
    const session = await project.openScript(node, alt.id);
    expect(session.path).toBe(`${project.root}/${alt.file}`);
    expect(session.store.read().blocks).toEqual(main.read().blocks);
    const heading = session.store.read().blocks[0] as ScriptElement;
    session.store.replaceBlocks(0, 1, [
      { ...heading, content: [{ text: 'INT. LIGHTHOUSE - DAY' }] },
    ]);
    await session.closeAndFlush();
    expect(await disk.readText(copy)).toContain('INT. LIGHTHOUSE - DAY');
    expect((await project.readScript(node, alt.id)).read().blocks[0]).toMatchObject({
      content: [{ text: 'INT. LIGHTHOUSE - DAY' }],
    });
    expect((await project.readScript(node, null)).id).toBe(main.id);

    // From an earlier version of a branch.
    const early = await project.createBranch(node, 'Early', main, {
      branch: alt.id,
      version: main.origin(),
    });
    expect(early.from).toEqual({ branch: alt.id, version: main.origin() });
    const reopened = await ProjectSession.open(disk, project.root);
    expect(reopened.branches(node).map((b) => b.name)).toEqual(['Alt ending', 'Early']);
  });
});
