/**
 * Draws the pagination engine's result in the editor. The browser never wraps
 * text (white-space: pre): every line break, page break, (MORE) and CONT'D comes
 * from the engine as a decoration, so the screen matches the page count and PDF.
 *
 * Vertical rhythm is exact: every line is 16 px, blank lines before an element are
 * CSS margins (script.css), and a page break widget is exactly the rest of the page
 * + bottom margin + gap + top margin, less the margin of the element after it.
 *
 * The engine re-paginates the whole script on every change (a few ms for 100
 * pages). Decorations are updated incrementally: the previous set is mapped through
 * the change and only elements whose layout differs get new ones. Building a full
 * DecorationSet costs time proportional to elements × decorations, too slow per
 * keystroke on a long script.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { ElementType } from '../screenplay/elements';
import { DEFAULT_SETTINGS, type ScriptSettings } from '../screenplay/model';
import {
  CHARS_PER_INCH,
  LINES_PER_INCH,
  LINES_PER_PAGE,
  PAGE,
  elementLayout,
} from '../screenplay/pagination/layout';
import {
  pageOfOffset,
  paginate,
  type BoxBreak,
  type ElementBox,
  type Pagination,
  type PaginationElement,
} from '../screenplay/pagination/paginate';
import { isElementNode } from './schema';

const DPI = 96;
const LINE = DPI / LINES_PER_INCH; // 16 px
const CH = DPI / CHARS_PER_INCH; // 9.6 px
/** Between the last line of one page and the first of the next. */
export const PAGE_GAP = 32;
const BETWEEN_PAGES = (PAGE.marginBottomIn + PAGE.marginTopIn) * DPI + PAGE_GAP;

export interface PaginationState {
  pagination: Pagination;
  settings: ScriptSettings;
  /** Document position of each element node, in order (pagination ids are indexes). */
  positions: number[];
  types: ElementType[];
  /** For each element, the index of its scene heading, or -1 before the first one. */
  sceneOf: number[];
  /** What each element's decorations depend on; equal signatures, equal decorations. */
  signatures: string[];
  decorations: DecorationSet;
}

export const paginationKey = new PluginKey<PaginationState>('pagination');

interface Measured {
  elements: PaginationElement[];
  nodes: PMNode[];
  positions: number[];
  types: ElementType[];
  sceneOf: number[];
  pagination: Pagination;
}

function measure(doc: PMNode, settings: ScriptSettings): Measured {
  const elements: PaginationElement[] = [];
  const nodes: PMNode[] = [];
  const positions: number[] = [];
  const types: ElementType[] = [];
  const sceneOf: number[] = [];
  let scene = -1;
  doc.forEach((node, pos) => {
    const type = node.type.name;
    if (!isElementNode(type)) return;
    const index = elements.length;
    if (type === 'sceneHeading') scene = index;
    elements.push({
      id: String(index),
      type,
      text: node.textContent,
      pageBreakBefore: !!node.attrs.pageBreakBefore,
      centered: !!node.attrs.centered,
      dual: type === 'character' && !!node.attrs.dual,
    });
    nodes.push(node);
    positions.push(pos);
    types.push(type);
    sceneOf.push(scene);
  });
  const pagination = paginate(elements, settings);
  return { elements, nodes, positions, types, sceneOf, pagination };
}

/** Blank lines CSS puts before an element of this type (script.css). */
function cssSpaceBefore(type: ElementType, settings: ScriptSettings, first: boolean): number {
  if (first) return 0;
  return elementLayout(type, settings).spaceBefore;
}

/** How one element is drawn: everything its decorations depend on. */
interface ElementPlan {
  /** Blank lines to force with a node decoration, or null when CSS already matches. */
  space: number | null;
  /** Margin CSS (or the node decoration) puts before the element, in lines. */
  margin: number;
  /** Offsets of soft wraps. */
  wraps: number[];
  breaks: readonly BoxBreak[];
  /** Left of (MORE)/CONT'D inside a break widget, in columns. */
  cueColumn: number;
  indent: number;
  cueSuffix: string | undefined;
  /** Dual dialogue: the element's column, and how far the right-hand speech moves up. */
  dual: ElementBox['dual'];
}

