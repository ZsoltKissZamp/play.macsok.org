// Operations the long stories of the other files do not touch, one by one: what they change, what
// they refuse, and what the log keeps of them.
import { describe, expect, it } from 'vitest';
import { world } from './world';

const last = async (w: Awaited<ReturnType<typeof world>>) => {
  const [e] = await w.storage.events({ limit: 1 });
  return e && { kind: e.kind, by: e.by, userId: e.userId, data: e.data };
};

describe('API: at the bar', () => {
  it('the bar ends a booking, once', async () => {
    const w = await world('bar');
    const end = () => w.as('bar', 'POST', '/api/bar/l1/bookings/b-theirs/end', {});
    expect((await end()).status).toBe(200);
    const b = (await w.storage.getLocation('l1'))!.bookings.find((x) => x.id === 'b-theirs')!;
    expect(b).toMatchObject({ endedBy: 'bar', ball: 'out' }); // the ball is still to come back
    expect(await last(w)).toEqual({ kind: 'end', by: 'bar', userId: 'rival', data: { reason: 'staff' } });
    // Pressed again, or on a request: nothing ends, and the log does not say it did.
    expect((await end()).status).toBe(200);
    expect((await w.as('bar', 'POST', '/api/bar/l1/bookings/b-wait/end', {})).status).toBe(200);
    expect(await w.storage.events({ kinds: ['end'], limit: 10 })).toHaveLength(1);
    expect((await w.as('bar', 'POST', '/api/bar/l1/bookings/none/end', {})).error).toBe('err_not_found');
  });

  it('a table unlocked can be asked for again', async () => {
    const w = await world('player');
    await w.storage.updateLocation('l1', (d) => void ((d.bookings = []), (d.queue = [])));
    const book = () => w.as('player', 'POST', '/api/t/qr-locked/book', { minutes: 30, conditionOk: true });
    expect((await book()).error).toBe('err_table_locked');
    await w.as('bar', 'POST', '/api/bar/l1/tables/locked/unlock', {});
    expect(await last(w)).toMatchObject({ kind: 'unlock', by: 'bar' });
    expect((await book()).status).toBe(200);
    expect((await w.as('bar', 'POST', '/api/bar/l1/tables/none/unlock', {})).error).toBe('err_not_found');
  });

  it('a request: not from another location’s bar, not with another code, not after it lapsed', async () => {
    const w = await world('otherBar');
    expect((await w.as('otherBar', 'GET', '/api/bar/l2/confirm/token-b-wait')).error).toBe('err_wrong_location');
    expect((await w.as('bar', 'GET', '/api/bar/l1/confirm/nothing')).error).toBe('err_bad_confirm');
    expect((await w.as('bar', 'GET', '/api/confirm/nothing')).error).toBe('err_bad_confirm');
    expect((await w.as('bar', 'POST', '/api/bar/l1/bookings/b-wait/approve', { code: '4321' })).error).toBe('err_bad_confirm');
    w.tick(10 * 60_000);
    expect((await w.as('bar', 'GET', '/api/bar/l1/confirm/token-b-wait')).error).toBe('err_request_expired');
    expect((await w.as('bar', 'POST', '/api/bar/l1/confirm/token-b-wait', { approve: true })).error).toBe('err_request_expired');
  });

  it('a request turned down from its QR code, with the reason', async () => {
    const w = await world('bar');
    const decide = (body: unknown) => w.as('bar', 'POST', '/api/bar/l1/confirm/token-b-wait', body);
    expect((await decide({ approve: false, reason: 'because' })).error).toBe('err_bad_request');
    expect((await decide({ approve: false, reason: 'table_bad', note: ' rossz rúd ' })).status).toBe(200);
    expect(await last(w)).toEqual({ kind: 'reject', by: 'bar', userId: 'mate', data: { reason: 'table_bad', note: 'rossz rúd' } });
    expect((await decide({ approve: true })).error).toBe('err_bad_confirm'); // single use
  });
});

