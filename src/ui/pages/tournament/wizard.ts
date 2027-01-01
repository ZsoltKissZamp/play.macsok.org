// What the tournament wizard works out from the event and from what the organizer has chosen so far.
import type { PlayEventView } from '../../../../shared/api';
import { fewestIn, MODES, modeById } from '../../../../shared/engine/modes';
import { settingsFor } from '../../../../shared/engine/sports';
import { type NewTournamentInput, validateInput } from '../../../../shared/engine/tournament';
import { DEFAULT_OPTIONS, type Formation, type Player } from '../../../../shared/engine/types';
import type { EventMode, EventType, Sport, TeamForm } from '../../../../shared/types';
import { type Choices, type Draft, playersNow } from './draft';

type Pair = [string, string];
export interface WizardTable {
  id: string;
  name: string;
  sport: Sport;
}
type WizardEvent = Pick<PlayEventView, 'id' | 'type' | 'name' | 'mode' | 'teamForm' | 'tables' | 'tournaments' | 'cup' | 'participants'>;

/** Changes some of the choices; a function gets them as they are by then. */
export type Change = (patch: Partial<Choices> | ((now: Choices) => Partial<Choices>)) => void;

/** Teams/units for a player count in a formation. */
export const unitsFor = (n: number, f: Formation) => (f === 'fixed_pairs' || f === 'draw_pairs' ? Math.floor(n / 2) : n);

/** Matches played at the same time in one round. */
export const matchesPerRound = (n: number, f: Formation) => (f === 'rotating' ? Math.floor(n / 4) : Math.floor(unitsFor(n, f) / 2));

/** The event's team form as the engine's formation. */
const formationOf = (x: TeamForm): Formation => (x === 'doubles' ? 'fixed_pairs' : x === 'dyp' ? 'draw_pairs' : 'single');

/** Who may be chosen: signed up, or waiting for a place. */
export const listed = (ev: WizardEvent) => (ev.participants ?? []).filter((p) => p.status === 'registered' || p.status === 'waitlist');

/** Pairs that named each other at sign-up, both of them here. */
function namedPairs(here: ReturnType<typeof listed>): Pair[] {
  const out: Pair[] = [];
  for (const p of here)
    if (p.partnerConfirmed && p.partnerId && p.userId < p.partnerId && here.some((x) => x.userId === p.partnerId)) out.push([p.userId, p.partnerId]);
  return out;
}

/** The wanted teams, or the first the system has if it does not have those. */
const formationIn = (mode: (typeof MODES)[number], wanted: Formation) => (mode.formations.includes(wanted) ? wanted : mode.formations[0]);

/** The event's own tables of a sport, or the location's if it has none of that. */
export function tablesOf(ev: WizardEvent, tablesAll: WizardTable[], sport: Sport): string[] {
  const offered = ev.tables.length ? ev.tables : tablesAll;
  return (offered.some((x) => x.sport === sport) ? offered : tablesAll).filter((x) => x.sport === sport).map((x) => x.id);
}

/** The system offered at each type of event, if the event names none. */
const USUAL_MODE: Record<EventType, EventMode> = {
  tournament: 'swiss',
  club_night: 'monster_dyp',
  practice: 'monster_dyp',
  league: 'round_robin',
  private: 'swiss',
  other: 'swiss',
};

/** What the wizard opens with: the draft as far as it still holds, else what the event says. */
export function firstChoices(ev: WizardEvent, tablesAll: WizardTable[], sportList: Sport[], draft: Draft | null): Choices {
  const people = listed(ev);
  const here = people.filter((p) => p.checkedIn);
  const hereIds = here.map((p) => p.userId);
  // One sport at a time: its tables, and its usual rules. First the sport the event has the most tables of.
  const offered = ev.tables.length ? ev.tables : tablesAll;
  const countOf = (x: Sport) => offered.filter((y) => y.sport === x).length;
  const kept = draft && tablesAll.some((x) => x.sport === draft.sport) && sportList.includes(draft.sport);
  const sport = kept ? draft.sport : [...sportList].sort((a, b) => countOf(b) - countOf(a))[0];
  const sameSport = draft?.sport === sport ? draft : null;
  return {
    selected: draft ? playersNow(draft, people.map((p) => p.userId), hereIds) : hereIds,
    mode: draft?.mode ?? ev.mode ?? USUAL_MODE[ev.type],
    formation: draft?.formation ?? formationOf(ev.teamForm),
    options: { ...DEFAULT_OPTIONS, ...draft?.options },
    pairs: draft ? draft.pairs : namedPairs(here),
    sport,
    tableIds: sameSport ? sameSport.tableIds.filter((x) => tablesAll.some((y) => y.id === x && y.sport === sport)) : tablesOf(ev, tablesAll, sport),
    settings: { ...settingsFor(sport), ...sameSport?.settings },
    name: draft?.name ?? '',
    // The coin toss before the matches: none, unless the organizer asks for it.
    toss: draft?.toss ?? { mode: 'off', decides: 'choice' },
    perMatch: draft?.perMatch ?? null,
    rounds: draft?.rounds ?? null,
  };
}

