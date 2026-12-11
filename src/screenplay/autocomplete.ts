/**
 * Autocomplete for character cues and scene headings: character
 * names, locations and times of day, taken from what is already in the script.
 * Pure functions: the editor supplies the elements and the text before the caret.
 */
import type { ElementType } from './elements';
import { cueName } from './pagination/paginate';

export interface Vocabulary {
  /** Most used first. */
  characters: string[];
  locations: string[];
  times: string[];
}

export const DEFAULT_TIMES = [
  'DAY',
  'NIGHT',
  'CONTINUOUS',
  'LATER',
  'MOMENTS LATER',
  'MORNING',
  'AFTERNOON',
  'EVENING',
  'DAWN',
  'DUSK',
  'SAME',
];

export const CUE_EXTENSIONS = ['V.O.', 'O.S.', 'O.C.', "CONT'D"];

const PREFIX = /^((?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|EST|I\/E)\.?\s+)(.*)$/i;
/** " - ", " – " or " — " between location and time. */
const SEPARATOR = /\s[-–—]\s/g;

/** Splits a heading into prefix, location and time ("" when absent). */
export function parseHeading(text: string): { prefix: string; location: string; time: string } {
  const match = PREFIX.exec(text);
  if (!match) return { prefix: '', location: text.trim(), time: '' };
  const rest = match[2]!;
  const separators = [...rest.matchAll(SEPARATOR)];
  const last = separators[separators.length - 1];
  if (!last) return { prefix: match[1]!, location: rest.trim(), time: '' };
  return {
    prefix: match[1]!,
    location: rest.slice(0, last.index).trim(),
    time: rest.slice(last.index + last[0].length).trim(),
  };
}

function byFrequency(counts: Map<string, number>): string[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([k]) => k);
}

export function collectVocabulary(
  elements: Iterable<{ type: ElementType; text: string }>,
): Vocabulary {
  const characters = new Map<string, number>();
  const locations = new Map<string, number>();
  const times = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string) => {
    if (key) map.set(key, (map.get(key) ?? 0) + 1);
  };
  for (const { type, text } of elements) {
    if (type === 'character') bump(characters, cueName(text));
    if (type === 'sceneHeading') {
      const { location, time } = parseHeading(text.toUpperCase());
      bump(locations, location);
      bump(times, time);
    }
  }
  const found = byFrequency(times);
  return {
    characters: byFrequency(characters),
    locations: byFrequency(locations),
    times: [...found, ...DEFAULT_TIMES.filter((t) => !found.includes(t))],
  };
}

export interface Suggestions {
  /** Offset in the element text where the suggested text replaces what was typed. */
  from: number;
  items: string[];
}

const MAX_ITEMS = 8;

function startingWith(options: readonly string[], typed: string): string[] {
  const t = typed.toUpperCase();
  return options.filter((o) => o.startsWith(t) && o !== t).slice(0, MAX_ITEMS);
}

/**
 * Suggestions for the text before the caret, or null. Only at the end of an
 * element (the caller checks), for character cues and scene headings.
 */
export function suggest(type: ElementType, before: string, vocab: Vocabulary): Suggestions | null {
  if (type === 'character') {
    const paren = before.lastIndexOf('(');
    if (paren >= 0 && !before.slice(paren).includes(')')) {
      const items = startingWith(CUE_EXTENSIONS, before.slice(paren + 1)).map((e) => `${e})`);
      return items.length ? { from: paren + 1, items } : null;
    }
    const typed = before.trimStart();
    if (!typed) return null;
    const items = startingWith(vocab.characters, typed);
    return items.length ? { from: before.length - typed.length, items } : null;
  }

  if (type === 'sceneHeading') {
    const match = PREFIX.exec(before);
    if (!match) return null;
    const prefix = match[1]!;
    const rest = match[2]!;
    const separators = [...rest.matchAll(SEPARATOR)];
    const last = separators[separators.length - 1];
    if (last) {
      const at = prefix.length + last.index + last[0].length;
      const items = startingWith(vocab.times, before.slice(at));
      return items.length ? { from: at, items } : null;
    }
    const items = startingWith(vocab.locations, rest);
    return items.length ? { from: prefix.length, items } : null;
  }

  return null;
}
