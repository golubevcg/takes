/**
 * The story timeline, as a drawer or full screen. Rows are
 * storylines, blocks are the script's scenes and cards, and every change is made in
 * the script through the editor (one undoable step each). Storylines and ideas are
 * kept by the script's store, outside the text.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import type { TimelineSource } from '../editor/controller';
import type { NewCard, SceneFields } from '../editor/scenes';
import { newId, type Idea, type Storyline } from '../screenplay/model';
import { CloseIcon, FocusIcon, PlusIcon } from '../shell/icons';
import { Menu, type MenuItem } from '../shell/Menu';
import { isMac, windowControls } from '../shell/platform';
import { WindowControls } from '../shell/WindowControls';
import {
  actX,
  after,
  buildTimeline,
  dropBefore,
  formatLength,
  LAYOUT,
  laneWidth,
  nextStorylineColor,
  pageRange,
  pageScale,
  placeItems,
  stepBefore,
  storylineLetter,
  storylineName,
  type TimelineItem,
  type TimelineMode,
  type TimelineRow,
} from './model';
import { DeleteIdeaDialog } from './DeleteIdeaDialog';
import { StorylineDialog, type StorylineDialogState } from './StorylineDialog';
import { TimelineDetails } from './TimelineDetails';

/** What the timeline changes in the script: the editor's own steps, undoable there. */
export interface TimelineEditor {
  moveScene(id: string, before: string | null, fields?: SceneFields): void;
  setSceneFields(id: string, fields: SceneFields): void;
  addCard(card: NewCard, before: string | null): void;
  removeTimelineItem(id: string): void;
  addAct(act: { id: string; name: string }, before: string): void;
  renameAct(id: string, name: string): void;
  undo(): boolean;
  redo(): boolean;
}

export interface TimelineProps {
  source: TimelineSource;
  storylines: readonly Storyline[];
  ideas: readonly Idea[];
  /** The scene the caret is in, and where the caret is, in pages (the playhead). */
  caretScene: string | null;
  caretPosition: number;
  fullScreen: boolean;
  /** The script's name, for the full-screen header: "101 · Pilot". */
  name: string;
  editor: TimelineEditor;
  onStorylines: (storylines: Storyline[]) => void;
  onIdeas: (ideas: Idea[]) => void;
  onGoToScene: (id: string) => void;
  /** "Write this scene": the card becomes a scene heading, with the caret in it. */
  onWriteCard: (id: string) => void;
  onFullScreen: (fullScreen: boolean) => void;
  onClose: () => void;
  /** Escape in the drawer: back to the script. */
  onEscape: () => void;
}

/** Space before the first block in each lane (--tl-pad). */
const PAD = 12;
/** The label column (--tl-label), drawer and full screen. */
const LABEL = { drawer: 132, full: 140 };
const DRAG_THRESHOLD = 4;
const NEW_IDEA = '\u0000new';

type DropTarget =
  { kind: 'row'; row: string | null; before: string | null; x: number } | { kind: 'ideas' };

interface Drag {
  kind: 'item' | 'idea';
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  /** Where in the block it was picked up. */
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  moving: boolean;
  target: DropTarget | null;
}

interface Dragging {
  kind: 'item' | 'idea';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  target: DropTarget | null;
}

interface OpenMenu {
  label: string;
  at: { x: number; y: number };
  items: MenuItem[];
  run: (id: string) => void;
}

const colorOf = (storyline: Storyline | null | undefined) =>
  storyline ? `sl-${storyline.color}` : 'sl-none';

/** Ruler marks: page 1, then every 1, 2, 5, 10… pages, as room allows. */
function rulerPages(end: number, scale: number): number[] {
  const step = [1, 2, 5, 10, 20, 50, 100].find((s) => s * scale >= 56) ?? 100;
  const pages = [1];
  for (let n = step; n <= Math.max(1, Math.ceil(end)); n += step) if (n > 1) pages.push(n);
  return pages;
}

