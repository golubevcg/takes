/**
 * The app: which project is open and which of its documents is shown, the
 * sidebar, the start screen, and the file actions (new, open, import, save). The
 * open document's own window is ScriptWindow or NoteWindow.
 */
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoroDocumentStore } from '../document/loroStore';
import type { Version } from '../document/store';
import { exportScript, type ExportFormat } from '../export/exporter';
import { baseName, fileName, type RecentProject } from '../files/disk';
import {
  askToSaveUntitled,
  chooseImportFile,
  chooseProjectFolder,
  chooseProjectLocation,
  showError,
} from '../files/files';
import { noteHasText } from '../notes/model';
import {
  branchNameProblem,
  deleteBranch,
  findNode,
  moveNode,
  nodeLabel,
  pathTo,
  renameBranch,
  restoreBranch,
  restoreNode,
  trashNode,
  type BranchEntry,
  type ProjectNode,
} from '../project/manifest';
import {
  ProjectSession,
  type DocumentSummary,
  type NoteSession,
  type ScriptSession,
} from '../project/project';
import { parseFdx } from '../screenplay/fdx/parse';
import { parseFountain } from '../screenplay/fountain/parse';
import type { ScriptDocument, ScriptSettings } from '../screenplay/model';
import { summarizeScript } from '../screenplay/summary';
import { Menu, type MenuItem } from '../shell/Menu';
import { isMac } from '../shell/platform';
import { isShortcut, shortcuts, pressedKey } from '../shell/shortcuts';
import { moveToRegion } from '../shell/regions';
import { PreferencesDialog } from '../shell/PreferencesDialog';
import { TitleBar } from '../shell/TitleBar';
import {
  DELETED_BRANCH_ROW,
  PROJECT_ROW,
  ProjectTree,
  type RowStatus,
} from '../sidebar/ProjectTree';
import { SceneList } from '../sidebar/SceneList';
import { Sidebar } from '../sidebar/Sidebar';
import { StartScreen } from '../start/StartScreen';
import { useTheme } from '../theme/useTheme';
import {
  disk,
  firstNode,
  openDocument,
  rememberBranch,
  rememberNode,
  type Launch,
  type OpenedDocument,
  type OpenProject,
} from './launch';
import { listenToMenu, type MenuCommands } from './menu';
import { NoteWindow } from './NoteWindow';
import { ScriptWindow, type Navigator, type ScriptHandle } from './ScriptWindow';
import type { DocumentHandle, WindowChrome } from './window';

type OpenDoc =
  | {
      kind: 'script';
      node: ProjectNode;
      session: ScriptSession;
      /** The branch open: its id, or null for main. */
      branch: string | null;
      key: number;
    }
  | { kind: 'note'; node: ProjectNode; session: NoteSession; key: number };

type MenuState =
  | { kind: 'add'; at: { x: number; y: number } }
  | {
      kind: 'row';
      at: { x: number; y: number };
      row: { id: string; node: ProjectNode | null; trashed: boolean };
    };

const NO_BRANCHES: readonly BranchEntry[] = [];

/** Summaries of the open document are refreshed on save at most this often. */
const SUMMARY_INTERVAL_MS = 20_000;
const SIDEBAR_KEY = 'takes.sidebar';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function titleOf(content: ScriptDocument): string {
  const title = content.titlePage.find((f) => f.key.toLowerCase() === 'title');
  return title?.lines.join(' ').trim() ?? '';
}

function pages(n: number): string {
  return n === 1 ? '1 p' : `${n} pp`;
}

/** What the tree shows for a document, from the open document or the project's cache. */
function summarize(doc: OpenDoc): DocumentSummary {
  if (doc.kind === 'script') {
    const { store } = doc.session;
    return summarizeScript(store.read().blocks, store.settings());
  }
  return { empty: !noteHasText(doc.session.store.read()) };
}

/** An episode's summary from its file, without opening it in the editor. */
async function summarizeFile(project: ProjectSession, node: ProjectNode) {
  try {
    const store = LoroDocumentStore.open(await disk.readBytes(project.documentPath(node)));
    return summarizeScript(store.read().blocks, store.settings());
  } catch {
    return null;
  }
}

let nextKey = 1;

function toOpenDoc(node: ProjectNode, document: OpenedDocument): OpenDoc {
  const key = nextKey++;
  return document.kind === 'script'
    ? { kind: 'script', node, session: document.session, branch: document.branch, key }
    : { kind: 'note', node, session: document.session, key };
}

