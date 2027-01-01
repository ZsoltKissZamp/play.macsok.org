// Double elimination: a participant is out after the second defeat.
//
//   Upper bracket ('winners'): an ordinary knockout of size S = 2^k.
//   Lower bracket ('losers'):  2(k-1) rounds. Odd rounds play lower-bracket survivors
//                              against each other, even rounds bring in the losers of the
//                              next upper-bracket round.
//   'final':  upper winner vs lower winner.
//   'reset':  played only if the lower winner wins the final (then both have one defeat).
//
// Every match has two "feeds" (a seed, or the winner/loser of an earlier match). After each
// result the whole bracket is re-resolved from the feeds, so corrections ripple through.
// A feed that can never produce anyone (the loser of a bye) is "dead": a match with one dead
// feed becomes a bye, with two it is void.
import type { BracketStage, Id, Match, Tournament } from '../types';
import { bracketOrder, makeMatch, nextPow2 } from '../pairing';
import type { ModeDef } from './common';

type Feed = { seed: number } | { from: string; take: 'win' | 'lose' };

interface Node {
  key: string;
  stage: BracketStage;
  round: number;
  slot: number;
  /** Global play order: a match comes after everything it depends on. */
  depth: number;
  feeds: [Feed, Feed];
}

const key = (stage: BracketStage, round: number, slot: number) => `${stage}:${round}:${slot}`;
export const matchKey = (m: Match) => key(m.bracket!.stage, m.bracket!.round ?? m.round, m.bracket!.slot);

/** The bracket layout for n participants (n ≥ 3). */
export function doubleLayout(n: number): Node[] {
  const size = Math.max(4, nextPow2(n));
  const k = Math.log2(size);
  const order = bracketOrder(size);
  const nodes: Node[] = [];
  const depth = new Map<string, number>();
  const add = (stage: BracketStage, round: number, slot: number, feeds: [Feed, Feed]) => {
    const d = 1 + Math.max(0, ...feeds.map((f) => ('from' in f ? depth.get(f.from)! : 0)));
    const node = { key: key(stage, round, slot), stage, round, slot, depth: d, feeds };
    depth.set(node.key, d);
    nodes.push(node);
  };

  // Upper bracket.
  for (let s = 0; s < size / 2; s++) add('winners', 1, s, [{ seed: order[2 * s] }, { seed: order[2 * s + 1] }]);
  for (let r = 2; r <= k; r++) {
    for (let s = 0; s < size / 2 ** r; s++) {
      add('winners', r, s, [
        { from: key('winners', r - 1, 2 * s), take: 'win' },
        { from: key('winners', r - 1, 2 * s + 1), take: 'win' },
      ]);
    }
  }

  // Lower bracket.
  for (let s = 0; s < size / 4; s++) {
    add('losers', 1, s, [
      { from: key('winners', 1, 2 * s), take: 'lose' },
      { from: key('winners', 1, 2 * s + 1), take: 'lose' },
    ]);
  }
  for (let j = 1; j <= k - 1; j++) {
    const count = size / 2 ** (j + 1);
    // Losers dropping from above come in reversed order every other round, so that
    // two players who just met in the upper bracket do not meet again straight away.
    for (let s = 0; s < count; s++) {
      const drop = j % 2 ? count - 1 - s : s;
      add('losers', 2 * j, s, [
        { from: key('losers', 2 * j - 1, s), take: 'win' },
        { from: key('winners', j + 1, drop), take: 'lose' },
      ]);
    }
    if (j < k - 1) {
      for (let s = 0; s < count / 2; s++) {
        add('losers', 2 * j + 1, s, [
          { from: key('losers', 2 * j, 2 * s), take: 'win' },
          { from: key('losers', 2 * j, 2 * s + 1), take: 'win' },
        ]);
      }
    }
  }

  const lastLower = key('losers', 2 * (k - 1), 0);
  add('final', 1, 0, [
    { from: key('winners', k, 0), take: 'win' },
    { from: lastLower, take: 'win' },
  ]);
  // The reset's feeds are only used for ordering; its sides come from the final (see below).
  add('reset', 1, 0, [
    { from: key('final', 1, 0), take: 'win' },
    { from: key('final', 1, 0), take: 'lose' },
  ]);
  return nodes.sort((a, b) => a.depth - b.depth);
}

export function startDouble(t: Tournament): Match[] {
  const matches = doubleLayout(t.participants.length).map((n) =>
    makeMatch(n.depth, [], [], { bracket: { stage: n.stage, slot: n.slot, round: n.round } }),
  );
  return resolveDouble({ ...t, matches });
}

type Out = { kind: 'dead' } | { kind: 'open' } | { kind: 'known'; ids: Id[] };
const DEAD: Out = { kind: 'dead' };
const OPEN: Out = { kind: 'open' };

