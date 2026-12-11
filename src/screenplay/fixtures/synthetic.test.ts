import { describe, expect, it } from 'vitest';
import { parseFountain } from '../fountain/parse';
import { writeFountain } from '../fountain/write';
import { isComment, plainText, type ScriptDocument } from '../model';
import { paginate } from '../pagination/paginate';
import { syntheticScript } from './synthetic';

function elements(doc: ScriptDocument) {
  return doc.blocks.flatMap((b) =>
    isComment(b)
      ? []
      : [
          {
            id: b.id,
            type: b.type,
            text: plainText(b.content),
            pageBreakBefore: b.pageBreakBefore,
            centered: b.centered,
          },
        ],
  );
}

function withoutIds(doc: ScriptDocument) {
  return {
    titlePage: doc.titlePage,
    blocks: doc.blocks.map(({ id: _id, ...rest }) => rest),
  };
}

describe('synthetic 100-page script', () => {
  const source = syntheticScript();
  const doc = parseFountain(source);

  it('is about 100 pages', () => {
    const pages = paginate(elements(doc)).pages.length;
    expect(pages).toBeGreaterThanOrEqual(95);
    expect(pages).toBeLessThanOrEqual(105);
  });

  it('keeps every page within 54 lines and every rule', () => {
    const { pages } = paginate(elements(doc));
    const types = new Map(elements(doc).map((e) => [e.id, e.type]));
    pages.forEach((page, n) => {
      expect(page.lines.length, `page ${n + 1}`).toBeLessThanOrEqual(54);
      const printed = page.lines.filter((l) => l.kind !== 'blank');
      const last = printed[printed.length - 1];
      if (last && last.kind === 'text') {
        // Never a scene heading or a lone cue at the bottom.
        expect(types.get(last.elementId), `page ${n + 1}`).not.toBe('sceneHeading');
        expect(types.get(last.elementId), `page ${n + 1}`).not.toBe('character');
        expect(types.get(last.elementId), `page ${n + 1}`).not.toBe('parenthetical');
      }
      // Pages start with text, never a blank line.
      expect(page.lines[0]?.kind, `page ${n + 1}`).not.toBe('blank');
    });
  });

  it('splits some speeches with (MORE) and CONT’D', () => {
    const { pages } = paginate(elements(doc));
    const more = pages.filter((p) => p.lines.some((l) => l.kind === 'more')).length;
    expect(more).toBeGreaterThan(0);
  });

  it('round-trips through Fountain', () => {
    const again = parseFountain(writeFountain(doc));
    expect(withoutIds(again)).toEqual(withoutIds(doc));
    expect(writeFountain(again)).toBe(writeFountain(doc));
  });

  it('paginates fast enough to run on every keystroke', () => {
    const els = elements(doc);
    paginate(els); // warm the wrap cache, as the editor does
    const runs = 20;
    const start = performance.now();
    for (let i = 0; i < runs; i++) paginate(els);
    const perRun = (performance.now() - start) / runs;
    expect(perRun).toBeLessThan(15);
  });
});
