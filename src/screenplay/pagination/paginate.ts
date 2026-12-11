/**
 * Pagination: a pure, deterministic function from script elements to pages.
 * The same result draws the pages on screen and in the PDF.
 *
 * Rules:
 * - Space before an element is dropped at the top of a page.
 * - A scene heading (or shot) is never the last thing on a page.
 * - A speech (character cue + parentheticals + dialogue) never leaves its cue alone
 *   and never splits a parenthetical or breaks right after one. Dialogue splits only
 *   at a sentence boundary with at least 2 lines on each side; the page ends with
 *   (MORE) and the next starts with CHARACTER (CONT'D).
 * - Action splits at a sentence boundary with at least 2 lines on each side,
 *   otherwise it moves to the next page whole.
 * - Anything still taller than a page is cut at a line boundary.
 */
import type { ElementType } from '../elements';
import { DEFAULT_SETTINGS, type ScriptSettings } from '../model';
import {
  CONTD,
  LINES_PER_PAGE,
  MORE_TEXT,
  dualLayout,
  elementLayout,
  lineColumn,
  type ElementLayout,
} from './layout';
import { sentenceStarts, wrapText, type Line } from './wrap';

export interface PaginationElement {
  id: string;
  type: ElementType;
  text: string;
  pageBreakBefore?: boolean;
  centered?: boolean;
  /** Character: the second speech of dual dialogue, printed beside the one before. */
  dual?: boolean;
}

export type PageLine =
  | { kind: 'blank' }
  | {
      kind: 'text';
      elementId: string;
      type: ElementType;
      /** Offsets of the printed text in the element's text. */
      start: number;
      end: number;
      text: string;
      /** Column from the left margin. */
      column: number;
    }
  /** "(MORE)" at the bottom of a page, or the "CHARACTER (CONT'D)" cue at the top of the next. */
  | { kind: 'more' | 'contd'; elementId: string; text: string; column: number };

export interface Page {
  lines: PageLine[];
  /** Dual dialogue: the right-hand speech, beside `lines` at the same rows. */
  beside?: Array<{ row: number; line: PageLine }>;
}

/** A page break inside an element, or right before it (at = 0). */
export interface BoxBreak {
  /** Text offset where the next page starts. */
  at: number;
  /** Blank lines left at the bottom of the page that ends here, after any (MORE). */
  fillLines: number;
  /** "(MORE)" printed at the bottom of the page that ends here. */
  more: boolean;
  /** Cue repeated at the top of the next page, e.g. "MAYA (CONT'D)". */
  contd?: string;
}

/** How one element is laid out: everything the editor needs to draw it. */
export interface ElementBox {
  id: string;
  /** Page (0-based) of the element's first printed line. */
  page: number;
  /** Line on that page of its first printed line. */
  line: number;
  /** Blank lines placed before it: the layout's space, or 0 at the top of a page. */
  spaceBefore: number;
  /** Text offset where each printed line starts. */
  lineStarts: number[];
  breaks: BoxBreak[];
  /** Printed after a character cue, e.g. " (CONT'D)" (automatic CONT'D setting). */
  cueSuffix?: string;
  /**
   * Part of dual dialogue: its column, and for the right-hand speech, how many lines its cue
   * goes up (beside the left one) and how many blank lines follow its last element (when the
   * left speech is longer).
   */
  dual?: { side: 'left' | 'right'; indent: number; lift?: number; pad?: number };
}

export interface Pagination {
  pages: Page[];
  boxes: Map<string, ElementBox>;
}

// ---- Wrapping with a cache: unchanged elements are never re-wrapped ----------

const wrapCache = new Map<string, Line[]>();

function wrap(text: string, width: number): Line[] {
  const key = `${width}\u0000${text}`;
  let lines = wrapCache.get(key);
  if (!lines) {
    if (wrapCache.size > 50_000) wrapCache.clear();
    lines = wrapText(text, width);
    wrapCache.set(key, lines);
  }
  return lines;
}

/** Wraps text[from, to) and returns lines with offsets in the whole text. */
function wrapRange(text: string, from: number, to: number, width: number): Line[] {
  const lines = wrap(text.slice(from, to), width);
  return from === 0 ? lines : lines.map((l) => ({ start: l.start + from, end: l.end + from }));
}

/** End of the text printed before a split at `at`: a hard line break there is not printed. */
function endBefore(text: string, at: number): number {
  return text[at - 1] === '\n' ? at - 1 : at;
}

// ---- Units: what the pager places ----------------------------------------------