/** Only there can a part of the matches have rules of its own. */
export const hasLowerBracket = (mode: Choices['mode']) => mode === 'double_elimination';

/** The name it gets if none is typed in. */
function usualName(ev: WizardEvent, modeName: string): string {
  const nth = ev.tournaments.length ? ` #${ev.tournaments.length + 1}` : '';
  if (ev.cup) return modeName + nth;
  return nth ? `${ev.name} – ${modeName}${nth}` : ev.name;
}

/** The tournament these choices would start, and what is wrong with it. */
export function planOf(choices: Choices, ev: WizardEvent, modeName: string) {
  const { selected, mode, sport, tableIds, settings, options } = choices;
  const byId = new Map(listed(ev).map((p) => [p.userId, p]));
  const def = modeById(mode);
  // The chosen one is kept while a system that does not have it is looked at.
  const formation = formationIn(def, choices.formation);
  const players: Player[] = selected
    .flatMap((id) => byId.get(id) ?? [])
    .map((p) => ({ id: p.userId, name: p.name, level: null, position: 'any', archived: false, createdAt: 0 }));
  const pairs = choices.pairs.filter(([a, b]) => selected.includes(a) && selected.includes(b));
  const input: NewTournamentInput = {
    name: choices.name.trim() || usualName(ev, modeName),
    eventId: ev.id,
    mode,
    sport,
    formation,
    players,
    pairs: formation === 'fixed_pairs' ? pairs : undefined,
    tableIds,
    settings: hasLowerBracket(mode) && settings.scoring === 'goals' ? settings : { ...settings, lower: undefined },
    options,
  };
  const pairName = ([a, b]: Pair) => `${byId.get(a)?.name} / ${byId.get(b)?.name}`;
  return { def, formation, players, pairs, pairName, input, problem: validateInput(input) };
}
export type Plan = ReturnType<typeof planOf>;

/** About how long it takes, with what that was worked out from. */
export interface Length {
  matches: number;
  /** In minutes, as `perMatch`. */
  total: number;
  perMatch: number;
  rounds: number;
  /** The organizer ends it, so the number of rounds is a guess. */
  endless: boolean;
  /** Later than the event: when it would end, and until when there is time. */
  late: { end: string; until: string } | null;
}

/** The fewest players any system can start with. */
export const FEWEST_PLAYERS = Math.min(...MODES.map((m) => m.minParticipants));

/** Whether a system can be played by so many, and in what teams. */
export function fitOf(mode: (typeof MODES)[number], players: number, wanted: Formation) {
  const formation = formationIn(mode, wanted);
  const units = unitsFor(players, formation);
  const fewest = fewestIn(mode, formation);
  const tooFew = units < fewest;
  const badSize = !tooFew && !!mode.sizeProblem?.(units);
  return { formation, units, fewest, tooFew, badSize };
}

/** The systems that can be played in a sport. */
export const modesFor = (sport: Sport) => MODES.filter((m) => !m.foosballOnly || sport === 'foosball');

/** The list with one of it moved up or down; at the ends it stays. */
export function moved(list: string[], i: number, by: -1 | 1): string[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const out = list.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Those without a pair, paired at random; of an odd number one is left out. */
export function drawnPairs(ids: string[]): Pair[] {
  const rest = [...ids].sort(() => Math.random() - 0.5);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < rest.length; i += 2) out.push([rest[i], rest[i + 1]]);
  return out;
}
