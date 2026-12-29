// Two organizers with the same thing open: what the first one saved is not lost without a word when
// the second one saves what they opened earlier.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, PlayEventRes, TournamentRes } from '../../shared/api';
import type { SetScore } from '../../shared/engine/types';
import { setup } from './setup';

/** The clock of the setup. */
const T0 = Date.UTC(2026, 11, 7, 17, 0);
const HOUR = 3600_000;

/** A published event of the boss's, and its form's fields as the server takes them. */
async function eventOf(s: ReturnType<typeof setup>) {
  const boss = await s.player('boss');
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json;
  const startsAt = T0 + HOUR;
  const form = {
    locationId: location.id, type: 'tournament', name: 'Kupa', startsAt, endsAt: startsAt + 3 * HOUR, tableIds: [], setupMin: 0,
    capacity: null as number | null, teamForm: 'single', access: 'open',
  };
  const { event } = (await boss<PlayEventRes>('POST', '/api/events', form)).json;
  const url = `/api/events/${event.id}`;
  await boss('PATCH', url, { status: 'published' });
  const open = async () => (await boss<PlayEventRes>('GET', url)).json.event;
  const save = (change: object) => boss<PlayEventRes & { error?: string }>('PATCH', url, { ...form, ...change });
  return { boss, url, tableId: location.tables[0].id, open, save };
}

describe('two organizers change an event', () => {
  it('a form opened before the other one’s change is not saved over it, unless they say so', async () => {
    const { open, save } = await eventOf(setup());
    const { editedAt } = await open();
    expect((await save({ capacity: 16, editedAt })).status).toBe(200);

    const late = await save({ name: 'Nagy kupa', editedAt });
    expect([late.status, late.json.error]).toEqual([409, 'err_event_changed']);
    expect(await open()).toMatchObject({ name: 'Kupa', capacity: 16 });

    // The fresh one opened: it goes. And without saying what they saw, it is written over.
    expect((await save({ name: 'Nagy kupa', capacity: 16, editedAt: (await open()).editedAt })).status).toBe(200);
    expect((await save({ name: 'Kis kupa' })).status).toBe(200);
    expect(await open()).toMatchObject({ name: 'Kis kupa', capacity: null });
  });

  it('a sign-up, or the event’s new state, is not another organizer’s change', async () => {
    const s = setup();
    const { boss, url, open, save } = await eventOf(s);
    const { editedAt } = await open();
    expect((await (await s.player('anna'))('POST', `${url}/register`)).status).toBe(200);
    await boss('PATCH', url, { status: 'cancelled' });
    await boss('PATCH', url, { status: 'published' });
    expect((await save({ name: 'Nagy kupa', editedAt })).status).toBe(200);
    expect(await open()).toMatchObject({ name: 'Nagy kupa', registered: 1 });
  });

  it('two changes in one millisecond are two, and what is no time is refused', async () => {
    const { open, save } = await eventOf(setup());
    const first = (await save({ capacity: 8 })).json.event.editedAt;
    expect((await save({ capacity: 9 })).json.event.editedAt).not.toBe(first);
    expect((await save({ capacity: 10, editedAt: 'x' })).json.error).toBe('err_bad_request');
    expect((await open()).capacity).toBe(9);
  });

  it('players are not told when it was changed', async () => {
    const s = setup();
    const { url } = await eventOf(s);
    expect((await (await s.player('anna'))<PlayEventRes>('GET', url)).json.event.editedAt).toBeUndefined();
  });
});

describe('two organizers enter a match’s result', () => {
  async function matchOf(s: ReturnType<typeof setup>) {
    const { boss, url, tableId } = await eventOf(s);
    const players = [await s.player('anna'), await s.player('bea')];
    for (const p of players) await p('POST', `${url}/register`);
    const { participants } = (await boss<PlayEventRes>('GET', url)).json.event;
    const { tournament } = (
      await boss<TournamentRes>('POST', `${url}/tournaments`, {
        mode: 'round_robin', formation: 'single', playerIds: participants!.map((p) => p.userId), tableIds: [tableId], settings: { goalsToWin: 5 },
      })
    ).json;
    const matchId = tournament.matches[0].id;
    const base = `${url}/tournaments/${tournament.id}`;
    const send = (action: 'result' | 'clear', body: { sets?: SetScore[]; seen?: unknown }) =>
      boss<TournamentRes & { error?: string; params?: object }>('POST', `${base}/${action}`, { matchId, ...body });
    const sets = async () => (await boss<TournamentRes>('GET', base)).json.tournament.matches[0].sets;
    return { send, sets };
  }
  const five = (b: number) => [{ a: 5, b }];

  it('another result entered meanwhile is not replaced or cleared, unless they say so', async () => {
    const { send, sets } = await matchOf(setup());
    expect((await send('result', { sets: five(2), seen: [] })).status).toBe(200);

    const late = await send('result', { sets: five(3), seen: [] });
    expect([late.status, late.json]).toEqual([409, { error: 'err_result_changed', params: { score: '5:2' } }]);
    expect((await send('clear', { seen: five(1) })).json.error).toBe('err_result_changed');
    expect(await sets()).toEqual(five(2));

    // Corrected knowing what was there; and without saying what they saw.
    expect((await send('result', { sets: five(3), seen: five(2) })).status).toBe(200);
    expect((await send('result', { sets: five(4) })).status).toBe(200);
    expect(await sets()).toEqual(five(4));
  });

  it('nothing is lost: the same result entered twice, or one cleared meanwhile', async () => {
    const { send, sets } = await matchOf(setup());
    await send('result', { sets: five(2), seen: [] });
    expect((await send('result', { sets: five(2), seen: [] })).status).toBe(200);
    expect((await send('clear', { seen: five(2) })).status).toBe(200);
    expect((await send('result', { sets: five(3), seen: five(2) })).status).toBe(200);
    expect(await sets()).toEqual(five(3));
    expect((await send('result', { sets: five(4), seen: 'x' })).json.error).toBe('err_bad_request');
  });
});
