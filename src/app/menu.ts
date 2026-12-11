/**
 * The macOS menu bar's commands (src-tauri/src/menu.rs). Most have a shortcut: choosing the item
 * presses it, so the menu and the keyboard always do the same, with the same rules about when.
 */
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isMac } from '../shell/platform';
import { shortcuts } from '../shell/shortcuts';

/** The commands with no shortcut. */
export interface MenuCommands {
  'new-series': () => void;
  import: () => void;
  'export:fountain': () => void;
  'export:fdx': () => void;
}

const KEYS: Readonly<Record<string, { key: string; shift: boolean }>> = {
  preferences: shortcuts.preferences,
  'new-script': { key: 'n', shift: false },
  open: { key: 'o', shift: false },
  save: { key: 's', shift: false },
  'save-as': { key: 's', shift: true },
  'export:pdf': { key: 'p', shift: false },
  undo: { key: 'z', shift: false },
  redo: { key: 'z', shift: true },
  find: shortcuts.find,
  sidebar: shortcuts.sidebar,
  timeline: shortcuts.timeline,
  history: shortcuts.history,
  'focus-mode': shortcuts.focusMode,
  'zoom-in': { key: '=', shift: false },
  'zoom-out': { key: '-', shift: false },
  'actual-size': { key: '0', shift: false },
};

/** Runs a menu item. */
export function runMenuItem(id: string, commands: MenuCommands): void {
  const target = document.activeElement ?? document.body;
  const keys = KEYS[id];
  if (!keys) {
    // Not over a dialog, as the shortcuts.
    if (id in commands && !document.querySelector('dialog[open]')) {
      commands[id as keyof MenuCommands]();
    }
    return;
  }
  // A text field undoes its own typing, which a made-up key press can't ask for.
  if ((id === 'undo' || id === 'redo') && target.matches('input, textarea')) {
    document.execCommand(id);
    return;
  }
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: keys.key,
      shiftKey: keys.shift,
      metaKey: isMac,
      ctrlKey: !isMac,
      bubbles: true,
      cancelable: true,
    }),
  );
}

/** Runs the items chosen in the menu bar, until the returned function is called. */
export function listenToMenu(commands: MenuCommands): () => void {
  if (!isTauri()) {
    if (!import.meta.env.DEV) return () => undefined;
    // In a browser, the UI tests choose items with this event.
    const onMenu = (event: Event) => runMenuItem((event as CustomEvent<string>).detail, commands);
    window.addEventListener('takes-menu', onMenu);
    return () => window.removeEventListener('takes-menu', onMenu);
  }
  const stop = listen<string>('menu', (event) => runMenuItem(event.payload, commands));
  return () => void stop.then((unlisten) => unlisten());
}
