import { isTauri } from '@tauri-apps/api/core';

// navigator.platform, as ProseMirror uses for its Mod key, so the app's shortcuts
// and the editor's always agree on Cmd or Ctrl.
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** "⌘5" on macOS, "Ctrl+5" elsewhere. */
export function shortcutLabel(key: string): string {
  return isMac ? `⌘${key}` : `Ctrl+${key}`;
}

/** Value for aria-keyshortcuts. */
export function ariaShortcut(key: string): string {
  return isMac ? `Meta+${key}` : `Control+${key}`;
}

/**
 * Who draws the window's buttons:
 * - `mac-overlay`: macOS draws its traffic lights over the left of our title bar
 *   (titleBarStyle "Overlay" in tauri.macos.conf.json);
 * - `custom`: on Windows the window has no frame (tauri.windows.conf.json), and the
 *   title bar draws minimise, maximise and close itself;
 * - `native`: the browser, or a platform that keeps its own frame.
 */
export type WindowControls = 'mac-overlay' | 'custom' | 'native';

function detectWindowControls(): WindowControls {
  if (import.meta.env.DEV) {
    // Lets a browser preview, and the UI tests, show another platform's title bar.
    const forced = new URLSearchParams(globalThis.location?.search ?? '').get('window-controls');
    if (forced === 'custom' || forced === 'mac-overlay') return forced;
  }
  if (!isTauri()) return 'native';
  if (isMac) return 'mac-overlay';
  if (/Win/.test(navigator.platform)) return 'custom';
  return 'native';
}

export const windowControls: WindowControls = detectWindowControls();

/** Marks <html> so CSS can make room for the window's buttons. */
export function markWindowControls(): void {
  if (windowControls !== 'native') {
    document.documentElement.dataset.windowControls = windowControls;
  }
}
