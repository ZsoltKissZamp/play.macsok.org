// A table switched off (or given a new QR code), or its location hidden, while somebody has it or waits for it: they
// can finish, nobody else gets in.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, MeRes, TableRes } from '../../shared/api';
import { setup } from './setup';

const MIN = 60_000;

/** Anna asked for the only table of a new location. */
async function asked() {
  const s = setup();
  const boss = await s.player('boss');
  const [anna, bea] = [await s.player('anna'), await s.player('bea')];
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json;
  await boss('POST', `/api/bar/${location.id}/open`, { open: true });
  const [{ id, qrToken }] = location.tables;
  const url = `/api/t/${qrToken}`;
  const { pending, bookingId } = (await anna<TableRes>('POST', `${url}/book`, { minutes: 30, conditionOk: true, game: 'singles' })).json.table.mine!;
  const approve = () => boss('POST', `/api/bar/${location.id}/confirm/${pending!.token}`, { approve: true });
  const ballBack = () => boss('POST', `/api/bar/${location.id}/bookings/${bookingId}/ball`, { ball: 'back' });
  const table = `/api/admin/locations/${location.id}/tables/${id}`;
  const switchOff = () => boss('PATCH', table, { active: false });
  const hide = () => boss('PATCH', `/api/admin/locations/${location.id}`, { public: false });
  return { s, boss, anna, bea, url, table, approve, ballBack, switchOff, hide };
}

describe('a table switched off while somebody has it', () => {
  it('its booker finishes: the page, the game and the end work until the ball is back', async () => {
    const { anna, url, approve, ballBack, switchOff } = await asked();
    await approve();
    await switchOff();
    const page = await anna<TableRes>('GET', url);
    expect(page.json.table).toMatchObject({ off: true, mine: { ball: 'out' } });
    expect((await anna('POST', `${url}/game/locals`, { name: 'Vendég' })).status).toBe(200);
    expect((await anna('POST', `${url}/end`)).status).toBe(200);

    // Over, but the ball is still out.
    const over = (await anna<TableRes>('GET', url)).json.table;
    expect([over.off, over.mine]).toEqual([true, undefined]);
    await ballBack();
    expect((await anna('GET', url)).status).toBe(404);
    expect((await anna<MeRes>('GET', '/api/me')).json.activity!.booking).toBeUndefined();
  });

  it('nobody else sees it: not a visitor, a player with nothing to do with it, or the admin', async () => {
    const { s, boss, anna, bea, url, approve, switchOff } = await asked();
    await approve();
    await switchOff();
    for (const c of [s.client(), bea, boss]) expect((await c('GET', url)).status).toBe(404);
    expect((await bea('POST', `${url}/book`, { minutes: 30, conditionOk: true })).status).toBe(404);
    expect((await bea('POST', `${url}/queue`)).status).toBe(404);
    expect((await anna('GET', url)).status).toBe(200);
  });

  it('who joined the game plays on, until they leave it or it is over', async () => {
    const { s, anna, bea, url, approve, switchOff } = await asked();
    const cili = await s.player('cili');
    await approve();
    for (const c of [bea, cili]) expect((await c('POST', `${url}/game/join`)).status).toBe(200);
    await switchOff();
    expect((await bea<TableRes>('GET', url)).json.table).toMatchObject({ off: true, game: { joined: true } });
    expect((await bea('GET', `${url}/game`)).status).toBe(200);
    expect((await cili('DELETE', `${url}/game/join`)).status).toBe(200);
    expect((await cili('GET', url)).status).toBe(404);
    await anna('POST', `${url}/end`);
    // The ball is the booker's matter.
    expect((await bea('GET', url)).status).toBe(404);
  });

  it('who waits for it sees that it is off, and can leave the queue', async () => {
    const { bea, url, approve, switchOff } = await asked();
    await approve();
    await bea('POST', `${url}/queue`);
    await switchOff();
    expect((await bea<TableRes>('GET', url)).json.table).toMatchObject({ off: true, myQueue: { position: 1, offered: false } });
    expect((await bea('DELETE', `${url}/queue`)).status).toBe(200);
    expect((await bea<MeRes>('GET', '/api/me')).json.activity!.queue).toBeUndefined();
    expect((await bea('GET', url)).status).toBe(404);
  });

  it('it cannot be had for longer, or again', async () => {
    const { s, anna, url, approve, switchOff } = await asked();
    await approve();
    await switchOff();
    s.tick(28 * MIN);
    expect((await anna<{ error: string }>('POST', `${url}/extend`, { minutes: 30 })).json.error).toBe('err_table_off');
    await anna('POST', `${url}/end`);
    expect((await anna('POST', `${url}/book`, { minutes: 30, conditionOk: true })).status).toBe(404);
  });

  it('a request waiting for the bar can be withdrawn, and is not approved', async () => {
    const { anna, url, approve, switchOff } = await asked();
    await switchOff();
    expect((await approve()).status).toBe(404);
    expect((await anna<TableRes>('GET', url)).json.table).toMatchObject({ off: true, mine: { pending: {} } });
    expect((await anna('DELETE', `${url}/book`)).status).toBe(200);
    expect((await anna('GET', url)).status).toBe(404);
  });

  it('switched on again it is like any other', async () => {
    const { boss, bea, anna, url, table, approve, switchOff } = await asked();
    await approve();
    await switchOff();
    await boss('PATCH', table, { active: true });
    for (const c of [anna, bea]) expect((await c<TableRes>('GET', url)).json.table.off).toBeUndefined();
  });

  it('switched on again, whoever waits gets their whole turn', async () => {
    const { s, boss, anna, bea, url, table, approve, ballBack, switchOff } = await asked();
    await approve();
    await bea('POST', `${url}/queue`);
    await switchOff();
    await anna('POST', `${url}/end`);
    await ballBack();
    s.tick(20 * MIN);
    await boss('PATCH', table, { active: true });
    const turn = async () => (await bea<TableRes>('GET', url)).json.table.myQueue;
    expect(await turn()).toMatchObject({ offered: true });
    // Saved again as it is: the turn goes on, it does not begin again.
    s.tick(2 * MIN);
    await boss('PATCH', table, { active: true });
    s.tick(2 * MIN);
    expect((await turn())?.offered).not.toBe(true);
  });
});

