import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export interface FocusChromeProps {
  page: number;
  pageCount: number;
  typewriter: boolean;
  onTypewriter: (on: boolean) => void;
  onExit: () => void;
}

/**
 * What focus mode keeps on screen: how to leave at the top right, and the page count
 * and typewriter scrolling at the bottom. The window goes full screen while it is shown.
 */
export function FocusChrome({
  page,
  pageCount,
  typewriter,
  onTypewriter,
  onExit,
}: FocusChromeProps) {
  useFullScreen();
  return (
    <>
      <button
        type="button"
        className="focus-exit"
        // Keep the caret (and focus) in the text when clicked.
        onMouseDown={(event) => event.preventDefault()}
        onClick={onExit}
      >
        <kbd>Esc</kbd> exit focus
      </button>
      <div className="focus-footer">
        <span>
          Page {page} of {pageCount}
        </span>
        <button
          type="button"
          aria-pressed={typewriter}
          title="Keep the line you are writing in the middle of the window"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onTypewriter(!typewriter)}
        >
          Typewriter scrolling {typewriter ? 'on' : 'off'}
        </button>
      </div>
    </>
  );
}

/** Full screen while mounted, unless the window already was; then back as it was. */
function useFullScreen(): void {
  useEffect(() => {
    if (!isTauri()) return;
    const window = getCurrentWindow();
    let left = false;
    let restore = false;
    window
      .isFullscreen()
      .then(async (already) => {
        if (already || left) return;
        restore = true;
        await window.setFullscreen(true);
      })
      .catch(() => {
        // Not fatal: focus mode works in a window too.
      });
    return () => {
      left = true;
      if (restore) void window.setFullscreen(false).catch(() => {});
    };
  }, []);
}
