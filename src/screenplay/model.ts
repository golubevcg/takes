/**
 * The script as plain data, independent of the editor. Fountain import/export,
 * pagination and (later) the Loro document model all speak this shape.
 *
 * The script is a flat list of elements: every scene heading starts a scene, which
 * runs to the next heading. Elements before the first heading form the opening.
 */
import type { ElementType } from './elements';

/** A run of text with one set of styles. */
export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface ScriptElement {
  /** Stable id: survives edits, moves and merges. */
  id: string;
  type: ElementType;
  /** Styled text. Hard line breaks are '\n' inside the text. */
  content: TextRun[];
  /** Start this element on a new page (Fountain "===" before it). */
  pageBreakBefore?: boolean;
  /** Action/general: centred on the page (Fountain ">text<"). */
  centered?: boolean;
  /** Character: second speaker of dual dialogue (Fountain "^"), printed beside the speech before. */
  dual?: boolean;
  /** Scene heading: user-set scene number (Fountain "#12A#"). */
  sceneNumber?: string;
  /** Scene heading: the storyline the scene belongs to (its id), for the timeline. */
  storyline?: string;
  /** Scene heading: a short name for the timeline ("Night dive"). */
  title?: string;
}

/**
 * Non-printing content. Notes, sections, synopses and boneyard come from Fountain
 * and round-trip. A card is a scene planned on the timeline and not written yet.
 * A section of depth 1 starts an act; a synopsis right after a heading is the
 * scene's summary.
 */
export interface ScriptComment {
  id: string;
  type: 'comment';
  kind: 'note' | 'section' | 'synopsis' | 'boneyard' | 'card';
  /** Text without the Fountain markers (a card's summary). Sections keep their depth in `depth`. */
  text: string;
  depth?: number;
  /** Card: a short name, as a scene heading's `title`. */
  title?: string;
  /** Card: its storyline's id. */
  storyline?: string;
}

export type ScriptBlock = ScriptElement | ScriptComment;

/** Storyline colours, named so each theme draws its own shade (tokens.css). */
export const STORYLINE_COLORS = [
  'blue',
  'orange',
  'grey',
  'green',
  'purple',
  'rose',
  'teal',
  'ochre',
] as const;
export type StorylineColor = (typeof STORYLINE_COLORS)[number];

/** A storyline: a row of the timeline ("A · Maya — The wreck"). Its letter is its position. */
export interface Storyline {
  id: string;
  name: string;
  /** A few words under the name ("The wreck"); may be empty. */
  description: string;
  color: StorylineColor;
}

/** A loose idea on the timeline's Ideas row: not placed in the script yet. */
export interface Idea {
  id: string;
  text: string;
}

export interface TitlePageField {
  key: string;
  /** One entry per line. */
  lines: string[];
}

export interface ScriptSettings {
  /** Blank lines before a scene heading: 2 (default) or 1. */
  sceneHeadingSpaceBefore: 1 | 2;
  /** Add (CONT'D) when a character speaks again after only action in between. */
  autoContd: boolean;
  /** Scene numbers in the margins, on screen and in the PDF. */
  sceneNumbers: boolean;
}

export const DEFAULT_SETTINGS: ScriptSettings = {
  sceneHeadingSpaceBefore: 2,
  autoContd: false,
  sceneNumbers: false,
};

export interface ScriptDocument {
  titlePage: TitlePageField[];
  blocks: ScriptBlock[];
  /** The timeline's rows and loose ideas (absent in a Fountain file). */
  storylines?: Storyline[];
  ideas?: Idea[];
}

export function isComment(block: ScriptBlock): block is ScriptComment {
  return block.type === 'comment';
}

export function plainText(content: readonly TextRun[]): string {
  return content.map((run) => run.text).join('');
}

/** Merges neighbouring runs with the same styles and drops empty ones. */
export function normalizeRuns(runs: readonly TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = out[out.length - 1];
    if (
      last &&
      !!last.bold === !!run.bold &&
      !!last.italic === !!run.italic &&
      !!last.underline === !!run.underline
    ) {
      last.text += run.text;
    } else {
      const next: TextRun = { text: run.text };
      if (run.bold) next.bold = true;
      if (run.italic) next.italic = true;
      if (run.underline) next.underline = true;
      out.push(next);
    }
  }
  return out;
}

/** Random 12-character id (base 36), enough to never collide within a project. */
export function newId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let id = '';
  for (const b of bytes) id += (b % 36).toString(36);
  return id;
}
