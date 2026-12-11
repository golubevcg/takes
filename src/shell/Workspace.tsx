import { memo, type CSSProperties, type ReactNode } from 'react';

/** One page plus the gap after it, in px (11 in at 96 dpi + 32 px). */
export const PAGE_PITCH = 1056 + 32;

export interface WorkspaceProps {
  /** The floating element toolbar, pinned to the left of the pages. */
  toolbar: ReactNode;
  pageCount: number;
  /** Hidden (not unmounted) while a comparison takes its place. */
  hidden?: boolean;
  /** The script editor, laid over the page sheets. */
  children: ReactNode;
}

/**
 * Grey scrolling area with the pages centred in it. The page sheets are drawn
 * behind the editor, whose text the pagination engine breaks to match them.
 */
export function Workspace({ toolbar, pageCount, hidden, children }: WorkspaceProps) {
  return (
    <main className="workspace" aria-label="Script" hidden={hidden}>
      <div
        className="page-column"
        // The editor fills every page, so a click below the last line still reaches it.
        style={{ '--script-min-height': `${pageCount * PAGE_PITCH - 32}px` } as CSSProperties}
      >
        <div className="toolbar-rail">{toolbar}</div>
        <PageSheets count={pageCount} />
        {children}
      </div>
    </main>
  );
}

export interface NoteWorkspaceProps {
  toolbar: ReactNode;
  hidden?: boolean;
  /** The note editor, on one sheet that grows with the text. */
  children: ReactNode;
}

/** Grey scrolling area with a note on one page-wide sheet. */
export function NoteWorkspace({ toolbar, hidden, children }: NoteWorkspaceProps) {
  return (
    <main className="workspace" aria-label="Note" hidden={hidden}>
      <div className="page-column">
        <div className="toolbar-rail">{toolbar}</div>
        <div className="note-sheet">{children}</div>
      </div>
    </main>
  );
}

const PageSheets = memo(function PageSheets({ count }: { count: number }) {
  return (
    <div className="page-sheets" aria-hidden="true">
      {Array.from({ length: count }, (_, k) => (
        <div key={k} className="page" style={{ top: k * PAGE_PITCH }}>
          {k > 0 && <p className="page-number">{k + 1}.</p>}
        </div>
      ))}
    </div>
  );
});
