// A player's own summary: tournament matches and goals (team goals: who scored is not kept),
// places, events, and the time at the tables. Pure functions over the log and the event
// documents; the server reads those and caches the answer for a short while.
import type { TournamentPlace, UserStats } from '../api';
import { bracketPlaces, modeById } from '../engine/modes';
import { goals } from '../engine/result';
import { tournamentSport, unitOf } from '../engine/sports';
import { computeStandings } from '../engine/standings';
import type { Match, Tournament } from '../engine/types';
import { countsInStats, isActive, sideOf } from '../events';
import { casualStats } from '../games/games';
import { EVENT_TYPES, type EventType, type Game, type Id, type LogEvent, type PlayEvent } from '../types';

const MIN = 60_000;
/** The tournaments shown in the list (newest first); the counts cover all of them. */
export const STATS_TOURNAMENT_LIST = 20;

/** The log entries a player's table time is made of. */
export const SESSION_KINDS = ['approve', 'book', 'extend', 'shorten', 'end'] as const;

export interface Period {
  from?: number;
  to?: number;
}
const inPeriod = (at: number, p: Period) => (p.from === undefined || at >= p.from) && (p.to === undefined || at < p.to);

export interface TableSession {
  bookingId: Id;
  userId: Id;
  locationId: Id;
  tableId: Id;
  startsAt: number;
  minutes: number;
}

const positive = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);

/** Until when a booking could last: its booked time with the extensions, or until the event that took its table. */
function plannedEndOf(start: LogEvent, booking: LogEvent[]): number {
  let end = start.at + positive(start.data?.minutes) * MIN;
  for (const e of [...booking].sort((a, b) => a.at - b.at)) {
    if (e.kind === 'extend') end += positive(e.data?.minutes) * MIN;
    if (e.kind === 'shorten') end = Math.min(end, positive(e.data?.until) || end);
  }
  return end;
}

/**
 * The player's table sessions from the log (null: everybody's): each approved booking (or an old direct one), as
 * long as it lasted: until it was ended, otherwise its booked time with the extensions, or until
 * the event that took its table. One still running counts until now.
 */
export function sessionsOf(log: LogEvent[], userId: Id | null, now: number): TableSession[] {
  const byBooking = new Map<Id, LogEvent[]>();
  for (const e of log) {
    if ((userId !== null && e.userId !== userId) || !e.bookingId || !(SESSION_KINDS as readonly string[]).includes(e.kind)) continue;
    byBooking.set(e.bookingId, [...(byBooking.get(e.bookingId) ?? []), e]);
  }
  const out: TableSession[] = [];
  for (const [bookingId, es] of byBooking) {
    const start = es.filter((e) => e.kind === 'approve' || e.kind === 'book').sort((a, b) => a.at - b.at)[0];
    if (!start?.locationId || !start.tableId || !start.userId) continue;
    const plannedEnd = plannedEndOf(start, es);
    const ended = es.filter((e) => e.kind === 'end' && e.at >= start.at).sort((a, b) => a.at - b.at)[0];
    const end = Math.min(plannedEnd, ended?.at ?? plannedEnd, now);
    out.push({ bookingId, userId: start.userId, locationId: start.locationId, tableId: start.tableId, startsAt: start.at, minutes: Math.max(0, Math.round((end - start.at) / MIN)) });
  }
  return out.sort((a, b) => b.startsAt - a.startsAt);
}

/** The player's place in a finished tournament, if it has one (not in groups). */
export function placeOf(t: Tournament, userId: Id): number | null {
  if (t.status !== 'finished') return null;
  const mine = t.participants.find((p) => p.playerIds.includes(userId));
  if (!mine) return null;
  if (modeById(t.mode).bracket) return bracketPlaces(t).get(mine.id) ?? null;
  const st = computeStandings(t);
  if (new Set(st.map((r) => r.group ?? 0)).size > 1) return null;
  return st.find((r) => r.participantId === mine.id)?.rank ?? null;
}

/**
 * How a tournament match went for the player (goals only where goals are counted: 11 points at table tennis are none); null when it does not count: not played yet, a bye,
 * not theirs, or (as at the games, PLAN.md 16.4) against local players only.
 */
export function matchOutcome(t: Tournament, m: Match, userId: Id): { result: 'won' | 'lost' | 'drawn'; goalsFor: number; goalsAgainst: number } | null {
  if (m.status !== 'done' || m.bye || m.winner === null) return null;
  const side = sideOf(t, m.id, userId);
  if (side === null) return null;
  const other = new Set(m.sides[1 - side].participantIds);
  if (t.participants.filter((x) => other.has(x.id)).every((x) => x.playerIds.every((id) => id.startsWith('l:')))) return null;
  const [a, b] = unitOf(tournamentSport(t)) === 'goals' ? goals(m, t.settings) : [0, 0];
  return {
    result: m.winner === 'draw' ? 'drawn' : m.winner === side ? 'won' : 'lost',
    goalsFor: side === 0 ? a : b,
    goalsAgainst: side === 0 ? b : a,
  };
}

export interface StatsNames {
  location: (id: Id) => string | undefined;
  table: (locationId: Id, tableId: Id) => string | undefined;
}

