/**
 * One open project: a folder with takes.json, its episodes and notes, and a cache of
 * what the tree shows about each document. No UI here. See docs/dev/file-format.md.
 *
 *   My Series/
 *     takes.json             the manifest (manifest.ts)
 *     episodes/101-pilot.takes, 101-pilot.fountain (copy, never read back)
 *     episodes/101-pilot.branches/alt-ending.takes, alt-ending.fountain (a branch)
 *     notes/characters.takes, characters.md (copy, never read back)
 *     .takes/cache.json      page counts, names and places (safe to delete)
 *
 * A project that hasn't been saved under a name yet lives in the app's untitled
 * folder, autosaves there like any other, and reopens at the next launch.
 * Documents are created on first open, so a new project holds only what was written.
 */
import { LoroDocumentStore } from '../document/loroStore';
import { LoroNoteStore } from '../document/noteStore';
import { DocumentSession, withExtension, type SessionEvents } from '../document/session';
import type { DocumentStore, NoteStore, Version } from '../document/store';
import { dirName, fileName, joinPath, type Disk } from '../files/disk';
import { noteToMarkdown, type NoteDocument } from '../notes/model';
import { writeFountain } from '../screenplay/fountain/write';
import { newId, type ScriptDocument } from '../screenplay/model';
import type { ScriptSummary } from '../screenplay/summary';
import {
  addBranch,
  addNode,
  branchNameProblem,
  episodes,
  EPISODES_DIR,
  findNode,
  isDocument,
  MANIFEST_FILE,
  newBranchFile,
  newDocumentFile,
  newScriptManifest,
  newSeriesManifest,
  nextEpisodeNumber,
  nextSeasonTitle,
  NOTES_DIR,
  parseManifest,
  renameNode,
  serializeManifest,
  setDocumentFile,
  toSeries,
  type BranchEntry,
  type Manifest,
  type ProjectNode,
} from './manifest';

const CACHE_FILE = '.takes/cache.json';
/** A single script's file: stable whatever the script is called. */
export const SCRIPT_FILE = `${EPISODES_DIR}/script.takes`;

/** What the tree shows about a document without opening it. */
export interface DocumentSummary {
  empty: boolean;
  /** Scripts: planned on the timeline, nothing written yet. */
  outline?: boolean;
  /** Scripts only. */
  pages?: number;
  characters?: string[];
  locations?: string[];
}

export interface ProjectEvents {
  /** The manifest or the cached summaries changed. */
  onChange?: () => void;
  onError?: (message: string) => void;
}

/** A script with one empty scene heading to type in. */
export function emptyScript(): ScriptDocument {
  return { titlePage: [], blocks: [{ id: newId(), type: 'sceneHeading', content: [] }] };
}

function emptyNote(): NoteDocument {
  return { blocks: [{ id: newId(), type: 'paragraph', content: [] }] };
}

export type ScriptSession = DocumentSession<DocumentStore>;
export type NoteSession = DocumentSession<NoteStore>;

function scriptCopy(path: string, store: DocumentStore) {
  return { path: withExtension(path, '.fountain'), text: writeFountain(store.read()) };
}

function noteCopy(path: string, store: NoteStore) {
  return { path: withExtension(path, '.md'), text: noteToMarkdown(store.read()) };
}

export class ProjectSession {
  manifest: Manifest;
  private events: ProjectEvents = {};
  private currentRoot: string;
  private isUntitled: boolean;
  private readonly disk: Disk;
  private summaries: Record<string, DocumentSummary>;
  private writing: Promise<void> = Promise.resolve();

  private constructor(
    disk: Disk,
    root: string,
    manifest: Manifest,
    untitled: boolean,
    summaries: Record<string, DocumentSummary> = {},
  ) {
    this.disk = disk;
    this.currentRoot = root;
    this.manifest = manifest;
    this.isUntitled = untitled;
    this.summaries = summaries;
  }

  // ---- Creating and opening ---------------------------------------------------

  /**
   * A new untitled single-script project, optionally from imported content. Its
   * script is written straight away, so the project reopens even before a save.
   */
  static async createScript(
    disk: Disk,
    options: {
      title?: string;
      content?: ScriptDocument;
      importedFrom?: string;
      /** An existing script, history and all (a .takes file from before projects). */
      store?: DocumentStore;
    } = {},
  ): Promise<{ project: ProjectSession; script: ScriptSession }> {
    const manifest = newScriptManifest(options.title?.trim() || 'Untitled', SCRIPT_FILE);
    const project = await ProjectSession.start(disk, manifest);
    const node = manifest.items[0]!;
    const store =
      options.store ??
      LoroDocumentStore.create(options.content ?? emptyScript(), {
        importedFrom: options.importedFrom,
      });
    const script = await DocumentSession.create(disk, project.documentPath(node), store, {
      copy: scriptCopy,
    });
    return { project, script };
  }

