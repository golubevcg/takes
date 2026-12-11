import { useEffect, useRef, useState } from 'react';
import type { RecentProject } from '../files/disk';
import { formatAgo } from '../history/points';
import { CloseIcon, DocumentIcon, FolderIcon } from '../shell/icons';
import { shortcutLabel } from '../shell/platform';

export interface StartScreenProps {
  recent: readonly RecentProject[];
  onNewScript: () => void;
  onNewSeries: () => void;
  onOpenFolder: () => void;
  onImport: () => void;
  onOpenRecent: (project: RecentProject) => void;
  onForget: (project: RecentProject) => void;
  /** Back to the open project (Escape); null when nothing is open. */
  onClose: (() => void) | null;
}

/**
 * What the window shows when no project is open, and on Cmd/Ctrl+O: new script or
 * series, open or import, and the recent projects.
 */
export function StartScreen(props: StartScreenProps) {
  const { recent, onClose } = props;
  const ref = useRef<HTMLElement>(null);
  // When the list was drawn: "2 h ago" needn't tick while the screen is open.
  const [now] = useState(Date.now);

  // Start on the most recent project, or on New script.
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('.start-recent-open, .start-action')?.focus();
  }, []);

  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <main ref={ref} className="start" aria-labelledby="start-title">
      <div className="start-card">
        <header className="start-header">
          <h1 id="start-title">Takes</h1>
          {onClose && (
            <button
              type="button"
              className="icon-button"
              aria-label="Back to the open project"
              title="Back (Esc)"
              onClick={onClose}
            >
              <CloseIcon size={16} />
            </button>
          )}
        </header>

        <div className="start-actions">
          <button type="button" className="start-action" onClick={props.onNewScript}>
            <span>New script</span>
            <kbd>{shortcutLabel('N')}</kbd>
          </button>
          <button type="button" className="start-action" onClick={props.onNewSeries}>
            <span>New series</span>
          </button>
          <button type="button" className="start-action" onClick={props.onOpenFolder}>
            <span>Open project…</span>
          </button>
          <button type="button" className="start-action" onClick={props.onImport}>
            <span>Import script…</span>
            <span className="start-hint">Fountain, Final Draft or .takes</span>
          </button>
        </div>

        <section className="start-recent" aria-labelledby="start-recent-title">
          <h2 id="start-recent-title">Recent</h2>
          {recent.length === 0 ? (
            <p className="start-empty">Projects you open or save appear here.</p>
          ) : (
            <ul>
              {recent.map((project) => (
                <li key={project.path} className="start-recent-item">
                  <button
                    type="button"
                    className="start-recent-open"
                    title={project.path}
                    onClick={() => props.onOpenRecent(project)}
                  >
                    <span className="start-recent-icon" aria-hidden="true">
                      {project.kind === 'series' ? (
                        <FolderIcon size={16} />
                      ) : (
                        <DocumentIcon size={16} />
                      )}
                    </span>
                    <span className="start-recent-text">
                      <span className="start-recent-title">{project.title}</span>
                      <span className="start-recent-path">{project.path}</span>
                    </span>
                    <span className="start-recent-when">
                      {project.kind === 'series' ? 'Series' : 'Script'} ·{' '}
                      {formatAgo(project.openedAt, now)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="icon-button start-forget"
                    aria-label={`Remove ${project.title} from the list`}
                    title="Remove from the list (the project stays on disk)"
                    onClick={() => props.onForget(project)}
                  >
                    <CloseIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