export function Timeline(props: TimelineProps) {
  const { source, storylines, ideas, editor, fullScreen, caretScene, onFullScreen } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** A block, idea or act to focus once drawn (see focusNav). */
  const pendingFocus = useRef<string | null>(null);
  /** Where focus goes back to when a menu, or a dialog, closes. */
  const opener = useRef<HTMLElement | null>(null);
  const dialogOpener = useRef<HTMLElement | null>(null);

  const [mode, setMode] = useState<TimelineMode>('page');
  const [selected, setSelected] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [dialog, setDialog] = useState<StorylineDialogState | null>(null);
  const [deletingIdea, setDeletingIdea] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [ideaEdit, setIdeaEdit] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const [width, setWidth] = useState(0);

  // The selection follows the caret's scene, until a block is chosen here.
  const [caretSeen, setCaretSeen] = useState(caretScene);
  if (caretSeen !== caretScene) {
    setCaretSeen(caretScene);
    setSelected(null);
    setEditing(false);
  }

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // The outer width: scrollbars coming and going (as blocks resize) don't change it.
    const observer = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const timeline = useMemo(
    () => buildTimeline(source.entries, source.pages.starts, source.pages.end, storylines),
    [source, storylines],
  );
  const label = fullScreen ? LABEL.full : LABEL.drawer;
  const scale = pageScale(timeline, Math.max(240, width - label - 2 * PAD));
  const placed = useMemo(() => placeItems(timeline, mode, scale), [timeline, mode, scale]);
  const lane = laneWidth(timeline, mode, placed, scale) + 2 * PAD;
  const byId = useMemo(() => new Map(timeline.items.map((it) => [it.id, it])), [timeline]);
  /** Ideas not placed yet: a placed idea is a card with the idea's id. */
  const loose = useMemo(() => ideas.filter((i) => !byId.has(i.id)), [ideas, byId]);
  const rowIds: Array<string | null> = [...storylines.map((s) => s.id), null];

  const current =
    selected !== null && (byId.has(selected) || loose.some((i) => i.id === selected))
      ? selected
      : caretScene && byId.has(caretScene)
        ? caretScene
        : null;
  const item = current ? (byId.get(current) ?? null) : null;
  const idea = current ? (loose.find((i) => i.id === current) ?? null) : null;

  const navIds = new Set([
    ...timeline.acts.map((a) => a.id),
    ...timeline.items.map((i) => i.id),
    ...loose.map((i) => i.id),
  ]);
  const tabStop =
    focusKey && navIds.has(focusKey)
      ? focusKey
      : (current ?? timeline.items[0]?.id ?? loose[0]?.id ?? timeline.acts[0]?.id ?? null);

  // Keep the selection in view: as the caret moves through the script, and when the
  // blocks change size.
  useEffect(() => {
    if (!current) return;
    gridRef.current
      ?.querySelector(`[data-nav="${CSS.escape(current)}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current, mode, fullScreen]);

  // Full screen: Escape anywhere goes back to the page.
  useEffect(() => {
    if (!fullScreen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open], .menu')) return;
      event.preventDefault();
      onFullScreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullScreen, onFullScreen]);

  // ---- Selection and focus ---------------------------------------------------------

  function select(id: string) {
    if (id !== current) setEditing(false);
    setSelected(id);
    setFocusKey(id);
  }

  /**
   * Focuses a block, idea or act once it is drawn: it may just have moved to another
   * row (a new element) or appeared. Done as soon as the change is on screen, so the
   * next key pressed reaches it; else on the next frame.
   */
  function focusNav(id: string | null, choose = true) {
    if (!id) return;
    if (choose) select(id);
    else setFocusKey(id);
    pendingFocus.current = id;
    requestAnimationFrame(focusPending);
  }

  function focusPending() {
    const id = pendingFocus.current;
    const grid = gridRef.current;
    if (!id || !grid) return;
    pendingFocus.current = null;
    const el =
      grid.querySelector<HTMLElement>(`[data-nav="${CSS.escape(id)}"]`) ??
      grid.querySelector<HTMLElement>('[data-nav][tabindex="0"]');
    el?.focus();
  }

  useLayoutEffect(focusPending);

  function focusDetails(selector: string) {
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`.timeline-details ${selector}`)?.focus(),
    );
  }

  /** Shows a scene's or card's fields in the details panel, the title first. */
  function editFields(it: TimelineItem) {
    select(it.id);
    if (it.kind === 'scene') setEditing(true);
    focusDetails('input[type="text"]');
  }

  /** The next block to focus when `id` goes away. */
  function neighbour(id: string): string | null {
    const items = timeline.items;
    const i = items.findIndex((it) => it.id === id);
    return items[i + 1]?.id ?? items[i - 1]?.id ?? null;
  }

  // ---- Changes ----------------------------------------------------------------------

  function forgetIdea(id: string) {
    if (ideas.some((i) => i.id === id)) props.onIdeas(ideas.filter((i) => i.id !== id));
  }

  function deleteCard(id: string) {
    const next = neighbour(id);
    forgetIdea(id);
    editor.removeTimelineItem(id);
    setSelected(null);
    focusNav(next);
  }

  function writeScene(id: string) {
    forgetIdea(id);
    props.onWriteCard(id);
  }

  /** A card back to the Ideas row: kept as an idea, taken out of the script. */
  function backToIdeas(it: TimelineItem) {
    const text = [it.title, it.summary].filter(Boolean).join(' — ') || 'Untitled idea';
    const known = ideas.some((i) => i.id === it.id);
    props.onIdeas(
      known
        ? ideas.map((i) => (i.id === it.id ? { id: it.id, text } : i))
        : [...ideas, { id: it.id, text }],
    );
    editor.removeTimelineItem(it.id);
    focusNav(it.id);
  }

  /** An idea into the script, as a card that keeps the idea's id. */
  function placeIdea(i: Idea, storyline: string | null, before: string | null) {
    editor.addCard({ id: i.id, title: null, summary: i.text, storyline }, before);
    focusNav(i.id);
  }

  function addCard(storyline: string | null, before: string | null) {
    const id = newId();
    editor.addCard({ id, title: null, summary: '', storyline }, before);
    select(id);
    focusDetails('textarea');
  }

  /** "+ Block": a card after the selected scene (or the caret's), in its storyline. */
  function addBlock() {
    const anchor = item ?? (caretScene ? byId.get(caretScene) : undefined) ?? null;
    addCard(
      anchor ? anchor.storyline : (storylines[0]?.id ?? null),
      anchor ? after(timeline, anchor.id) : null,
    );
  }

  function startAct(before: string) {
    const id = newId();
    editor.addAct({ id, name: 'New act' }, before);
    setRenaming(id);
  }

  function removeAct(id: string) {
    const act = timeline.acts.find((a) => a.id === id);
    editor.removeTimelineItem(id);
    focusNav(act?.first ?? neighbour(id));
  }

  function moveToRow(it: TimelineItem, row: string | null) {
    editor.setSceneFields(it.id, { storyline: row });
    focusNav(it.id);
  }

  function saveIdea(id: string, text: string | null) {
    setIdeaEdit(null);
    const t = text?.trim() ?? '';
    if (id === NEW_IDEA) {
      if (!t) return;
      const added = newId();
      props.onIdeas([...ideas, { id: added, text: t }]);
      focusNav(added);
      return;
    }
    if (t && t !== ideas.find((i) => i.id === id)?.text) {
      props.onIdeas(ideas.map((i) => (i.id === id ? { ...i, text: t } : i)));
    }
    focusNav(id);
  }

  function askToDeleteIdea(id: string) {
    dialogOpener.current = document.activeElement as HTMLElement | null;
    setDeletingIdea(id);
  }

  function deleteIdea(id: string) {
    setDeletingIdea(null);
    dialogOpener.current = null;
    const i = loose.findIndex((x) => x.id === id);
    const next = loose[i + 1]?.id ?? loose[i - 1]?.id ?? null;
    props.onIdeas(ideas.filter((x) => x.id !== id));
    setSelected(null);
    focusNav(next);
  }

  function renameAct(id: string, name: string | null) {
    setRenaming(null);
    if (name !== null) editor.renameAct(id, name);
    focusNav(id, false);
  }

  // ---- Storylines --------------------------------------------------------------------

  function openDialog(state: StorylineDialogState) {
    dialogOpener.current = document.activeElement as HTMLElement | null;
    setDialog(state);
  }

  function closeDialog() {
    setDialog(null);
    setDeletingIdea(null);
    const el = dialogOpener.current;
    dialogOpener.current = null;
    // Once the dialog is gone: while a modal one is open, nothing outside it takes focus.
    requestAnimationFrame(() => {
      if (el?.isConnected) el.focus();
    });
  }

  function newStoryline() {
    openDialog({
      kind: 'new',
      color: nextStorylineColor(storylines),
      letter: storylineLetter(storylines.length),
    });
  }

  function editStoryline(s: Storyline) {
    openDialog({ kind: 'edit', storyline: s, letter: storylineLetter(storylines.indexOf(s)) });
  }

  function saveStoryline(fields: Pick<Storyline, 'name' | 'description' | 'color'>) {
    if (dialog?.kind === 'new') props.onStorylines([...storylines, { id: newId(), ...fields }]);
    if (dialog?.kind === 'edit') {
      const id = dialog.storyline.id;
      props.onStorylines(storylines.map((s) => (s.id === id ? { ...s, ...fields } : s)));
    }
    closeDialog();
  }

  function deleteStoryline() {
    if (dialog?.kind === 'delete') {
      const id = dialog.storyline.id;
      props.onStorylines(storylines.filter((s) => s.id !== id));
    }
    setDialog(null);
    dialogOpener.current = null;
    focusNav(tabStop, false);
  }

  function moveStoryline(id: string, step: -1 | 1) {
    const i = storylines.findIndex((s) => s.id === id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= storylines.length) return;
    const next = [...storylines];
    [next[i], next[j]] = [next[j]!, next[i]!];
    props.onStorylines(next);
  }

  // ---- Menus -------------------------------------------------------------------------

  function openMenu(m: OpenMenu) {
    opener.current = document.activeElement as HTMLElement | null;
    setMenu(m);
  }

  function restoreFocus() {
    const el = opener.current;
    opener.current = null;
    if (el?.isConnected) el.focus();
  }

  const atPointer = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });
  const below = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };

  function itemMenu(it: TimelineItem, at: { x: number; y: number }) {
    const card = it.kind === 'card';
    const at0 = timeline.sequence.findIndex((s) => s.id === it.id);
    const startsAct = timeline.sequence[at0 - 1]?.kind === 'act';
    const items: MenuItem[] = card
      ? [
          { id: 'write', label: 'Write this scene' },
          { id: 'edit', label: 'Edit card' },
        ]
      : [
          { id: 'go', label: 'Go to scene' },
          { id: 'edit', label: 'Edit card' },
        ];
    items.push({ id: 'act', label: 'Start an act here', separated: true, disabled: startsAct });
    rowIds
      .filter((r) => r !== it.storyline)
      .forEach((r, k) =>
        items.push({
          id: `row:${r ?? ''}`,
          label:
            r === null ? 'Take out of its storyline' : `Move to ${storylineName(storylines, r)}`,
          separated: k === 0,
        }),
      );
    if (card) {
      items.push(
        { id: 'ideas', label: 'Back to ideas', separated: true },
        { id: 'delete', label: 'Delete card' },
      );
    }
    openMenu({
      label: card ? 'Card' : `Scene ${it.number}`,
      at,
      items,
      run: (id) => {
        if (id === 'go') props.onGoToScene(it.id);
        else if (id === 'write') writeScene(it.id);
        else if (id === 'edit') editFields(it);
        else if (id === 'act') startAct(it.id);
        else if (id === 'ideas') backToIdeas(it);
        else if (id === 'delete') deleteCard(it.id);
        else if (id.startsWith('row:')) moveToRow(it, id.slice(4) || null);
      },
    });
  }

  function ideaMenu(i: Idea, at: { x: number; y: number }) {
    const before = after(timeline, caretScene);
    openMenu({
      label: 'Idea',
      at,
      items: [
        { id: 'edit', label: 'Edit idea' },
        ...rowIds.map((r, k) => ({
          id: `row:${r ?? ''}`,
          label: `Place in ${storylineName(storylines, r)}`,
          separated: k === 0,
        })),
        { id: 'delete', label: 'Delete idea…', separated: true },
      ],
      run: (id) => {
        if (id === 'edit') setIdeaEdit(i.id);
        else if (id === 'delete') askToDeleteIdea(i.id);
        else if (id.startsWith('row:')) placeIdea(i, id.slice(4) || null, before);
      },
    });
  }

  function actMenu(id: string, at: { x: number; y: number }) {
    openMenu({
      label: 'Act',
      at,
      items: [
        { id: 'rename', label: 'Rename act' },
        { id: 'remove', label: 'Remove act break' },
      ],
      run: (choice) => (choice === 'rename' ? setRenaming(id) : removeAct(id)),
    });
  }

  function rowMenu(row: TimelineRow, at: { x: number; y: number }) {
    const s = row.storyline;
    if (!s) {
      openMenu({
        label: 'No storyline',
        at,
        items: [{ id: 'new', label: 'New storyline…' }],
        run: newStoryline,
      });
      return;
    }
    const i = storylines.indexOf(s);
    openMenu({
      label: storylineName(storylines, s.id),
      at,
      items: [
        { id: 'edit', label: 'Edit storyline…' },
        { id: 'up', label: 'Move up', separated: true, disabled: i === 0 },
        { id: 'down', label: 'Move down', disabled: i === storylines.length - 1 },
        { id: 'delete', label: 'Delete storyline…', separated: true },
      ],
      run: (id) => {
        if (id === 'edit') editStoryline(s);
        else if (id === 'up') moveStoryline(s.id, -1);
        else if (id === 'down') moveStoryline(s.id, 1);
        else if (id === 'delete') {
          openDialog({
            kind: 'delete',
            storyline: s,
            letter: storylineLetter(i),
            scenes: row.items.length,
          });
        }
      },
    });
  }

  /** Right-click on an empty part of a row: a new card there. */
  function laneMenu(event: MouseEvent<HTMLDivElement>, row: TimelineRow) {
    if ((event.target as HTMLElement).closest('[data-nav], input')) return;
    event.preventDefault();
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left - PAD;
    const before = dropBefore(timeline, null, x, mode, scale, placed);
    openMenu({
      label: 'Timeline',
      at: atPointer(event),
      items: [{ id: 'card', label: 'New card here' }],
      run: () => addCard(row.id, before),
    });
  }

  function navMenu(el: HTMLElement, at: { x: number; y: number }) {
    const id = el.dataset.nav!;
    const kind = el.dataset.kind;
    if (kind === 'act') return actMenu(id, at);
    if (kind === 'idea') {
      const i = loose.find((x) => x.id === id);
      if (i) ideaMenu(i, at);
      return;
    }
    const it = byId.get(id);
    if (it) itemMenu(it, at);
  }

  // ---- Keyboard ------------------------------------------------------------------------

  /** Focusable things in each row, top to bottom: acts, storylines, ideas. */
  function navRows(): HTMLElement[][] {
    const grid = gridRef.current;
    if (!grid) return [];
    return Array.from(grid.querySelectorAll<HTMLElement>('[data-nav-row]'))
      .map((row) => Array.from(row.querySelectorAll<HTMLElement>('[data-nav]')))
      .filter((row) => row.length > 0);
  }

  function navTarget(el: HTMLElement, key: string): HTMLElement | null | undefined {
    const rows = navRows();
    const r = rows.findIndex((row) => row.includes(el));
    if (r < 0) return undefined;
    const row = rows[r]!;
    const i = row.indexOf(el);
    const centre = (e: HTMLElement) => {
      const rect = e.getBoundingClientRect();
      return rect.left + rect.width / 2;
    };
    switch (key) {
      case 'ArrowLeft':
        return row[i - 1] ?? null;
      case 'ArrowRight':
        return row[i + 1] ?? null;
      case 'Home':
        return row[0] ?? null;
      case 'End':
        return row.at(-1) ?? null;
      case 'ArrowUp':
      case 'ArrowDown': {
        const next = rows[r + (key === 'ArrowUp' ? -1 : 1)];
        if (!next) return null;
        const x = centre(el);
        return next.reduce((best, c) =>
          Math.abs(centre(c) - x) < Math.abs(centre(best) - x) ? c : best,
        );
      }
    }
    return undefined;
  }

  function onGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const el = event.target as HTMLElement;
    const id = el.dataset.nav;
    if (!id) return;
    const kind = el.dataset.kind;
    const it = byId.get(id);
    const key = event.key;
    const mod = isMac ? event.metaKey : event.ctrlKey;

    if (mod && !event.altKey && (event.code === 'KeyZ' || event.code === 'KeyY')) {
      event.preventDefault();
      if (event.code === 'KeyY' || event.shiftKey) editor.redo();
      else editor.undo();
      focusNav(id, false);
      return;
    }
    if (key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      navMenu(el, below(el));
      return;
    }
    if (event.altKey && key.startsWith('Arrow')) {
      event.preventDefault();
      if (!it) return;
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const before = stepBefore(timeline, id, key === 'ArrowLeft' ? -1 : 1);
        if (before === undefined) return;
        editor.moveScene(id, before);
        focusNav(id);
      } else {
        const target = rowIds[rowIds.indexOf(it.storyline) + (key === 'ArrowUp' ? -1 : 1)];
        if (target !== undefined) moveToRow(it, target);
      }
      return;
    }
    const target = navTarget(el, key);
    if (target !== undefined) {
      event.preventDefault();
      if (target) focusNav(target.dataset.nav!, target.dataset.kind !== 'act');
      return;
    }
    if (key === 'Enter' || key === 'F2') {
      event.preventDefault();
      if (kind === 'act') setRenaming(id);
      else if (kind === 'idea') setIdeaEdit(id);
      else if (it?.kind === 'scene' && key === 'Enter') props.onGoToScene(id);
      else if (it) editFields(it);
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault();
      if (kind === 'card') deleteCard(id);
      else if (kind === 'idea') askToDeleteIdea(id);
      else if (kind === 'act') removeAct(id);
    }
  }

  function onRootKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if ((event.target as HTMLElement).closest('dialog')) return;
    event.preventDefault();
    if (drag.current?.moving) return cancelDrag();
    if (fullScreen) onFullScreen(false);
    else props.onEscape();
  }

  // ---- Dragging ------------------------------------------------------------------------

  function onPointerDown(event: PointerEvent<HTMLElement>, kind: Drag['kind'], id: string) {
    if (event.button !== 0) return;
    const r = event.currentTarget.getBoundingClientRect();
    drag.current = {
      kind,
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - r.left,
      offsetY: event.clientY - r.top,
      width: r.width,
      height: r.height,
      moving: false,
      target: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const d = drag.current;
    const grid = gridRef.current;
    if (!d || d.pointerId !== event.pointerId || !grid) return;
    const distance = Math.hypot(event.clientX - d.startX, event.clientY - d.startY);
    if (!d.moving && distance < DRAG_THRESHOLD) return;
    d.moving = true;
    scrollNearEdges(event.clientX, event.clientY);
    d.target = dropTargetAt(d, event.clientX, event.clientY);
    const g = grid.getBoundingClientRect();
    setDragging({
      kind: d.kind,
      id: d.id,
      x: event.clientX - g.left - d.offsetX,
      y: event.clientY - g.top - d.offsetY,
      width: d.width,
      height: d.height,
      target: d.target,
    });
  }

  function onPointerUp(event: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!d.moving) return;
    setDragging(null);
    if (d.target) drop(d, d.target);
  }

  function cancelDrag() {
    drag.current = null;
    setDragging(null);
  }

  function scrollNearEdges(x: number, y: number) {
    const el = scrollRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (x < r.left + label + 32) el.scrollLeft -= 14;
    else if (x > r.right - 32) el.scrollLeft += 14;
    if (y < r.top + 64) el.scrollTop -= 10;
    else if (y > r.bottom - 24) el.scrollTop += 10;
  }

  /** Where on a lane a block dropped before `before` goes. */
  function slotX(before: string | null): number {
    const gap = mode === 'scene' ? (LAYOUT.column - LAYOUT.card) / 2 : LAYOUT.blockGap / 2;
    if (before === null) {
      return mode === 'scene' ? timeline.items.length * LAYOUT.column - gap : timeline.end * scale;
    }
    const act = timeline.acts.find((a) => a.id === before);
    if (act) return actX(act, mode, scale) - gap;
    return (placed.get(before)?.x ?? 0) - gap;
  }

  function dropTargetAt(d: Drag, x: number, y: number): DropTarget | null {
    const grid = gridRef.current;
    if (!grid) return null;
    for (const laneEl of grid.querySelectorAll<HTMLElement>('[data-drop]')) {
      const r = laneEl.getBoundingClientRect();
      if (y < r.top || y >= r.bottom) continue;
      if (laneEl.dataset.drop === 'ideas') {
        // Only cards go back to ideas; a written scene stays in the script.
        return d.kind === 'item' && byId.get(d.id)?.kind === 'card' ? { kind: 'ideas' } : null;
      }
      const row = laneEl.dataset.storyline || null;
      const before = dropBefore(
        timeline,
        d.kind === 'item' ? d.id : null,
        x - r.left - PAD,
        mode,
        scale,
        placed,
      );
      return { kind: 'row', row, before, x: PAD + slotX(before) };
    }
    return null;
  }

  function drop(d: Drag, target: DropTarget) {
    if (target.kind === 'ideas') {
      const it = byId.get(d.id);
      if (it) backToIdeas(it);
      return;
    }
    if (d.kind === 'idea') {
      const i = ideas.find((x) => x.id === d.id);
      if (i) placeIdea(i, target.row, target.before);
      return;
    }
    const it = byId.get(d.id);
    if (!it) return;
    const fields = target.row !== it.storyline ? { storyline: target.row } : undefined;
    editor.moveScene(it.id, target.before, fields);
    focusNav(it.id);
  }

  // ---- Drawing --------------------------------------------------------------------------

  // Inside the caret's block, as far along it as the caret is through the scene. Blocks
  // are pushed right of short scenes before them, so the page position alone can land
  // in another block. Before the first scene, by page: the page position.
  const playhead = (() => {
    const it = caretScene ? byId.get(caretScene) : undefined;
    const p = it && placed.get(it.id);
    if (!it || !p) return mode === 'page' ? PAD + props.caretPosition * scale : null;
    const f = it.length > 0 ? (props.caretPosition - it.start) / it.length : 0;
    return PAD + p.x + Math.min(1, Math.max(0, f)) * p.width;
  })();

  function blockLabel(it: TimelineItem): string {
    const where = storylineName(storylines, it.storyline);
    if (it.kind === 'card') return `Card: ${it.label}, not written yet. ${where}`;
    return `Scene ${it.number}: ${it.label}. ${pageRange(it)}, ${formatLength(it.length)}. ${where}`;
  }

  function blockContent(it: TimelineItem) {
    if (mode === 'scene') {
      return (
        <>
          <span className="block-number">{it.kind === 'card' ? 'Card' : `SC ${it.number}`}</span>
          <span className="block-label">{it.label}</span>
          {it.summary && it.summary !== it.label && (
            <span className="block-summary">{it.summary}</span>
          )}
        </>
      );
    }
    return (
      <>
        {it.number !== null && <span className="block-number">{it.number}</span>}
        <span className="block-label">{it.label}</span>
      </>
    );
  }

  function renderBlock(it: TimelineItem, color: string) {
    const p = placed.get(it.id)!;
    return (
      <button
        key={it.id}
        type="button"
        className={`timeline-block ${color}`}
        style={{ left: PAD + p.x, width: p.width }}
        data-nav={it.id}
        data-kind={it.kind}
        data-card={it.kind === 'card' ? '' : undefined}
        data-moving={dragging?.id === it.id ? '' : undefined}
        aria-current={it.id === current ? 'true' : undefined}
        aria-label={blockLabel(it)}
        aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
        title={[it.heading || it.label, it.summary].filter(Boolean).join('\n')}
        tabIndex={it.id === tabStop ? 0 : -1}
        onFocus={() => setFocusKey(it.id)}
        onClick={() => select(it.id)}
        onDoubleClick={() => (it.kind === 'scene' ? props.onGoToScene(it.id) : editFields(it))}
        onContextMenu={(event) => {
          event.preventDefault();
          select(it.id);
          itemMenu(it, atPointer(event));
        }}
        onPointerDown={(event) => onPointerDown(event, 'item', it.id)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancelDrag}
      >
        {blockContent(it)}
      </button>
    );
  }

  const ghost = (() => {
    if (!dragging) return null;
    const style: CSSProperties = {
      left: dragging.x,
      top: dragging.y,
      width: dragging.width,
      height: dragging.height,
    };
    if (dragging.kind === 'idea') {
      const i = ideas.find((x) => x.id === dragging.id);
      return (
        <div className="timeline-idea timeline-ghost" style={style} aria-hidden="true">
          {i?.text}
        </div>
      );
    }
    const it = byId.get(dragging.id);
    if (!it) return null;
    const s = storylines.find((x) => x.id === it.storyline);
    return (
      <div
        className={`timeline-block timeline-ghost ${colorOf(s)}`}
        data-card={it.kind === 'card' ? '' : undefined}
        style={style}
        aria-hidden="true"
      >
        {blockContent(it)}
      </div>
    );
  })();

  const laneStyle = { width: lane };

  return (
    <section
      className="timeline"
      aria-labelledby="timeline-title"
      data-full={fullScreen ? '' : undefined}
      data-mode={mode}
      data-dragging={dragging ? '' : undefined}
      onKeyDown={onRootKeyDown}
    >
      <header className="timeline-header" data-tauri-drag-region={fullScreen ? 'deep' : undefined}>
        <h2 id="timeline-title">
          {fullScreen ? (
            <>
              {props.name} <span>— Story timeline</span>
            </>
          ) : (
            'Story timeline'
          )}
        </h2>
        <div className="segmented" role="group" aria-label="Block sizes">
          <button type="button" aria-pressed={mode === 'page'} onClick={() => setMode('page')}>
            By page
          </button>
          <button type="button" aria-pressed={mode === 'scene'} onClick={() => setMode('scene')}>
            By scene
          </button>
        </div>
        {fullScreen ? (
          <ul className="timeline-legend" aria-label="Key">
            <li>
              <span className="legend-block" aria-hidden="true" />
              In the script
            </li>
            <li>
              <span className="legend-block legend-card" aria-hidden="true" />
              Card only — not written yet
            </li>
          </ul>
        ) : (
          <ul className="timeline-legend" aria-label="Storylines">
            {storylines.map((s, i) => (
              <li key={s.id}>
                <span className={`sl-swatch ${colorOf(s)}`} aria-hidden="true" />
                {storylineLetter(i)} · {s.name || 'Untitled'}
              </li>
            ))}
          </ul>
        )}
        <div className="timeline-spacer" />
        <div className="timeline-actions">
          <button
            type="button"
            className="button button-icon"
            title="Plan a scene: a card, not in the script until you write it"
            onClick={addBlock}
          >
            <PlusIcon size={14} />
            Block
          </button>
          {fullScreen ? (
            <button type="button" className="timeline-esc" onClick={() => onFullScreen(false)}>
              <kbd>Esc</kbd> back to the page
            </button>
          ) : (
            <>
              <button
                type="button"
                className="icon-button"
                aria-label="Full-screen timeline"
                title="Full-screen timeline"
                onClick={() => onFullScreen(true)}
              >
                <FocusIcon />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Close timeline"
                title="Close timeline"
                onClick={props.onClose}
              >
                <CloseIcon />
              </button>
            </>
          )}
        </div>
        {fullScreen && windowControls === 'custom' && <WindowControls />}
      </header>

      <div className="timeline-body">
        <div className="timeline-scroll" ref={scrollRef}>
          <div
            className="timeline-grid"
            ref={gridRef}
            style={{ width: `calc(var(--tl-label) + ${lane}px)` }}
            onKeyDown={onGridKeyDown}
          >
            <div className="timeline-story">
              <div className="timeline-top">
                <div className="timeline-label" />
                <div className="timeline-lanes" style={laneStyle}>
                  <div className="timeline-acts" role="group" aria-label="Acts" data-nav-row="">
                    {timeline.acts.map((act, k) => {
                      const x = PAD + actX(act, mode, scale);
                      const next = timeline.acts[k + 1];
                      const room = Math.max(40, (next ? PAD + actX(next, mode, scale) : lane) - x);
                      if (renaming === act.id) {
                        return (
                          <InlineInput
                            key={act.id}
                            className="timeline-act-input"
                            style={{ left: x }}
                            label="Act name"
                            initial={act.name}
                            onDone={(name) => renameAct(act.id, name)}
                          />
                        );
                      }
                      // The name stays in view while any of its act is (sticky in its span).
                      return (
                        <div
                          key={act.id}
                          className="timeline-act-span"
                          style={{ left: x, width: room }}
                        >
                          <button
                            type="button"
                            className="timeline-act"
                            data-nav={act.id}
                            data-kind="act"
                            aria-label={`Act: ${act.name || 'Untitled act'}`}
                            title={`${act.name}\nDouble-click to rename`}
                            tabIndex={act.id === tabStop ? 0 : -1}
                            onFocus={() => setFocusKey(act.id)}
                            onDoubleClick={() => setRenaming(act.id)}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              actMenu(act.id, atPointer(event));
                            }}
                          >
                            {act.name || 'Untitled act'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {mode === 'page' && (
                    <div className="timeline-ruler" aria-hidden="true">
                      {rulerPages(timeline.end, scale).map((n) => (
                        <span
                          key={n}
                          className="timeline-tick"
                          style={{ left: PAD + (n - 1) * scale }}
                        >
                          {n === 1 ? 'p1' : n}
                        </span>
                      ))}
                    </div>
                  )}
                  {playhead !== null && (
                    <div className="timeline-playhead-handle" style={{ left: playhead }} />
                  )}
                </div>
              </div>

              {timeline.rows.map((row, r) => {
                const s = row.storyline;
                const color = colorOf(s);
                const name = s ? `${row.letter} · ${s.name || 'Untitled'}` : 'No storyline';
                return (
                  <div
                    key={row.id ?? ''}
                    className={s ? 'timeline-row' : 'timeline-row timeline-row-loose'}
                    role="group"
                    aria-label={name}
                  >
                    <div className="timeline-label">
                      {s ? (
                        <button
                          type="button"
                          className="timeline-row-name"
                          aria-haspopup="dialog"
                          title="Edit storyline (right-click for more)"
                          onClick={() => editStoryline(s)}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            rowMenu(row, atPointer(event));
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key === 'ContextMenu' ||
                              (event.key === 'F10' && event.shiftKey)
                            ) {
                              event.preventDefault();
                              rowMenu(row, below(event.currentTarget));
                            }
                          }}
                        >
                          <span className={`sl-swatch ${color}`} aria-hidden="true" />
                          {name}
                        </button>
                      ) : (
                        <span
                          className="timeline-row-name"
                          onContextMenu={(event) => {
                            event.preventDefault();
                            rowMenu(row, atPointer(event));
                          }}
                        >
                          <span className={`sl-swatch ${color}`} aria-hidden="true" />
                          {name}
                        </span>
                      )}
                      {s?.description && <span className="timeline-row-note">{s.description}</span>}
                    </div>
                    <div
                      className="timeline-lanes"
                      style={laneStyle}
                      data-nav-row=""
                      data-drop="row"
                      data-storyline={row.id ?? ''}
                      onContextMenu={(event) => laneMenu(event, row)}
                    >
                      {row.items.map((it) => renderBlock(it, color))}
                      {dragging?.target?.kind === 'row' && dragging.target.row === row.id && (
                        <div className="timeline-drop" style={{ left: dragging.target.x }} />
                      )}
                      {r === 0 && timeline.items.length === 0 && (
                        <p className="timeline-hint">
                          Scene headings show here as blocks. Plan a scene with + Block.
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}

              <div className="timeline-row timeline-add-row">
                <div className="timeline-label">
                  <button type="button" className="timeline-add-storyline" onClick={newStoryline}>
                    + Storyline
                  </button>
                </div>
                <div className="timeline-lanes" style={laneStyle} />
              </div>

              {/* The playhead crosses the ruler and the storylines, not the ideas. */}
              {playhead !== null && (
                <div
                  className="timeline-playhead"
                  style={{ left: `calc(var(--tl-label) + ${playhead}px)` }}
                />
              )}
            </div>

            <div
              className="timeline-row timeline-ideas"
              role="group"
              aria-label="Ideas"
              data-drop-active={dragging?.target?.kind === 'ideas' ? '' : undefined}
            >
              <div className="timeline-label">
                <span className="timeline-row-name">Ideas</span>
                <span className="timeline-row-note">
                  {fullScreen ? 'Drag into a row to place' : 'Not placed yet'}
                </span>
              </div>
              <div
                className="timeline-lanes"
                style={{ width: Math.max(0, width - label) }}
                data-nav-row=""
                data-drop="ideas"
                onContextMenu={(event) => {
                  if ((event.target as HTMLElement).closest('[data-nav], input')) return;
                  event.preventDefault();
                  openMenu({
                    label: 'Ideas',
                    at: atPointer(event),
                    items: [{ id: 'idea', label: 'New idea' }],
                    run: () => setIdeaEdit(NEW_IDEA),
                  });
                }}
              >
                {loose.map((i) =>
                  ideaEdit === i.id ? (
                    <InlineInput
                      key={i.id}
                      className="timeline-idea-input"
                      label="Idea"
                      initial={i.text}
                      onDone={(text) => saveIdea(i.id, text)}
                    />
                  ) : (
                    <button
                      key={i.id}
                      type="button"
                      className="timeline-idea"
                      data-nav={i.id}
                      data-kind="idea"
                      data-moving={dragging?.id === i.id ? '' : undefined}
                      aria-current={i.id === current ? 'true' : undefined}
                      aria-label={`Idea: ${i.text}`}
                      title="Drag into a storyline's row to place it"
                      tabIndex={i.id === tabStop ? 0 : -1}
                      onFocus={() => setFocusKey(i.id)}
                      onClick={() => select(i.id)}
                      onDoubleClick={() => setIdeaEdit(i.id)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        select(i.id);
                        ideaMenu(i, atPointer(event));
                      }}
                      onPointerDown={(event) => onPointerDown(event, 'idea', i.id)}
                      onPointerMove={onPointerMove}
                      onPointerUp={onPointerUp}
                      onPointerCancel={cancelDrag}
                    >
                      {i.text}
                    </button>
                  ),
                )}
                {ideaEdit === NEW_IDEA ? (
                  <InlineInput
                    className="timeline-idea-input"
                    label="New idea"
                    initial=""
                    placeholder="An idea for a scene"
                    onDone={(text) => saveIdea(NEW_IDEA, text)}
                  />
                ) : (
                  <button
                    type="button"
                    className="timeline-add-idea"
                    onClick={() => setIdeaEdit(NEW_IDEA)}
                  >
                    + Idea
                  </button>
                )}
              </div>
            </div>

            {ghost}
          </div>
        </div>

        <TimelineDetails
          item={item}
          idea={idea}
          storylines={storylines}
          editing={editing && item?.kind === 'scene'}
          onEdit={(on) => {
            setEditing(on);
            if (on) focusDetails('input[type="text"]');
          }}
          onFields={(id, fields) => editor.setSceneFields(id, fields)}
          onIdeaText={(id, text) =>
            props.onIdeas(ideas.map((i) => (i.id === id ? { ...i, text } : i)))
          }
          onGoToScene={props.onGoToScene}
          onWriteScene={writeScene}
          onDeleteIdea={askToDeleteIdea}
          onLeave={() => focusNav(current, false)}
        />
      </div>

      {menu && (
        <Menu
          label={menu.label}
          items={menu.items}
          at={menu.at}
          onSelect={(id) => {
            const run = menu.run;
            setMenu(null);
            // Back to what opened the menu first: a dialog opened from it returns there.
            restoreFocus();
            run(id);
          }}
          onClose={() => {
            setMenu(null);
            restoreFocus();
          }}
        />
      )}
      {deletingIdea && (
        <DeleteIdeaDialog
          text={ideas.find((i) => i.id === deletingIdea)?.text ?? ''}
          onDelete={() => deleteIdea(deletingIdea)}
          onCancel={closeDialog}
        />
      )}

      {dialog && (
        <StorylineDialog
          state={dialog}
          onSave={saveStoryline}
          onDelete={deleteStoryline}
          onCancel={closeDialog}
        />
      )}
    </section>
  );
}

interface InlineInputProps {
  className: string;
  label: string;
  initial: string;
  placeholder?: string;
  style?: CSSProperties;
  /** The text, or null when Escape put it back. */
  onDone: (text: string | null) => void;
}

/** A small text box in the timeline: Enter or leaving it keeps the text; Escape doesn't. */
function InlineInput({ className, label, initial, placeholder, style, onDone }: InlineInputProps) {
  const done = useRef(false);
  const finish = (text: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(text);
  };
  return (
    <input
      autoFocus
      type="text"
      className={className}
      style={style}
      aria-label={label}
      defaultValue={initial}
      placeholder={placeholder}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(event.currentTarget.value);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(null);
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}
