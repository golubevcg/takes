/**
 * Final Draft (.fdx) export: the printed script, paragraph by paragraph, with its styles,
 * page breaks, centring, the writer's scene numbers and dual dialogue. A scene's title and
 * summary go into Final Draft's scene properties. Other non-printing content (notes, sections,
 * cards, boneyard) has no place in Final Draft's script and is left out.
 */
import { parseInline } from '../fountain/inline';
import { LINES_PER_PAGE } from '../pagination/layout';
import {
  isComment,
  type ScriptBlock,
  type ScriptDocument,
  type ScriptElement,
  type TextRun,
  type TitlePageField,
} from '../model';
import { escapeXml } from './xml';

const TYPES: Record<ScriptElement['type'], string> = {
  sceneHeading: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  parenthetical: 'Parenthetical',
  dialogue: 'Dialogue',
  transition: 'Transition',
  shot: 'Shot',
  general: 'General',
};

function attrs(values: Record<string, string | undefined>): string {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}="${escapeXml(value!)}"`)
    .join('');
}

function textXml(runs: readonly TextRun[], indent: string): string[] {
  if (!runs.length) return [`${indent}<Text></Text>`];
  return runs.map((run) => {
    const styles = [run.bold && 'Bold', run.italic && 'Italic', run.underline && 'Underline'];
    const style = styles.filter(Boolean).join('+') || undefined;
    return `${indent}<Text${attrs({ Style: style })}>${escapeXml(run.text)}</Text>`;
  });
}

function paragraph(element: ScriptElement, indent: string, summary: string | undefined): string[] {
  const head = attrs({
    Type: TYPES[element.type],
    Number: element.type === 'sceneHeading' ? element.sceneNumber : undefined,
    Alignment: element.centered ? 'Center' : undefined,
    StartsNewPage: element.pageBreakBefore ? 'Yes' : undefined,
  });
  const lines = [`${indent}<Paragraph${head}>`];
  if (element.type === 'sceneHeading' && (element.title || summary)) {
    const props = `${indent}  <SceneProperties${attrs({ Title: element.title ?? '' })}`;
    if (!summary) lines.push(`${props}/>`);
    else {
      lines.push(`${props}>`, `${indent}    <Summary>`);
      for (const line of summary.split('\n')) {
        lines.push(`${indent}      <Paragraph>`, ...textXml([{ text: line }], `${indent}        `));
        lines.push(`${indent}      </Paragraph>`);
      }
      lines.push(`${indent}    </Summary>`, `${indent}  </SceneProperties>`);
    }
  }
  lines.push(...textXml(element.content, `${indent}  `), `${indent}</Paragraph>`);
  return lines;
}

const isSpeechItem = (block: ScriptBlock | undefined): block is ScriptElement =>
  !!block && !isComment(block) && (block.type === 'parenthetical' || block.type === 'dialogue');

/**
 * A cue and the parentheticals and dialogue after it, as the pagination engine reads a speech
 * (passing over notes), and the index after it.
 */
function speechAt(
  blocks: readonly ScriptBlock[],
  i: number,
): { elements: ScriptElement[]; end: number } | null {
  const cue = blocks[i];
  if (!cue || isComment(cue) || cue.type !== 'character') return null;
  const elements = [cue];
  let end = i + 1;
  for (let j = i + 1; j < blocks.length; j++) {
    const block = blocks[j]!;
    if (isComment(block)) continue;
    if (!isSpeechItem(block) || block.pageBreakBefore) break;
    elements.push(block);
    end = j + 1;
  }
  return elements.length > 1 ? { elements, end } : null;
}

function contentXml(blocks: readonly ScriptBlock[]): string[] {
  const out: string[] = [];
  /** Where the last speech written starts in `out`, while nothing else has followed it. */
  let lastSpeech: { at: number; elements: ScriptElement[] } | null = null;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    // Notes and other comments are left out, and don't come between speeches.
    if (isComment(block)) continue;
    const found = speechAt(blocks, i);
    if (found) {
      const speech = found.elements;
      const cue = speech[0]!;
      if (cue.dual && lastSpeech && !cue.pageBreakBefore) {
        // Final Draft's dual dialogue: both speeches inside one paragraph.
        out.length = lastSpeech.at;
        out.push('    <Paragraph>', '      <DualDialogue>');
        for (const element of [...lastSpeech.elements, ...speech]) {
          out.push(...paragraph(element, '        ', undefined));
        }
        out.push('      </DualDialogue>', '    </Paragraph>');
        lastSpeech = null;
      } else {
        lastSpeech = { at: out.length, elements: speech };
        for (const element of speech) out.push(...paragraph(element, '    ', undefined));
      }
      i = found.end - 1;
      continue;
    }
    lastSpeech = null;
    // A synopsis right after a heading is the scene's summary.
    const next = blocks[i + 1];
    const summary =
      block.type === 'sceneHeading' && next && isComment(next) && next.kind === 'synopsis'
        ? next.text
        : undefined;
    out.push(...paragraph(block, '    ', summary));
  }
  return out;
}

/** A title page field's lines, with their emphasis (`_**LOW TIDE**_`) as styles. */
const field = (fields: readonly TitlePageField[], ...keys: string[]): TextRun[][] =>
  fields
    .filter((f) => keys.includes(f.key.trim().toLowerCase()))
    .flatMap((f) => f.lines.map((line) => parseInline(line.trim())))
    .filter((runs) => runs.length > 0);

/**
 * The title page as Final Draft lays one out: title, credit, author and source centred a third
 * of the way down; draft date and notes on the right and contact on the left, at the bottom.
 */
function titlePageXml(fields: readonly TitlePageField[]): string[] {
  const rows: Array<{ runs: TextRun[]; align: string }> = [];
  const blank = () => rows.push({ runs: [], align: 'Left' });
  while (rows.length < 18) blank();
  const middle = [
    field(fields, 'title'),
    field(fields, 'credit'),
    field(fields, 'author', 'authors'),
    field(fields, 'source'),
  ].filter((lines) => lines.length);
  middle.forEach((lines, i) => {
    if (i > 0) blank();
    for (const runs of lines) rows.push({ runs, align: 'Center' });
  });
  const right = [...field(fields, 'draft date'), ...field(fields, 'notes')];
  const left = field(fields, 'contact', 'copyright');
  const bottom = right.length + (right.length && left.length ? 1 : 0) + left.length;
  while (rows.length < LINES_PER_PAGE - bottom) blank();
  for (const runs of right) rows.push({ runs, align: 'Right' });
  if (right.length && left.length) blank();
  for (const runs of left) rows.push({ runs, align: 'Left' });

  const out = ['  <TitlePage>', '    <Content>'];
  for (const row of rows) {
    out.push(`      <Paragraph${attrs({ Alignment: row.align, Type: 'Action' })}>`);
    out.push(...textXml(row.runs, '        '));
    out.push('      </Paragraph>');
  }
  out.push('    </Content>', '  </TitlePage>');
  return out;
}

export function writeFdx(doc: ScriptDocument): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="5">',
    '  <Content>',
    ...contentXml(doc.blocks),
    '  </Content>',
    ...(doc.titlePage.length ? titlePageXml(doc.titlePage) : []),
    '</FinalDraft>',
  ];
  return `${lines.join('\n')}\n`;
}
