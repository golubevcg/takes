/**
 * The window around an open script: title bar, sidebar, the script on its pages,
 * the History panel and the compare view, the status bar. The project around it
 * (which script, the sidebar's tree, saving the project) is App's business.
 */
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import type { DocumentStore, Snapshot, Version } from '../document/store';
import type { BlockChange } from '../editor/convert';
import type { EditorSnapshot, ScriptEditorController } from '../editor/controller';
import { isOutlineDoc, type SceneEntry } from '../editor/scenes';
import { ScriptView } from '../editor/ScriptView';
import { showError } from '../files/files';
import { BranchDialog, CombineDialog } from '../history/BranchDialog';
import { compareSheets, type CompareSheet } from '../history/compare';
import { CompareBar, CompareView, type CompareChoice } from '../history/CompareView';
import { HistoryPanel, type BranchChip } from '../history/HistoryPanel';
import { MergeView } from '../history/MergeView';
import {
  changesLabel,
  formatWhen,
  historyPoints,
  otherPointKey,
  pointLabel,
  type HistoryPoint,
  type Lane,
} from '../history/points';
import { SnapshotDialog } from '../history/SnapshotDialog';
import { MAIN_BRANCH, type BranchEntry } from '../project/manifest';
import type { ScriptSession } from '../project/project';
import { changedSceneCount, diffScenes, takeScene } from '../screenplay/diff';
import { elementInfo, TOOLBAR_ELEMENTS, type ElementType } from '../screenplay/elements';
import { applyMerge, planMerge, type MergeChoice, type MergePlan } from '../screenplay/merge';
import type { Idea, ScriptBlock, ScriptSettings, Storyline } from '../screenplay/model';
import { ElementToolbar, type PanelId, type ToolbarItem } from '../shell/ElementToolbar';
import { Menu, type MenuItem } from '../shell/Menu';
import { isMac } from '../shell/platform';
import { isShortcut, shortcuts } from '../shell/shortcuts';
import { FindBar } from '../shell/FindBar';
import { FocusChrome } from '../shell/FocusChrome';
import { StatusBar } from '../shell/StatusBar';
import { setTypewriter, useTypewriter } from '../shell/typewriter';
import { TitleBar } from '../shell/TitleBar';
import { Workspace } from '../shell/Workspace';
import { Timeline, type TimelineEditor } from '../timeline/Timeline';
import { installDevHook } from './dev';
import { saveStateLabel, SAVE_STATE_HINT, type DocumentHandle, type WindowChrome } from './window';

const ELEMENT_ITEMS: ToolbarItem[] = TOOLBAR_ELEMENTS.map((type) => {
  const info = elementInfo(type);
  return { id: type, label: info.label, code: info.code };
});

/** The title page's Title, if it has one. */
function titlePageTitle(session: ScriptSession): string {
  const title = session.store.read().titlePage.find((f) => f.key.toLowerCase() === 'title');
  return title?.lines.join(' ').trim() ?? '';
}

function latestSnapshot(session: ScriptSession): Snapshot | undefined {
  return session.store.snapshots().at(-1);
}

/** What changes are measured against: the latest snapshot, or the script as it began. */
function baselineOf(session: ScriptSession): ScriptBlock[] {
  const { store } = session;
  return store.readAt(latestSnapshot(session)?.version ?? store.origin()).blocks;
}

interface Comparison {
  a: string;
  b: string;
  sheets: CompareSheet[];
}

/** A point a comparison can use. */
interface Choice {
  /** Null: now. */
  version: Version | null;
  label: string;
  point: HistoryPoint | null;
  /** A point of another branch (or that branch as it is now): which branch, and its store. */
  branch?: string | null;
  store?: DocumentStore;
}

/** A branch being brought into the one open. */
interface Merging {
  /** The branch coming in: its id, or null for main. */
  source: string | null;
  other: DocumentStore;
  plan: MergePlan;
  choices: ReadonlyMap<string, MergeChoice>;
  active: string | null;
  combining: string | null;
  /** This branch holds everything in the other already. */
  nothing: boolean;
  /** Snapshots the other brings. */
  snapshots: number;
}

interface PopupMenu {
  label: string;
  items: MenuItem[];
  at: { x: number; y: number };
  onSelect: (id: string) => void;
  /** Gets the focus back if the menu closes without a choice. */
  opener: HTMLElement | null;
}

export interface Navigator {
  scenes: readonly SceneEntry[];
  /** The script's storylines, for the scenes' colours. */
  storylines: readonly Storyline[];
  /** The scene the caret is in. */
  active: string | null;
  pageCount: number;
  /** Nothing written yet. */
  empty: boolean;
  /** Planned (cards, scene headings), nothing else written yet. */
  outline: boolean;
}

/** What App can ask of the open script. */
/** Whether the status bar shows the word count (`localStorage`). */
const WORDS_KEY = 'takes.words';

export interface ScriptHandle extends DocumentHandle {
  jumpToScene(id: string): void;
  moveScene(id: string, before: string | null): void;
  /** From outside the text (the scene navigator), in the script's one history. */
  undo(): void;
  redo(): void;
  /** Preferences changed the script's settings: saved with it, and shown at once. */
  setSettings(settings: ScriptSettings): void;
}

