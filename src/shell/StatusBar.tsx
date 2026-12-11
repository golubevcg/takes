import { elementInfo, flowHints, type ElementType } from '../screenplay/elements';
import { wordsLabel } from '../screenplay/words';
import { ReturnIcon, SlidersIcon } from './icons';
import { shortcuts } from './shortcuts';

export interface StatusBarProps {
  page: number;
  pageCount: number;
  /** e.g. "Scene 1 · EXT. HARBOUR WALL — NIGHT" */
  scene: string;
  element: ElementType;
  /** Opens Preferences, from the gear at the end. */
  onPreferences?: () => void;
  /** Words in the script, when shown beside the page count. */
  words?: number | null;
  /** A click on the page count shows or hides the word count. */
  onToggleWords?: () => void;
}

export function StatusBar({
  page,
  pageCount,
  scene,
  element,
  onPreferences,
  words,
  onToggleWords,
}: StatusBarProps) {
  const counts = (
    <>
      Page {page} of {pageCount}
      {words != null && (
        <>
          <span className="statusbar-sep" aria-hidden="true">
            ·
          </span>
          {wordsLabel(words)}
        </>
      )}
    </>
  );
  return (
    <footer className="statusbar">
      {onToggleWords ? (
        <button
          type="button"
          className="statusbar-counts"
          aria-pressed={words != null}
          title={words != null ? 'Hide the word count' : 'Show the word count'}
          onClick={onToggleWords}
        >
          {counts}
        </button>
      ) : (
        <span>{counts}</span>
      )}
      <span className="statusbar-scene">{scene}</span>
      <span className="statusbar-element">
        <strong>{elementInfo(element).label}</strong>
        {flowHints(element).map(({ key, next }) => (
          <span key={key}>
            <span className="statusbar-sep" aria-hidden="true">
              ·
            </span>
            {key === 'Enter' ? (
              <>
                <ReturnIcon size={12} className="statusbar-enter" />
                <span className="visually-hidden">Enter:</span>
              </>
            ) : (
              <>
                Tab<span className="visually-hidden">:</span>
              </>
            )}
            {key === 'Tab' && ' '}
            {elementInfo(next).label}
          </span>
        ))}
      </span>
      {onPreferences && (
        <button
          type="button"
          className="statusbar-preferences"
          aria-label="Preferences"
          aria-keyshortcuts={shortcuts.preferences.aria}
          title={`Preferences (${shortcuts.preferences.label})`}
          onClick={onPreferences}
        >
          <SlidersIcon size={14} />
        </button>
      )}
    </footer>
  );
}
