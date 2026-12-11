/**
 * Autocomplete in the editor: suggestions for character cues and scene headings
 * from what the script already contains (see screenplay/autocomplete.ts).
 */
import { isHistoryTransaction } from 'prosemirror-history';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { collectVocabulary, suggest } from '../screenplay/autocomplete';
import type { ElementType } from '../screenplay/elements';
import { enter } from './commands';
import { isElementNode } from './schema';

export interface AutocompleteState {
  active: boolean;
  /** Document range the chosen item replaces. */
  from: number;
  to: number;
  items: string[];
  index: number;
  kind: 'character' | 'extension' | 'location' | 'time' | null;
}

const inactive: AutocompleteState = {
  active: false,
  from: 0,
  to: 0,
  items: [],
  index: 0,
  kind: null,
};

export const autocompleteKey = new PluginKey<AutocompleteState>('autocomplete');

type Meta = { move: number } | { dismiss: true };

function compute(state: EditorState): AutocompleteState {
  const { selection, doc } = state;
  if (!selection.empty) return inactive;
  const $head = selection.$head;
  if ($head.depth !== 1) return inactive;
  const node = $head.parent;
  const type = node.type.name;
  if (type !== 'character' && type !== 'sceneHeading') return inactive;
  if ($head.parentOffset !== node.content.size) return inactive;

  const current = $head.before(1);
  const others: Array<{ type: ElementType; text: string }> = [];
  doc.forEach((child, pos) => {
    const t = child.type.name;
    if (pos !== current && (t === 'character' || t === 'sceneHeading') && isElementNode(t)) {
      others.push({ type: t, text: child.textContent });
    }
  });
  const text = node.textContent;
  const result = suggest(type, text, collectVocabulary(others));
  if (!result) return inactive;
  const start = $head.start();
  const kind =
    type === 'character'
      ? text.lastIndexOf('(') >= 0 && result.from > text.lastIndexOf('(')
        ? 'extension'
        : 'character'
      : /\s[-–—]\s/.test(text.slice(0, result.from))
        ? 'time'
        : 'location';
  return {
    active: true,
    from: start + result.from,
    to: start + text.length,
    items: result.items,
    index: 0,
    kind,
  };
}

/** Replaces the typed text with the chosen item. */
function accept(view: EditorView, item: string, then: 'stay' | 'flow'): void {
  const ac = autocompleteKey.getState(view.state);
  if (!ac?.active) return;
  const tr = view.state.tr.insertText(item, ac.from, ac.to);
  tr.setMeta(autocompleteKey, { dismiss: true } satisfies Meta);
  // A location is followed by the time of day: offer those next.
  if (ac.kind === 'location' && then === 'flow') {
    tr.insertText(' - ');
    tr.setMeta(autocompleteKey, undefined);
    view.dispatch(tr.scrollIntoView());
    return;
  }
  view.dispatch(tr.scrollIntoView());
  if (then === 'flow' && ac.kind !== 'location') {
    enter(view.state, view.dispatch);
  }
}

export function chooseSuggestion(view: EditorView, index: number): void {
  const ac = autocompleteKey.getState(view.state);
  const item = ac?.items[index];
  if (item) accept(view, item, 'flow');
  view.focus();
}

export const autocompletePlugin = new Plugin<AutocompleteState>({
  key: autocompleteKey,
  state: {
    init: () => inactive,
    apply(tr, previous, _old, state) {
      const meta = tr.getMeta(autocompleteKey) as Meta | undefined;
      if (meta && 'move' in meta) {
        const n = previous.items.length;
        return n ? { ...previous, index: (previous.index + meta.move + n) % n } : previous;
      }
      if (meta && 'dismiss' in meta) return inactive;
      if (tr.docChanged) {
        // Suggest while typing, not after undo, paste or drop.
        if (isHistoryTransaction(tr) || tr.getMeta('uiEvent')) return inactive;
        return compute(state);
      }
      if (tr.selectionSet) return inactive;
      return previous;
    },
  },
  props: {
    handleKeyDown(view, event) {
      const ac = autocompleteKey.getState(view.state);
      if (!ac?.active) return false;
      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
          view.dispatch(
            view.state.tr.setMeta(autocompleteKey, {
              move: event.key === 'ArrowDown' ? 1 : -1,
            } satisfies Meta),
          );
          return true;
        case 'Enter':
          if (event.shiftKey) return false;
          accept(view, ac.items[ac.index]!, 'flow');
          return true;
        case 'Tab':
          if (event.shiftKey) return false;
          accept(view, ac.items[ac.index]!, 'stay');
          return true;
        case 'Escape':
          view.dispatch(view.state.tr.setMeta(autocompleteKey, { dismiss: true } satisfies Meta));
          return true;
        default:
          return false;
      }
    },
  },
});
