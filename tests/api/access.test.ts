// Who may do what: every endpoint, asked by everybody (endpoints.ts says what each should get).
import { describe, expect, it } from 'vitest';
import { Signer } from '../../server/auth';
import { ENDPOINTS, requestOf } from './endpoints';
import { ROLES, signer, T, type Who, world } from './world';

describe('API: who may do what', () => {
  it('the list has every endpoint of the app, and no other', async () => {
    const { app } = await world('guest');
    const routes = [...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))];
    expect(Object.keys(ENDPOINTS).sort()).toEqual(routes.sort());
  });

  for (const name of Object.keys(ENDPOINTS))
    it(name, async () => {
      const got = {} as Record<Who, number>;
      for (const who of ROLES) {
        const w = await world(who);
        const { method, path, body } = await requestOf(name, w);
        const res = await w.as(who, method, path, body);
        got[who] = res.status;
      }
      expect(got).toEqual(ENDPOINTS[name].who);
    });

  it('a hidden or deleted location does not exist for those who do not run it', async () => {
    const w = await world('player');
    for (const id of ['own', 'gone']) {
      await w.storage.updateLocation(id, (d) => void d.intents.push({ id: 'i', userId: 'mate', userName: 'mate', at: T, minutes: 30, createdAt: T }));
      for (const [method, path, body] of [
        ['GET', ''],
        ['GET', '/ranking?period=all'],
        ['POST', '/intents', { at: T, minutes: 30 }],
        ['DELETE', '/intents/i', {}],
        ['POST', '/intents/i/join', {}],
        ['DELETE', '/intents/i/join', {}],
      ] as const) {
        const res = await w.as('player', method, `/api/locations/${id}${path}`, body);
        expect([id, method, path, res.status, res.error]).toEqual([id, method, path, 404, 'err_not_found']);
      }
      expect((await w.as('player', 'GET', `/api/where/${id}`)).status).toBe(404);
      expect((await w.as('player', 'GET', `/api/t/qr-${id}-1`)).status).toBe(404);
    }
  });

  it('what only the organizers see: drafts, events by invitation, what an admin deleted', async () => {
    const w = await world('player');
    for (const id of ['draft', 'private', 'deleted']) expect((await w.as('player', 'GET', `/api/events/${id}`)).status).toBe(404);
    expect((await w.as('player', 'GET', '/api/events/private?i=wrong')).status).toBe(404);
    expect((await w.as('player', 'GET', '/api/events/private?i=secret-link')).status).toBe(200);
    expect((await w.as('bar', 'GET', '/api/events/draft')).status).toBe(200);
    expect((await w.as('admin', 'GET', '/api/events/deleted')).status).toBe(404);
    expect((await w.as('manager', 'POST', '/api/events/deleted/restore', {})).status).toBe(403);
    expect((await w.as('admin', 'POST', '/api/events/deleted/restore', {})).status).toBe(200);
  });

  it('a session of another version, with a wrong signature or of nobody is none', async () => {
    const w = await world('player');
    const ask = async (cookie: string) => (await w.app.request('/api/me/games', { headers: { cookie: `play_s=${cookie}` } })).status;
    const later = T + 60_000;
    expect(await ask(signer.session('player', 1, later))).toBe(200);
    for (const c of [signer.session('player', 2, later), signer.session('nobody', 1, later), `${signer.session('player', 1, later)}x`, new Signer('another-secret-another').session('player', 1, later), `u.player.1.${later}`, signer.sign('u', 'player', 1, 'x'), 'x', ''])
      expect(await ask(c)).toBe(401);
  });
});
