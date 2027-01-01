// The log's line is stored along with the change it tells of: a server that stops between the two would
// lose it. Here the log on its own cannot be written, so what still logs separately fails.
import { expect, it } from 'vitest';
import type { EventKind } from '../../shared/types';
import { requestOf } from './endpoints';
import { type Who, world } from './world';

const CHANGES: Array<[name: string, who: Who, ...kinds: EventKind[]]> = [
  ['POST /api/auth/register', 'guest', 'terms_accept', 'register'],
  ['POST /api/terms/accept', 'player', 'terms_accept'],
  ['POST /api/rules/accept', 'player', 'rules_accept'],
  ['POST /api/admin/users/:uid/role', 'admin', 'role'],
  ['POST /api/admin/users/:uid/ban', 'admin', 'ban'],
  ['DELETE /api/admin/users/:uid/avatar', 'admin', 'photo'],
  ['POST /api/admin/locations', 'admin', 'role'],
  ['POST /api/admin/locations/:id/bar-users', 'manager', 'role'],
  ['DELETE /api/admin/locations/:id/bar-users/:uid', 'manager', 'role'],
  ['POST /api/admin/locations/:id/managers', 'admin', 'manager'],
  ['DELETE /api/admin/locations/:id/managers/:uid', 'admin', 'manager'],
  ['POST /api/locations', 'player', 'location_create'],
  ['POST /api/admin/locations/:id/users/:uid/ban', 'manager', 'loc_ban'],
  ['POST /api/admin/locations/:id/restore', 'admin', 'location_restore'],
  ['POST /api/admin/locations/:id/official-request', 'manager', 'location_request'],
  ['POST /api/admin/locations/:id/official', 'admin', 'location_approve'],
  ['POST /api/locations/:id/photos', 'bar', 'photo'],
  ['PATCH /api/locations/:id/photos', 'bar', 'photo'],
  ['DELETE /api/locations/:id/photos/:img', 'bar', 'photo'],
  ['POST /api/events', 'bar', 'event_change'],
  ['PATCH /api/events/:id', 'bar', 'event_change'],
  ['POST /api/events/:id/delete', 'manager', 'event_delete'],
  ['POST /api/events/:id/restore', 'manager', 'event_restore'],
  ['POST /api/events/:id/result-confirm', 'manager', 'event_change'],
  ['POST /api/events/:id/register', 'player', 'event_join'],
  ['DELETE /api/events/:id/register', 'player', 'event_leave'],
  ['POST /api/events/:id/interest', 'player', 'event_interest'],
  ['DELETE /api/events/:id/interest', 'player', 'event_uninterest'],
  ['POST /api/events/:id/participants', 'bar', 'event_join'],
  ['DELETE /api/events/:id/participants/:uid', 'bar', 'event_leave'],
  ['POST /api/events/:id/invite', 'bar', 'event_invite'],
  ['POST /api/events/:id/tournaments', 'bar', 'event_change'],
  ['DELETE /api/events/:id/tournaments/:tid', 'bar', 'event_change'],
  ['POST /api/events/:id/tournaments/:tid/report', 'player', 'match_result'],
  ['POST /api/events/:id/tournaments/:tid/:action', 'bar', 'match_result'],
  ['POST /api/t/:qr/game/results', 'player', 'game_result'],
  ['POST /api/games/:id/confirm', 'player', 'game_confirm'],
  ['POST /api/table-types', 'manager', 'table_type'],
  ['POST /api/admin/table-types/:id', 'admin', 'table_type'],
  ['PATCH /api/admin/table-types/:id', 'admin', 'table_type'],
  ['DELETE /api/admin/table-types/:id', 'admin', 'table_type'],
  ['POST /api/admin/sports', 'admin', 'sport'],
  ['PATCH /api/admin/sports/:id', 'admin', 'sport'],
  ['DELETE /api/admin/sports/:id', 'admin', 'sport'],
];

for (const [name, who, ...kinds] of CHANGES)
  it(`${name}: ${kinds.join(', ')}`, async () => {
    const w = await world(who);
    const { method, path, body } = await requestOf(name, w);
    w.storage.log = () => Promise.reject(new Error('the server has stopped'));
    expect((await w.as(who, method, path, body)).status).toBe(200);
    expect((await w.storage.events({})).map((e) => e.kind)).toEqual(kinds);
  });

it('publishing an announced draft: a line for the change, and one for each who is signed up', async () => {
  const w = await world('bar');
  await w.storage.updatePlayEvent('announced', (ev) => void ev.interested!.push({ userId: 'mate', name: 'mate', at: 2 }));
  w.storage.log = () => Promise.reject(new Error('the server has stopped'));
  expect((await w.as('bar', 'PATCH', '/api/events/announced', { status: 'published' })).status).toBe(200);
  const lines = (await w.storage.events({})).map((e) => [e.kind, e.userId, e.data?.change ?? e.data?.status]);
  // The newest first; who was interested sooner is signed up sooner.
  expect(lines).toEqual([['event_join', 'bar', 'registered'], ['event_join', 'mate', 'registered'], ['event_change', undefined, 'published']]);
});

it('the reminder of an event: marked as sent, and in the log', async () => {
  const w = await world('guest');
  w.storage.log = () => Promise.reject(new Error('the server has stopped'));
  const { reminded } = (await w.cron()).json;
  expect(reminded).toBeGreaterThan(0);
  expect(await w.storage.events({ kinds: ['event_remind'] })).toHaveLength(reminded);
});

it('the same result sent twice is in the log once', async () => {
  const w = await world('player');
  const { method, path, body } = await requestOf('POST /api/t/:qr/game/results', w);
  const sent = { ...(body as object), id: '11111111-1111-4111-8111-111111111111' };
  for (let i = 0; i < 2; i++) expect((await w.as('player', method, path, sent)).status).toBe(200);
  expect(await w.storage.events({ kinds: ['game_result'] })).toHaveLength(1);
});
