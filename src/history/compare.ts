/**
 * The compare view's content: the scenes that differ between two versions, laid
 * out as they print (same wrapping and indents as the pages), with the page each
 * starts on. Pure: no React.
 */
import { diffScenes, type RowStatus, type SceneDiff } from '../screenplay/diff';
import {
  plainText,
  type ScriptBlock,
  type ScriptElement,
  type ScriptSettings,
  type TextRun,
} from '../screenplay/model';
import { elementLayout, lineColumn, type ElementLayout } from '../screenplay/pagination/layout';
import { paginate } from '../screenplay/pagination/paginate';
import { wrapText } from '../screenplay/pagination/wrap';
import { paginationElements } from '../screenplay/summary';

export interface CompareLine {
  /** Runs of this line, styles kept. */
  runs: TextRun[];
  /** Columns from the element's indent to where this line starts. */
  offset: number;
}

export interface CompareRow {
  block: ScriptElement;
  status: RowStatus;
  layout: ElementLayout;
  lines: CompareLine[];
  /** Blank lines before it. */
  spaceBefore: number;
  /** "+" or "−" in the margin: on each changed element, once per speech. */
  marker: '+' | '−' | null;
}

export interface CompareSheet {
  scene: SceneDiff;
  /** 1-based page the scene starts on: in A, or in B for a scene only B has. */
  page: number;
  rows: CompareRow[];
}

/** The runs between two text offsets. */
function slice(runs: readonly TextRun[], from: number, to: number): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const run of runs) {
    const end = at + run.text.length;
    const a = Math.max(from, at);
    const b = Math.min(to, end);
    if (b > a) out.push({ ...run, text: run.text.slice(a - at, b - at) });
    at = end;
  }
  return out;
}

/** One element laid out as it prints (wrapped and indented), for the compare and merge views. */
export function layoutRow(
  block: ScriptElement,
  status: RowStatus,
  settings: ScriptSettings,
  first: boolean,
  marker: CompareRow['marker'],
): CompareRow {
  const layout = elementLayout(block.type, settings, block.centered);
  const text = plainText(block.content);
  const lines = wrapText(text, layout.width).map((line) => {
    // A hard line break ends a line; it isn't printed.
    const end = text[line.end - 1] === '\n' ? line.end - 1 : line.end;
    return {
      runs: slice(block.content, line.start, end),
      offset: lineColumn(layout, end - line.start) - layout.indent,
    };
  });
  return {
    block,
    status,
    layout,
    lines: lines.length ? lines : [{ runs: [], offset: 0 }],
    spaceBefore: first ? 0 : layout.spaceBefore,
    marker,
  };
}

/** The scenes that differ between A and B, ready to draw. */
export function compareSheets(
  a: readonly ScriptBlock[],
  b: readonly ScriptBlock[],
  settings: ScriptSettings,
): CompareSheet[] {
  const changed = diffScenes(a, b).filter((scene) => scene.status !== 'same');
  if (!changed.length) return [];
  const pagesA = paginate(paginationElements(a), settings).boxes;
  const pagesB = paginate(paginationElements(b), settings).boxes;

  return changed.map((scene) => {
    const first = scene.rows[0]!;
    const inA = scene.rows.find((r) => r.status !== 'onlyB');
    const box = inA ? pagesA.get(inA.block.id) : pagesB.get(first.block.id);
    let previous: RowStatus | null = null;
    const rows = scene.rows.map((row, i) => {
      // A marker for each changed element, but one per speech.
      const inSpeech =
        row.status === previous &&
        (row.block.type === 'parenthetical' || row.block.type === 'dialogue');
      const marker = row.status === 'same' || inSpeech ? null : row.status === 'onlyB' ? '+' : '−';
      previous = row.status;
      return layoutRow(row.block, row.status, settings, i === 0, marker);
    });
    return { scene, page: (box?.page ?? 0) + 1, rows };
  });
}