/** Fills every match from its feeds; clears results whose line-up changed. */
export function resolveDouble(t: Tournament): Match[] {
  const seeds = [...t.participants].sort((a, b) => a.seed - b.seed).map((p) => p.id);
  const matches = t.matches.map((m) => ({ ...m, sides: [{ ...m.sides[0] }, { ...m.sides[1] }] as Match['sides'] }));
  const byKey = new Map(matches.map((m) => [matchKey(m), m]));
  const results = new Map<string, { win: Out; lose: Out }>();

  const feedOut = (f: Feed): Out => {
    if ('seed' in f) return seeds[f.seed - 1] ? { kind: 'known', ids: [seeds[f.seed - 1]] } : DEAD;
    return results.get(f.from)![f.take];
  };

  for (const node of doubleLayout(t.participants.length)) {
    const m = byKey.get(node.key)!;
    let a: Out;
    let b: Out;
    if (node.stage === 'reset') {
      const final = byKey.get(key('final', 1, 0))!;
      const needed = final.status === 'done' && final.winner === 1;
      a = final.status !== 'done' ? OPEN : needed ? { kind: 'known', ids: final.sides[0].participantIds } : DEAD;
      b = final.status !== 'done' ? OPEN : needed ? { kind: 'known', ids: final.sides[1].participantIds } : DEAD;
    } else {
      [a, b] = node.feeds.map(feedOut) as [Out, Out];
    }
    results.set(node.key, place(m, a, b));
  }
  return matches;
}

/** Puts the line-up into the match and returns what its winner/loser will be. */
function place(m: Match, a: Out, b: Out): { win: Out; lose: Out } {
  const ids = (o: Out) => (o.kind === 'known' ? o.ids : []);
  const changed = m.sides[0].participantIds.join() !== ids(a).join() || m.sides[1].participantIds.join() !== ids(b).join();
  m.sides = [{ participantIds: ids(a) }, { participantIds: ids(b) }];
  if (changed) {
    // Others play it now: started or not, it begins anew.
    delete m.startedAt;
    delete m.endedAt;
  }

  if (a.kind === 'dead' && b.kind === 'dead') {
    Object.assign(m, { bye: true, status: 'done', winner: null, sets: [], tableId: null });
    return { win: DEAD, lose: DEAD };
  }
  if (a.kind === 'dead' || b.kind === 'dead') {
    const live = a.kind === 'dead' ? b : a;
    if (live.kind === 'known') {
      Object.assign(m, { bye: true, status: 'done', winner: a.kind === 'dead' ? 1 : 0, sets: [], tableId: null });
      return { win: live, lose: DEAD };
    }
    Object.assign(m, { bye: false, status: 'pending', winner: null, sets: [], tableId: null });
    return { win: OPEN, lose: DEAD };
  }
  if (changed || m.bye) Object.assign(m, { bye: false, status: 'pending', winner: null, sets: [], tableId: null });
  if (a.kind === 'known' && b.kind === 'known' && m.status === 'done' && (m.winner === 0 || m.winner === 1)) {
    return { win: m.winner === 0 ? a : b, lose: m.winner === 0 ? b : a };
  }
  return { win: OPEN, lose: OPEN };
}

export function doubleFinished(t: Tournament): boolean {
  const final = t.matches.find((m) => m.bracket?.stage === 'final');
  const reset = t.matches.find((m) => m.bracket?.stage === 'reset');
  return !!final && final.status === 'done' && !!reset && reset.status === 'done';
}

/**
 * Places so far: the champion is 1st; everyone else is placed when they lose the
 * second time, behind all who are still in or went out later (equal rounds share a place).
 */
export function doublePlaces(t: Tournament): Map<Id, number> {
  const losses = new Map<Id, number>();
  const outAt = new Map<Id, number>();
  const played = t.matches.filter((m) => m.status === 'done' && !m.bye && (m.winner === 0 || m.winner === 1));
  for (const m of played.sort((x, y) => x.round - y.round)) {
    for (const id of m.sides[1 - (m.winner as number)].participantIds) {
      const l = (losses.get(id) ?? 0) + 1;
      losses.set(id, l);
      if (l === 2) outAt.set(id, m.round);
    }
  }
  const places = new Map<Id, number>();
  for (const [id, round] of outAt) {
    const ahead = t.participants.filter((p) => !outAt.has(p.id) || outAt.get(p.id)! > round).length;
    places.set(id, ahead + 1);
  }
  if (doubleFinished(t)) {
    const champ = t.participants.find((p) => !outAt.has(p.id));
    if (champ) places.set(champ.id, 1);
  }
  return places;
}

export const doubleElimination: ModeDef = {
  id: 'double_elimination',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 3,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: false,
  usesPoints: false,
  bracket: 'double',
  start: startDouble,
  afterResult: resolveDouble,
  isFinished: doubleFinished,
};
