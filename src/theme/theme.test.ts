import { describe, expect, it } from 'vitest';
import { parsePreference, resolveTheme, toggledPreference } from './theme';

describe('resolveTheme', () => {
  it('follows the OS when the preference is system', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
  });

  it('uses an explicit preference whatever the OS says', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('toggledPreference', () => {
  it('switches to the opposite of what is showing', () => {
    expect(toggledPreference('system', false)).toBe('dark');
    expect(toggledPreference('system', true)).toBe('light');
  });

  it('returns to following the OS when toggling back to the OS theme', () => {
    expect(toggledPreference('dark', false)).toBe('system');
    expect(toggledPreference('light', true)).toBe('system');
  });

  it('always flips the visible theme', () => {
    for (const pref of ['system', 'light', 'dark'] as const) {
      for (const prefersDark of [false, true]) {
        const before = resolveTheme(pref, prefersDark);
        const after = resolveTheme(toggledPreference(pref, prefersDark), prefersDark);
        expect(after).not.toBe(before);
      }
    }
  });
});

describe('parsePreference', () => {
  it('accepts stored values and falls back to system', () => {
    expect(parsePreference('light')).toBe('light');
    expect(parsePreference('dark')).toBe('dark');
    expect(parsePreference('system')).toBe('system');
    expect(parsePreference(null)).toBe('system');
    expect(parsePreference('sepia')).toBe('system');
  });
});