  /** A new untitled series: Season 1 with its pilot, the series bible and other notes. */
  static async createSeries(disk: Disk, title = 'Untitled series'): Promise<ProjectSession> {
    const manifest = newSeriesManifest(title, `${EPISODES_DIR}/101-pilot.takes`);
    return ProjectSession.start(disk, manifest);
  }

  private static async start(disk: Disk, manifest: Manifest): Promise<ProjectSession> {
    const root = joinPath(await disk.untitledDir(), manifest.id);
    await disk.createDir(root);
    const project = new ProjectSession(disk, root, manifest, true);
    await project.writeManifest();
    return project;
  }

  /** Opens the project in `root`. Throws a message a writer can act on. */
  static async open(disk: Disk, root: string): Promise<ProjectSession> {
    let text: string;
    try {
      text = await disk.readText(joinPath(root, MANIFEST_FILE));
    } catch {
      throw new Error(`Couldn't open ${fileName(root)}: it isn't a Takes project, or it moved.`);
    }
    let manifest: Manifest;
    try {
      manifest = parseManifest(text);
    } catch (error) {
      throw new Error(`Couldn't open ${fileName(root)}: ${(error as Error).message}`, {
        cause: error,
      });
    }
    let summaries: Record<string, DocumentSummary> = {};
    try {
      const cache = JSON.parse(await disk.readText(joinPath(root, CACHE_FILE))) as {
        documents?: Record<string, DocumentSummary>;
      };
      summaries = cache.documents ?? {};
    } catch {
      // No cache, or a damaged one: it is rebuilt as documents are summarized.
    }
    const untitled = root.startsWith(await disk.untitledDir());
    return new ProjectSession(disk, root, manifest, untitled, summaries);
  }

  /** Hears about changes to the tree and failed writes until the returned function is called. */
  listen(events: ProjectEvents): () => void {
    this.events = events;
    return () => {
      if (this.events === events) this.events = {};
    };
  }

  get root(): string {
    return this.currentRoot;
  }

  get untitled(): boolean {
    return this.isUntitled;
  }

  get title(): string {
    return this.manifest.title;
  }

  documentPath(node: ProjectNode): string {
    if (!node.file) throw new Error(`${node.title} is not a document.`);
    return joinPath(this.currentRoot, node.file);
  }

  /** The branches of an episode's script besides main, as the manifest has them now. */
  branches(node: ProjectNode): BranchEntry[] {
    return findNode(this.manifest, node.id)?.branches ?? [];
  }

  /** Where a branch of an episode's script lives: its own file, or the episode's for main (null). */
  scriptPath(node: ProjectNode, branch: string | null): string {
    if (branch === null) return this.documentPath(node);
    const entry = this.branches(node).find((b) => b.id === branch);
    if (!entry) throw new Error(`That branch of ${node.title} is no longer in the project.`);
    return joinPath(this.currentRoot, entry.file);
  }

  /**
   * Opens an episode's script, creating it if it was never written: main, or a
   * branch. Each has a Fountain copy beside it.
   */
  async openScript(
    node: ProjectNode,
    branch: string | null = null,
    events?: SessionEvents,
  ): Promise<ScriptSession> {
    if (branch !== null) {
      return DocumentSession.open<DocumentStore>(
        this.disk,
        this.scriptPath(node, branch),
        (b) => LoroDocumentStore.open(b),
        { copy: scriptCopy, events },
      );
    }
    const path = this.documentPath(node);
    if (!(await this.disk.exists(path))) {
      return DocumentSession.create<DocumentStore>(
        this.disk,
        path,
        LoroDocumentStore.create(emptyScript()),
        {
          copy: scriptCopy,
          events,
        },
      );
    }
    return DocumentSession.open<DocumentStore>(this.disk, path, (b) => LoroDocumentStore.open(b), {
      copy: scriptCopy,
      events,
    });
  }

  /** A branch of an episode's script as it is on disk, to compare or bring in (not to edit). */
  async readScript(node: ProjectNode, branch: string | null): Promise<DocumentStore> {
    const path = this.scriptPath(node, branch);
    if (branch === null && !(await this.disk.exists(path))) {
      return LoroDocumentStore.create(emptyScript());
    }
    try {
      return LoroDocumentStore.open(await this.disk.readBytes(path));
    } catch (error) {
      throw new Error(`Couldn't open ${fileName(path)}: ${(error as Error).message}`, {
        cause: error,
      });
    }
  }

