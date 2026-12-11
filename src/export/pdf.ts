/**
 * PDF export from the pagination engine: the same pages as on screen, in Courier Prime 12 pt
 * embedded in the file, with other fonts for the characters it lacks. No UI code.
 *
 * Every character sits on the page grid: 10 to the inch across and 6 lines to the inch down, so
 * a column and a line say exactly where text goes.
 */
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  beginText,
  endText,
  moveText,
  setFontAndSize,
  showText,
  type PDFPage,
  type PDFRef,
} from 'pdf-lib';
import { parseInline } from '../screenplay/fountain/inline';
import {
  DEFAULT_SETTINGS,
  isComment,
  plainText,
  type ScriptDocument,
  type ScriptElement,
  type ScriptSettings,
  type TextRun,
  type TitlePageField,
} from '../screenplay/model';
import { COLUMNS, LINES_PER_PAGE, PAGE } from '../screenplay/pagination/layout';
import { paginate } from '../screenplay/pagination/paginate';
import { readTrueType, type TrueTypeFont } from './truetype';

const POINTS_PER_INCH = 72;
const FONT_SIZE = 12;
/** One line: 1/6 in. */
const LINE = POINTS_PER_INCH / 6;
/** One column: 1/10 in. */
const COLUMN = POINTS_PER_INCH / 10;
const PAGE_WIDTH = PAGE.widthIn * POINTS_PER_INCH;
const PAGE_HEIGHT = PAGE.heightIn * POINTS_PER_INCH;
const LEFT = PAGE.marginLeftIn * POINTS_PER_INCH;
const TOP = PAGE.marginTopIn * POINTS_PER_INCH;

/** Bold is 1, italic 2: an index into the four fonts. */
export type FontStyle = 0 | 1 | 2 | 3;

/** Text on a page, in points from the top left corner of the paper (the top of its line). */
export interface PdfText {
  x: number;
  top: number;
  text: string;
  style: FontStyle;
  underline?: boolean;
}

export interface PdfPage {
  texts: PdfText[];
}

export interface PdfOptions {
  settings?: ScriptSettings;
  /** Print the title page first, when the script has one. */
  titlePage?: boolean;
  /** Scene numbers in both margins of each scene heading. */
  sceneNumbers?: boolean;
}

const styleOf = (run: TextRun): FontStyle =>
  ((run.bold ? 1 : 0) | (run.italic ? 2 : 0)) as FontStyle;

/** The pieces of `runs` between two offsets of their text, each with its style. */
function slice(runs: readonly TextRun[], start: number, end: number): TextRun[] {
  const out: TextRun[] = [];
  let at = 0;
  for (const run of runs) {
    const from = Math.max(start, at);
    const to = Math.min(end, at + run.text.length);
    if (from < to) out.push({ ...run, text: run.text.slice(from - at, to - at) });
    at += run.text.length;
  }
  return out;
}

/** Text at a column of a line, one piece per style. */
function place(texts: PdfText[], runs: readonly TextRun[], column: number, top: number): void {
  let x = LEFT + column * COLUMN;
  for (const run of runs) {
    if (!run.text) continue;
    texts.push({
      x,
      top,
      text: run.text,
      style: styleOf(run),
      underline: run.underline || undefined,
    });
    x += run.text.length * COLUMN;
  }
}

