import { useEffect, useRef } from 'react';
import type { ScriptSettings } from '../screenplay/model';
import type { ThemePreference } from '../theme/theme';
import { setTypewriter, useTypewriter } from './typewriter';
import { setZoom, canZoom, useZoom } from './useZoom';
import { zoomLabel } from './zoom';

export interface PreferencesDialogProps {
  theme: ThemePreference;
  onTheme: (preference: ThemePreference) => void;
  /** The open script's settings; none when a note (or nothing) is open. */
  script: { settings: ScriptSettings; onChange: (settings: ScriptSettings) => void } | null;
  onClose: () => void;
}

const THEMES: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'Follow the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/**
 * Preferences: how the app looks and behaves on this computer, then the open script's own
 * settings, which are saved with it. Every change applies at once.
 */
export function PreferencesDialog({ theme, onTheme, script, onClose }: PreferencesDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const typewriter = useTypewriter();
  const zoom = useZoom();

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const settings = script?.settings;
  const change = (next: Partial<ScriptSettings>) =>
    settings && script.onChange({ ...settings, ...next });

  return (
    <dialog
      ref={dialog}
      className="dialog preferences"
      aria-labelledby="preferences-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onClose();
        }}
      >
        <h2 id="preferences-title">Preferences</h2>

        <fieldset className="preferences-group">
          <legend>On this computer</legend>
          <div className="preferences-row" role="radiogroup" aria-label="Theme">
            <span className="preferences-label">Theme</span>
            <div className="segmented">
              {THEMES.map((t) => (
                <label key={t.value}>
                  <input
                    type="radio"
                    name="theme"
                    value={t.value}
                    checked={theme === t.value}
                    onChange={() => onTheme(t.value)}
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </div>
          <label className="dialog-check">
            <input
              type="checkbox"
              checked={typewriter}
              onChange={(e) => setTypewriter(e.target.checked)}
            />
            <span>Typewriter scrolling in focus mode</span>
          </label>
          {canZoom && (
            <div className="preferences-row">
              <span className="preferences-label">Zoom</span>
              <span className="preferences-value">{zoomLabel(zoom)}</span>
              {zoom !== 1 && (
                <button type="button" className="button" onClick={() => setZoom(1)}>
                  Reset
                </button>
              )}
            </div>
          )}
        </fieldset>

        {settings && (
          <fieldset className="preferences-group">
            <legend>This script</legend>
            <p className="dialog-note">Saved with the script, for everyone who opens it.</p>
            <div className="preferences-row" role="radiogroup" aria-label="Before a scene heading">
              <span className="preferences-label">Before a scene heading</span>
              <div className="segmented">
                {([2, 1] as const).map((lines) => (
                  <label key={lines}>
                    <input
                      type="radio"
                      name="space"
                      checked={settings.sceneHeadingSpaceBefore === lines}
                      onChange={() => change({ sceneHeadingSpaceBefore: lines })}
                    />
                    <span>{lines === 2 ? '2 blank lines' : '1 blank line'}</span>
                  </label>
                ))}
              </div>
            </div>
            <label className="dialog-check">
              <input
                type="checkbox"
                checked={settings.sceneNumbers}
                onChange={(e) => change({ sceneNumbers: e.target.checked })}
              />
              <span>Scene numbers in the margins, on screen and in the PDF</span>
            </label>
            <label className="dialog-check">
              <input
                type="checkbox"
                checked={settings.autoContd}
                onChange={(e) => change({ autoContd: e.target.checked })}
              />
              <span>(CONT&rsquo;D) when a character speaks again after action</span>
            </label>
          </fieldset>
        )}

        <div className="dialog-buttons">
          <button type="submit" className="button button-primary">
            Done
          </button>
        </div>
      </form>
    </dialog>
  );
}