/**
 * Marks the project as the one open now, on the recent list if it has a name.
 * The new recent list, or null if it couldn't be written (it is a convenience).
 */
async function rememberProject(p: ProjectSession): Promise<RecentProject[] | null> {
  const entry = p.untitled ? null : { title: p.title, kind: p.manifest.kind, openedAt: Date.now() };
  try {
    await disk.rememberProject(p.root, entry);
    return (await disk.recentProjects()).projects;
  } catch {
    return null;
  }
}

/** The project's events go to the app while it is open. */
function listenTo(project: ProjectSession, onChange: () => void): () => void {
  return project.listen({ onChange, onError: (text) => void showError(text) });
}

export function App({ launch }: { launch: Launch }) {
  const { theme, preference, toggle: toggleTheme, choose: chooseTheme } = useTheme();
  // The launch opened the project and its first document already.
  const [project, setProject] = useState<ProjectSession | null>(launch.open?.project ?? null);
  const [doc, setDoc] = useState<OpenDoc | null>(() => {
    const open = launch.open;
    return open?.node && open.document ? toOpenDoc(open.node, open.document) : null;
  });
  const [startOpen, setStartOpen] = useState(false);
  const [recent, setRecent] = useState<readonly RecentProject[]>(launch.recent.projects);
  /** Bumped when the project's tree or cached summaries change. */
  const [treeTick, setTreeTick] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(
    () => window.localStorage.getItem(SIDEBAR_KEY) === 'open',
  );
  const [scenesShown, setScenesShown] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [navigator, setNavigator] = useState<Navigator | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  /** Preferences, while open, with the open script's settings (null: no script open). */
  const [prefs, setPrefs] = useState<{ settings: ScriptSettings | null } | null>(null);

  const projectRef = useRef<ProjectSession | null>(project);
  const docRef = useRef<OpenDoc | null>(doc);
  const unlisten = useRef<(() => void) | null>(null);
  const scriptHandle = useRef<ScriptHandle | null>(null);
  const noteHandle = useRef<DocumentHandle | null>(null);
  const lastSummary = useRef(0);
  /** A document just added from the sidebar: once named, the writer goes on to its text. */
  const fresh = useRef<string | null>(null);
  /** How many times a document was asked to open: later requests win over waiting ones. */
  const opened = useRef(0);

  const focusText = useCallback(() => {
    (scriptHandle.current ?? noteHandle.current)?.focusText();
  }, []);

  const showSidebar = useCallback((open: boolean) => {
    setSidebarOpen(open);
    try {
      window.localStorage.setItem(SIDEBAR_KEY, open ? 'open' : 'closed');
    } catch {
      // Not remembering is harmless.
    }
  }, []);

  // ---- Documents --------------------------------------------------------------

  /** Records what the tree shows about the open document; throttled unless forced. */
  const updateSummary = useCallback((force: boolean) => {
    const p = projectRef.current;
    const d = docRef.current;
    if (!p || !d) return;
    if (!force && Date.now() - lastSummary.current < SUMMARY_INTERVAL_MS) return;
    lastSummary.current = Date.now();
    p.setSummary(d.node, summarize(d));
  }, []);

  const closeDoc = useCallback(async () => {
    const d = docRef.current;
    if (!d) return;
    updateSummary(true);
    docRef.current = null;
    await d.session.closeAndFlush();
  }, [updateSummary]);

  /** Shows a document of the project, or nothing (null). */
  const openNode = useCallback(
    async (node: ProjectNode | null, document?: OpenedDocument) => {
      const p = projectRef.current;
      if (!p) return;
      opened.current += 1;
      if (node && docRef.current?.node.id === node.id) return focusText();
      try {
        // Open the new one first: if that fails, the current document stays.
        const next = node?.file ? toOpenDoc(node, document ?? (await openDocument(p, node))) : null;
        await closeDoc();
        docRef.current = next;
        lastSummary.current = 0;
        setDoc(next);
        setNavigator(null);
        if (node && next) rememberNode(p, node);
      } catch (error) {
        await showError(message(error));
      }
    },
    [closeDoc, focusText],
  );

  // ---- Branches ------------------------------------------------------------------------

  /** Opens another branch of the open episode in place of the one open. */
  const switchBranch = useCallback(
    async (branch: string | null) => {
      const p = projectRef.current;
      const d = docRef.current;
      if (!p || d?.kind !== 'script') return;
      opened.current += 1;
      // Open the other first: if that fails, this one stays.
      const next = toOpenDoc(d.node, await openDocument(p, d.node, branch));
      await closeDoc();
      docRef.current = next;
      lastSummary.current = 0;
      setDoc(next);
      setNavigator(null);
      rememberBranch(p, d.node, branch);
    },
    [closeDoc],
  );

  /** Starts a branch from the one open (now, or at `version`) and opens it. */
  const newBranch = useCallback(
    async (name: string, version?: Version) => {
      const p = projectRef.current;
      const d = docRef.current;
      if (!p || d?.kind !== 'script') return;
      const entry = await p.createBranch(d.node, name, d.session.store, {
        branch: d.branch,
        version,
      });
      await switchBranch(entry.id);
    },
    [switchBranch],
  );

  /** Another branch of the open episode, as it is on disk. */
  const readBranch = useCallback(async (branch: string | null) => {
    const p = projectRef.current;
    const d = docRef.current;
    if (!p || !d) throw new Error('No script is open.');
    return p.readScript(d.node, branch);
  }, []);

  const branchProblem = useCallback((name: string, except?: string) => {
    const p = projectRef.current;
    const d = docRef.current;
    if (!p || !d) return null;
    return branchNameProblem(findNode(p.manifest, d.node.id) ?? d.node, name, except);
  }, []);

  const renameOpenBranch = useCallback(async (branch: string, name: string) => {
    const p = projectRef.current;
    const d = docRef.current;
    if (!p || !d) return;
    const problem = branchNameProblem(findNode(p.manifest, d.node.id) ?? d.node, name, branch);
    if (problem) throw new Error(problem);
    await p.update((m) => renameBranch(m, d.node.id, branch, name));
  }, []);

  /** Moves a branch of the open episode to the bin; main opens first if it was open. */
  const deleteOpenBranch = useCallback(
    async (branch: string) => {
      const p = projectRef.current;
      const d = docRef.current;
      if (!p || d?.kind !== 'script') return;
      if (d.branch === branch) await switchBranch(null);
      await p.update((m) => deleteBranch(m, d.node.id, branch));
    },
    [switchBranch],
  );

  // ---- Projects ---------------------------------------------------------------

  /** Marks the project as the one open now, on the recent list if it has a name. */
  const remember = useCallback(async (p: ProjectSession) => {
    const list = await rememberProject(p);
    if (list) setRecent(list);
  }, []);

  const adopt = useCallback(
    async (open: OpenProject) => {
      const p = open.project;
      unlisten.current?.();
      unlisten.current = listenTo(p, () => setTreeTick((t) => t + 1));
      projectRef.current = p;
      setProject(p);
      setStartOpen(false);
      setEditing(null);
      setTreeTick((t) => t + 1);
      await remember(p);
      await openNode(open.node ?? firstNode(p), open.document);
      void p.summarizeMissing((node) => summarizeFile(p, node));
    },
    [openNode, remember],
  );

  /** Saves the project in a folder the writer chooses, and carries on there. */
  const choosing = useRef(false);
  const saveAs = useCallback(async (): Promise<boolean> => {
    const p = projectRef.current;
    // One Save dialog at a time.
    if (!p || choosing.current) return false;
    const d = docRef.current;
    const scriptTitle =
      p.manifest.kind === 'script' && d?.kind === 'script' ? titleOf(d.session.store.read()) : '';
    const suggested = scriptTitle || (p.title.startsWith('Untitled') ? 'Untitled' : p.title);
    try {
      choosing.current = true;
      const root = await chooseProjectLocation(suggested).finally(() => {
        choosing.current = false;
      });
      if (!root) return false;
      if (await disk.exists(root)) {
        await showError(`Couldn't save to ${fileName(root)}: it already exists.`);
        return false;
      }
      updateSummary(true);
      await d?.session.flush();
      await p.saveAs(root, scriptTitle || baseName(fileName(root)));
      if (d) {
        d.session.relocate(
          d.kind === 'script' ? p.scriptPath(d.node, d.branch) : p.documentPath(d.node),
        );
      }
      await remember(p);
      setTreeTick((t) => t + 1);
      return true;
    } catch (error) {
      await showError(message(error));
      return false;
    }
  }, [remember, updateSummary]);

  /**
   * Lets go of the open project. An untitled one with something written asks to be
   * saved first (unless `action` is null); one with nothing written goes quietly.
   * False if the writer chose to stay.
   */
  const leave = useCallback(
    async (action: string | null): Promise<boolean> => {
      const p = projectRef.current;
      if (!p) return true;
      updateSummary(true);
      if (p.untitled && action && p.hasContent()) {
        const choice = await askToSaveUntitled(action);
        if (choice === 'cancel') return false;
        if (choice === 'save' && !(await saveAs())) return false;
      }
      await closeDoc();
      await p.flush();
      if (p.untitled) await p.discard();
      unlisten.current?.();
      unlisten.current = null;
      projectRef.current = null;
      setProject(null);
      setDoc(null);
      setNavigator(null);
      return true;
    },
    [closeDoc, saveAs, updateSummary],
  );

  const newScript = useCallback(async () => {
    if (!(await leave('start a new script'))) return;
    try {
      const { project: p, script } = await ProjectSession.createScript(disk);
      await adopt({
        project: p,
        node: p.manifest.items[0]!,
        document: { kind: 'script', session: script, branch: null },
      });
    } catch (error) {
      await showError(message(error));
    }
  }, [adopt, leave]);

  const newSeries = useCallback(async () => {
    if (!(await leave('start a new series'))) return;
    try {
      const p = await ProjectSession.createSeries(disk);
      await adopt({ project: p, node: null });
      showSidebar(true);
    } catch (error) {
      await showError(message(error));
    }
  }, [adopt, leave, showSidebar]);

  const openProject = useCallback(
    async (root: string) => {
      const current = projectRef.current;
      if (current && current.root === root) {
        setStartOpen(false);
        return;
      }
      let next: ProjectSession;
      try {
        next = await ProjectSession.open(disk, root);
      } catch (error) {
        await showError(message(error));
        await disk.forgetProject(root);
        setRecent((await disk.recentProjects()).projects);
        return;
      }
      if (await leave('open another project')) await adopt({ project: next, node: null });
    },
    [adopt, leave],
  );

  const openFolder = useCallback(async () => {
    const root = await chooseProjectFolder();
    if (root) await openProject(root);
  }, [openProject]);

  /** A new single-script project from a script. */
  const importAs = useCallback(
    async (options: Parameters<typeof ProjectSession.createScript>[1], ask: boolean) => {
      if (!(await leave(ask ? 'import a script' : null))) return;
      const { project: p, script } = await ProjectSession.createScript(disk, options);
      await adopt({
        project: p,
        node: p.manifest.items[0]!,
        document: { kind: 'script', session: script, branch: null },
      });
    },
    [adopt, leave],
  );

  const importScript = useCallback(async () => {
    try {
      const file = await chooseImportFile(disk);
      if (!file) return;
      if (file.kind !== 'takes') {
        const text = await disk.readText(file.path);
        const content = file.kind === 'fdx' ? parseFdx(text) : parseFountain(text);
        const title = titleOf(content) || baseName(file.name);
        await importAs({ title, content, importedFrom: file.name }, true);
      } else {
        // A script from before projects, with its whole history.
        let store: LoroDocumentStore;
        try {
          store = LoroDocumentStore.open(await disk.readBytes(file.path));
        } catch (error) {
          throw new Error(`Couldn't open ${file.name}: ${message(error)}`, { cause: error });
        }
        const title = titleOf(store.read()) || baseName(file.name);
        await importAs({ title, store }, true);
      }
    } catch (error) {
      await showError(message(error));
    }
  }, [importAs]);

  const save = useCallback(async () => {
    const p = projectRef.current;
    if (!p) return;
    if (p.untitled) {
      await saveAs();
    } else {
      updateSummary(true);
      await docRef.current?.session.flush();
      await p.flush();
    }
    focusText();
  }, [focusText, saveAs, updateSummary]);

  // The project the app launched with; once, even when effects run twice.
  const launched = useRef(false);
  useEffect(() => {
    if (launched.current) return;
    launched.current = true;
    const open = launch.open;
    if (open) {
      const p = open.project;
      unlisten.current = listenTo(p, () => setTreeTick((t) => t + 1));
      if (open.node) rememberNode(p, open.node);
      void rememberProject(p).then((list) => list && setRecent(list));
      void p.summarizeMissing((node) => summarizeFile(p, node));
    }
    if (launch.problem) void showError(launch.problem);
  }, [launch]);

  // ---- The tree -----------------------------------------------------------------

  const names = useMemo(
    () => project?.names() ?? { characters: [], locations: [] },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- treeTick marks summary changes
    [project, treeTick],
  );

  const statusOf = useCallback(
    (node: ProjectNode): RowStatus | null => {
      if (!project) return null;
      if (node.kind === 'episode') {
        if (doc?.node.id === node.id && navigator) {
          if (navigator.outline) return { text: 'Outline' };
          return navigator.empty
            ? { text: 'Empty', empty: true }
            : { text: pages(navigator.pageCount) };
        }
        const summary = project.summary(node);
        if (!summary) return null;
        if (summary.outline) return { text: 'Outline' };
        if (summary.empty) return { text: 'Empty', empty: true };
        return summary.pages ? { text: pages(summary.pages) } : null;
      }
      if (node.role === 'characters' && names.characters.length) {
        return { text: String(names.characters.length) };
      }
      if (node.role === 'locations' && names.locations.length) {
        return { text: String(names.locations.length) };
      }
      return null;
    },
    [doc, names, navigator, project],
  );

  /** Where a new episode goes: the open episode's season, else the last season. */
  const episodeParent = useCallback((): string | null => {
    const p = projectRef.current;
    const d = docRef.current;
    if (!p) return null;
    if (d?.kind === 'script') {
      const parent = pathTo(p.manifest, d.node.id).at(-2);
      if (parent) return parent.id;
    }
    return p.manifest.items.filter((n) => n.kind === 'season').at(-1)?.id ?? null;
  }, []);

  const add = useCallback(
    async (what: string, parent?: string | null) => {
      const p = projectRef.current;
      if (!p) return;
      try {
        // A new episode or note opens once named, so its file is named after it.
        if (what === 'episode') {
          const node = await p.addEpisode(parent !== undefined ? parent : episodeParent());
          fresh.current = node.id;
          setEditing(node.id);
        } else if (what === 'season') {
          setEditing((await p.addSeason()).id);
        } else if (what === 'folder') {
          setEditing((await p.addFolder(parent ?? null)).id);
        } else if (what === 'note') {
          const node = await p.addNote(parent ?? null);
          fresh.current = node.id;
          setEditing(node.id);
        }
      } catch (error) {
        await showError(message(error));
      }
    },
    [episodeParent],
  );

  /** The latest rename: a document added from the sidebar opens once it's done. */
  const renaming = useRef<Promise<void>>(Promise.resolve());
  const rename = useCallback(
    (id: string, title: string, number?: string) => {
      const p = projectRef.current;
      if (!p || !title.trim()) return;
      const done = (async () => {
        if (id === PROJECT_ROW) await p.update((m) => ({ ...m, title: title.trim() }));
        else await p.rename(id, title, number);
        // The recent list shows the project's title.
        if (!p.untitled) await remember(p);
      })().catch((error: unknown) => showError(message(error)));
      renaming.current = done;
    },
    [remember],
  );

  /** Opens a document just added and named, unless the writer went elsewhere meanwhile. */
  const openAdded = useCallback(
    async (id: string) => {
      const before = opened.current;
      await renaming.current;
      const p = projectRef.current;
      const node = p ? findNode(p.manifest, id) : null;
      if (node && opened.current === before) await openNode(node);
    },
    [openNode],
  );

  const remove = useCallback(
    async (node: ProjectNode) => {
      const p = projectRef.current;
      if (!p) return;
      const open = docRef.current;
      const containsOpen = open
        ? pathTo(p.manifest, open.node.id).some((n) => n.id === node.id)
        : false;
      await p.update((m) => trashNode(m, node.id));
      if (containsOpen) await openNode(firstNode(p));
    },
    [openNode],
  );

  /** Exports an episode: the open one as it is now (on its branch), any other from main. */
  const exportNode = useCallback(async (node: ProjectNode, format: ExportFormat) => {
    const p = projectRef.current;
    if (!p) return;
    const open = docRef.current?.kind === 'script' ? docRef.current : null;
    const isOpen = open?.node.id === node.id;
    try {
      const store = isOpen ? open.session.store : await p.readScript(node, null);
      const content = store.read();
      const label = nodeLabel(findNode(p.manifest, node.id) ?? node);
      let title = p.manifest.kind === 'script' ? titleOf(content) || label : label;
      const branch = isOpen && open.branch && p.branches(node).find((b) => b.id === open.branch);
      if (branch) title += ` (${branch.name})`;
      await exportScript(disk, format, content, store.settings(), title);
    } catch (error) {
      await showError(`Couldn't export: ${message(error)}`);
    }
  }, []);

  /** Exports the script on screen, if there is one. */
  const exportOpen = useCallback(
    (format: ExportFormat) => {
      const open = docRef.current;
      if (open?.kind === 'script' && !startOpen) void exportNode(open.node, format);
    },
    [exportNode, startOpen],
  );

  const openPreferences = useCallback(() => {
    if (document.querySelector('dialog[open]')) return;
    const open = docRef.current;
    setPrefs({ settings: open?.kind === 'script' ? open.session.store.settings() : null });
  }, []);

  const restore = useCallback(async (id: string) => {
    if (id.startsWith(DELETED_BRANCH_ROW)) {
      const branch = id.slice(DELETED_BRANCH_ROW.length);
      return projectRef.current?.update((m) => restoreBranch(m, branch));
    }
    await projectRef.current?.update((m) => restoreNode(m, id));
  }, []);

  const menuItems = useMemo((): MenuItem[] => {
    if (!menu || !project) return [];
    const series = project.manifest.kind === 'series';
    const adding: MenuItem[] = [
      { id: 'add:episode', label: 'New episode' },
      ...(series ? [{ id: 'add:season', label: 'New season' }] : []),
      { id: 'add:folder', label: 'New folder' },
      { id: 'add:note', label: 'New note' },
    ];
    if (menu.kind === 'add') return adding;
    const { row } = menu;
    if (row.trashed) return [{ id: 'restore', label: 'Put back' }];
    if (row.id === PROJECT_ROW) {
      return [
        { id: 'rename', label: 'Rename project' },
        { ...adding[0]!, separated: true },
        ...adding.slice(1),
      ];
    }
    const node = row.node;
    if (!node) return [];
    if (node.children) {
      return [
        { id: 'rename', label: 'Rename' },
        { id: 'add-here:episode', label: 'New episode here' },
        { id: 'delete', label: 'Delete', separated: true },
      ];
    }
    return [
      { id: 'open', label: 'Open' },
      { id: 'rename', label: 'Rename' },
      ...(node.kind === 'episode'
        ? [
            { id: 'export:pdf', label: 'Export as PDF…', separated: true },
            { id: 'export:fountain', label: 'Export as Fountain…' },
            { id: 'export:fdx', label: 'Export as Final Draft…' },
          ]
        : []),
      { id: 'delete', label: 'Delete', separated: true },
    ];
  }, [menu, project]);

  const closeMenu = useCallback(() => setMenu(null), []);

  function chooseMenuItem(id: string) {
    const current = menu;
    setMenu(null);
    if (!current) return;
    if (id.startsWith('add:')) return void add(id.slice(4));
    if (current.kind !== 'row') return;
    const { row } = current;
    if (id === 'add-here:episode') return void add('episode', row.id);
    if (id === 'rename') return setEditing(row.id);
    if (id === 'open' && row.node) return void openNode(row.node);
    if (id === 'delete' && row.node) return void remove(row.node);
    if (id.startsWith('export:') && row.node) {
      return void exportNode(row.node, id.slice(7) as ExportFormat);
    }
    if (id === 'restore') return void restore(row.id);
  }

  // ---- Keyboard and window ----------------------------------------------------------

  // Cmd/Ctrl+N new script, +O the start screen, +S save, +Shift+S save as, +P a PDF, +\ the
  // sidebar; F6 between areas.
  const keys = useRef({
    newScript,
    newSeries,
    importScript,
    save,
    saveAs,
    project,
    startOpen,
    sidebarOpen,
    showSidebar,
    exportOpen,
    openPreferences,
  });
  useEffect(() => {
    keys.current = {
      newScript,
      newSeries,
      importScript,
      save,
      saveAs,
      project,
      startOpen,
      sidebarOpen,
      showSidebar,
      exportOpen,
      openPreferences,
    };
  });
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'F6' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        if (document.querySelector('.dialog, .menu')) return;
        event.preventDefault();
        const handle = scriptHandle.current ?? noteHandle.current;
        moveToRegion(event.shiftKey ? -1 : 1, {
          '.sidebar': () =>
            document
              .querySelector<HTMLElement>('.sidebar [role="treeitem"][tabindex="0"]')
              ?.focus(),
          '.element-toolbar': () => handle?.focusToolbar(),
          '.script-text': () => handle?.focusText(),
          '.note-text': () => handle?.focusText(),
        });
        return;
      }
      const k = keys.current;
      if (isShortcut(event, shortcuts.sidebar)) {
        event.preventDefault();
        if (!k.project || k.startOpen) return;
        // Not over a dialog or a menu, nor in focus mode, which shows the page only.
        if (document.querySelector('dialog[open], .menu, .app[data-focus]')) return;
        // Hiding the sidebar with the focus in it: the focus goes back to the text.
        if (k.sidebarOpen && document.activeElement?.closest('.sidebar')) {
          (scriptHandle.current ?? noteHandle.current)?.focusText();
        }
        k.showSidebar(!k.sidebarOpen);
        return;
      }
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = pressedKey(event);
      if (key === ',' && !event.shiftKey) {
        event.preventDefault();
        k.openPreferences();
      } else if (key === 'p' && !event.shiftKey) {
        // Print: a PDF of the open script (the browser's own print would print the window).
        event.preventDefault();
        if (!document.querySelector('dialog[open]')) k.exportOpen('pdf');
      } else if (key === 'n' && !event.shiftKey) {
        event.preventDefault();
        void k.newScript();
      } else if (key === 'o' && !event.shiftKey) {
        event.preventDefault();
        if (k.startOpen && k.project) setStartOpen(false);
        else setStartOpen(true);
      } else if (key === 's' && k.project && !k.startOpen) {
        event.preventDefault();
        void (event.shiftKey ? k.saveAs() : k.save());
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // The macOS menu bar.
  useEffect(() => {
    const commands: MenuCommands = {
      'new-series': () => void keys.current.newSeries(),
      import: () => void keys.current.importScript(),
      'export:fountain': () => keys.current.exportOpen('fountain'),
      'export:fdx': () => keys.current.exportOpen('fdx'),
    };
    return listenToMenu(commands);
  }, []);

  // Write what's pending before the window closes, and when the app goes to the background: it
  // may be quit from there. An untitled project stays and reopens.
  useEffect(() => {
    const flush = async () => {
      updateSummary(true);
      await docRef.current?.session.flush();
      await projectRef.current?.flush();
    };
    if (isTauri()) {
      const onBlur = () => void flush();
      window.addEventListener('blur', onBlur);
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void getCurrentWindow()
        .onCloseRequested(flush)
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        });
      return () => {
        window.removeEventListener('blur', onBlur);
        cancelled = true;
        unlisten?.();
      };
    }
    const onUnload = () => void flush();
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
  }, [updateSummary]);

  // ---- Drawing ----------------------------------------------------------------------

  const closeStart = useCallback(() => {
    setStartOpen(false);
    requestAnimationFrame(focusText);
  }, [focusText]);

  const preferencesDialog = prefs && (
    <PreferencesDialog
      theme={preference}
      onTheme={chooseTheme}
      script={
        prefs.settings && {
          settings: prefs.settings,
          onChange: (settings) => {
            scriptHandle.current?.setSettings(settings);
            setPrefs({ settings });
          },
        }
      }
      onClose={() => {
        setPrefs(null);
        requestAnimationFrame(focusText);
      }}
    />
  );

  if (!project || startOpen) {
    return (
      <div className="app">
        <TitleBar breadcrumb={[]} theme={theme} onToggleTheme={toggleTheme} />
        <StartScreen
          recent={recent}
          onNewScript={() => void newScript()}
          onNewSeries={() => void newSeries()}
          onOpenFolder={() => void openFolder()}
          onImport={() => void importScript()}
          onOpenRecent={(entry) => void openProject(entry.path)}
          onForget={(entry) =>
            void disk
              .forgetProject(entry.path)
              .then(() => disk.recentProjects())
              .then((list) => setRecent(list.projects))
          }
          onClose={project ? closeStart : null}
        />
        {preferencesDialog}
      </div>
    );
  }

  const manifest = project.manifest;
  const trail = doc ? pathTo(manifest, doc.node.id) : [];
  const ancestors = trail.slice(0, -1).map(nodeLabel);
  const breadcrumb =
    manifest.kind === 'series' || doc?.kind === 'note' ? [manifest.title, ...ancestors] : ancestors;
  const scenes =
    doc?.kind === 'script' && scenesShown && navigator
      ? {
          title: doc.node.number ? `Scenes · ${doc.node.number}` : 'Scenes',
          count: navigator.scenes.length,
          list: (
            <SceneList
              scenes={navigator.scenes}
              storylines={navigator.storylines}
              active={navigator.active}
              onJump={(id) => scriptHandle.current?.jumpToScene(id)}
              onMove={(id, before) => scriptHandle.current?.moveScene(id, before)}
              onUndo={() => scriptHandle.current?.undo()}
              onRedo={() => scriptHandle.current?.redo()}
            />
          ),
        }
      : null;

  const sidebar = sidebarOpen ? (
    <Sidebar
      addOpen={menu?.kind === 'add'}
      onAdd={(at) => setMenu({ kind: 'add', at })}
      tree={
        <ProjectTree
          manifest={manifest}
          openId={doc?.node.id ?? null}
          statusOf={statusOf}
          editing={editing}
          onEditingChange={(id) => {
            setEditing(id);
            const added = fresh.current;
            if (id !== null || !added) return;
            fresh.current = null;
            void openAdded(added);
          }}
          onOpen={(node) => void openNode(node)}
          onRename={rename}
          onDelete={(node) => void remove(node)}
          onRestore={(id) => void restore(id)}
          onMove={(id, parent, index) =>
            void projectRef.current?.update((m) => moveNode(m, id, parent, index))
          }
          onContextMenu={(row, at) => setMenu({ kind: 'row', row, at })}
        />
      }
      scenes={scenes}
    />
  ) : null;

  const chrome: WindowChrome = {
    breadcrumb,
    breadcrumbTitle: doc && !project.untitled ? project.documentPath(doc.node) : undefined,
    theme,
    onToggleTheme: toggleTheme,
    sidebarOpen,
    onToggleSidebar: () => showSidebar(!sidebarOpen),
    sidebar,
    historyOpen,
    onHistoryOpen: setHistoryOpen,
    autoFocus: editing === null,
    onPreferences: openPreferences,
  };

  return (
    <>
      {doc?.kind === 'script' ? (
        <ScriptWindow
          key={doc.key}
          chrome={chrome}
          session={doc.session}
          name={nodeLabel(findNode(manifest, doc.node.id) ?? doc.node)}
          useTitlePage={manifest.kind === 'script'}
          handle={scriptHandle}
          onNavigator={setNavigator}
          scenesShown={sidebarOpen && scenesShown}
          onToggleScenes={() => {
            if (!sidebarOpen) {
              showSidebar(true);
              setScenesShown(true);
            } else {
              setScenesShown(!scenesShown);
            }
          }}
          onSaved={() => updateSummary(false)}
          importFountain={(text, name) =>
            importAs(
              {
                title: titleOf(parseFountain(text)) || baseName(name),
                content: parseFountain(text),
                importedFrom: name,
              },
              false,
            )
          }
          branches={findNode(manifest, doc.node.id)?.branches ?? NO_BRANCHES}
          branch={doc.branch}
          branchProblem={branchProblem}
          onSwitchBranch={switchBranch}
          onNewBranch={newBranch}
          onRenameBranch={renameOpenBranch}
          onDeleteBranch={deleteOpenBranch}
          readBranch={readBranch}
        />
      ) : doc?.kind === 'note' ? (
        <NoteWindow
          key={doc.key}
          chrome={chrome}
          session={doc.session}
          name={nodeLabel(findNode(manifest, doc.node.id) ?? doc.node)}
          handle={noteHandle}
          onSaved={() => updateSummary(false)}
        />
      ) : (
        <div className="app">
          <TitleBar
            breadcrumb={[manifest.title]}
            theme={theme}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={chrome.onToggleSidebar}
            onToggleTheme={toggleTheme}
          />
          <div className="app-main">
            {sidebar}
            <main className="app-content nothing-open">
              Choose an episode or a note in the sidebar.
            </main>
          </div>
        </div>
      )}
      {preferencesDialog}
      {menu && menuItems.length > 0 && (
        <Menu
          label={menu.kind === 'add' ? 'Add to project' : 'Project item'}
          items={menuItems}
          at={menu.at}
          onSelect={chooseMenuItem}
          onClose={closeMenu}
        />
      )}
    </>
  );
}