export interface ScriptWindowProps {
  chrome: WindowChrome;
  session: ScriptSession;
  /** The last crumb: the title page's Title is preferred when `useTitlePage`. */
  name: string;
  useTitlePage: boolean;
  handle: Ref<ScriptHandle>;
  /** The scene list and page count changed. */
  onNavigator: (navigator: Navigator) => void;
  scenesShown: boolean;
  onToggleScenes: () => void;
  onSaved: (at: number) => void;
  /** Development: a script loaded by the end-to-end tests. */
  importFountain: (text: string, name: string) => Promise<void>;
  /** The episode's branches besides main. */
  branches: readonly BranchEntry[];
  /** The branch open: its id, or null for main. */
  branch: string | null;
  /** Why a branch can't be called that, or null; `except` is one being renamed. */
  branchProblem: (name: string, except?: string) => string | null;
  /** Opens another branch of the script in place of this one. */
  onSwitchBranch: (branch: string | null) => Promise<void>;
  /** Starts a branch from this one, as it is now or at `version`, and opens it. */
  onNewBranch: (name: string, version?: Version) => Promise<void>;
  onRenameBranch: (branch: string, name: string) => Promise<void>;
  /** Moves a branch to the bin, switching to main first if it is the one open. */
  onDeleteBranch: (branch: string) => Promise<void>;
  /** Another branch as it is on disk: to compare with, or to bring in. */
  readBranch: (branch: string | null) => Promise<DocumentStore>;
}

const START_KEY = 'start';

