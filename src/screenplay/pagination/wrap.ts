/**
 * Word wrapping by character count. Courier 12 pt is 10 characters per inch, so a
 * width in characters is exact: no browser layout is involved, and the editor, the
 * page count and the PDF all wrap the same way.
 */

/** One printed line: `text.slice(start, end)`. */
export interface Line {
  start: number;
  end: number;
}

const BREAK_AFTER = new Set(['-', '–', '—']);

/**
 * Wraps text to `width` characters. '\n' is a hard line break. Lines break at
 * spaces (the spaces are not printed) or after a hyphen or dash; a word longer
 * than the width is cut. An empty text is one empty line.
 */
export function wrapText(text: string, width: number): Line[] {
  const lines: Line[] = [];
  let paragraphStart = 0;
  for (;;) {
    const newline = text.indexOf('\n', paragraphStart);
    const paragraphEnd = newline < 0 ? text.length : newline;
    wrapParagraph(text, paragraphStart, paragraphEnd, Math.max(1, width), lines);
    if (newline < 0) break;
    paragraphStart = newline + 1;
  }
  return lines;
}

function wrapParagraph(text: string, from: number, to: number, width: number, out: Line[]) {
  let start = from;
  for (;;) {
    if (to - start <= width) {
      out.push({ start, end: trimEndSpaces(text, start, to) });
      return;
    }
    // Find the last break opportunity that keeps the line within `width`:
    // the line is text[start, i) and i <= start + width.
    let end = -1;
    let next = -1;
    const limit = start + width;
    for (let i = limit; i > start; i--) {
      if (text[i] === ' ' && text[i - 1] !== ' ') {
        // Break at a space run: the spaces are not printed.
        end = i;
        next = skipSpaces(text, i, to);
        break;
      }
      if (BREAK_AFTER.has(text[i - 1]!) && i - 1 > start && text[i] !== ' ') {
        end = i;
        next = i;
        break;
      }
    }
    if (end < 0) {
      // No opportunity: cut the word.
      end = limit;
      next = limit;
    }
    out.push({ start, end });
    if (next >= to) return; // only spaces were left
    start = next;
  }
}

function trimEndSpaces(text: string, start: number, end: number): number {
  while (end > start && text[end - 1] === ' ') end--;
  return end;
}

function skipSpaces(text: string, i: number, to: number): number {
  while (i < to && text[i] === ' ') i++;
  return i;
}

const SENTENCE_END = /[.?!…]/;
const CLOSERS = new Set(['"', "'", ')', ']', '”', '’']);

/**
 * Offsets where a new sentence starts, for splitting dialogue and action across
 * pages: after . ? ! or … (and any closing quotes or brackets) followed by spaces,
 * and after a hard line break.
 */
export function sentenceStarts(text: string): number[] {
  const starts: number[] = [];
  for (let i = 1; i < text.length; i++) {
    if (text[i - 1] === '\n') {
      starts.push(i);
      continue;
    }
    if (text[i] !== ' ' || text[i - 1] === ' ') continue;
    let j = i - 1;
    while (j > 0 && CLOSERS.has(text[j]!)) j--;
    if (!SENTENCE_END.test(text[j]!)) continue;
    const next = skipSpaces(text, i, text.length);
    if (next < text.length && text[next] !== '\n') starts.push(next);
  }
  return starts;
}
