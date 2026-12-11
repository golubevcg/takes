import { describe, expect, it } from 'vitest';
import { collectVocabulary, parseHeading, suggest } from './autocomplete';
import type { ElementType } from './elements';

const script: Array<{ type: ElementType; text: string }> = [
  { type: 'sceneHeading', text: 'EXT. HARBOUR WALL — NIGHT' },
  { type: 'character', text: 'MAYA' },
  { type: 'character', text: 'DEV (O.S.)' },
  { type: 'character', text: 'MAYA' },
  { type: 'character', text: 'MARCUS' },
  { type: 'sceneHeading', text: "INT. HARBOURMASTER'S OFFICE - CONTINUOUS" },
  { type: 'sceneHeading', text: 'INT./EXT. CAR - NIGHT' },
];
const vocab = collectVocabulary(script);

describe('parseHeading', () => {
  it('splits prefix, location and time', () => {
    expect(parseHeading('EXT. HARBOUR WALL — NIGHT')).toEqual({
      prefix: 'EXT. ',
      location: 'HARBOUR WALL',
      time: 'NIGHT',
    });
    expect(parseHeading('INT. HOUSE - KITCHEN - DAY')).toMatchObject({
      location: 'HOUSE - KITCHEN',
      time: 'DAY',
    });
    expect(parseHeading('I/E VAN')).toMatchObject({ prefix: 'I/E ', location: 'VAN', time: '' });
  });
});

describe('collectVocabulary', () => {
  it('collects names without extensions, most used first', () => {
    expect(vocab.characters).toEqual(['MAYA', 'DEV', 'MARCUS']);
  });

  it('collects locations and times, adding the usual times', () => {
    expect(vocab.locations).toContain('HARBOUR WALL');
    expect(vocab.locations).toContain("HARBOURMASTER'S OFFICE");
    expect(vocab.times[0]).toBe('NIGHT');
    expect(vocab.times).toContain('MOMENTS LATER');
  });
});

describe('suggest', () => {
  it('completes character names', () => {
    expect(suggest('character', 'MA', vocab)).toEqual({ from: 0, items: ['MAYA', 'MARCUS'] });
    expect(suggest('character', 'MAYA', vocab)).toBeNull();
    expect(suggest('character', '', vocab)).toBeNull();
  });

  it('completes cue extensions after "("', () => {
    expect(suggest('character', 'DEV (', vocab)).toEqual({
      from: 5,
      items: ['V.O.)', 'O.S.)', 'O.C.)', "CONT'D)"],
    });
    expect(suggest('character', 'DEV (C', vocab)).toEqual({ from: 5, items: ["CONT'D)"] });
  });

  it('completes locations after the prefix and times after the separator', () => {
    expect(suggest('sceneHeading', 'INT. HARB', vocab)).toEqual({
      from: 5,
      items: ['HARBOUR WALL', "HARBOURMASTER'S OFFICE"],
    });
    expect(suggest('sceneHeading', 'EXT. PIER - N', vocab)).toEqual({ from: 12, items: ['NIGHT'] });
    expect(suggest('sceneHeading', 'EXT. PIER — CON', vocab)!.items).toEqual(['CONTINUOUS']);
  });

  it('suggests nothing for other elements', () => {
    expect(suggest('action', 'MA', vocab)).toBeNull();
  });
});
