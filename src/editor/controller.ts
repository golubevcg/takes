/**
 * The script editor without React: owns the ProseMirror view, loads and reads
 * back the script model, and reports what the UI needs after every change.
 */
import { history, redo, undo } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { ElementType } from '../screenplay/elements';
import { countWords } from '../screenplay/words';
import { DEFAULT_SETTINGS, type ScriptBlock, type ScriptSettings } from '../screenplay/model';
import { autocompleteKey, autocompletePlugin, type AutocompleteState } from './autocomplete';
import { replaceContentTransaction, setElementType } from './commands';
import { blocksToDoc, changedBlocks, docToBlocks, type BlockChange } from './convert';
import {
  findKey,
  findPlugin,
  moveToMatch,
  replaceAll,
  replaceCurrent,
  select,
  setQuery,
  type FindQuery,
} from './find';
import { focusKey, focusPlugin } from './focus';
import { scriptKeymap } from './keymap';
import {
  caretInfo,
  pagePositions,
  paginationKey,
  paginationPlugin,
  type CaretInfo,
  type PagePositions,
} from './pagination';
import { nativeHistory, smartTyping, uniqueIds, upperCase } from './plugins';
import { sceneNumbersPlugin } from './sceneNumbers';
import {
  insertActTransaction,
  insertCardTransaction,
  moveSceneTransaction,
  removeTimelineItemTransaction,
  renameActTransaction,
  sameScenes,
  sceneEntries,
  scenePosition,
  setSceneFieldsTransaction,
  timelineEntries,
  writeCardTransaction,
  type NewCard,
  type SceneEntry,
  type SceneFields,
  type TimelineEntry,
} from './scenes';

export interface EditorSnapshot {
  caret: CaretInfo;
  autocomplete: AutocompleteState;
  /** Different from the baseline: the latest snapshot (see setBaseline). */
  dirty: boolean;
  /** The scene navigator's list: the same array until a scene is added, removed or renamed. */
  scenes: readonly SceneEntry[];
  /** What the timeline shows, while it is shown (see showTimeline); the same object until the script changes. */
  timeline: TimelineSource | null;
  /** While finding: how many matches, and which is current (0-based, −1 for none). */
  find: { count: number; current: number } | null;
  /** Words in the script, while the status bar shows them (see showWords). */
  words: number | null;
}

/** The script as the timeline sees it. */
export interface TimelineSource {
  entries: readonly TimelineEntry[];
  pages: PagePositions;
}

export interface EditorOptions {
  blocks: readonly ScriptBlock[];
  settings?: ScriptSettings;
  onUpdate: (snapshot: EditorSnapshot) => void;
  /** Every change to the script, as a window of blocks (not called for load()). */
  onChange?: (change: BlockChange) => void;
  /** Escape with no suggestion list open: Tab belongs to the script, so this is the way out. */
  onEscape?: () => void;
}

function createState(
  blocks: readonly ScriptBlock[],
  settings: ScriptSettings,
  escape: Plugin,
): EditorState {
  const doc = blocksToDoc(blocks);
  return EditorState.create({
    doc,
    selection: TextSelection.atStart(doc),
    plugins: [
      // Autocomplete first: it takes Enter, Tab, Escape and the arrows while its list is open.
      autocompletePlugin,
      escape,
      ...scriptKeymap(),
      history(),
      uniqueIds,
      upperCase,
      smartTyping,
      nativeHistory,
      paginationPlugin(settings),
      sceneNumbersPlugin,
      findPlugin,
      focusPlugin,
    ],
  });
}

export class ScriptEditorController {
  readonly view: EditorView;
  private saved: PMNode;
  private readonly onUpdate: (snapshot: EditorSnapshot) => void;
  private readonly onChange: ((change: BlockChange) => void) | undefined;
  private readonly escape: Plugin;
  private scenes: { doc: PMNode | null; list: SceneEntry[] } = { doc: null, list: [] };
  private timeline: { doc: PMNode | null; source: TimelineSource | null } = {
    doc: null,
    source: null,
  };
  private timelineShown = false;
  private wordsShown = false;
  private words: { doc: PMNode | null; count: number } = { doc: null, count: 0 };
  private focusMode = { on: false, typewriter: false };

