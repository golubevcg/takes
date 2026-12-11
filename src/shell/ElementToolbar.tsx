import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { HistoryIcon, NotesIcon, SceneListIcon, TimelineIcon } from './icons';
import { ariaShortcut, shortcutLabel } from './platform';
import { shortcuts, type Shortcut } from './shortcuts';

export type PanelId = 'scenes' | 'timeline' | 'history' | 'notes';

/** A block type on the toolbar: a script element or a note block. */
export interface ToolbarItem {
  id: string;
  label: string;
  /** Short code shown on the button: "SH", "H1". */
  code: string;
}

const PANELS: ReadonlyArray<{
  id: PanelId;
  label: string;
  icon: ReactNode;
  shortcut?: Shortcut;
}> = [
  { id: 'scenes', label: 'Scene navigator', icon: <SceneListIcon /> },
  {
    id: 'timeline',
    label: 'Timeline',
    icon: <TimelineIcon />,
    shortcut: shortcuts.timeline,
  },
  { id: 'history', label: 'History', icon: <HistoryIcon />, shortcut: shortcuts.history },
  { id: 'notes', label: 'Notes', icon: <NotesIcon /> },
];

export interface ElementToolbarProps {
  /** The block types, in order; Cmd/Ctrl+1… follow this order. */
  items: readonly ToolbarItem[];
  current: string;
  /** The panel buttons this document has. */
  panels?: readonly PanelId[];
  openPanels: ReadonlySet<PanelId>;
  onSelect: (id: string) => void;
  /** Escape: back to the script. */
  onEscape: () => void;
  /** Lets the script editor move focus here (its own Escape). */
  focusRef?: { current: (() => void) | null };
  onTogglePanel: (panel: PanelId) => void;
  label?: string;
}

/**
 * Vertical toolbar to the left of the page: block types, then panels. One Tab stop; Up/Down/Home/End move
 * between buttons (WAI-ARIA toolbar pattern).
 */
export function ElementToolbar({
  items,
  current,
  panels = PANELS.map((p) => p.id),
  openPanels,
  onSelect,
  onTogglePanel,
  onEscape,
  focusRef,
  label = 'Elements and panels',
}: ElementToolbarProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusRef) return;
    focusRef.current = () =>
      ref.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
    return () => {
      focusRef.current = null;
    };
  }, [focusRef]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
      return;
    }
    const buttons = Array.from(ref.current?.querySelectorAll('button') ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const target = {
      ArrowDown: (index + 1) % buttons.length,
      ArrowUp: (index - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    for (const [i, button] of buttons.entries()) button.tabIndex = i === target ? 0 : -1;
    buttons[target]?.focus();
  }

  // The one Tab stop: the current element's button, or the first one.
  const currentIndex = Math.max(
    0,
    items.findIndex((item) => item.id === current),
  );

  return (
    <div
      ref={ref}
      className="element-toolbar"
      role="toolbar"
      aria-label={label}
      aria-orientation="vertical"
      onKeyDown={onKeyDown}
    >
      {items.map((item, i) => {
        const key = String(i + 1);
        return (
          <button
            key={item.id}
            type="button"
            className="toolbar-button"
            aria-label={item.label}
            aria-pressed={item.id === current}
            aria-keyshortcuts={ariaShortcut(key)}
            title={`${item.label} (${shortcutLabel(key)})`}
            tabIndex={i === currentIndex ? 0 : -1}
            // Keep the caret (and focus) in the text when clicked.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(item.id)}
          >
            {item.code}
          </button>
        );
      })}
      <hr className="toolbar-divider" />
      {PANELS.filter((panel) => panels.includes(panel.id)).map((panel) => (
        <button
          key={panel.id}
          type="button"
          className="toolbar-button"
          aria-label={panel.label}
          aria-pressed={openPanels.has(panel.id)}
          aria-keyshortcuts={panel.shortcut?.aria}
          title={panel.shortcut ? `${panel.label} (${panel.shortcut.label})` : panel.label}
          tabIndex={-1}
          onClick={() => onTogglePanel(panel.id)}
        >
          {panel.icon}
        </button>
      ))}
    </div>
  );
}
