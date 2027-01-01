// The game and the tournaments at a booking.
import { describe, expect, it } from 'vitest';
import type {
  AdminLocationRes,
  GameRes,
  GameRowView,
  LocationView,
  MeRes,
  MyGamesRes,
  PlayEventRes,
  PlayEventSummary,
  TableRes,
  TournamentRes,
  UserStatsRes,
} from '../../shared/api';
import { setup } from './setup';

describe('API: games', () => {
  it('playing together (PLAN.md 16.): joining a plan, the game for the stats, local players, confirming', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const made = await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 });
    const locId = made.json.location.id;
    const qr = made.json.location.tables[0].qrToken;
    await boss('POST', `/api/bar/${locId}/open`, { open: true });
    const anna = await s.player('anna');
    const bela = await s.player('bela');
    const cili = await s.player('cili');
    const dani = await s.player('dani');
    const anon = s.client();
    type Loc = { location: LocationView };

    // Anna plans to come; Béla and Cili would join. Not one's own, not anonymous.
    const at = Date.UTC(2026, 11, 7, 18, 0);
    const planned = await anna<Loc>('POST', `/api/locations/${locId}/intents`, { at, minutes: 60 });
    const intentId = planned.json.location.intents[0].id;
    expect((await anna<{ error: string }>('POST', `/api/locations/${locId}/intents/${intentId}/join`)).json.error).toBe('err_intent_own');
    expect((await anon('POST', `/api/locations/${locId}/intents/${intentId}/join`)).status).toBe(401);
    await bela('POST', `/api/locations/${locId}/intents/${intentId}/join`);
    const joined = await cili<Loc>('POST', `/api/locations/${locId}/intents/${intentId}/join`);
    expect(joined.json.location.intents[0]).toMatchObject({ joiners: ['bela', 'cili'], joined: true, mine: false });
    await cili('DELETE', `/api/locations/${locId}/intents/${intentId}/join`);
    expect((await anna<Loc>('GET', `/api/locations/${locId}`)).json.location.intents[0]).toMatchObject({ joiners: ['bela'], joined: false, mine: true });

    // Anna books for a DYP game; her plan's joiners come along.
    expect((await anna('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'chess' })).status).toBe(400);
    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'dyp' });
    expect(booked.json.table.mine?.joiners).toEqual(['bela']);
    expect(booked.json.table.game).toMatchObject({ format: 'dyp', mine: true, inPlay: false });
    // Nobody joins before the ball is out.
    expect((await bela<{ error: string }>('POST', `/api/t/${qr}/game/join`)).json.error).toBe('err_no_game');
    await boss('POST', `/api/bar/${locId}/confirm/${booked.json.table.mine!.pending!.token}`, { approve: true });

    // Those at the table say "I'm in"; Anna adds a local player; only she manages the list.
    expect((await bela<TableRes>('GET', `/api/t/${qr}`)).json.table.game).toMatchObject({ booker: 'anna', joined: false, inPlay: true });
    let g = (await bela<GameRes>('POST', `/api/t/${qr}/game/join`)).json;
    expect(g.players.find((p) => p.name === 'bela')).toMatchObject({ joinedPlan: true, me: true });
    await cili('POST', `/api/t/${qr}/game/join`);
    expect((await bela('POST', `/api/t/${qr}/game/locals`, { name: 'Feri' })).status).toBe(400);
    g = (await anna<GameRes>('POST', `/api/t/${qr}/game/locals`, { name: 'Feri' })).json;
    expect(g.players.map((p) => [p.name, p.local])).toEqual([
      ['anna', false],
      ['bela', false],
      ['cili', false],
      ['Feri', true],
    ]);
    const key = (name: string) => g.players.find((p) => p.name === name)!.key;

    // A DYP game: Anna & Feri against Béla & Cili; first the coin toss (Béla's), the same for everyone, once; Béla confirms.
    const dyp: [string[], string[]] = [[key('anna'), key('Feri')], [key('bela'), key('cili')]];
    expect((await dani('POST', `/api/t/${qr}/game/toss`, { sides: dyp })).status).toBe(403);
    const toss = (await bela<GameRes>('POST', `/api/t/${qr}/game/toss`, { sides: dyp, decides: 'side' })).json.toss!;
    expect(toss).toEqual({ sides: dyp, names: ['anna & Feri', 'bela & cili'], winner: expect.any(Number), decides: 'side', at: expect.any(Number) });
    expect((await cili<GameRes>('GET', `/api/t/${qr}/game`)).json.toss).toEqual(toss);
    expect((await cili<{ error: string }>('POST', `/api/t/${qr}/game/toss`, { sides: dyp })).json.error).toBe('err_toss_done');
    expect((await anna('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('bela')]], score: [10, 5] })).status).toBe(400);
    g = (await anna<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna'), key('Feri')], [key('bela'), key('cili')]], score: [10, 6] })).json;
    expect(g.toss).toBeUndefined(); // its game was played
    expect(g.games[0]).toMatchObject({ status: 'pending', canConfirm: false, canDelete: true });
    expect((await dani('POST', `/api/games/${g.games[0].id}/confirm`, { ok: true })).status).toBe(403);
    const mine = (await bela<MyGamesRes>('GET', '/api/me/games')).json;
    expect(mine.toConfirm).toMatchObject([{ id: g.games[0].id, locationName: 'Klub', tableName: '#1', canConfirm: true }]);
    expect((await bela<GameRowView>('POST', `/api/games/${g.games[0].id}/confirm`, { ok: true })).json.status).toBe('confirmed');

    // Against the local player alone: counts at once, not as a win.
    s.tick(60_000);
    await anna('PATCH', `/api/t/${qr}/game`, { format: 'singles' });
    g = (await anna<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('Feri')]], score: [10, 1] })).json;
    expect(g.games[0]).toMatchObject({ status: 'final', winLoss: false });
    s.tick(60_000);
    // Cili enters one against Béla, then takes it back.
    g = (await cili<GameRes>('POST', `/api/t/${qr}/game/results`, { sides: [[key('cili')], [key('bela')]], score: [3, 10] })).json;
    expect((await bela('DELETE', `/api/games/${g.games[0].id}`)).status).toBe(400);
    expect((await cili('DELETE', `/api/games/${g.games[0].id}`)).status).toBe(200);
    // Not a player of the game: no result.
    expect((await dani('POST', `/api/t/${qr}/game/results`, { sides: [[key('anna')], [key('bela')]], score: [10, 0] })).status).toBe(403);

    // The stats: the local player's results count for nobody.
    const st = async (c: typeof anna) => (await c<UserStatsRes>('GET', '/api/me/stats')).json.stats.casual;
    expect(await st(anna)).toEqual({ played: 2, won: 1, lost: 0, drawn: 0, goalsFor: 20, goalsAgainst: 7 });
    expect(await st(bela)).toEqual({ played: 1, won: 0, lost: 1, drawn: 0, goalsFor: 6, goalsAgainst: 10 });
    expect(await st(cili)).toEqual({ played: 1, won: 0, lost: 1, drawn: 0, goalsFor: 6, goalsAgainst: 10 });

    // After 30 days the local nickname goes; a deleted account's name goes from the games.
    s.tick(31 * 24 * 60 * 60_000);
    await s.cron();
    const games = await s.storage.listGames({ userId: 'x' }).then(() => s.storage.listGames({}));
    expect(games.flatMap((x) => [...x.sides[0], ...x.sides[1]]).filter((p) => p.local).map((p) => p.name)).toEqual(['', '']);
    await bela('DELETE', '/api/me', { password: 'jelszo123' });
    const after = await s.storage.listGames({});
    expect(after.flatMap((x) => [...x.sides[0], ...x.sides[1]]).some((p) => p.name === 'bela')).toBe(false);
  });

  it('tournaments at a booking (PLAN.md 19.): the booker runs them, local players too, in no list, continued later', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const [anna, bela, cili] = [await s.player('anna'), await s.player('bela'), await s.player('cili')];
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json.location;
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    type Err = { error: string };
    type Made = { eventId: string };
    const book = async (c: typeof anna, i: number) => {
      const qr = loc.tables[i].qrToken!;
      const r = await c<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'singles' });
      await boss('POST', `/api/bar/${loc.id}/confirm/${r.json.table.mine!.pending!.token}`, { approve: true });
      return `/api/t/${qr}/game`;
    };
    const game = await book(anna, 0);
    await bela('POST', `${game}/join`);
    expect((await bela<Err>('POST', `${game}/cup`, {})).json.error).toBe('err_not_yours');
    expect((await anna<Err>('POST', `${game}/cup`, { resume: true })).json.error).toBe('err_cup_resume');
    const { eventId } = (await anna<Made>('POST', `${game}/cup`, {})).json;
    expect((await anna<Made>('POST', `${game}/cup`, {})).json.eventId).toBe(eventId); // once
    // Who comes later can be chosen too.
    await anna('POST', `${game}/locals`, { name: 'Feri' });
    const url = `/api/events/${eventId}`;
    const ev = (await anna<PlayEventRes>('GET', url)).json.event;
    expect(ev).toMatchObject({ canManage: true, cup: { tableName: loc.tables[0].name, active: true } });
    // Those added at the same moment are in no set order.
    const order = ['anna', 'bela', 'Feri'];
    const ordered = (x: PlayEventRes['event']) => x.participants!.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    expect(ordered(ev).map((p) => [p.name, p.checkedIn])).toEqual([['anna', true], ['bela', true], ['Feri', true]]);
    // In no list, and not for others; nothing of an event's organizer either.
    expect((await boss<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    expect((await cili('GET', url)).status).toBe(404);
    expect((await s.client()('GET', url)).status).toBe(404);
    for (const [m, p] of [['PATCH', ''], ['POST', '/invite-link'], ['POST', '/participants'], ['GET', '/candidates'], ['DELETE', '/register'], ['POST', '/checkin'], ['POST', '/result-confirm']] as const)
      for (const c of [anna, boss]) expect((await c(m, `${url}${p}`, m === 'GET' ? undefined : { status: 'cancelled', mode: 'single' })).status).toBe(403);

    // The booked table only, whatever is asked for; Béla cannot start one.
    const ids = ev.participants!.map((p) => p.userId);
    const body = { name: 'Esti', mode: 'round_robin', formation: 'single', playerIds: ids, tableIds: [loc.tables[1].id], settings: { goalsToWin: 5 }, options: { seeding: 'order' } };
    expect((await bela('POST', `${url}/tournaments`, body)).status).toBe(403);
    const made = (await anna<TournamentRes>('POST', `${url}/tournaments`, body)).json;
    expect(made.tournament.tableIds).toEqual([loc.tables[0].id]);
    expect((await anna('POST', `${url}/tournaments/${made.tournament.id}/tables`, { tableIds: [loc.tables[1].id] })).status).toBe(403);
    expect((await bela<MeRes>('GET', '/api/me')).json).toMatchObject({ myEvents: [], myNow: [{ kind: 'game' }, { kind: 'tournament', name: 'Esti' }] });
    expect((await bela<GameRes>('GET', game)).json.cup).toMatchObject({ eventId, tournaments: [{ name: 'Esti', status: 'running' }] });
    // Béla's result against Feri counts at once (nobody could confirm it), against Anna it waits.
    const side = (x: { participantIds: string[] }) => made.tournament.participants.find((p) => x.participantIds.includes(p.id))!.playerIds[0];
    const of = (p: string, q: string) => made.tournament.matches.find((m) => m.sides.map(side).sort().join() === [p, q].sort().join())!;
    const tournament = `${url}/tournaments/${made.tournament.id}`;
    const report = async (id: string) => {
      // One table: the booker gives it to this match, and Béla starts it there.
      const at = (await anna<TournamentRes>('GET', tournament)).json.tournament.matches.find((m) => m.status === 'pending' && m.tableId)!;
      if (at.id !== id) {
        await anna('POST', `${url}/queue`, { matchId: id, move: 'next' });
        await anna('POST', `${url}/queue`, { matchId: at.id, move: 'later' });
      }
      await bela('POST', `${tournament}/start`, { matchId: id });
      return (await bela<TournamentRes>('POST', `${tournament}/report`, { matchId: id, sets: [{ a: 5, b: 2 }] })).json.tournament.matches.find((m) => m.id === id)!.status;
    };
    expect(await report(of(ids[1], ids[2]).id)).toBe('done');
    expect(await report(of(ids[0], ids[1]).id)).toBe('pending');
    expect((await bela<UserStatsRes>('GET', '/api/me/stats')).json.stats).toMatchObject({ matches: { played: 0 }, tournaments: { played: 1 }, events: { joined: 0 } });
    // Feri has no phone: Anna gives him a break. He leaves the game, but stays in the tournament.
    expect((await anna<PlayEventRes>('POST', `${url}/participants/${ids[2]}/break`, { minutes: 5 })).json.event.queue!.breaks).toMatchObject([{ name: 'Feri' }]);
    await anna('DELETE', `${game}/players/${encodeURIComponent(ids[2])}`);
    expect(ordered((await anna<PlayEventRes>('GET', url)).json.event).map((p) => [p.name, p.checkedIn])).toEqual([['anna', true], ['bela', true], ['Feri', false]]);

    // The time is up: the tournament stays, a new one cannot be started.
    s.tick(61 * 60_000);
    expect((await anna<PlayEventRes>('GET', url)).json.event.cup!.active).toBe(false);
    expect((await anna<Err>('POST', `${url}/tournaments`, body)).json.error).toBe('err_no_game');
    expect((await bela<MeRes>('GET', '/api/me')).json.myNow).toMatchObject([{ kind: 'tournament' }]);
    // The ball is back; Anna's next booking is at the other table: she goes on with it there.
    for (const b of (await s.storage.getLocation(loc.id))!.bookings) await boss('POST', `/api/bar/${loc.id}/bookings/${b.id}/ball`, { ball: 'back' });
    const game2 = await book(anna, 1);
    expect((await anna<GameRes>('GET', game2)).json.resumable).toEqual({ eventId, names: ['Esti'] });
    expect((await anna<Made>('POST', `${game2}/cup`, { resume: true })).json.eventId).toBe(eventId);
    const again = (await anna<PlayEventRes>('GET', url)).json.event;
    expect(again.cup).toMatchObject({ tableName: loc.tables[1].name, active: true });
    expect(again.queue!.now).toMatchObject([{ tableName: loc.tables[1].name }]);
    expect((await anna<GameRes>('GET', game2)).json.resumable).toBeUndefined();
    // The location can be deleted: it is no event ahead. The nickname goes after 30 days.
    s.tick(31 * 86400_000);
    await s.cron();
    const kept = (await s.storage.getPlayEvent(eventId))!;
    expect(JSON.stringify(kept)).not.toContain('Feri');
  });
});