  /**
   * A new branch of an episode's script, from `store` (the branch open now, `start.branch`)
   * as it is now or at `start.version`. Its file is written before the manifest names it.
   */
  async createBranch(
    node: ProjectNode,
    name: string,
    store: DocumentStore,
    start: { branch: string | null; version?: Version },
  ): Promise<BranchEntry> {
    const current = findNode(this.manifest, node.id) ?? node;
    const problem = branchNameProblem(current, name);
    if (problem) throw new Error(problem);
    const taken = new Set<string>();
    let file = newBranchFile(this.manifest, current, name);
    while (await this.disk.exists(joinPath(this.currentRoot, file))) {
      taken.add(file.toLowerCase());
      file = newBranchFile(this.manifest, current, name, taken);
    }
    const fork = store.fork(start.version);
    const path = joinPath(this.currentRoot, file);
    await this.disk.createDir(dirName(path));
    await this.disk.writeBytes(path, fork.export());
    const copy = scriptCopy(path, fork);
    await this.disk.writeText(copy.path, copy.text);
    const entry: BranchEntry = {
      id: newId(),
      name: name.trim(),
      file,
      from: { branch: start.branch, version: start.version ?? store.contentVersion() },
      createdAt: Date.now(),
    };
    await this.update((m) => addBranch(m, node.id, entry));
    return entry;
  }

  /** Opens a note, creating it if it was never written. */
  async openNote(node: ProjectNode, events?: SessionEvents): Promise<NoteSession> {
    const path = this.documentPath(node);
    if (!(await this.disk.exists(path))) {
      return DocumentSession.create<NoteStore>(this.disk, path, LoroNoteStore.create(emptyNote()), {
        copy: noteCopy,
        events,
      });
    }
    return DocumentSession.open<NoteStore>(this.disk, path, (b) => LoroNoteStore.open(b), {
      copy: noteCopy,
      events,
    });
  }

  // ---- The tree ------------------------------------------------------------------

  /** Applies a change to the manifest and writes it. */
  async update(change: (manifest: Manifest) => Manifest): Promise<void> {
    const next = change(this.manifest);
    if (next === this.manifest) return;
    this.manifest = next;
    this.events.onChange?.();
    await this.writeManifest();
  }

  /**
   * A new episode at the end of `season` (or of the top level). A single script that
   * gets a second episode becomes a series first, and the episode joins its season.
   */
  async addEpisode(season: string | null, title = 'Untitled'): Promise<ProjectNode> {
    let parent = season;
    if (this.manifest.kind === 'script') {
      await this.update(toSeries);
      parent = this.manifest.items.find((n) => n.kind === 'season')?.id ?? null;
    }
    const number = nextEpisodeNumber(this.manifest, parent);
    const node: ProjectNode = {
      id: newId(),
      kind: 'episode',
      title,
      number,
      file: await this.freeFile(EPISODES_DIR, `${number} ${title}`),
    };
    await this.update((m) => addNode(m, parent, node));
    this.setSummary(node, { empty: true });
    return node;
  }

  async addSeason(): Promise<ProjectNode> {
    const node: ProjectNode = {
      id: newId(),
      kind: 'season',
      title: nextSeasonTitle(this.manifest),
      children: [],
    };
    await this.update((m) => addNode(m, null, node, this.firstNoteIndex(m)));
    return node;
  }

  async addFolder(parent: string | null, title = 'New folder'): Promise<ProjectNode> {
    const node: ProjectNode = { id: newId(), kind: 'folder', title, children: [] };
    await this.update((m) => addNode(m, parent, node));
    return node;
  }

  async addNote(parent: string | null, title = 'Untitled note'): Promise<ProjectNode> {
    const node: ProjectNode = {
      id: newId(),
      kind: 'note',
      title,
      role: 'other',
      file: await this.freeFile(NOTES_DIR, title),
    };
    await this.update((m) => addNode(m, parent, node));
    return node;
  }

  /**
   * Renames a node ("101 · Pilot" gives a number too). A document that was never
   * written takes a file named after its new name; once written, its file keeps the
   * name it has, and a single script's file is always script.takes.
   */
  async rename(id: string, title: string, number?: string): Promise<void> {
    let next = renameNode(this.manifest, id, title, number);
    if (next === this.manifest) return;
    const node = findNode(next, id);
    if (
      next.kind === 'series' &&
      node?.file &&
      isDocument(node) &&
      !(await this.disk.exists(this.documentPath(node)))
    ) {
      const dir = node.file.slice(0, node.file.lastIndexOf('/'));
      const name = node.number ? `${node.number} ${node.title}` : node.title;
      const file = await this.freeFile(dir, name, node.file);
      next = setDocumentFile(next, id, file);
    }
    await this.update(() => next);
  }

