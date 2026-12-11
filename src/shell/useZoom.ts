import { useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { isMac } from './platform';
import { WheelZoom, ZOOM_STORAGE_KEY, parseZoom, stepZoom } from './zoom';

/**
 * The app zooms its webview, as a browser zooms a page. In a browser (the dev preview, the UI
 * tests) the browser's own zoom does it, so none of this is installed.
 */
export const canZoom = isTauri();

let current = 1;
const listeners = new Set<() => void>();

function apply(zoom: number): void {
  getCurrentWebview()
    .setZoom(zoom)
    .catch(() => {
      // Not fatal: the window stays at the zoom it had.
    });
}

export function setZoom(zoom: number): void {
  if (!canZoom || zoom === current) return;
  current = zoom;
  apply(zoom);
  try {
    if (zoom === 1) localStorage.removeItem(ZOOM_STORAGE_KEY);
    else localStorage.setItem(ZOOM_STORAGE_KEY, String(zoom));
  } catch {
    // Not remembering is harmless.
  }
  for (const listener of listeners) listener();
}

/** Which zoom key this is: Cmd/Ctrl with +/=, −, or 0 (on the main keys or the number pad). */
function zoomKey(event: KeyboardEvent): 1 | -1 | 0 | null {
  if (event.key === '+' || event.key === '=' || event.code === 'Equal') return 1;
  if (event.key === '-' || event.key === '_' || event.code === 'Minus') return -1;
  if (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') return 0;
  return null;
}

/** Applies the remembered zoom and listens for the zoom keys and Cmd/Ctrl+wheel. Call once. */
export function installZoom(): void {
  if (!canZoom) return;
  try {
    current = parseZoom(localStorage.getItem(ZOOM_STORAGE_KEY));
  } catch {
    current = 1;
  }
  if (current !== 1) apply(current);

  const wheel = new WheelZoom();
  window.addEventListener(
    'wheel',
    (event) => {
      // On a Mac, a trackpad pinch comes with Ctrl; Cmd+scroll zooms too.
      if (!(isMac ? event.ctrlKey || event.metaKey : event.ctrlKey)) return;
      event.preventDefault();
      const direction = wheel.push(event.deltaY, event.deltaMode, event.timeStamp);
      if (direction) setZoom(stepZoom(current, direction));
    },
    { capture: true, passive: false },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod || event.altKey) return;
      const key = zoomKey(event);
      if (key === null) return;
      event.preventDefault();
      setZoom(key === 0 ? 1 : stepZoom(current, key));
    },
    true,
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The window's zoom: 1 is 100%. */
export function useZoom(): number {
  return useSyncExternalStore(subscribe, () => current);
}