function plan(
  element: PaginationElement,
  box: ElementBox,
  settings: ScriptSettings,
  first: boolean,
): ElementPlan {
  const text = element.text;
  const css = cssSpaceBefore(element.type, settings, first);
  // At the top of a page the engine puts no space before an element; the break
  // widget before it absorbs the CSS margin instead.
  const topBreak = box.breaks.some((b) => b.at === 0);
  const expected = topBreak ? 0 : css;
  const space = box.spaceBefore === expected ? null : box.spaceBefore;
  const wraps: number[] = [];
  for (const lineStart of box.lineStarts) {
    if (lineStart === 0 || text[lineStart - 1] === '\n') continue;
    if (box.breaks.some((b) => b.at === lineStart)) continue;
    wraps.push(lineStart);
  }
  return {
    space,
    margin: space ?? css,
    wraps,
    breaks: box.breaks,
    cueColumn: elementLayout('character', settings).indent,
    indent: elementLayout(element.type, settings, element.centered).indent,
    cueSuffix: box.cueSuffix,
    dual: box.dual,
  };
}

function signature(p: ElementPlan, nodeSize: number): string {
  const breaks = p.breaks.map((b) => `${b.at}:${b.fillLines}:${b.more}:${b.contd ?? ''}`);
  const dual = p.dual
    ? `${p.dual.side}:${p.dual.indent}:${p.dual.lift ?? ''}:${p.dual.pad ?? ''}`
    : '';
  return `${nodeSize}|${p.space}|${p.margin}|${p.wraps.join(',')}|${breaks.join(',')}|${p.indent}|${p.cueSuffix ?? ''}|${dual}`;
}

/** Dual dialogue: the column, and for the right-hand speech, up beside the left one. */
function dualAttrs(dual: NonNullable<ElementBox['dual']>) {
  const style = [`margin-left: calc(${dual.indent} * var(--ch))`];
  if (dual.lift) style.push(`margin-top: calc(${-dual.lift} * var(--script-line))`);
  if (dual.pad) style.push(`padding-bottom: calc(${dual.pad} * var(--script-line))`);
  return { class: `dual dual-${dual.side}`, style: style.join('; ') };
}

function breakWidget(brk: BoxBreak, left: number, height: number, inline: boolean) {
  return () => {
    const el = document.createElement(inline ? 'span' : 'div');
    el.className = 'page-break';
    el.contentEditable = 'false';
    el.setAttribute('aria-hidden', 'true');
    el.style.height = `${height}px`;
    if (brk.more) {
      const more = document.createElement('span');
      more.className = 'pb-more';
      more.textContent = '(MORE)';
      more.style.left = `${left}px`;
      el.append(more);
    }
    if (brk.contd) {
      const cue = document.createElement('span');
      cue.className = 'pb-contd';
      cue.textContent = brk.contd;
      cue.style.left = `${left}px`;
      el.append(cue);
    }
    return el;
  };
}

function lineBreakWidget(): HTMLElement {
  const el = document.createElement('span');
  el.className = 'line-wrap';
  return el;
}

function cueSuffixWidget(text: string) {
  return () => {
    const el = document.createElement('span');
    el.className = 'cue-suffix';
    el.contentEditable = 'false';
    el.textContent = text;
    return el;
  };
}

