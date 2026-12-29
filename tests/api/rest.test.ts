// The smaller branches of the server that no story goes through.
import { describe, expect, it, vi } from 'vitest';
import { ARCHIVE_PAGE, MAX_SMALL_IMAGE_BYTES } from '../../shared/types';
import { anEvent } from '../helpers/docs';
import { makeJpeg, toBase64 } from '../helpers/jpeg';
import { requestOf } from './endpoints';
import { nameOf, PASSWORD, signer, T, world } from './world';

const HOUR = 3600_000;
const json = (r: { text: string }) => JSON.parse(r.text);

describe('API: the account', () => {
  it('a new name: a real one, and not for the banned', async () => {
    const w = await world('player');
    const rename = (who: string, name: unknown) => w.as(who, 'PATCH', '/api/me', { name });
    expect((await rename('player', 'x')).error).toBe('err_bad_name');
    expect(json(await rename('player', '  Kovács Anna ')).user.name).toBe('Kovács Anna');
    expect((await rename('banned', 'Más Név')).error).toBe('err_banned');
    expect((await rename('banned', nameOf('banned'))).status).toBe(200);
    // An unknown language changes nothing.
    await w.as('player', 'PATCH', '/api/me', { lang: 'de' });
    expect(json(await w.as('player', 'PATCH', '/api/me', { lang: '__proto__' })).user.lang).toBe('de');
  });

  it('the summary is kept for a minute', async () => {
    const w = await world('player');
    const games = vi.spyOn(w.storage, 'listGames');
    for (let i = 0; i < 3; i++) await w.as('player', 'GET', '/api/me/stats');
    expect(games).toHaveBeenCalledTimes(1);
    w.tick(60_000);
    await w.as('player', 'GET', '/api/me/stats');
    expect(games).toHaveBeenCalledTimes(2);
  });

  it('their pictures go with the account', async () => {
    const w = await world('player');
    await w.storage.updateLocation('l1', (d) => void (d.bookings = []));
    expect((await w.as('mate', 'DELETE', '/api/me', { password: PASSWORD })).status).toBe(200);
    for (const id of ['img-mate', 'img-feedback']) expect(await w.storage.getImage(id)).toBeNull();
  });

  it('a confirmation for an account deleted since', async () => {
    const w = await world('guest');
    expect((await w.as('guest', 'POST', '/api/auth/verify', { token: signer.emailToken('verify', 'nobody', HOUR, '', T) })).error).toBe('err_bad_token');
  });
});

describe('API: the account, without a password or banned', () => {
  it('signed up with Google: deleted with their address typed in', async () => {
    const w = await world('player');
    await requestOf('DELETE /api/me', w); // nothing open
    await w.storage.updateUser('player', (u) => ({ ...u, passwordHash: '', googleSub: 'g' }));
    const del = (body: unknown) => w.as('player', 'DELETE', '/api/me', body);
    // An empty password is no password.
    for (const body of [{ password: '' }, { password: PASSWORD }, { email: 'mate@x.hu' }, {}]) expect((await del(body)).error).toBe('err_delete_confirm');
    expect((await del({ email: ' Player@x.hu ' })).status).toBe(200);
    expect(await w.storage.getUser('player')).toBeNull();
  });

  it('banned by an admin: logged out everywhere; let back, they log in again', async () => {
    const w = await world('admin');
    const ban = (body: unknown) => w.as('admin', 'POST', '/api/admin/users/mate/ban', body);
    await ban({ banned: true, note: 'csalt' });
    expect(await w.storage.getUser('mate')).toMatchObject({ status: 'banned', banNote: 'csalt', sessionVersion: 2 });
    expect((await w.as('mate', 'GET', '/api/me/games')).status).toBe(401);
    await ban({ banned: false });
    expect(await w.storage.getUser('mate')).toMatchObject({ status: 'active', sessionVersion: 2 });
    expect((await w.storage.getUser('mate'))!.banNote).toBeUndefined();
    expect((await w.storage.events({ limit: 2 })).map((e) => e.kind)).toEqual(['unban', 'ban']);
  });
});

