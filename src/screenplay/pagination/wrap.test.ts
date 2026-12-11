import { describe, expect, it } from 'vitest';
import { sentenceStarts, wrapText } from './wrap';

const printed = (text: string, width: number) =>
  wrapText(text, width).map((l) => text.slice(l.start, l.end));

describe('wrapText', () => {
  it('wraps action at 60 characters', () => {
    expect(
      printed('Rain sheets across black water. A single sodium lamp buzzes over the slipway.', 60),
    ).toEqual(['Rain sheets across black water. A single sodium lamp buzzes', 'over the slipway.']);
  });

  it('wraps dialogue at 35 characters', () => {
    expect(printed("Tide's never early. That's the whole point of a tide.", 35)).toEqual([
      "Tide's never early. That's the",
      'whole point of a tide.',
    ]);
  });

  it('fits a line of exactly the width', () => {
    const text = `${'a'.repeat(60)} b`;
    expect(printed(text, 60)).toEqual(['a'.repeat(60), 'b']);
  });

  it('cuts a word longer than the width', () => {
    expect(printed('x'.repeat(70), 60)).toEqual(['x'.repeat(60), 'x'.repeat(10)]);
  });

  it('breaks after hyphens and dashes', () => {
    expect(printed('well-known', 7)).toEqual(['well-', 'known']);
    expect(printed('HARBOUR WALL—NIGHT', 13)).toEqual(['HARBOUR WALL—', 'NIGHT']);
  });

  it('keeps hard line breaks', () => {
    expect(wrapText('one\ntwo', 60)).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 7 },
    ]);
    expect(printed('one\n\nthree', 60)).toEqual(['one', '', 'three']);
  });

  it('gives one empty line for empty text', () => {
    expect(wrapText('', 60)).toEqual([{ start: 0, end: 0 }]);
  });

  it('does not print spaces at a break or at the end', () => {
    expect(printed('aaa   bbb', 5)).toEqual(['aaa', 'bbb']);
    expect(wrapText('aaa   bbb', 5)[1]!.start).toBe(6);
    expect(printed('abc   ', 3)).toEqual(['abc']);
  });

  it('keeps leading spaces', () => {
    expect(printed('   abc def', 6)).toEqual(['   abc', 'def']);
  });
});

describe('sentenceStarts', () => {
  it('finds sentence starts after . ? ! and …', () => {
    expect(sentenceStarts('Not tonight. Go home.')).toEqual([13]);
    expect(sentenceStarts('Who? Me! Yes.')).toEqual([5, 9]);
    expect(sentenceStarts('Wait... what?')).toEqual([8]);
  });

  it('allows closing quotes and brackets after the stop', () => {
    const text = 'He says "Stop." Then leaves.';
    expect(sentenceStarts(text)).toEqual([text.indexOf('Then')]);
  });

  it('treats a hard line break as a boundary', () => {
    expect(sentenceStarts('line one\nline two')).toEqual([9]);
  });

  it('ignores a stop at the very end', () => {
    expect(sentenceStarts('The end.')).toEqual([]);
  });
});
