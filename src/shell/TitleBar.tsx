import type { Theme } from '../theme/theme';
import { BranchIcon, FocusIcon, MoonIcon, SearchIcon, SidebarIcon, SunIcon } from './icons';
import { shortcutLabel, windowControls } from './platform';
import { shortcuts } from './shortcuts';
import { setZoom, useZoom } from './useZoom';
import { WindowControls } from './WindowControls';
import { zoomLabel } from './zoom';

export interface TitleBarProps {
  /** Path to the open script, outermost first: series, season, episode. */
  breadcrumb: readonly string[];
  /** Tooltip for the last part: where the script is saved. */
  breadcrumbTitle?: string;
  /** The branch pill; none on the start screen. */
  branch?: string;
  /** Opens the branch menu below the pill; without it the pill is only a label. */
  onBranchMenu?: (at: { x: number; y: number }) => void;
  saveState?: string;
  /** Tooltip for the save state: how saving works, or what went wrong. */
  saveStateTitle?: string;
  theme: Theme;
  sidebarOpen?: boolean;
  /** The sidebar button; none on the start screen. */
  onToggleSidebar?: () => void;
  onToggleTheme: () => void;
  /** The Find button; none without it. */
  onFind?: () => void;
  /** The Focus mode button; none without it. */
  onFocusMode?: () => void;
}

export function TitleBar({
  breadcrumb,
  breadcrumbTitle,
  branch,
  onBranchMenu,
  saveState,
  saveStateTitle,
  theme,
  sidebarOpen,
  onToggleSidebar,
  onToggleTheme,
  onFind,
  onFocusMode,
}: TitleBarProps) {
  const themeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const zoom = useZoom();

  return (
    // "deep": the window moves by any part of the title bar that isn't a control.
    <header className="titlebar" data-tauri-drag-region="deep">
      {onToggleSidebar && (
        <button
          type="button"
          className="icon-button"
          aria-label="Sidebar"
          aria-pressed={sidebarOpen}
          aria-keyshortcuts={shortcuts.sidebar.aria}
          title={`Sidebar (${shortcuts.sidebar.label})`}
          onClick={onToggleSidebar}
        >
          <SidebarIcon />
        </button>
      )}

      <nav className="breadcrumb" aria-label="Breadcrumb">
        <ol>
          {breadcrumb.map((part, i) => (
            <li
              key={`${i}-${part}`}
              aria-current={i === breadcrumb.length - 1 ? 'page' : undefined}
              title={i === breadcrumb.length - 1 ? breadcrumbTitle : undefined}
            >
              {part}
            </li>
          ))}
        </ol>
      </nav>

      <div className="titlebar-spacer" />

      <div className="titlebar-actions">
        {branch && (
          <button
            type="button"
            className="branch-pill"
            aria-label={`Branch: ${branch}`}
            aria-haspopup={onBranchMenu ? 'menu' : undefined}
            title="Branches"
            disabled={!onBranchMenu}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              onBranchMenu?.({ x: rect.left, y: rect.bottom + 4 });
            }}
          >
            <BranchIcon size={14} />
            <span>{branch}</span>
          </button>
        )}
        <span className="save-state" role="status" title={saveStateTitle}>
          {saveState}
        </span>
        {zoom !== 1 && (
          // As in a browser: shown only when zoomed; a click goes back to 100%.
          <button
            type="button"
            className="zoom-chip"
            aria-label={`Zoom ${zoomLabel(zoom)}, reset to 100%`}
            title={`Reset zoom to 100% (${shortcutLabel('0')})`}
            onClick={() => setZoom(1)}
          >
            {zoomLabel(zoom)}
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={themeLabel}
          title={themeLabel}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? <MoonIcon /> : <SunIcon />}
        </button>
        {onFind && (
          <button
            type="button"
            className="icon-button"
            aria-label="Find"
            aria-keyshortcuts={shortcuts.find.aria}
            title={`Find and replace (${shortcuts.find.label})`}
            onClick={onFind}
          >
            <SearchIcon />
          </button>
        )}
        {onFocusMode && (
          <button
            type="button"
            className="icon-button"
            aria-label="Focus mode"
            aria-keyshortcuts={shortcuts.focusMode.aria}
            title={`Focus mode (${shortcuts.focusMode.label})`}
            onClick={onFocusMode}
          >
            <FocusIcon />
          </button>
        )}
      </div>
      {windowControls === 'custom' && <WindowControls />}
    </header>
  );
}