describe('API: events', () => {
  it('another time: those who come are told, those just moved up get that news only', async () => {
    const w = await world('bar');
    await w.storage.updatePlayEvent('joined', (ev) => {
      ev.capacity = 2;
      ev.participants.push({ userId: 'rival', name: nameOf('rival'), status: 'waitlist', at: T });
    });
    const ev = (await w.storage.getPlayEvent('joined'))!;
    const form = { type: ev.type, name: ev.name, startsAt: ev.startsAt + HOUR, endsAt: ev.endsAt + HOUR, tableIds: [], teamForm: 'doubles', access: 'open', capacity: 4 };
    expect((await w.as('bar', 'PATCH', '/api/events/joined', form)).status).toBe(200);
    expect(w.mails.map((m) => m.to).sort()).toEqual(['bar@x.hu', 'mate@x.hu', 'rival@x.hu']);
    expect(new Set(w.mails.map((m) => m.subject.split(':')[0])).size).toBe(2);
    expect((await w.as('bar', 'PATCH', '/api/events/announced', { announced: 'yes' })).error).toBe('err_bad_request');
  });

  it('an announced draft deleted: the interested are told; a banned one gets no mail', async () => {
    const w = await world('player');
    await w.storage.updatePlayEvent('announced', (ev) => void ev.interested!.push({ userId: 'banned', name: nameOf('banned'), at: T }));
    expect((await w.as('manager', 'POST', '/api/events/announced/delete', {})).status).toBe(200);
    expect(w.mails.map((m) => m.to)).toEqual(['player@x.hu']);
  });

  it('the archive: a page at a time, reading past what the viewer may not see', async () => {
    const w = await world('player');
    const n = ARCHIVE_PAGE * 3;
    // The latest ones are private: the first look finds nothing for a player.
    for (let i = 0; i < n; i++) await w.storage.createPlayEvent(anEvent(`old-${i}`, 'l1', T - (i + 5) * HOUR, { status: 'finished', endsAt: T - (i + 4) * HOUR, access: i < ARCHIVE_PAGE * 2 ? 'invite' : 'open' }));
    const page = json(await w.as('player', 'GET', '/api/events?past=1&locationId=l1')) as Array<{ id: string; startsAt: number }>;
    expect(page.map((e) => e.id)).toEqual(Array.from({ length: ARCHIVE_PAGE }, (_, i) => `old-${ARCHIVE_PAGE * 2 + i}`));
    expect(json(await w.as('player', 'GET', `/api/events?past=1&locationId=l1&before=${page.at(-1)!.startsAt}`))).toEqual([]);
  });
});

