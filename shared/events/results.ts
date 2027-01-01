// The day: results entered by the players and the organizers, and who plays where.
import type { NowView, PlayEventView } from '../api';
import { positionOf, sideLabel } from '../engine/positions';
import { evaluateSets, rulesAt } from '../engine/result';
import { canEditMatch, clearResult, recordResult, waitsForStart } from '../engine/tournament';
import type { SetScore, Tournament } from '../engine/types';
import { Fail, fail } from '../errors';
import type { Id, LocationDoc, MatchReport, PlayEvent, ResultConfirm } from '../types';
import { tableNameOf } from './tableChoice';
import { changeTournament, openForPlay, tournamentOf } from './tournaments';

const sameSets = (x: SetScore[], y: SetScore[]) => x.length === y.length && x.every((s, i) => s.a === y[i].a && s.b === y[i].b);

/** The user's side in a match (0 or 1), or null when they do not play in it. */
export function sideOf(t: Tournament, matchId: Id, userId: Id): 0 | 1 | null {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m) return null;
  const mine = new Set(t.participants.filter((p) => p.playerIds.includes(userId)).map((p) => p.id));
  const i = m.sides.findIndex((s) => s.participantIds.some((id) => mine.has(id)));
  return i === 0 || i === 1 ? i : null;
}

export const reportsOf = (ev: PlayEvent, tid: Id, matchId?: Id) =>
  (ev.matchReports ?? []).filter((r) => r.tournamentId === tid && (!matchId || r.matchId === matchId));

/** Both sides entered a result and they differ, and no staff decided yet. */
export function disputedMatches(ev: PlayEvent, tid: Id): Id[] {
  const out = new Set<Id>();
  const byMatch = new Map<Id, MatchReport[]>();
  for (const r of reportsOf(ev, tid)) byMatch.set(r.matchId, [...(byMatch.get(r.matchId) ?? []), r]);
  for (const [id, rs] of byMatch) {
    if (rs.some((r) => r.side === null)) continue;
    const a = rs.filter((r) => r.side === 0).at(-1);
    const b = rs.filter((r) => r.side === 1).at(-1);
    if (a && b && !sameSets(a.sets, b.sets)) out.add(id);
  }
  return [...out];
}

export type ReportOutcome = 'recorded' | 'confirmed' | 'disputed';

/** The event's rule for players' results (both sides by default). */
export const resultConfirmOf = (ev: PlayEvent): ResultConfirm => ev.resultConfirm ?? 'both';

/**
 * Someone enters a match result. Staff: it counts, and settles any dispute. A player (only
 * their own match, once it was started, while it can be changed), by the event's rule:
 *  both:   the entry waits until the other side enters the same score (then it counts); another
 *          score makes it disputed, for staff. A side may correct its entry until the other answers.
 *  single: the first entry counts, and players cannot change it afterwards.
 */
export function reportResult(
  ev: PlayEvent,
  tid: Id,
  matchId: Id,
  user: { id: Id; name: string },
  sets: SetScore[],
  staff: boolean,
  now: number,
): ReportOutcome {
  openForPlay(ev);
  const t = tournamentOf(ev, tid);
  const m = t.matches.find((x) => x.id === matchId) ?? fail('err_no_match');
  const side = staff ? null : sideOf(t, matchId, user.id);
  if (!staff && side === null) fail('err_not_your_match', 403);
  if (t.status !== 'running' || !canEditMatch(t, m)) fail('err_locked');
  if (!staff && waitsForStart(t, m)) fail('err_match_not_started');
  const check = evaluateSets(sets, rulesAt(t, m));
  if (!check.ok) throw new Fail(check.error!.key, 400, check.error!.params);
  const others = (ev.matchReports ?? []).filter((r) => !(r.tournamentId === tid && r.matchId === matchId));
  const old = reportsOf(ev, tid, matchId);
  const report: MatchReport = { tournamentId: tid, matchId, userId: user.id, name: user.name, side, sets, at: now };
  // The first entry stops the clock, whether it has to be confirmed or not; a correction does not.
  if (m.startedAt) m.endedAt ??= now;
  const record = () => changeTournament(ev, tid, (x) => recordResult(x, matchId, sets), now);

  if (staff) {
    record();
    ev.matchReports = [...others, report];
    return 'recorded';
  }
  if (old.some((r) => r.side === null)) fail('err_result_confirmed');
  if (resultConfirmOf(ev) === 'single') {
    // One entry is enough: whoever is first decides, staff correct it.
    if (old.length || m.status === 'done') fail('err_result_confirmed');
    record();
    ev.matchReports = [...others, report];
    return 'recorded';
  }
  const theirs = old.filter((r) => r.side !== side).at(-1);
  const mine = old.filter((r) => r.side === side).at(-1);
  if (theirs && mine && sameSets(theirs.sets, mine.sets)) fail('err_result_confirmed'); // both agreed: only staff change it now
  ev.matchReports = [...others, ...old.filter((r) => r.side !== side), report];
  if (!theirs) {
    // Only local players on the other side: nobody there could confirm it.
    const other = new Set(m.sides[1 - side!].participantIds);
    if (t.participants.filter((p) => other.has(p.id)).every((p) => p.playerIds.every((id) => id.startsWith('l:')))) record();
    return 'recorded'; // else waits for the other side
  }
  if (!sameSets(theirs.sets, sets)) return 'disputed';
  if (m.status !== 'done' || !sameSets(m.sets, sets)) record();
  return 'confirmed';
}

