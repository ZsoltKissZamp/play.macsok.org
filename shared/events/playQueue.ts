// One queue for all the running tournaments of an event (PLAN.md 19): whichever table frees up
// gets the first match that can be played, whatever tournament it belongs to. Players may take
// a short break: their matches step back meanwhile, within limits. Pure functions over an event
// document; the server runs schedule() after every change of the event.
//
// The engine also puts matches on tables, but each tournament for itself (it does not know of
// the others): schedule() takes those off and decides on its own.
import type { PlayQueueRow, PlayQueueView } from '../api';
import type { Match, Tournament } from '../engine/types';
import { fail } from '../errors';
import type { EventBreak, Id, LocationDoc, PlayEvent } from '../types';
import { modelsOfMatch, type Place, placeFor, tableNameOf } from './tableChoice';

export const BREAK_MINUTES = [5, 10, 15] as const;
/** Breaks a player may ask for, per tournament (the organizer may give more). */
export const MAX_BREAKS = 2;
/** A match steps back for a break at most this many turns (a turn: each of its tournament's tables once)… */
export const MAX_TURNS = 3;
/** …or this long; then the next free table is its own, whoever is missing. */
export const MAX_WAIT_MS = 15 * 60_000;
const NEXT_SHOWN = 5;

interface Ref {
  t: Tournament;
  m: Match;
}

const running = (ev: PlayEvent) => (ev.tournaments ?? []).filter((t) => t.status === 'running');
const playable = (m: Match) => m.status === 'pending' && !m.bye && m.sides.every((s) => s.participantIds.length > 0);

/** Every match that could be played now, by id. */
function openMatches(ev: PlayEvent): Map<Id, Ref> {
  const out = new Map<Id, Ref>();
  for (const t of running(ev)) for (const m of t.matches) if (playable(m)) out.set(m.id, { t, m });
  return out;
}

/** The users who play in a match. */
export function playersOf({ t, m }: Ref): Id[] {
  const ids = new Set(m.sides.flatMap((s) => s.participantIds));
  return t.participants.filter((p) => ids.has(p.id)).flatMap((p) => p.playerIds);
}

/** Which match is on which table (to compare with after a change). */
export function tablesNow(ev: PlayEvent): Map<Id, Id> {
  const out = new Map<Id, Id>();
  for (const { m } of openMatches(ev).values()) if (m.tableId) out.set(m.id, m.tableId);
  return out;
}

/** The matches that got a table since `before` (they had none), with their players. */
export function calledSince(ev: PlayEvent, before: Map<Id, Id>): Array<{ matchId: Id; tournamentId: Id; tableId: Id; otherTableId?: Id; players: Id[]; names: string[] }> {
  return [...openMatches(ev).values()]
    .filter(({ m }) => m.tableId && !before.has(m.id))
    .map((r) => ({
      matchId: r.m.id,
      tournamentId: r.t.id,
      tableId: r.m.tableId!,
      otherTableId: r.m.otherTableId,
      players: playersOf(r),
      names: r.m.sides.map((s) => s.participantIds.map((id) => r.t.participants.find((p) => p.id === id)?.name ?? '?').join(' & ')),
    }));
}

const activeBreak = (ev: PlayEvent, userId: Id, now: number): EventBreak | undefined =>
  ev.breaks?.find((b) => b.userId === userId && !b.endedAt && b.until > now);

const awayFrom = (ev: PlayEvent, r: Ref, now: number) => playersOf(r).filter((id) => activeBreak(ev, id, now));

/** It stepped back as much as it may (or the organizer called it): no more waiting for anyone. */
function dueAnyway(ev: PlayEvent, { t, m }: Ref, now: number): boolean {
  const s = ev.skips?.[m.id];
  return !!s && (!!s.called || s.n >= MAX_TURNS * Math.max(1, t.tableIds.length) || now - s.at >= MAX_WAIT_MS);
}

