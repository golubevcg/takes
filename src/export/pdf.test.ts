import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { syntheticScript } from '../screenplay/fixtures/synthetic';
import { parseFountain } from '../screenplay/fountain/parse';
import { isComment, plainText, type ScriptDocument } from '../screenplay/model';
import { paginate } from '../screenplay/pagination/paginate';
import { lacksCharacters, pdfPages, writePdf, type PdfFonts } from './pdf';
import { readTrueType } from './truetype';

const font = (file: string) =>
  new Uint8Array(readFileSync(new URL(`../fonts/${file}.ttf`, import.meta.url)));
const family = (name: string): PdfFonts => ({
  name,
  regular: font(`${name}-Regular`),
  bold: font(`${name}-Bold`),
  italic: font(`${name}-Italic`),
  boldItalic: font(`${name}-BoldItalic`),
});
const fonts = family('CourierPrime');
const cyrillic = family('CourierPrimeCyrillic');
const cousine = family('Cousine');

const script = (fountain: string): ScriptDocument => parseFountain(fountain);

describe('TrueType', () => {
  it('reads Courier Prime: one width for every glyph, and the typographic characters', () => {
    const regular = readTrueType(fonts.regular);
    expect(regular.fixedPitch).toBe(true);
    const width = (char: string) =>
      (regular.advance(regular.glyphs.get(char.codePointAt(0)!)!) * 1000) / regular.unitsPerEm;
    for (const char of ['M', 'i', ' ', '—', '’', 'é']) expect(width(char)).toBeCloseTo(600, 0);
    expect(readTrueType(fonts.italic).italicAngle).toBeLessThan(0);
  });
});

describe('PDF pages', () => {
  it('prints the same pages as the screen', () => {
    const doc = parseFountain(syntheticScript());
    const pages = pdfPages(doc);
    const elements = doc.blocks.filter((b) => !isComment(b));
    // As the editor measures the script (src/editor/pagination.ts).
    const screen = paginate(
      elements.map((e) => ({
        id: e.id,
        type: e.type,
        text: plainText(e.content),
        pageBreakBefore: !!e.pageBreakBefore,
        centered: !!e.centered,
        dual: e.type === 'character' && !!e.dual,
      })),
    );
    expect(screen.pages.length).toBeGreaterThan(90);
    expect(pages).toHaveLength(screen.pages.length);
  });

  it('puts text on the grid: 1.5 in from the left, 1 in from the top, 10 columns to the inch', () => {
    const [page] = pdfPages(script('INT. HOUSE - DAY\n\nShe waits.\n\nMAYA\nHello.\n'));
    expect(page!.texts.map((t) => [t.x, t.top, t.text])).toEqual([
      [108, 72, 'INT. HOUSE - DAY'],
      [108, 96, 'She waits.'],
      // Character at 3.7 in, dialogue at 2.5 in.
      [266.4, 120, 'MAYA'],
      [180, 132, 'Hello.'],
    ]);
  });

  it('numbers pages from the second, at the top right half an inch down', () => {
    const action = Array.from({ length: 40 }, (_, i) => `Line ${i}.`).join('\n\n');
    const pages = pdfPages(script(`INT. HOUSE - DAY\n\n${action}\n`));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]!.texts.some((t) => t.text === '1.')).toBe(false);
    const number = pages[1]!.texts.find((t) => t.text === '2.')!;
    expect(number.top).toBe(36);
    // Ends at the right margin, 7.5 in.
    expect(number.x + number.text.length * 7.2).toBeCloseTo(540);
  });

  it('keeps bold, italic and underline', () => {
    const [page] = pdfPages(script('INT. HOUSE - DAY\n\nShe **runs** to the _door_ *now*.\n'));
    const texts = page!.texts.filter((t) => t.top === 96);
    expect(texts.map((t) => [t.text, t.style, !!t.underline])).toEqual([
      ['She ', 0, false],
      ['runs', 1, false],
      [' to the ', 0, false],
      ['door', 0, true],
      [' ', 0, false],
      ['now', 2, false],
      ['.', 0, false],
    ]);
    // Each piece continues where the last one ended.
    expect(texts[1]!.x).toBeCloseTo(108 + 4 * 7.2);
  });

  it('prints dual dialogue side by side', () => {
    const [page] = pdfPages(script('MAYA\nLeft.\n\nDEV ^\nRight.\n'));
    expect(page!.texts.map((t) => [t.x, t.top, t.text])).toEqual([
      // Left column at the margin, the right one 3.1 in along; cues 0.8 in into their column.
      [108 + 8 * 7.2, 72, 'MAYA'],
      [108, 84, 'Left.'],
      [108 + 39 * 7.2, 72, 'DEV'],
      [108 + 31 * 7.2, 84, 'Right.'],
    ]);
  });

  it('prints scene numbers in both margins when asked, the writer’s own where set', () => {
    const doc = script('INT. HOUSE - DAY\n\nA.\n\nEXT. YARD - DAY #7A#\n\nB.\n');
    const numbers = (options: { sceneNumbers?: boolean }) =>
      pdfPages(doc, options)[0]!.texts.filter((t) => /^\d/.test(t.text));
    expect(numbers({})).toEqual([]);
    const shown = numbers({ sceneNumbers: true });
    expect(shown.map((t) => t.text)).toEqual(['1', '1', '7A', '7A']);
    expect(shown[0]!.x).toBeLessThan(108);
    expect(shown[1]!.x).toBeGreaterThan(540);
  });

  it('prints the title page first when asked', () => {
    const doc = script(
      'Title: _**LOW TIDE**_\nCredit: Written by\nAuthor: Sam Reed\nDraft date: 1 May\nContact: sam@example.com\n\nINT. HOUSE - DAY\n\nA.\n',
    );
    expect(pdfPages(doc)).toHaveLength(1);
    const pages = pdfPages(doc, { titlePage: true });
    expect(pages).toHaveLength(2);
    const title = pages[0]!.texts.find((t) => t.text === 'LOW TIDE')!;
    expect(title.style).toBe(1);
    expect(title.underline).toBe(true);
    // Centred: 8 characters in 60 columns start at column 26.
    expect(title.x).toBeCloseTo(108 + 26 * 7.2);
    const contact = pages[0]!.texts.find((t) => t.text === 'sam@example.com')!;
    expect(contact.x).toBe(108);
    expect(contact.top).toBe(72 + 53 * 12);
    expect(pages[1]!.texts.some((t) => t.text === '2.')).toBe(false);
  });
});

