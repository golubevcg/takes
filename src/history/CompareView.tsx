import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { TextRun } from '../screenplay/model';
import { SwapIcon } from '../shell/icons';
import type { CompareRow, CompareSheet } from './compare';

export interface CompareChoice {
  key: string;
  label: string;
}

export interface CompareBarProps {
  choices: readonly CompareChoice[];
  a: string;
  b: string;
  /** Short names for the legend: "+ only in B", "− only in A". */
  aName: string;
  bName: string;
  onChange: (side: 'a' | 'b', key: string) => void;
  onSwap: () => void;
  /** Restoring brings B into now; not offered when B is now. */
  canRestore: boolean;
  hasScene: boolean;
  onRestoreScene: () => void;
  onRestoreVersion: () => void;
  /** Offered when B is a session point: keep it as a snapshot. */
  onKeepAsSnapshot: (() => void) | null;
  /**
   * When B is a point of another branch: take its scene into the branch open
   * (`current`), or switch to that branch (`name`), instead of restoring.
   */
  branch?: {
    current: string;
    name: string;
    onTakeScene: () => void;
    onSwitch: () => void;
  } | null;
}

/** The bar above a comparison: what is compared, the legend, and restoring. */
export function CompareBar(props: CompareBarProps) {
  const { choices, a, b, aName, bName, onChange, onSwap, hasScene } = props;
  return (
    <div className="compare-bar" role="toolbar" aria-label="Compare">
      <span className="compare-label">Comparing</span>
      <Chip
        label="First version"
        value={a}
        choices={choices}
        onChange={(key) => onChange('a', key)}
      />
      <button
        type="button"
        className="icon-button compare-swap"
        aria-label="Swap"
        title="Swap"
        onClick={onSwap}
      >
        <SwapIcon size={16} />
      </button>
      <Chip
        label="Second version"
        value={b}
        choices={choices}
        onChange={(key) => onChange('b', key)}
      />
      <span className="compare-legend">
        <span className="compare-legend-item">
          <span className="diff-mark-added" aria-hidden="true">
            +
          </span>{' '}
          only in {bName}
        </span>
        <span className="compare-legend-item">
          <span className="diff-mark-removed" aria-hidden="true">
            −
          </span>{' '}
          only in {aName}
        </span>
      </span>
      <span className="compare-actions">
        {props.branch ? (
          <>
            <button
              type="button"
              className="button"
              disabled={!hasScene}
              onClick={props.branch.onTakeScene}
            >
              Take this scene into {props.branch.current}
            </button>
            <button type="button" className="button button-primary" onClick={props.branch.onSwitch}>
              Switch to {props.branch.name}
            </button>
          </>
        ) : (
          <CompareRestore {...props} />
        )}
      </span>
    </div>
  );
}

/** Restoring B, or keeping it as a snapshot. */
function CompareRestore(props: CompareBarProps) {
  const { canRestore, hasScene } = props;
  return (
    <>
      {props.onKeepAsSnapshot && (
        <button type="button" className="button" onClick={props.onKeepAsSnapshot}>
          Save as snapshot…
        </button>
      )}
      {canRestore && (
        <>
          <button
            type="button"
            className="button"
            disabled={!hasScene}
            onClick={props.onRestoreScene}
          >
            Restore this scene
          </button>
          <button type="button" className="button button-primary" onClick={props.onRestoreVersion}>
            Restore this version
          </button>
        </>
      )}
    </>
  );
}

/**
 * A version picker sized to what it shows: the label is drawn, and the native
 * select (keyboard and screen reader friendly) lies invisibly over it.
 */
function Chip(props: {
  label: string;
  value: string;
  choices: readonly CompareChoice[];
  onChange: (key: string) => void;
}) {
  const current = props.choices.find((c) => c.key === props.value);
  return (
    <span className="compare-chip">
      <span className="compare-chip-text" aria-hidden="true">
        {current?.label ?? ''}
      </span>
      <select
        aria-label={props.label}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      >
        {props.choices.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </select>
    </span>
  );
}

export interface CompareViewProps {
  sheets: readonly CompareSheet[];
  /** Scene id that "Restore this scene" acts on. */
  active: string | null;
  onActivate: (sceneId: string) => void;
}

/** The scenes that differ, drawn as they print, on page-like sheets. */
export function CompareView({ sheets, active, onActivate }: CompareViewProps) {
  const column = useRef<HTMLDivElement>(null);
  const latest = useRef(onActivate);
  useEffect(() => {
    latest.current = onActivate;
  });

  // The scene in view becomes the one to restore.
  useEffect(() => {
    const scroller = column.current?.closest('.workspace');
    if (!scroller) return;
    function onScroll() {
      const sheetsEls = column.current?.querySelectorAll<HTMLElement>('.compare-sheet[data-scene]');
      if (!sheetsEls?.length || !scroller) return;
      const top = scroller.getBoundingClientRect().top + 120;
      let current = sheetsEls[0]!;
      for (const el of sheetsEls) if (el.getBoundingClientRect().top <= top) current = el;
      latest.current(current.dataset.scene ?? '');
    }
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div ref={column} className="compare-column">
      {sheets.length === 0 ? (
        <div className="compare-sheet compare-empty">
          <p>No differences: these two versions of the script are the same.</p>
        </div>
      ) : (
        sheets.map((sheet) => (
          <article
            key={sheet.scene.id || 'opening'}
            className="compare-sheet"
            data-scene={sheet.scene.id}
            data-active={sheet.scene.id === active || undefined}
            aria-label={`Page ${sheet.page}`}
            onClick={() => onActivate(sheet.scene.id)}
          >
            {sheet.page > 1 && <p className="page-number">{sheet.page}.</p>}
            <div className="compare-text">
              {sheet.rows.map((row, i) => (
                <Row key={`${row.block.id}-${row.status}-${i}`} row={row} />
              ))}
            </div>
          </article>
        ))
      )}
    </div>
  );
}

/** One element as it prints, marked when only one version has it. */
export function Row({ row }: { row: CompareRow }) {
  const style = {
    '--indent': row.layout.indent,
    '--width': row.layout.width,
    marginTop: `calc(${row.spaceBefore} * var(--script-line))`,
  } as CSSProperties;
  const label = row.status === 'onlyA' ? 'Removed: ' : row.status === 'onlyB' ? 'Added: ' : '';
  return (
    <div className={`diff-el diff-${row.status} el-${row.block.type}`} style={style}>
      {row.marker && (
        <span
          className={
            row.marker === '+' ? 'diff-marker diff-mark-added' : 'diff-marker diff-mark-removed'
          }
          aria-hidden="true"
        >
          {row.marker}
        </span>
      )}
      {label && <span className="visually-hidden">{label}</span>}
      {row.lines.map((line, i) => (
        <div
          key={i}
          className="diff-line"
          style={{ paddingLeft: `calc(${line.offset} * var(--ch))` }}
        >
          {line.runs.map((run, k) => (
            <Run key={k} run={run} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Run({ run }: { run: TextRun }) {
  let node: ReactNode = run.text;
  if (run.underline) node = <u>{node}</u>;
  if (run.italic) node = <em>{node}</em>;
  if (run.bold) node = <strong>{node}</strong>;
  return <>{node}</>;
}
