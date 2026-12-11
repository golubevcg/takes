/** The development hook from src/app/dev.ts, as the tests use it. */
import type { EditorView } from 'prosemirror-view';

declare global {
  interface Window {
    __takes?: {
      controller: { view: EditorView };
      /** Imports Fountain text as a new script, as opening a .fountain file does. */
      loadFountain(text: string): Promise<void>;
      fountain(): string;
      boxes(): Array<{
        type: string;
        page: number;
        line: number;
        spaceBefore: number;
        dualIndent?: number;
      }>;
      pageCount(): number;
      caretToElement(index: number): void;
    };
  }
}
