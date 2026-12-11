import { describe, expect, it } from 'vitest';
import { countWords, wordsLabel } from './words';

describe('word count', () => {
  it('counts words as a word processor does', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('Rain sheets across black water.')).toBe(5);
    expect(countWords("Tide's never early — that's the point.")).toBe(6);
    expect(countWords('INT. HARBOURMASTER’S OFFICE - CONTINUOUS')).toBe(4);
    expect(countWords('A well-known 24-hour café, 1.5 miles off.')).toBe(7);
    expect(countWords('Не сегодня.')).toBe(2);
  });

  it('labels the count', () => {
    expect(wordsLabel(1)).toBe('1 word');
    expect(wordsLabel(12345)).toBe('12,345 words');
  });
});
