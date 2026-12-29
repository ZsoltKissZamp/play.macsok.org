// Playing together at a booking (PLAN.md 16.): joining someone's plan, the game for the stats,
// registered and local players, results and their confirmation, the DYP draw. Pure rules; the
// server keeps them.
import { fail } from '../errors';
import { settingsFor, unitOf } from '../engine/sports';
import { TOSS_DECIDES, type TossDecides } from '../engine/types';
import { sportOf } from '../location/tableInfo';
import { bannedHere, isRunning } from '../logic';
import {
  GAME_FORMATS,
  RULES_VERSION,
  type Booking,
  type Game,
  type GameFormat,
  type GamePlayer,
  type GameSession,
  type GameSidePlayer,
  type GameToss,
  type Id,
  type Intent,
  type LocationDoc,
  type Sport,
  type User,
} from '../types';

/** Joiners of one plan, and players at one booking (local ones included). */
export const MAX_INTENT_JOINERS = 7;
export const MAX_GAME_PLAYERS = 8;
/** The highest score one side can have. */
export const MAX_SCORE = 99;
/** The usual target, shown in the form. Foosball's is the longer one of a friendly game. */
export const targetOf = (sport: Sport): number => (sport === 'foosball' ? 10 : settingsFor(sport).goalsToWin);
/** After this, the local players' nicknames go (the privacy notice). */
export const LOCAL_NAME_DAYS = 30;

/** May join someone's plan or game here: not banned (anywhere or here), verified, rules accepted. */
export function checkPerson(doc: LocationDoc, user: User) {
  if (user.status === 'banned') fail('err_banned', 403);
  if (bannedHere(doc, user.id)) fail('err_banned_here', 403);
  if (!user.verified) fail('err_not_verified', 403);
  if (user.rulesVersion < RULES_VERSION) fail('err_rules', 403);
}

// ------------------------------------------------------------------ joining a plan

export function joinIntent(doc: LocationDoc, user: User, intentId: Id, now: number): Intent {
  checkPerson(doc, user);
  const i = doc.intents.find((x) => x.id === intentId) ?? fail('err_not_found', 404);
  if (i.userId === user.id) fail('err_intent_own');
  const joiners = i.joiners ?? [];
  if (joiners.some((j) => j.userId === user.id)) return i;
  if (joiners.length >= MAX_INTENT_JOINERS) fail('err_intent_full');
  i.joiners = [...joiners, { userId: user.id, userName: user.name, at: now }];
  return i;
}

export function leaveIntent(doc: LocationDoc, userId: Id, intentId: Id): boolean {
  const i = doc.intents.find((x) => x.id === intentId);
  if (!i?.joiners?.some((j) => j.userId === userId)) return false;
  i.joiners = i.joiners.filter((j) => j.userId !== userId);
  if (!i.joiners.length) delete i.joiners;
  return true;
}

// ------------------------------------------------------------------ the game at a booking

const userKey = (id: Id) => `u:${id}`;

/** The booker turns the game for the stats on (with a format), changes the format, or turns it off. */
export function setGame(b: Booking, format: GameFormat | null, now: number) {
  if (format === null) {
    delete b.game;
    return;
  }
  if (!GAME_FORMATS.includes(format)) fail('err_bad_request');
  if (b.game && b.game.format !== format) delete b.game.toss; // its sides were for the other format
  if (b.game) b.game.format = format;
  else b.game = { format, players: [{ key: userKey(b.userId), userId: b.userId, name: b.userName, at: now }] };
}

/** The booking is being played: the bar approved it (the ball is out), it has not ended. */
export const inPlay = isRunning;

function session(b: Booking | undefined, now: number) {
  if (!b || !b.game || !inPlay(b, now)) return fail('err_no_game');
  return b.game;
}

/** A registered player who is there says "I'm in" (they scanned the table's QR code). */
export function joinGame(doc: LocationDoc, b: Booking | undefined, user: User, now: number): GamePlayer {
  const g = session(b, now);
  checkPerson(doc, user);
  const had = g.players.find((p) => p.userId === user.id);
  if (had) return had;
  if (g.players.length >= MAX_GAME_PLAYERS) fail('err_game_full');
  const p: GamePlayer = { key: userKey(user.id), userId: user.id, name: user.name, at: now };
  g.players.push(p);
  return p;
}

/** A player leaves (not the booker: they turn the game off instead). */
export function leaveGame(b: Booking | undefined, userId: Id, now: number) {
  const g = session(b, now);
  if (b!.userId === userId) fail('err_bad_request');
  g.players = g.players.filter((p) => p.userId !== userId);
  dropToss(g, userKey(userId));
}

/** The booker adds a local player: a nickname, 2–30 characters. */
export function addLocal(b: Booking | undefined, name: unknown, now: number, id: Id): GamePlayer {
  const g = session(b, now);
  const n = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (n.length < 2 || n.length > 30) fail('err_bad_name');
  if (g.players.length >= MAX_GAME_PLAYERS) fail('err_game_full');
  const p: GamePlayer = { key: `l:${id}`, name: n, local: true, at: now };
  g.players.push(p);
  return p;
}