function elementDecorations(pos: number, node: PMNode, p: ElementPlan): Decoration[] {
  const decorations: Decoration[] = [];
  const start = pos + 1;
  if (p.space !== null) {
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, { class: `sb${p.space}` }, { key: `sb${p.space}` }),
    );
  }
  if (p.dual) {
    const attrs = dualAttrs(p.dual);
    decorations.push(Decoration.node(pos, pos + node.nodeSize, attrs, { key: attrs.style }));
  }
  for (const brk of p.breaks) {
    const total =
      (brk.more ? LINE : 0) + brk.fillLines * LINE + BETWEEN_PAGES + (brk.contd ? LINE : 0);
    const key = `pb:${brk.fillLines}:${brk.more}:${brk.contd ?? ''}`;
    if (brk.at === 0) {
      const height = total - p.margin * LINE;
      decorations.push(
        Decoration.widget(pos, breakWidget(brk, p.cueColumn * CH, height, false), {
          side: -1,
          key: `${key}:${height}`,
          ignoreSelection: true,
        }),
      );
    } else {
      const left = (p.cueColumn - p.indent) * CH;
      decorations.push(
        Decoration.widget(start + brk.at, breakWidget(brk, left, total, true), {
          side: -1,
          key: `${key}:in:${left}`,
          marks: [],
        }),
      );
    }
  }
  for (const offset of p.wraps) {
    decorations.push(
      Decoration.widget(start + offset, lineBreakWidget, { side: -1, key: 'wrap', marks: [] }),
    );
  }
  if (p.cueSuffix) {
    decorations.push(
      Decoration.widget(pos + node.nodeSize - 1, cueSuffixWidget(p.cueSuffix), {
        side: 1,
        key: `cue:${p.cueSuffix}`,
        marks: [],
      }),
    );
  }
  return decorations;
}

function plans(m: Measured, settings: ScriptSettings) {
  // (doc.nodeAt is linear in the number of elements: use the nodes collected above.)
  return m.elements.map((element, i) => {
    const pos = m.positions[i]!;
    const node = m.nodes[i]!;
    const p = plan(element, m.pagination.boxes.get(element.id)!, settings, i === 0);
    return { pos, node, plan: p, signature: signature(p, node.nodeSize) };
  });
}

function compute(doc: PMNode, settings: ScriptSettings): PaginationState {
  const m = measure(doc, settings);
  const items = plans(m, settings);
  const decorations = items.flatMap((it) => elementDecorations(it.pos, it.node, it.plan));
  return {
    pagination: m.pagination,
    settings,
    positions: m.positions,
    types: m.types,
    sceneOf: m.sceneOf,
    signatures: items.map((it) => it.signature),
    decorations: DecorationSet.create(doc, decorations),
  };
}

/** Ranges of the new document the transaction changed. */
function changedRanges(tr: Transaction): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  tr.mapping.maps.forEach((map, i) => {
    const rest = tr.mapping.slice(i + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      ranges.push([rest.map(newStart, -1), rest.map(newEnd, 1)]);
    });
  });
  return ranges;
}

function update(tr: Transaction, previous: PaginationState): PaginationState {
  const doc = tr.doc;
  const { settings } = previous;
  const m = measure(doc, settings);
  const items = plans(m, settings);

  // Signature of each surviving element, keyed by its position in the new document.
  const old = new Map<number, string>();
  previous.positions.forEach((pos, i) => {
    const result = tr.mapping.mapResult(pos, 1);
    if (!result.deleted) old.set(result.pos, previous.signatures[i]!);
  });
  const changed = changedRanges(tr);

  let decorations = previous.decorations.map(tr.mapping, doc);
  const remove: Decoration[] = [];
  const add: Decoration[] = [];
  for (const { pos, node, plan: p, signature: sig } of items) {
    const end = pos + node.nodeSize;
    const touched = changed.some(([from, to]) => from <= end && to >= pos);
    if (!touched && old.get(pos) === sig) continue;
    for (const d of decorations.find(pos, end)) if (d.from >= pos && d.from < end) remove.push(d);
    add.push(...elementDecorations(pos, node, p));
  }
  if (remove.length) decorations = decorations.remove(remove);
  if (add.length) decorations = decorations.add(doc, add);

  return {
    pagination: m.pagination,
    settings,
    positions: m.positions,
    types: m.types,
    sceneOf: m.sceneOf,
    signatures: items.map((it) => it.signature),
    decorations,
  };
}

