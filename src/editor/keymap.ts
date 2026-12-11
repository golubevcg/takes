/** Keyboard shortcuts for the script editor. */
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Command, Plugin } from 'prosemirror-state';
import { TOOLBAR_ELEMENTS } from '../screenplay/elements';
import { enter, setElementType, shiftTab, softBreak, tab } from './commands';
import { schema } from './schema';

export function scriptKeymap(): Plugin[] {
  const keys: Record<string, Command> = {
    Enter: enter,
    'Shift-Enter': softBreak,
    Tab: tab,
    'Shift-Tab': shiftTab,
    'Mod-b': toggleMark(schema.marks.bold),
    'Mod-i': toggleMark(schema.marks.italic),
    'Mod-u': toggleMark(schema.marks.underline),
    'Mod-z': undo,
    'Shift-Mod-z': redo,
    'Mod-y': redo,
  };
  // Cmd/Ctrl+1…6 follow the toolbar order.
  TOOLBAR_ELEMENTS.forEach((type, i) => {
    keys[`Mod-${i + 1}`] = setElementType(type);
  });
  return [keymap(keys), keymap(baseKeymap)];
}