/** Everything for the player's summary in a period (by the start of a session or an event). */
export function computeUserStats(
  userId: Id,
  log: LogEvent[],
  events: PlayEvent[],
  names: StatsNames,
  now: number,
  period: Period = {},
  /** The player's games at bookings (PLAN.md 16.4). */
  games: Game[] = [],
): UserStats {
  const matches = { played: 0, won: 0, lost: 0, drawn: 0, goalsFor: 0, goalsAgainst: 0 };
  const perType = new Map<EventType, { played: number; won: number }>();
  const tournaments: TournamentPlace[] = [];
  const byTable = new Map<string, { locationId: Id; tableId: Id; sessions: number; minutes: number; lastAt: number }>();
  const playedAt = (locationId: Id, tableId: Id, at: number, minutes?: number) => {
    const k = `${locationId}/${tableId}`;
    const x = byTable.get(k) ?? { locationId, tableId, sessions: 0, minutes: 0, lastAt: 0 };
    const own = minutes === undefined ? {} : { sessions: x.sessions + 1, minutes: x.minutes + minutes };
    byTable.set(k, { ...x, ...own, lastAt: Math.max(x.lastAt, at) });
  };
  let joined = 0;
  let attended = 0;

  for (const ev of events) {
    if (!inPeriod(ev.startsAt, period) || ev.status === 'draft' || ev.status === 'cancelled') continue;
    const p = ev.participants.find((x) => x.userId === userId);
    const counts = countsInStats(ev);
    const type = ev.booking ? 'other' : ev.type;
    let played = false;
    for (const t of ev.tournaments ?? []) {
      if (!t.participants.some((x) => x.playerIds.includes(userId))) continue;
      played = true;
      for (const m of t.matches) {
        if (m.status !== 'done' || m.bye || m.winner === null) continue;
        if (sideOf(t, m.id, userId) === null) continue;
        if (m.tableId) playedAt(ev.locationId, m.tableId, ev.startsAt);
        const o = counts ? matchOutcome(t, m, userId) : null;
        if (!o) continue;
        const sum = perType.get(type) ?? { played: 0, won: 0 };
        perType.set(type, { played: sum.played + 1, won: sum.won + (o.result === 'won' ? 1 : 0) });
        matches.played++;
        matches.goalsFor += o.goalsFor;
        matches.goalsAgainst += o.goalsAgainst;
        matches[o.result]++;
      }
      if (counts) tournaments.push({
        eventId: ev.id,
        eventName: ev.name,
        tournamentId: t.id,
        name: t.name,
        at: ev.startsAt,
        finished: t.status === 'finished',
        place: placeOf(t, userId),
        of: t.participants.length,
      });
    }
    // A booking's tournaments are no event one goes to.
    if (ev.booking) continue;
    if ((p && (isActive(p) || p.checkedInAt)) || played) joined++;
    if (p?.checkedInAt || played) attended++;
  }
  tournaments.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
  const places = tournaments.map((t) => t.place).filter((x): x is number => x !== null);

  const sessions = sessionsOf(log, userId, now).filter((s) => inPeriod(s.startsAt, period));
  const byLoc = new Map<Id, { sessions: number; minutes: number }>();
  for (const s of sessions) {
    const l = byLoc.get(s.locationId) ?? { sessions: 0, minutes: 0 };
    byLoc.set(s.locationId, { sessions: l.sessions + 1, minutes: l.minutes + s.minutes });
    playedAt(s.locationId, s.tableId, s.startsAt, s.minutes);
  }
  for (const g of games) if (inPeriod(g.at, period) && g.userIds.includes(userId)) playedAt(g.locationId, g.tableId, g.at);
  const casual = casualStats(
    games.filter((g) => inPeriod(g.at, period)),
    userId,
  );
  const most = <T extends { sessions: number; minutes: number }>(a: T, b: T) => b.sessions - a.sessions || b.minutes - a.minutes;

  return {
    matches,
    byType: EVENT_TYPES.flatMap((type) => (perType.has(type) ? [{ type, ...perType.get(type)! }] : [])),
    tournaments: {
      played: tournaments.length,
      wins: places.filter((x) => x === 1).length,
      podiums: places.filter((x) => x <= 3).length,
      best: places.length ? Math.min(...places) : null,
      list: tournaments.slice(0, STATS_TOURNAMENT_LIST),
    },
    events: { joined, attended },
    tables: {
      sessions: sessions.length,
      minutes: sessions.reduce((s, x) => s + x.minutes, 0),
      locations: [...byLoc]
        .map(([id, v]) => ({ id, name: names.location(id) ?? '?', ...v }))
        .sort(most),
      top: [...byTable.values()]
        .sort((a, b) => most(a, b) || b.lastAt - a.lastAt)
        .map((x) => ({ ...x, locationName: names.location(x.locationId) ?? '?', tableName: names.table(x.locationId, x.tableId) ?? '?' })),
    },
    casual: { played: casual.played, won: casual.won, lost: casual.lost, drawn: casual.drawn, goalsFor: casual.goalsFor, goalsAgainst: casual.goalsAgainst },
    lastPlayedAt: Math.max(0, sessions[0]?.startsAt ?? 0, tournaments[0]?.at ?? 0, casual.lastAt ?? 0) || null,
  };
}
