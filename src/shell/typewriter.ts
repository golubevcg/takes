/** Typewriter scrolling in focus mode: a writer's preference, kept on this computer. */
import { useSyncExternalStore } from 'react';

const TYPEWRITER_KEY = 'takes.typewriter';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(TYPEWRITER_KEY) !== 'off';
  } catch {
    return true;
  }
}

let current = read();

/** Typewriter scrolling is on unless the writer turned it off. */
export function setTypewriter(on: boolean): void {
  if (on === current) return;
  current = on;
  try {
    if (on) localStorage.removeItem(TYPEWRITER_KEY);
    else localStorage.setItem(TYPEWRITER_KEY, 'off');
  } catch {
    // Not remembering is harmless.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTypewriter(): boolean {
  return useSyncExternalStore(subscribe, () => current);
}
