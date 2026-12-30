// An event published over a booking that runs already: from the event's hold on, the table is the event's.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, PlayEventRes, TableRes, UserStatsRes } from '../../shared/api';
import type { PlayEvent } from '../../shared/types';
import { setup } from './setup';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17, 0);

/** Anna plays at one of two tables until T0+30'; an event is drafted for it: held from T0+15', on at T0+25'. */
async function playing() {
  const s = setup();
  const boss = await s.player('boss');
  const anna = await s.player('anna');
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json;
  await boss('POST', `/api/bar/${location.id}/open`, { open: true });
  const table = `/api/t/${location.tables[0].qrToken}`;
  const { pending } = (await anna<TableRes>('POST', `${table}/book`, { minutes: 30, conditionOk: true })).json.table.mine!;
  await boss('POST', `/api/bar/${location.id}/confirm/${pending!.token}`, { approve: true });
  const form = {
    locationId: location.id, type: 'tournament', name: 'Kupa', startsAt: T0 + 25 * MIN, endsAt: T0 + 180 * MIN, tableIds: [location.tables[0].id],
    setupMin: 10, teamForm: 'single', access: 'open',
  };
  const { event } = (await boss<PlayEventRes>('POST', '/api/events', form)).json;
  const change = (body: object) => boss<{ error?: string; params?: object }>('PATCH', `/api/events/${event.id}`, body);
  const booking = async () => (await s.storage.getLocation(location.id))!.bookings[0];
  /** Until when, in minutes from T0. */
  const until = async () => ((await booking()).endsAt - T0) / MIN;
  const cuts = async () => (await s.storage.events({ kinds: ['shorten'] })).map((e) => e.data);
  return { s, boss, anna, location, table, form, event, change, booking, until, cuts };
}
const publish = { status: 'published' };

describe('an event over a running booking', () => {
  it('the booking ends as the table becomes the event’s; the ticket, the log and the statistics say so', async () => {
    const { s, anna, table, event, change, until, cuts } = await playing();
    expect((await change(publish)).status).toBe(200);
    expect(await until()).toBe(15);
    expect((await anna<TableRes>('GET', table)).json.table.mine!.endsAt).toBe(T0 + 15 * MIN);
    expect(await cuts()).toEqual([{ until: T0 + 15 * MIN, eventId: event.id, name: 'Kupa' }]);
    s.tick(15 * MIN);
    expect((await anna<TableRes>('GET', table)).json.table).toMatchObject({ state: 'locked', eventId: event.id });
    s.tick(30 * MIN);
    expect((await anna<UserStatsRes>('GET', '/api/me/stats')).json.stats.tables.minutes).toBe(15);
  });

  it('the organizer is told first, if they ask: nothing is changed until they go on', async () => {
    const { change, until, cuts, event, s, location } = await playing();
    const told = await change({ ...publish, askCuts: true });
    expect([told.status, told.json]).toEqual([409, { error: 'err_event_cuts', params: { tables: '#1', at: T0 + 15 * MIN } }]);
    expect([await until(), await cuts()]).toEqual([30, []]);
    expect((await s.storage.getPlayEvent(event.id))!.status).toBe('draft');
    expect((await s.storage.getLocation(location.id))!.eventHolds ?? []).toEqual([]);
    expect((await change({ ...publish, askCuts: 'x' })).json.error).toBe('err_bad_request');
  });

  it('an event that begins at once ends it at once, and the ball is to be taken back', async () => {
    const { s, anna, table, form, change, until, booking } = await playing();
    s.tick(5 * MIN);
    expect((await change({ ...form, ...publish, startsAt: T0 + 6 * MIN })).status).toBe(200);
    expect(await until()).toBe(5);
    expect((await booking()).ball).toBe('out');
    expect((await anna<{ error: string }>('POST', `${table}/extend`, { minutes: 30 })).json.error).toBe('err_not_yours');
  });

  it('brought forward it cuts too; put off, what was cut stays so, once', async () => {
    const { form, change, until, cuts } = await playing();
    await change({ ...form, ...publish, startsAt: T0 + 60 * MIN });
    expect([await until(), await cuts()]).toEqual([30, []]);
    expect((await change({ ...form, startsAt: T0 + 20 * MIN, askCuts: true })).json.error).toBe('err_event_cuts');
    await change({ ...form, startsAt: T0 + 20 * MIN });
    expect(await until()).toBe(10);
    await change({ ...form, startsAt: T0 + 60 * MIN, askCuts: true });
    expect(await until()).toBe(10);
    expect(await cuts()).toHaveLength(1);
  });

  it('no overlap, or another table: nothing to ask, nothing changes', async () => {
    const { location, form, change, until, cuts } = await playing();
    expect((await change({ ...form, ...publish, askCuts: true, startsAt: T0 + 40 * MIN })).status).toBe(200);
    expect((await change({ ...form, askCuts: true, tableIds: [location.tables[1].id] })).status).toBe(200);
    expect([await until(), await cuts()]).toEqual([30, []]);
  });

  it('the event could not be written: the booking goes on as it was', async () => {
    const { s, change, until, cuts } = await playing();
    const { updatePlayEvent } = s.storage;
    s.storage.updatePlayEvent = () => Promise.reject(new Error('the disk is full'));
    expect((await change(publish)).status).toBe(500);
    s.storage.updatePlayEvent = updatePlayEvent;
    expect([await until(), await cuts()]).toEqual([30, []]);
  });

  it('the server stopped after the event was written: the hourly round ends the booking', async () => {
    const { s, location, event, until, cuts } = await playing();
    const ev: PlayEvent = (await s.storage.updatePlayEvent(event.id, (x) => void (x.status = 'published')))!.ev;
    await s.storage.updateLocation(location.id, (d) => void (d.eventHolds = [{ eventId: ev.id, name: ev.name, tableIds: ev.tableIds, from: T0 + 15 * MIN, until: ev.endsAt }]));
    await s.client()('GET', '/api/cron?key=cron-secret-cron-secret');
    expect([await until(), (await cuts()).length]).toEqual([15, 1]);
  });
});