describe('API: locations', () => {
  it('special days taken off again', async () => {
    const w = await world('manager');
    const { path, body } = await requestOf('PATCH /api/admin/locations/:id', w);
    const patch = (b: unknown) => w.as('manager', 'PATCH', path as string, b);
    expect((await patch(body)).status).toBe(200);
    expect((await w.storage.getLocation('l1'))!.hoursExceptions).toHaveLength(1);
    expect((await patch({ exceptions: [] })).status).toBe(200);
    expect((await w.storage.getLocation('l1'))!.hoursExceptions).toBeUndefined();
  });

  it('a local admin: at most five table types asked for at a time; one decided on stays decided', async () => {
    const w = await world('manager');
    const ask = (i: number) => w.as('manager', 'POST', '/api/table-types', { brand: `Gyártó ${i}`, locationId: 'l1' });
    for (let i = 0; i < 5; i++) expect((await ask(i)).status).toBe(200);
    expect((await ask(5)).error).toBe('err_too_many_requests');
    const decide = () => w.as('admin', 'POST', '/api/admin/table-types/type-asked', { decision: 'approve' });
    expect((await decide()).status).toBe(200);
    expect((await decide()).error).toBe('err_official_state');
  });

  it('what is so already stays so: no bar user to take off, no picture to take down', async () => {
    const w = await world('admin');
    expect((await w.as('admin', 'DELETE', '/api/admin/locations/l1/bar-users/mate', {})).status).toBe(200);
    expect((await w.as('admin', 'DELETE', '/api/admin/users/rival/avatar', {})).status).toBe(200);
    expect(await w.storage.events({ limit: 5 })).toEqual([]);
  });

  it('deleting one ends what runs there, and the log has it', async () => {
    const w = await world('admin');
    for (const id of ['ahead', 'joined', 'private', 'today']) await w.storage.updatePlayEvent(id, (ev) => void (ev.status = 'cancelled'));
    expect((await w.as('admin', 'POST', '/api/admin/locations/l1/delete', {})).status).toBe(200);
    const log = await w.storage.events({ limit: 20 });
    expect(log.map((e) => e.kind).sort()).toEqual(['end', 'end', 'location_delete', 'request_cancel', 'request_cancel']);
  });

  it('the bar: a ball lost, a table locked while asked for, photos for members again', async () => {
    const w = await world('bar');
    const bar = (path: string, body: unknown) => w.as('bar', 'POST', `/api/bar/l1/${path}`, body);
    const booking = async (id: string) => (await w.storage.getLocation('l1'))!.bookings.find((b) => b.id === id);
    await bar('bookings/b-theirs/ball', { ball: 'lost' });
    expect(await booking('b-theirs')).toMatchObject({ ball: 'lost' });
    expect((await bar('bookings/b-theirs/ball', { ball: 'back' })).error).toBe('err_ball_state');
    await bar('tables/wait/lock', { reason: 'other' });
    expect(await booking('b-wait')).toMatchObject({ status: 'cancelled', endedBy: 'lock' });
    await w.as('bar', 'PATCH', '/api/locations/l1/photos', { photosPublic: false });
    const kinds = (await w.storage.events({ limit: 10 })).map((e) => e.kind);
    expect(kinds.sort()).toEqual(['ball_lost', 'lock', 'photo', 'request_cancel']);
  });

  it('a small picture that is not small', async () => {
    const w = await world('bar');
    // The size is of the picture data: what cleaning takes off does not count.
    const big = Buffer.concat([Buffer.from(makeJpeg()).subarray(0, -2), Buffer.alloc(MAX_SMALL_IMAGE_BYTES, 1), Buffer.from([0xff, 0xd9])]);
    const res = await w.as('bar', 'POST', '/api/locations/l1/photos/img-place/small', { data: toBase64(big) });
    expect([res.status, res.error]).toEqual([400, 'err_bad_image']);
    expect((await w.as('bar', 'POST', '/api/locations/l1/photos/none/small', { data: toBase64(makeJpeg()) })).error).toBe('err_not_found');
  });

  it('where somebody came from: the event and its name, for the admins', async () => {
    const w = await world('admin');
    await w.storage.updateUser('mate', (u) => ({ ...u, source: { kind: 'event', eventId: 'ahead', locationId: 'l1', at: T } }));
    const { users } = json(await w.as('admin', 'GET', '/api/admin/users?q=mate'));
    expect(users[0].source).toEqual({ kind: 'event', eventId: 'ahead', eventName: 'ahead', locationId: 'l1', locationName: 'l1' });
  });

  it('tournaments at a booking: only while the game is on', async () => {
    const w = await world('player');
    const start = () => w.as('player', 'POST', '/api/t/qr-mine/game/cup', {});
    const first = json(await start()).eventId;
    expect(json(await start()).eventId).toBe(first); // pressed twice
    await w.as('player', 'PATCH', '/api/t/qr-mine/game', { format: null });
    expect((await start()).error).toBe('err_no_game');
  });
});

