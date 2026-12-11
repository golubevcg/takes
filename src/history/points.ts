/**
 * What the History panel lists, and how it words times. Pure: no React.
 *
 * Points are snapshots (named, sometimes drafts) and session points (the state
 * at the end of each writing session). The session still going on is "now", so
 * it isn't listed, and a session whose end was kept as a snapshot would only
 * repeat that snapshot, so it isn't either.
 */
import type { HistoryStore, SessionPoint, Snapshot, Version } from '../document/store';

export interface HistoryPoint {
  /** 'snapshot:<id>' or 'session:<version>'. */
  key: string;
  kind: 'snapshot' | 'session';
  version: Version;
  /** Snapshot name, "Edited", or "Imported from Pilot.fountain". */
  title: string;
  /** When it was made (a session: when it ended), ms since the epoch. */
  time: number;
  /** Sessions: when they started. */
  start: number;
  draft: number | null;
  /**
   * The branch it was made on (null: main), when known: always for snapshots; for
   * sessions, only those a merge brought in.
   */
  branch?: string | null;
  /** Snapshots: how many points were combined into it. */
  combined?: number;
  /** Snapshots: the id. */
  snapshot?: string;
}

function snapshotPoint(snapshot: Snapshot): HistoryPoint {
  const point: HistoryPoint = {
    key: `snapshot:${snapshot.id}`,
    kind: 'snapshot',
    version: snapshot.version,
    title: snapshot.name,
    time: snapshot.createdAt,
    start: snapshot.createdAt,
    draft: snapshot.draft,
    branch: snapshot.branch,
    snapshot: snapshot.id,
  };
  if (snapshot.combined.length) point.combined = snapshot.combined.length + 1;
  return point;
}

function sessionPoint(session: SessionPoint): HistoryPoint {
  const point: HistoryPoint = {
    key: `session:${session.version}`,
    kind: 'session',
    version: session.version,
    title: session.label ?? 'Edited',
    time: session.end,
    start: session.start,
    draft: null,
  };
  if (session.broughtFrom !== undefined) point.branch = session.broughtFrom;
  return point;
}

/** Points from snapshots and sessions, newest first. */
export function listPoints(
  snapshots: readonly Snapshot[],
  sessions: readonly SessionPoint[],
): HistoryPoint[] {
  // A session whose end was kept as a snapshot would only repeat it; one combined
  // into a snapshot is part of it now.
  const kept = new Set(snapshots.flatMap((s) => [s.version, ...s.combined]));
  const shown = sessions.filter((session) => !session.current && !kept.has(session.version));
  return [...snapshots.map(snapshotPoint), ...shown.map(sessionPoint)].sort(
    (a, b) => b.time - a.time || (a.kind === 'snapshot' ? -1 : 1),
  );
}

export function historyPoints(
  store: Pick<HistoryStore<unknown, { id: string }>, 'snapshots' | 'sessions'>,
): HistoryPoint[] {
  return listPoints(store.snapshots(), store.sessions());
}

// ---- Times ------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function clock(ms: number, locale?: string): string {
  // A 24-hour clock, whatever the locale.
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(ms);
}

function dayName(ms: number, now: number, locale?: string): string {
  const days = Math.round((startOfDay(now) - startOfDay(ms)) / DAY);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  }).format(ms);
}

/** "Today, 02:40", "Yesterday, 23:12", "2 Dec" (older points show the day only). */
export function formatWhen(ms: number, now = Date.now(), locale?: string): string {
  const day = dayName(ms, now, locale);
  return day === 'Today' || day === 'Yesterday' ? `${day}, ${clock(ms, locale)}` : day;
}

/** "Today, 14:05–15:20"; spans over midnight show where they started. */
export function formatSpan(start: number, end: number, now = Date.now(), locale?: string): string {
  const day = dayName(start, now, locale);
  if (day !== 'Today' && day !== 'Yesterday') return day;
  const from = clock(start, locale);
  const to = clock(end, locale);
  return from === to || startOfDay(start) !== startOfDay(end)
    ? `${day}, ${from}`
    : `${day}, ${from}–${to}`;
}

/** "just now", "1 min ago", "25 min ago", "2 h ago", then the date. */
export function formatAgo(ms: number, now = Date.now(), locale?: string): string {
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 12) return `${hours} h ago`;
  return formatWhen(ms, now, locale);
}

