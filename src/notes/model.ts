/**
 * A note (series bible, characters, locations, research) as plain data: a flat list
 * of blocks with stable ids, like a script. Lists are blocks too (a bullet or a
 * numbered item), indented by a level rather than nested, so notes share the
 * script's storage, history and comparison by id. Pure: no UI.
 */
import { plainText, type TextRun } from '../screenplay/model';

export type NoteBlockType = 'paragraph' | 'heading' | 'subheading' | 'bullet' | 'numbered';

export interface NoteBlock {
  /** Stable id: survives edits and moves. */
  id: string;
  type: NoteBlockType;
  /** Styled text. Hard line breaks are '\n' inside the text. */
  content: TextRun[];
  /** List items: nesting level, 0 (default) to MAX_INDENT. */
  indent?: number;
}

export interface NoteDocument {
  blocks: NoteBlock[];
}

export const MAX_INDENT = 3;

export interface NoteBlockInfo {
  type: NoteBlockType;
  /** Name shown in the UI. */
  label: string;
  /** Short code on the note toolbar. */
  code: string;
}

/** On the note toolbar, in order; Cmd/Ctrl+1…5 follow this order. */
export const NOTE_BLOCKS: readonly NoteBlockInfo[] = [
  { type: 'heading', label: 'Heading', code: 'H1' },
  { type: 'subheading', label: 'Subheading', code: 'H2' },
  { type: 'paragraph', label: 'Text', code: 'T' },
  { type: 'bullet', label: 'Bulleted list', code: '•' },
  { type: 'numbered', label: 'Numbered list', code: '1.' },
];

export function isNoteBlockType(value: string): value is NoteBlockType {
  return NOTE_BLOCKS.some((b) => b.type === value);
}

export function noteBlockInfo(type: NoteBlockType): NoteBlockInfo {
  return NOTE_BLOCKS.find((b) => b.type === type)!;
}

export function isListType(type: NoteBlockType): boolean {
  return type === 'bullet' || type === 'numbered';
}

/** Whether a note has any text at all. */
export function noteHasText(doc: NoteDocument): boolean {
  return doc.blocks.some((b) => plainText(b.content).trim() !== '');
}

/**
 * The number of each numbered item ("3" for the third item of its list), null for
 * every other block. A list counts on across deeper items and bullets below it;
 * a bullet at its level, or any other block, ends it.
 */
export function listNumbers(
  blocks: ReadonlyArray<Pick<NoteBlock, 'type' | 'indent'>>,
): Array<number | null> {
  const counters: number[] = [];
  return blocks.map((block) => {
    const indent = block.indent ?? 0;
    if (block.type === 'numbered') {
      const next = (counters[indent] ?? 0) + 1;
      counters.length = indent + 1;
      counters[indent] = next;
      return next;
    }
    // A bullet ends the numbering at its level and deeper; anything else ends it all.
    counters.length = block.type === 'bullet' ? Math.min(counters.length, indent) : 0;
    return null;
  });
}

/**
 * Markdown for the plain-text copy written beside a note: headings, lists with
 * their nesting, and bold/italic. Underline has no Markdown; it is left plain.
 */
export function noteToMarkdown(doc: NoteDocument): string {
  const lines: string[] = [];
  const numbers = listNumbers(doc.blocks);
  let previous: NoteBlock | null = null;
  doc.blocks.forEach((block, i) => {
    const text = block.content
      .map((run) => {
        let t = run.text.replace(/([*_\\#])/g, '\\$1');
        if (!t.trim()) return t;
        if (run.italic) t = `*${t}*`;
        if (run.bold) t = `**${t}**`;
        return t;
      })
      .join('')
      .replace(/\n/g, '  \n');
    const pad = '   '.repeat(block.indent ?? 0);
    // Blank lines between blocks, except between items of one list.
    const sameList = previous && isListType(previous.type) && isListType(block.type);
    if (previous && !sameList) lines.push('');
    if (block.type === 'numbered') lines.push(`${pad}${numbers[i]}. ${text}`);
    else if (block.type === 'bullet') lines.push(`${pad}- ${text}`);
    else if (block.type === 'heading') lines.push(`# ${text}`);
    else if (block.type === 'subheading') lines.push(`## ${text}`);
    else lines.push(text);
    previous = block;
  });
  return lines.join('\n') + (lines.length ? '\n' : '');
}
