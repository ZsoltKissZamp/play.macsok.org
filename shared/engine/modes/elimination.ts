// Elimination: a single bracket; who loses is out.
import { bracketOrder, makeMatch, nextPow2 } from '../pairing';
import type { Id, Match, Tournament } from '../types';
import { ids, type ModeDef } from './common';

const winnerIds = (m: Match): Id[] => (m.status === 'done' && m.winner !== null && m.winner !== 'draw' ? m.sides[m.winner].participantIds : []);

const loserIds = (m: Match): Id[] =>
  m.status === 'done' && !m.bye && m.winner !== null && m.winner !== 'draw' ? m.sides[1 - m.winner].participantIds : [];

function setSides(m: Match, a: Id[], b: Id[]) {
  const same = m.sides[0].participantIds.join() === a.join() && m.sides[1].participantIds.join() === b.join();
  if (same) return;
  m.sides = [{ participantIds: a }, { participantIds: b }];
  m.status = 'pending';
  m.winner = null;
  m.sets = [];
  m.tableId = null;
  // Others play it now: started or not, it begins anew.
  delete m.startedAt;
  delete m.endedAt;
}

export const elimination: ModeDef = {
  id: 'elimination',
  formations: ['single', 'fixed_pairs', 'draw_pairs'],
  minParticipants: 2,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: false,
  usesPoints: false,
  bracket: 'single',
  start(t) {
    const list = ids(t);
    const size = nextPow2(list.length);
    const totalRounds = Math.log2(size);
    const order = bracketOrder(size);
    const matches: Match[] = [];
    for (let s = 0; s < size / 2; s++) {
      const a = list[order[2 * s] - 1];
      const b = list[order[2 * s + 1] - 1];
      const m = makeMatch(1, a ? [a] : [], b ? [b] : [], { bracket: { stage: 'main', slot: s } });
      if (!a || !b) Object.assign(m, { bye: true, status: 'done', winner: a ? 0 : 1 });
      matches.push(m);
    }
    for (let r = 2; r <= totalRounds; r++) {
      for (let s = 0; s < size / 2 ** r; s++) matches.push(makeMatch(r, [], [], { bracket: { stage: 'main', slot: s } }));
    }
    // Three have only one semifinal: its loser is third, with nobody to play for it.
    if (t.options.thirdPlace && list.length >= 4) {
      matches.push(makeMatch(totalRounds, [], [], { bracket: { stage: 'third', slot: 0 } }));
    }
    return propagateBracket({ ...t, matches });
  },
  afterResult: propagateBracket,
  isFinished: (t) => t.matches.filter((m) => m.bracket && m.round === t.round).every((m) => m.status === 'done'),
};

/**
 * Fills later bracket rounds from finished matches. If a corrected result changes
 * who plays in a later match, that later match's result is cleared.
 */
export function propagateBracket(t: Tournament): Match[] {
  const matches = t.matches.map((m) => ({ ...m, sides: [{ ...m.sides[0] }, { ...m.sides[1] }] as Match['sides'] }));
  const main = (round: number, slot: number) =>
    matches.find((m) => m.bracket?.stage === 'main' && m.round === round && m.bracket.slot === slot);
  const maxRound = Math.max(...matches.filter((m) => m.bracket).map((m) => m.round));
  const third = matches.find((m) => m.bracket?.stage === 'third');
  for (let r = 2; r <= maxRound; r++) {
    for (const m of matches.filter((x) => x.bracket?.stage === 'main' && x.round === r)) {
      const s = m.bracket!.slot;
      setSides(m, winnerIds(main(r - 1, 2 * s)!), winnerIds(main(r - 1, 2 * s + 1)!));
    }
  }
  if (third && maxRound >= 2) {
    setSides(third, loserIds(main(maxRound - 1, 0)!), loserIds(main(maxRound - 1, 1)!));
  }
  return matches;
}

/** Final placing in an elimination tournament (1 = champion). Shared places for losers of the same round. */
export function eliminationPlaces(t: Tournament): Map<Id, number> {
  const places = new Map<Id, number>();
  const size = nextPow2(t.participants.length);
  const maxRound = Math.log2(size);
  for (const m of t.matches) {
    if (!m.bracket || m.status !== 'done' || m.bye) continue;
    if (m.bracket.stage === 'third') {
      winnerIds(m).forEach((id) => places.set(id, 3));
      loserIds(m).forEach((id) => places.set(id, 4));
      continue;
    }
    if (m.round === maxRound) {
      winnerIds(m).forEach((id) => places.set(id, 1));
      loserIds(m).forEach((id) => places.set(id, 2));
    } else {
      // Lost in round r: shared place after everyone who got further.
      loserIds(m).forEach((id) => {
        if (!places.has(id)) places.set(id, size / 2 ** m.round + 1);
      });
    }
  }
  return places;
}
