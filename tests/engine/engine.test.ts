import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, DEFAULT_SETTINGS, type Formation, type ModeId, type Player, type Tournament } from '../../shared/engine/types';
import { eliminationPlaces } from '../../shared/engine/modes/elimination';
import { circleRounds } from '../../shared/engine/pairing';
import { evaluateSets } from '../../shared/engine/result';
import { aliveIds, computeStandings } from '../../shared/engine/standings';
import {
  canEditMatch,
  canStartNextRound,
  createTournament,
  isComplete,
  recordResult,
  startNextRound,
} from '../../shared/engine/tournament';
import { pairKey, seededRng } from '../../shared/engine/util';

const players = (n: number, levels = false): Player[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: `P${i + 1}`,
    level: levels ? (i % 2 ? 'B' : 'A') : null,
    position: 'any',
    archived: false,
    createdAt: 0,
  }));

function make(mode: ModeId, n: number, formation: Formation = 'single', opts = {}, tables = 2): Tournament {
  return createTournament(
    {
      name: 't',
      eventId: 'e',
      mode,
      formation,
      players: players(n, true),
      tableIds: Array.from({ length: tables }, (_, i) => `t${i + 1}`),
      settings: DEFAULT_SETTINGS,
      options: { ...DEFAULT_OPTIONS, seeding: 'order', ...opts },
    },
    seededRng(42),
  );
}

/** Plays every playable match: side 0 wins 7:x, with a deterministic loser score. */
function playAll(t: Tournament, rng = seededRng(7)): Tournament {
  for (let guard = 0; guard < 500; guard++) {
    const m = t.matches.find((x) => x.status === 'pending' && x.sides.every((s) => s.participantIds.length) && canEditMatch(t, x));
    if (!m) return t;
    const lose = Math.floor(rng() * 7);
    const aWins = rng() < 0.5;
    t = recordResult(t, m.id, [aWins ? { a: 7, b: lose } : { a: lose, b: 7 }]);
  }
  throw new Error('playAll did not converge');
}

describe('result', () => {
  it('needs the winning sets', () => {
    const s = { ...DEFAULT_SETTINGS, winningSets: 2 };
    expect(evaluateSets([{ a: 7, b: 3 }], s).ok).toBe(false);
    expect(evaluateSets([{ a: 7, b: 3 }, { a: 2, b: 7 }, { a: 7, b: 6 }], s).winner).toBe(0);
  });
  it('rejects draws unless allowed', () => {
    expect(evaluateSets([{ a: 3, b: 3 }], DEFAULT_SETTINGS).ok).toBe(false);
    expect(evaluateSets([{ a: 3, b: 3 }], { ...DEFAULT_SETTINGS, allowDraw: true }).winner).toBe('draw');
  });
  it('takes one pick of the winner, however many sets were set', () => {
    const s = { ...DEFAULT_SETTINGS, scoring: 'quick' as const, winningSets: 3 };
    expect(evaluateSets([{ a: 0, b: 1 }], s)).toEqual({ ok: true, winner: 1 });
    expect(evaluateSets([{ a: 0, b: 0 }], s).ok).toBe(false);
    expect(evaluateSets([{ a: 0, b: 0 }], { ...s, allowDraw: true }).winner).toBe('draw');
  });
});

describe('circle schedule', () => {
  for (const n of [4, 5, 6, 9]) {
    it(`every pair meets exactly once (n=${n})`, () => {
      const ids = Array.from({ length: n }, (_, i) => `x${i}`);
      const seen = new Map<string, number>();
      for (const round of circleRounds(ids)) for (const [a, b] of round) if (a && b) seen.set(pairKey(a, b), (seen.get(pairKey(a, b)) ?? 0) + 1);
      expect(seen.size).toBe((n * (n - 1)) / 2);
      expect([...seen.values()].every((c) => c === 1)).toBe(true);
    });
  }
});

describe('swiss', () => {
  it('pairs without rematches over 4 rounds (8 players)', () => {
    let t = make('swiss', 8);
    for (let r = 1; r < 4; r++) {
      t = playAll(t);
      expect(canStartNextRound(t)).toBe(true);
      t = startNextRound(t, seededRng(r));
    }
    t = playAll(t);
    const keys = t.matches.map((m) => pairKey(m.sides[0].participantIds[0], m.sides[1].participantIds[0]));
    expect(new Set(keys).size).toBe(keys.length);
    expect(t.matches).toHaveLength(16);
  });
  it('gives the bye to a different player each round (7 players)', () => {
    let t = make('swiss', 7);
    for (let r = 1; r < 5; r++) {
      t = startNextRound(playAll(t), seededRng(r));
    }
    const byes = t.matches.filter((m) => m.bye).map((m) => m.sides[0].participantIds[0]);
    expect(byes).toHaveLength(5);
    expect(new Set(byes).size).toBe(5);
  });
});

describe('round robin', () => {
  it('schedules everyone against everyone', () => {
    const t = make('round_robin', 6);
    expect(t.matches).toHaveLength(15);
    expect(isComplete(playAll(t))).toBe(true);
  });
  it('splits into groups', () => {
    const t = make('round_robin', 8, 'single', { groups: 2 });
    expect(t.matches).toHaveLength(12);
    const rows = computeStandings(playAll(t));
    expect(rows.filter((r) => r.group === 0)).toHaveLength(4);
    expect(rows.filter((r) => r.rank === 1)).toHaveLength(2);
  });
  it('plays twice with double round', () => {
    expect(make('round_robin', 4, 'single', { doubleRound: true }).matches).toHaveLength(12);
  });
});