/** The pages to print: the title page (if asked for and there is one), then the script. */
export function pdfPages(doc: ScriptDocument, options: PdfOptions = {}): PdfPage[] {
  const settings = options.settings ?? DEFAULT_SETTINGS;
  const elements = doc.blocks.filter((b): b is ScriptElement => !isComment(b));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const pagination = paginate(
    elements.map((e) => ({
      id: e.id,
      type: e.type,
      text: plainText(e.content),
      pageBreakBefore: e.pageBreakBefore,
      centered: e.centered,
      dual: e.dual,
    })),
    settings,
  );

  // Scene numbers: the writer's own where set, else the scene's place in the script.
  const sceneNumbers = new Map<string, string>();
  if (options.sceneNumbers) {
    let n = 0;
    for (const e of elements) {
      if (e.type !== 'sceneHeading') continue;
      n++;
      sceneNumbers.set(e.id, e.sceneNumber ?? String(n));
    }
  }

  const pages: PdfPage[] = [];
  const titlePage = options.titlePage ? titlePageTexts(doc.titlePage) : [];
  if (titlePage.length) pages.push({ texts: titlePage });

  pagination.pages.forEach((page, index) => {
    const texts: PdfText[] = [];
    // "2." at the top right, half an inch down; none on the first page.
    if (index > 0) {
      const label = `${index + 1}.`;
      texts.push({
        x: LEFT + (COLUMNS - label.length) * COLUMN,
        top: PAGE.numberTopIn * POINTS_PER_INCH,
        text: label,
        style: 0,
      });
    }
    const rows = page.lines.map((line, row) => ({ row, line }));
    // Dual dialogue: the right-hand speech, printed beside the left one at the same rows.
    for (const { row, line } of [...rows, ...(page.beside ?? [])]) {
      if (line.kind === 'blank') continue;
      const top = TOP + row * LINE;
      if (line.kind !== 'text') {
        place(texts, [{ text: line.text }], line.column, top);
        continue;
      }
      const element = byId.get(line.elementId);
      const runs = element ? slice(element.content, line.start, line.end) : [{ text: line.text }];
      // A cue's automatic " (CONT'D)" is printed after its own text.
      const printed = runs.reduce((n, r) => n + r.text.length, 0);
      if (line.text.length > printed) runs.push({ text: line.text.slice(printed) });
      place(texts, runs, line.column, top);

      const number = sceneNumbers.get(line.elementId);
      if (number && line.start === 0) {
        // Left: ending a quarter inch before the text; right: a quarter inch after its column 60.
        texts.push({ x: LEFT - (number.length + 3) * COLUMN, top, text: number, style: 0 });
        texts.push({ x: LEFT + (COLUMNS + 3) * COLUMN, top, text: number, style: 0 });
      }
    }
    pages.push({ texts });
  });
  return pages;
}

const field = (fields: readonly TitlePageField[], ...keys: string[]) =>
  fields
    .filter((f) => keys.includes(f.key.trim().toLowerCase()))
    .flatMap((f) => f.lines.map((line) => line.trim()));

/**
 * The title page, as Final Draft and Fountain apps lay it out: title, credit, author and source
 * centred a third of the way down; contact at the bottom left; draft date and notes at the
 * bottom right.
 */
function titlePageTexts(fields: readonly TitlePageField[]): PdfText[] {
  const texts: PdfText[] = [];
  const centred = (lines: readonly string[], from: number) => {
    lines.forEach((line, i) => {
      const runs = parseInline(line);
      const length = runs.reduce((n, r) => n + r.text.length, 0);
      place(texts, runs, Math.max(0, Math.floor((COLUMNS - length) / 2)), TOP + (from + i) * LINE);
    });
    return from + lines.length;
  };
  let line = 18;
  const blocks = [
    field(fields, 'title'),
    field(fields, 'credit'),
    field(fields, 'author', 'authors'),
    field(fields, 'source'),
  ].filter((lines) => lines.length);
  for (const lines of blocks) line = centred(lines, line) + 1;

  const bottom = (lines: readonly string[], right: boolean) => {
    lines.forEach((text, i) => {
      const runs = parseInline(text);
      const length = runs.reduce((n, r) => n + r.text.length, 0);
      const top = TOP + (LINES_PER_PAGE - lines.length + i) * LINE;
      place(texts, runs, right ? COLUMNS - length : 0, top);
    });
  };
  bottom(field(fields, 'contact', 'copyright'), false);
  bottom([...field(fields, 'draft date'), ...field(fields, 'notes')], true);
  return texts;
}

/** A font in its four styles, with its name in the PDF. */
export interface PdfFonts {
  name: string;
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
  boldItalic: Uint8Array;
}

