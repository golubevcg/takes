import { useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { CloseIcon, PlusIcon } from '../shell/icons';
import {
  formatAgo,
  historyRows,
  otherPointKey,
  pointWhen,
  type HistoryPoint,
  type HistoryRow,
  type Lane,
} from './points';

/** A branch chip at the top of the panel. */
export interface BranchChip {
  /** Its id; null for main. */
  id: string | null;
  name: string;
}

/** Scripts' branches; notes have none. */
export interface PanelBranches {
  chips: readonly BranchChip[];
  /** The branch open now. */
  current: string | null;
  /** Other branches' points this branch doesn't hold, drawn on lanes beside its line. */
  lanes: readonly Lane[];
  /** Compares now with that branch as it is now. */
  onChip: (id: string | null) => void;
  /** Right click, the Menu key or Shift+F10 on a chip. */
  onChipMenu: (id: string | null, at: { x: number; y: number }) => void;
  onNewBranch: () => void;
  /** Right click, the Menu key or Shift+F10 on a point of this branch. */
  onPointMenu: (point: HistoryPoint, at: { x: number; y: number }) => void;
  /** "Combine into one" for a run of this branch's points, oldest first. */
  onCombine: (run: HistoryPoint[]) => void;
}

export interface HistoryPanelProps {
  points: readonly HistoryPoint[];
  /** How now stands against the latest snapshot: "Changes since Draft 2". */
  nowTitle: string;
  /** What changed since the latest snapshot ("3 scenes edited"), if worth saying. */
  edited: string | null;
  lastSaved: number | null;
  saveError: string | null;
  /** Key of the point shown against now in the compare view, if comparing. */
  comparing: string | null;
  /** The selected point's badge: "Comparing" (scripts) or "Viewing" (notes). */
  selectedBadge?: string;
  now: number;
  /** A point of this branch, or of another (`branch` says which). */
  onSelect: (point: HistoryPoint | 'now', branch?: string | null) => void;
  onSaveSnapshot: () => void;
  onClose: () => void;
  branches?: PanelBranches;
}

/** Where a menu opened from the keyboard goes: below the start of the element. */
function menuPoint(event: MouseEvent | KeyboardEvent): { x: number; y: number } {
  if ('clientX' in event && event.type === 'contextmenu' && (event.clientX || event.clientY)) {
    return { x: event.clientX, y: event.clientY };
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: rect.left + 12, y: rect.bottom - 4 };
}

const isMenuKey = (event: KeyboardEvent) =>
  event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);

