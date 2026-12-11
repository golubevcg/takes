/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blend, contrastRatio } from './contrast';

// Read from disk: Vitest does not process CSS imports.
const tokensCss = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');

/** Reads the hex colour custom properties declared directly in one CSS rule block. */
function colours(selector: string): Record<string, string> {
  const start = tokensCss.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No rule for ${selector}`);
  const body = tokensCss.slice(start, tokensCss.indexOf('\n}', start));
  const result: Record<string, string> = {};
  for (const match of body.matchAll(/(--color-[\w-]+):\s*(#[0-9a-f]{3,6})\b/gi)) {
    result[match[1]!] = match[2]!;
  }
  return result;
}

const light = colours(':root');
const dark = { ...light, ...colours(":root[data-theme='dark']") };

/** Text/background pairs that must reach WCAG AA for normal text (4.5:1). */
const textPairs: Array<[text: string, background: string]> = [
  ['--color-text', '--color-chrome'],
  ['--color-text', '--color-page'],
  ['--color-text', '--color-workspace'],
  ['--color-script-text', '--color-page'],
  ['--color-script-text', '--color-diff-added'],
  ['--color-script-text', '--color-diff-removed'],
  ['--color-text-secondary', '--color-chrome'],
  ['--color-text-muted', '--color-chrome'],
  ['--color-text-muted', '--color-page'],
  ['--color-accent', '--color-chrome'],
  ['--color-accent', '--color-page'],
  ['--color-accent', '--color-accent-soft'],
  ['--color-accent-strong', '--color-accent-soft'],
  ['--color-storyline-a-text', '--color-storyline-a-soft'],
  ['--color-storyline-b-text', '--color-storyline-b-soft'],
  ['--color-storyline-c-text', '--color-storyline-c-soft'],
  ['--color-storyline-green-text', '--color-storyline-green-soft'],
  ['--color-storyline-purple-text', '--color-storyline-purple-soft'],
  ['--color-storyline-rose-text', '--color-storyline-rose-soft'],
  ['--color-storyline-teal-text', '--color-storyline-teal-soft'],
  ['--color-storyline-ochre-text', '--color-storyline-ochre-soft'],
  ['--color-diff-added-text', '--color-diff-added'],
  ['--color-diff-removed-text', '--color-diff-removed'],
  ['--color-diff-added-mark', '--color-page'],
  ['--color-diff-removed-mark', '--color-page'],
  ['--color-diff-removed-mark', '--color-chrome'],
  ['--color-text', '--color-panel'],
  ['--color-text-secondary', '--color-panel'],
  ['--color-text-muted', '--color-panel'],
  ['--color-text', '--color-comparing'],
  ['--color-text-muted', '--color-comparing'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme tokens', (_name, palette) => {
  it('defines every colour used in the contrast checks', () => {
    for (const [text, background] of textPairs) {
      expect(palette[text], text).toBeDefined();
      expect(palette[background], background).toBeDefined();
    }
  });

  it.each(textPairs)('%s on %s reaches 4.5:1', (text, background) => {
    const ratio = contrastRatio(palette[text]!, palette[background]!);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  // The element toolbar rests semi-transparent over the workspace.
  // Its labels stay readable at rest: at least 3:1, and 4.5:1 on hover or focus.
  it('keeps the resting element toolbar readable', () => {
    const opacity = Number(/--toolbar-rest-opacity:\s*([\d.]+)/.exec(tokensCss)?.[1]);
    const seen = (colour: string) =>
      blend(palette[colour]!, palette['--color-workspace']!, opacity);
    expect(opacity).toBeLessThan(1);
    expect(
      contrastRatio(seen('--color-text-muted'), seen('--color-chrome')),
    ).toBeGreaterThanOrEqual(3);
  });
});

describe('contrastRatio', () => {
  it('matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});
