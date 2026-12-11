import { describe, expect, it } from 'vitest';
import type { ElementType } from '../elements';
import { DEFAULT_SETTINGS } from '../model';
import { LINES_PER_PAGE } from './layout';
import { cueName, pageOfOffset, paginate, type PaginationElement } from './paginate';

let counter = 0;
function el(type: ElementType, text: string, extra: Partial<PaginationElement> = {}) {
  counter++;
  return { id: `${type}-${counter}`, type, text, ...extra };
}

/** An action that fills `n` lines at the top of a page (no space before it there). */
function filler(n: number) {
  return el('action', Array.from({ length: n }, (_, i) => `filler ${i + 1}`).join('\n'));
}

/** A dialogue whose sentences are 32 characters long: one sentence per printed line. */
function dialogueOfLines(n: number) {
  const sentences = Array.from({ length: n }, (_, i) => `This is spoken sentence number ${i + 1}.`);
  for (const s of sentences) expect(s.length).toBeLessThanOrEqual(35);
  return el('dialogue', sentences.join(' '));
}

/** Printed text per page, blank lines as ''. */
function pagesText(elements: PaginationElement[], settings = DEFAULT_SETTINGS) {
  return paginate(elements, settings).pages.map((page) =>
    page.lines.map((line) => (line.kind === 'blank' ? '' : line.text)),
  );
}

describe('basic layout', () => {
  it('drops space before at the top of a page and keeps it elsewhere', () => {
    const a = el('action', 'First.');
    const h = el('sceneHeading', 'INT. ROOM - DAY');
    const b = el('action', 'Second.');
    const { pages, boxes } = paginate([a, h, b]);
    expect(pages).toHaveLength(1);
    expect(boxes.get(a.id)).toMatchObject({ page: 0, line: 0, spaceBefore: 0 });
    expect(boxes.get(h.id)).toMatchObject({ page: 0, line: 3, spaceBefore: 2 });
    expect(boxes.get(b.id)).toMatchObject({ page: 0, line: 5, spaceBefore: 1 });
  });

  it('uses 1 blank line before scene headings when set', () => {
    const a = el('action', 'First.');
    const h = el('sceneHeading', 'INT. ROOM - DAY');
    const { boxes } = paginate([a, h], { ...DEFAULT_SETTINGS, sceneHeadingSpaceBefore: 1 });
    expect(boxes.get(h.id)).toMatchObject({ line: 2, spaceBefore: 1 });
  });

  it('positions elements in their columns', () => {
    const { pages } = paginate([
      el('character', 'MAYA'),
      el('parenthetical', '(quietly)'),
      el('dialogue', 'Not tonight.'),
      el('transition', 'CUT TO:'),
    ]);
    const columns = pages[0]!.lines.flatMap((l) => (l.kind === 'blank' ? [] : [l.column]));
    // Character 3.7 in, parenthetical 3.1 in, dialogue 2.5 in, transition ends at 7.5 in.
    expect(columns).toEqual([22, 16, 10, 60 - 'CUT TO:'.length]);
  });

  it('is deterministic', () => {
    const elements = [filler(30), el('action', 'More action. And more.'), dialogueOfLines(3)];
    expect(paginate(elements)).toEqual(paginate(elements));
  });
});

