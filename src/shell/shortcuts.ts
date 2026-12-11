import { isMac } from './platform';

/** A Cmd (macOS) or Ctrl (elsewhere) shortcut. */
export interface Shortcut {
  /** As `pressedKey` gives it: "t", "\\". */
  key: string;
  shift: boolean;
  /** "⌘T", "Ctrl+T". */
  label: string;
  /** For aria-keyshortcuts: "Meta+T", "Control+T". */
  aria: string;
}

function shortcut(key: string, shift = false): Shortcut {
  const shown = key.toUpperCase();
  return {
    key,
    shift,
    label: isMac ? `${shift ? '⇧' : ''}⌘${shown}` : `Ctrl+${shift ? 'Shift+' : ''}${shown}`,
    aria: `${isMac ? 'Meta' : 'Control'}+${shift ? 'Shift+' : ''}${shown}`,
  };
}

/**
 * Showing and hiding the panels, focus mode, and find. Tab can't show a panel: in the script it
 * moves to the next element, and elsewhere it moves the focus. History is ⇧⌘H on a Mac, where ⌘H
 * hides the app.
 */
export const shortcuts = {
  sidebar: shortcut('\\'),
  timeline: shortcut('t'),
  history: shortcut('h', isMac),
  focusMode: shortcut('f', true),
  find: shortcut('f'),
  preferences: shortcut(','),
} as const;

/**
 * The key, as its letter on a Latin layout. With a layout such as Russian, `key` is "е" where
 * the T key is, so the physical key decides; elsewhere the layout's own letter does (as in the
 * editor's keymap).
 */
export function pressedKey(event: KeyboardEvent): string {
  if (/^[a-z]$/i.test(event.key)) return event.key.toLowerCase();
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter?.[1]) return letter[1].toLowerCase();
  if (event.code === 'Backslash') return '\\';
  if (event.code === 'Comma') return ',';
  return event.key.toLowerCase();
}

/** Cmd/Ctrl+Z undoes; Cmd/Ctrl+Shift+Z and Cmd/Ctrl+Y redo. Null for any other key. */
export function undoOrRedo(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (!(isMac ? event.metaKey : event.ctrlKey) || event.altKey) return null;
  const key = pressedKey(event);
  if (key === 'y') return 'redo';
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  return null;
}

/** Whether this keydown is the shortcut: Cmd/Ctrl, Shift as given, and no Alt. */
export function isShortcut(event: KeyboardEvent, shortcut: Shortcut): boolean {
  const mod = isMac ? event.metaKey : event.ctrlKey;
  return (
    mod && !event.altKey && event.shiftKey === shortcut.shift && pressedKey(event) === shortcut.key
  );
}