describe('a location hidden while somebody plays there', () => {
  it('its booker, who joined and who waits go on; nobody new gets in', async () => {
    const { s, anna, bea, url, approve, ballBack, hide } = await asked();
    const [cili, dani] = [await s.player('cili'), await s.player('dani')];
    await approve();
    await bea('POST', `${url}/game/join`);
    await cili('POST', `${url}/queue`);
    await hide();
    for (const c of [s.client(), dani]) expect((await c('GET', url)).status).toBe(404);
    expect((await dani('POST', `${url}/queue`)).status).toBe(404);
    expect((await dani('POST', `${url}/game/join`)).status).toBe(404);
    for (const c of [anna, bea, cili]) expect((await c('GET', url)).status).toBe(200);

    expect((await anna('POST', `${url}/end`)).status).toBe(200);
    expect((await bea('GET', url)).status).toBe(404);
    await ballBack();
    expect((await anna('GET', url)).status).toBe(404);
    // Their turn was promised before.
    expect((await cili<TableRes>('GET', url)).json.table.myQueue).toMatchObject({ offered: true });
    expect((await cili('POST', `${url}/book`, { minutes: 30, conditionOk: true })).status).toBe(200);
  });

  it('a request can be withdrawn, a place in the queue given up', async () => {
    const { anna, bea, url, hide } = await asked();
    await bea('POST', `${url}/queue`);
    await hide();
    expect((await bea('DELETE', `${url}/queue`)).status).toBe(200);
    expect((await anna('DELETE', `${url}/book`)).status).toBe(200);
    for (const c of [anna, bea]) expect((await c('GET', url)).status).toBe(404);
  });
});

it('a new QR code while playing: the old link is dead for the booker too, their booking leads to the new one', async () => {
  const { boss, anna, url, table, approve } = await asked();
  await approve();
  await boss('POST', `${table}/qr`);
  expect((await anna('GET', url)).status).toBe(404);
  const { qrToken } = (await anna<MeRes>('GET', '/api/me')).json.activity!.booking!;
  expect((await anna('POST', `/api/t/${qrToken}/end`)).status).toBe(200);
});