export function ScriptWindow(props: ScriptWindowProps) {
  const { chrome, session, handle } = props;
  const store = session.store;
  const [snapshot, setSnapshot] = useState<EditorSnapshot | null>(null);
  const [lastSaved, setLastSaved] = useState<number | null>(session.lastSaved);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Bumped when history may have changed (saves, snapshots). */
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [changedScenes, setChangedScenes] = useState(0);
  // The Notes button only toggles for now (notes beside a script come later).
  const [openPanels, setOpenPanels] = useState<ReadonlySet<PanelId>>(new Set());
  const [timelineFull, setTimelineFull] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [wordsShown, setWordsShown] = useState(
    () => window.localStorage.getItem(WORDS_KEY) === 'shown',
  );
  /** Find and replace, while open: what it started with. */
  const [finding, setFinding] = useState<{ initial: string } | null>(null);
  const findFocus = useRef<(() => void) | null>(null);
  const typewriter = useTypewriter();
  // The timeline's storylines and ideas: kept by the store, outside the script's text.
  const [storylines, setStorylines] = useState<readonly Storyline[]>(() => store.storylines());
  const [ideas, setIdeas] = useState<readonly Idea[]>(() => store.ideas());
  const storylinesNow = useRef(storylines);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [activeScene, setActiveScene] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ version?: Version; of: string | null } | null>(null);
  const [branchDialog, setBranchDialog] = useState<
    { kind: 'new'; from: string; version?: Version } | { kind: 'rename'; branch: string } | null
  >(null);
  const [combine, setCombine] = useState<HistoryPoint[] | null>(null);
  const [menu, setMenu] = useState<PopupMenu | null>(null);
  const [merge, setMerge] = useState<Merging | null>(null);
  /** The other branches as they are on disk, while History is open. */
  const [others, setOthers] = useState<ReadonlyMap<string | null, DocumentStore>>(new Map());

  const controller = useRef<ScriptEditorController | null>(null);
  const focusToolbar = useRef<(() => void) | null>(null);
  const editorScroll = useRef(0);
  const dirty = snapshot?.dirty ?? false;
  const historyOpen = chrome.historyOpen;

  /** The next draft number across the episode: one more than the highest on any branch. */
  const nextDraft = useMemo(
    () => Math.max(store.nextDraft(), ...[...others.values()].map((o) => o.nextDraft())),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks history changes
    [others, store, tick],
  );

  // Focus mode gives way to a comparison or a merge, which take the page's place.
  const focusOn = focusMode && !comparison && !merge;
  const latest = useRef({ comparison, dialog, focusOn, historyOpen, merge, nextDraft, props });
  useEffect(() => {
    latest.current = { comparison, dialog, focusOn, historyOpen, merge, nextDraft, props };
  });

  useEffect(() => {
    controller.current?.showWords(wordsShown);
  }, [wordsShown]);

  useEffect(() => {
    const c = controller.current;
    if (!c) return;
    c.setFocusMode(focusOn, typewriter);
    if (!focusOn) return;
    // Going full screen, or any other resize, moves the caret's line: back to the middle.
    const center = () => c.centerCaret();
    window.addEventListener('resize', center);
    return () => window.removeEventListener('resize', center);
  }, [focusOn, typewriter]);

  const leaveFocusMode = useCallback(() => {
    setFocusMode(false);
    requestAnimationFrame(() => controller.current?.focus());
  }, []);

  /** Counts the scenes edited since the latest snapshot, for the History panel. */
  const recount = useCallback(() => {
    const c = controller.current;
    if (!c || !latest.current.historyOpen) return;
    setChangedScenes(c.snapshot.dirty ? changedSceneCount(c.baseline, c.blocks) : 0);
    setNow(Date.now());
  }, []);

  const bump = useCallback(() => setTick((t) => t + 1), []);

  // Hear about this script's saves while it is shown.
  useEffect(
    () =>
      session.listen({
        onSaved: (at) => {
          setLastSaved(at);
          setSaveError(null);
          bump();
          recount();
          latest.current.props.onSaved(at);
        },
        onError: setSaveError,
      }),
    [bump, recount, session],
  );

  useImperativeHandle(
    handle,
    () => ({
      focusText: () => controller.current?.focus(),
      focusToolbar: () => focusToolbar.current?.(),
      jumpToScene: (id) => controller.current?.jumpToScene(id),
      moveScene: (id, before) => controller.current?.moveScene(id, before),
      // A merge starts from the script as it is.
      undo: () => void (latest.current.merge || controller.current?.undo()),
      redo: () => void (latest.current.merge || controller.current?.redo()),
      setSettings: (settings) => {
        store.setSettings(settings);
        controller.current?.setSettings(settings);
      },
    }),
    [store],
  );

  // Tell App when the scene list, the current scene or the page count change.
  const lastNavigator = useRef<Navigator | null>(null);
  const report = useCallback((next: EditorSnapshot) => {
    // Only a one-page script can be empty; don't read a long one on every keystroke.
    const doc = controller.current?.view.state.doc;
    const empty = next.caret.pageCount === 1 && !!doc && doc.textContent.trim() === '';
    const nav: Navigator = {
      scenes: next.scenes,
      storylines: storylinesNow.current,
      active: next.caret.scene?.id ?? null,
      pageCount: next.caret.pageCount,
      empty,
      // Stops at the first line of writing, so it costs nothing in a written script.
      outline: !!doc && isOutlineDoc(doc),
    };
    const last = lastNavigator.current;
    if (
      last &&
      last.scenes === nav.scenes &&
      last.storylines === nav.storylines &&
      last.active === nav.active &&
      last.pageCount === nav.pageCount &&
      last.empty === nav.empty &&
      last.outline === nav.outline
    ) {
      return;
    }
    lastNavigator.current = nav;
    latest.current.props.onNavigator(nav);
  }, []);

  // Recount edited scenes when the script starts or stops differing from the latest snapshot.
  const lastDirty = useRef<boolean | null>(null);
  const onUpdate = useCallback(
    (next: EditorSnapshot) => {
      setSnapshot(next);
      report(next);
      if (next.dirty !== lastDirty.current) {
        lastDirty.current = next.dirty;
        recount();
      }
    },
    [recount, report],
  );

  const onChange = useCallback(
    (change: BlockChange) => store.replaceBlocks(change.from, change.to, change.blocks),
    [store],
  );

  // ---- Timeline -----------------------------------------------------------------

  const timelineOpen = openPanels.has('timeline') && !comparison && !merge;

  // Only while the timeline is shown does every change work out what it needs.
  useEffect(() => {
    controller.current?.showTimeline(timelineOpen);
  }, [timelineOpen]);

  const updateStorylines = useCallback(
    (next: readonly Storyline[]) => {
      store.setStorylines(next);
      storylinesNow.current = next;
      setStorylines(next);
      const c = controller.current;
      if (c) report(c.snapshot);
    },
    [report, store],
  );

  const updateIdeas = useCallback(
    (next: readonly Idea[]) => {
      store.setIdeas(next);
      setIdeas(next);
    },
    [store],
  );

  /** The editor's timeline steps, for the timeline (the controller comes and goes). */
  const timelineEditor = useMemo<TimelineEditor>(
    () => ({
      moveScene: (id, before, fields) => controller.current?.moveScene(id, before, fields),
      setSceneFields: (id, fields) => controller.current?.setSceneFields(id, fields),
      addCard: (card, before) => controller.current?.addCard(card, before),
      removeTimelineItem: (id) => controller.current?.removeTimelineItem(id),
      addAct: (act, before) => controller.current?.addAct(act, before),
      renameAct: (id, name) => controller.current?.renameAct(id, name),
      undo: () => controller.current?.undo() ?? false,
      redo: () => controller.current?.redo() ?? false,
    }),
    [],
  );

  /** Leaves the full-screen timeline first, so the page is there to go to. */
  const toPage = useCallback(
    (then: (c: ScriptEditorController) => void) => {
      const c = controller.current;
      if (!c) return;
      if (!timelineFull) return then(c);
      setTimelineFull(false);
      requestAnimationFrame(() => then(c));
    },
    [timelineFull],
  );

  const onReady = useCallback(
    (c: ScriptEditorController | null) => {
      controller.current = c;
      if (!c) return;
      const { blocks } = store.read();
      c.load(blocks, store.settings(), baselineOf(session));
      c.showWords(window.localStorage.getItem(WORDS_KEY) === 'shown');
      // An empty script gets a scene heading to type in; the store must have it too.
      if (!blocks.some((b) => b.type !== 'comment'))
        store.replaceBlocks(0, blocks.length, c.blocks);
      installDevHook(c, {
        document: () => store.read(),
        importFountain: (text, name) => latest.current.props.importFountain(text, name),
      });
    },
    [session, store],
  );

  // ---- History ------------------------------------------------------------------

  const points = useMemo(
    () => (historyOpen ? historyPoints(store) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks history changes
    [historyOpen, store, tick],
  );
  const latestSnap = useMemo(
    () => latestSnapshot(session),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks history changes
    [session, tick],
  );
  // Reading the title page reads the store: once per save, not per keystroke.
  const name = useMemo(
    () => (props.useTitlePage ? titlePageTitle(session) || props.name : props.name),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks saves
    [props.useTitlePage, props.name, session, tick],
  );

  // Keep "autosaved 2 min ago" current while the panel is open.
  useEffect(() => {
    if (!historyOpen) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [historyOpen]);

  // ---- Branches -------------------------------------------------------------------

  const branchName = (id: string | null) =>
    id === null ? MAIN_BRANCH : (props.branches.find((b) => b.id === id)?.name ?? 'another branch');
  const currentName = branchName(props.branch);
  const chips: BranchChip[] = [
    { id: null, name: MAIN_BRANCH },
    ...props.branches.map((b) => ({ id: b.id, name: b.name })),
  ];

  // Read the other branches from disk, to number drafts and to list and compare them.
  // Only this one is open, so they don't change meanwhile.
  const branchIds = props.branches.map((b) => b.id).join(' ');
  useEffect(() => {
    let live = true;
    const { branch, branches, readBranch } = latest.current.props;
    const ids = [null, ...branches.map((b) => b.id)].filter((id) => id !== branch);
    void Promise.allSettled(ids.map((id) => readBranch(id))).then((results) => {
      if (!live) return;
      // One that can't be read is left out of the list.
      const map = new Map<string | null, DocumentStore>();
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') map.set(ids[i] ?? null, r.value);
      });
      // No branches, then or now: nothing to change.
      setOthers((current) => (current.size || map.size ? map : current));
    });
    return () => {
      live = false;
    };
  }, [branchIds]);

  /** The other branches' points this one doesn't hold, on lanes beside its own. */
  const lanes = useMemo<Lane[]>(
    () => {
      if (!historyOpen) return [];
      const list: Lane[] = [];
      for (const [id, other] of others) {
        const own = historyPoints(other).filter((p) => !store.holds(p.version));
        if (!own.length) continue;
        // Main parted from this branch when this branch began.
        const entry = props.branches.find((b) => b.id === (id ?? props.branch));
        list.push({
          branch: id,
          points: own,
          from: store.commonVersion(other),
          startedAt: entry?.createdAt ?? 0,
        });
      }
      return list;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick marks history changes
    [historyOpen, others, props.branch, props.branches, store, tick],
  );

  /** Every point a comparison can use, by key: the listed points and the script's start. */
  const choices = useMemo(() => {
    const map = new Map<string, Choice>();
    // "main · Now" once there are branches to tell apart.
    const nowLabel = props.branches.length ? `${branchName(props.branch)} · Now` : 'Now';
    map.set('now', { version: null, label: nowLabel, point: null });
    for (const p of points)
      map.set(p.key, { version: p.version, label: pointLabel(p, now), point: p });
    const origin = store.origin();
    if (![...map.values()].some((c) => c.version === origin)) {
      const imported = store.importedFrom();
      map.set(START_KEY, {
        version: origin,
        label: imported ? `Imported from ${imported}` : 'New script',
        point: null,
      });
    }
    // The other branches as they are now, and the points of theirs on the lanes.
    for (const [id, other] of others) {
      const label = branchName(id);
      map.set(otherPointKey(id, 'now'), {
        version: other.version(),
        label,
        point: null,
        branch: id,
        store: other,
      });
      for (const p of lanes.find((l) => l.branch === id)?.points ?? []) {
        map.set(otherPointKey(id, p.key), {
          version: p.version,
          label: `${label} · ${pointLabel(p, now)}`,
          point: p,
          branch: id,
          store: other,
        });
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- branchName reads props.branches
  }, [points, store, now, others, lanes, props.branch, props.branches]);

  const readCache = useRef(new Map<string, ScriptBlock[]>());
  const blocksOf = useCallback(
    (key: string): ScriptBlock[] => {
      const choice = choices.get(key);
      if (!choice?.version) return controller.current?.blocks ?? [];
      // A version reads the same on every line that holds it.
      let blocks = readCache.current.get(choice.version);
      if (!blocks) {
        blocks = (choice.store ?? store).readAt(choice.version).blocks;
        readCache.current.set(choice.version, blocks);
      }
      return blocks;
    },
    [choices, store],
  );

  /** Shows two versions side by side in the compare view, or (null) goes back to writing. */
  const startComparing = useCallback(
    (next: { a: string; b: string } | null) => {
      const workspace = document.querySelector('.workspace');
      if (next && !latest.current.comparison && workspace)
        editorScroll.current = workspace.scrollTop;
      if (!next) {
        setComparison(null);
        requestAnimationFrame(() => {
          const ws = document.querySelector('.workspace');
          if (ws) ws.scrollTop = editorScroll.current;
          controller.current?.focus();
        });
        return;
      }
      const sheets = compareSheets(blocksOf(next.a), blocksOf(next.b), store.settings());
      setComparison({ ...next, sheets });
      setActiveScene(sheets[0]?.scene.id ?? null);
    },
    [blocksOf, store],
  );

  /** Compares now with a point of this branch, or (`branch`) of another. */
  function select(point: HistoryPoint | 'now', branch?: string | null) {
    const key =
      point === 'now' ? 'now' : branch === undefined ? point.key : otherPointKey(branch, point.key);
    if (comparison?.b === key) return startComparing(null);
    if (!choices.has(key)) return;
    if (key === 'now') {
      const base = latestSnap
        ? `snapshot:${latestSnap.id}`
        : [...choices.keys()].find((k) => choices.get(k)?.version === store.origin());
      return startComparing({ a: base ?? START_KEY, b: 'now' });
    }
    startComparing({ a: 'now', b: key });
  }

  const restore = useCallback(
    (scope: 'scene' | 'version') => {
      const c = controller.current;
      if (!c || !comparison || comparison.b === 'now') return;
      const target = blocksOf(comparison.b);
      if (scope === 'version') {
        c.replaceContent(target);
        const version = choices.get(comparison.b)?.version;
        const old = version ? store.readAt(version) : null;
        if (old && JSON.stringify(old.titlePage) !== JSON.stringify(store.read().titlePage)) {
          store.setTitlePage(old.titlePage);
        }
        // The timeline's storylines and ideas as they were then, too.
        if (old) {
          updateStorylines(old.storylines ?? []);
          updateIdeas(old.ideas ?? []);
        }
      } else {
        const current = c.blocks;
        const scene = diffScenes(current, target).find((s) => s.id === activeScene);
        if (scene) c.replaceContent(takeScene(current, target, scene, 'a'));
      }
      startComparing(null);
      recount();
    },
    [
      activeScene,
      blocksOf,
      choices,
      comparison,
      recount,
      startComparing,
      store,
      updateIdeas,
      updateStorylines,
    ],
  );

  const saveSnapshot = useCallback(
    (snapshotName: string, draft: boolean, version?: Version) => {
      const c = controller.current;
      const made = store.createSnapshot(snapshotName, {
        draft: draft && latest.current.nextDraft,
        version,
        branch: latest.current.props.branch,
      });
      // The newest snapshot is what changes are measured against.
      if (c) c.setBaseline(version ? store.readAt(made.version).blocks : undefined);
      setDialog(null);
      bump();
      recount();
      // Back to the script once the dialog has closed (until then the page is inert).
      if (!comparison) requestAnimationFrame(() => c?.focus());
    },
    [bump, comparison, recount, store],
  );

  // Escape leaves a comparison; Cmd/Ctrl+Alt+S saves a snapshot, Cmd/Ctrl+T shows the timeline
  // and Cmd/Ctrl+H History (not while bringing a branch in).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // A dialog or a menu has Escape to itself.
      if (document.querySelector('dialog[open], .menu')) return;
      if (isShortcut(event, shortcuts.find)) {
        event.preventDefault();
        if (!latest.current.comparison && !latest.current.merge) find.current.open();
        return;
      }
      const again = event.key === 'F3' || (isMac && event.metaKey && event.code === 'KeyG');
      if (again && find.current.isOpen()) {
        event.preventDefault();
        controller.current?.findNext(event.shiftKey ? -1 : 1);
        return;
      }
      if (latest.current.focusOn) {
        // Escape leaves focus mode, unless it closes the suggestion list or Find first.
        const leave =
          (event.key === 'Escape' &&
            !document.querySelector('.autocomplete') &&
            !document.activeElement?.closest('.find-bar')) ||
          isShortcut(event, shortcuts.focusMode);
        if (leave) {
          event.preventDefault();
          event.stopPropagation();
          leaveFocusMode();
        }
        // The panels stay hidden in focus mode.
        if (leave || isShortcut(event, shortcuts.timeline) || isShortcut(event, shortcuts.history))
          return;
      }
      if (event.key === 'Escape' && latest.current.comparison) {
        event.preventDefault();
        startComparing(null);
        return;
      }
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (latest.current.merge) return;
      if (mod && event.altKey && event.code === 'KeyS' && !event.shiftKey) {
        event.preventDefault();
        setDialog({ of: null });
      } else if (isShortcut(event, shortcuts.focusMode)) {
        event.preventDefault();
        if (latest.current.comparison) return;
        setFocusMode(true);
        requestAnimationFrame(() => controller.current?.focus());
      } else if (isShortcut(event, shortcuts.timeline)) {
        event.preventDefault();
        toggle.current('timeline');
      } else if (isShortcut(event, shortcuts.history)) {
        event.preventDefault();
        toggle.current('history');
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [leaveFocusMode, startComparing]);

  /** Opens Find, with the selection when it is a few words; again, back to its field. */
  function openFind() {
    if (finding) return findFocus.current?.();
    const state = controller.current?.view.state;
    const selected = state ? state.doc.textBetween(state.selection.from, state.selection.to) : '';
    const short = selected.length <= 100 && !selected.includes('\n');
    setFinding({ initial: short ? selected : '' });
  }

  function closeFind() {
    setFinding(null);
    controller.current?.find(null);
    // After the bar is gone: WebKit moves the focus to the page when a focused field goes.
    requestAnimationFrame(() => controller.current?.focus());
  }

  const find = useRef({ open: openFind, isOpen: () => !!finding });
  useEffect(() => {
    find.current = { open: openFind, isOpen: () => !!finding };
  });

  const toggle = useRef(togglePanel);
  useEffect(() => {
    toggle.current = togglePanel;
  });
  function togglePanel(panel: PanelId) {
    if (panel === 'scenes') return props.onToggleScenes();
    if (panel !== 'history') {
      const next = new Set(openPanels);
      if (!next.delete(panel)) next.add(panel);
      if (panel === 'timeline') setTimelineFull(false);
      return setOpenPanels(next);
    }
    chrome.onHistoryOpen(!historyOpen);
    if (!historyOpen) {
      latest.current.historyOpen = true;
      recount();
    } else if (comparison) {
      startComparing(null);
    }
  }

  // ---- Branch actions -------------------------------------------------------------

  /** Back to the script once a menu or dialog has gone. */
  const refocus = () => requestAnimationFrame(() => controller.current?.focus());

  /** Compares now with another branch as it is now. */
  function compareBranch(id: string | null) {
    const key = otherPointKey(id, 'now');
    if (comparison?.b === key) return startComparing(null);
    if (choices.has(key)) startComparing({ a: 'now', b: key });
  }

  async function switchTo(id: string | null) {
    try {
      await props.onSwitchBranch(id);
    } catch (error) {
      await showError(error instanceof Error ? error.message : String(error));
    }
  }

  /** Works out what bringing `source` in would do, and shows it. */
  async function startMerge(source: string | null) {
    const c = controller.current;
    if (!c) return;
    let other: DocumentStore;
    try {
      other = await props.readBranch(source);
    } catch (error) {
      return showError(error instanceof Error ? error.message : String(error));
    }
    if (comparison) startComparing(null);
    const base = store.readAt(store.commonVersion(other)).blocks;
    const plan = planMerge(base, c.blocks, other.read().blocks);
    const have = new Set(store.snapshots().map((s) => s.id));
    setMerge({
      source,
      other,
      plan,
      choices: new Map(),
      active: (plan.scenes.find((s) => !s.auto) ?? plan.scenes[0])?.id ?? null,
      combining: null,
      nothing: store.holdsAll(other),
      snapshots: other.snapshots().filter((s) => !have.has(s.id)).length,
    });
  }

  /**
   * Finishes a merge: the script as decided, in one change Cmd/Ctrl+Z takes back;
   * the other branch's history alongside this one's; and a snapshot to mark it.
   */
  function finishMerge() {
    const c = controller.current;
    if (!c || !merge) return;
    const before = store.version();
    c.replaceContent(applyMerge(merge.plan, merge.choices));
    store.bringIn(merge.other, c.blocks);
    // Storylines and ideas come in as the two lines' edits combine.
    const lines = store.storylines();
    storylinesNow.current = lines;
    setStorylines(lines);
    setIdeas(store.ideas());
    store.createSnapshot(`Brought ${branchName(merge.source)} into ${currentName}`, {
      branch: props.branch,
      merged: { branch: merge.source, version: merge.other.version(), before },
    });
    c.setBaseline();
    setMerge(null);
    bump();
    recount();
    report(c.snapshot);
    refocus();
  }

  /** "Combine into one": a run of this branch's points (oldest first) as one snapshot. */
  function combineRun(run: readonly HistoryPoint[], snapshotName: string) {
    store.combineSnapshots(
      run.map((p) =>
        p.snapshot
          ? { snapshot: p.snapshot, version: p.version, time: p.time }
          : { version: p.version, time: p.time },
      ),
      snapshotName.trim() || 'Combined',
      props.branch,
    );
    setCombine(null);
    const keys = new Set(run.map((p) => p.key));
    if (comparison && (keys.has(comparison.a) || keys.has(comparison.b))) startComparing(null);
    controller.current?.setBaseline(baselineOf(session));
    bump();
    recount();
  }

  function openMenu(
    label: string,
    at: PopupMenu['at'],
    items: MenuItem[],
    onSelect: (id: string) => void,
  ) {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ label, at, items, onSelect, opener });
  }

  /** The branch pill: switch, start one, bring one in. */
  function branchMenu(at: PopupMenu['at']) {
    const others = chips.filter((c) => c.id !== props.branch);
    openMenu(
      'Branches',
      at,
      [
        ...chips.map((c) => ({
          id: `open:${c.id ?? ''}`,
          label: c.name,
          checked: c.id === props.branch,
        })),
        { id: 'new', label: 'New branch…', separated: true },
        ...others.map((c) => ({
          id: `bring:${c.id ?? ''}`,
          label: `Bring ${c.name} into ${currentName}…`,
        })),
      ],
      (item) => {
        if (item === 'new') return setBranchDialog({ kind: 'new', from: 'now' });
        const split = item.indexOf(':');
        const id = item.slice(split + 1) || null;
        if (item.startsWith('open:')) {
          if (id !== props.branch) void switchTo(id);
          else refocus();
        } else {
          void startMerge(id);
        }
      },
    );
  }

  /** Moves a branch to the bin (Deleted, in the sidebar), from where it can be put back. */
  async function deleteBranch(id: string) {
    const involved = [comparison?.a, comparison?.b].some(
      (key) => key !== undefined && choices.get(key)?.branch === id,
    );
    if (involved) startComparing(null);
    try {
      await props.onDeleteBranch(id);
    } catch (error) {
      await showError(error instanceof Error ? error.message : String(error));
    }
  }

  /** A branch chip in History. */
  function chipMenu(id: string | null, at: PopupMenu['at']) {
    const name = branchName(id);
    const own: MenuItem[] =
      id === null
        ? []
        : [
            { id: 'rename', label: 'Rename…', separated: true },
            { id: 'delete', label: 'Delete' },
          ];
    const items: MenuItem[] =
      id === props.branch
        ? [{ id: 'new', label: 'New branch from now…' }, ...own]
        : [
            { id: 'compare', label: 'Compare with now' },
            { id: 'switch', label: `Switch to ${name}` },
            { id: 'bring', label: `Bring ${name} into ${currentName}…`, separated: true },
            ...own,
          ];
    openMenu(name, at, items, (item) => {
      if (item === 'new') setBranchDialog({ kind: 'new', from: 'now' });
      if (item === 'compare' && comparison?.b !== otherPointKey(id, 'now')) compareBranch(id);
      if (item === 'switch') void switchTo(id);
      if (item === 'bring') void startMerge(id);
      if (item === 'rename' && id !== null) setBranchDialog({ kind: 'rename', branch: id });
      if (item === 'delete' && id !== null) void deleteBranch(id);
    });
  }

  /** A point of this branch in History. */
  function pointMenu(point: HistoryPoint, at: PopupMenu['at']) {
    openMenu(
      point.title,
      at,
      [
        { id: 'compare', label: 'Compare with now' },
        { id: 'branch', label: 'New branch from here…' },
      ],
      (item) => {
        if (item === 'compare' && comparison?.b !== point.key) select(point);
        if (item === 'branch')
          setBranchDialog({ kind: 'new', from: `“${point.title}”`, version: point.version });
      },
    );
  }

  const caret = snapshot?.caret;
  const element: ElementType = caret?.element ?? 'action';
  const scene = caret?.scene
    ? `Scene ${caret.scene.number}${caret.scene.heading ? ` · ${caret.scene.heading}` : ''}`
    : '';
  const a = comparison ? choices.get(comparison.a) : undefined;
  const b = comparison ? choices.get(comparison.b) : undefined;
  const bBranch = b?.branch;
  const shortName = (key: string, choice: typeof a) =>
    key === 'now'
      ? props.branches.length
        ? currentName
        : 'now'
      : (choice?.point?.title ?? choice?.label ?? '');
  const compareChoices: CompareChoice[] = [...choices].map(([key, c]) => ({ key, label: c.label }));
  const panelsPressed = new Set(openPanels);
  if (props.scenesShown) panelsPressed.add('scenes');
  if (historyOpen) panelsPressed.add('history');
  const edited =
    dirty && changedScenes > 0
      ? changedScenes === 1
        ? '1 scene edited'
        : `${changedScenes} scenes edited`
      : null;

  return (
    <div
      className="app"
      data-full-timeline={timelineOpen && timelineFull ? '' : undefined}
      data-focus={focusOn ? '' : undefined}
    >
      <TitleBar
        breadcrumb={[...chrome.breadcrumb, name]}
        breadcrumbTitle={chrome.breadcrumbTitle}
        // While bringing a branch in, the title bar says so and nothing else.
        branch={merge ? undefined : currentName}
        onBranchMenu={branchMenu}
        saveState={merge ? 'Merging…' : saveStateLabel(dirty, latestSnap, saveError)}
        saveStateTitle={saveError ?? SAVE_STATE_HINT}
        theme={chrome.theme}
        sidebarOpen={chrome.sidebarOpen}
        onToggleSidebar={chrome.onToggleSidebar}
        onToggleTheme={chrome.onToggleTheme}
        onFind={merge || comparison ? undefined : openFind}
        onFocusMode={
          merge || comparison
            ? undefined
            : () => {
                setFocusMode(true);
                requestAnimationFrame(() => controller.current?.focus());
              }
        }
      />
      <div className="app-main">
        {chrome.sidebar}
        <div className="app-content">
          {comparison && (
            <CompareBar
              choices={compareChoices}
              a={comparison.a}
              b={comparison.b}
              aName={shortName(comparison.a, a)}
              bName={shortName(comparison.b, b)}
              onChange={(side, key) =>
                startComparing({ a: comparison.a, b: comparison.b, [side]: key })
              }
              onSwap={() => startComparing({ a: comparison.b, b: comparison.a })}
              canRestore={comparison.b !== 'now'}
              hasScene={comparison.sheets.length > 0}
              onRestoreScene={() => restore('scene')}
              onRestoreVersion={() => restore('version')}
              onKeepAsSnapshot={
                b?.point?.kind === 'session' && bBranch === undefined
                  ? () => setDialog({ version: b.version ?? undefined, of: b.label })
                  : null
              }
              branch={
                bBranch === undefined
                  ? null
                  : {
                      current: currentName,
                      name: branchName(bBranch),
                      onTakeScene: () => restore('scene'),
                      onSwitch: () => void switchTo(bBranch),
                    }
              }
            />
          )}
          <Workspace
            hidden={comparison !== null || merge !== null}
            pageCount={caret?.pageCount ?? 1}
            toolbar={
              <ElementToolbar
                items={ELEMENT_ITEMS}
                current={element}
                openPanels={panelsPressed}
                onSelect={(type) => controller.current?.setElement(type as ElementType)}
                onTogglePanel={togglePanel}
                onEscape={() => controller.current?.focus()}
                focusRef={focusToolbar}
              />
            }
          >
            <ScriptView
              initialBlocks={[]}
              onReady={onReady}
              onUpdate={onUpdate}
              onChange={onChange}
              onEscape={() => focusToolbar.current?.()}
              autoFocus={chrome.autoFocus}
            />
          </Workspace>
          {finding && !comparison && !merge && (
            <FindBar
              initial={finding.initial}
              result={snapshot?.find ?? null}
              focusRef={findFocus}
              onFind={(query) => controller.current?.find(query)}
              onNext={(direction) => controller.current?.findNext(direction)}
              onReplace={(text) => controller.current?.replace(text)}
              onReplaceAll={(text) => controller.current?.replaceAll(text)}
              onClose={closeFind}
            />
          )}
          {comparison && (
            <section className="workspace compare-workspace" aria-label="Comparison">
              <CompareView
                sheets={comparison.sheets}
                active={activeScene}
                onActivate={setActiveScene}
              />
            </section>
          )}
          {merge && (
            <MergeView
              plan={merge.plan}
              choices={merge.choices}
              active={merge.active}
              combining={merge.combining}
              target={{ name: currentName, when: `You · ${formatWhen(store.lastEdited())}` }}
              source={{
                name: branchName(merge.source),
                when: `You · ${formatWhen(merge.other.lastEdited())}`,
              }}
              snapshots={merge.snapshots}
              nothing={merge.nothing}
              settings={store.settings()}
              onActivate={(id) => setMerge({ ...merge, active: id, combining: null })}
              onChoose={(id, choice) =>
                setMerge({ ...merge, choices: new Map(merge.choices).set(id, choice) })
              }
              onCombine={(id) => setMerge({ ...merge, active: id, combining: id })}
              onCombined={(id, blocks) =>
                setMerge({
                  ...merge,
                  choices: new Map(merge.choices).set(id, { take: 'combined', blocks }),
                  combining: null,
                })
              }
              onCancelCombine={() => setMerge({ ...merge, combining: null })}
              onFinish={finishMerge}
              onCancel={() => {
                setMerge(null);
                refocus();
              }}
            />
          )}
          {timelineOpen && snapshot?.timeline && (
            <Timeline
              source={snapshot.timeline}
              storylines={storylines}
              ideas={ideas}
              caretScene={caret?.scene?.id ?? null}
              caretPosition={caret?.position ?? 0}
              fullScreen={timelineFull}
              name={name}
              editor={timelineEditor}
              onStorylines={updateStorylines}
              onIdeas={updateIdeas}
              onGoToScene={(id) => toPage((c) => c.jumpToScene(id))}
              onWriteCard={(id) => toPage((c) => c.writeCard(id))}
              onFullScreen={setTimelineFull}
              onClose={() => {
                togglePanel('timeline');
                requestAnimationFrame(() => controller.current?.focus());
              }}
              onEscape={() => controller.current?.focus()}
            />
          )}
        </div>
        {historyOpen && !merge && (
          <HistoryPanel
            points={points}
            nowTitle={changesLabel(dirty, latestSnap)}
            edited={edited}
            lastSaved={lastSaved}
            saveError={saveError}
            comparing={comparison?.b ?? null}
            now={now}
            onSelect={select}
            onSaveSnapshot={() => setDialog({ of: null })}
            onClose={() => togglePanel('history')}
            branches={{
              chips,
              current: props.branch,
              lanes,
              onChip: compareBranch,
              onChipMenu: chipMenu,
              onNewBranch: () => setBranchDialog({ kind: 'new', from: 'now' }),
              onPointMenu: pointMenu,
              onCombine: setCombine,
            }}
          />
        )}
      </div>
      {focusOn && (
        <FocusChrome
          page={(caret?.page ?? 0) + 1}
          pageCount={caret?.pageCount ?? 1}
          typewriter={typewriter}
          onTypewriter={setTypewriter}
          onExit={leaveFocusMode}
        />
      )}
      {!merge && (
        <StatusBar
          page={(caret?.page ?? 0) + 1}
          pageCount={caret?.pageCount ?? 1}
          scene={scene}
          element={element}
          onPreferences={chrome.onPreferences}
          words={snapshot?.words}
          onToggleWords={() => {
            setWordsShown(!wordsShown);
            try {
              window.localStorage.setItem(WORDS_KEY, wordsShown ? 'hidden' : 'shown');
            } catch {
              // Not remembering is harmless.
            }
          }}
        />
      )}
      {dialog && (
        <SnapshotDialog
          nextDraft={nextDraft}
          of={dialog.of}
          onSave={(snapshotName, draft) => saveSnapshot(snapshotName, draft, dialog.version)}
          onCancel={() => {
            setDialog(null);
            if (!comparison) requestAnimationFrame(() => controller.current?.focus());
          }}
        />
      )}
      {branchDialog?.kind === 'new' && (
        <BranchDialog
          title="New branch"
          note={`Another version of the script to write in, starting from ${branchDialog.from}. The one you have now stays as it is; you can switch back, compare, and bring the branch in later.`}
          action="Start branch"
          problem={(name) => props.branchProblem(name)}
          onSubmit={(branch) => props.onNewBranch(branch, branchDialog.version)}
          onCancel={() => {
            setBranchDialog(null);
            if (!comparison) refocus();
          }}
        />
      )}
      {branchDialog?.kind === 'rename' && (
        <BranchDialog
          title="Rename branch"
          note="Only its name changes: its writing, its history and its file stay as they are."
          initial={branchName(branchDialog.branch)}
          action="Rename"
          problem={(name) => props.branchProblem(name, branchDialog.branch)}
          onSubmit={async (name) => {
            await props.onRenameBranch(branchDialog.branch, name);
            setBranchDialog(null);
            if (!comparison) refocus();
          }}
          onCancel={() => {
            setBranchDialog(null);
            if (!comparison) refocus();
          }}
        />
      )}
      {combine && (
        <CombineDialog
          count={combine.length}
          name={[...combine].reverse().find((p) => p.kind === 'snapshot')?.title ?? ''}
          onCombine={(combinedName) => combineRun(combine, combinedName)}
          onCancel={() => setCombine(null)}
        />
      )}
      {menu && (
        <Menu
          label={menu.label}
          items={menu.items}
          at={menu.at}
          onSelect={(id) => {
            setMenu(null);
            menu.onSelect(id);
          }}
          onClose={() => {
            setMenu(null);
            if (menu.opener?.isConnected && menu.opener !== document.body) menu.opener.focus();
            else refocus();
          }}
        />
      )}
    </div>
  );
}
