import { describe, expect, it } from 'vitest';
import {
  isComment,
  plainText,
  type ScriptBlock,
  type ScriptDocument,
  type ScriptElement,
} from '../model';
import { parseInline, writeInline } from './inline';
import { parseFountain } from './parse';
import { writeFountain } from './write';

/** Blocks as [type, plain text] pairs, for compact assertions. */
function summary(doc: ScriptDocument): Array<[string, string]> {
  return doc.blocks.map((b) =>
    isComment(b) ? [`comment:${b.kind}`, b.text] : [b.type, plainText(b.content)],
  );
}

/** The document without ids, to compare a re-read script with the original. */
function withoutIds(doc: ScriptDocument) {
  return {
    titlePage: doc.titlePage,
    blocks: doc.blocks.map((b: ScriptBlock) => {
      const { id: _id, ...rest } = b;
      return rest;
    }),
  };
}

describe('parseInline / writeInline', () => {
  it('reads italic, bold, bold italic and underline', () => {
    expect(parseInline('a *b* **c** ***d*** _e_')).toEqual([
      { text: 'a ' },
      { text: 'b', italic: true },
      { text: ' ' },
      { text: 'c', bold: true },
      { text: ' ' },
      { text: 'd', bold: true, italic: true },
      { text: ' ' },
      { text: 'e', underline: true },
    ]);
  });

  it('nests styles', () => {
    expect(parseInline('_**loud** quiet_')).toEqual([
      { text: 'loud', bold: true, underline: true },
      { text: ' quiet', underline: true },
    ]);
  });

  it('keeps unmatched markers and escapes as text', () => {
    expect(parseInline('5 * 3 = 15')).toEqual([{ text: '5 * 3 = 15' }]);
    expect(parseInline('\\*not italic\\*')).toEqual([{ text: '*not italic*' }]);
    expect(parseInline('snake_case')).toEqual([{ text: 'snake_case' }]);
  });

  it('writes styles back and escapes literal markers', () => {
    const runs = parseInline('a *b* **c** _e_');
    expect(writeInline(runs)).toBe('a *b* **c** _e_');
    expect(writeInline([{ text: '5 * 3 and a_b' }])).toBe('5 \\* 3 and a\\_b');
    expect(parseInline(writeInline([{ text: '5 * 3 and a_b' }]))).toEqual([
      { text: '5 * 3 and a_b' },
    ]);
  });
});

describe('parseFountain', () => {
  it('reads the basic elements', () => {
    const doc = parseFountain(
      [
        'EXT. HARBOUR WALL - NIGHT',
        '',
        'Rain sheets across black water.',
        '',
        'MAYA',
        '(under her breath)',
        'Not tonight.',
        '',
        'CUT TO:',
        '',
        'INT. OFFICE - CONTINUOUS',
      ].join('\n'),
    );
    expect(summary(doc)).toEqual([
      ['sceneHeading', 'EXT. HARBOUR WALL - NIGHT'],
      ['action', 'Rain sheets across black water.'],
      ['character', 'MAYA'],
      ['parenthetical', '(under her breath)'],
      ['dialogue', 'Not tonight.'],
      ['transition', 'CUT TO:'],
      ['sceneHeading', 'INT. OFFICE - CONTINUOUS'],
    ]);
  });

  it('recognises every heading prefix and forced headings', () => {
    const doc = parseFountain(
      ['INT./EXT. CAR - DAY', '', 'I/E BOAT - DAWN', '', 'EST. TOWN - DAY', '', '.FLASHBACK'].join(
        '\n\n',
      ),
    );
    expect(doc.blocks.every((b) => b.type === 'sceneHeading')).toBe(true);
    expect(summary(doc)[3]).toEqual(['sceneHeading', 'FLASHBACK']);
  });

  it('reads scene numbers', () => {
    const [heading] = parseFountain('INT. HOUSE - DAY #12A#').blocks;
    expect(heading).toMatchObject({ type: 'sceneHeading', sceneNumber: '12A' });
    expect(plainText((heading as ScriptElement).content)).toBe('INT. HOUSE - DAY');
  });

  it('reads extensions, forced cues and dual dialogue', () => {
    const doc = parseFountain(
      ['DEV (O.S.)', "You're late.", '', '@McCLANE', 'Yippee.', '', 'BRICK ^', 'Me too.'].join(
        '\n',
      ),
    );
    expect(summary(doc)).toEqual([
      ['character', 'DEV (O.S.)'],
      ['dialogue', "You're late."],
      ['character', 'MCCLANE'],
      ['dialogue', 'Yippee.'],
      ['character', 'BRICK'],
      ['dialogue', 'Me too.'],
    ]);
    expect(doc.blocks[4]).toMatchObject({ dual: true });
  });

  it('keeps multi-line dialogue and the two-space blank line', () => {
    const doc = parseFountain(['MAYA', 'First line.', '  ', 'After a gap.'].join('\n'));
    expect(summary(doc)).toEqual([
      ['character', 'MAYA'],
      ['dialogue', 'First line.\n\nAfter a gap.'],
    ]);
  });

  it('does not read an upper-case line without dialogue as a cue', () => {
    const doc = parseFountain(['THE END', '', 'Something.'].join('\n'));
    expect(summary(doc)).toEqual([
      ['action', 'THE END'],
      ['action', 'Something.'],
    ]);
  });

  it('reads forced action, transitions and centred text', () => {
    const doc = parseFountain(
      ['!SCREAMS echo.', 'He runs.', '', '> FADE OUT.', '', '>THE END<', '', 'SMASH CUT TO:'].join(
        '\n',
      ),
    );
    expect(summary(doc)).toEqual([
      ['action', 'SCREAMS echo.\nHe runs.'],
      ['transition', 'FADE OUT.'],
      ['action', 'THE END'],
      ['transition', 'SMASH CUT TO:'],
    ]);
    expect(doc.blocks[2]).toMatchObject({ centered: true });
  });

  it('keeps notes, sections, synopses and boneyard as comments', () => {
    const doc = parseFountain(
      [
        '# ACT ONE',
        '',
        '## The harbour',
        '',
        '= Maya comes home.',
        '',
        '[[Check the tide tables.]]',
        '',
        '/* Cut this:',
        'an old scene */',
        '',
        'She waits.',
      ].join('\n'),
    );
    expect(summary(doc)).toEqual([
      ['comment:section', 'ACT ONE'],
      ['comment:section', 'The harbour'],
      ['comment:synopsis', 'Maya comes home.'],
      ['comment:note', 'Check the tide tables.'],
      ['comment:boneyard', ' Cut this:\nan old scene '],
      ['action', 'She waits.'],
    ]);
    expect(doc.blocks[1]).toMatchObject({ depth: 2 });
  });

  it('reads forced page breaks', () => {
    const doc = parseFountain(['One.', '', '===', '', 'Two.'].join('\n'));
    expect(doc.blocks[1]).toMatchObject({ pageBreakBefore: true });
  });

  it('reads the title page', () => {
    const doc = parseFountain(
      [
        'Title: Low Tide',
        'Credit: Written by',
        'Author: A. Writer',
        'Contact:',
        '   1 Harbour Road',
        '   Port Ellen',
        '',
        'FADE IN:',
      ].join('\n'),
    );
    expect(doc.titlePage).toEqual([
      { key: 'Title', lines: ['Low Tide'] },
      { key: 'Credit', lines: ['Written by'] },
      { key: 'Author', lines: ['A. Writer'] },
      { key: 'Contact', lines: ['1 Harbour Road', 'Port Ellen'] },
    ]);
    expect(summary(doc)).toEqual([['action', 'FADE IN:']]);
  });

  it('does not mistake FADE IN: for a title page', () => {
    expect(parseFountain('FADE IN:\n\nRain.').titlePage).toEqual([]);
  });

  it('upper-cases headings, cues and transitions', () => {
    const doc = parseFountain(['.flashback', '', '@maya', 'Hi.'].join('\n'));
    expect(summary(doc)).toEqual([
      ['sceneHeading', 'FLASHBACK'],
      ['character', 'MAYA'],
      ['dialogue', 'Hi.'],
    ]);
  });

  it('accepts Windows line endings and a byte order mark', () => {
    const doc = parseFountain('﻿INT. HOUSE - DAY\r\n\r\nShe waits.\r\n');
    expect(summary(doc)).toEqual([
      ['sceneHeading', 'INT. HOUSE - DAY'],
      ['action', 'She waits.'],
    ]);
  });
});