describe('PDF file', () => {
  it('writes US Letter pages with Courier Prime embedded', async () => {
    const doc = script('INT. HOUSE - DAY\n\nShe **runs**. Café — “now”.\n');
    const bytes = await writePdf(pdfPages(doc), [fonts, cyrillic], {
      title: 'Low Tide',
      date: new Date(Date.UTC(2026, 0, 1)),
    });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('/FontFile2');
    expect(text).toContain('/ToUnicode');
    expect(text).toContain('/CourierPrime-Bold');
    // Only the fonts used are embedded.
    expect(text).not.toContain('/CourierPrime-Italic');
    expect(text).not.toContain('/CourierPrimeCyrillic');

    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBe(1);
    expect(loaded.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(loaded.getTitle()).toBe('Low Tide');
    expect(loaded.getCreator()).toBe('Takes');
  });

  it('draws what Courier Prime lacks in the fonts after it, on the same grid', async () => {
    for (const f of [cyrillic, cousine]) {
      const read = readTrueType(f.regular);
      expect(read.advance(read.glyphs.get(0x41)!) / read.unitsPerEm).toBeCloseTo(0.6, 3);
    }
    const english = pdfPages(script('INT. HOUSE - DAY\n\nShe runs.\n'));
    const russian = pdfPages(script('INT. HOUSE - DAY\n\nОна бежит домой.\n'));
    const greek = pdfPages(script('INT. HOUSE - DAY\n\nОна: Καλημέρα.\n'));
    expect(lacksCharacters(english, [fonts])).toBe(false);
    expect(lacksCharacters(russian, [fonts])).toBe(true);
    expect(lacksCharacters(russian, [fonts, cyrillic])).toBe(false);
    expect(lacksCharacters(greek, [fonts, cyrillic])).toBe(true);
    expect(lacksCharacters(greek, [fonts, cyrillic, cousine])).toBe(false);

    const bytes = await writePdf(greek, [fonts, cyrillic, cousine]);
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain('/CourierPrime');
    expect(text).toContain('/CourierPrimeCyrillic');
    expect(text).toContain('/Cousine');
    expect(text).not.toContain('/Cousine-Bold');
  });
});