/** Does the text have characters none of these fonts can draw? */
export function lacksCharacters(pages: readonly PdfPage[], fonts: readonly PdfFonts[]): boolean {
  const glyphs = fonts.map((font) => readTrueType(font.regular).glyphs);
  return pages.some((page) =>
    page.texts.some((t) => [...t.text].some((c) => !glyphs.some((g) => g.has(c.codePointAt(0)!)))),
  );
}

export interface PdfMetadata {
  title?: string;
  author?: string;
  /** Fixed for tests; now by default. */
  date?: Date;
}

/**
 * Writes the pages as a PDF with the fonts it uses embedded. Each character is drawn in the
 * first font that has it; all of them are 10 characters to the inch, so the grid holds.
 */
export async function writePdf(
  pages: readonly PdfPage[],
  fonts: readonly [PdfFonts, ...PdfFonts[]],
  metadata: PdfMetadata = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const date = metadata.date ?? new Date();
  if (metadata.title) pdf.setTitle(metadata.title);
  if (metadata.author) pdf.setAuthor(metadata.author);
  pdf.setCreator('Takes');
  pdf.setProducer('Takes');
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);

  const embedded = fonts.map((family, f) =>
    [
      { bytes: family.regular, name: family.name },
      { bytes: family.bold, name: `${family.name}-Bold` },
      { bytes: family.italic, name: `${family.name}-Italic` },
      { bytes: family.boldItalic, name: `${family.name}-BoldItalic` },
    ].map(({ bytes, name }, i) => new EmbeddedFont(readTrueType(bytes), name, f * 4 + i)),
  );
  // The baseline sits where a browser puts it in a 12 pt line, so the PDF matches the screen.
  const metrics = embedded[0]![0]!.font;
  const ascent = metrics.ascent / metrics.unitsPerEm;
  const descent = -metrics.descent / metrics.unitsPerEm;
  const baseline = (LINE - (ascent + descent) * FONT_SIZE) / 2 + ascent * FONT_SIZE;

  for (const texts of pages.map((p) => p.texts)) {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    const used = new Set<EmbeddedFont>();
    for (const t of texts) {
      const y = PAGE_HEIGHT - t.top - baseline;
      const choices = embedded.map((family) => family[t.style]!);
      for (const piece of byFont(t.text, choices)) {
        used.add(piece.font);
        page.pushOperators(
          beginText(),
          setFontAndSize(piece.font.resource, FONT_SIZE),
          moveText(t.x + piece.start * COLUMN, y),
          showText(piece.font.encode(piece.text)),
          endText(),
        );
      }
      if (t.underline) underline(page, t, y);
    }
    for (const font of used) {
      page.node.setFontDictionary(PDFName.of(font.resource), font.ref(pdf));
    }
  }
  for (const font of embedded.flat()) font.finish(pdf);
  return pdf.save({ useObjectStreams: false });
}

/**
 * The text in pieces of one font each: the first of `fonts` that has the character, or the first
 * font's missing glyph. A space stays with the word before it, so phrases stay in one piece.
 */
function byFont(
  text: string,
  fonts: readonly EmbeddedFont[],
): Array<{ font: EmbeddedFont; start: number; text: string }> {
  const pieces: Array<{ font: EmbeddedFont; start: number; text: string }> = [];
  let at = 0;
  for (const char of text) {
    const last = pieces.at(-1);
    const font =
      char === ' ' && last?.font.has(char)
        ? last.font
        : (fonts.find((f) => f.has(char)) ?? fonts[0]!);
    if (last?.font === font) last.text += char;
    else pieces.push({ font, start: at, text: char });
    at += char.length;
  }
  return pieces;
}

function underline(page: PDFPage, text: PdfText, baseline: number): void {
  const y = baseline - 1.5;
  page.drawLine({
    start: { x: text.x, y },
    end: { x: text.x + text.text.length * COLUMN, y },
    thickness: 0.6,
  });
}

/**
 * One TrueType font, embedded whole as a CID font (Identity-H): any character the font has can
 * be printed, and a ToUnicode map lets readers copy and search the text.
 */
