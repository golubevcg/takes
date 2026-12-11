/**
 * Just enough of a TrueType font to embed it in a PDF: which glyph draws each character, how
 * wide glyphs are, and the metrics a PDF font descriptor asks for. No UI code.
 */

export interface TrueTypeFont {
  bytes: Uint8Array;
  unitsPerEm: number;
  /** Glyph for each character (code point); 0 is the missing glyph. */
  glyphs: Map<number, number>;
  /** Advance width of a glyph, in font units. */
  advance(glyph: number): number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  /** Degrees, negative when slanting right. */
  italicAngle: number;
  fixedPitch: boolean;
}

export function readTrueType(bytes: Uint8Array): TrueTypeFont {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  const count = data.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    tables.set(tag, data.getUint32(at + 8));
  }
  const table = (tag: string) => {
    const at = tables.get(tag);
    if (at === undefined) throw new Error(`The font has no ${tag} table.`);
    return at;
  };

  const head = table('head');
  const unitsPerEm = data.getUint16(head + 18);
  const bbox: [number, number, number, number] = [
    data.getInt16(head + 36),
    data.getInt16(head + 38),
    data.getInt16(head + 40),
    data.getInt16(head + 42),
  ];

  const hhea = table('hhea');
  const ascent = data.getInt16(hhea + 4);
  const descent = data.getInt16(hhea + 6);
  const metricCount = data.getUint16(hhea + 34);

  const hmtx = table('hmtx');
  const advance = (glyph: number) => data.getUint16(hmtx + 4 * Math.min(glyph, metricCount - 1));

  const post = table('post');
  const italicAngle = data.getInt32(post + 4) / 65536;
  const fixedPitch = data.getUint32(post + 12) !== 0;

  const os2 = tables.get('OS/2');
  const capHeight =
    os2 !== undefined && data.getUint16(os2) >= 2 ? data.getInt16(os2 + 88) : ascent;

  return {
    bytes,
    unitsPerEm,
    glyphs: readCmap(data, table('cmap')),
    advance,
    ascent,
    descent,
    capHeight,
    bbox,
    italicAngle,
    fixedPitch,
  };
}

/** The Unicode character map: format 12 (all planes) if there is one, else format 4. */
function readCmap(data: DataView, cmap: number): Map<number, number> {
  const count = data.getUint16(cmap + 2);
  let best: { offset: number; format: number } | null = null;
  for (let i = 0; i < count; i++) {
    const at = cmap + 4 + i * 8;
    const platform = data.getUint16(at);
    const encoding = data.getUint16(at + 2);
    const offset = cmap + data.getUint32(at + 4);
    const format = data.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode || (format !== 4 && format !== 12)) continue;
    if (!best || (format === 12 && best.format !== 12)) best = { offset, format };
  }
  if (!best) throw new Error('The font has no Unicode character map.');
  return best.format === 12 ? readFormat12(data, best.offset) : readFormat4(data, best.offset);
}

function readFormat4(data: DataView, at: number): Map<number, number> {
  const glyphs = new Map<number, number>();
  const segments = data.getUint16(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const ranges = deltas + segments * 2;
  for (let s = 0; s < segments; s++) {
    const end = data.getUint16(ends + s * 2);
    const start = data.getUint16(starts + s * 2);
    const delta = data.getInt16(deltas + s * 2);
    const rangeAt = ranges + s * 2;
    const range = data.getUint16(rangeAt);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph: number;
      if (range === 0) {
        glyph = (c + delta) & 0xffff;
      } else {
        glyph = data.getUint16(rangeAt + range + (c - start) * 2);
        if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
      }
      if (glyph !== 0) glyphs.set(c, glyph);
    }
  }
  return glyphs;
}

function readFormat12(data: DataView, at: number): Map<number, number> {
  const glyphs = new Map<number, number>();
  const groups = data.getUint32(at + 12);
  for (let g = 0; g < groups; g++) {
    const group = at + 16 + g * 12;
    const start = data.getUint32(group);
    const end = data.getUint32(group + 4);
    const first = data.getUint32(group + 8);
    for (let c = start; c <= end; c++) glyphs.set(c, first + c - start);
  }
  return glyphs;
}