describe('API: a player’s own steps', () => {
  it('a plan withdrawn: theirs only', async () => {
    const w = await world('player');
    const intents = async () => (await w.storage.getLocation('l1'))!.intents.map((i) => i.id);
    expect((await w.as('player', 'DELETE', '/api/locations/l1/intents/i-mate', {})).status).toBe(200);
    expect(await intents()).toEqual(['i-mine', 'i-mate']);
    const res = await w.as('player', 'DELETE', '/api/locations/l1/intents/i-mine', {});
    expect(await intents()).toEqual(['i-mate']);
    expect(JSON.parse(res.text).location.intents).toHaveLength(1);
  });

  it('one plan at a time, anywhere; joining one and changing one’s mind', async () => {
    const w = await world('player');
    await w.as('player', 'POST', '/api/locations/l2/intents', { at: w.tick(0) + 3600_000, minutes: 30 });
    expect((await w.storage.getLocation('l1'))!.intents.map((i) => i.id)).toEqual(['i-mate']);
    await w.as('player', 'POST', '/api/locations/l1/intents/i-mate/join', {});
    const joiners = async () => (await w.storage.getLocation('l1'))!.intents[0].joiners?.map((j) => j.userId);
    expect(await joiners()).toEqual(['player']);
    await w.as('player', 'DELETE', '/api/locations/l1/intents/i-mate/join', {});
    expect(await joiners()).toBeUndefined();
    expect(await last(w)).toMatchObject({ kind: 'intent_leave' });
  });

  it('out of a game one joined; the one who booked cannot leave it', async () => {
    const w = await world('player');
    await w.as('player', 'POST', '/api/t/qr-theirs/game/join', {});
    const players = async (id: string) => (await w.storage.getLocation('l1'))!.bookings.find((b) => b.id === id)!.game!.players.map((p) => p.userId);
    expect(await players('b-theirs')).toEqual(['rival', 'player']);
    expect((await w.as('player', 'DELETE', '/api/t/qr-theirs/game/join', {})).status).toBe(200);
    expect(await players('b-theirs')).toEqual(['rival']);
    expect((await w.as('player', 'DELETE', '/api/t/qr-mine/game/join', {})).error).toBe('err_bad_request');
    expect((await w.as('player', 'GET', '/api/t/qr-free/game')).error).toBe('err_no_game');
  });

  it('a result taken back while it waits, by who entered it', async () => {
    const w = await world('player');
    expect((await w.as('mate', 'DELETE', '/api/games/g-mine', {})).error).toBe('err_game_state');
    expect((await w.as('player', 'DELETE', '/api/games/g-mine', {})).status).toBe(200);
    expect((await w.storage.getGame('g-mine'))!.status).toBe('disputed');
    expect((await w.as('player', 'DELETE', '/api/games/g-mine', {})).error).toBe('err_game_state');
    expect((await w.as('player', 'DELETE', '/api/games/none', {})).error).toBe('err_not_found');
  });

  it('the confirming email again: only while it is needed, and not without end', async () => {
    const w = await world('player');
    const again = () => w.as('player', 'POST', '/api/auth/resend', {});
    expect((await again()).status).toBe(200);
    expect(w.mails).toEqual([]);
    await w.storage.updateUser('player', (u) => ({ ...u, verified: false }));
    for (let i = 0; i < 4; i++) expect((await again()).status).toBe(200);
    expect(w.mails).toHaveLength(4);
    expect((await again()).error).toBe('err_rate_limit');
    const token = decodeURIComponent(/verify=(\S+)/.exec(w.mails[0].text)![1]);
    expect((await w.as('guest', 'POST', '/api/auth/verify', { token })).status).toBe(200);
    expect((await w.storage.getUser('player'))!.verified).toBe(true);
    // A token for one thing is not good for another, nor for ever.
    expect((await w.as('guest', 'POST', '/api/auth/reset', { token, password: 'masikjelszo' })).error).toBe('err_bad_token');
    w.tick(8 * 86400_000);
    expect((await w.as('guest', 'POST', '/api/auth/verify', { token })).error).toBe('err_bad_token');
  });

  it('"forgot password" tells nobody whether there is such an account', async () => {
    const w = await world('guest');
    const a = await w.as('guest', 'POST', '/api/auth/forgot', { email: 'mate@x.hu' });
    const b = await w.as('guest', 'POST', '/api/auth/forgot', { email: 'senki@x.hu' });
    expect([a.status, a.text]).toEqual([b.status, b.text]);
    expect(w.mails.map((m) => m.to)).toEqual(['mate@x.hu']);
  });
});