/** Entered by one side already: it has been played, it only waits for the other side. */
const reported = (ev: PlayEvent, m: Match) => !!ev.matchReports?.some((r) => r.matchId === m.id);

/**
 * New matches into the queue, each tournament in its own order, the tournaments taking turns:
 * a tournament's k-th match comes after the others' k-th ones.
 */
function enqueue(queue: Id[], open: Map<Id, Ref>, id: Id) {
  const of = (x: Id) => open.get(x)!.t.id;
  const tid = of(id);
  // Those on a table now count as the first ones.
  const seen = new Map<Id, number>();
  for (const { t, m } of open.values()) if (m.tableId) seen.set(t.id, (seen.get(t.id) ?? 0) + 1);
  const mine = (seen.get(tid) ?? 0) + queue.filter((x) => of(x) === tid).length;
  let at = queue.length;
  for (let i = 0; i < queue.length; i++) {
    const u = of(queue[i]);
    const k = (seen.get(u) ?? 0) + 1;
    seen.set(u, k);
    if (u !== tid && k > mine + 1 && (seen.get(tid) ?? 0) === mine) {
      at = i;
      break;
    }
  }
  queue.splice(at, 0, id);
}

/**
 * Brings the tables and the queue up to date. `before`: the matches on tables before the change
 * (those stay where they are; what the engine just put on a table is decided here instead).
 */
export function schedule(ev: PlayEvent, now: number, before: Map<Id, Id> = tablesNow(ev)) {
  const ts = running(ev);
  if (!ts.length) {
    // Nothing is played: who had a break when is nobody's business any more.
    delete ev.queue;
    delete ev.skips;
    delete ev.breaks;
    return;
  }
  for (const b of ev.breaks ?? []) if (!b.endedAt && b.until <= now) b.endedAt = b.until;
  const open = openMatches(ev);
  const busyTables = new Set<Id>();
  const busyPeople = new Set<Id>();
  const isFree = (table: Id) => !busyTables.has(table);
  const take = (r: Ref, { tableId, otherTableId }: Place) => {
    r.m.tableId = tableId;
    busyTables.add(tableId);
    if (otherTableId) {
      r.m.otherTableId = otherTableId;
      busyTables.add(otherTableId);
    }
    playersOf(r).forEach((id) => busyPeople.add(id));
  };

  // Who stays at a table, and who goes back to the front of the queue.
  const back: Id[] = [];
  for (const r of open.values()) {
    const table = before.get(r.m.id);
    const was = r.m.tableId;
    const other = r.m.otherTableId;
    r.m.tableId = null;
    delete r.m.otherTableId;
    // Without its table it is not being played; one whose result was taken back has been.
    const stop = () => void (r.m.endedAt || delete r.m.startedAt);
    if (!table) {
      stop();
      continue;
    }
    const stays =
      was === table &&
      r.t.tableIds.includes(table) &&
      isFree(table) &&
      !playersOf(r).some((id) => busyPeople.has(id)) &&
      (!!r.m.startedAt || reported(ev, r.m) || dueAnyway(ev, r, now) || !awayFrom(ev, r, now).length);
    // Its second table was taken out of the tournament: it goes on at the first.
    if (stays) take(r, { tableId: table, otherTableId: other && r.t.tableIds.includes(other) && isFree(other) ? other : undefined });
    else {
      stop();
      back.push(r.m.id);
    }
  }
  const waits = (id: Id) => !!open.get(id) && !open.get(id)!.m.tableId;
  const kept = [...new Set(ev.queue ?? [])].filter(waits);
  const queue = [...back.filter((id) => !kept.includes(id)), ...kept];
  for (const t of ts)
    for (const m of t.matches.filter((x) => open.has(x.id)).sort((a, b) => a.round - b.round))
      if (waits(m.id) && !queue.includes(m.id)) enqueue(queue, open, m.id);

  // Free tables, in order: each gets the first match that can be played on it.
  const skips = Object.fromEntries(Object.entries(ev.skips ?? {}).filter(([id]) => open.has(id)));
  ev.skips = skips;
  for (const table of new Set(ts.flatMap((t) => t.tableIds))) {
    if (!isFree(table)) continue;
    const passed: Id[] = [];
    for (const id of queue) {
      const r = open.get(id)!;
      if (!r.t.tableIds.includes(table) || playersOf(r).some((p) => busyPeople.has(p))) continue;
      const place = placeFor(ev, r.t, r.m, table, isFree, !!skips[id]?.called);
      if (!place) continue;
      if (awayFrom(ev, r, now).length && !dueAnyway(ev, r, now)) {
        passed.push(id);
        continue;
      }
      take(r, place);
      // Called by the organizer and all here: from now on a break counts as ever.
      if (skips[id]?.called && !awayFrom(ev, r, now).length) delete skips[id].called;
      queue.splice(queue.indexOf(id), 1);
      // Only those who were really overtaken have stepped back.
      for (const p of passed) skips[p] = { ...(skips[p] ?? { at: now }), n: (skips[p]?.n ?? 0) + 1 };
      break;
    }
  }
  ev.queue = queue;
}

