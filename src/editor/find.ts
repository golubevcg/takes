/**
 * Find and replace in the script: every match is highlighted, the current one more strongly,
 * and the selection moves to it. Replacing all is one undo step.
 */
import type { Node as PMNode } from 'prosemirror-model';
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

export interface FindQuery {
  text: string;
  caseSensitive: boolean;
}

export interface Match {
  from: number;
  to: number;
}

interface FindState {
  query: FindQuery | null;
  matches: Match[];
  /** Index of the current match, or -1. */
  current: number;
  decorations: DecorationSet;
}

export const findKey = new PluginKey<FindState>('find');

/** Every match in the script's text, in order. Matches don't cross elements. */
export function findMatches(doc: PMNode, query: FindQuery): Match[] {
  const matches: Match[] = [];
  if (!query.text) return matches;
  const needle = query.caseSensitive ? query.text : query.text.toLowerCase();
  doc.forEach((node, pos) => {
    if (!node.isTextblock) return;
    const text = node.textContent;
    let hay = text;
    if (!query.caseSensitive) {
      const lower = text.toLowerCase();
      // A character whose lower case is longer would shift every offset after it.
      hay = lower.length === text.length ? lower : text;
    }
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) {
      matches.push({ from: pos + 1 + at, to: pos + 1 + at + needle.length });
    }
  });
  return matches;
}

function decorate(doc: PMNode, matches: readonly Match[], current: number): DecorationSet {
  return DecorationSet.create(
    doc,
    matches.map((m, i) =>
      Decoration.inline(m.from, m.to, {
        class: i === current ? 'find-match find-current' : 'find-match',
      }),
    ),
  );
}

/** The first match at or after `pos`, wrapping round to the first. */
function matchFrom(matches: readonly Match[], pos: number): number {
  if (!matches.length) return -1;
  const i = matches.findIndex((m) => m.from >= pos);
  return i < 0 ? 0 : i;
}

type FindMeta = { query: FindQuery | null } | { current: number };

export const findPlugin = new Plugin<FindState>({
  key: findKey,
  state: {
    init: () => ({ query: null, matches: [], current: -1, decorations: DecorationSet.empty }),
    apply(tr, value, _old, state) {
      const meta = tr.getMeta(findKey) as FindMeta | undefined;
      if (meta && 'query' in meta) {
        const query = meta.query?.text ? meta.query : null;
        if (!query) {
          return { query: null, matches: [], current: -1, decorations: DecorationSet.empty };
        }
        const matches = findMatches(state.doc, query);
        const current = matchFrom(matches, state.selection.from);
        return { query, matches, current, decorations: decorate(state.doc, matches, current) };
      }
      if (!value.query) return value;
      if (meta && 'current' in meta) {
        const current = meta.current;
        return { ...value, current, decorations: decorate(state.doc, value.matches, current) };
      }
      if (!tr.docChanged) return value;
      // The script changed: look again, keeping the current match near where it was.
      const matches = findMatches(state.doc, value.query);
      const was = value.matches[value.current];
      const current = was ? matchFrom(matches, tr.mapping.map(was.from, -1)) : -1;
      return { ...value, matches, current, decorations: decorate(state.doc, matches, current) };
    },
  },
  props: {
    decorations: (state) => findKey.getState(state)?.decorations,
  },
});

/** Sets what to find (null stops); the current match is the first from the caret. */
export function setQuery(state: EditorState, query: FindQuery | null): Transaction {
  return state.tr.setMeta(findKey, { query });
}

/** Selects the next (1) or previous (−1) match, wrapping round. */
export function moveToMatch(state: EditorState, direction: 1 | -1): Transaction | null {
  const find = findKey.getState(state);
  if (!find?.matches.length) return null;
  const n = find.matches.length;
  let current: number;
  const at = find.matches[find.current];
  const selected = at && state.selection.from === at.from && state.selection.to === at.to;
  if (selected || find.current < 0) {
    current = (find.current + direction + n) % n;
  } else {
    // The caret moved since: go on from there.
    current = matchFrom(find.matches, state.selection.from);
    if (direction < 0) current = (current - 1 + n) % n;
  }
  return select(state, current);
}

/** Selects match `index` and scrolls to it. */
export function select(state: EditorState, index: number): Transaction | null {
  const match = findKey.getState(state)?.matches[index];
  if (!match) return null;
  return state.tr
    .setMeta(findKey, { current: index })
    .setSelection(TextSelection.create(state.doc, match.from, match.to))
    .scrollIntoView();
}

/** Replaces the current match, keeping its styles, and selects the one after it. */
export function replaceCurrent(state: EditorState, replacement: string): Transaction | null {
  const find = findKey.getState(state);
  const match = find?.matches[find.current];
  if (!find?.query || !match) return null;
  const marks = state.doc.resolve(match.from + 1).marks();
  const tr = state.tr.replaceWith(
    match.from,
    match.to,
    replacement ? state.schema.text(replacement, marks) : [],
  );
  const after = tr.mapping.map(match.to);
  const next = findMatches(tr.doc, find.query).find((m) => m.from >= after);
  if (next) tr.setSelection(TextSelection.create(tr.doc, next.from, next.to));
  return tr.scrollIntoView();
}

/** Replaces every match in one change (one undo step). */
export function replaceAll(state: EditorState, replacement: string): Transaction | null {
  const find = findKey.getState(state);
  if (!find?.matches.length) return null;
  const tr = state.tr;
  for (const match of [...find.matches].reverse()) {
    const marks = state.doc.resolve(match.from + 1).marks();
    tr.replaceWith(match.from, match.to, replacement ? state.schema.text(replacement, marks) : []);
  }
  return tr;
}