  /** `mount` becomes the editable element. */
  constructor(mount: HTMLElement, options: EditorOptions) {
    this.onUpdate = options.onUpdate;
    this.onChange = options.onChange;
    this.escape = new Plugin({
      props: {
        handleKeyDown: (_view, event) => {
          if (event.key !== 'Escape' || !options.onEscape) return false;
          options.onEscape();
          return true;
        },
      },
    });
    const state = createState(options.blocks, options.settings ?? DEFAULT_SETTINGS, this.escape);
    this.saved = state.doc;
    this.view = new EditorView(
      { mount },
      {
        state,
        attributes: (s) => editorAttributes(s),
        dispatchTransaction: (tr) => {
          const view = this.view;
          const before = view.state.doc;
          view.updateState(view.state.apply(tr));
          if (this.onChange && view.state.doc !== before) {
            const change = changedBlocks(before, view.state.doc);
            if (change) this.onChange(change);
          }
          if (this.focusMode.typewriter && (tr.docChanged || tr.selectionSet)) this.centerCaret();
          this.notify();
        },
      },
    );
    this.notify();
  }

  /**
   * Shows another script (open, new). Clears undo history. The baseline becomes
   * `baseline` if given, else the loaded script.
   */
  load(
    blocks: readonly ScriptBlock[],
    settings?: ScriptSettings,
    baseline?: readonly ScriptBlock[],
  ): void {
    const current = paginationKey.getState(this.view.state)?.settings ?? DEFAULT_SETTINGS;
    const state = createState(blocks, settings ?? current, this.escape);
    this.saved = baseline ? blocksToDoc(baseline) : state.doc;
    this.view.updateState(state);
    if (this.focusMode.on) this.view.dispatch(this.view.state.tr.setMeta(focusKey, true));
    this.notify();
  }

  /**
   * Makes the script read `blocks` (restoring a version or a scene) with one
   * undoable change that touches only what differs.
   */
  replaceContent(blocks: readonly ScriptBlock[]): void {
    const tr = replaceContentTransaction(this.view.state, blocks);
    if (tr) this.view.dispatch(tr.setMeta(autocompleteKey, { dismiss: true }).scrollIntoView());
  }

  get blocks(): ScriptBlock[] {
    return docToBlocks(this.view.state.doc);
  }

  get snapshot(): EditorSnapshot {
    const { state } = this.view;
    return {
      caret: caretInfo(state),
      autocomplete: autocompleteKey.getState(state)!,
      dirty: !state.doc.eq(this.saved),
      scenes: this.sceneList(state.doc),
      timeline: this.timelineShown ? this.timelineSource(state) : null,
      find: findSummary(state),
      words: this.wordsShown ? this.wordCount(state.doc) : null,
    };
  }

  private timelineSource(state: EditorState): TimelineSource {
    if (this.timeline.doc === state.doc && this.timeline.source) return this.timeline.source;
    const source = { entries: timelineEntries(state.doc), pages: pagePositions(state) };
    this.timeline = { doc: state.doc, source };
    return source;
  }

  /** Whether the timeline is shown: only then does every change work out what it needs. */
  showTimeline(shown: boolean): void {
    if (this.timelineShown === shown) return;
    this.timelineShown = shown;
    this.notify();
  }

  /** Whether the word count is shown: only then is it worked out on every change. */
  showWords(shown: boolean): void {
    if (this.wordsShown === shown) return;
    this.wordsShown = shown;
    this.notify();
  }

  private wordCount(doc: PMNode): number {
    if (this.words.doc !== doc) {
      let count = 0;
      // The printed text: each element on its own, so words don't join across elements.
      doc.forEach((node) => {
        if (node.isTextblock) count += countWords(node.textContent);
      });
      this.words = { doc, count };
    }
    return this.words.count;
  }

  private sceneList(doc: PMNode): SceneEntry[] {
    if (this.scenes.doc === doc) return this.scenes.list;
    const list = sceneEntries(doc);
    this.scenes = { doc, list: sameScenes(list, this.scenes.list) ? this.scenes.list : list };
    return this.scenes.list;
  }