/** Something changed by itself since: a break is over, or the event predates the common queue. */
export const scheduleDue = (ev: PlayEvent, now: number): boolean =>
  running(ev).length > 0 && (!ev.queue || !!ev.breaks?.some((b) => !b.endedAt && b.until <= now));

// ------------------------------------------------------------------ breaks

const playsIn = (ev: PlayEvent, userId: Id) => running(ev).filter((t) => t.participants.some((p) => p.playerIds.includes(userId)));

/** How many more breaks the player may ask for: as many as in the tournament with the most left. */
export function breaksLeft(ev: PlayEvent, userId: Id): number {
  const used = (tid: Id) => (ev.breaks ?? []).filter((b) => b.userId === userId && !b.staff && b.tournamentIds.includes(tid)).length;
  return Math.max(0, ...playsIn(ev, userId).map((t) => MAX_BREAKS - used(t.id)));
}

/** A player asks for a break, or the organizer gives one (that one does not count). */
export function takeBreak(ev: PlayEvent, userId: Id, minutes: unknown, now: number, staff = false) {
  if (!BREAK_MINUTES.includes(minutes as 5)) fail('err_bad_request');
  const ts = playsIn(ev, userId);
  if (!ts.length) fail('err_break_none');
  if (activeBreak(ev, userId, now)) fail('err_break_on');
  if (!staff && !breaksLeft(ev, userId)) fail('err_break_limit');
  ev.breaks = [
    ...(ev.breaks ?? []),
    { userId, at: now, until: now + (minutes as number) * 60_000, tournamentIds: ts.map((t) => t.id), ...(staff ? { staff: true as const } : {}) },
  ];
}

export function endBreak(ev: PlayEvent, userId: Id, now: number) {
  const b = activeBreak(ev, userId, now);
  if (b) b.endedAt = now;
}

// ------------------------------------------------------------------ the organizer moves matches

/** "Next": to the front; it gets the next free table even if someone is on a break. */
export function callMatch(ev: PlayEvent, matchId: Id, now: number) {
  const queue = ev.queue ?? [];
  if (!queue.includes(matchId)) fail('err_queue_gone');
  ev.queue = [matchId, ...queue.filter((x) => x !== matchId)];
  ev.skips = { ...ev.skips, [matchId]: { n: 0, at: now, ...ev.skips?.[matchId], called: true } };
}