describe('a worked page', () => {
  it('puts every element on its measured line', () => {
    const script: Array<[ElementType, string]> = [
      ['action', 'FADE IN:'],
      ['sceneHeading', 'EXT. HARBOUR WALL — NIGHT'],
      ['action', 'Rain sheets across black water. A single sodium lamp buzzes over the slipway.'],
      [
        'action',
        'MAYA ORTEGA (30s), soaked through, hauls a dinghy up the ramp. She stops. Listens.',
      ],
      ['action', 'Somewhere out in the dark, an engine idles. Then cuts.'],
      ['character', 'MAYA'],
      ['parenthetical', '(under her breath)'],
      ['dialogue', 'Not tonight.'],
      ['action', 'She ties off the line with a knot she could do asleep.'],
      ['character', 'DEV (O.S.)'],
      ['dialogue', "You're late."],
      [
        'action',
        "DEV HALLORAN (40s), harbourmaster's coat over pyjamas, stands at the top of the steps. His torch stays on the water.",
      ],
      ['character', 'MAYA'],
      ['dialogue', 'Tide was early.'],
      ['character', 'DEV'],
      ['dialogue', "Tide's never early. That's the whole point of a tide."],
      ['action', "She climbs past him. He doesn't follow her with the light."],
      ['character', "DEV (CONT'D)"],
      ['dialogue', 'Whose engine was that?'],
      ['transition', 'CUT TO:'],
      ['sceneHeading', "INT. HARBOURMASTER'S OFFICE — CONTINUOUS"],
    ];
    const elements = script.map(([type, text]) => el(type, text));
    const { pages, boxes } = paginate(elements);
    const lineOf = (i: number) => boxes.get(elements[i]!.id)!.line;

    // Lines measured on the app's design (0 = first line under the top margin).
    expect(lineOf(0)).toBe(0); // FADE IN:
    expect(lineOf(1)).toBe(3); // EXT. HARBOUR WALL — NIGHT
    expect(lineOf(2)).toBe(5);
    expect(lineOf(5)).toBe(13); // MAYA
    expect(lineOf(11)).toBe(22); // DEV HALLORAN (3 lines)
    expect(lineOf(19)).toBe(38); // CUT TO:
    expect(lineOf(20)).toBe(41); // INT. HARBOURMASTER'S OFFICE
    expect(pages).toHaveLength(1);
    expect(pages[0]!.lines[23]).toMatchObject({
      text: 'stands at the top of the steps. His torch stays on the',
    });
  });
});

describe('page breaks', () => {
  it('fills exactly 54 lines', () => {
    const { pages } = paginate([filler(LINES_PER_PAGE), el('action', 'Next page.')]);
    expect(pages[0]!.lines).toHaveLength(54);
    expect(pages[1]!.lines[0]).toMatchObject({ text: 'Next page.' });
  });

  it('moves an element that does not fit, and records the space left', () => {
    const next = el('transition', 'CUT TO:');
    const { pages, boxes } = paginate([filler(53), next]);
    expect(pages).toHaveLength(2);
    expect(boxes.get(next.id)).toMatchObject({ page: 1, line: 0, spaceBefore: 0 });
    expect(boxes.get(next.id)!.breaks).toEqual([{ at: 0, fillLines: 1, more: false }]);
  });

  it('starts a new page for a forced page break', () => {
    const next = el('action', 'After the break.', { pageBreakBefore: true });
    const { pages, boxes } = paginate([filler(10), next]);
    expect(pages).toHaveLength(2);
    expect(boxes.get(next.id)!.breaks[0]).toMatchObject({ at: 0, fillLines: 44 });
  });
});

describe('scene headings', () => {
  it('never leaves a scene heading as the last thing on a page', () => {
    // 50 + 2 blank + heading = 53 lines; the 3-line action after it cannot split.
    const heading = el('sceneHeading', 'EXT. PIER - NIGHT');
    const action = el('action', 'one\ntwo\nthree');
    const { pages, boxes } = paginate([filler(50), heading, action]);
    expect(pages[0]!.lines).toHaveLength(50);
    expect(boxes.get(heading.id)).toMatchObject({ page: 1, line: 0 });
    expect(boxes.get(action.id)).toMatchObject({ page: 1, line: 2 });
  });

  it('keeps the heading when at least 2 lines of the next action fit', () => {
    // 47 + 2 + heading = 50; then 1 blank + 2 lines = 53; action splits 2 | 2.
    const heading = el('sceneHeading', 'EXT. PIER - NIGHT');
    const action = el('action', 'one\ntwo\nthree\nfour');
    const text = pagesText([filler(47), heading, action]);
    expect(text[0]!.slice(47)).toEqual(['', '', 'EXT. PIER - NIGHT', '', 'one', 'two']);
    expect(text[1]).toEqual(['three', 'four']);
  });

  it('moves the heading with a speech that cannot start on the page', () => {
    const heading = el('sceneHeading', 'INT. CAR - NIGHT');
    const cue = el('character', 'MAYA');
    const { boxes } = paginate([filler(49), heading, cue, el('dialogue', 'Drive.')]);
    // Heading ends at line 51; blank + cue + 1 line would need 3 more lines (54 + 1).
    expect(boxes.get(heading.id)!.page).toBe(1);
    expect(boxes.get(cue.id)!.page).toBe(1);
  });
});

