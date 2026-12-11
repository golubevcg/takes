import { describe, expect, it } from 'vitest';
import { syntheticScript } from '../fixtures/synthetic';
import { parseFountain } from '../fountain/parse';
import { isComment, type ScriptBlock, type ScriptDocument } from '../model';
import { parseFdx } from './parse';
import { writeFdx } from './write';
import { childElements, escapeXml, parseXml, textOf } from './xml';

describe('XML', () => {
  it('reads elements, attributes, text, entities and CDATA, skipping the rest', () => {
    const root = parseXml(
      '\uFEFF<?xml version="1.0"?>\n<!DOCTYPE a [<!ENTITY x "y">]>\n<!-- hi -->\n' +
        `<a one="1" two='&lt;2&gt;'><b>Tom &amp; Jerry &#233;&#x2014;</b><c/><![CDATA[<raw>]]></a>`,
    );
    expect(root.name).toBe('a');
    expect(root.attrs).toEqual({ one: '1', two: '<2>' });
    expect(childElements(root).map((e) => e.name)).toEqual(['b', 'c']);
    expect(textOf(root)).toBe('Tom & Jerry é—<raw>');
  });

  it('refuses malformed XML', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/line 1/);
    expect(() => parseXml('<a>')).toThrow(/never closed/);
    expect(() => parseXml('just text')).toThrow();
  });

  it('escapes text and attribute values', () => {
    expect(escapeXml('a & b < c > "d"\u0001')).toBe('a &amp; b &lt; c &gt; &quot;d&quot;');
  });
});

const FDX = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
  <Content>
    <Paragraph Number="7A" Type="Scene Heading">
      <SceneProperties Length="1/8" Page="1" Title="Night dive">
        <Summary>
          <Paragraph><Text>Maya goes under.</Text></Paragraph>
        </Summary>
      </SceneProperties>
      <Text>ext. harbour - night</Text>
    </Paragraph>
    <Paragraph Type="Action">
      <Text>She </Text>
      <Text Style="Bold+Underline">runs</Text>
      <Text> to the water.  </Text>
    </Paragraph>
    <Paragraph Type="Action"><Text></Text></Paragraph>
    <Paragraph Alignment="Center" Type="Action"><Text>THE END?</Text></Paragraph>
    <Paragraph>
      <DualDialogue>
        <Paragraph Type="Character"><Text>MAYA</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Now!</Text></Paragraph>
        <Paragraph Type="Character"><Text>Dev</Text></Paragraph>
        <Paragraph Type="Parenthetical"><Text>(at once)</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Now!</Text></Paragraph>
      </DualDialogue>
    </Paragraph>
    <Paragraph Type="Transition"><Text>CUT TO:</Text></Paragraph>
    <Paragraph StartsNewPage="Yes" Type="New Act"><Text>ACT TWO</Text></Paragraph>
    <Paragraph Type="Outline 1"><Text>The return</Text></Paragraph>
  </Content>
  <TitlePage>
    <Content>
      <Paragraph Alignment="Center"><Text Style="Bold+Underline">LOW TIDE</Text></Paragraph>
      <Paragraph Alignment="Center"><Text></Text></Paragraph>
      <Paragraph Alignment="Center"><Text>Written by</Text></Paragraph>
      <Paragraph Alignment="Center"><Text>Sam Reyes</Text></Paragraph>
      <Paragraph Alignment="Center"><Text>Based on the novel</Text></Paragraph>
      <Paragraph Alignment="Right"><Text>Second draft, 3 May 2026</Text></Paragraph>
      <Paragraph Alignment="Left"><Text>sam@example.com</Text></Paragraph>
    </Content>
  </TitlePage>