describe('elimination', () => {
  it('runs a 6-player bracket with byes for the top seeds to a champion', () => {
    let t = make('elimination', 6);
    const byes = t.matches.filter((m) => m.bye).map((m) => m.sides.find((s) => s.participantIds.length)!.participantIds[0]);
    const seedOf = new Map(t.participants.map((p) => [p.id, p.seed]));
    expect(byes.map((id) => seedOf.get(id)).sort()).toEqual([1, 2]);
    t = playAll(t);
    expect(isComplete(t)).toBe(true);
    const places = eliminationPlaces(t);
    expect([...places.values()].filter((p) => p === 1)).toHaveLength(1);
    expect([...places.values()].filter((p) => p === 4)).toHaveLength(1);
  });
  it('ends with three, too: the loser of the only semifinal is third', () => {
    for (const t0 of [make('elimination', 3), make('elimination', 6, 'draw_pairs')]) {
      const t = playAll(t0);
      expect(t.matches.filter((m) => !m.bye)).toHaveLength(2);
      expect(isComplete(t)).toBe(true);
      expect([...eliminationPlaces(t).values()].sort()).toEqual([1, 2, 3]);
    }
  });
  it('clears later matches when an earlier result is corrected', () => {
    let t = make('elimination', 4, 'single', { thirdPlace: false });
    const [semi1] = t.matches.filter((m) => m.round === 1);
    t = recordResult(t, semi1.id, [{ a: 7, b: 1 }]);
    const final = () => t.matches.find((m) => m.round === 2)!;
    const winnerBefore = final().sides[0].participantIds[0];
    t = recordResult(t, semi1.id, [{ a: 1, b: 7 }]);
    expect(final().sides[0].participantIds[0]).not.toBe(winnerBefore);
  });
});

describe('monster dyp', () => {
  it('lets everyone sit out at most once in 5 rounds with 9 players', () => {
    let t = make('monster_dyp', 9, 'rotating');
    for (let r = 1; r < 5; r++) t = startNextRound(playAll(t), seededRng(r));
    const rests = new Map<string, number>();
    for (const m of t.matches.filter((x) => x.bye)) {
      const id = m.sides[0].participantIds[0];
      rests.set(id, (rests.get(id) ?? 0) + 1);
    }
    expect(t.matches.filter((m) => m.bye)).toHaveLength(5);
    expect(Math.max(...rests.values())).toBe(1);
  });
  it('avoids repeating partners in early rounds (8 players)', () => {
    let t = make('monster_dyp', 8, 'rotating');
    for (let r = 1; r < 4; r++) t = startNextRound(playAll(t), seededRng(r));
    const partners = t.matches.flatMap((m) => m.sides.filter((s) => s.participantIds.length === 2).map((s) => pairKey(s.participantIds[0], s.participantIds[1])));
    expect(new Set(partners).size).toBe(partners.length);
  });
});

describe('last one standing', () => {
  it('ends with exactly one player alive', () => {
    let t = make('last_one_standing', 6, 'rotating', { lives: 2 });
    for (let r = 0; r < 60 && !isComplete(t); r++) {
      t = playAll(t, seededRng(r + 100));
      if (canStartNextRound(t)) t = startNextRound(t, seededRng(r));
    }
    expect(isComplete(t)).toBe(true);
    expect(aliveIds(t)).toHaveLength(1);
    expect(computeStandings(t)[0].lives).toBeGreaterThan(0);
  });
});

describe('formations', () => {
  it('draws A+B pairs', () => {
    const t = make('swiss', 8, 'draw_pairs');
    expect(t.participants).toHaveLength(4);
    // players p1,p3,.. are A, p2,p4,.. are B
    for (const p of t.participants) {
      const nums = p.playerIds.map((id) => Number(id.slice(1)) % 2);
      expect(nums.sort()).toEqual([0, 1]);
    }
  });
  it('rejects an odd number of players for pairs', () => {
    expect(() => make('swiss', 7, 'draw_pairs')).toThrow();
  });
});

describe('tables', () => {
  it('queues matches beyond the table count and moves them up', () => {
    let t = make('swiss', 8, 'single', {}, 3);
    expect(t.matches.filter((m) => m.tableId)).toHaveLength(3);
    const first = t.matches.find((m) => m.tableId)!;
    t = recordResult(t, first.id, [{ a: 7, b: 2 }]);
    expect(t.matches.filter((m) => m.status === 'pending' && m.tableId)).toHaveLength(3);
    expect(t.matches.find((m) => m.status === 'pending' && m.tableId === first.tableId)).toBeTruthy();
  });
  it('round robin never puts one player on two tables at once', () => {
    const t = make('round_robin', 5, 'single', {}, 4);
    const onTable = t.matches.filter((m) => m.tableId).flatMap((m) => m.sides.flatMap((s) => s.participantIds));
    expect(new Set(onTable).size).toBe(onTable.length);
  });
});