describe('action', () => {
  it('splits at a sentence boundary with at least 2 lines each side', () => {
    // 48 lines + 1 blank leaves 5: the action splits 4 | 2.
    const action = el('action', 'a\nb\nc\nd\ne\nf');
    const { pages, boxes } = paginate([filler(48), action]);
    expect(pages[0]!.lines).toHaveLength(53);
    expect(pagesText([filler(48), action])[1]).toEqual(['e', 'f']);
    expect(boxes.get(action.id)!.breaks).toEqual([{ at: 8, fillLines: 1, more: false }]);
    expect(pageOfOffset(boxes.get(action.id)!, 0)).toBe(0);
    expect(pageOfOffset(boxes.get(action.id)!, 8)).toBe(1);
  });

  it('splits mid-line at the sentence and re-wraps the rest', () => {
    const first = `${'Word '.repeat(20).trim()}.`; // 100 characters: 2 lines
    const second = `${'Next '.repeat(20).trim()}.`;
    const action = el('action', `${first} ${second}`);
    const text = pagesText([filler(50), action]);
    expect(text[0]!.slice(50)).toEqual([
      '',
      'Word Word Word Word Word Word Word Word Word Word Word Word',
      'Word Word Word Word Word Word Word Word.',
    ]);
    expect(text[1]![0]).toBe('Next Next Next Next Next Next Next Next Next Next Next Next');
  });

  it('moves the whole action when it cannot leave 2 lines each side', () => {
    const action = el('action', 'one\ntwo\nthree');
    const { boxes } = paginate([filler(51), action]);
    // 3 lines free: 1 blank + 2 lines, but then only 1 line would follow.
    expect(boxes.get(action.id)).toMatchObject({
      page: 1,
      line: 0,
      breaks: [{ at: 0, fillLines: 3 }],
    });
  });

  it('cuts an action taller than a page at a line boundary', () => {
    const action = el('action', 'x'.repeat(60 * 70));
    const { pages } = paginate([action]);
    expect(pages.map((p) => p.lines.length)).toEqual([54, 16]);
  });
});

