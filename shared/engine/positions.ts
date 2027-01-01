// The four positions at a foosball table, where the tournament says who plays in which
// (modes/fixedPositions.ts): the first side of a match is on the left, the second on the right.
import type { Id, Match, Side, Tournament } from './types';

export const TABLE_POSITIONS = ['left_front', 'left_back', 'right_front', 'right_back'] as const;
export type TablePosition = (typeof TABLE_POSITIONS)[number];

const participantsOf = (t: Tournament, side: Side) => side.participantIds.map((id) => t.participants.find((p) => p.id === id));

/** Who plays on a side, in words. Where the positions are given, the one in front comes first. */
export function sideLabel(t: Tournament, side: Side): string {
  const names = participantsOf(t, side).map((p) => p?.name ?? '?');
  if (side.front === undefined) return names.join(' & ');
  // A team has one name made of two: "Anna / Béla" (participantName).
  const people = names.length === 1 ? names[0].split(' / ') : names;
  if (people.length !== 2) return names.join(' & ');
  return `${people[side.front]} & ${people[1 - side.front]}`;
}

/** Where the user plays in this match; undefined if the tournament leaves it to them, or they are not in it. */
export function positionOf(t: Tournament, m: Match, userId: Id): TablePosition | undefined {
  for (const [i, side] of m.sides.entries()) {
    const person = participantsOf(t, side).flatMap((p) => p?.playerIds ?? []).indexOf(userId);
    if (person < 0 || side.front === undefined) continue;
    return `${i === 0 ? 'left' : 'right'}_${person === side.front ? 'front' : 'back'}`;
  }
  return undefined;
}
