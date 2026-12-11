import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * Minimise, maximise and close for the frameless window on Windows, drawn at the
 * right of the title bar and as tall as it. Like the system's own caption buttons
 * they take no Tab stop; Alt+F4 and Win+Arrow keys still work.
 */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    const update = () =>
      void win.isMaximized().then((value) => {
        if (!cancelled) setMaximized(value);
      });
    update();
    void win.onResized(update).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const act = (action: 'minimize' | 'toggleMaximize' | 'close') => () => {
    if (isTauri()) void getCurrentWindow()[action]();
  };

  return (
    <div className="window-controls">
      <CaptionButton label="Minimize" onClick={act('minimize')}>
        <path d="M0 5.5h10" />
      </CaptionButton>
      <CaptionButton
        label={maximized ? 'Restore Down' : 'Maximize'}
        onClick={act('toggleMaximize')}
      >
        {maximized ? (
          <path d="M2.5 2.5v-2h7v7h-2M0.5 2.5h7v7h-7z" />
        ) : (
          <rect x="0.5" y="0.5" width="9" height="9" />
        )}
      </CaptionButton>
      <CaptionButton label="Close" className="window-close" onClick={act('close')}>
        <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />
      </CaptionButton>
    </div>
  );
}

function CaptionButton(props: {
  label: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className={props.className ? `window-button ${props.className}` : 'window-button'}
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
        aria-hidden="true"
        focusable="false"
      >
        {props.children}
      </svg>
    </button>
  );
}