describe('writeFountain', () => {
  it('forces elements that would read back as something else', () => {
    const source = [
      '.FLASHBACK',
      '',
      '!INT. is how it starts',
      '',
      '!CUT TO:',
      '',
      '@McCLANE',
      'Hi.',
      '',
      '> FADE OUT.',
    ].join('\n');
    const doc = parseFountain(source);
    expect(withoutIds(parseFountain(writeFountain(doc)))).toEqual(withoutIds(doc));
  });

  it('writes speeches without blank lines and elements with one', () => {
    const doc = parseFountain('INT. HOUSE - DAY\n\nMAYA\n(quietly)\nHi.\n\nShe goes.');
    expect(writeFountain(doc)).toBe('INT. HOUSE - DAY\n\nMAYA\n(quietly)\nHi.\n\nShe goes.\n');
  });
});

describe('round trip', () => {
  const sample = [
    'Title: Low Tide',
    'Credit: Written by',
    'Author: A. Writer',
    '',
    'FADE IN:',
    '',
    '# ACT ONE',
    '',
    'EXT. HARBOUR WALL — NIGHT #1#',
    '',
    '= Maya returns.',
    '',
    'Rain sheets across *black* water. A single **sodium** lamp _buzzes_.',
    '',
    'MAYA',
    '(under her breath)',
    'Not tonight.',
    '',
    'DEV (O.S.)',
    "You're late.",
    '',
    'BRICK ^',
    'Me too.',
    '',
    '[[Check this.]]',
    '',
    '>THE END<',
    '',
    '===',
    '',
    'CUT TO:',
    '',
    '/* old */',
  ].join('\n');

  it('reads back what it writes', () => {
    const doc = parseFountain(sample);
    expect(withoutIds(parseFountain(writeFountain(doc)))).toEqual(withoutIds(doc));
  });

  it('keeps cards, with a title, a summary, both or neither', () => {
    const card = (title: string | undefined, text: string): ScriptBlock => ({
      id: 'x',
      type: 'comment',
      kind: 'card',
      text,
      ...(title ? { title } : {}),
    });
    const doc: ScriptDocument = {
      titlePage: [],
      blocks: [
        card('Night dive', 'Maya dives.'),
        card('Night dive', ''),
        card(undefined, 'Maya dives.'),
        card(undefined, ''),
      ],
    };
    const text = writeFountain(doc);
    expect(text).toContain('[[Card: Night dive — Maya dives.]]');
    expect(withoutIds(parseFountain(text))).toEqual(withoutIds(doc));
    expect(summary(parseFountain('[[Card games after dinner]]'))).toEqual([
      ['comment:note', 'Card games after dinner'],
    ]);
  });

  it('writes the same text twice', () => {
    const once = writeFountain(parseFountain(sample));
    expect(writeFountain(parseFountain(once))).toBe(once);
  });
});