/**
 * Admins and local admins switch the rule any time (the event, its link and QR code stay).
 * Switching to single: entries still waiting for the other side count from now on.
 */
export function setResultConfirm(ev: PlayEvent, mode: ResultConfirm, now: number): number {
  if (resultConfirmOf(ev) === mode) return 0;
  ev.resultConfirm = mode;
  ev.updatedAt = now;
  if (mode !== 'single' || (ev.status !== 'published' && ev.status !== 'finished')) return 0;
  let applied = 0;
  for (const t0 of ev.tournaments ?? []) {
    if (t0.status !== 'running') continue;
    const waiting = new Set(disputedMatches(ev, t0.id));
    for (const m0 of [...t0.matches].sort((a, b) => a.round - b.round)) {
      const rs = reportsOf(ev, t0.id, m0.id);
      if (!rs.length || waiting.has(m0.id) || rs.some((r) => r.side === null)) continue;
      const t = tournamentOf(ev, t0.id);
      const m = t.matches.find((x) => x.id === m0.id);
      const last = rs.at(-1)!;
      if (!m || m.status === 'done' || !canEditMatch(t, m) || !evaluateSets(last.sets, rulesAt(t, m)).ok) continue;
      changeTournament(ev, t.id, (x) => recordResult(x, m.id, last.sets), now);
      applied++;
    }
  }
  return applied;
}

/** Staff take a result back: the match is open again, its entries are gone. */
export function clearMatch(ev: PlayEvent, tid: Id, matchId: Id, now: number) {
  changeTournament(ev, tid, (x) => clearResult(x, matchId), now);
  ev.matchReports = (ev.matchReports ?? []).filter((r) => !(r.tournamentId === tid && r.matchId === matchId));
}

/**
 * An organizer replaces a match's result, or clears it (`next` is empty). `seen`: the one they had in
 * front of them. If another one counts by now, they are told instead: it is not lost without a word.
 */
export function checkResultSeen(ev: PlayEvent, tid: Id, matchId: Id, seen: SetScore[], next: SetScore[]) {
  const m = tournamentOf(ev, tid).matches.find((x) => x.id === matchId);
  if (m?.status !== 'done' || sameSets(m.sets, seen) || sameSets(m.sets, next)) return;
  throw new Fail('err_result_changed', 409, { score: m.sets.map((s) => `${s.a}:${s.b}`).join(', ') });
}

/** A new round waits for the disputes to be settled. */
export function checkNoDisputes(ev: PlayEvent, tid: Id) {
  if (disputedMatches(ev, tid).length) fail('err_disputed');
}

/** The user's match now in a running tournament: the first one of theirs that is waiting. */
function myMatchIn(t: Tournament, loc: LocationDoc, userId: Id, queue: Id[] = []): PlayEventView['myMatch'] {
  const place = (id: Id) => (queue.includes(id) ? queue.indexOf(id) : queue.length);
  const m = t.matches
    .filter((x) => x.status === 'pending' && !x.bye && x.sides.every((s) => s.participantIds.length) && sideOf(t, x.id, userId) !== null)
    .sort((a, b) => Number(!!b.tableId) - Number(!!a.tableId) || place(a.id) - place(b.id) || a.round - b.round)[0];
  if (!m) return undefined;
  const opponent = sideLabel(t, m.sides[1 - sideOf(t, m.id, userId)!]);
  const position = positionOf(t, m, userId);
  return {
    tournamentId: t.id,
    tournamentName: t.name,
    matchId: m.id,
    tableName: tableNameOf(m, (id) => loc.tables.find((x) => x.id === id)?.name),
    opponent,
    ...(position ? { position } : {}),
    ...(m.otherTableId ? { firstTable: loc.tables.find((x) => x.id === m.tableId)?.name ?? '?' } : {}),
    ...(m.tableId && waitsForStart(t, m) ? { toStart: true as const } : {}),
    ...(m.startedAt ? { startedAt: m.startedAt } : {}),
  };
}

/** The viewer's match now: one on a table first, then the one called next, in any running tournament. */
export function myMatch(ev: PlayEvent, loc: LocationDoc, userId: Id): PlayEventView['myMatch'] {
  const queue = ev.queue ?? [];
  return (ev.tournaments ?? [])
    .flatMap((t) => (t.status === 'running' && myMatchIn(t, loc, userId, queue)) || [])
    .sort((a, b) => Number(!!b.tableName) - Number(!!a.tableName) || queue.indexOf(a.matchId) - queue.indexOf(b.matchId))[0];
}

/** A tournament may run past the event's end; one nobody closed is not "now" for ever. */
export const OVERRUN_MS = 6 * 60 * 60_000;

/** The running tournaments of a published event the user plays in. */
export function tournamentsNow(ev: PlayEvent, loc: LocationDoc, userId: Id, now: number): NowView[] {
  if (ev.status !== 'published' || now >= ev.endsAt + OVERRUN_MS) return [];
  return (ev.tournaments ?? [])
    .filter((t) => t.status === 'running' && t.participants.some((p) => p.playerIds.includes(userId)))
    .map((t) => {
      const m = myMatchIn(t, loc, userId, ev.queue);
      return {
        kind: 'tournament',
        locationName: loc.name,
        eventId: ev.id,
        tournamentId: t.id,
        eventName: ev.name,
        name: t.name,
        ...(m ? { match: { tableName: m.tableName, opponent: m.opponent } } : {}),
      };
    });
}
