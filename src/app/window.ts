/** What the script and note windows share: the chrome App gives them, and the save state. */
import type { ReactNode } from 'react';
import type { Snapshot } from '../document/store';
import { changesLabel } from '../history/points';
import type { Theme } from '../theme/theme';

export const SAVE_STATE_HINT =
  'Every change is saved automatically. Save a snapshot to mark a version you can come back to.';

/** What App draws around every open document. */
export interface WindowChrome {
  /** Where the document sits in the project, outermost first (its own name comes last). */
  breadcrumb: readonly string[];
  /** Tooltip for the document's crumb: where it is saved. */
  breadcrumbTitle?: string;
  theme: Theme;
  onToggleTheme: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  /** The project sidebar, at the left of the window's main area (null when closed). */
  sidebar: ReactNode;
  /** The History panel stays open from one document to the next. */
  historyOpen: boolean;
  onHistoryOpen: (open: boolean) => void;
  /** The text takes the focus when it opens: not while a sidebar row is being named. */
  autoFocus: boolean;
  onPreferences: () => void;
}

/** What App can ask of any open document. */
export interface DocumentHandle {
  focusText(): void;
  focusToolbar(): void;
}

/**
 * The title bar's save state: changes are always saved, so it tells how the document
 * stands against its latest snapshot.
 */
export function saveStateLabel(
  dirty: boolean,
  latest: Snapshot | undefined,
  saveError: string | null,
): string {
  if (saveError) return "Couldn't save";
  if (dirty) return changesLabel(true, latest);
  if (!latest) return '';
  return latest.draft ? `Saved · Draft ${latest.draft}` : 'Saved';
}