/** Meta to change pagination settings: tr.setMeta(paginationKey, settings). */
export function paginationPlugin(
  initial: ScriptSettings = DEFAULT_SETTINGS,
): Plugin<PaginationState> {
  return new Plugin<PaginationState>({
    key: paginationKey,
    state: {
      init: (_config, state) => compute(state.doc, initial),
      apply(tr, previous, _old, state) {
        const settings = tr.getMeta(paginationKey) as ScriptSettings | undefined;
        if (settings) return compute(state.doc, settings);
        return tr.docChanged ? update(tr, previous) : previous;
      },
    },
    props: {
      decorations: (state) => paginationKey.getState(state)?.decorations ?? DecorationSet.empty,
      attributes: (state): Record<string, string> => ({
        'data-heading-space': String(
          paginationKey.getState(state)?.settings.sceneHeadingSpaceBefore ?? 2,
        ),
      }),
    },
  });
}

/** Where an element begins, in pages from the start of the script (2.5 = halfway down page 3). */
function boxPosition(box: ElementBox): number {
  return box.page + box.line / LINES_PER_PAGE;
}

export interface PagePositions {
  /** Where each heading, card and section starts. Comments take no room: they start where the next element does. */
  starts: Map<string, number>;
  /** Where the script ends. */
  end: number;
}

/** Page positions for the timeline's "by page" view. */
export function pagePositions(state: EditorState): PagePositions {
  const starts = new Map<string, number>();
  const p = paginationKey.getState(state);
  if (!p) return { starts, end: 0 };
  const pages = p.pagination.pages;
  const end = Math.max(0, pages.length - 1) + (pages.at(-1)?.lines.length ?? 0) / LINES_PER_PAGE;
  let element = 0;
  const waiting: string[] = [];
  state.doc.forEach((node) => {
    const id = node.attrs.id as string | null;
    if (!isElementNode(node.type.name)) {
      if (id) waiting.push(id);
      return;
    }
    const box = p.pagination.boxes.get(String(element++));
    const at = box ? boxPosition(box) : end;
    for (const w of waiting) starts.set(w, at);
    waiting.length = 0;
    if (id) starts.set(id, at);
  });
  for (const w of waiting) starts.set(w, end);
  return { starts, end };
}

export interface CaretInfo {
  element: ElementType | null;
  /** 0-based page of the caret. */
  page: number;
  pageCount: number;
  /** The heading's id, its 1-based number and its text; null before the first scene. */
  scene: { id: string; number: number; heading: string } | null;
  /** Where the caret's line is, in pages from the start (the timeline's playhead). */
  position: number;
}

/** Where the caret is: element, page and scene, for the status bar. */
export function caretInfo(state: EditorState): CaretInfo {
  const p = paginationKey.getState(state);
  if (!p) return { element: null, page: 0, pageCount: 1, scene: null, position: 0 };
  const head = state.selection.head;
  // Last element starting at or before the caret.
  let lo = 0;
  let hi = p.positions.length - 1;
  let index = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (p.positions[mid]! <= head) {
      index = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const pageCount = p.pagination.pages.length;
  if (index < 0) return { element: null, page: 0, pageCount, scene: null, position: 0 };

  const box = p.pagination.boxes.get(String(index));
  const offset = Math.max(0, head - p.positions[index]! - 1);
  const page = box ? pageOfOffset(box, offset) : 0;
  // The element's own line, or the top of the page it carries on to.
  let position = page;
  if (box) {
    const line = box.lineStarts.filter((start) => start <= offset).length - 1;
    position = page === box.page ? boxPosition(box) + Math.max(0, line) / LINES_PER_PAGE : page;
  }
  const headingIndex = p.sceneOf[index]!;
  let scene: CaretInfo['scene'] = null;
  if (headingIndex >= 0) {
    let number = 0;
    for (let i = 0; i <= headingIndex; i++) if (p.types[i] === 'sceneHeading') number++;
    const node = state.doc.nodeAt(p.positions[headingIndex]!);
    scene = { id: (node?.attrs.id as string) ?? '', number, heading: node?.textContent ?? '' };
  }
  return { element: p.types[index] ?? null, page, pageCount, scene, position };
}
