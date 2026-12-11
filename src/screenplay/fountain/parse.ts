/**
 * Fountain import (https://fountain.io/syntax). Produces the editor-independent
 * ScriptDocument. Non-printing content (notes, sections, synopses, boneyard) is
 * kept as comments so the file round-trips.
 */
import {
  newId,
  type ScriptBlock,
  type ScriptComment,
  type ScriptDocument,
  type ScriptElement,
  type TitlePageField,
} from '../model';
import { elementInfo, type ElementType } from '../elements';
import { parseInline } from './inline';

export const SCENE_HEADING = /^(?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|EST|I\/E)[.\s]/i;
const FORCED_HEADING = /^\.(?![.])(.*)$/;
const SCENE_NUMBER = /\s*#([\w.-]+)#\s*$/;
const PAGE_BREAK = /^\s*={3,}\s*$/;
const SECTION = /^\s*(#+)\s*(.*)$/;
const SYNOPSIS = /^\s*=(?!=)\s*(.*)$/;
/** A scene planned on the timeline, as write.ts writes it: `[[Card: Title — Summary]]`. */
const CARD = /^Card:((?:(?!\s—\s)[\s\S])*)(?:\s—\s([\s\S]*))?$/;
const CENTERED = /^\s*>\s*(.*?)\s*<\s*$/;
const FORCED_TRANSITION = /^\s*>\s*(.*)$/;
const PARENTHETICAL = /^\s*\(.*\)\s*$/;
const TITLE_KEYS = new Set([
  'title',
  'credit',
  'author',
  'authors',
  'source',
  'draft date',
  'date',
  'contact',
  'copyright',
  'notes',
  'revision',
]);
const BONEYARD_TOKEN = '\u0000boneyard:';

/** Uppercase line ending in "TO:" (a natural transition). */
export function looksLikeTransition(line: string): boolean {
  const t = line.trim();
  return /TO:$/.test(t) && t === t.toUpperCase() && /[A-Z]/.test(t);
}

/** Could this line be a character cue? Upper case before any extension, with a letter. */
export function looksLikeCue(line: string): boolean {
  const name = line
    .replace(/\^\s*$/, '')
    .split('(')[0]!
    .trim();
  return name.length > 0 && /\p{L}/u.test(name) && name === name.toUpperCase();
}

const isBlank = (line: string | undefined) => line === undefined || line.trim() === '';
/** A line of two or more spaces keeps a paragraph going (Fountain's "blank line" escape). */
const isSpacer = (line: string) => /^ {2,}$/.test(line);

/** Removes a leading byte order mark (U+FEFF). */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function parseFountain(source: string): ScriptDocument {
  let text = stripBom(source).replace(/\r\n?/g, '\n');

  // Boneyard spanning whole lines becomes a comment; the rest is left as text.
  const boneyard: string[] = [];
  text = text.replace(
    /(^|\n)[ \t]*\/\*([\s\S]*?)\*\/[ \t]*(?=\n|$)/g,
    (_m, lead: string, body: string) => {
      boneyard.push(body);
      return `${lead}${BONEYARD_TOKEN}${boneyard.length - 1}`;
    },
  );

  const lines = text.split('\n');
  const { fields, next } = parseTitlePage(lines);
  const blocks: ScriptBlock[] = [];
  let pageBreak = false;

  const push = (element: Omit<ScriptElement, 'id'>) => {
    const block: ScriptElement = { id: newId(), ...element };
    if (pageBreak) block.pageBreakBefore = true;
    pageBreak = false;
    blocks.push(block);
  };
  const comment = (kind: ScriptComment['kind'], body: string, depth?: number) => {
    const block: ScriptComment = { id: newId(), type: 'comment', kind, text: body };
    if (depth) block.depth = depth;
    blocks.push(block);
  };
  const styled = (type: ElementType, raw: string, extra: Partial<ScriptElement> = {}) => {
    const content = parseInline(raw);
    if (elementInfo(type).uppercase) for (const run of content) run.text = run.text.toUpperCase();
    push({ type, content, ...extra });
  };

  let i = next;
  while (i < lines.length) {
    const line = lines[i]!;
    const prevBlank = i === next || isBlank(lines[i - 1]);
    const trimmed = line.trim();

    if (isBlank(line) && !isSpacer(line)) {
      i++;
      continue;
    }
    if (trimmed.startsWith(BONEYARD_TOKEN)) {
      comment('boneyard', boneyard[Number(trimmed.slice(BONEYARD_TOKEN.length))] ?? '');
      i++;
      continue;
    }
    if (PAGE_BREAK.test(line)) {
      pageBreak = true;
      i++;
      continue;
    }

    // A note on its own line(s): [[ ... ]]
    if (trimmed.startsWith('[[')) {
      let body = trimmed;
      let j = i;
      while (!body.endsWith(']]') && j + 1 < lines.length) {
        j++;
        body += `\n${lines[j]}`;
      }
      if (body.endsWith(']]') && body.indexOf(']]') === body.length - 2) {
        const note = body.slice(2, -2);
        const card = CARD.exec(note);
        if (card) {
          comment('card', card[2]?.trim() ?? '');
          const title = card[1]!.trim();
          if (title) (blocks.at(-1) as ScriptComment).title = title;
        } else {
          comment('note', note);
        }
        i = j + 1;
        continue;
      }
    }

    const section = trimmed.startsWith('#') ? SECTION.exec(line) : null;
    if (section) {
      comment('section', section[2]!, section[1]!.length);
      i++;
      continue;
    }
    const synopsis = SYNOPSIS.exec(line);
    if (synopsis && trimmed.startsWith('=')) {
      comment('synopsis', synopsis[1]!);
      i++;
      continue;
    }

    // Scene heading: forced with "." or INT/EXT/EST/I/E after a blank line.
    const forcedHeading = FORCED_HEADING.exec(trimmed);
    if (prevBlank && (forcedHeading || SCENE_HEADING.test(trimmed))) {
      let heading = forcedHeading ? forcedHeading[1]! : trimmed;
      let sceneNumber: string | undefined;
      const number = SCENE_NUMBER.exec(heading);
      if (number) {
        sceneNumber = number[1]!;
        heading = heading.slice(0, number.index);
      }
      styled('sceneHeading', heading.trim(), sceneNumber ? { sceneNumber } : {});
      i++;
      continue;
    }

    // Centred text: >text<
    const centered = CENTERED.exec(line);
    if (centered) {
      const parts = [centered[1]!];
      let j = i + 1;
      for (; j < lines.length && CENTERED.test(lines[j]!); j++) {
        parts.push(CENTERED.exec(lines[j]!)![1]!);
      }
      styled('action', parts.join('\n'), { centered: true });
      i = j;
      continue;
    }

    // Transition: forced with ">" or upper case ending in TO: between blank lines.
    const forcedTransition = FORCED_TRANSITION.exec(line);
    if (forcedTransition) {
      styled('transition', forcedTransition[1]!.trim());
      i++;
      continue;
    }
    if (
      prevBlank &&
      isBlank(lines[i + 1]) &&
      looksLikeTransition(trimmed) &&
      !trimmed.startsWith('!')
    ) {
      styled('transition', trimmed);
      i++;
      continue;
    }

    // Character: forced with "@", or an upper-case line after a blank, followed by dialogue.
    const forcedCue = trimmed.startsWith('@');
    if (
      prevBlank &&
      !isBlank(lines[i + 1]) &&
      !trimmed.startsWith('!') &&
      (forcedCue || looksLikeCue(trimmed))
    ) {
      let cue = forcedCue ? trimmed.slice(1).trim() : trimmed;
      const dual = /\^\s*$/.test(cue);
      if (dual) cue = cue.replace(/\s*\^\s*$/, '');
      styled('character', cue, dual ? { dual: true } : {});
      i = parseDialogue(lines, i + 1, styled);
      continue;
    }

    // Action: everything else, up to the next blank line. "!" forces it.
    const paragraph: string[] = [];
    let j = i;
    while (j < lines.length && (!isBlank(lines[j]) || isSpacer(lines[j]!))) {
      const l = lines[j]!;
      if (j > i && (PAGE_BREAK.test(l) || l.trim().startsWith(BONEYARD_TOKEN))) break;
      paragraph.push(isSpacer(l) ? '' : l);
      j++;
    }
    if (paragraph[0]!.startsWith('!')) paragraph[0] = paragraph[0]!.slice(1);
    styled('action', paragraph.map((l) => l.replace(/\s+$/, '')).join('\n'));
    i = j;
  }

  return { titlePage: fields, blocks };
}

/** Parentheticals and dialogue after a cue, up to the next blank line. */
function parseDialogue(
  lines: string[],
  start: number,
  styled: (type: ElementType, raw: string) => void,
): number {
  let i = start;
  let dialogue: string[] = [];
  const flush = () => {
    if (dialogue.length) styled('dialogue', dialogue.join('\n'));
    dialogue = [];
  };
  while (i < lines.length && (!isBlank(lines[i]) || isSpacer(lines[i]!))) {
    const line = lines[i]!;
    if (PARENTHETICAL.test(line)) {
      flush();
      styled('parenthetical', line.trim());
    } else {
      dialogue.push(isSpacer(line) ? '' : line.trim());
    }
    i++;
  }
  flush();
  return i;
}

function parseTitlePage(lines: string[]): { fields: TitlePageField[]; next: number } {
  const first = /^([^:]+):(.*)$/.exec(lines[0] ?? '');
  if (!first || !TITLE_KEYS.has(first[1]!.trim().toLowerCase())) return { fields: [], next: 0 };

  const fields: TitlePageField[] = [];
  let i = 0;
  for (; i < lines.length && !isBlank(lines[i]); i++) {
    const line = lines[i]!;
    const key = /^([^:\s][^:]*):(.*)$/.exec(line);
    if (key && !/^(\t| {3,})/.test(line)) {
      const value = key[2]!.trim();
      fields.push({ key: key[1]!.trim(), lines: value ? [value] : [] });
    } else if (fields.length) {
      fields[fields.length - 1]!.lines.push(line.trim());
    }
  }
  return { fields, next: i };
}
