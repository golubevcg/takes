/**
 * Fountain inline emphasis: *italic*, **bold**, ***bold italic***, _underline_,
 * with backslash escapes. Converts between marked-up text and styled runs.
 */
import { normalizeRuns, type TextRun } from '../model';

interface Style {
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/** Parses emphasis markers into runs. Unmatched markers stay as text. */
export function parseInline(source: string): TextRun[] {
  // Tokenise into text and marker tokens, honouring escapes.
  type Token = { kind: 'text'; text: string } | { kind: 'marker'; marker: string };
  const tokens: Token[] = [];
  let text = '';
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (ch === '\\' && i + 1 < source.length && '*_\\'.includes(source[i + 1]!)) {
      text += source[i + 1];
      i++;
      continue;
    }
    if (ch === '*') {
      let n = 1;
      while (source[i + n] === '*' && n < 3) n++;
      if (text) tokens.push({ kind: 'text', text });
      text = '';
      tokens.push({ kind: 'marker', marker: '*'.repeat(n) });
      i += n - 1;
      continue;
    }
    if (ch === '_') {
      if (text) tokens.push({ kind: 'text', text });
      text = '';
      tokens.push({ kind: 'marker', marker: '_' });
      continue;
    }
    text += ch;
  }
  if (text) tokens.push({ kind: 'text', text });

  // Pair markers: a marker opens if a matching one follows on the same line.
  const matched = new Set<number>();
  const pairs = new Map<number, number>();
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.kind !== 'marker' || matched.has(i)) continue;
    for (let j = i + 1; j < tokens.length; j++) {
      const u = tokens[j]!;
      if (u.kind === 'text' && u.text.includes('\n')) break;
      if (u.kind === 'marker' && u.marker === t.marker && !matched.has(j)) {
        // Emphasis may not start or end with a space.
        const inner = tokens[i + 1];
        const last = tokens[j - 1];
        if (
          j > i + 1 &&
          !(inner?.kind === 'text' && /^\s/.test(inner.text)) &&
          !(last?.kind === 'text' && /\s$/.test(last.text))
        ) {
          matched.add(i).add(j);
          pairs.set(i, j);
        }
        break;
      }
    }
  }

  const runs: TextRun[] = [];
  const style: Style = { bold: false, italic: false, underline: false };
  const toggle = (marker: string) => {
    if (marker === '_') style.underline = !style.underline;
    if (marker === '*' || marker === '***') style.italic = !style.italic;
    if (marker === '**' || marker === '***') style.bold = !style.bold;
  };
  tokens.forEach((t, i) => {
    if (t.kind === 'marker') {
      if (matched.has(i)) toggle(t.marker);
      else runs.push({ text: t.marker, ...activeStyle(style) });
    } else {
      runs.push({ text: t.text, ...activeStyle(style) });
    }
  });
  return normalizeRuns(runs);
}

function activeStyle(style: Style): Omit<TextRun, 'text'> {
  const out: Omit<TextRun, 'text'> = {};
  if (style.bold) out.bold = true;
  if (style.italic) out.italic = true;
  if (style.underline) out.underline = true;
  return out;
}

/** Writes runs as Fountain text with emphasis markers, escaping literal * and _. */
export function writeInline(runs: readonly TextRun[]): string {
  let out = '';
  for (const run of normalizeRuns(runs)) {
    // Emphasis cannot span lines in Fountain: style each line separately.
    const parts = run.text.split('\n');
    out += parts
      .map((part) => {
        const escaped = part.replace(/([\\*_])/g, '\\$1');
        if (!part.trim()) return escaped;
        const lead = escaped.match(/^\s*/)![0];
        const trail = escaped.match(/\s*$/)![0];
        const core = escaped.slice(lead.length, escaped.length - trail.length);
        let marked = core;
        if (run.bold && run.italic) marked = `***${marked}***`;
        else if (run.bold) marked = `**${marked}**`;
        else if (run.italic) marked = `*${marked}*`;
        if (run.underline) marked = `_${marked}_`;
        return lead + marked + trail;
      })
      .join('\n');
  }
  return out;
}