</FinalDraft>
`;

/** Blocks without their ids, which are new on every import. */
const shape = (blocks: readonly ScriptBlock[]) => blocks.map(({ id: _id, ...rest }) => rest);

describe('Final Draft import', () => {
  it('reads paragraphs, styles, scene properties, dual dialogue and page breaks', () => {
    const doc = parseFdx(FDX);
    expect(shape(doc.blocks)).toEqual([
      {
        type: 'sceneHeading',
        content: [{ text: 'EXT. HARBOUR - NIGHT' }],
        sceneNumber: '7A',
        title: 'Night dive',
      },
      { type: 'comment', kind: 'synopsis', text: 'Maya goes under.' },
      {
        type: 'action',
        content: [
          { text: 'She ' },
          { text: 'runs', bold: true, underline: true },
          { text: ' to the water.' },
        ],
      },
      { type: 'action', content: [{ text: 'THE END?' }], centered: true },
      { type: 'character', content: [{ text: 'MAYA' }] },
      { type: 'dialogue', content: [{ text: 'Now!' }] },
      { type: 'character', content: [{ text: 'DEV' }], dual: true },
      { type: 'parenthetical', content: [{ text: '(at once)' }] },
      { type: 'dialogue', content: [{ text: 'Now!' }] },
      { type: 'transition', content: [{ text: 'CUT TO:' }] },
      { type: 'general', content: [{ text: 'ACT TWO' }], pageBreakBefore: true, centered: true },
      { type: 'comment', kind: 'section', text: 'The return', depth: 1 },
    ]);
  });

  it('reads the title page into its fields', () => {
    expect(parseFdx(FDX).titlePage).toEqual([
      { key: 'Title', lines: ['_**LOW TIDE**_'] },
      { key: 'Credit', lines: ['Written by'] },
      { key: 'Author', lines: ['Sam Reyes'] },
      { key: 'Source', lines: ['Based on the novel'] },
      { key: 'Draft date', lines: ['Second draft, 3 May 2026'] },
      { key: 'Contact', lines: ['sam@example.com'] },
    ]);
  });

  it('says when a file is not Final Draft', () => {
    expect(() => parseFdx('INT. HOUSE - DAY')).toThrow(/isn't a Final Draft file/);
    expect(() => parseFdx('<html></html>')).toThrow(/isn't a Final Draft file/);
  });
});

describe('Final Draft export', () => {
  /** What a Final Draft file keeps: the printed script, and scene titles and summaries. */
  function kept(doc: ScriptDocument) {
    return shape(
      doc.blocks.filter((block, i) => {
        if (!isComment(block)) return true;
        const before = doc.blocks[i - 1];
        return (
          block.kind === 'synopsis' &&
          !!before &&
          !isComment(before) &&
          before.type === 'sceneHeading'
        );
      }),
    );
  }

  it('reads back as the same script', () => {
    const doc = parseFountain(syntheticScript());
    const back = parseFdx(writeFdx(doc));
    expect(kept(back)).toEqual(kept(doc));
    expect(back.blocks.some((b) => !isComment(b) && b.dual)).toBe(true);
  });

  it('reads back the sample with its title page', () => {
    const doc = parseFdx(FDX);
    const back = parseFdx(writeFdx(doc));
    expect(kept(back)).toEqual(kept(doc));
    expect(back.titlePage).toEqual(doc.titlePage);
  });

  it('writes dual dialogue as one paragraph holding both speeches', () => {
    const doc = parseFountain('MAYA\nNow!\n\n[[a note]]\n\nDEV ^\nNow!\n');
    const xml = writeFdx(doc);
    const content = childElements(parseXml(xml), 'Content')[0]!;
    const paragraphs = childElements(content, 'Paragraph');
    expect(paragraphs).toHaveLength(1);
    const pair = childElements(paragraphs[0]!, 'DualDialogue')[0]!;
    expect(childElements(pair, 'Paragraph').map((p) => [p.attrs.Type, textOf(p).trim()])).toEqual([
      ['Character', 'MAYA'],
      ['Dialogue', 'Now!'],
      ['Character', 'DEV'],
      ['Dialogue', 'Now!'],
    ]);
  });

  it('escapes what XML needs escaped', () => {
    const doc = parseFountain('INT. "R&D" <LAB> - DAY\n');
    const xml = writeFdx(doc);
    expect(xml).toContain('<Text>INT. &quot;R&amp;D&quot; &lt;LAB&gt; - DAY</Text>');
    expect(parseFdx(xml).blocks[0]).toMatchObject({
      content: [{ text: 'INT. "R&D" <LAB> - DAY' }],
    });
  });
});