describe('API: one place at a time', () => {
  const queues = async (w: Awaited<ReturnType<typeof world>>) => (await Promise.all(['l1', 'l2'].map((id) => w.storage.getLocation(id)))).map((d) => d!.queue.filter((q) => q.userId === 'player').length);
  const left = async (w: Awaited<ReturnType<typeof world>>) => (await w.storage.events({ kinds: ['queue_leave'] })).map((e) => [e.locationId, e.userId]);

  it('a table asked for elsewhere: out of the queue here', async () => {
    const w = await world('player');
    await w.storage.updateLocation('l1', (d) => void (d.bookings = d.bookings.filter((b) => b.userId !== 'player')));
    expect(await queues(w)).toEqual([1, 0]);
    expect((await w.as('player', 'POST', '/api/t/qr-l2-1/book', { minutes: 30, conditionOk: true })).status).toBe(200);
    expect(await queues(w)).toEqual([0, 0]);
    expect(await left(w)).toEqual([['l1', 'player']]);
  });

  it('a turn that has passed elsewhere does not stay when they join another queue', async () => {
    const w = await world('player');
    await w.storage.updateLocation('l1', (d) => void (d.bookings = []));
    await w.storage.updateLocation('l2', (d) => void d.bookings.push({ id: 'b', tableId: 'l2-t1', userId: 'mate', userName: 'x', status: 'active', startsAt: T, endsAt: T + HOUR, conditionOk: true, ball: 'out' }));
    const join = () => w.as('player', 'POST', '/api/t/qr-l2-1/queue', {});
    // It is their turn at the first one now: not yet.
    expect((await join()).error).toBe('err_in_queue');
    w.tick(5 * 60_000);
    expect((await join()).status).toBe(200);
    expect(await queues(w)).toEqual([0, 1]);
    // "Still here": nobody leaves anything.
    expect((await join()).status).toBe(200);
    expect(await left(w)).toHaveLength(1);
  });

  it('“unlock” twice is written down once', async () => {
    const w = await world('bar');
    for (let i = 0; i < 2; i++) expect((await w.as('bar', 'POST', '/api/bar/l1/tables/locked/unlock', {})).status).toBe(200);
    expect(await w.storage.events({ kinds: ['unlock'] })).toHaveLength(1);
  });
});

describe('API: what is sent again', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  const send = (w: Awaited<ReturnType<typeof world>>, who: string, extra = {}) =>
    w.as(who, 'POST', '/api/t/qr-mine/game/results', { sides: [['u:player'], ['u:mate']], score: [10, 7], id: ID, ...extra });

  it('a result’s id is for that result only: not for another score, nor for somebody else’s', async () => {
    const w = await world('player');
    const before = (await w.storage.listGames({})).length;
    expect((await send(w, 'player')).status).toBe(200);
    expect((await send(w, 'player', { score: [10, 8] })).error).toBe('err_bad_request');
    expect((await send(w, 'mate')).error).toBe('err_bad_request');
    for (const id of ['g-mine', '', 5, null]) expect((await send(w, 'player', { id })).error, String(id)).toBe('err_bad_request');
    expect(await w.storage.listGames({})).toHaveLength(before + 1);
    // A page from before the ids sends none: each is a game of its own.
    for (let i = 0; i < 2; i++) expect((await send(w, 'player', { id: undefined })).status).toBe(200);
    expect(await w.storage.listGames({})).toHaveLength(before + 3);
  });

  it('a result sent again leaves the toss of the next game', async () => {
    const w = await world('player');
    await send(w, 'player');
    await w.as('player', 'POST', '/api/t/qr-mine/game/toss', { sides: [['u:player'], ['u:mate']] });
    expect(json((await send(w, 'player'))).toss).toBeDefined();
  });

  it('a booking left with the id of an event that was never made: starting makes it', async () => {
    const w = await world('player');
    await w.storage.updateLocation('l1', (d) => void (d.bookings.find((b) => b.id === 'b-mine')!.cupId = 'lost'));
    expect(json(await w.as('player', 'POST', '/api/t/qr-mine/game/cup', {})).eventId).toBe('lost');
    expect((await w.storage.getPlayEvent('lost'))?.booking?.id).toBe('b-mine');
  });
});
