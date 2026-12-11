/**
 * What the project tree shows about a script without opening it: its page count,
 * and the characters and locations it uses. Pure: no UI.
 */
import { collectVocabulary } from './autocomplete';
import { isComment, plainText, type ScriptBlock, type ScriptSettings } from './model';
import { paginate, type PaginationElement } from './pagination/paginate';

export interface ScriptSummary {
  pages: number;
  /** No text at all. */
  empty: boolean;
  /** Planned on the timeline (cards, synopses), nothing written but headings. */
  outline: boolean;
  /** Character names (without extensions) and scene locations, most used first. */
  characters: string[];
  locations: string[];
}

/** The printing elements of a script, as the pagination engine takes them. */
export function paginationElements(blocks: readonly ScriptBlock[]): PaginationElement[] {
  const out: PaginationElement[] = [];
  for (const b of blocks) {
    if (isComment(b)) continue;
    out.push({
      id: b.id,
      type: b.type,
      text: plainText(b.content),
      pageBreakBefore: b.pageBreakBefore,
      centered: b.centered,
    });
  }
  return out;
}

/**
 * An outline: scenes planned on the timeline (cards, or headings with a synopsis)
 * and nothing written but scene headings and transitions.
 */
export function isOutline(blocks: readonly ScriptBlock[]): boolean {
  let planned = false;
  for (const b of blocks) {
    if (isComment(b)) {
      if (b.kind === 'card' || (b.kind === 'synopsis' && b.text.trim())) planned = true;
      continue;
    }
    if (!plainText(b.content).trim()) continue;
    if (b.type !== 'sceneHeading' && b.type !== 'transition') return false;
  }
  return planned;
}

export function summarizeScript(
  blocks: readonly ScriptBlock[],
  settings: ScriptSettings,
): ScriptSummary {
  const elements = paginationElements(blocks);
  const empty = elements.every((e) => !e.text.trim());
  const vocabulary = collectVocabulary(elements.map((e) => ({ type: e.type, text: e.text })));
  return {
    pages: empty ? 0 : paginate(elements, settings).pages.length,
    empty,
    outline: isOutline(blocks),
    characters: vocabulary.characters,
    locations: vocabulary.locations,
  };
}