  /** Seasons go before the notes at the top level. */
  private firstNoteIndex(m: Manifest): number {
    const i = m.items.findIndex((n) => n.kind === 'note');
    return i < 0 ? m.items.length : i;
  }

  /**
   * A file name no document uses and nothing on disk has (with its copy); `own` is
   * the file of the document being renamed, which it may keep.
   */
  private async freeFile(dir: string, name: string, own?: string): Promise<string> {
    const taken = new Set<string>();
    for (;;) {
      const file = newDocumentFile(this.manifest, dir, name, taken, own);
      const copies = ['.fountain', '.md'].map((ext) => withExtension(file, ext));
      const found = await Promise.all(
        [file, ...copies].map((f) => this.disk.exists(joinPath(this.currentRoot, f))),
      );
      if (!found.some(Boolean)) return file;
      taken.add(file.toLowerCase());
    }
  }

  // ---- Summaries -----------------------------------------------------------------

  summary(node: ProjectNode): DocumentSummary | undefined {
    return this.summaries[node.id];
  }

  /** Records what the tree shows about a document (after it was saved). */
  setSummary(node: ProjectNode, summary: DocumentSummary | ScriptSummary): void {
    const previous = this.summaries[node.id];
    if (previous && JSON.stringify(previous) === JSON.stringify(summary)) return;
    this.summaries = { ...this.summaries, [node.id]: summary };
    this.events.onChange?.();
    void this.queue(() =>
      this.disk.writeText(
        joinPath(this.currentRoot, CACHE_FILE),
        JSON.stringify({ format: 1, documents: this.summaries }),
      ),
    );
  }

  /** Distinct character names and locations across the project's episodes. */
  names(): { characters: string[]; locations: string[] } {
    const characters = new Set<string>();
    const locations = new Set<string>();
    for (const node of episodes(this.manifest)) {
      const s = this.summaries[node.id];
      s?.characters?.forEach((c) => characters.add(c));
      s?.locations?.forEach((l) => locations.add(l));
    }
    return { characters: [...characters], locations: [...locations] };
  }

  /** Whether anything was written in the project (an empty untitled one can go without asking). */
  hasContent(): boolean {
    return Object.values(this.summaries).some((s) => !s.empty);
  }

  /** Documents with no cached summary (a new or copied project): summarize them, one at a time. */
  async summarizeMissing(summarize: (node: ProjectNode) => Promise<DocumentSummary | null>) {
    for (const node of episodes(this.manifest)) {
      if (this.summaries[node.id]) continue;
      if (!(await this.disk.exists(this.documentPath(node)))) {
        // Never opened, so never written.
        this.setSummary(node, { empty: true });
        continue;
      }
      const summary = await summarize(node);
      if (summary) this.setSummary(node, summary);
      // Let typing and painting go first.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // ---- Saving ----------------------------------------------------------------------

  /**
   * Saves the project as the folder `root`, which must not exist yet, and carries on
   * there. An untitled project moves; a named one is copied. Flush open documents
   * first and relocate them after.
   */
  async saveAs(root: string, title: string): Promise<void> {
    await this.writing;
    const first = this.isUntitled;
    if (first) await this.disk.moveDir(this.currentRoot, root);
    else await this.disk.copyDir(this.currentRoot, root);
    this.currentRoot = root;
    this.isUntitled = false;
    // On its first save a project takes the name it was saved under (a copy keeps its own).
    const name = title.trim();
    if (first && name) {
      let renamed: Manifest = { ...this.manifest, title: name };
      const episode = renamed.items.find((n) => n.kind === 'episode');
      if (renamed.kind === 'script' && episode) renamed = renameNode(renamed, episode.id, name);
      this.manifest = renamed;
    }
    this.events.onChange?.();
    await this.writeManifest();
  }

  /** Throws away an untitled project's folder. */
  async discard(): Promise<void> {
    await this.writing;
    if (this.isUntitled) await this.disk.removeUntitled(this.currentRoot);
  }

  /** Waits for pending writes of takes.json and the cache. */
  async flush(): Promise<void> {
    await this.writing;
  }

  private writeManifest(): Promise<void> {
    const text = serializeManifest(this.manifest);
    return this.queue(() => this.disk.writeText(joinPath(this.currentRoot, MANIFEST_FILE), text));
  }

  private queue(write: () => Promise<void>): Promise<void> {
    this.writing = this.writing.then(write).catch((error: unknown) => {
      this.events.onError?.(error instanceof Error ? error.message : String(error));
    });
    return this.writing;
  }
}