/** The History panel: branches, snapshots and writing sessions. */
export function HistoryPanel({
  points,
  nowTitle,
  edited,
  lastSaved,
  saveError,
  comparing,
  selectedBadge = 'Comparing',
  now,
  onSelect,
  onSaveSnapshot,
  onClose,
  branches,
}: HistoryPanelProps) {
  /** A run of this branch's points chosen with Shift+click, to combine: keys, and the anchor. */
  const [run, setRun] = useState<{ anchor: string; keys: string[] } | null>(null);
  const saved = saveError
    ? `couldn't autosave: ${saveError}`
    : lastSaved
      ? `autosaved ${formatAgo(lastSaved, now)}`
      : 'not autosaved yet';

  const rows = historyRows(points, branches?.lanes ?? []);
  const lanes = Math.max(0, ...rows.map((r) => r.lane));
  const nameOf = (id: string | null | undefined) =>
    branches?.chips.find((c) => c.id === id)?.name ?? 'another branch';

  // Only points of this branch, in list order (newest first), can be combined.
  const own = rows.filter((r) => r.lane === 0).map((r) => r.point);
  const chosen = run ? own.filter((p) => run.keys.includes(p.key)) : [];

  function extend(point: HistoryPoint) {
    const anchor = run?.anchor ?? comparing ?? point.key;
    const from = own.findIndex((p) => p.key === anchor);
    const to = own.findIndex((p) => p.key === point.key);
    if (from < 0 || to < 0) return setRun({ anchor: point.key, keys: [point.key] });
    const [a, b] = from < to ? [from, to] : [to, from];
    setRun({ anchor, keys: own.slice(a, b + 1).map((p) => p.key) });
  }

  function onPointClick(event: MouseEvent, row: HistoryRow) {
    if (branches && row.lane === 0 && event.shiftKey) {
      event.preventDefault();
      return extend(row.point);
    }
    setRun(null);
    onSelect(row.point, row.lane === 0 ? undefined : row.branch);
  }

  function onPointKeyDown(event: KeyboardEvent, row: HistoryRow) {
    if (!branches || row.lane !== 0) return;
    if (isMenuKey(event)) {
      event.preventDefault();
      branches.onPointMenu(row.point, menuPoint(event));
      return;
    }
    if (!event.shiftKey || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    // Shift+arrows grow the run, as in a list of files.
    const k = own.findIndex((p) => p.key === row.point.key);
    const next = own[event.key === 'ArrowDown' ? k + 1 : k - 1];
    if (!next) return;
    event.preventDefault();
    if (!run) setRun({ anchor: row.point.key, keys: [row.point.key] });
    extend(next);
    const list = (event.currentTarget as HTMLElement).closest('ol');
    list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(next.key)}"] button`)?.focus();
  }

  function subtitle(row: HistoryRow): string {
    const { point } = row;
    const parts: string[] = [];
    // Points made on another branch say which.
    const madeOn = row.lane > 0 ? row.branch : point.branch;
    if (branches && madeOn !== undefined && madeOn !== branches.current) parts.push(nameOf(madeOn));
    parts.push(pointWhen(point, now));
    if (point.combined) parts.push(`${point.combined} combined`);
    if (row.forks) parts.push(row.forks === 1 ? 'branched here' : `${row.forks} branches here`);
    return parts.join(' · ');
  }

  return (
    <aside className="history-panel" aria-label="History">
      <header className="history-header">
        <h2>History</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close history"
          title="Close"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      {branches && (
        <div className="history-branches" role="group" aria-label="Branches">
          {branches.chips.map((chip) => {
            const current = chip.id === branches.current;
            return (
              <button
                key={chip.id ?? ''}
                type="button"
                className="history-branch"
                aria-current={current || undefined}
                aria-pressed={current ? undefined : comparing === otherPointKey(chip.id, 'now')}
                title={current ? `${chip.name}: open now` : `Compare with ${chip.name}`}
                onClick={() => !current && branches.onChip(chip.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  branches.onChipMenu(chip.id, menuPoint(event));
                }}
                onKeyDown={(event) => {
                  if (!isMenuKey(event)) return;
                  event.preventDefault();
                  branches.onChipMenu(chip.id, menuPoint(event));
                }}
              >
                {chip.name}
              </button>
            );
          })}
          <button
            type="button"
            className="history-branch history-branch-new"
            aria-label="New branch…"
            title="New branch from now"
            onClick={branches.onNewBranch}
          >
            <PlusIcon size={14} />
          </button>
        </div>
      )}
      <button type="button" className="history-save" onClick={onSaveSnapshot}>
        Save snapshot…
      </button>

      <ol className="history-list" style={{ '--lanes': lanes } as CSSProperties}>
        <li className="history-item history-now" data-comparing={comparing === 'now' || undefined}>
          <button type="button" onClick={() => onSelect('now')} aria-pressed={comparing === 'now'}>
            <span className="history-dot" aria-hidden="true" />
            <span className="history-text">
              <span className="history-title">{nowTitle}</span>
              <span className="history-when">
                {edited ? `${edited} · ${saved}` : saved.charAt(0).toUpperCase() + saved.slice(1)}
              </span>
            </span>
          </button>
        </li>
        {rows.map((row) => {
          const { point } = row;
          const key = row.lane === 0 ? point.key : otherPointKey(row.branch ?? null, point.key);
          const selected = comparing === key;
          const inRun = chosen.some((p) => p.key === point.key) && row.lane === 0;
          return (
            <li
              key={key}
              data-key={key}
              className={`history-item history-${point.kind}`}
              data-lane={row.lane || undefined}
              data-comparing={selected || undefined}
              data-chosen={inRun || undefined}
              style={{ '--lane': row.lane } as CSSProperties}
            >
              {row.lines.map(({ lane, line }) => (
                <span
                  key={lane}
                  className="history-lane"
                  data-line={line}
                  data-lane={lane}
                  style={{ '--lane': lane } as CSSProperties}
                  aria-hidden="true"
                >
                  {line === 'fork' && (
                    <svg viewBox={`0 0 ${21 * lane} 22`} preserveAspectRatio="none">
                      <path
                        d={`M0 22 C0 10 ${21 * lane} 14 ${21 * lane} 0`}
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                  )}
                </span>
              ))}
              <button
                type="button"
                onClick={(event) => onPointClick(event, row)}
                onKeyDown={(event) => onPointKeyDown(event, row)}
                onContextMenu={(event) => {
                  if (!branches || row.lane !== 0) return;
                  event.preventDefault();
                  branches.onPointMenu(point, menuPoint(event));
                }}
                aria-pressed={selected}
              >
                <span className="history-dot" aria-hidden="true" />
                <span className="history-text">
                  <span className="history-title">{point.title}</span>
                  <span className="history-when">{subtitle(row)}</span>
                </span>
                {selected ? (
                  <span className="history-badge history-badge-comparing">{selectedBadge}</span>
                ) : (
                  point.draft !== null && <span className="history-badge">Draft {point.draft}</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      {branches && chosen.length > 1 ? (
        <div className="history-run" role="group" aria-label="Chosen points">
          <span>{chosen.length} chosen</span>
          <button type="button" className="button" onClick={() => setRun(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={!chosen.some((p) => p.kind === 'snapshot')}
            title={
              chosen.some((p) => p.kind === 'snapshot')
                ? 'One snapshot in the list instead of these; every edit stays'
                : 'Choose at least one snapshot'
            }
            onClick={() => {
              branches.onCombine([...chosen].reverse());
              setRun(null);
            }}
          >
            Combine into one
          </button>
        </div>
      ) : (
        <p className="history-footer">
          Every keystroke is kept. Snapshots are named points you can compare, restore
          {branches ? ' or branch from' : ''} — nothing is ever overwritten.
          {branches && ' Shift+click to choose several and combine them.'}
        </p>
      )}
    </aside>
  );
}
