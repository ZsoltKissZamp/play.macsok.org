// The times at a location are those of its own zone: every answer tells it, and the mails are written in it.
import { describe, expect, it } from 'vitest';
import type { AdminLocationRes, LocationView, MeRes, PlayEventRes, PlayEventSummary, ScreenRes, TableRes } from '../../shared/api';
import { setup } from './setup';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 7, 17, 0); // 17:00 in London, 19:00 in Bucharest

async function place(tz?: string) {
  const s = setup();
  const boss = await s.player('boss');
  const anna = await s.player('anna');
  const { location } = (await boss<AdminLocationRes>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json;
  const day = { open: 600, close: 1320 };
  if (tz) expect((await boss('PATCH', `/api/admin/locations/${location.id}`, { hours: { days: Array(7).fill(day), tz, auto: false } })).status).toBe(200);
  await boss('POST', `/api/bar/${location.id}/open`, { open: true });
  const form = {
    locationId: location.id, type: 'tournament', name: 'Kupa', startsAt: T0 + 24 * HOUR, endsAt: T0 + 27 * HOUR, tableIds: [],
    setupMin: 0, teamForm: 'single', access: 'open',
  };
  const { event } = (await boss<PlayEventRes>('POST', '/api/events', form)).json;
  await boss('PATCH', `/api/events/${event.id}`, { status: 'published' });
  await anna('POST', `/api/events/${event.id}/register`, {});
  /** The start as the mail to Anna has it. */
  const mailed = () => s.mails.filter((m) => m.to === 'anna@x.hu').at(-1)!.text.match(/\d\d:\d\d/)?.[0];
  return { anna, location, event, mailed };
}

describe('the time zone of a location', () => {
  it('is that of its opening hours, in every answer with a time in it', async () => {
    const { anna, location, event, mailed } = await place('Europe/London');
    const table = `/api/t/${location.tables[0].qrToken}`;
    await anna('POST', `${table}/book`, { minutes: 30, conditionOk: true });
    await anna('POST', `/api/locations/${location.id}/intents`, { at: T0 + 2 * HOUR, minutes: 60 });
    const get = async <R,>(path: string) => (await anna<R>('GET', path)).json;
    const me = await get<MeRes>('/api/me');
    const zones = [
      (await get<TableRes>(table)).location.tz,
      (await get<{ location: LocationView }>(`/api/locations/${location.id}`)).location.tz,
      (await get<PlayEventRes>(`/api/events/${event.id}`)).event.tz,
      (await get<PlayEventSummary[]>('/api/events'))[0].tz,
      (await get<ScreenRes>(`/api/events/${event.id}/screen`)).tz,
      me.activity!.intent!.tz,
      ...me.myNow.map((x) => (x.kind === 'tournament' ? '' : x.tz)),
    ];
    expect(zones).toEqual(Array(7).fill('Europe/London'));
    await expect.poll(mailed).toBe('17:00');
  });

  it('without opening hours it is the server’s, in the app and in the mails', async () => {
    const { anna, event, mailed } = await place();
    expect((await anna<PlayEventRes>('GET', `/api/events/${event.id}`)).json.event.tz).toBeNull();
    expect((await anna<MeRes>('GET', '/api/me')).json.timeZone).toBe('Europe/Bucharest');
    await expect.poll(mailed).toBe('19:00');
  });
});