describe('API: events', () => {
  it('a partner named, and taken back', async () => {
    const w = await world('player');
    const name = (who: string, partnerId: unknown, ev = 'joined') => w.as(who, 'POST', `/api/events/${ev}/partner`, { partnerId });
    const partners = async () => Object.fromEntries((await w.storage.getPlayEvent('joined'))!.participants.map((p) => [p.userId, p.partnerId]));
    expect((await name('player', 'mate')).status).toBe(200);
    await name('mate', 'player');
    expect(await partners()).toEqual({ player: 'mate', mate: 'player' });
    await name('player', null);
    expect(await partners()).toEqual({ player: undefined, mate: 'player' });
    // Not oneself, nor someone who does not come; not where pairs are not chosen, or one is not signed up.
    expect((await name('player', 'player')).error).toBe('err_partner');
    expect((await name('player', 'rival')).error).toBe('err_partner');
    expect((await name('player', 'mate', 'today')).error).toBe('err_partner');
    expect((await name('player', 'mate', 'ahead')).error).toBe('err_not_found');
    // Who leaves is nobody's partner any more.
    await name('player', 'mate');
    await w.as('mate', 'DELETE', '/api/events/joined/register', {});
    expect(await partners()).toEqual({ player: undefined, mate: undefined });
  });

  it('a tournament finished, reopened, deleted; its tables changed', async () => {
    const w = await world('bar');
    const step = (action: string, body: unknown = {}) => w.as('bar', 'POST', `/api/events/today/tournaments/${w.cupId}/${action}`, body);
    const cup = async () => (await w.storage.getPlayEvent('today'))!.tournaments!.find((t) => t.id === w.cupId);
    expect((await step('finish')).status).toBe(200);
    expect(await cup()).toMatchObject({ status: 'finished' });
    expect((await step('result', { matchId: w.mine, sets: [{ a: 5, b: 1 }] })).status).toBe(400);
    expect((await step('reopen')).status).toBe(200);
    expect(await cup()).toMatchObject({ status: 'running', finishedAt: undefined });
    expect((await step('result', { matchId: w.mine, sets: [{ a: 5, b: 1 }] })).status).toBe(200);
    expect((await step('clear', { matchId: w.mine })).status).toBe(200);
    expect((await cup())!.matches.every((m) => m.status === 'pending')).toBe(true);

    expect((await step('next')).error).toBe('err_next_round'); // everybody plays everybody: there is none
    expect((await step('tables', { tableIds: ['mine', 'free'] })).status).toBe(200);
    expect((await cup())!.tableIds).toEqual(['mine', 'free']);
    expect((await step('tables', { tableIds: [] })).error).toBe('err_no_table');
    expect((await step('tables', { tableIds: ['elsewhere'] })).error).toBe('err_no_table');
    await w.storage.updateLocation('l1', (d) => void (d.tables.find((t) => t.id === 'wait')!.sport = 'darts'));
    expect((await step('tables', { tableIds: ['wait'] })).error).toBe('err_table_sports');
    expect((await step('explode')).error).toBe('err_not_found');

    const del = () => w.as('bar', 'DELETE', `/api/events/today/tournaments/${w.cupId}`, {});
    expect((await del()).status).toBe(200);
    expect(await cup()).toBeUndefined();
    expect(await last(w)).toMatchObject({ kind: 'event_change', data: { change: 'tournament_delete' } });
    expect((await del()).error).toBe('err_no_tournament');
    expect((await step('finish')).error).toBe('err_no_tournament');
  });

  it('a break given by the organizer, and ended by them', async () => {
    const w = await world('bar');
    const brk = (method: string, body: unknown = {}) => w.as('bar', method, '/api/events/today/participants/mate/break', body);
    const now = async () => (await w.storage.getPlayEvent('today'))!.breaks!.map((b) => [b.userId, !!b.staff, b.endedAt]);
    expect((await brk('POST', { minutes: 7 })).error).toBe('err_bad_request');
    await brk('POST', { minutes: 10 });
    expect((await brk('POST', { minutes: 10 })).error).toBe('err_break_on');
    expect(await now()).toEqual([['mate', true, undefined]]);
    w.tick(60_000);
    expect((await brk('DELETE')).status).toBe(200);
    expect(await now()).toEqual([['mate', true, w.tick(0)]]);
    expect((await w.as('bar', 'POST', '/api/events/today/participants/player/break', { minutes: 5 })).error).toBe('err_break_none');
  });

  it('an invitation: by email too, who is not found is told, each gets one mail', async () => {
    const w = await world('manager');
    const invite = (body: unknown) => w.as('manager', 'POST', '/api/events/private/invite', body);
    const res = JSON.parse((await invite({ userIds: ['rival', 'none', 'banned'], emails: ['mate@x.hu', 'nincs@x.hu', 'rossz'] })).text);
    expect(res).toMatchObject({ invited: 2, notFound: ['nincs@x.hu'] });
    expect(w.mails.map((m) => m.to).sort()).toEqual(['mate@x.hu', 'rival@x.hu']);
    expect(JSON.parse((await invite({ userIds: ['rival'] })).text).invited).toBe(0);
    expect((await invite({ userIds: Array.from({ length: 51 }, (_, i) => `u${i}`) })).error).toBe('err_bad_request');
    // Not those barred at the location.
    await w.storage.updateLocation('l1', (d) => void (d.bans = [{ userId: 'barTwo', note: 'x', by: 'manager', at: 1 }]));
    expect(JSON.parse((await invite({ userIds: ['barTwo'] })).text).invited).toBe(0);
    for (const path of ['register', 'interest']) expect((await w.as('barTwo', 'POST', `/api/events/${path === 'register' ? 'ahead' : 'announced'}/${path}`, {})).error).toBe('err_banned_here');
    expect((await w.as('manager', 'POST', '/api/events/ahead/participants', { userId: 'barTwo' })).error).toBe('err_banned_here');
  });
});

