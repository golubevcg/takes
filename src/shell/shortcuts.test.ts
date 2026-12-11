import { describe, expect, it } from 'vitest';
import { isMac } from './platform';
import { isShortcut, shortcuts, pressedKey, undoOrRedo } from './shortcuts';

function key(init: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...init,
  } as KeyboardEvent;
}

const mod = isMac ? { metaKey: true } : { ctrlKey: true };

describe('shortcuts', () => {
  it('reads the letter from the layout, or from the key where the layout has none', () => {
    expect(pressedKey(key({ key: 't', code: 'KeyT' }))).toBe('t');
    expect(pressedKey(key({ key: 'T', code: 'KeyT', shiftKey: true }))).toBe('t');
    // Russian: the T key types "е".
    expect(pressedKey(key({ key: 'е', code: 'KeyT' }))).toBe('t');
    // AZERTY: the layout's own letter.
    expect(pressedKey(key({ key: 'a', code: 'KeyQ' }))).toBe('a');
    expect(pressedKey(key({ key: '\\', code: 'Backslash' }))).toBe('\\');
    expect(pressedKey(key({ key: 'ё', code: 'Backslash' }))).toBe('\\');
  });

  it('matches Cmd/Ctrl with the right Shift and no Alt', () => {
    const timeline = shortcuts.timeline;
    expect(isShortcut(key({ key: 't', code: 'KeyT', ...mod }), timeline)).toBe(true);
    expect(isShortcut(key({ key: 't', code: 'KeyT' }), timeline)).toBe(false);
    expect(isShortcut(key({ key: 'T', code: 'KeyT', shiftKey: true, ...mod }), timeline)).toBe(
      false,
    );
    expect(isShortcut(key({ key: 't', code: 'KeyT', altKey: true, ...mod }), timeline)).toBe(false);
    const history = shortcuts.history;
    expect(isShortcut(key({ key: 'h', code: 'KeyH', shiftKey: isMac, ...mod }), history)).toBe(
      true,
    );
  });

  it('knows undo and redo, by the letter', () => {
    expect(undoOrRedo(key({ key: 'z', code: 'KeyZ', ...mod }))).toBe('undo');
    expect(undoOrRedo(key({ key: 'Z', code: 'KeyZ', shiftKey: true, ...mod }))).toBe('redo');
    expect(undoOrRedo(key({ key: 'y', code: 'KeyY', ...mod }))).toBe('redo');
    // From the macOS menu bar there is no physical key.
    expect(undoOrRedo(key({ key: 'z', ...mod }))).toBe('undo');
    // QWERTZ: Z is where Y is elsewhere. Russian: the Z key types "я".
    expect(undoOrRedo(key({ key: 'z', code: 'KeyY', ...mod }))).toBe('undo');
    expect(undoOrRedo(key({ key: 'я', code: 'KeyZ', ...mod }))).toBe('undo');
    expect(undoOrRedo(key({ key: 'z', code: 'KeyZ' }))).toBe(null);
    expect(undoOrRedo(key({ key: 'z', code: 'KeyZ', altKey: true, ...mod }))).toBe(null);
  });

  it('labels each shortcut for the platform', () => {
    if (isMac) {
      expect(shortcuts.timeline.label).toBe('⌘T');
      expect(shortcuts.history.label).toBe('⇧⌘H');
    } else {
      expect(shortcuts.sidebar.label).toBe('Ctrl+\\');
      expect(shortcuts.history.label).toBe('Ctrl+H');
      expect(shortcuts.history.aria).toBe('Control+H');
    }
  });
});
