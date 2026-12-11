/**
 * Final Draft (.fdx) import. Reads the script's paragraphs with their styles, page breaks,
 * centring, scene numbers, dual dialogue and Final Draft's scene titles and summaries; and
 * the title page, laid out freely in Final Draft, into Takes' title page fields.
 */
import { elementInfo, type ElementType } from '../elements';
import { writeInline } from '../fountain/inline';
import {
  newId,
  normalizeRuns,
  plainText,
  type ScriptBlock,
  type ScriptDocument,
  type ScriptElement,
  type TextRun,
  type TitlePageField,
} from '../model';
import { childElement, childElements, parseXml, textOf, type XmlElement } from './xml';

/** Final Draft's paragraph types and ours. Anything else reads as action. */
const TYPES: Record<string, ElementType> = {
  'scene heading': 'sceneHeading',
  action: 'action',
  character: 'character',
  parenthetical: 'parenthetical',
  dialogue: 'dialogue',
  transition: 'transition',
  shot: 'shot',
  general: 'general',
  'cast list': 'general',
  'new act': 'general',
  'end of act': 'general',
};

/** Act starts and ends: Final Draft prints them centred. */
const ACTS = new Set(['new act', 'end of act']);

const yes = (value: string | undefined) => /^(yes|true|1)$/i.test(value ?? '');

/** A paragraph's text: its Text children, each with its own styles. */
function runsOf(paragraph: XmlElement): TextRun[] {
  const runs: TextRun[] = [];
  for (const text of childElements(paragraph, 'Text')) {
    const styles = (text.attrs.Style ?? '').toLowerCase().split('+');
    const run: TextRun = { text: textOf(text).replace(/\r\n?/g, '\n') };
    if (styles.includes('bold')) run.bold = true;
    if (styles.includes('italic')) run.italic = true;
    if (styles.includes('underline')) run.underline = true;
    if (styles.includes('allcaps')) run.text = run.text.toUpperCase();
    runs.push(run);
  }
  return normalizeRuns(runs);
}

function paragraphText(paragraph: XmlElement): string {
  return plainText(runsOf(paragraph)).trim();
}

/** A title page paragraph's lines, emphasis written as Fountain does (`_**LOW TIDE**_`). */
function styledLines(paragraph: XmlElement): string[] {
  const lines: TextRun[][] = [[]];
  for (const run of runsOf(paragraph)) {
    run.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines.at(-1)!.push({ ...run, text: part });
    });
  }
  return lines.map((runs) => writeInline(trimRuns(runs))).filter(Boolean);
}

function readParagraph(paragraph: XmlElement, out: ScriptBlock[], dual: { cues: number } | null) {
  const pair = childElement(paragraph, 'DualDialogue');
  if (pair) {
    const inPair = { cues: 0 };
    for (const p of childElements(pair, 'Paragraph')) readParagraph(p, out, inPair);
    return;
  }

  const kind = (paragraph.attrs.Type ?? 'Action').trim().toLowerCase();
  const outline = /^outline (\d+)$/.exec(kind);
  if (outline || kind === 'outline body') {
    // Final Draft's outline elements don't print: sections and notes here.
    const text = paragraphText(paragraph);
    if (!text) return;
    if (outline)
      out.push({ id: newId(), type: 'comment', kind: 'section', text, depth: Number(outline[1]) });
    else out.push({ id: newId(), type: 'comment', kind: 'note', text });
    return;
  }

  const type = TYPES[kind] ?? 'action';
  let content = runsOf(paragraph);
  if (elementInfo(type).uppercase) {
    content = content.map((run) => ({ ...run, text: run.text.toUpperCase() }));
  }
  // Final Draft keeps the spaces typed at either end; they don't print.
  content = trimRuns(content);
  if (!content.length) return;

  const element: ScriptElement = { id: newId(), type, content };
  if (yes(paragraph.attrs.StartsNewPage)) element.pageBreakBefore = true;
  const centred = /^center$/i.test(paragraph.attrs.Alignment ?? '') || ACTS.has(kind);
  if (centred && (type === 'action' || type === 'general')) element.centered = true;
  if (type === 'character' && dual && dual.cues++ === 1) element.dual = true;

  if (type === 'sceneHeading') {
    const number = paragraph.attrs.Number?.trim();
    if (number) element.sceneNumber = number;
    const properties = childElement(paragraph, 'SceneProperties');
    const title = properties?.attrs.Title?.trim();
    if (title) element.title = title;
    out.push(element);
    const summary = properties && childElement(properties, 'Summary');
    const text = summary
      ? childElements(summary, 'Paragraph').map(paragraphText).filter(Boolean).join('\n')
      : '';
    if (text) out.push({ id: newId(), type: 'comment', kind: 'synopsis', text });
    return;
  }
  out.push(element);
}

