/**
 * Page and element geometry in characters and lines.
 * US Letter, Courier 12 pt: 10 characters per inch, 6 lines per inch.
 * Columns count from the left margin (1.5 in from the paper edge).
 */
import type { ElementType } from '../elements';
import type { ScriptSettings } from '../model';

export const CHARS_PER_INCH = 10;
export const LINES_PER_INCH = 6;

export const PAGE = {
  widthIn: 8.5,
  heightIn: 11,
  marginTopIn: 1,
  marginBottomIn: 1,
  marginLeftIn: 1.5,
  marginRightIn: 1,
  /** Page number: top right, 0.5 in from the top. */
  numberTopIn: 0.5,
} as const;

/** Lines of text on a page: 11 in − 1 in − 1 in = 9 in × 6 = 54. */
export const LINES_PER_PAGE =
  (PAGE.heightIn - PAGE.marginTopIn - PAGE.marginBottomIn) * LINES_PER_INCH;

/** Text columns: 8.5 in − 1.5 in − 1 in = 6 in × 10 = 60. */
export const COLUMNS = (PAGE.widthIn - PAGE.marginLeftIn - PAGE.marginRightIn) * CHARS_PER_INCH;

export type Align = 'left' | 'right' | 'center';

export interface ElementLayout {
  /** First column, counted from the left margin. */
  indent: number;
  /** Wrap width in characters. */
  width: number;
  /** Blank lines before the element (dropped at the top of a page). */
  spaceBefore: number;
  align: Align;
}

/** Column of a position given in inches from the paper's left edge. */
const col = (inchesFromPaperEdge: number) =>
  Math.round((inchesFromPaperEdge - PAGE.marginLeftIn) * CHARS_PER_INCH);

const BASE: Record<ElementType, ElementLayout> = {
  // 1.5 in, 6.0 in wide. Space before comes from the settings.
  sceneHeading: { indent: 0, width: 60, spaceBefore: 2, align: 'left' },
  action: { indent: 0, width: 60, spaceBefore: 1, align: 'left' },
  // 3.7 in, ~3.3 in wide.
  character: { indent: col(3.7), width: 33, spaceBefore: 1, align: 'left' },
  // 3.1 in, ~2.0 in wide.
  parenthetical: { indent: col(3.1), width: 20, spaceBefore: 0, align: 'left' },
  // 2.5 in, 3.5 in wide.
  dialogue: { indent: col(2.5), width: 35, spaceBefore: 0, align: 'left' },
  // Right-aligned to 7.5 in; wraps at 2.0 in.
  transition: { indent: col(5.5), width: 20, spaceBefore: 1, align: 'right' },
  shot: { indent: 0, width: 60, spaceBefore: 1, align: 'left' },
  general: { indent: 0, width: 60, spaceBefore: 1, align: 'left' },
};

export function elementLayout(
  type: ElementType,
  settings: Pick<ScriptSettings, 'sceneHeadingSpaceBefore'>,
  centered = false,
): ElementLayout {
  const base = BASE[type];
  if (type === 'sceneHeading') return { ...base, spaceBefore: settings.sceneHeadingSpaceBefore };
  if (centered && (type === 'action' || type === 'general')) return { ...base, align: 'center' };
  return base;
}

/** Dual dialogue: the right-hand speech's column starts 3.1 in from the margin. */
export const DUAL_RIGHT = 31;

/**
 * Dual dialogue: two speeches side by side, each in a column 2.8 in wide (28 characters), the
 * left one at the margin and the right one at DUAL_RIGHT.
 */
const DUAL: Partial<Record<ElementType, ElementLayout>> = {
  character: { indent: 8, width: 20, spaceBefore: 1, align: 'left' },
  parenthetical: { indent: 3, width: 22, spaceBefore: 0, align: 'left' },
  dialogue: { indent: 0, width: 28, spaceBefore: 0, align: 'left' },
};

export function dualLayout(type: ElementType, side: 'left' | 'right'): ElementLayout {
  const base = DUAL[type] ?? BASE[type];
  return { ...base, indent: base.indent + (side === 'right' ? DUAL_RIGHT : 0) };
}

/** Where (MORE) and the CHARACTER (CONT'D) cue sit: the character column. */
export const MORE_TEXT = '(MORE)';
export const CONTD = "(CONT'D)";

/** Column where a line of `length` characters starts, given its element layout. */
export function lineColumn(layout: ElementLayout, length: number): number {
  switch (layout.align) {
    case 'right':
      return layout.indent + layout.width - length;
    case 'center':
      return layout.indent + Math.floor((layout.width - length) / 2);
    default:
      return layout.indent;
  }
}
