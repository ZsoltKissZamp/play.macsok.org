// Pairing building blocks shared by the modes.
import type { Id, Match, Side } from './types';
import { newId, pairKey, type Rng, shuffle } from './util';

export function makeMatch(round: number, a: Id[], b: Id[], extra: Partial<Match> = {}): Match {
  const sides: [Side, Side] = [{ participantIds: a }, { participantIds: b }];
  const bye = (a.length === 0) !== (b.length === 0) && !extra.bracket;
  return {
    id: newId(),
    round,
    sides,
    bye,
    tableId: null,
    sets: [],
    winner: bye ? (a.length ? 0 : 1) : null,
    status: bye ? 'done' : 'pending',
    ...extra,
  };
}

/**
 * Round-robin schedule by the circle method.
 * Returns rounds of pairs; `null` marks the bye when the count is odd.
 */
export function circleRounds(ids: Id[]): Array<Array<[Id | null, Id | null]>> {
  const list: Array<Id | null> = ids.length % 2 ? [...ids, null] : ids.slice();
  const n = list.length;
  const rounds: Array<Array<[Id | null, Id | null]>> = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: Array<[Id | null, Id | null]> = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      // Alternate who is listed first so nobody is always "home".
      pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop() as Id | null);
  }
  return rounds;
}

/** Snake distribution of an ordered list into g groups: 1,2,3 | 6,5,4 | 7,8,9 ... */
export function snakeGroups(ids: Id[], g: number): Id[][] {
  const groups: Id[][] = Array.from({ length: g }, () => []);
  ids.forEach((id, i) => {
    const row = Math.floor(i / g);
    const pos = i % g;
    groups[row % 2 === 0 ? pos : g - 1 - pos].push(id);
  });
  return groups;
}

/** Standard bracket seed order: 8 -> [1,8,4,5,2,7,3,6]. */
export function bracketOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const len = order.length * 2;
    order = order.flatMap((x) => [x, len + 1 - x]);
  }
  return order.slice(0, size);
}

export const nextPow2 = (n: number): number => 2 ** Math.ceil(Math.log2(n));

/**
 * Swiss pairing: walks the ranked list top-down and pairs each participant with the
 * highest-ranked opponent they have not met yet, backtracking when stuck.
 * Falls back to allowing rematches if no rematch-free pairing exists.
 */
export function swissPairs(ranked: Id[], played: Set<string>): Array<[Id, Id]> {
  const strict = backtrackPairs(ranked, played, 20000);
  if (strict) return strict;
  // An even number of people with nothing forbidden: the first try succeeds.
  return backtrackPairs(ranked, new Set(), 20000)!;
}

function backtrackPairs(ids: Id[], played: Set<string>, budget: number): Array<[Id, Id]> | null {
  let steps = 0;
  const used = new Set<Id>();
  const out: Array<[Id, Id]> = [];
  const go = (): boolean => {
    if (++steps > budget) return false;
    const first = ids.find((id) => !used.has(id));
    if (first === undefined) return true;
    used.add(first);
    for (const cand of ids) {
      if (used.has(cand) || played.has(pairKey(first, cand))) continue;
      used.add(cand);
      out.push([first, cand]);
      if (go()) return true;
      out.pop();
      used.delete(cand);
    }
    used.delete(first);
    return false;
  };
  return go() ? out : null;
}

export interface DypHistory {
  partners: Map<string, number>;
  opponents: Map<string, number>;
}

export function dypHistory(matches: Match[]): DypHistory {
  const partners = new Map<string, number>();
  const opponents = new Map<string, number>();
  const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const m of matches) {
    if (m.bye) continue;
    const [a, b] = m.sides.map((s) => s.participantIds);
    if (a.length === 2) inc(partners, pairKey(a[0], a[1]));
    if (b.length === 2) inc(partners, pairKey(b[0], b[1]));
    for (const x of a) for (const y of b) inc(opponents, pairKey(x, y));
  }
  return { partners, opponents };
}

/**
 * Builds 2-vs-2 matches for "new partner every round" modes.
 * Tries many random arrangements and keeps the one with the fewest repeated
 * partners/opponents, preferring A+B partner pairs and balanced strength.
 */
export function dypRound(
  ids: Id[],
  history: DypHistory,
  level: (id: Id) => 'A' | 'B' | null,
  strength: (id: Id) => number,
  rng: Rng,
  attempts = 400,
): Array<[[Id, Id], [Id, Id]]> {
  let best: Array<[[Id, Id], [Id, Id]]> = [];
  let bestCost = Infinity;
  for (let k = 0; k < attempts; k++) {
    const s = shuffle(ids, rng);
    const games: Array<[[Id, Id], [Id, Id]]> = [];
    let cost = 0;
    for (let i = 0; i + 3 < s.length; i += 4) {
      const t1: [Id, Id] = [s[i], s[i + 1]];
      const t2: [Id, Id] = [s[i + 2], s[i + 3]];
      for (const t of [t1, t2]) {
        cost += 10 * (history.partners.get(pairKey(t[0], t[1])) ?? 0) ** 2;
        const la = level(t[0]);
        const lb = level(t[1]);
        if (la && lb && la === lb) cost += 4;
      }
      for (const x of t1) for (const y of t2) cost += 2 * (history.opponents.get(pairKey(x, y)) ?? 0);
      cost += 0.5 * Math.abs(strength(t1[0]) + strength(t1[1]) - strength(t2[0]) - strength(t2[1]));
      games.push([t1, t2]);
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = games;
      if (cost === 0) break;
    }
  }
  return best;
}