describe('API: the admins', () => {
  it('a mistake about a user or a location is told', async () => {
    const w = await world('admin');
    for (const [method, path, body, error] of [
      ['POST', '/api/admin/users/none/role', { role: 'user' }, 'err_not_found'],
      ['POST', '/api/admin/users/admin/ban', { banned: true }, 'err_role_locked'],
      ['POST', '/api/admin/users/mate/role', { role: 'bar', barOf: ['gone'] }, 'err_bad_request'],
      ['POST', '/api/admin/locations/l1/bar-users', { email: 'senki@x.hu' }, 'err_bar_user'],
      ['POST', '/api/admin/locations/l1/managers', { email: 'banned@x.hu' }, 'err_manager_user'],
      ['DELETE', '/api/admin/locations/l1/managers/none', {}, 'err_not_found'],
      ['POST', '/api/admin/locations/l1/users/manager/ban', { banned: true, note: 'nem jó' }, 'err_role_locked'],
      ['POST', '/api/admin/locations/l1/users/mate/ban', { banned: true }, 'err_ban_note'],
      ['POST', '/api/admin/locations/l1/users/otherBar/ban', { banned: true, note: 'sosem járt itt' }, 'err_not_found'],
      ['POST', '/api/admin/locations/l1/delete', {}, 'err_location_events'],
      ['PATCH', '/api/admin/locations/l1', { settings: { confirmMin: 500 } }, 'err_bad_request'],
      ['PATCH', '/api/admin/locations/l1', { exceptions: [] }, 'err_bad_request'],
      ['DELETE', '/api/admin/feedback/none', {}, 'err_not_found'],
      ['DELETE', '/api/admin/table-types/garlando', {}, undefined],
      ['POST', '/api/admin/sports', { name: 'sakk', icon: '♟️' }, 'err_sport_exists'],
    ] as const)
      expect([path, body, (await w.as('admin', method, path, body)).error]).toEqual([path, body, error]);
  });

  it('a local admin may not lock out themselves or another one', async () => {
    const w = await world('manager');
    expect((await w.as('manager', 'POST', '/api/admin/locations/l1/bar-users', { email: 'managerTwo@x.hu' })).error).toBe('err_role_locked');
    expect((await w.as('manager', 'POST', '/api/admin/locations/l1/users/managerTwo/ban', { banned: true, note: 'vita' })).error).toBe('err_role_locked');
    expect((await w.as('manager', 'POST', '/api/admin/locations/own/bar-users', { email: 'mate@x.hu' })).error).toBe('err_bar_not_official');
    // An official one is only an admin's to delete.
    expect((await w.as('manager', 'POST', '/api/admin/locations/l1/delete', {})).error).toBe('err_forbidden');
  });

  it('a restored location that was not deleted stays as it is', async () => {
    const w = await world('admin');
    expect((await w.as('admin', 'POST', '/api/admin/locations/l1/restore', {})).status).toBe(200);
    expect(await w.storage.events({ limit: 5 })).toEqual([]);
  });
});
