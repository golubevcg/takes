/**
 * Development helpers. In `npm run dev` / `npm run app` a new script is the
 * synthetic "Low Tide" sample (?empty in the URL starts a blank one, ?sample a
 * fresh sample), and `window.__takes` lets end-to-end tests load scripts and read
 * the pagination. Production builds have neither.
 */
import { TextSelection } from 'prosemirror-state';
import type { ScriptEditorController } from '../editor/controller';
import { paginationKey } from '../editor/pagination';
import { syntheticScript } from '../screenplay/fixtures/synthetic';
import { parseFountain } from '../screenplay/fountain/parse';
import { writeFountain } from '../screenplay/fountain/write';
import type { ScriptDocument } from '../screenplay/model';

export const SAMPLE_NAME = 'Low Tide (sample).fountain';

/** What the URL asks for at launch, in development only. */
export function devStart(): 'empty' | 'sample' | null {
  if (!import.meta.env.DEV) return null;
  const params = new URLSearchParams(window.location.search);
  return params.has('empty') ? 'empty' : params.has('sample') ? 'sample' : null;
}

export function sampleDocument(): ScriptDocument {
  return parseFountain(syntheticScript());
}

export interface DevHook {
  controller: ScriptEditorController;
  /** Imports Fountain text as a new script project; resolves once its editor is ready. */
  loadFountain(text: string): Promise<void>;
  fountain(): string;
  /** Page and line of every element, in document order. */
  boxes(): Array<{
    type: string;
    page: number;
    line: number;
    spaceBefore: number;
    /** Dual dialogue: the column the element starts at. */
    dualIndent?: number;
  }>;
  pageCount(): number;
  /** Puts the caret at the end of the element at this index and focuses the editor. */
  caretToElement(index: number): void;
}

declare global {
  interface Window {
    __takes?: DevHook;
  }
}

export interface DevApp {
  /** The script as the document store holds it (title page included). */
  document(): ScriptDocument;
  importFountain(text: string, name: string): Promise<void>;
}

export function installDevHook(controller: ScriptEditorController, app: DevApp): void {
  if (!import.meta.env.DEV) return;
  const pagination = () => paginationKey.getState(controller.view.state)!;
  window.__takes = {
    controller,
    async loadFountain(text) {
      const before = window.__takes;
      await app.importFountain(text, 'Test.fountain');
      // The new script's window installs a new hook when its editor is ready.
      for (let i = 0; i < 300 && window.__takes === before; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    },
    fountain: () => writeFountain(app.document()),
    boxes() {
      const p = pagination();
      return p.types.map((type, i) => {
        const box = p.pagination.boxes.get(String(i))!;
        const { page, line, spaceBefore } = box;
        return { type, page, line, spaceBefore, dualIndent: box.dual?.indent };
      });
    },
    pageCount() {
      return pagination().pagination.pages.length;
    },
    caretToElement(index) {
      const { view } = controller;
      const pos = pagination().positions[index]!;
      const node = view.state.doc.nodeAt(pos)!;
      const caret = TextSelection.create(view.state.doc, pos + node.nodeSize - 1);
      view.dispatch(view.state.tr.setSelection(caret).scrollIntoView());
      view.focus();
    },
  };
}