/** The booker takes someone off (not themselves). */
export function removePlayer(b: Booking | undefined, key: string, now: number) {
  const g = session(b, now);
  if (key === userKey(b!.userId)) fail('err_bad_request');
  g.players = g.players.filter((p) => p.key !== key);
  dropToss(g, key);
}

/** A player of the toss is gone: it was for a game that will not be played. */
function dropToss(g: GameSession, key: string) {
  if (g.toss?.sides.some((s) => s.includes(key))) delete g.toss;
}

// ------------------------------------------------------------------ results

const SIZES: Record<GameFormat, number> = { singles: 1, doubles: 2, dyp: 2 };

export interface ResultInput {
  sides: [string[], string[]];
  score: [number, number];
}

export function parseResult(b: { sides?: unknown; score?: unknown }): ResultInput {
  const ok = (x: unknown): x is string[] => Array.isArray(x) && x.every((k) => typeof k === 'string');
  const sides = b.sides as unknown[];
  const score = b.score as unknown[];
  if (!Array.isArray(sides) || sides.length !== 2 || !ok(sides[0]) || !ok(sides[1])) fail('err_bad_request');
  if (!Array.isArray(score) || score.length !== 2 || !score.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_SCORE))
    fail('err_bad_request');
  return { sides: [sides[0] as string[], sides[1] as string[]], score: [score[0] as number, score[1] as number] };
}

const RESULT_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

/** The id a page gives to the result it sends, so that the same one sent again is known; none from an older page. */
export function parseResultId(id: unknown): Id | undefined {
  if (id === undefined) return undefined;
  return typeof id === 'string' && RESULT_ID.test(id) ? id : fail('err_bad_request');
}

/** A result whose id is known has to be the very same one, sent again: else it would be lost without a word. */
export function checkSameResult(g: Game, b: Booking | undefined, reporter: Id, input: ResultInput, now: number) {
  session(b, now);
  const content = (sides: string[][], score: number[]) => JSON.stringify([sides, score]);
  const kept = content(g.sides.map((side) => side.map((p) => p.key)), g.score);
  if (g.bookingId !== b!.id || g.reportedBy !== reporter || kept !== content(input.sides, input.score)) fail('err_bad_request');
}

/**
 * Who may confirm a game: the registered players on the other side than whoever entered it (if
 * they did not play: anyone registered in it), never the one who entered it.
 */
export function confirmers(g: Pick<Game, 'sides' | 'reportedBy'>): Id[] {
  const mine = g.sides.findIndex((s) => s.some((p) => p.userId === g.reportedBy));
  const others = mine < 0 ? [...g.sides[0], ...g.sides[1]] : g.sides[1 - mine];
  return others.map((p) => p.userId).filter((id): id is Id => !!id && id !== g.reportedBy);
}

/**
 * A result, entered by the booker or a registered player of the game. The sides are players of the
 * booking, each once, as many as the format has. With a registered player to confirm it waits for
 * them; without one it counts at once, but not as a win or a loss.
 */
export function recordResult(doc: LocationDoc, b: Booking | undefined, reporter: Id, input: ResultInput, now: number, id: Id): Game {
  const g = session(b, now);
  const keys = checkSides(b!, g, reporter, input.sides);
  const byKey = new Map(g.players.map((p) => [p.key, p]));
  delete g.toss; // its game was played
  const side = (ks: string[]): GameSidePlayer[] =>
    ks.map((k) => {
      const p = byKey.get(k)!;
      return p.local ? { key: p.key, name: p.name, local: true } : { key: p.key, userId: p.userId, name: p.name };
    });
  const sides: [GameSidePlayer[], GameSidePlayer[]] = [side(input.sides[0]), side(input.sides[1])];
  const waitFor = confirmers({ sides, reportedBy: reporter });
  const sport = sportOf(doc.tables.find((t) => t.id === b!.tableId) ?? {});
  return {
    id,
    locationId: doc.id,
    tableId: b!.tableId,
    bookingId: b!.id,
    ...(sport === 'foosball' ? {} : { sport }),
    format: g.format,
    at: now,
    sides,
    score: input.score,
    reportedBy: reporter,
    status: waitFor.length ? 'pending' : 'final',
    winLoss: waitFor.length > 0,
    userIds: [...new Set(keys.map((k) => byKey.get(k)!.userId).filter((x): x is Id => !!x))],
  };
}

/** One of the game's players (or its booker), and two sides of its players, each once, as many as the format has. */
function checkSides(b: Booking, g: GameSession, by: Id, sides: [string[], string[]]): string[] {
  if (b.userId !== by && !g.players.some((p) => p.userId === by)) fail('err_game_not_yours', 403);
  const size = SIZES[g.format];
  const keys = [...sides[0], ...sides[1]];
  if (sides.some((s) => s.length !== size) || new Set(keys).size !== keys.length) fail('err_game_players');
  if (!keys.every((k) => g.players.some((p) => p.key === k))) fail('err_game_players');
  return keys;
}

