/**
 * Theme preference logic. Pure functions only: no DOM access, so it can be unit-tested.
 *
 * The user's preference is `system` (follow the OS), `light` or `dark`. The title-bar
 * toggle flips the theme that is currently showing; if the result is what the OS would
 * pick anyway, the preference goes back to `system`, so the app follows the OS again.
 */

export type Theme = 'light' | 'dark';
export type ThemePreference = 'system' | Theme;

export const THEME_STORAGE_KEY = 'takes.theme';

export function systemTheme(prefersDark: boolean): Theme {
  return prefersDark ? 'dark' : 'light';
}

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): Theme {
  return preference === 'system' ? systemTheme(prefersDark) : preference;
}

export function toggledPreference(
  preference: ThemePreference,
  prefersDark: boolean,
): ThemePreference {
  const next: Theme = resolveTheme(preference, prefersDark) === 'dark' ? 'light' : 'dark';
  return next === systemTheme(prefersDark) ? 'system' : next;
}

export function parsePreference(value: string | null | undefined): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}
