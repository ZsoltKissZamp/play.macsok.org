// The day of an event: check-in, tournaments, the match queue.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, MeRes, PlayEventRes, PlayEventSummary, ScreenRes, TableRes, TournamentRes, UserStatsRes } from '../../shared/api';
import { anonGet, setup } from './setup';

describe('API: eventDay', () => {
  it('the coin toss before a match: the same for both players, the organizer and the TV; by button, by the server, or none', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true })).json.location.id;
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 60 * 60_000, tableIds: [], teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const cili = await s.player('cili');
    const ids: string[] = [];
    for (const p of [anna, bea]) {
      await p('POST', `/api/events/${ev.id}/register`);
      ids.push((await p<MeRes>('GET', '/api/me')).json.user!.id);
    }
    await cili('POST', `/api/events/${ev.id}/register`);
    const tn = (
      await boss<TournamentRes>('POST', `/api/events/${ev.id}/tournaments`, {
        mode: 'round_robin',
        formation: 'single',
        playerIds: ids,
        tableIds: [tables[0].id],
        toss: { mode: 'button', decides: 'side' },
      })
    ).json.tournament;
    expect(tn.toss).toEqual({ mode: 'button', decides: 'side' });
    const m = tn.matches.find((x) => !x.bye)!;
    const url = `/api/events/${ev.id}/tournaments/${tn.id}`;
    // Not someone else's match, and not twice for the players.
    expect((await cili<{ error: string }>('POST', `${url}/toss`, { matchId: m.id })).json.error).toBe('err_not_your_match');
    expect((await anna('POST', `${url}/toss`, {})).status).toBe(400);
    const tossed = (await anna<TournamentRes>('POST', `${url}/toss`, { matchId: m.id })).json.tosses;
    expect(tossed).toEqual([{ matchId: m.id, winner: expect.any(Number), at: expect.any(Number) }]);
    expect([0, 1]).toContain(tossed[0].winner);
    expect((await bea<{ error: string }>('POST', `${url}/toss`, { matchId: m.id })).json.error).toBe('err_toss_done');
    // Bea, the organizer and anyone else see the same; the TV marks the winner on the table.
    for (const p of [bea, boss, cili]) expect((await p<TournamentRes>('GET', url)).json.tosses).toEqual(tossed);
    const tv = (await s.client()<ScreenRes>('GET', `/api/events/${ev.id}/screen`)).json;
    expect(tv.now).toMatchObject([{ matchId: m.id, toss: tossed[0].winner, decides: 'side' }]);
    // The organizer may toss again (a press by mistake): still one toss for the match.
    const again = (await boss<TournamentRes>('POST', `${url}/toss`, { matchId: m.id })).json.tosses;
    expect(again).toHaveLength(1);
    // After a result is entered: no more.
    await boss('POST', `${url}/result`, { matchId: m.id, sets: [{ a: 7, b: 3 }] });
    expect((await boss<{ error: string }>('POST', `${url}/toss`, { matchId: m.id })).json.error).toBe('err_toss_late');

    const make = (toss?: unknown) =>
      boss<TournamentRes & { error?: string }>('POST', `/api/events/${ev.id}/tournaments`, { mode: 'round_robin', formation: 'single', playerIds: ids, tableIds: [tables[0].id], toss });
    expect((await make({ mode: 'sometimes' })).status).toBe(400);
    // By the server: the match is tossed as it gets the (now free) table; the players cannot toss it.
    const auto = (await make({ mode: 'auto', decides: 'kickoff' })).json;
    expect(auto.toss).toEqual({ mode: 'auto', decides: 'kickoff' });
    const am = auto.tournament.matches.find((x) => !x.bye)!;
    expect(am.tableId).toBe(tables[0].id);
    expect(auto.tosses).toEqual([{ matchId: am.id, winner: expect.any(Number), at: expect.any(Number) }]);
    const aurl = `/api/events/${ev.id}/tournaments/${auto.tournament.id}`;
    expect((await anna<{ error: string }>('POST', `${aurl}/toss`, { matchId: am.id })).json.error).toBe('err_toss_done');
    // None asked for: none, not even by the organizer.
    const off = (await make()).json;
    expect(off.toss).toEqual({ mode: 'off', decides: 'choice' });
    const om = off.tournament.matches.find((x) => !x.bye)!;
    expect((await boss<{ error: string }>('POST', `/api/events/${ev.id}/tournaments/${off.tournament.id}/toss`, { matchId: om.id })).json.error).toBe('err_toss_off');
    expect((await boss<TournamentRes>('GET', `/api/events/${ev.id}/tournaments/${off.tournament.id}`)).json.tosses).toEqual([]);
  });

  it('fixed positions: the whole schedule at the start, and each player told where to play', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const names = ['anna', 'bea', 'cili', 'dora', 'edit'];
    const players = await Promise.all(names.map((x) => s.player(x)));
    const loc = (await boss<{ location: { id: string; tables: Array<{ id: string }> } }>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json.location;
    await s.storage.updateLocation(loc.id, (d) => void (d.tables[1].sport = 'darts'));
    const start = Date.UTC(2026, 11, 7, 18, 0);
    const form = { locationId: loc.id, type: 'club_night', name: 'Klubest', startsAt: start, endsAt: start + 3600_000, tableIds: [loc.tables[0].id], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' };
    const id = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event.id;
    await boss('PATCH', `/api/events/${id}`, { ...form, status: 'published' });
    for (const p of players) await p('POST', `/api/events/${id}/register`, {});
    const playerIds = (await boss<PlayEventRes>('GET', `/api/events/${id}`)).json.event.participants!.map((p) => p.userId);
    const make = (more: object) =>
      boss<TournamentRes & { error?: string }>('POST', `/api/events/${id}/tournaments`, { mode: 'fixed_positions', formation: 'rotating', playerIds, tableIds: [loc.tables[0].id], toss: { mode: 'button', decides: 'side' }, ...more });

    expect((await make({ tableIds: [loc.tables[1].id] })).json.error).toBe('err_foosball_only');
    expect((await make({ playerIds: playerIds.slice(0, 3) })).json.error).toBe('err_min_players');
    const made = (await make({ options: { positionTimes: 2 } })).json;
    expect(made.tournament.matches).toHaveLength(10);
    // The sides are given: a toss is for the kick-off only.
    expect(made.toss).toEqual({ mode: 'button', decides: 'kickoff' });

    // On the table now: the first side is on the left, and the one in front comes first.
    const row = made.queue!.now[0];
    const at = ['left_front', 'left_back', 'right_front', 'right_back'];
    const seated = row.sides.flatMap((x) => x.split(' & '));
    for (const [i, name] of seated.entries()) {
      const who = players[names.findIndex((x) => name.toLowerCase().startsWith(x))];
      expect((await who<PlayEventRes>('GET', `/api/events/${id}`)).json.event.myMatch).toMatchObject({ matchId: row.matchId, position: at[i] });
    }
    // A number that makes no sense is once.
    expect((await make({ options: { positionTimes: 99 } })).json.tournament.matches).toHaveLength(5);
  });

  it('the day: check-in, walk-in, a tournament run by the organizer', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    await boss('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' });
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A2' })).json.location.tables;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (
      await bar<PlayEventRes>('POST', '/api/events', {
        locationId: id,
        type: 'tournament',
        name: 'Kupa',
        startsAt: t0 + 120 * 60_000,
        endsAt: t0 + 360 * 60_000,
        tableIds: tables.map((x) => x.id),
        teamForm: 'single',
        access: 'open',
      })
    ).json.event;
    await bar('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    // How results count: admins and local admins switch it, bar staff only see it; the event and its link stay.
    const link = (await bar<PlayEventRes>('POST', `/api/events/${ev.id}/invite-link`)).json.event.inviteToken;
    expect((await bar<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event).toMatchObject({ resultConfirm: 'both', canSetResultConfirm: false });
    expect((await bar('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'single' })).status).toBe(403);
    expect((await boss('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'nope' })).status).toBe(400);
    const switched = (await boss<PlayEventRes>('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'single' })).json.event;
    expect(switched).toMatchObject({ id: ev.id, resultConfirm: 'single', canSetResultConfirm: true, inviteToken: link });
    await boss('POST', `/api/events/${ev.id}/result-confirm`, { mode: 'both' });
    const names = ['anna', 'bea', 'cili'];
    const players = [];
    for (const n of names) {
      const p = await s.player(n);
      await p('POST', `/api/events/${ev.id}/register`);
      players.push(p);
    }
    // Too early to say "I am here"; an hour before it works.
    expect((await players[0]<{ error: string }>('POST', `/api/events/${ev.id}/checkin`)).json.error).toBe('err_event_closed');
    s.tick(60 * 60_000);
    expect((await players[0]<PlayEventRes>('POST', `/api/events/${ev.id}/checkin`)).json.event.me?.checkedIn).toBe(true);
    // The bar ticks Bea; Dani turns up without signing up.
    const beaId = (await players[1]<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await players[0]('POST', `/api/events/${ev.id}/participants/${beaId}/checkin`, { checkedIn: true })).status).toBe(403);
    await bar('POST', `/api/events/${ev.id}/participants/${beaId}/checkin`, { checkedIn: true });
    const dani = await s.player('dani');
    const daniId = (await dani<MeRes>('GET', '/api/me')).json.user!.id;
    const after = await bar<PlayEventRes>('POST', `/api/events/${ev.id}/participants`, { userId: daniId });
    expect(after.json.event).toMatchObject({ registered: 4, checkedIn: 3 });
    const here = after.json.event.participants!.filter((p) => p.checkedIn).map((p) => p.userId);

    // The wizard: round robin of those here.
    const body = { mode: 'round_robin', formation: 'single', playerIds: here, tableIds: tables.map((x) => x.id), settings: { goalsToWin: 5 } };
    expect((await players[0]('POST', `/api/events/${ev.id}/tournaments`, body)).status).toBe(403);
    const created = await bar<TournamentRes & { error?: string; params?: { n: number } }>('POST', `/api/events/${ev.id}/tournaments`, {
      ...body,
      playerIds: here.slice(0, 1),
    });
    expect(created.json).toMatchObject({ error: 'err_min_players', params: { n: 2 } });
    const tn = (await bar<TournamentRes>('POST', `/api/events/${ev.id}/tournaments`, body)).json.tournament;
    expect(tn.matches.length).toBe(3);
    const base = `/api/events/${ev.id}/tournaments/${tn.id}`;
    // Players follow it; only the organizer enters results (for now).
    expect((await players[0]<TournamentRes>('GET', base)).json).toMatchObject({ canManage: false, tournament: { id: tn.id } });
    const m = tn.matches.find((x) => x.tableId)!;
    expect((await players[0]('POST', `${base}/result`, { matchId: m.id, sets: [{ a: 5, b: 2 }] })).status).toBe(403);
    // A player enters their own match only; the log keeps who did it.
    const annaId = (await players[0]<MeRes>('GET', '/api/me')).json.user!.id;
    const own = tn.matches.find((x) => x.tableId && tn.participants.some((p) => p.playerIds.includes(annaId) && x.sides.some((sd) => sd.participantIds.includes(p.id))));
    const notOwn = tn.matches.find((x) => x.tableId && x.id !== own?.id);
    if (notOwn && !notOwn.sides.some((sd) => tn.participants.some((p) => p.playerIds.includes(annaId) && sd.participantIds.includes(p.id))))
      expect((await players[0]<{ error: string }>('POST', `${base}/report`, { matchId: notOwn.id, sets: [{ a: 5, b: 2 }] })).json.error).toBe(
        'err_not_your_match',
      );
    if (own) {
      // Once it was started; the TV shows its clock.
      const early = await players[0]<{ error: string }>('POST', `${base}/report`, { matchId: own.id, sets: [{ a: 5, b: 1 }] });
      expect([early.status, early.json.error]).toEqual([400, 'err_match_not_started']);
      const begun = (await players[0]<TournamentRes>('POST', `${base}/start`, { matchId: own.id })).json;
      const { startedAt } = begun.tournament.matches.find((x) => x.id === own.id)!;
      expect(startedAt).toBeGreaterThan(0);
      expect((await players[0]<ScreenRes>('GET', `/api/events/${ev.id}/screen`)).json.now.find((x) => x.matchId === own.id)).toMatchObject({ startedAt });
      const rep = await players[0]<TournamentRes & { outcome: string }>('POST', `${base}/report`, { matchId: own.id, sets: [{ a: 5, b: 1 }] });
      expect(rep.json.outcome).toBe('recorded');
      expect(rep.json.reports).toMatchObject([{ matchId: own.id, name: 'anna', staff: false }]);
      // The organizer settles it (and so it is no longer the players').
      await bar('POST', `${base}/result`, { matchId: own.id, sets: [{ a: 5, b: 1 }] });
      expect((await players[0]<{ error: string }>('POST', `${base}/report`, { matchId: own.id, sets: [{ a: 1, b: 5 }] })).json.error).toBe(
        'err_result_confirmed',
      );
    }
    expect((await bar<{ error: string }>('POST', `${base}/result`, { matchId: m.id, sets: [{ a: 3, b: 3 }] })).json.error).toBe('err_no_draw');
    const r = await bar<TournamentRes>('POST', `${base}/result`, { matchId: m.id, sets: [{ a: 5, b: 2 }] });
    expect(r.json.tournament.matches.find((x) => x.id === m.id)?.status).toBe('done');
    for (const x of r.json.tournament.matches.filter((y) => y.status === 'pending'))
      await bar('POST', `${base}/result`, { matchId: x.id, sets: [{ a: 2, b: 5 }] });
    // Light sync: the same version gets "unchanged".
    const cur = (await players[0]<TournamentRes>('GET', base)).json;
    expect((await players[0]<{ unchanged?: boolean }>('GET', `${base}?v=${cur.version}`)).json.unchanged).toBe(true);
    expect((await bar<TournamentRes>('POST', `${base}/finish`)).json.tournament.status).toBe('finished');
    expect((await players[0]<TournamentRes>('GET', `${base}?v=${cur.version}`)).json.tournament.status).toBe('finished');
    const done = (await anonGet(s, `/api/events/${ev.id}`)).event.tournaments;
    expect(done).toMatchObject([{ id: tn.id, status: 'finished' }]);
    expect(done[0].podium.map((p) => p.place)).toEqual([1, 2, 3]);

    // The archive: past events, newest first, with the podiums; drafts stay hidden.
    const draftBody = { locationId: id, type: 'other', name: 'Titok', startsAt: t0 + 180 * 60_000, endsAt: t0 + 240 * 60_000, teamForm: 'single', access: 'open' };
    const draft = (await bar<PlayEventRes>('POST', '/api/events', { ...draftBody, tableIds: [] })).json.event;
    // The archive is for logged-in users (here: a player of the tournament).
    const anon = s.client();
    const member = players[1];
    const past = async (q = '') => (await member<PlayEventSummary[]>('GET', `/api/events?past=1${q}`)).json;
    expect(await past()).toEqual([]); // not over yet
    expect((await anon<{ error: string }>('GET', '/api/events?past=1')).json.error).toBe('err_login_required');
    s.tick(5 * 60 * 60_000);
    const list = await past();
    expect(list.map((e) => e.id)).toEqual([ev.id]);
    expect(list[0].results).toEqual([{ name: tn.name, podium: done[0].podium }]);
    expect((await bar<PlayEventSummary[]>('GET', `/api/events?past=1&locationId=${id}`)).json.map((e) => e.id)).toEqual([draft.id, ev.id]);
    expect(await past(`&before=${list[0].startsAt}`)).toEqual([]);
    expect((await anon('GET', '/api/events?past=1')).status).toBe(401);
    // Once over, a visitor no longer sees it, nor its page or tournament; members do.
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    expect((await anon<{ error: string }>('GET', `/api/events/${ev.id}`)).json.error).toBe('err_login_required');
    expect((await anon('GET', base)).status).toBe(401);
    expect((await member<PlayEventRes>('GET', `/api/events/${ev.id}`)).status).toBe(200);
    // Upcoming lists keep it for members for a day after it ended.
    expect((await member<PlayEventSummary[]>('GET', '/api/events')).json.map((e) => e.id)).toEqual([ev.id]);
    s.tick(25 * 60 * 60_000);
    expect((await member<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);

    // Each player sees their own summary, and only theirs: the tournament is in it.
    const mine = (await players[0]<UserStatsRes>('GET', '/api/me/stats')).json.stats;
    expect(mine.tournaments).toMatchObject({ played: 1, list: [{ eventId: ev.id, tournamentId: tn.id, finished: true }] });
    expect(mine.matches.played).toBeGreaterThan(0);
    expect(mine.matches.won + mine.matches.lost + mine.matches.drawn).toBe(mine.matches.played);
    expect(mine.events).toEqual({ joined: 1, attended: 1 });
    // Asking for someone else's gets one's own (here: nothing).
    const outsider = await s.player('zoli');
    const theirs = (await outsider<UserStatsRes>('GET', `/api/me/stats?userId=${annaId}`)).json.stats;
    expect(theirs).toMatchObject({ matches: { played: 0 }, tournaments: { played: 0 }, events: { joined: 0 } });
    // A later period leaves it out; a bad one is refused; visitors have none.
    const later = (await players[0]<UserStatsRes>('GET', `/api/me/stats?from=${ev.endsAt + 60 * 60_000}`)).json;
    expect(later.stats.tournaments.played).toBe(0);
    expect((await players[0]('GET', '/api/me/stats?from=-1')).status).toBe(400);
    expect((await players[0]('GET', '/api/me/stats?from=abc')).status).toBe(400);
    expect((await anon('GET', '/api/me/stats')).status).toBe(401);
  });

  it('on now: own booking, a joined game, and every running tournament, also at one location', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const [anna, bela] = [await s.player('anna'), await s.player('bela')];
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json.location;
    await boss('POST', `/api/bar/${loc.id}/open`, { open: true });
    const meOf = async (c: typeof anna) => (await c<MeRes>('GET', '/api/me')).json;
    const now = async (c: typeof anna) => (await meOf(c)).myNow;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    // The tables stay free of the event: they can be booked meanwhile.
    const ev = (await boss<PlayEventRes>('POST', '/api/events', { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: t0 + 600_000, endsAt: t0 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' })).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    const players = [(await meOf(anna)).user!.id, (await meOf(bela)).user!.id];
    for (const userId of players) await boss('POST', `/api/events/${ev.id}/participants`, { userId });
    expect(await now(anna)).toEqual([]);

    // Asked for, then running; Béla joins the game.
    const qr = loc.tables[0].qrToken!;
    const booked = await anna<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 60, conditionOk: true, game: 'singles' });
    expect(await now(anna)).toMatchObject([{ kind: 'booking', qrToken: qr, pending: true }]);
    await boss('POST', `/api/bar/${loc.id}/confirm/${booked.json.table.mine!.pending!.token}`, { approve: true });
    expect(await now(bela)).toEqual([]);
    await bela('POST', `/api/t/${qr}/game/join`);
    expect(await now(bela)).toMatchObject([{ kind: 'game', qrToken: qr, pending: false, locationName: 'Klub' }]);

    // Two tournaments at once, at the same place.
    for (const name of ['A', 'B'])
      expect((await boss('POST', `/api/events/${ev.id}/tournaments`, { name, mode: 'round_robin', formation: 'single', playerIds: players, tableIds: [loc.tables[1].id], settings: { goalsToWin: 5 } })).status).toBe(200);
    expect((await now(anna)).map((x) => x.kind)).toEqual(['booking', 'tournament', 'tournament']);
    expect((await now(bela))[1]).toMatchObject({ eventId: ev.id, eventName: 'Kupa', match: { opponent: 'anna' } });
    expect(await now(boss)).toEqual([]);
    // The booking is over; the tournaments go on past the event's end, not for ever.
    s.tick(4 * 3600_000 + 1);
    expect((await now(anna)).map((x) => x.kind)).toEqual(['tournament', 'tournament']);
    s.tick(6 * 3600_000);
    expect(await now(anna)).toEqual([]);
  });

  it('the common match queue (PLAN.md 19.): one table, two tournaments, a break, the organizer moves', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const cs = [];
    for (const n of ['anna', 'bela', 'cili', 'dani']) cs.push(await s.player(n));
    const [anna, bela, cili] = cs;
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const ev = (await boss<PlayEventRes>('POST', '/api/events', { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: t0 + 600_000, endsAt: t0 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' })).json.event;
    const url = `/api/events/${ev.id}`;
    await boss('PATCH', url, { status: 'published' });
    const ids: string[] = [];
    for (const c of cs) ids.push((await c<MeRes>('GET', '/api/me')).json.user!.id);
    for (const userId of ids) await boss('POST', `${url}/participants`, { userId });
    expect((await anna<{ error: string }>('POST', `${url}/break`, { minutes: 5 })).json.error).toBe('err_break_none');
    const mk = (name: string, playerIds: string[]) =>
      boss<TournamentRes>('POST', `${url}/tournaments`, { name, mode: 'round_robin', formation: 'single', playerIds, tableIds: [loc.tables[0].id], settings: { goalsToWin: 5 } });
    const one = (await mk('Egy', ids.slice(0, 2))).json.tournament.id;
    await mk('Két', ids.slice(2));
    const q = async (c: typeof anna) => (await c<PlayEventRes>('GET', url)).json.event.queue!;
    expect((await q(anna)).now.map((x) => x.tournamentName)).toEqual(['Egy']);
    expect((await q(anna)).next).toMatchObject([{ tournamentName: 'Két', position: 1, mine: false }]);
    expect((await anonGet(s, url)).event.queue).toBeUndefined();

    // Anna has to go: Cili and Dani play. She is seen as away; only organizers see whom to send.
    const r = (await anna<PlayEventRes>('POST', `${url}/break`, { minutes: 5 })).json.event.queue!;
    expect(r).toMatchObject({ plays: true, breaksLeft: 1, now: [{ tournamentName: 'Két' }], next: [{ away: ['anna'], mine: true }] });
    expect(r.people).toBeUndefined();
    expect((await q(boss)).people).toHaveLength(4);
    expect((await bela<PlayEventRes>('GET', url)).json.event.myMatch).toMatchObject({ tableName: null });
    expect((await bela('POST', `${url}/participants/${ids[2]}/break`, { minutes: 5 })).status).toBe(403);
    expect((await bela('POST', `${url}/queue`, { matchId: r.next[0].matchId, move: 'next' })).status).toBe(403);

    // Cili is sent on a break too: nobody can play. Anna's time is up: the first look puts her match on.
    expect((await boss<PlayEventRes>('POST', `${url}/participants/${ids[2]}/break`, { minutes: 15 })).json.event.queue!.now).toEqual([]);
    s.tick(5 * 60_000);
    expect((await bela<TournamentRes>('GET', `${url}/tournaments/${one}`)).json.queue!.now).toMatchObject([{ tournamentName: 'Egy', away: [] }]);
    // The other one is called although Cili is away, then "later" swaps them.
    const other = (await q(boss)).next[0].matchId;
    await boss('POST', `${url}/queue`, { matchId: other, move: 'next' });
    const swapped = await boss<PlayEventRes>('POST', `${url}/queue`, { matchId: (await q(boss)).now[0].matchId, move: 'later' });
    expect(swapped.json.event.queue!.now).toMatchObject([{ matchId: other, away: ['cili'], overdue: true }]);
    expect((await cili<PlayEventRes>('DELETE', `${url}/break`)).json.event.queue!.now[0]).toMatchObject({ away: [], overdue: false });
    expect((await boss('POST', `${url}/queue`, { matchId: other, move: 'up' })).status).toBe(400);
  });

  it('an open event’s tournaments show the players’ names without logging in (PLAN.md 24.), but not their ids', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const people: string[] = [];
    for (const n of ['anna', 'bela', 'cili']) people.push((await (await s.player(n))<MeRes>('GET', '/api/me')).json.user!.id);
    const startsAt = Date.UTC(2026, 11, 7, 17, 0);
    const make = async (access: string) => {
      const b = { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt, endsAt: startsAt + 3 * 3600_000, tableIds: [], teamForm: 'single', access };
      const { id } = (await boss<PlayEventRes>('POST', '/api/events', b)).json.event;
      await boss('PATCH', `/api/events/${id}`, { status: 'published' });
      for (const userId of people) await boss('POST', `/api/events/${id}/participants`, { userId });
      const cup = { mode: 'round_robin', formation: 'single', playerIds: people, tableIds: [loc.tables[0].id] };
      const tn = (await boss<TournamentRes>('POST', `/api/events/${id}/tournaments`, cup)).json.tournament;
      return { page: `/api/events/${id}/tournaments/${tn.id}`, tv: `/api/events/${id}/screen` };
    };
    const names = (t: { participants: Array<{ name: string }> }) => t.participants.map((p) => p.name).sort();
    const open = await make('open');
    const guest = s.client();
    const page = (await guest<TournamentRes>('GET', open.page)).json;
    const tv = (await guest<ScreenRes>('GET', open.tv)).json;
    expect(names(page.tournament)).toEqual(['anna', 'bela', 'cili']);
    expect(names(tv.tournaments[0])).toEqual(['anna', 'bela', 'cili']);
    for (const id of people) expect(JSON.stringify([page, tv])).not.toContain(id);
    // Who is logged in gets them: the page finds the viewer's own matches by them.
    expect((await boss<TournamentRes>('GET', open.page)).json.tournament.participants.flatMap((p) => p.playerIds).sort()).toEqual([...people].sort());
    // By invitation only: nothing for a visitor.
    const closed = await make('invite');
    for (const url of Object.values(closed)) expect((await guest('GET', url)).status).toBe(404);
  });

  it('the TV page: matches and tournaments for anyone who may see the event, nothing about breaks or the viewer', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const loc = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    const startsAt = Date.UTC(2026, 11, 7, 17, 30);
    const make = async (access: string) => {
      const b = { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt, endsAt: startsAt + 3 * 3600_000, tableIds: [loc.tables[0].id], teamForm: 'single', access };
      const { id } = (await boss<PlayEventRes>('POST', '/api/events', b)).json.event;
      await boss('PATCH', `/api/events/${id}`, { status: 'published' });
      return id;
    };
    const id = await make('open');
    const players: string[] = [];
    for (const n of ['anna', 'bela', 'cili']) {
      const p = await s.player(n);
      await p('POST', `/api/events/${id}/register`);
      players.push((await p<MeRes>('GET', '/api/me')).json.user!.id);
    }
    const tv = s.client();
    const url = `/api/events/${id}/screen`;
    const before = (await tv<ScreenRes>('GET', url)).json;
    expect(before).toMatchObject({ name: 'Kupa', locationName: 'Klub', open: true, now: [], next: [], tournaments: [] });
    const tn = (
      await boss<TournamentRes>('POST', `/api/events/${id}/tournaments`, { name: 'Esti', mode: 'round_robin', formation: 'single', playerIds: players, tableIds: [loc.tables[0].id], settings: { goalsToWin: 5 } })
    ).json.tournament;
    const on = (await tv<ScreenRes>('GET', `${url}?v=${before.version}`)).json;
    expect(on.now).toMatchObject([{ tableName: loc.tables[0].name }]);
    expect(on.next).toHaveLength(2);
    expect(on.tournaments.map((t) => t.name)).toEqual(['Esti']);
    expect((await tv('GET', `${url}?v=${on.version}`)).json).toMatchObject({ unchanged: true });
    await boss('POST', `/api/events/${id}/participants/${players[2]}/break`, { minutes: 5 });
    const rested = JSON.stringify((await tv<ScreenRes>('GET', url)).json);
    for (const key of ['breaks', 'away', 'people', 'mine', 'until']) expect(rested).not.toContain(`"${key}"`);
    await boss('POST', `/api/events/${id}/tournaments/${tn.id}/finish`);
    const over = (await tv<ScreenRes>('GET', url)).json;
    expect(over.now).toEqual([]);
    expect(Object.keys(over.podiums)).toEqual([tn.id]);
    // An event for the invited is not for a TV nobody is logged in on.
    const closed = await make('invite');
    expect((await tv('GET', `/api/events/${closed}/screen`)).status).toBe(404);
    expect((await boss<ScreenRes>('GET', `/api/events/${closed}/screen`)).json.open).toBe(false);
  });
});
