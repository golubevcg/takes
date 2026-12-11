import { describe, expect, it } from 'vitest';
import { noteHasText, noteToMarkdown, type NoteBlock } from './model';

const b = (type: NoteBlock['type'], text: string, indent?: number): NoteBlock => ({
  id: text,
  type,
  content: [{ text }],
  ...(indent ? { indent } : {}),
});

describe('noteToMarkdown', () => {
  it('writes headings, paragraphs and nested lists', () => {
    const md = noteToMarkdown({
      blocks: [
        b('heading', 'Maya'),
        b('paragraph', 'Lifeboat cox.'),
        b('bullet', 'Swims'),
        b('bullet', 'In winter', 1),
        b('numbered', 'One'),
        b('numbered', 'Two'),
        b('subheading', 'Dev'),
        b('numbered', 'Again one'),
      ],
    });
    expect(md).toBe(
      [
        '# Maya',
        '',
        'Lifeboat cox.',
        '',
        '- Swims',
        '   - In winter',
        '1. One',
        '2. Two',
        '',
        '## Dev',
        '',
        '1. Again one',
        '',
      ].join('\n'),
    );
  });

  it('keeps bold and italic, and escapes Markdown characters', () => {
    const md = noteToMarkdown({
      blocks: [
        {
          id: 'x',
          type: 'paragraph',
          content: [{ text: 'A ' }, { text: 'bold', bold: true }, { text: ' *star*' }],
        },
      ],
    });
    expect(md).toBe(String.raw`A **bold** \*star\*` + '\n');
  });

  it('tells an empty note from one with text', () => {
    expect(noteHasText({ blocks: [{ id: 'a', type: 'paragraph', content: [] }] })).toBe(false);
    expect(noteHasText({ blocks: [b('paragraph', 'x')] })).toBe(true);
  });
});
