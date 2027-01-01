// About how long a tournament takes, before it starts: how many matches it has, and how many times
// the tables are filled one after the other ("turns") when every match is equally long.
import { modeById } from './modes';
import { rulesAt } from './result';
import { minutesPerUnit } from './sports';
import { canStartNextRound, createTournament, recordResult, startNextRound, validateInput, type NewTournamentInput } from './tournament';
import type { Sport } from '../types';
import type { Match, MatchSettings, Tournament } from './types';
import { type Rng, seededRng } from './util';

export interface Estimate {
  matches: number;
  turns: number;
}

/** The modes the organizer ends: how long they take depends on how many rounds are played. */
export const endless = (input: Pick<NewTournamentInput, 'mode'>): boolean => !modeById(input.mode).naturalEnd;

/** How many rounds such a tournament usually has: a Swiss one enough to leave one unbeaten. */
export const usualRounds = (mode: NewTournamentInput['mode'], participants: number): number =>
  mode === 'swiss' ? Math.min(15, Math.max(3, Math.ceil(Math.log2(Math.max(2, participants))))) : 5;

/** Matches whose players are all known: each turn fills the tables in schedule order. */
function turnsOf(games: string[][], tables: number): number {
  let left = games;
  let turns = 0;
  while (left.length) {
    const busy = new Set<string>();
    const rest: string[][] = [];
    let playing = 0;
    for (const people of left) {
      if (playing < tables && !people.some((id) => busy.has(id))) {
        people.forEach((id) => busy.add(id));
        playing++;
      } else rest.push(people);
    }
    left = rest;
    turns++;
  }
  return turns;
}

/** Plays it through with made-up results: later matches depend on who wins the earlier ones. */
function playThrough(start: Tournament, rng: Rng): Estimate {
  let t = start;
  let matches = 0;
  let turns = 0;
  for (;;) {
    const now: Match[] = t.matches.filter((m) => m.status === 'pending' && m.tableId);
    if (now.length) {
      turns++;
      for (const m of now) {
        const { scoring, goalsToWin, winningSets } = rulesAt(t, m);
        const score = scoring === 'quick' ? 1 : goalsToWin;
        const first = rng() < 0.5;
        const set = first ? { a: score, b: 0 } : { a: 0, b: score };
        t = recordResult(t, m.id, Array.from({ length: scoring === 'quick' ? 1 : winningSets }, () => set));
        matches++;
      }
    } else if (canStartNextRound(t)) t = startNextRound(t, rng);
    else return { matches, turns };
  }
}

/** Null when the tournament cannot start like this. `rounds` counts in the modes without an end of their own. */
export function estimate(input: NewTournamentInput, rounds: number): Estimate | null {
  if (validateInput(input)) return null;
  // The same every time: an estimate must not change on every key press.
  const rng = seededRng(1);
  const t = createTournament(input, rng, 0);
  const tables = input.tableIds.length;
  if (endless(input)) {
    // Nobody plays twice in a round.
    const perRound = t.matches.filter((m) => !m.bye && m.sides.every((s) => s.participantIds.length)).length;
    return { matches: perRound * rounds, turns: Math.ceil(perRound / tables) * rounds };
  }
  if (modeById(input.mode).bracket || input.mode === 'last_one_standing') return playThrough(t, rng);
  const games = t.matches.filter((m) => !m.bye).sort((a, b) => a.round - b.round);
  return { matches: games.length, turns: turnsOf(games.map((m) => m.sides.flatMap((s) => s.participantIds)), tables) };
}

/**
 * When a tournament of this length would end, if that is later than the time there is for it
 * (at least five minutes later: it is only an estimate); else null.
 */
export function endsLate(minutes: number, time: { startsAt: number; endsAt: number }, now: number): number | null {
  const end = Math.max(now, time.startsAt) + minutes * 60_000;
  return end - time.endsAt >= 5 * 60_000 ? end : null;
}

/** About how many minutes one match takes with these rules, with changing over to the next one. */
export function matchMinutes(s: Pick<MatchSettings, 'scoring' | 'goalsToWin' | 'winningSets' | 'lower'>, sport: Sport = 'foosball'): number {
  if (s.scoring === 'quick') return 10;
  // Best of three is not always three sets.
  const minutes = (x: Pick<MatchSettings, 'goalsToWin' | 'winningSets'>) => (1 + (x.winningSets - 1) * 1.5) * x.goalsToWin * minutesPerUnit(sport) + 2;
  // About half of the matches are in the lower bracket.
  const average = s.lower ? (minutes(s) + minutes(s.lower)) / 2 : minutes(s);
  return Math.min(60, Math.max(3, Math.round(average)));
}