/** "Later": one place back; from a table, the next match that can be played there takes over. */
export function postponeMatch(ev: PlayEvent, matchId: Id, now: number) {
  const open = openMatches(ev);
  const r = open.get(matchId) ?? fail('err_queue_gone');
  const queue = [...(ev.queue ?? [])];
  const table = r.m.tableId;
  if (table) {
    const busy = new Set([...open.values()].filter((x) => x.m.tableId && x.m.id !== matchId).flatMap(playersOf));
    const next =
      queue.find((id) => {
        const x = open.get(id);
        return (
          !!x &&
          x.t.tableIds.includes(table) &&
          !playersOf(x).some((p) => busy.has(p)) &&
          !!placeFor(ev, x.t, x.m, table, () => true, !!ev.skips?.[id]?.called) &&
          (dueAnyway(ev, x, now) || !awayFrom(ev, x, now).length)
        );
      }) ?? fail('err_queue_no_other');
    r.m.tableId = null;
    delete r.m.otherTableId;
    ev.queue = [next, matchId, ...queue.filter((x) => x !== next)];
  } else {
    const i = queue.indexOf(matchId);
    if (i < 0) fail('err_queue_gone');
    if (i === queue.length - 1) fail('err_queue_no_other');
    [queue[i], queue[i + 1]] = [queue[i + 1], queue[i]];
    ev.queue = queue;
  }
  if (ev.skips?.[matchId]) delete ev.skips[matchId].called;
}

// ------------------------------------------------------------------ what people see

/** For logged-in viewers, while something is played: the tables, the next matches, the breaks. */
export function queueView(ev: PlayEvent, loc: LocationDoc, viewerId: Id, canManage: boolean, now: number): PlayQueueView | undefined {
  if (!running(ev).length) return undefined;
  const open = openMatches(ev);
  const names = new Map(ev.participants.map((p) => [p.userId, p.name]));
  const name = (id: Id) => names.get(id) ?? '?';
  const row = (r: Ref): PlayQueueRow => {
    const away = awayFrom(ev, r, now);
    const tableName = tableNameOf(r.m, (id) => loc.tables.find((x) => x.id === id)?.name);
    const models = tableName || ev.skips?.[r.m.id]?.called ? [] : modelsOfMatch(ev, r.t, r.m);
    return {
      tournamentId: r.t.id,
      tournamentName: r.t.name,
      matchId: r.m.id,
      sides: r.m.sides.map((s) => s.participantIds.map((id) => r.t.participants.find((p) => p.id === id)?.name ?? '?').join(' & ')) as [string, string],
      ...(tableName ? { tableName } : {}),
      ...(models.length ? { tableModels: models } : {}),
      ...(r.m.startedAt && !r.m.endedAt ? { startedAt: r.m.startedAt } : {}),
      away: away.map(name),
      overdue: away.length > 0 && dueAnyway(ev, r, now),
      mine: playersOf(r).includes(viewerId),
    };
  };
  const waiting = (ev.queue ?? []).flatMap((id) => open.get(id) ?? []).filter((r) => !r.m.tableId);
  const plays = playsIn(ev, viewerId).length > 0;
  const people = [...new Set(running(ev).flatMap((t) => t.participants.flatMap((p) => p.playerIds)))];
  return {
    several: running(ev).length > 1,
    now: [...open.values()].filter((r) => r.m.tableId).map(row),
    // Organizers move them, so they see them all; a player's own next one is always there.
    next: waiting.map((r, i) => ({ ...row(r), position: i + 1 })).filter((_, i, all) => canManage || i < NEXT_SHOWN || all.findIndex((y) => y.mine) === i),
    waiting: waiting.length,
    plays,
    breakUntil: activeBreak(ev, viewerId, now)?.until,
    breaksLeft: plays ? breaksLeft(ev, viewerId) : 0,
    breaks: (ev.breaks ?? []).filter((b) => !b.endedAt && b.until > now).map((b) => ({ userId: b.userId, name: name(b.userId), until: b.until })),
    people: canManage ? people.map((id) => ({ userId: id, name: name(id) })).sort((a, b) => a.name.localeCompare(b.name)) : undefined,
  };
}