export function parseToss(b: { sides?: unknown; decides?: unknown }): { sides: [string[], string[]]; decides: TossDecides } {
  const { sides } = parseResult({ sides: b.sides, score: [0, 0] });
  const decides = b.decides === undefined ? 'choice' : (TOSS_DECIDES.find((x) => x === b.decides) ?? fail('err_bad_request'));
  return { sides, decides };
}

/**
 * The coin toss before a game: a player of the game (or its booker) chooses the two sides and what
 * it decides, the server tosses. Once until that game's result: only the booker tosses again.
 */
export function tossGame(b: Booking | undefined, by: Id, input: ReturnType<typeof parseToss>, coin: () => 0 | 1, now: number): GameToss {
  const g = session(b, now);
  checkSides(b!, g, by, input.sides);
  if (g.toss && b!.userId !== by) fail('err_toss_done');
  g.toss = { sides: input.sides, winner: coin(), decides: input.decides, by, at: now };
  return g.toss;
}

/** A registered player of the other side agrees, or not (then it does not count). */
export function confirmGame(g: Game, userId: Id, ok: boolean, now: number) {
  if (g.status !== 'pending') fail('err_game_state');
  if (!confirmers(g).includes(userId)) fail('err_game_not_yours', 403);
  g.status = ok ? 'confirmed' : 'disputed';
  g.decidedBy = userId;
  g.decidedAt = now;
}

/** Counts in the stats. */
export const counts = (g: Game) => g.status === 'confirmed' || g.status === 'final';

// ------------------------------------------------------------------ DYP

/**
 * The next DYP game: the four who played least in this booking's games (ties at random), in two
 * random pairs, not the very same pairs as last time when there is another way.
 */
export function drawDyp(players: Pick<GamePlayer, 'key'>[], games: Pick<Game, 'sides'>[], random: () => number = Math.random): [string[], string[]] {
  if (players.length < 4) fail('err_game_players');
  const played = new Map<string, number>(players.map((p) => [p.key, 0]));
  for (const g of games) for (const p of [...g.sides[0], ...g.sides[1]]) if (played.has(p.key)) played.set(p.key, played.get(p.key)! + 1);
  const four = players
    .map((p) => ({ key: p.key, n: played.get(p.key)!, r: random() }))
    .sort((a, b) => a.n - b.n || a.r - b.r)
    .slice(0, 4)
    .map((x) => x.key);
  const pairings: Array<[string[], string[]]> = [
    [[four[0], four[1]], [four[2], four[3]]],
    [[four[0], four[2]], [four[1], four[3]]],
    [[four[0], four[3]], [four[1], four[2]]],
  ];
  const pairKey = (s: string[]) => [...s].sort().join('+');
  const last = games.at(-1);
  const lastPairs = new Set(last ? last.sides.map((s) => pairKey(s.map((p) => p.key))) : []);
  const fresh = pairings.filter(([a, b]) => !lastPairs.has(pairKey(a)) && !lastPairs.has(pairKey(b)));
  const pool = fresh.length ? fresh : pairings;
  return pool[Math.floor(random() * pool.length)];
}

// ------------------------------------------------------------------ the stats

export interface CasualStats {
  played: number;
  won: number;
  lost: number;
  drawn: number;
  goalsFor: number;
  goalsAgainst: number;
  lastAt: number | null;
}

/** A player's games that count: played always, goals where goals are counted, win / loss / draw only against a registered side. */
export function casualStats(games: Game[], userId: Id, from?: number): CasualStats {
  const s: CasualStats = { played: 0, won: 0, lost: 0, drawn: 0, goalsFor: 0, goalsAgainst: 0, lastAt: null };
  for (const g of games) {
    if (!counts(g) || (from !== undefined && g.at < from)) continue;
    const side = g.sides.findIndex((x) => x.some((p) => p.userId === userId));
    if (side < 0) continue;
    const [mine, theirs] = side === 0 ? g.score : [g.score[1], g.score[0]];
    s.played++;
    if (unitOf(g.sport ?? 'foosball') === 'goals') {
      s.goalsFor += mine;
      s.goalsAgainst += theirs;
    }
    if (g.winLoss) {
      if (mine === theirs) s.drawn++;
      else if (mine > theirs) s.won++;
      else s.lost++;
    }
    s.lastAt = Math.max(s.lastAt ?? 0, g.at);
  }
  return s;
}

/** Nicknames older than LOCAL_NAME_DAYS go: an empty name, shown as "local player". */
export function clearLocalNames(g: Game): boolean {
  let changed = false;
  for (const side of g.sides)
    for (const p of side)
      if (p.local && p.name) {
        p.name = '';
        changed = true;
      }
  return changed;
}

/** A deleted account: its name and id go from the game; the others' results stay. */
export function anonymizeGame(g: Game, userId: Id, deletedName: string): boolean {
  let changed = false;
  for (const side of g.sides)
    for (const p of side)
      if (p.userId === userId) {
        p.name = deletedName;
        delete p.userId;
        changed = true;
      }
  if (g.userIds.includes(userId)) {
    g.userIds = g.userIds.filter((x) => x !== userId);
    changed = true;
  }
  if (g.reportedBy === userId) g.reportedBy = '';
  if (g.decidedBy === userId) g.decidedBy = '';
  return changed;
}
