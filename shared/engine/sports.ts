// What each sport's tournaments start from: how a match is usually won, and what is counted.
// The organizer may change the rules; a tournament keeps its sport (missing: foosball).
import { type BuiltinSport, isBuiltinSport, type Sport } from '../types';
import { DEFAULT_SETTINGS, type MatchSettings, type Tournament } from './types';

/** What a set is counted in: goals; points; games (racks, at billiards); legs (darts). */
export type ScoreUnit = 'goals' | 'points' | 'games' | 'legs';

interface SportRules {
  unit: ScoreUnit;
  settings: Pick<MatchSettings, 'goalsToWin' | 'winningSets' | 'winBy'>;
  /** About how many minutes one goal, point, game or leg of the target takes (the loser's included). */
  perUnit: number;
}

const RULES: Record<BuiltinSport, SportRules> = {
  foosball: { unit: 'goals', settings: { goalsToWin: 7, winningSets: 1 }, perUnit: 0.8 },
  // Best of five, to 11, two points ahead.
  table_tennis: { unit: 'points', settings: { goalsToWin: 11, winningSets: 3, winBy: 2 }, perUnit: 0.4 },
  // Best of three, to 12.
  teqball: { unit: 'points', settings: { goalsToWin: 12, winningSets: 2 }, perUnit: 0.6 },
  billiards: { unit: 'games', settings: { goalsToWin: 3, winningSets: 1 }, perUnit: 9 },
  darts: { unit: 'legs', settings: { goalsToWin: 3, winningSets: 1 }, perUnit: 5 },
  air_hockey: { unit: 'goals', settings: { goalsToWin: 7, winningSets: 1 }, perUnit: 0.8 },
  other: { unit: 'points', settings: { goalsToWin: 10, winningSets: 1 }, perUnit: 0.8 },
};

/** A sport an admin added goes by the rules of "other". */
const rulesOf = (sport: Sport): SportRules => RULES[isBuiltinSport(sport) ? sport : 'other'];

export const tournamentSport = (t: Pick<Tournament, 'sport'>): Sport => t.sport ?? 'foosball';
export const unitOf = (sport: Sport): ScoreUnit => rulesOf(sport).unit;
export const minutesPerUnit = (sport: Sport): number => rulesOf(sport).perUnit;
export const settingsFor = (sport: Sport): MatchSettings => ({ ...DEFAULT_SETTINGS, ...rulesOf(sport).settings });

/**
 * Where the sets are what counts, they go before the points in the standings. Foosball stays with
 * the goals, as it has always been here.
 */
export const setsDecide = (t: Pick<Tournament, 'sport' | 'settings'>): boolean =>
  tournamentSport(t) !== 'foosball' && t.settings.scoring === 'goals' && t.settings.winningSets > 1;