describe('dialogue', () => {
  it('never leaves a character cue alone at the bottom', () => {
    const cue = el('character', 'MAYA');
    // 52 lines + blank + cue = 54: no room for any dialogue.
    const { boxes } = paginate([filler(52), cue, el('dialogue', 'Drive.')]);
    expect(boxes.get(cue.id)).toMatchObject({ page: 1, line: 0 });
  });

  it("splits at a sentence with (MORE) and CHARACTER (CONT'D)", () => {
    const cue = el('character', 'DEV');
    const dialogue = dialogueOfLines(4);
    // 49 lines leave 5: blank, cue, 2 lines, (MORE).
    const text = pagesText([filler(49), cue, dialogue]);
    expect(text[0]!.slice(49)).toEqual([
      '',
      'DEV',
      'This is spoken sentence number 1.',
      'This is spoken sentence number 2.',
      '(MORE)',
    ]);
    expect(text[1]).toEqual([
      "DEV (CONT'D)",
      'This is spoken sentence number 3.',
      'This is spoken sentence number 4.',
    ]);
    const { pages, boxes } = paginate([filler(49), cue, dialogue]);
    expect(pages[0]!.lines[53]).toMatchObject({ kind: 'more', column: 22 });
    expect(pages[1]!.lines[0]).toMatchObject({ kind: 'contd', column: 22 });
    expect(boxes.get(dialogue.id)!.breaks).toEqual([
      {
        at: dialogue.text.indexOf('This is spoken sentence number 3.'),
        fillLines: 0,
        more: true,
        contd: "DEV (CONT'D)",
      },
    ]);
  });

  it('does not split dialogue unless 2 lines stay on each side', () => {
    const cue = el('character', 'DEV');
    // 4 lines free; a 3-line dialogue cannot split 2 | 2, so the speech moves.
    const { boxes } = paginate([filler(50), cue, dialogueOfLines(3)]);
    expect(boxes.get(cue.id)).toMatchObject({ page: 1, line: 0 });
  });

  it('never splits a parenthetical or breaks right after one', () => {
    const cue = el('character', 'MAYA');
    const paren = el('parenthetical', '(beat)');
    // Room for blank, cue, parenthetical, (MORE) but nothing after the parenthetical.
    const { boxes } = paginate([filler(50), cue, paren, dialogueOfLines(2)]);
    expect(boxes.get(cue.id)!.page).toBe(1);
  });

  it('breaks between dialogue and a parenthetical, repeating the cue', () => {
    const cue = el('character', 'MAYA');
    const first = dialogueOfLines(2);
    const paren = el('parenthetical', '(beat)');
    const second = dialogueOfLines(2);
    // 49 lines leave 5: blank, cue, 2 lines, (MORE).
    const { pages, boxes } = paginate([filler(49), cue, first, paren, second]);
    expect(pages[0]!.lines[53]).toMatchObject({ kind: 'more' });
    expect(pages[1]!.lines.slice(0, 2)).toMatchObject([
      { kind: 'contd', text: "MAYA (CONT'D)" },
      { kind: 'text', text: '(beat)' },
    ]);
    expect(boxes.get(paren.id)!.breaks).toEqual([
      { at: 0, fillLines: 0, more: true, contd: "MAYA (CONT'D)" },
    ]);
  });

  it("keeps extensions and does not double (CONT'D)", () => {
    for (const [cueText, expected] of [
      ['DEV (O.S.)', "DEV (O.S.) (CONT'D)"],
      ["DEV (CONT'D)", "DEV (CONT'D)"],
    ]) {
      const text = pagesText([filler(49), el('character', cueText!), dialogueOfLines(4)]);
      expect(text[1]![0]).toBe(expected);
    }
  });

  it('continues a speech longer than a page on further pages', () => {
    const { pages } = paginate([el('character', 'NARRATOR'), dialogueOfLines(120)]);
    expect(pages.length).toBe(3);
    for (const page of pages.slice(0, -1)) {
      expect(page.lines.length).toBeLessThanOrEqual(54);
      expect(page.lines[page.lines.length - 1]).toMatchObject({ kind: 'more' });
    }
    expect(pages[1]!.lines[0]).toMatchObject({ kind: 'contd', text: "NARRATOR (CONT'D)" });
  });
});

describe("automatic (CONT'D)", () => {
  const speech = (name: string) => [el('character', name), el('dialogue', 'Hello.')];

  it('adds it when the same character speaks again after only action', () => {
    const second = speech('DEV');
    const { boxes, pages } = paginate([...speech('DEV'), el('action', 'He waits.'), ...second], {
      ...DEFAULT_SETTINGS,
      autoContd: true,
    });
    expect(boxes.get(second[0]!.id)!.cueSuffix).toBe(" (CONT'D)");
    expect(pages[0]!.lines.some((l) => l.kind === 'text' && l.text === "DEV (CONT'D)")).toBe(true);
  });

  it('does not add it across a scene heading, for another speaker, or when off', () => {
    const settings = { ...DEFAULT_SETTINGS, autoContd: true };
    const afterHeading = speech('DEV');
    const r1 = paginate(
      [...speech('DEV'), el('sceneHeading', 'INT. ROOM - DAY'), ...afterHeading],
      settings,
    );
    expect(r1.boxes.get(afterHeading[0]!.id)!.cueSuffix).toBeUndefined();

    const other = speech('MAYA');
    const r2 = paginate([...speech('DEV'), el('action', 'Pause.'), ...other], settings);
    expect(r2.boxes.get(other[0]!.id)!.cueSuffix).toBeUndefined();

    const off = speech('DEV');
    const r3 = paginate([...speech('DEV'), el('action', 'Pause.'), ...off]);
    expect(r3.boxes.get(off[0]!.id)!.cueSuffix).toBeUndefined();
  });
});

