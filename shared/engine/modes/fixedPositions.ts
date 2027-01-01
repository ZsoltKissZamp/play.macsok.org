// Fixed positions: everybody plays once in each of the four positions at the table (left or right,
// front or back), so in four matches, and there are as many matches as players. All of them are drawn
// at the start. More times around if asked for.
//
// A match is a row of seats. Each seat's column holds everybody once, and that stays so when two
// players change places in the same seat: this is how repeated partners and opponents are thinned out.
import { makeMatch } from '../pairing';
import type { Id, Match, Tournament } from '../types';
import { pairKey, type Rng, shuffle } from '../util';
import { allDone, ids, type ModeDef } from './common';

/** The participants of a match by seat: four players (left front, left back, right front, right back), or two teams. */
type Seats = Id[];
type Round = Seats[];

/** Two seats that meet, and how much it matters that the same two do not meet there again. */
interface Meeting {
  seats: [number, number];
  weight: number;
}
const PARTNERS = 3;
const OPPONENTS = 1;
const MEETINGS_OF_PLAYERS: Meeting[] = [
  { seats: [0, 1], weight: PARTNERS },
  { seats: [2, 3], weight: PARTNERS },
  ...([[0, 2], [0, 3], [1, 2], [1, 3]] as const).map(([a, b]) => ({ seats: [a, b] as [number, number], weight: OPPONENTS })),
];
const MEETINGS_OF_TEAMS: Meeting[] = [{ seats: [0, 1], weight: OPPONENTS }];

/** Who sits where, counted from the match's first one in the list. */
const TEAM_STEPS = [0, 1];
/** As close together as they can be (so that the most matches fit in a round), with two different distances between partners. */
const PLAYER_STEPS = [0, 3, 1, 2];
/** Of six, the third one on is the same person in both directions: there is one match in a round, so they may sit further apart. */
const SIX_PLAYER_STEPS = [0, 1, 2, 4];

/** So many draws are made, and the one with the fewest repeated meetings is kept. */
const TRIES = 12;
const SWAPS_PER_MATCH = 20;

/** Everybody once in every seat, in as few rounds as possible; nobody is twice in a round. */
function seatEverybody(units: Id[], steps: number[]): Round[] {
  const n = units.length;
  const size = steps.length;
  const perRound = Math.floor(n / size);
  // The matches of a round start `size` apart. Where that leads back to the first one, it goes on from the next.
  const firsts: number[] = [];
  for (let at = 0; firsts.length < n; at = (at + size) % n) {
    while (firsts.includes(at)) at++;
    firsts.push(at);
  }
  const matches = firsts.map((first) => steps.map((step) => units[(first + step) % n]));
  return Array.from({ length: Math.ceil(n / perRound) }, (_, r) => matches.slice(r * perRound, (r + 1) * perRound));
}

interface MeetingCount {
  add(match: Seats, by: 1 | -1): void;
  /** Grows with every repeat. */
  cost(): number;
}

/** Counts who met whom. */
function countMeetings(meetings: Meeting[], played: Seats[]): MeetingCount {
  const times = new Map<string, number>();
  let cost = 0;
  const add = (match: Seats, by: 1 | -1) => {
    for (const { seats, weight } of meetings) {
      const key = `${weight}|${pairKey(match[seats[0]], match[seats[1]])}`;
      const before = times.get(key) ?? 0;
      const after = before + by;
      times.set(key, after);
      cost += weight * (after * after - before * before);
    }
  };
  for (const match of played) add(match, 1);
  return { add, cost: () => cost };
}

/** Players change places in the same seat of two matches of a round, as long as it makes fewer repeats. */
function mixed(rounds: Round[], count: MeetingCount, rng: Rng): Round[] {
  const out = rounds.map((round) => round.map((seats) => seats.slice()));
  const pick = (n: number) => Math.floor(rng() * n);
  const wide = out.filter((round) => round.length > 1);
  if (!wide.length) return out;
  for (let k = 0; k < SWAPS_PER_MATCH * out.flat().length; k++) {
    const round = wide[pick(wide.length)];
    const [a, b] = shuffle(round, rng);
    const seat = pick(a.length);
    const swap = () => {
      for (const x of [a, b]) count.add(x, -1);
      [a[seat], b[seat]] = [b[seat], a[seat]];
      for (const x of [a, b]) count.add(x, 1);
    };
    const before = count.cost();
    swap();
    if (count.cost() > before) swap();
  }
  return out;
}

/** Once around: the best of several draws, after the matches there are already. */
function drawOnce(units: Id[], steps: number[], meetings: Meeting[], played: Seats[], rng: Rng): Round[] {
  let best: { rounds: Round[]; cost: number } | null = null;
  for (let k = 0; k < TRIES; k++) {
    const start = seatEverybody(shuffle(units, rng), steps);
    const count = countMeetings(meetings, [...played, ...start.flat()]);
    const rounds = mixed(start, count, rng);
    if (!best || count.cost() < best.cost) best = { rounds, cost: count.cost() };
  }
  return best!.rounds;
}

const withFronts = (m: Match, left: 0 | 1, right: 0 | 1): Match => ({ ...m, sides: [{ ...m.sides[0], front: left }, { ...m.sides[1], front: right }] });

function playersStart(t: Tournament, rng: Rng): Match[] {
  const units = ids(t);
  const steps = units.length === 6 ? SIX_PLAYER_STEPS : PLAYER_STEPS;
  const rounds: Round[] = [];
  for (let k = 0; k < timesOf(t); k++) rounds.push(...drawOnce(units, steps, MEETINGS_OF_PLAYERS, rounds.flat(), rng));
  return rounds.flatMap((round, r) => round.map(([a, b, c, d]) => withFronts(makeMatch(r + 1, [a, b], [c, d]), 0, 0)));
}

/** A team sits on each side twice, and its two players change places between. */
function teamsStart(t: Tournament, rng: Rng): Match[] {
  const rounds: Array<{ round: Round; left: 0 | 1; right: 0 | 1 }> = [];
  for (let k = 0; k < timesOf(t); k++) {
    const rightFirst = rng() < 0.5 ? 0 : 1;
    for (const left of [0, 1] as const) {
      const right = left === 0 ? rightFirst : rightFirst === 0 ? 1 : 0;
      const drawn = drawOnce(ids(t), TEAM_STEPS, MEETINGS_OF_TEAMS, rounds.flatMap((x) => x.round), rng);
      rounds.push(...drawn.map((round) => ({ round, left, right }) as const));
    }
  }
  return rounds.flatMap(({ round, left, right }, r) => round.map(([a, b]) => withFronts(makeMatch(r + 1, [a], [b]), left, right)));
}

const timesOf = (t: Tournament) => t.options.positionTimes ?? 1;

export const fixedPositions: ModeDef = {
  id: 'fixed_positions',
  formations: ['rotating', 'draw_pairs', 'fixed_pairs'],
  minParticipants: 4,
  minTeams: 2,
  foosballOnly: true,
  roundByRound: false,
  naturalEnd: true,
  allowsDraw: true,
  usesPoints: true,
  start: (t, rng) => (t.formation === 'rotating' ? playersStart(t, rng) : teamsStart(t, rng)),
  isFinished: allDone,
};
