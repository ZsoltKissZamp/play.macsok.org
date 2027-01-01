// A picture is stored before what it belongs to: one that the server stopped after is deleted by the
// hourly round, and no other is.
import { describe, expect, it } from 'vitest';
import type { StoredImage } from '../../server/storage';
import { makeJpeg, toBase64 } from '../helpers/jpeg';
import { T, world } from './world';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const data = toBase64(makeJpeg());

async function start() {
  const w = await world('player');
  const put = (id: string, kind: StoredImage['kind'], ownerId: string, createdAt = T) =>
    w.storage.putImage({ id, kind, ownerId, data: makeJpeg(), createdAt });
  const stored = async () => (await w.storage.imagesMade(0, T + 100 * DAY)).map((x) => x.id).sort();
  return { w, put, stored };
}

describe('pictures that belong to nothing', () => {
  it('go after an hour, of every kind', async () => {
    const { w, put, stored } = await start();
    const before = await stored();
    await put('left-avatar', 'avatar', 'mate');
    await put('left-place', 'location', 'l1');
    await put('left-place.s', 'location', 'l1');
    await put('left-table', 'table', 'l1');
    await put('left-report', 'report', 'l1');
    await put('left-feedback', 'feedback', 'mate');
    await put('left-nobody', 'avatar', 'nobody');
    w.tick(HOUR - 1);
    await w.cron();
    expect(await stored()).toHaveLength(before.length + 7); // one may be on its way right now
    w.tick(2);
    await w.cron();
    expect((await stored()).filter((id) => id.startsWith('left'))).toEqual([]);
  });

  it('the ones in use stay', async () => {
    const { w, stored } = await start();
    const before = await stored();
    const ok = async (who: Parameters<typeof w.as>[0], path: string, body: object) => expect((await w.as(who, 'POST', path, body)).status).toBe(200);
    await ok('mate', '/api/me/avatar', { data });
    await ok('manager', '/api/locations/l1/photos', { data, small: data });
    await ok('manager', '/api/locations/l1/photos', { data, small: data, tableId: 'free' });
    await ok('mate', '/api/t/qr-free/report', { note: 'törött', data });
    await ok('mate', '/api/feedback', { kind: 'bug', text: 'hiba', images: [data] });
    const made = (await stored()).filter((id) => !before.includes(id));
    expect(made).toHaveLength(7);
    for (const wait of [2 * HOUR, 2 * DAY, 3 * DAY]) {
      w.tick(wait);
      await w.cron();
    }
    expect(await stored()).toEqual(expect.arrayContaining(made));
  });

  it('a photo with a request stays as long as the request is there, whatever the log knows', async () => {
    const { w, put, stored } = await start();
    await put('asked-photo', 'report', 'l1');
    await w.storage.updateLocation('l1', (d) => void (d.bookings[0].conditionImageId = 'asked-photo'));
    w.tick(2 * HOUR);
    await w.cron();
    expect(await stored()).toContain('asked-photo');
  });

  it('a deleted location keeps its photos: it can be restored', async () => {
    const { w, put, stored } = await start();
    await put('place', 'location', 'l1');
    await w.storage.updateLocation('l1', (d) => void Object.assign(d, { photos: ['place'], deletedAt: T }));
    w.tick(2 * HOUR);
    await w.cron();
    expect(await stored()).toContain('place');
  });

  it('old pictures are not looked at', async () => {
    const { w, put, stored } = await start();
    await put('old', 'location', 'l1', T - 8 * DAY);
    await w.cron();
    expect(await stored()).toContain('old');
  });
});
