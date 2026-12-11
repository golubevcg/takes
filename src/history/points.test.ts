import { describe, expect, it } from 'vitest';
import type { SessionPoint, Snapshot } from '../document/store';
import { formatAgo, formatSpan, formatWhen, historyRows, listPoints, pointLabel } from './points';

const now = new Date(2026, 11, 6, 16, 0).getTime(); // 6 Dec 2026, 16:00
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime();

const session = (start: number, end: number, extra: Partial<SessionPoint> = {}): SessionPoint => ({
  version: `v${end}`,
  start,
  end,
  label: null,
  author: '1',
  current: false,
  ...extra,
});
const snapshot = (name: string, createdAt: number, draft: number | null = null): Snapshot => ({
  id: name,
  name,
  draft,
  version: `s${createdAt}`,
  createdAt,
  author: '1',
  branch: null,
  merged: null,
  combined: [],
});

describe('listPoints', () => {
  it('lists snapshots and finished sessions, newest first', () => {
    const points = listPoints(
      [{ ...snapshot('First draft complete', at(2, 10), 1), version: `v${at(2, 9, 30)}` }],
      [
        session(at(1, 9), at(1, 9), { label: 'Imported from Pilot.fountain' }),
        session(at(1, 14), at(1, 15)),
        session(at(2, 8), at(2, 9, 30)), // ends with "First draft complete"
        session(at(5, 20), at(5, 22)),
        session(at(6, 14), at(6, 15, 59), { current: true }),
      ],
    );
    expect(points.map((p) => p.title)).toEqual([
      'Edited',
      'First draft complete',
      'Edited',
      'Imported from Pilot.fountain',
    ]);
  });

  it('leaves out a session that a snapshot kept as it ended', () => {
    const points = listPoints(
      [{ ...snapshot('Table read notes', at(5, 22, 5)), version: `v${at(5, 22)}` }],
      [session(at(5, 20), at(5, 22)), session(at(6, 9), at(6, 10))],
    );
    expect(points.map((p) => p.title)).toEqual(['Edited', 'Table read notes']);
  });
});

describe('branches in the list', () => {
  const point = (title: string, time: number, version = `v${time}`) =>
    listPoints([{ ...snapshot(title, time), version }], [])[0]!;

  it('hides the sessions combined into a snapshot', () => {
    const points = listPoints(
      [{ ...snapshot('Act one', at(5, 22)), combined: [`v${at(4, 10)}`] }],
      [session(at(4, 9), at(4, 10)), session(at(3, 9), at(3, 10))],
    );
    expect(points.map((p) => [p.title, p.combined])).toEqual([
      ['Act one', 2],
      ['Edited', undefined],
    ]);
  });

  it("draws another branch's points on a lane, from where it parted", () => {
    const main = [
      point('Tightened', at(6, 2)),
      point('Restructure', at(3, 9)),
      point('First', at(1, 9)),
    ];
    const alt = [point('Storm ending', at(5, 9)), point('Cut the funeral', at(4, 9))];
    const rows = historyRows(main, [
      { branch: 'alt', points: alt, from: main[1]!.version, startedAt: at(3, 10) },
    ]);
    expect(rows.map((r) => [r.point.title, r.lane, r.lines, r.forks])).toEqual([
      ['Tightened', 0, [], 0],
      ['Storm ending', 1, [{ lane: 1, line: 'start' }], 0],
      ['Cut the funeral', 1, [{ lane: 1, line: 'through' }], 0],
      ['Restructure', 0, [{ lane: 1, line: 'fork' }], 1],
      ['First', 0, [], 0],
    ]);
    expect(rows[1]!.branch).toBe('alt');
  });

  it('places a lane by time when it parted between points, and skips empty ones', () => {
    const main = [point('Later', at(6, 2)), point('Earlier', at(2, 9))];
    const rows = historyRows(main, [
      { branch: null, points: [point('On main', at(5, 9))], from: 'unlisted', startedAt: at(3, 1) },
      { branch: 'idle', points: [], from: null, startedAt: at(1, 1) },
    ]);
    expect(rows.map((r) => [r.point.title, r.lane, r.lines.map((l) => l.line)])).toEqual([
      ['Later', 0, []],
      ['On main', 1, ['start']],
      ['Earlier', 0, ['fork']],
    ]);
  });
});

describe('times', () => {
  const locale = 'en-GB';
  it('words points for the list', () => {
    expect(formatWhen(at(6, 2, 40), now, locale)).toBe('Today, 02:40');
    expect(formatWhen(at(5, 23, 12), now, locale)).toBe('Yesterday, 23:12');
    expect(formatWhen(at(2, 9), now, locale)).toBe('2 Dec');
    expect(formatWhen(new Date(2025, 10, 19).getTime(), now, locale)).toBe('19 Nov 2025');
    expect(formatSpan(at(6, 14, 5), at(6, 15, 20), now, locale)).toBe('Today, 14:05–15:20');
    expect(formatSpan(at(6, 14, 5), at(6, 14, 5), now, locale)).toBe('Today, 14:05');
  });

  it('says how long ago something was saved', () => {
    expect(formatAgo(now - 20_000, now)).toBe('just now');
    expect(formatAgo(now - 60_000, now)).toBe('1 min ago');
    expect(formatAgo(now - 3 * 3600_000, now)).toBe('3 h ago');
  });

  it('names points for the compare bar', () => {
    const [draft] = listPoints([snapshot('Second pass', at(4, 9), 2)], []);
    expect(pointLabel(draft!, now, locale)).toBe('Draft 2 · Second pass');
    expect(pointLabel(null)).toBe('Now');
  });
});