describe('cueName', () => {
  it('strips extensions and the dual dialogue mark', () => {
    expect(cueName('DEV (O.S.)')).toBe('DEV');
    expect(cueName("maya (cont'd)")).toBe('MAYA');
    expect(cueName('BRICK ^')).toBe('BRICK');
  });
});

describe('dual dialogue', () => {
  function dual(leftLines: number, rightLines: number) {
    // Dialogue of n printed lines: one short line per hard break.
    const lines = (word: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${word} ${i + 1}`).join('\n');
    return [
      el('character', 'MAYA'),
      el('dialogue', lines('left', leftLines)),
      el('character', 'DEV', { dual: true }),
      el('dialogue', lines('right', rightLines)),
    ];
  }

  it('prints the second speech beside the first, at the same rows', () => {
    const els = dual(2, 2);
    const { pages, boxes } = paginate([el('action', 'Before.'), ...els]);
    const page = pages[0]!;
    // Action, blank, cue, two dialogue lines: the right speech adds no rows.
    expect(page.lines).toHaveLength(5);
    const [a, b, c, d] = els.map((e) => boxes.get(e.id)!);
    expect(c!.line).toBe(a!.line);
    expect(d!.line).toBe(b!.line);
    expect(a!.dual).toEqual({ side: 'left', indent: 8 });
    expect(b!.dual).toEqual({ side: 'left', indent: 0 });
    expect(c!.dual).toEqual({ side: 'right', indent: 39, lift: 3 });
    expect(d!.dual).toEqual({ side: 'right', indent: 31, pad: 0 });
    expect(page.beside?.map((x) => [x.row, x.line.kind === 'text' && x.line.text])).toEqual([
      [2, 'DEV'],
      [3, 'right 1'],
      [4, 'right 2'],
    ]);
    const columns = page.lines.flatMap((l) => (l.kind === 'text' ? [l.column] : []));
    expect(columns).toEqual([0, 8, 0, 0]);
  });

  it('wraps each speech to its narrower column', () => {
    const [a, b, c, d] = dual(1, 1);
    const long = { ...b!, text: 'This line is long enough to wrap in a dual column.' };
    const { boxes } = paginate([a!, long, c!, d!]);
    expect(boxes.get(b!.id)!.lineStarts).toHaveLength(2);
    expect(boxes.get(d!.id)!.dual).toEqual({ side: 'right', indent: 31, pad: 1 });
  });

  it('takes the height of the taller speech', () => {
    const short = paginate(dual(1, 4));
    expect(short.pages[0]!.lines).toHaveLength(5);
    const tall = paginate(dual(4, 1));
    expect(tall.pages[0]!.lines).toHaveLength(5);
  });

  it('never splits: both speeches move to the next page together', () => {
    const els = dual(3, 3);
    const { pages, boxes } = paginate([filler(LINES_PER_PAGE - 3), ...els]);
    expect(pages).toHaveLength(2);
    for (const e of els) expect(boxes.get(e.id)!.page).toBe(1);
    expect(boxes.get(els[0]!.id)!.breaks[0]).toMatchObject({ at: 0 });
  });

  it('prints them one after the other when they are taller than a page', () => {
    const els = dual(LINES_PER_PAGE, 2);
    const { boxes } = paginate(els);
    for (const e of els) expect(boxes.get(e.id)!.dual).toBeUndefined();
    expect(boxes.get(els[2]!.id)!.page).toBe(1);
  });

  it('needs a speech before it; a lone dual cue is an ordinary speech', () => {
    const { boxes } = paginate([
      el('action', 'Before.'),
      el('character', 'DEV', { dual: true }),
      el('dialogue', 'Hi.'),
    ]);
    for (const box of boxes.values()) expect(box.dual).toBeUndefined();
  });

  it("does not add CONT'D across a dual pair", () => {
    const els = dual(1, 1);
    const after = [el('action', 'Beat.'), el('character', 'DEV'), el('dialogue', 'Again.')];
    const { boxes } = paginate([...els, ...after], { ...DEFAULT_SETTINGS, autoContd: true });
    expect(boxes.get(after[1]!.id)!.cueSuffix).toBeUndefined();
  });
});
