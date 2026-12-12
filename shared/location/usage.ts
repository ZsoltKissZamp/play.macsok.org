// How much a location's tables are booked: by table, and by the day of the week and the hour.
// Pure, over the log; no names in it.
import type { UsageRes } from '../api';
import { sessionsOf } from '../account/stats';
import type { Id, LogEvent } from '../types';
import { eachHour } from './hours';

const MIN = 60_000;
/** The periods to choose from: so many days back. */
export const USAGE_DAYS = [7, 30, 90] as const;

export function usageOf(
  log: LogEvent[],
  tables: Array<{ id: Id; name: string; active: boolean }>,
  tz: string,
  from: number,
  to: number,
): Omit<UsageRes, 'serverNow'> {
  const sessions = sessionsOf(log, null, to).filter((s) => s.startsAt >= from);
  const byTable = new Map<Id, { sessions: number; minutes: number }>();
  const used = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const span = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  eachHour(from, to, tz, (day, hour, ms) => (span[day][hour] += ms));
  for (const s of sessions) {
    const t = byTable.get(s.tableId) ?? { sessions: 0, minutes: 0 };
    byTable.set(s.tableId, { sessions: t.sessions + 1, minutes: t.minutes + s.minutes });
    eachHour(s.startsAt, s.startsAt + s.minutes * MIN, tz, (day, hour, ms) => (used[day][hour] += ms));
  }
  // A table taken out of use counts while it has bookings in the period.
  const shown = tables.filter((t) => t.active || byTable.has(t.id));
  const grid = used.map((hours, d) => hours.map((ms, h) => (span[d][h] && shown.length ? Math.min(1, ms / (span[d][h] * shown.length)) : 0)));
  return {
    from,
    sessions: sessions.length,
    minutes: sessions.reduce((n, s) => n + s.minutes, 0),
    players: new Set(sessions.map((s) => s.userId)).size,
    tables: shown
      .map((t) => ({ id: t.id, name: t.name, ...(byTable.get(t.id) ?? { sessions: 0, minutes: 0 }) }))
      .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, undefined, { numeric: true })),
    grid,
  };
}
