import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  THEME_STORAGE_KEY,
  parsePreference,
  resolveTheme,
  toggledPreference,
  type Theme,
  type ThemePreference,
} from './theme';

const darkQuery = '(prefers-color-scheme: dark)';

function subscribeToSystemTheme(onChange: () => void): () => void {
  const media = window.matchMedia(darkQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function systemPrefersDark(): boolean {
  return window.matchMedia(darkQuery).matches;
}

function readStoredPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

function storePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage can be unavailable; the theme still applies for this session.
  }
}

/** Sets `data-theme` on <html>. Called once before the first render to avoid a flash. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export function initialTheme(): Theme {
  return resolveTheme(readStoredPreference(), systemPrefersDark());
}

export interface ThemeState {
  preference: ThemePreference;
  theme: Theme;
  toggle: () => void;
  /** Sets the preference (Preferences). */
  choose: (preference: ThemePreference) => void;
}

export function useTheme(): ThemeState {
  const prefersDark = useSyncExternalStore(subscribeToSystemTheme, systemPrefersDark);
  const [preference, setPreference] = useState<ThemePreference>(readStoredPreference);
  const theme = resolveTheme(preference, prefersDark);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Keep the native window chrome (Windows title bar, macOS traffic lights) in step.
  useEffect(() => {
    if (!isTauri()) return;
    getCurrentWindow()
      .setTheme(preference === 'system' ? null : preference)
      .catch(() => {
        // Not fatal: only the native frame keeps the OS theme.
      });
  }, [preference]);

  const toggle = useCallback(() => {
    setPreference((current) => {
      const next = toggledPreference(current, systemPrefersDark());
      storePreference(next);
      return next;
    });
  }, []);

  const choose = useCallback((next: ThemePreference) => {
    storePreference(next);
    setPreference(next);
  }, []);

  return { preference, theme, toggle, choose };
}
