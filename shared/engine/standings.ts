import type { Id, Match, Tournament } from './types';
import { goals } from './result';
import { setsDecide } from './sports';

export interface StandingRow {
  participantId: Id;
  name: string;
  group?: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  /** Sets won less sets lost. */
  sets: number;
  points: number;
  byes: number;
  /** Sum of opponents' points (Swiss tie-break). */
  buchholz: number;
  /** last_one_standing */
  lives?: number;
  /** last_one_standing: round in which the player ran out of lives. */
  outInRound?: number;
  rank: number;
}

const blank = (participantId: Id, name: string): StandingRow => ({
  participantId,
  name,
  played: 0,
  won: 0,
  drawn: 0,
  lost: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  sets: 0,
  points: 0,
  byes: 0,
  buchholz: 0,
  rank: 0,
});

/** Matches that count for the standings (finished, not in an elimination bracket). */
function countedMatches(t: Tournament): Match[] {
  return t.matches.filter((m) => m.status === 'done' && !m.bracket);
}

export function computeStandings(t: Tournament): StandingRow[] {
  const rows = new Map<Id, StandingRow>();
  for (const p of t.participants) rows.set(p.id, blank(p.id, p.name));
  const opponents = new Map<Id, Id[]>();
  const { settings } = t;

  for (const m of countedMatches(t)) {
    if (m.bye) {
      const side = m.sides[0].participantIds.length ? m.sides[0] : m.sides[1];
      for (const id of side.participantIds) {
        const r = rows.get(id);
        if (!r) continue;
        r.byes++;
        if (settings.rateByes) {
          r.played++;
          r.won++;
          r.points += settings.pointsWin;
        }
      }
      continue;
    }
    const [ga, gb] = goals(m, settings);
    const sets = m.sets.reduce((n, s) => n + Math.sign(s.a - s.b), 0);
    m.sides.forEach((side, i) => {
      const other = m.sides[1 - i];
      for (const id of side.participantIds) {
        const r = rows.get(id);
        if (!r) continue;
        r.played++;
        r.goalsFor += i === 0 ? ga : gb;
        r.goalsAgainst += i === 0 ? gb : ga;
        r.sets += i === 0 ? sets : -sets;
        if (m.winner === 'draw') {
          r.drawn++;
          r.points += settings.pointsDraw;
        } else if (m.winner === i) {
          r.won++;
          r.points += settings.pointsWin;
        } else {
          r.lost++;
        }
        const opp = opponents.get(id) ?? [];
        opp.push(...other.participantIds);
        opponents.set(id, opp);
      }
    });
  }

  for (const r of rows.values()) {
    r.buchholz = (opponents.get(r.participantId) ?? []).reduce((sum, o) => sum + (rows.get(o)?.points ?? 0), 0);
  }

  if (t.mode === 'last_one_standing') applyLives(t, rows);
  if (t.mode === 'round_robin' && t.options.groups > 1) {
    for (const m of t.matches) {
      if (m.group === undefined) continue;
      for (const side of m.sides) for (const id of side.participantIds) {
        const r = rows.get(id);
        if (r) r.group = m.group;
      }
    }
  }

  const list = [...rows.values()];
  const cmp = compareRows(t);
  const seed = new Map(t.participants.map((p) => [p.id, p.seed]));
  // Display order: sporting criteria first, then the starting order.
  list.sort((a, b) => cmp(a, b) || (seed.get(a.participantId) ?? 0) - (seed.get(b.participantId) ?? 0));
  // Rank within group (or overall); rows equal on every criterion share a rank.
  const byGroup = new Map<number, StandingRow[]>();
  for (const r of list) {
    const g = r.group ?? 0;
    byGroup.set(g, [...(byGroup.get(g) ?? []), r]);
  }
  for (const groupRows of byGroup.values()) {
    groupRows.forEach((r, i) => {
      r.rank = i > 0 && cmp(groupRows[i - 1], r) === 0 ? groupRows[i - 1].rank : i + 1;
    });
  }
  return list;
}

/** Sporting order only (0 = tied). */
function compareRows(t: Tournament) {
  const bySets = setsDecide(t);
  return (a: StandingRow, b: StandingRow): number => {
    if ((a.group ?? 0) !== (b.group ?? 0)) return (a.group ?? 0) - (b.group ?? 0);
    if (t.mode === 'last_one_standing') {
      const aliveA = (a.lives ?? 0) > 0 ? 1 : 0;
      const aliveB = (b.lives ?? 0) > 0 ? 1 : 0;
      if (aliveA !== aliveB) return aliveB - aliveA;
      if ((a.outInRound ?? 0) !== (b.outInRound ?? 0)) return (b.outInRound ?? 0) - (a.outInRound ?? 0);
      if ((a.lives ?? 0) !== (b.lives ?? 0)) return (b.lives ?? 0) - (a.lives ?? 0);
    }
    return (
      b.points - a.points ||
      (t.mode === 'swiss' ? b.buchholz - a.buchholz : 0) ||
      (bySets ? b.sets - a.sets : 0) ||
      b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst) ||
      b.goalsFor - a.goalsFor ||
      b.won - a.won
    );
  };
}

/** Lives = start lives minus lost matches; remembers the round a player dropped out. */
function applyLives(t: Tournament, rows: Map<Id, StandingRow>) {
  for (const r of rows.values()) r.lives = t.options.lives;
  const done = t.matches.filter((m) => m.status === 'done' && !m.bye).sort((a, b) => a.round - b.round);
  for (const m of done) {
    if (m.winner === 'draw' || m.winner === null) continue;
    for (const id of m.sides[1 - m.winner].participantIds) {
      const r = rows.get(id);
      if (!r || (r.lives ?? 0) <= 0) continue;
      r.lives = (r.lives ?? 0) - 1;
      if (r.lives === 0) r.outInRound = m.round;
    }
  }
}

/** Players still in the game (last_one_standing). */
export function aliveIds(t: Tournament): Id[] {
  return computeStandings(t)
    .filter((r) => (r.lives ?? 0) > 0)
    .map((r) => r.participantId);
}
