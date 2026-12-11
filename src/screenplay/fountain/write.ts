/**
 * Fountain export. Writes canonical Fountain that reads back to the same script:
 * elements are forced ("!", "@", ".", ">") wherever plain text would be read
 * as something else. Shots and general text have no Fountain form and are
 * written as action.
 */
import {
  isComment,
  plainText,
  type ScriptBlock,
  type ScriptDocument,
  type ScriptElement,
} from '../model';
import { writeInline } from './inline';
import { SCENE_HEADING, looksLikeCue, looksLikeTransition } from './parse';

/** Fountain line starts that mean something other than action. */
const SPECIAL_START = /^(?:[!@~.>=#]|\[\[|\/\*)/;

export function writeFountain(doc: ScriptDocument): string {
  const out: string[] = [];

  if (doc.titlePage.length) {
    for (const field of doc.titlePage) {
      if (field.lines.length <= 1) out.push(`${field.key}: ${field.lines[0] ?? ''}`.trimEnd());
      else out.push(`${field.key}:`, ...field.lines.map((l) => `   ${l}`));
    }
    out.push('');
  }

  const blocks = doc.blocks;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const previous = blocks[i - 1];
    const inSpeech =
      !isComment(block) &&
      (block.type === 'dialogue' || block.type === 'parenthetical') &&
      previous !== undefined &&
      !isComment(previous) &&
      (previous.type === 'character' ||
        previous.type === 'dialogue' ||
        previous.type === 'parenthetical') &&
      !block.pageBreakBefore;

    if (!inSpeech && out.length > 0) out.push('');
    if (!isComment(block) && block.pageBreakBefore) out.push('===', '');
    out.push(writeBlock(block, blocks[i + 1]));
  }

  return `${out.join('\n')}\n`;
}

function writeBlock(block: ScriptBlock, next: ScriptBlock | undefined): string {
  if (isComment(block)) {
    switch (block.kind) {
      case 'note':
        return `[[${block.text}]]`;
      case 'section':
        return `${'#'.repeat(block.depth ?? 1)} ${block.text}`;
      case 'synopsis':
        return `= ${block.text}`;
      case 'boneyard':
        return `/*${block.text}*/`;
      case 'card': {
        // A scene planned on the timeline has no Fountain form: a note that reads back as a
        // card. The dash is there whenever there is a summary, to tell it from a title.
        const summary = block.text ? `— ${block.text}` : '';
        return `[[${['Card:', block.title, summary].filter(Boolean).join(' ')}]]`;
      }
    }
  }
  return writeElement(block, next);
}

/** Text with emphasis; empty lines inside an element are written as two spaces. */
function body(el: ScriptElement): string {
  return writeInline(el.content)
    .split('\n')
    .map((line) => (line.trim() === '' ? '  ' : line))
    .join('\n');
}

function writeElement(el: ScriptElement, next: ScriptBlock | undefined): string {
  const text = body(el);
  const plain = plainText(el.content);
  const firstLine = plain.split('\n')[0] ?? '';

  switch (el.type) {
    case 'sceneHeading': {
      const number = el.sceneNumber ? ` #${el.sceneNumber}#` : '';
      const forced = SCENE_HEADING.test(firstLine) ? '' : '.';
      return `${forced}${text}${number}`;
    }
    case 'character': {
      const followedBySpeech =
        next !== undefined &&
        !isComment(next) &&
        (next.type === 'dialogue' || next.type === 'parenthetical');
      const forced = looksLikeCue(firstLine) && followedBySpeech ? '' : '@';
      return `${forced}${text}${el.dual ? ' ^' : ''}`;
    }
    case 'parenthetical':
      return /^\(.*\)$/s.test(plain.trim()) ? text : `(${text})`;
    case 'dialogue':
      return text;
    case 'transition':
      return looksLikeTransition(firstLine) ? text : `> ${text}`;
    case 'action':
    case 'general':
    case 'shot': {
      if (el.centered) {
        return text
          .split('\n')
          .map((line) => `> ${line.trim()} <`)
          .join('\n');
      }
      return needsForcedAction(plain, firstLine) ? `!${text}` : text;
    }
  }
}

/** Would this action be read back as another element? */
function needsForcedAction(plain: string, firstLine: string): boolean {
  if (SPECIAL_START.test(firstLine)) return true;
  if (SCENE_HEADING.test(firstLine)) return true;
  if (!plain.includes('\n') && looksLikeTransition(firstLine)) return true;
  // An upper-case first line followed by more lines reads as a cue and dialogue.
  if (plain.includes('\n') && looksLikeCue(firstLine)) return true;
  // "  " lines would read as dialogue continuation; a centred look-alike as centred text.
  return /^\s*>.*<\s*$/.test(firstLine);
}
