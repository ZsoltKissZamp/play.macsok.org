// The hourly round done by the server's own timer, without anybody calling /api/cron.
import { describe, expect, it, vi } from 'vitest';
import type { LocationDoc } from '../../shared/types';
import type { PlayEventRes } from '../../shared/api';
import { askCron, CRON_KEY, setup } from './setup';
import { settle } from '../helpers/testDb';

const HOUR = 3_600_000;

describe('the hourly round', () => {
  it('reminds once, at most an hour late, with no CRON_SECRET set', async () => {
    let timer = () => {};
    const s = setup({ cronSecret: undefined, every: (_ms, fn) => void (timer = fn) });
    const run = async () => {
      timer();
      await settle();
    };
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const loc = (await boss<{ location: LocationDoc }>('POST', '/api/admin/locations', { name: 'Klub', address: 'X', public: true, tables: 1 })).json.location;
    const startsAt = Date.UTC(2026, 11, 9, 17, 0); // two days ahead
    const made = await boss<PlayEventRes>('POST', '/api/events', {
      locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt, endsAt: startsAt + 3 * HOUR,
      tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open',
    });
    const id = made.json.event.id;
    await boss('PATCH', `/api/events/${id}`, { status: 'published' });
    await anna('POST', `/api/events/${id}/register`, {});
    const reminders = () => s.mails.filter((m) => m.to === 'anna@x.hu' && m.subject.startsWith('Holnap: Kupa')).length;

    await run();
    expect(reminders()).toBe(0);
    s.tick(24 * HOUR - HOUR / 2);
    await run();
    expect(reminders()).toBe(0);
    // Due now, but the last round was half an hour ago: it comes with the next one.
    s.tick(HOUR / 2 + 60_000);
    await run();
    expect(reminders()).toBe(0);
    s.tick(HOUR / 2);
    await run();
    expect(reminders()).toBe(1);
    s.tick(2 * HOUR);
    await run();
    expect(reminders()).toBe(1);
    expect((await askCron(s.app, 'Bearer ')).status).toBe(404);
  });

  it('from outside: only with the right key, and never with one in the address', async () => {
    const s = setup();
    expect((await s.cron()).status).toBe(200);
    for (const wrong of ['', 'Bearer', 'Bearer rossz', `Bearer ${CRON_KEY}x`, CRON_KEY]) expect([wrong, (await askCron(s.app, wrong)).status]).toEqual([wrong, 404]);
    // An address is written into the logs of the web server.
    expect((await s.client()('GET', `/api/cron?key=${CRON_KEY}`)).status).toBe(404);
  });

  it('an error does not stop the server; it is tried again in an hour', async () => {
    let timer = () => {};
    const s = setup({ every: (_ms, fn) => void (timer = fn) });
    const purge = vi.spyOn(s.storage, 'purgeLog').mockRejectedValueOnce(new Error('db'));
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = async () => {
      timer();
      await settle();
    };
    await run();
    expect(said).toHaveBeenCalledOnce();
    await run();
    expect(purge).toHaveBeenCalledTimes(1);
    s.tick(HOUR);
    await run();
    expect(purge).toHaveBeenCalledTimes(2);
    said.mockRestore();
  });
});
