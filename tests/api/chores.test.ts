// The hourly round done by the server's own timer, without anybody calling /api/cron.
import { describe, expect, it, vi } from 'vitest';
import type { LocationDoc } from '../../shared/types';
import type { PlayEventRes } from '../../shared/api';
import { setup } from './setup';

const HOUR = 3_600_000;

describe('the hourly round', () => {
  it('reminds once, at most an hour late, with no CRON_SECRET set', async () => {
    let timer = () => {};
    const s = setup({ cronSecret: undefined, every: (_ms, fn) => void (timer = fn) });
    const run = async () => {
      timer();
      await new Promise((r) => setTimeout(r, 20));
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
    expect((await s.client()('GET', '/api/cron?key=')).status).toBe(404);
  });

  it('an error does not stop the server; it is tried again in an hour', async () => {
    let timer = () => {};
    const s = setup({ every: (_ms, fn) => void (timer = fn) });
    const purge = vi.spyOn(s.storage, 'purgeLog').mockRejectedValueOnce(new Error('db'));
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = async () => {
      timer();
      await new Promise((r) => setTimeout(r, 20));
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