class EmbeddedFont {
  private readonly used = new Map<number, number>();
  private fontRef: PDFRef | null = null;
  readonly font: TrueTypeFont;
  private readonly name: string;
  /** Its name in a page's resources: F1, F2 and so on. */
  readonly resource: string;

  constructor(font: TrueTypeFont, name: string, index: number) {
    this.font = font;
    this.name = name;
    this.resource = `F${index + 1}`;
  }

  has(char: string): boolean {
    return this.font.glyphs.has(char.codePointAt(0)!);
  }

  /** The text as glyph numbers; characters the font lacks print as its missing glyph. */
  encode(text: string): PDFHexString {
    let hex = '';
    for (const char of text) {
      const code = char.codePointAt(0)!;
      const glyph = this.font.glyphs.get(code) ?? 0;
      if (glyph) this.used.set(glyph, code);
      hex += glyph.toString(16).padStart(4, '0');
    }
    return PDFHexString.of(hex);
  }

  ref(pdf: PDFDocument): PDFRef {
    this.fontRef ??= pdf.context.nextRef();
    return this.fontRef;
  }

  /** Writes the font's objects, once every page has used it. */
  finish(pdf: PDFDocument): void {
    if (!this.fontRef) return;
    const { context } = pdf;
    const f = this.font;
    const scale = (units: number) => Math.round((units * 1000) / f.unitsPerEm);
    const file = context.flateStream(f.bytes, { Length1: f.bytes.length });
    // Fixed pitch (1), not symbolic (32), italic (64).
    const flags = (f.fixedPitch ? 1 : 0) | 32 | (f.italicAngle !== 0 ? 64 : 0);
    const descriptor = context.obj({
      Type: 'FontDescriptor',
      FontName: this.name,
      Flags: flags,
      FontBBox: f.bbox.map(scale),
      ItalicAngle: f.italicAngle,
      Ascent: scale(f.ascent),
      Descent: scale(f.descent),
      CapHeight: scale(f.capHeight),
      StemV: 80,
      FontFile2: context.register(file),
    });
    const widths: (number | number[])[] = [];
    const glyphs = [...this.used.keys()].sort((a, b) => a - b);
    for (const glyph of glyphs) widths.push(glyph, [scale(f.advance(glyph))]);
    const cid = context.obj({
      Type: 'Font',
      Subtype: 'CIDFontType2',
      BaseFont: this.name,
      CIDSystemInfo: {
        Registry: PDFString.of('Adobe'),
        Ordering: PDFString.of('Identity'),
        Supplement: 0,
      },
      FontDescriptor: context.register(descriptor),
      DW: scale(f.advance(0)),
      W: widths,
      CIDToGIDMap: 'Identity',
    });
    const toUnicode = context.flateStream(this.toUnicode(glyphs));
    context.assign(
      this.fontRef,
      context.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: this.name,
        Encoding: 'Identity-H',
        DescendantFonts: [context.register(cid)],
        ToUnicode: context.register(toUnicode),
      }),
    );
  }

  private toUnicode(glyphs: readonly number[]): string {
    const hex = (n: number) => n.toString(16).padStart(4, '0');
    // UTF-16: two units for a character beyond the Basic Multilingual Plane.
    const utf16 = (code: number) => {
      const s = String.fromCodePoint(code);
      return Array.from({ length: s.length }, (_, i) => hex(s.charCodeAt(i))).join('');
    };
    const lines: string[] = [];
    for (let i = 0; i < glyphs.length; i += 100) {
      const chunk = glyphs.slice(i, i + 100);
      lines.push(`${chunk.length} beginbfchar`);
      for (const g of chunk) lines.push(`<${hex(g)}> <${utf16(this.used.get(g)!)}>`);
      lines.push('endbfchar');
    }
    return [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange',
      ...lines,
      'endcmap',
      'CMapName currentdict /CMap defineresource pop',
      'end',
      'end',
    ].join('\n');
  }
}