/**
 * How the document stands against the latest snapshot, for the title bar and the
 * History panel: "Changes since Draft 4", "No changes since “Before notes”".
 */
export function changesLabel(
  dirty: boolean,
  latest: Pick<Snapshot, 'name' | 'draft'> | undefined,
): string {
  const since = latest ? (latest.draft ? `Draft ${latest.draft}` : `“${latest.name}”`) : null;
  if (dirty) return since ? `Changes since ${since}` : 'No snapshot yet';
  return since ? `No changes since ${since}` : 'No changes yet';
}

/** One line naming a point, for the compare bar: "Draft 2 · Second pass", "Edited · Today, 14:05–15:20". */
export function pointLabel(point: HistoryPoint | null, now = Date.now(), locale?: string): string {
  if (!point) return 'Now';
  if (point.kind === 'snapshot')
    return point.draft ? `Draft ${point.draft} · ${point.title}` : point.title;
  return `${point.title} · ${formatSpan(point.start, point.time, now, locale)}`;
}

/** The subtitle under a point in the list. */
export function pointWhen(point: HistoryPoint, now = Date.now(), locale?: string): string {
  return point.kind === 'snapshot'
    ? formatWhen(point.time, now, locale)
    : formatSpan(point.start, point.time, now, locale);
}

// ---- Branches in the list ---------------------------------------------------------

/** The key of another branch's point (or, with 'now', of that branch as it is now). */
export function otherPointKey(branch: string | null, key: string): string {
  return `branch:${branch ?? 'main'}:${key}`;
}

/** Another branch, as the History list draws it beside this branch's line. */
export interface Lane {
  /** The branch: its id, or null for main. */
  branch: string | null;
  /** Its points this branch doesn't hold, newest first. */
  points: HistoryPoint[];
  /** Where the two parted (or last met), if known. */
  from: Version | null;
  /** When it parted, for placing it when `from` isn't a point in the list. */
  startedAt: number;
}

/** How a branch's line passes a row of the list. */
export type LaneLine =
  /** Starts at this row's dot (the branch's newest point) and goes down. */
  | 'start'
  /** Passes through, top to bottom. */
  | 'through'
  /** Curves up from this row's dot on the main line: where the branch parted. */
  | 'fork';

export interface HistoryRow {
  point: HistoryPoint;
  /** 0: this branch's own line; 1, 2…: the other branches, in order. */
  lane: number;
  /** The branch the row's point belongs to, for a row on a lane. */
  branch?: string | null;
  /** Lanes whose line passes this row, and how. */
  lines: Array<{ lane: number; line: LaneLine }>;
  /** Branches that parted at this row's point. */
  forks: number;
}

/**
 * The History list: this branch's points on its line, and the points of other
 * branches that it doesn't hold on lanes beside it, all newest first. A lane runs
 * from its newest point down to where the branch parted.
 */
export function historyRows(points: readonly HistoryPoint[], lanes: readonly Lane[]): HistoryRow[] {
  const shown = lanes.filter((l) => l.points.length > 0);
  const rows: HistoryRow[] = [
    ...points.map((point) => ({ point, lane: 0, lines: [], forks: 0 })),
    ...shown.flatMap((l, k) =>
      l.points.map((point) => ({ point, lane: k + 1, branch: l.branch, lines: [], forks: 0 })),
    ),
  ];
  rows.sort((a, b) => b.point.time - a.point.time || a.lane - b.lane);

  shown.forEach((l, k) => {
    const lane = k + 1;
    const mine = rows.flatMap((row, i) => (row.lane === lane ? [i] : []));
    const top = mine[0]!;
    const bottom = mine.at(-1)!;
    // Where it parted: the point it started from, else the first point older than its start.
    let fork = rows.findIndex(
      (row, i) => i > bottom && row.lane === 0 && row.point.version === l.from,
    );
    if (fork < 0) {
      fork = rows.findIndex(
        (row, i) => i > bottom && row.lane === 0 && row.point.time <= l.startedAt,
      );
    }
    const end = fork < 0 ? rows.length : fork;
    for (let i = top; i < end; i++)
      rows[i]!.lines.push({ lane, line: i === top ? 'start' : 'through' });
    if (fork >= 0) {
      rows[fork]!.lines.push({ lane, line: 'fork' });
      rows[fork]!.forks += 1;
    }
  });
  return rows;
}