  /** Puts the caret at the start of a scene's heading and scrolls it to the top. */
  jumpToScene(id: string): void {
    const { state } = this.view;
    const pos = scenePosition(state.doc, id);
    if (pos === null) return;
    const tr = state.tr.setSelection(TextSelection.create(state.doc, pos + 1));
    this.view.dispatch(tr.setMeta(autocompleteKey, { dismiss: true }));
    (this.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'start' });
    this.view.focus();
  }

  /**
   * Moves a scene or card before a heading, card or act break (null: to the end), and
   * sets `fields` on it (a new storyline), as one undoable step.
   */
  moveScene(id: string, before: string | null, fields?: SceneFields): void {
    if (!this.run(moveSceneTransaction(this.view.state, id, before, fields))) return;
    const pos = scenePosition(this.view.state.doc, id);
    if (pos !== null) {
      (this.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Sets a scene's or card's storyline, timeline title or summary. */
  setSceneFields(id: string, fields: SceneFields): void {
    this.run(setSceneFieldsTransaction(this.view.state, id, fields));
  }

  /** Plans a scene on the timeline: a card before `before` (null: at the end). */
  addCard(card: NewCard, before: string | null): void {
    this.run(insertCardTransaction(this.view.state, card, before));
  }

  /** Turns a card into an empty scene heading, and puts the caret there. */
  writeCard(id: string): void {
    if (!this.run(writeCardTransaction(this.view.state, id))) return;
    this.view.dispatch(this.view.state.tr.scrollIntoView());
    this.view.focus();
  }

  /** Removes a card or an act break. */
  removeTimelineItem(id: string): void {
    this.run(removeTimelineItemTransaction(this.view.state, id));
  }

  /** Starts an act just before a scene or card. */
  addAct(act: { id: string; name: string }, before: string): void {
    this.run(insertActTransaction(this.view.state, act, before));
  }

  renameAct(id: string, name: string): void {
    this.run(renameActTransaction(this.view.state, id, name));
  }

  /** Undo and redo from outside the text (the timeline), in the script's one history. */
  undo(): boolean {
    return undo(this.view.state, this.view.dispatch);
  }

  redo(): boolean {
    return redo(this.view.state, this.view.dispatch);
  }

  private run(tr: Transaction | null): boolean {
    if (!tr) return false;
    this.view.dispatch(tr.setMeta(autocompleteKey, { dismiss: true }));
    return true;
  }

  /** The baseline: the latest snapshot's script, or the current script if omitted. */
  setBaseline(blocks?: readonly ScriptBlock[]): void {
    this.saved = blocks ? blocksToDoc(blocks) : this.view.state.doc;
    this.notify();
  }

  get baseline(): ScriptBlock[] {
    return docToBlocks(this.saved);
  }

  setElement(type: ElementType): void {
    setElementType(type)(this.view.state, this.view.dispatch);
    this.view.focus();
  }

  setSettings(settings: ScriptSettings): void {
    this.view.dispatch(this.view.state.tr.setMeta(paginationKey, settings));
  }

  focus(): void {
    this.view.focus();
  }

  /** Finds `query` (null stops) and selects the first match from the caret. */
  find(query: FindQuery | null): void {
    this.view.dispatch(setQuery(this.view.state, query));
    const find = findKey.getState(this.view.state);
    if (find && find.current >= 0) this.run(select(this.view.state, find.current));
  }

  /** Selects the next (1) or previous (−1) match. */
  findNext(direction: 1 | -1): void {
    this.run(moveToMatch(this.view.state, direction));
  }

  /** Replaces the current match and selects the next one. */
  replace(replacement: string): void {
    this.run(replaceCurrent(this.view.state, replacement));
  }

  /** Replaces every match, as one undo step. Returns how many. */
  replaceAll(replacement: string): number {
    const count = findKey.getState(this.view.state)?.matches.length ?? 0;
    return this.run(replaceAll(this.view.state, replacement)) ? count : 0;
  }

  /**
   * Focus mode: the block with the caret stays sharp and the rest is dimmed. With typewriter
   * scrolling, the caret's line stays in the middle of the window.
   */
  setFocusMode(on: boolean, typewriter: boolean): void {
    this.focusMode = { on, typewriter: on && typewriter };
    this.view.dispatch(this.view.state.tr.setMeta(focusKey, on));
    this.centerCaret();
  }

  /** With typewriter scrolling, scrolls the caret's line to the middle of the window. */
  centerCaret(): void {
    if (!this.focusMode.typewriter) return;
    const scroller = this.view.dom.closest('.workspace');
    if (!scroller) return;
    const { top, bottom } = this.view.coordsAtPos(this.view.state.selection.head);
    const box = scroller.getBoundingClientRect();
    scroller.scrollTop += (top + bottom) / 2 - (box.top + box.height / 2);
  }

  destroy(): void {
    this.view.destroy();
  }

  private notify(): void {
    this.onUpdate(this.snapshot);
  }
}

function findSummary(state: EditorState): EditorSnapshot['find'] {
  const find = findKey.getState(state);
  return find?.query ? { count: find.matches.length, current: find.current } : null;
}

/** Accessibility attributes of the editable area, including the suggestion list. */
function editorAttributes(state: EditorState): Record<string, string> {
  const attrs: Record<string, string> = {
    class: 'script-text',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-label': 'Script text',
    spellcheck: 'true',
  };
  const ac = autocompleteKey.getState(state);
  if (ac?.active) {
    attrs['aria-controls'] = 'autocomplete-list';
    attrs['aria-activedescendant'] = `autocomplete-${ac.index}`;
    attrs['aria-autocomplete'] = 'list';
  }
  return attrs;
}