function trimRuns(runs: TextRun[]): TextRun[] {
  const out = runs.map((run) => ({ ...run }));
  while (out.length && !out[0]!.text.trimStart()) out.shift();
  while (out.length && !out.at(-1)!.text.trimEnd()) out.pop();
  if (out.length) {
    out[0]!.text = out[0]!.text.trimStart();
    out[out.length - 1]!.text = out.at(-1)!.text.trimEnd();
  }
  return out;
}

const CREDIT = /^(?:(?:written|screenplay|teleplay|story|script)\s+)?by\b/i;
const SOURCE = /^(?:based\s+on|adapted\s+from|from\s+the)\b/i;
const DATE =
  /\b(?:draft|revis|\d{1,4}[/.-]\d{1,2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d|\d{4})/i;

/**
 * Final Draft's title page is free text. Centred lines become title, credit, author and
 * source, in that order; lines on the left, the contact; lines on the right, the draft date
 * (when they read like one) and notes.
 */
function readTitlePage(titlePage: XmlElement | undefined): TitlePageField[] {
  const content = titlePage && childElement(titlePage, 'Content');
  if (!content) return [];
  const fields = new Map<string, string[]>();
  const add = (key: string, line: string) => {
    const lines = fields.get(key) ?? [];
    lines.push(line);
    fields.set(key, lines);
  };
  let centred: 'Title' | 'Credit' | 'Author' | 'Source' | null = null;
  for (const paragraph of childElements(content, 'Paragraph')) {
    const align = (paragraph.attrs.Alignment ?? 'Left').toLowerCase();
    for (const line of styledLines(paragraph)) {
      const text = line.replace(/[*_]/g, '');
      if (align === 'center') {
        if (SOURCE.test(text)) centred = 'Source';
        else if (CREDIT.test(text)) centred = 'Credit';
        else if (centred === null) centred = 'Title';
        else if (centred === 'Credit') centred = 'Author';
        add(centred, line);
      } else if (align === 'right') {
        add(!fields.has('Notes') && DATE.test(text) ? 'Draft date' : 'Notes', line);
      } else {
        add('Contact', line);
      }
    }
  }
  const order = ['Title', 'Credit', 'Author', 'Source', 'Draft date', 'Contact', 'Notes'];
  return order.filter((key) => fields.has(key)).map((key) => ({ key, lines: fields.get(key)! }));
}

/** Reads a Final Draft document. Throws when the file isn't one. */
export function parseFdx(text: string): ScriptDocument {
  let root: XmlElement;
  try {
    root = parseXml(text);
  } catch (error) {
    throw new Error(`This isn't a Final Draft file. ${(error as Error).message}`, { cause: error });
  }
  if (root.name !== 'FinalDraft') throw new Error("This isn't a Final Draft file.");
  const blocks: ScriptBlock[] = [];
  const content = childElement(root, 'Content');
  for (const paragraph of content ? childElements(content, 'Paragraph') : []) {
    readParagraph(paragraph, blocks, null);
  }
  return { titlePage: readTitlePage(childElement(root, 'TitlePage')), blocks };
}