/** An element, or what is left of it after a page break (from `from`). */
interface Piece {
  el: PaginationElement;
  layout: ElementLayout;
  from: number;
}

type Speech = { kind: 'speech'; cue: Piece; cueText: string; items: Piece[] };

type Unit =
  | { kind: 'single'; piece: Piece }
  | Speech
  /** Two speeches side by side; `plain` is them one after the other, if they can't be. */
  | { kind: 'dual'; left: Speech; right: Speech; plain: [Speech, Speech] };

/** Character name without extensions: "DEV (O.S.)" -> "DEV". */
export function cueName(text: string): string {
  return text
    .replace(/\^\s*$/, '')
    .replace(/\([^)]*\)/g, '')
    .trim()
    .toUpperCase();
}

function contdCue(text: string): string {
  const base = text
    .replace(/\^\s*$/, '')
    .replace(/\(\s*CONT['’]?D\s*\)/gi, '')
    .trim();
  return `${base} ${CONTD}`;
}

function buildUnits(elements: readonly PaginationElement[], settings: ScriptSettings): Unit[] {
  const piece = (el: PaginationElement): Piece => ({
    el,
    layout: elementLayout(el.type, settings, el.centered),
    from: 0,
  });
  const units: Unit[] = [];
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]!;
    if (el.type === 'character') {
      const items: Piece[] = [];
      while (i + 1 < elements.length) {
        const next = elements[i + 1]!;
        if (next.type !== 'dialogue' && next.type !== 'parenthetical') break;
        if (next.pageBreakBefore) break;
        items.push(piece(next));
        i++;
      }
      if (items.length > 0) {
        const speech: Speech = { kind: 'speech', cue: piece(el), cueText: el.text, items };
        const before = units.at(-1);
        if (el.dual && before?.kind === 'speech' && !el.pageBreakBefore) {
          units[units.length - 1] = {
            kind: 'dual',
            left: inColumn(before, 'left'),
            right: inColumn(speech, 'right'),
            plain: [before, speech],
          };
        } else {
          units.push(speech);
        }
        continue;
      }
    }
    units.push({ kind: 'single', piece: piece(el) });
  }
  return units;
}

function inColumn(speech: Speech, side: 'left' | 'right'): Speech {
  const at = (p: Piece): Piece => ({ ...p, layout: dualLayout(p.el.type, side) });
  return { ...speech, cue: at(speech.cue), items: speech.items.map(at) };
}

/** Printed lines of a whole speech: its cue and items. */
function speechHeight(speech: Speech): number {
  return (
    wrap(speech.cueText, speech.cue.layout.width).length +
    speech.items.reduce((n, p) => n + pieceLines(p).length, 0)
  );
}

// ---- Fitting: how much of a unit fits in the lines left ------------------------

type Fit =
  | { kind: 'all' }
  | { kind: 'none' }
  /** Single element: split at text offset `at`; `lines` printed lines before it. */
  | { kind: 'split'; at: number; lines: number }
  /** Speech: break before item `item` (at = its start) or inside it at text offset `at`. */
  | { kind: 'speechSplit'; item: number; at: number; lines: number };

function pieceLines(p: Piece): Line[] {
  return wrapRange(p.el.text, p.from, p.el.text.length, p.layout.width);
}

function splittable(type: ElementType): boolean {
  return type === 'action' || type === 'general';
}

/**
 * Split points inside a piece, latest first, with the printed lines before and
 * after each. Normal: sentence boundaries, at least 2 lines each side. Relaxed
 * (only when a piece is taller than a page): any line boundary.
 */
function splitPoints(
  p: Piece,
  relaxed: boolean,
): Array<{ at: number; before: number; after: number }> {
  const text = p.el.text;
  const all = pieceLines(p);
  const offsets = relaxed
    ? all.slice(1).map((l) => l.start)
    : sentenceStarts(text).filter((s) => s > p.from);
  const min = relaxed ? 1 : 2;
  const points: Array<{ at: number; before: number; after: number }> = [];
  for (let i = offsets.length - 1; i >= 0; i--) {
    const at = offsets[i]!;
    const before = wrapRange(text, p.from, endBefore(text, at), p.layout.width).length;
    const after = wrapRange(text, at, text.length, p.layout.width).length;
    if (before >= min && after >= min) points.push({ at, before, after });
  }
  return points;
}

function fitSingle(p: Piece, space: number, room: number, relaxed: boolean): Fit {
  const lines = pieceLines(p).length;
  if (space + lines <= room) return { kind: 'all' };
  if (!splittable(p.el.type) && !relaxed) return { kind: 'none' };
  for (const point of splitPoints(p, relaxed)) {
    if (space + point.before <= room) return { kind: 'split', at: point.at, lines: point.before };
  }
  return { kind: 'none' };
}

function fitSpeech(
  unit: Extract<Unit, { kind: 'speech' }>,
  cueText: string,
  space: number,
  room: number,
  relaxed: boolean,
): Fit {
  const cueLines = wrap(cueText, unit.cue.layout.width).length;
  const itemLines = unit.items.map((p) => pieceLines(p).length);
  const total = space + cueLines + itemLines.reduce((a, b) => a + b, 0);
  if (total <= room) return { kind: 'all' };

  // Latest break first. Each break leaves "(MORE)" at the bottom: one more line.
  for (let i = unit.items.length - 1; i >= 0; i--) {
    const item = unit.items[i]!;
    const linesBefore = space + cueLines + itemLines.slice(0, i).reduce((a, b) => a + b, 0);
    const canSplitInside =
      item.el.type === 'dialogue' || (relaxed && item.el.type !== 'parenthetical');
    if (canSplitInside) {
      for (const point of splitPoints(item, relaxed)) {
        const lines = linesBefore + point.before;
        if (lines + 1 <= room) return { kind: 'speechSplit', item: i, at: point.at, lines };
      }
    }
    // Break between items: never right after a parenthetical, never before the first item.
    if (i > 0 && unit.items[i - 1]!.el.type !== 'parenthetical' && linesBefore + 1 <= room) {
      return { kind: 'speechSplit', item: i, at: item.from, lines: linesBefore };
    }
  }
  return { kind: 'none' };
}

// ---- The pager ------------------------------------------------------------------

class Pager {
  readonly pages: PageLine[][] = [[]];
  /** Per page, dual dialogue's right-hand lines and their rows. */
  readonly besides: Array<Array<{ row: number; line: PageLine }>> = [[]];
  readonly boxes = new Map<string, ElementBox>();
  /** A break that happened right before the next element placed. */
  private pendingBreak: BoxBreak | null = null;

  get current(): PageLine[] {
    return this.pages[this.pages.length - 1]!;
  }
  get room(): number {
    return LINES_PER_PAGE - this.current.length;
  }
  get atTop(): boolean {
    return this.current.length === 0;
  }

  space(layout: ElementLayout): number {
    return this.atTop ? 0 : layout.spaceBefore;
  }

  /** Ends the page. A break inside `box` is recorded there; otherwise before the next element. */
  breakPage(options: {
    more?: { id: string; column: number };
    contd?: string;
    box?: ElementBox;
    at?: number;
  }) {
    if (options.more) {
      this.current.push({
        kind: 'more',
        elementId: options.more.id,
        text: MORE_TEXT,
        column: options.more.column,
      });
    }
    const brk: BoxBreak = { at: options.at ?? 0, fillLines: this.room, more: !!options.more };
    if (options.contd) brk.contd = options.contd;
    if (options.box && brk.at > 0) options.box.breaks.push(brk);
    else this.pendingBreak = brk;
    this.pages.push([]);
    this.besides.push([]);
  }

  /** Places a piece's lines beside the page's rows from `row` (dual dialogue's right side). */
  placeBeside(p: Piece, lines: readonly Line[], row: number): ElementBox {
    const box: ElementBox = {
      id: p.el.id,
      page: this.pages.length - 1,
      line: row,
      spaceBefore: 0,
      lineStarts: [],
      breaks: [],
    };
    this.boxes.set(p.el.id, box);
    const beside = this.besides[this.besides.length - 1]!;
    lines.forEach((line, i) => {
      const text = p.el.text.slice(line.start, line.end);
      box.lineStarts.push(line.start);
      beside.push({
        row: row + i,
        line: {
          kind: 'text',
          elementId: p.el.id,
          type: p.el.type,
          start: line.start,
          end: line.end,
          text,
          column: lineColumn(p.layout, text.length),
        },
      });
    });
    return box;
  }

  /** Places printed lines of an element (or part of one) on the current page. */
  placeLines(p: Piece, lines: readonly Line[], space: number, suffix?: string): ElementBox {
    const page = this.pages.length - 1;
    for (let i = 0; i < space; i++) this.current.push({ kind: 'blank' });
    let box = this.boxes.get(p.el.id);
    if (!box) {
      box = {
        id: p.el.id,
        page,
        line: this.current.length,
        spaceBefore: space,
        lineStarts: [],
        breaks: [],
      };
      if (suffix) box.cueSuffix = suffix;
      if (this.pendingBreak) box.breaks.push(this.pendingBreak);
      this.boxes.set(p.el.id, box);
    }
    this.pendingBreak = null;
    lines.forEach((line, i) => {
      const raw = p.el.text.slice(line.start, line.end);
      const text = suffix && i === lines.length - 1 ? raw + suffix : raw;
      box.lineStarts.push(line.start);
      this.current.push({
        kind: 'text',
        elementId: p.el.id,
        type: p.el.type,
        start: line.start,
        end: line.end,
        text,
        column: lineColumn(p.layout, text.length),
      });
    });
    return box;
  }

  /** Emits a repeated cue at the top of a page. */
  placeContd(cue: Piece, text: string) {
    this.current.push({
      kind: 'contd',
      elementId: cue.el.id,
      text,
      column: cue.layout.indent,
    });
  }
}

/** Minimal lines a unit needs on this page; used to keep scene headings with what follows. */
function canStartHere(unit: Unit | undefined, roomAfter: number): boolean {
  if (!unit) return true;
  if (unit.kind === 'single') {
    if (unit.piece.el.pageBreakBefore) return true;
    const space = unit.piece.layout.spaceBefore;
    return fitSingle(unit.piece, space, roomAfter, false).kind !== 'none';
  }
  if (unit.kind === 'dual') {
    const height = Math.max(speechHeight(unit.left), speechHeight(unit.right));
    return unit.left.cue.layout.spaceBefore + height <= roomAfter;
  }
  if (unit.items[0]?.el.pageBreakBefore || unit.cue.el.pageBreakBefore) return true;
  const space = unit.cue.layout.spaceBefore;
  return fitSpeech(unit, unit.cueText, space, roomAfter, false).kind !== 'none';
}

function keepsWithNext(type: ElementType): boolean {
  return type === 'sceneHeading' || type === 'shot';
}

function placeSingle(pager: Pager, piece: Piece, next: Unit | undefined) {
  let p = piece;
  for (let guard = 0; guard < 10_000; guard++) {
    const space = pager.space(p.layout);
    const lines = pieceLines(p);

    // A scene heading must not be the last thing on the page.
    if (p.from === 0 && keepsWithNext(p.el.type) && !pager.atTop) {
      const roomAfter = pager.room - space - lines.length;
      if (roomAfter < 0 || !canStartHere(next, roomAfter)) {
        pager.breakPage({});
        continue;
      }
    }

    const fit = fitSingle(p, space, pager.room, false);
    if (fit.kind === 'all') {
      pager.placeLines(p, lines, space);
      return;
    }
    if (fit.kind === 'split') {
      const before = wrapRange(p.el.text, p.from, endBefore(p.el.text, fit.at), p.layout.width);
      const box = pager.placeLines(p, before, space);
      pager.breakPage({ box, at: fit.at });
      p = { ...p, from: fit.at };
      continue;
    }
    if (!pager.atTop) {
      pager.breakPage({});
      continue;
    }
    // Taller than a whole page and no sentence break: cut at a line boundary.
    const forced = fitSingle(p, 0, pager.room, true);
    if (forced.kind === 'split') {
      const before = wrapRange(p.el.text, p.from, endBefore(p.el.text, forced.at), p.layout.width);
      const box = pager.placeLines(p, before, 0);
      pager.breakPage({ box, at: forced.at });
      p = { ...p, from: forced.at };
      continue;
    }
    pager.placeLines(p, lines, 0); // cannot happen with real text; never loop forever
    return;
  }
}

function placeSpeech(
  pager: Pager,
  unit: Extract<Unit, { kind: 'speech' }>,
  cueSuffix: string | undefined,
) {
  const cueText = unit.cueText + (cueSuffix ?? '');
  let items = unit.items;
  let continued = false; // after a page break: the cue is the repeated CONT'D cue

  for (let guard = 0; guard < 10_000; guard++) {
    const current = { ...unit, items };
    const thisCue = continued ? contdCue(unit.cueText) : cueText;
    const space = continued ? 0 : pager.space(unit.cue.layout);
    let fit = fitSpeech(current, thisCue, space, pager.room, false);
    if (fit.kind === 'none') {
      if (!pager.atTop) {
        pager.breakPage({});
        continue;
      }
      fit = fitSpeech(current, thisCue, space, pager.room, true);
    }

    // The cue (or its CONT'D repeat).
    if (continued) pager.placeContd(unit.cue, thisCue);
    else pager.placeLines(unit.cue, wrap(unit.cueText, unit.cue.layout.width), space, cueSuffix);

    if (fit.kind === 'all' || fit.kind === 'none') {
      for (const item of items) pager.placeLines(item, pieceLines(item), 0);
      return;
    }
    if (fit.kind !== 'speechSplit') return;

    for (const item of items.slice(0, fit.item)) pager.placeLines(item, pieceLines(item), 0);
    const splitItem = items[fit.item]!;
    const more = { id: unit.cue.el.id, column: unit.cue.layout.indent };
    const contd = contdCue(unit.cueText);
    if (fit.at > splitItem.from) {
      const box = pager.placeLines(
        splitItem,
        wrapRange(
          splitItem.el.text,
          splitItem.from,
          endBefore(splitItem.el.text, fit.at),
          splitItem.layout.width,
        ),
        0,
      );
      pager.breakPage({ more, contd, box, at: fit.at });
      items = [{ ...splitItem, from: fit.at }, ...items.slice(fit.item + 1)];
    } else {
      pager.breakPage({ more, contd });
      items = items.slice(fit.item);
    }
    continued = true;
  }
}

/**
 * Dual dialogue: both speeches side by side, never split. If together they are taller than a
 * page, they print one after the other instead.
 */
function placeDual(pager: Pager, unit: Extract<Unit, { kind: 'dual' }>) {
  const { left, right } = unit;
  const leftHeight = speechHeight(left);
  const rightHeight = speechHeight(right);
  const height = Math.max(leftHeight, rightHeight);
  if (height > LINES_PER_PAGE) {
    placeSpeech(pager, unit.plain[0], undefined);
    placeSpeech(pager, unit.plain[1], undefined);
    return;
  }
  if (pager.space(left.cue.layout) + height > pager.room) pager.breakPage({});
  const space = pager.space(left.cue.layout);

  const linesOf = (speech: Speech, p: Piece, i: number) =>
    i === 0 ? wrap(speech.cueText, p.layout.width) : pieceLines(p);

  const top = pager.current.length + space;
  [left.cue, ...left.items].forEach((p, i) => {
    const box = pager.placeLines(p, linesOf(left, p, i), i === 0 ? space : 0);
    box.dual = { side: 'left', indent: p.layout.indent };
  });

  let row = top;
  const pieces = [right.cue, ...right.items];
  pieces.forEach((p, i) => {
    const lines = linesOf(right, p, i);
    const box = pager.placeBeside(p, lines, row);
    box.dual = { side: 'right', indent: p.layout.indent };
    if (i === 0) box.dual.lift = leftHeight;
    if (i === pieces.length - 1) box.dual.pad = Math.max(0, leftHeight - rightHeight);
    row += lines.length;
  });
  for (let i = leftHeight; i < rightHeight; i++) pager.current.push({ kind: 'blank' });
}

/** Paginates the script. Pure: the same elements and settings give the same pages. */
export function paginate(
  elements: readonly PaginationElement[],
  settings: ScriptSettings = DEFAULT_SETTINGS,
): Pagination {
  const pager = new Pager();
  const units = buildUnits(elements, settings);
  let lastSpeaker: string | null = null;

  units.forEach((unit, i) => {
    const first =
      unit.kind === 'single' ? unit.piece : unit.kind === 'dual' ? unit.left.cue : unit.cue;
    if (first.el.pageBreakBefore && !pager.atTop) pager.breakPage({});

    if (unit.kind === 'single') {
      placeSingle(pager, unit.piece, units[i + 1]);
      const t = unit.piece.el.type;
      if (t !== 'action' && t !== 'general') lastSpeaker = null;
      return;
    }

    if (unit.kind === 'dual') {
      placeDual(pager, unit);
      lastSpeaker = null;
      return;
    }

    const name = cueName(unit.cueText);
    const auto =
      settings.autoContd && name === lastSpeaker && !/CONT['’]?D/i.test(unit.cueText)
        ? ` ${CONTD}`
        : undefined;
    placeSpeech(pager, unit, auto);
    lastSpeaker = name;
  });

  // A trailing empty page can only come from a break with nothing after it.
  if (pager.pages.length > 1 && pager.current.length === 0) {
    pager.pages.pop();
    pager.besides.pop();
  }
  return {
    pages: pager.pages.map((lines, i) => {
      const beside = pager.besides[i]!;
      return beside.length ? { lines, beside } : { lines };
    }),
    boxes: pager.boxes,
  };
}

/** Page (0-based) of a text offset inside an element. */
export function pageOfOffset(box: ElementBox, offset: number): number {
  let page = box.page;
  for (const brk of box.breaks) if (brk.at > 0 && offset >= brk.at) page++;
  return page;
}
