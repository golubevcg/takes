import { describe, expect, it } from 'vitest';
import { parseFountain } from './fountain/parse';
import { DEFAULT_SETTINGS } from './model';
import { isOutline, summarizeScript } from './summary';

const blocks = (text: string) => parseFountain(text).blocks;

/** Scripts and whether each is an outline (planned, nothing written). */
const OUTLINES: ReadonlyArray<[string, string, boolean]> = [
  ['nothing at all', '', false],
  ['a note', '[[Maya dives.]]', false],
  // How a card is written to Fountain, and read back.
  ['a card', '[[Card: Night dive — Maya dives.]]', true],
  [
    'scene headings and a synopsis',
    'EXT. HARBOUR - NIGHT\n\n= Maya lands.\n\nINT. OFFICE - DAY',
    true,
  ],
  ['headings and a transition, no synopsis', 'EXT. HARBOUR - NIGHT\n\nCUT TO:', false],
  ['a synopsis and a heading', '= Maya lands.\n\nEXT. HARBOUR - NIGHT\n\nCUT TO:', true],
  ['a scene with action', 'EXT. HARBOUR - NIGHT\n\nRain.', false],
  ['dialogue only', 'MAYA\nNot tonight.', false],
];

describe('script summaries', () => {
  it('counts pages and says when nothing is written', () => {
    const empty = summarizeScript(blocks(''), DEFAULT_SETTINGS);
    expect(empty).toMatchObject({ pages: 0, empty: true, outline: false });
    const written = summarizeScript(blocks('EXT. HARBOUR - NIGHT\n\nRain.'), DEFAULT_SETTINGS);
    expect(written).toMatchObject({ pages: 1, empty: false, outline: false });
    expect(written.locations).toEqual(['HARBOUR']);
  });

  it.each(OUTLINES)('an outline? %s', (_, text, outline) => {
    expect(isOutline(blocks(text))).toBe(outline);
  });

  it('a card planned on the timeline makes an outline, even with nothing else', () => {
    const card = { id: 'c', type: 'comment', kind: 'card', text: 'Maya dives.' } as const;
    expect(isOutline([card])).toBe(true);
    expect(summarizeScript([card], DEFAULT_SETTINGS)).toMatchObject({ empty: true, outline: true });
  });
});
