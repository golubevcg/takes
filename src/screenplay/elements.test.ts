import { describe, expect, it } from 'vitest';
import {
  TOOLBAR_ELEMENTS,
  elementInfo,
  flowHints,
  shiftTabTarget,
  type ElementType,
} from './elements';

describe('element flow', () => {
  const table: Array<[ElementType, ElementType, ElementType | null]> = [
    ['sceneHeading', 'action', null],
    ['action', 'action', 'character'],
    ['character', 'dialogue', 'transition'],
    ['parenthetical', 'dialogue', null],
    ['dialogue', 'action', 'parenthetical'],
    ['transition', 'sceneHeading', null],
  ];

  it.each(table)('%s: Enter -> %s, Tab -> %s', (type, enter, tab) => {
    expect(elementInfo(type).enter).toBe(enter);
    expect(elementInfo(type).tab).toBe(tab);
  });

  it('lists the toolbar elements in order SH, AC, CH, ( ), DI, TR', () => {
    expect(TOOLBAR_ELEMENTS.map((t) => elementInfo(t).code)).toEqual([
      'SH',
      'AC',
      'CH',
      '( )',
      'DI',
      'TR',
    ]);
  });

  it('Shift+Tab undoes Tab', () => {
    expect(shiftTabTarget('character')).toBe('action');
    expect(shiftTabTarget('transition')).toBe('character');
    expect(shiftTabTarget('parenthetical')).toBe('dialogue');
    expect(shiftTabTarget('action')).toBeNull();
  });
});

describe('flowHints', () => {
  it('gives Enter and Tab for dialogue', () => {
    expect(flowHints('dialogue')).toEqual([
      { key: 'Enter', next: 'action' },
      { key: 'Tab', next: 'parenthetical' },
    ]);
  });

  it('omits Tab when it does nothing', () => {
    expect(flowHints('sceneHeading')).toEqual([{ key: 'Enter', next: 'action' }]);
  });
});
