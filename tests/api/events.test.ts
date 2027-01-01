// Events: sign-up, invitations, drafts.
import { describe, expect, it } from 'vitest';
import type { MeRes, PlayEventRes, PlayEventSummary, TableRes, TableTypesRes } from '../../shared/api';
import { OPEN_END_MS } from '../../shared/events/eventForm';
import { setup, TERMS } from './setup';

describe('API: events', () => {
  it('events: organizers, drafts, sign-up, the hold on the tables', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables;
    await bar('POST', `/api/bar/${id}/open`, { open: true });
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const anon = s.client();
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = {
      locationId: id,
      type: 'tournament',
      name: 'Kupa',
      startsAt: t0 + 60 * 60_000,
      endsAt: t0 + 300 * 60_000,
      tableIds: [tables[0].id],
      setupMin: 30,
      capacity: 2,
      teamForm: 'single',
      access: 'open',
    };

    // Only the location's organizers create; a draft is theirs only.
    expect((await anna('POST', '/api/events', form)).status).toBe(403);
    const ev = (await bar<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev).toMatchObject({ status: 'draft', canManage: true });
    expect((await anna('GET', `/api/events/${ev.id}`)).status).toBe(404);
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    expect((await anna('POST', `/api/events/${ev.id}/register`)).status).toBe(404);

    // Published: everyone sees it, the table is held.
    expect((await anna('PATCH', `/api/events/${ev.id}`, { status: 'published' })).status).toBe(404);
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect((await anon<PlayEventSummary[]>('GET', `/api/events?locationId=${id}`)).json.map((e) => e.name)).toEqual(['Kupa']);
    const book = await anna<{ error: string }>('POST', `/api/t/${tables[0].qrToken}/book`, { minutes: 60, conditionOk: true });
    expect(book.json.error).toBe('err_event_soon');
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table.eventSoon?.eventId).toBe(ev.id);

    // Sign-up: in, waiting list, names for members only.
    expect((await anon('POST', `/api/events/${ev.id}/register`)).status).toBe(401);
    expect((await anna<PlayEventRes>('POST', `/api/events/${ev.id}/register`)).json.event.me?.status).toBe('registered');
    await bea('POST', `/api/events/${ev.id}/register`);
    const cecil = await s.player('cecil');
    expect((await cecil<PlayEventRes>('POST', `/api/events/${ev.id}/register`)).json.event.me?.position).toBe(1);
    expect((await anon<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event).toMatchObject({ registered: 2, waitlist: 1 });
    expect((await anon<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.participants).toBeUndefined();
    await anna('DELETE', `/api/events/${ev.id}/register`);
    expect((await cecil<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.me?.status).toBe('registered');
    // The organizer takes someone off.
    const beaId = (await bea<MeRes>('GET', '/api/me')).json.user!.id;
    expect((await anna('DELETE', `/api/events/${ev.id}/participants/${beaId}`)).status).toBe(403);
    expect((await bar<PlayEventRes>('DELETE', `/api/events/${ev.id}/participants/${beaId}`)).json.event.registered).toBe(1);

    // During the event the table is the event's; cancelled, it is free again.
    s.tick(100 * 60_000);
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table).toMatchObject({ state: 'locked', eventId: ev.id });
    await bar('PATCH', `/api/events/${ev.id}`, { status: 'cancelled' });
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table.state).toBe('free');
  });

  it('events: with no end given, closing it is its end', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const bar = await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', barEmail: 'pult@x.hu', public: true })).json.location.id;
    const tables = (await boss<Res>('POST', `/api/admin/locations/${id}/tables`, { name: 'A1' })).json.location.tables;
    await bar('POST', `/api/bar/${id}/open`, { open: true });
    const anna = await s.player('anna');
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Nyílt', startsAt: t0 + 60 * 60_000, tableIds: [tables[0].id], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev).toMatchObject({ endOpen: true, endsAt: form.startsAt + OPEN_END_MS });
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect((await anna<PlayEventSummary[]>('GET', `/api/events?locationId=${id}`)).json[0]).toMatchObject({ endOpen: true });
    // Running: the table is the event's; closed: it is free, and the end is when it was closed.
    s.tick(3 * 60 * 60_000);
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table.state).toBe('locked');
    const closed = (await boss<PlayEventRes>('PATCH', `/api/events/${ev.id}`, { status: 'finished' })).json.event;
    expect(closed.endOpen).toBeUndefined();
    expect(closed.endsAt).toBe(t0 + 3 * 60 * 60_000);
    expect((await anna<TableRes>('GET', `/api/t/${tables[0].qrToken}`)).json.table.state).toBe('free');
  });

  it('events: late players sign up after the deadline if the organizer lets them', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const id = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', public: true })).json.location.id;
    const start = Date.UTC(2026, 11, 7, 18, 0);
    const form = {
      locationId: id, type: 'tournament', name: 'Kupa', startsAt: start, endsAt: start + 240 * 60_000,
      registrationEndsAt: start - 30 * 60_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open',
    };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev.lateSignup).toBe(false);
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    s.tick(45 * 60_000);
    expect((await anna<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.registrationOpen).toBe(false);
    expect((await anna('POST', `/api/events/${ev.id}/register`)).json).toMatchObject({ error: 'err_event_closed' });

    await boss('PATCH', `/api/events/${ev.id}`, { ...form, lateSignup: true });
    expect((await anna<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event).toMatchObject({ registrationOpen: true, lateSignup: true });
    expect((await anna<PlayEventRes>('POST', `/api/events/${ev.id}/register`)).json.event.me?.status).toBe('registered');
  });

  it('events: a league round is made by an admin only; the organizer leaves a practice out of the statistics', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const helga = await s.player('helga');
    const id = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', public: true })).json.location.id;
    await boss('POST', `/api/admin/locations/${id}/managers`, { email: 'helga@x.hu' });
    const start = Date.UTC(2026, 11, 7, 18, 0);
    const form = { locationId: id, type: 'practice', name: 'Edzés', startsAt: start, endsAt: start + 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' };
    const league = { ...form, type: 'league' };
    const refused = { status: 403, json: { error: 'err_event_league' } };
    expect(await helga('POST', '/api/events', league)).toMatchObject(refused);

    const ev = (await helga<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev).toMatchObject({ type: 'practice', inStats: true });
    const url = `/api/events/${ev.id}`;
    expect(await helga('PATCH', url, league)).toMatchObject(refused);
    expect((await helga<PlayEventRes>('PATCH', url, { ...form, inStats: false })).json.event.inStats).toBe(false);
    // A form opened before there was such a field leaves it.
    expect((await helga<PlayEventRes>('PATCH', url, form)).json.event.inStats).toBe(false);
    // Where it is not the organizer's choice, it counts.
    expect((await helga<PlayEventRes>('PATCH', url, { ...form, type: 'tournament' })).json.event.inStats).toBe(true);

    // The admin's league round stays one while the local admin changes the rest.
    expect((await boss<PlayEventRes>('PATCH', url, league)).json.event.type).toBe('league');
    expect((await helga<PlayEventRes>('PATCH', url, { ...league, name: 'Első forduló' })).json.event).toMatchObject({ type: 'league', name: 'Első forduló' });
  });

  it('events: who signs up chooses a table type, where the organizer asks for it', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const loc = (await boss<{ location: { id: string; tables: Array<{ id: string }> } }>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 2 })).json.location;
    const tableIds = loc.tables.slice(0, 2).map((x) => x.id);
    await s.storage.updateLocation(loc.id, (d) => d.tables.forEach((x, i) => (x.model = ['Bonzini', 'Garlando'][i])));
    const start = Date.UTC(2026, 11, 7, 18, 0);
    const form = { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: start, endsAt: start + 3600_000, tableIds, setupMin: 0, capacity: null, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev).toMatchObject({ tableChoice: false, tableModels: [] });
    const url = `/api/events/${ev.id}`;
    expect((await boss<PlayEventRes>('PATCH', url, { ...form, tableChoice: true, status: 'published' })).json.event).toMatchObject({ tableChoice: true, tableModels: ['Bonzini', 'Garlando'] });

    // A type that is not there: not signed up either.
    expect((await anna('POST', `${url}/register`, { tableModel: 'Tornado' })).status).toBe(400);
    expect((await anna<PlayEventRes>('GET', url)).json.event.me).toBeUndefined();
    expect((await anna<PlayEventRes>('POST', `${url}/register`, { tableModel: 'Garlando' })).json.event.me).toMatchObject({ status: 'registered', tableModel: 'Garlando' });
    expect((await anna<PlayEventRes>('POST', `${url}/table-type`, { tableModel: 'Bonzini' })).json.event.me?.tableModel).toBe('Bonzini');
    expect((await anna('POST', `${url}/table-type`, { tableModel: 5 })).status).toBe(400);

    // An admin renames the type in the catalog: the tables follow, and so does what was chosen.
    const type = (await boss<TableTypesRes>('POST', '/api/table-types', { sport: 'foosball', brand: 'Ulrich', model: 'Sport' })).json.requests[0];
    await s.storage.updateLocation(loc.id, (d) => void (d.tables[0].model = 'Ulrich Sport'));
    await anna('POST', `${url}/table-type`, { tableModel: 'Ulrich Sport' });
    expect((await boss('PATCH', `/api/admin/table-types/${type.id}`, { brand: 'Ulrich', model: 'Profi' })).status).toBe(200);
    const after = (await anna<PlayEventRes>('GET', url)).json.event;
    expect(after.tableModels).toEqual(['Garlando', 'Ulrich Profi']);
    expect(after.me?.tableModel).toBe('Ulrich Profi');
    expect((await anna<PlayEventRes>('POST', `${url}/table-type`, { tableModel: null })).json.event.me).not.toHaveProperty('tableModel');
  });

  it('events: invitations, the invitation link, emails, the reminder', async () => {
    const s = setup();
    const boss = await s.player('boss');
    await s.player('pult');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    // A hidden location: its events are by invitation.
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Titkos', barEmail: 'pult@x.hu' })).json.location.id;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const day = 24 * 60 * 60_000;
    const ev = (
      await boss<PlayEventRes>('POST', '/api/events', {
        locationId: id,
        type: 'private',
        name: 'Zárt kupa',
        startsAt: t0 + 2 * day,
        endsAt: t0 + 2 * day + 3 * 60 * 60_000,
        tableIds: [],
        teamForm: 'single',
        access: 'open',
      })
    ).json.event;
    expect(ev.access).toBe('invite');
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const anon = s.client();
    // Not before it is published.
    expect((await boss('POST', `/api/events/${ev.id}/invite`, { emails: ['anna@x.hu'] })).status).toBe(400);
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect((await anna('GET', `/api/events/${ev.id}`)).status).toBe(404);
    expect((await anna('GET', `/api/events/${ev.id}/candidates?q=bea`)).status).toBe(404);
    expect((await boss<Array<{ name: string }>>('GET', `/api/events/${ev.id}/candidates?q=an`)).json.map((u) => u.name)).toEqual(['anna']);

    // Anna switched the notification emails off: the invitation still comes, the rest do not.
    expect((await anna('PATCH', '/api/me', { mailOn: 'no' })).status).toBe(400);
    expect((await anna<MeRes>('GET', '/api/me')).json.user?.mailOn).toBe(true);
    expect((await anna<MeRes>('PATCH', '/api/me', { mailOn: false })).json.user?.mailOn).toBe(false);

    // Anna is invited by email; an unknown address is reported back.
    const n = s.mails.length;
    const inv = await boss<PlayEventRes & { invited: number; notFound: string[] }>('POST', `/api/events/${ev.id}/invite`, {
      emails: ['anna@x.hu', 'senki@x.hu'],
    });
    expect(inv.json).toMatchObject({ invited: 1, notFound: ['senki@x.hu'] });
    expect(s.mails.slice(n).map((m) => [m.to, m.subject])).toEqual([['anna@x.hu', 'Meghívó: Zárt kupa – MACSOK Play']]);
    expect(s.mails.at(-1)!.text).toContain(`https://play.test/?e=${ev.id}`);
    expect((await anna<PlayEventSummary[]>('GET', '/api/events')).json.map((e) => e.my)).toEqual(['invited']);
    const a = await anna<PlayEventRes>('POST', `/api/events/${ev.id}/register`, {});
    expect(a.json.event.me?.status).toBe('registered');
    expect(s.mails.at(-1)!.subject).toBe('Meghívó: Zárt kupa – MACSOK Play');
    // Switched back on, she gets them again.
    await anna('PATCH', '/api/me', { mailOn: true });
    await anna('DELETE', `/api/events/${ev.id}/register`);
    await anna('POST', `/api/events/${ev.id}/register`, {});
    expect(s.mails.at(-1)!.subject).toBe('Jelentkeztél: Zárt kupa – MACSOK Play');
    await anna('PATCH', '/api/me', { mailOff: true }); // not a field of the API: changes nothing
    expect((await anna<MeRes>('GET', '/api/me')).json.user?.mailOn).toBe(true);

    // Bea comes with the invitation link; without it, nothing.
    const linked = await boss<PlayEventRes>('POST', `/api/events/${ev.id}/invite-link`);
    const token = linked.json.event.inviteToken!;
    expect((await anna<PlayEventRes>('GET', `/api/events/${ev.id}`)).json.event.inviteToken).toBeUndefined();
    expect((await bea('POST', `/api/events/${ev.id}/register`, { invite: 'rossz' })).status).toBe(404);
    expect((await anon<PlayEventRes>('GET', `/api/events/${ev.id}?i=${token}`)).json.event.invited).toBe(true);
    expect((await bea<PlayEventRes>('POST', `/api/events/${ev.id}/register`, { invite: token })).json.event.me?.status).toBe('registered');
    // A new link: the old one is gone.
    await boss('POST', `/api/events/${ev.id}/invite-link`);
    expect((await anon('GET', `/api/events/${ev.id}?i=${token}`)).status).toBe(404);

    // The reminder: once, a day before.
    expect((await s.cron()).json.reminded).toBe(0);
    s.tick(day + 60_000);
    const m = s.mails.length;
    expect((await s.cron()).json.reminded).toBe(1);
    expect((await s.cron()).json.reminded).toBe(0);
    expect(s.mails.slice(m).map((x) => x.to).sort()).toEqual(['anna@x.hu', 'bea@x.hu']);

    // Cancelled: everyone on the list hears it.
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'cancelled' });
    expect(s.mails.slice(-2).map((x) => x.subject)).toEqual(['Elmarad: Zárt kupa – MACSOK Play', 'Elmarad: Zárt kupa – MACSOK Play']);
  });

  it('announced drafts (PLAN.md 18.): interest, then signed up on publishing', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location.id;
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const cili = await s.player('cili');
    const anon = s.client();
    // Signed up and verified, but the house rules not accepted yet: cannot be signed up automatically.
    const dani = s.client();
    await dani('POST', '/api/auth/register', { name: 'dani', email: 'dani@x.hu', password: 'jelszo123', ...TERMS });
    await dani('POST', '/api/auth/verify', { token: decodeURIComponent(s.mails.at(-1)!.text.match(/verify=([^\s]+)/)![1]) });
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 3 * 24 * 3600_000, endsAt: t0 + 3 * 24 * 3600_000 + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: 2, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    const url = `/api/events/${ev.id}`;

    // A plain draft: hidden, no interest.
    expect((await anna('POST', `${url}/interest`)).status).toBe(404);
    // Shown ahead: everyone sees it, players say they are interested.
    expect((await anna('PATCH', url, { announced: true })).status).toBe(404);
    expect((await boss<PlayEventRes>('PATCH', url, { announced: true })).json.event).toMatchObject({ status: 'draft', announced: true });
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toMatchObject([{ id: ev.id, announced: true, interested: 0 }]);
    expect((await anon<PlayEventRes>('GET', url)).json.event).toMatchObject({ interestOpen: true, interestedCount: 0 });
    expect((await anon('POST', `${url}/interest`)).status).toBe(401);
    expect((await anna('POST', `${url}/register`)).json).toMatchObject({ error: 'err_event_closed' });
    for (const c of [anna, bea, dani, cili]) {
      await c('POST', `${url}/interest`);
      s.tick(1000);
    }
    await anna('POST', `${url}/interest`); // twice: once
    const seen = (await bea<PlayEventRes>('GET', url)).json.event;
    expect(seen).toMatchObject({ interestedCount: 4, myInterest: true, interested: ['anna', 'bea', 'dani', 'cili'] });
    expect((await anon<PlayEventRes>('GET', url)).json.event.interested).toBeUndefined();
    expect((await bea<PlayEventSummary[]>('GET', '/api/events')).json[0]).toMatchObject({ interested: 4, myInterest: true });
    // Changing one's mind; and back.
    expect((await cili<PlayEventRes>('DELETE', `${url}/interest`)).json.event).toMatchObject({ interestedCount: 3, myInterest: false });
    await cili('POST', `${url}/interest`);

    // Invitation only cannot be shown ahead.
    const inv = (await boss<PlayEventRes>('POST', '/api/events', { ...form, name: 'Zárt', access: 'invite' })).json.event;
    expect((await boss<{ error: string }>('PATCH', `/api/events/${inv.id}`, { announced: true })).json.error).toBe('err_event_invalid');

    // Published: the interested are signed up in order (2 places, then the waiting list); dani is
    // told to sign up himself.
    s.mails.length = 0;
    const pub = (await boss<PlayEventRes>('PATCH', url, { status: 'published' })).json.event;
    expect(pub).toMatchObject({ status: 'published', announced: false, interestedCount: 0, registered: 2, waitlist: 1 });
    const status = (c: typeof anna) => c<PlayEventRes>('GET', url).then((r) => r.json.event.me?.status);
    expect(await status(anna)).toBe('registered');
    expect(await status(bea)).toBe('registered');
    expect(await status(cili)).toBe('waitlist');
    expect(await status(dani)).toBeUndefined();
    const subj = (who: string) => s.mails.filter((m) => m.to === `${who}@x.hu`).map((m) => m.subject);
    expect(subj('anna')).toEqual(['Megnyílt, és bekerültél: Kupa – MACSOK Play']);
    expect(subj('cili')).toEqual(['Megnyílt – várólistán vagy: Kupa – MACSOK Play']);
    expect(subj('dani')).toEqual(['Megnyílt a jelentkezés: Kupa – MACSOK Play']);
    const logs = (await boss<Array<{ kind: string; data?: { auto?: boolean } }>>('GET', `/api/admin/locations/${id}/events`)).json;
    expect(logs.filter((e) => e.kind === 'event_join' && e.data?.auto)).toHaveLength(3);
    expect(logs.some((e) => e.kind === 'event_interest')).toBe(true);
    expect(logs.some((e) => e.kind === 'event_announce')).toBe(true);

    // An announced draft called off: the interested hear of it.
    const ev2 = (await boss<PlayEventRes>('POST', '/api/events', { ...form, name: 'Másik' })).json.event;
    await boss('PATCH', `/api/events/${ev2.id}`, { announced: true });
    await bea('POST', `/api/events/${ev2.id}/interest`);
    s.mails.length = 0;
    await boss('PATCH', `/api/events/${ev2.id}`, { status: 'cancelled' });
    expect(s.mails.map((m) => m.to)).toEqual(['bea@x.hu']);
  });

  it('organizers see who is not coming: left, left the waiting list, declined, taken off', async () => {
    const s = setup();
    const boss = await s.player('boss');
    type Res = { location: { id: string } };
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location.id;
    const [anna, bea, cili, dani, edit] = await Promise.all(['anna', 'bea', 'cili', 'dani', 'edit'].map((n) => s.player(n)));
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: t0 + 2 * 24 * 3600_000, endsAt: t0 + 2 * 24 * 3600_000 + 3600_000, tableIds: [], setupMin: 0, capacity: 2, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    const url = `/api/events/${ev.id}`;
    await boss('PATCH', url, { status: 'published' });
    for (const c of [anna, bea, cili]) await c('POST', `${url}/register`);
    const ids = (await boss<PlayEventRes>('GET', url)).json.event.participants!;
    const daniId = (await dani<MeRes>('GET', '/api/me')).json.user!.id;
    await boss('POST', `${url}/invite`, { userIds: [daniId] });
    s.tick(60_000);
    await anna('DELETE', `${url}/register`); // was in
    s.tick(60_000);
    await dani('DELETE', `${url}/register`); // declined
    await edit('POST', `${url}/register`);
    await edit('DELETE', `${url}/register`); // from the waiting list
    s.tick(60_000);
    await boss('DELETE', `${url}/participants/${ids.find((p) => p.name === 'bea')!.userId}`);
    const gone = (await boss<PlayEventRes>('GET', url)).json.event.gone!;
    expect(gone.map((g) => [g.name, g.status, g.from])).toEqual([
      ['bea', 'removed', 'registered'],
      ['dani', 'left', 'invited'],
      ['edit', 'left', 'waitlist'],
      ['anna', 'left', 'registered'],
    ]);
    expect(gone.every((g) => typeof g.at === 'number')).toBe(true);
    // Not for players.
    expect((await cili<PlayEventRes>('GET', url)).json.event.gone).toBeUndefined();
  });

  it('the search for players to invite does not give away emails: a name, or the whole address', async () => {
    const s = setup();
    type Res = { location: { id: string } };
    const boss = await s.player('boss');
    const id = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true })).json.location.id;
    const t0 = Date.UTC(2026, 11, 7, 17, 0);
    const made = async (c: typeof boss, locationId: string) =>
      (await c<PlayEventRes>('POST', '/api/events', { locationId, type: 'tournament', name: 'Kupa', startsAt: t0 + 3600_000, endsAt: t0 + 4 * 3600_000, tableIds: [], teamForm: 'single', access: 'open' })).json.event;
    const ev = await made(boss, id);
    const bea = await s.player('bea');
    await bea('PATCH', '/api/me', { name: 'Kovács Beáta' });
    const find = async (c: typeof boss, eventId: string, q: string) =>
      (await c<Array<{ name: string }>>('GET', `/api/events/${eventId}/candidates?q=${encodeURIComponent(q)}`)).json.map((u) => u.name);

    // Nobody can be invited to a draft, so nobody is searched for there.
    expect(await find(boss, ev.id, 'Kov')).toEqual([]);
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    expect(await find(boss, ev.id, 'Kov')).toEqual(['Kovács Beáta']);
    expect(await find(boss, ev.id, ' BEA@x.hu ')).toEqual(['Kovács Beáta']);
    for (const part of ['bea@', 'bea@x', 'bea@x.h', 'ea@x.hu', '@x.hu', 'x.hu', 'bea@x.hu.', '%@x.hu', 'bea@x_hu']) expect(await find(boss, ev.id, part), part).toEqual([]);

    // The owner of a location that nobody approved has drafts only.
    const pali = await s.player('pali');
    const own = (await pali<Res>('POST', '/api/locations', { name: 'Pali pincéje' })).json.location.id;
    const draft = await made(pali, own);
    for (const q of ['Kov', 'bea@x.hu']) expect(await find(pali, draft.id, q), q).toEqual([]);

    // Asked too often: not for a while. The other actions go on.
    let last = 200;
    for (let i = 0; i < 300 && last === 200; i++) last = (await boss('GET', `/api/events/${ev.id}/candidates?q=Kov`)).status;
    expect(last).toBe(429);
    expect((await boss('POST', `/api/events/${ev.id}/invite`, { emails: ['bea@x.hu'] })).status).toBe(200);
  });

  it('an unofficial location only has drafts (PLAN.md 13.7c): published once approved; running ones go on', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const pali = await s.player('pali');
    type Err = { error: string };
    type Res = { location: { id: string } };
    const id = (await pali<Res>('POST', '/api/locations', { name: 'Garázs', address: 'Fő utca 1', tables: 1 })).json.location.id;
    const at = Date.UTC(2026, 11, 9, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: at, endsAt: at + 3600_000, tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'invite' };
    const ev = (await pali<PlayEventRes>('POST', '/api/events', form)).json.event;
    expect(ev.status).toBe('draft');
    const url = `/api/events/${ev.id}`;
    for (const c of [pali, boss])
      expect(await c<Err>('PATCH', url, { status: 'published' })).toMatchObject({ status: 403, json: { error: 'err_event_not_official' } });
    expect((await pali('PATCH', url, { ...form, name: 'Kupa 2' })).status).toBe(200);
    // Approved: it can be published.
    const official = (state: 'approved' | 'none') => s.storage.updateLocation(id, (d) => void (d.official = { ...d.official, state }));
    await official('approved');
    expect((await pali<PlayEventRes>('PATCH', url, { status: 'published' })).json.event.status).toBe('published');
    // Not official any more: the published one can still be edited and called off, but not reopened.
    await official('none');
    expect((await pali<PlayEventRes>('PATCH', url, { ...form, name: 'Kupa 3', status: 'published' })).json.event.name).toBe('Kupa 3');
    expect((await pali('PATCH', url, { status: 'cancelled' })).status).toBe(200);
    expect((await pali<Err>('PATCH', url, { status: 'published' })).json.error).toBe('err_event_not_official');
  });

  it('an event of several days: only at a public location, listed and holding its table to the end', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const H = 3600_000;
    type Res = { location: { id: string; tables: Array<{ id: string; qrToken: string }> } };
    const mk = async (name: string, isPublic: boolean) => (await boss<Res>('POST', '/api/admin/locations', { name, public: isPublic, tables: 1 })).json.location;
    const [open, hidden] = [await mk('Nyílt', true), await mk('Rejtett', false)];
    const at = Date.UTC(2026, 11, 8, 9, 0);
    const form = (l: Res['location']) => ({ locationId: l.id, type: 'tournament', name: 'Maraton', startsAt: at, endsAt: at + 5 * 24 * H, tableIds: [l.tables[0].id], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' });
    expect((await boss<{ error: string }>('POST', '/api/events', form(hidden))).json.error).toBe('err_event_long');
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form(open))).json.event;
    // Hidden since it was drafted: not published until it is public again.
    await s.storage.updateLocation(open.id, (d) => void (d.public = false));
    expect((await boss<{ error: string }>('PATCH', `/api/events/${ev.id}`, { status: 'published' })).json.error).toBe('err_event_long');
    await s.storage.updateLocation(open.id, (d) => void (d.public = true));
    expect((await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' })).status).toBe(200);
    // The fifth day, at night: still listed, the table still held.
    s.tick(at + 4.6 * 24 * H - Date.UTC(2026, 11, 7, 17, 0));
    const anon = s.client();
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json.map((e) => e.name)).toEqual(['Maraton']);
    expect((await s.storage.getLocation(open.id))!.eventHolds).toHaveLength(1);
    // Its location cannot be deleted meanwhile.
    expect((await boss('POST', `/api/admin/locations/${open.id}/delete`)).status).toBe(400);
    s.tick(10 * H);
    expect((await anon<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
  });

  it('my events: signed up or waiting, published and not over', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const bea = await s.player('bea');
    const id = (await boss<{ location: { id: string } }>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location.id;
    const at = Date.UTC(2026, 11, 8, 17, 0);
    const form = { locationId: id, type: 'tournament', name: 'Kupa', startsAt: at, endsAt: at + 4 * 3600_000, tableIds: [], setupMin: 0, capacity: 2, teamForm: 'single', access: 'open' };
    const mk = async (more = {}) => {
      const ev = (await boss<PlayEventRes>('POST', '/api/events', { ...form, ...more })).json.event;
      await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
      return ev.id;
    };
    const mine = async (c: typeof anna) => (await c<MeRes>('GET', '/api/me')).json.myEvents;
    const later = await mk({ startsAt: at + 86400_000, endsAt: at + 90000_000 });
    const first = await mk();
    expect(await mine(anna)).toEqual([]);
    for (const c of [boss, bea, anna]) expect((await c('POST', `/api/events/${first}/register`)).status).toBe(200); // anna waits
    await anna('POST', `/api/events/${later}/register`);
    expect(await mine(anna)).toEqual([first, later]);
    expect(await mine(bea)).toEqual([first]);
    expect((await s.client()<MeRes>('GET', '/api/me')).json.myEvents).toEqual([]);
    await boss('PATCH', `/api/events/${later}`, { status: 'cancelled' });
    expect(await mine(anna)).toEqual([first]);
    s.tick(at + 4 * 3600_000 - Date.UTC(2026, 11, 7, 17, 0));
    expect(await mine(anna)).toEqual([]);
  });

  it('an admin deletes an event: gone for everyone, the players told, the tables free; and restores it', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const anna = await s.player('anna');
    const gabi = await s.player('gabi');
    const pali = await s.player('pali');
    const mari = await s.player('mari');
    type Res = { location: { id: string; tables: Array<{ id: string }> } };
    const loc = (await boss<Res>('POST', '/api/admin/locations', { name: 'Klub', public: true, tables: 1 })).json.location;
    await boss('POST', `/api/admin/locations/${loc.id}/managers`, { email: 'gabi@x.hu' });
    const at = Date.UTC(2026, 11, 8, 17, 0);
    const form = { locationId: loc.id, type: 'tournament', name: 'Kupa', startsAt: at, endsAt: at + 4 * 3600_000, tableIds: [loc.tables[0].id], setupMin: 0, capacity: null, teamForm: 'single', access: 'open' };
    const ev = (await boss<PlayEventRes>('POST', '/api/events', form)).json.event;
    await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' });
    await anna('POST', `/api/events/${ev.id}/register`);
    expect((await s.storage.getLocation(loc.id))!.eventHolds).toHaveLength(1);

    // The admins and the location's local admin: not the players, nor the bar, nor another location's.
    await s.setRole(boss, 'pali', 'bar', [loc.id]);
    const other = (await boss<Res>('POST', '/api/admin/locations', { name: 'Másik', public: true })).json.location.id;
    await boss('POST', `/api/admin/locations/${other}/managers`, { email: 'mari@x.hu' });
    for (const c of [anna, pali, mari]) {
      expect((await c('POST', `/api/events/${ev.id}/delete`)).status).toBe(403);
      expect((await c('GET', `/api/admin/deleted-events?locationId=${loc.id}`)).status).toBe(403);
    }
    expect((await gabi('GET', '/api/admin/deleted-events')).status).toBe(403);
    expect((await boss('POST', `/api/events/${ev.id}/restore`)).status).toBe(404); // not deleted
    const mails = s.mails.length;
    expect((await boss('POST', `/api/events/${ev.id}/delete`)).status).toBe(200);
    expect(s.mails.slice(mails).map((m) => [m.to, m.subject])).toEqual([['anna@x.hu', 'Elmarad: Kupa – MACSOK Play']]);
    for (const c of [boss, gabi, anna]) {
      expect((await c('GET', `/api/events/${ev.id}`)).status).toBe(404);
      expect((await c<PlayEventSummary[]>('GET', '/api/events')).json).toEqual([]);
    }
    expect((await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' })).status).toBe(404);
    expect((await anna<MeRes>('GET', '/api/me')).json.myEvents).toEqual([]);
    expect((await s.storage.getLocation(loc.id))!.eventHolds).toEqual([]);

    const deleted = (await boss<Array<{ id: string; name: string }>>('GET', '/api/admin/deleted-events')).json;
    expect(deleted).toMatchObject([{ id: ev.id, name: 'Kupa', locationName: 'Klub' }]);
    expect((await anna('POST', `/api/events/${ev.id}/restore`)).status).toBe(403);
    // What an admin deleted, the local admin does not bring back, nor see.
    const here = `/api/admin/deleted-events?locationId=${loc.id}`;
    expect((await gabi('GET', here)).json).toEqual([]);
    expect((await gabi('POST', `/api/events/${ev.id}/restore`)).status).toBe(403);
    // Back as a cancelled one, with its players; it can be opened again.
    expect((await boss<PlayEventRes>('POST', `/api/events/${ev.id}/restore`)).json.event).toMatchObject({ status: 'cancelled', registered: 1 });
    expect((await boss('GET', '/api/admin/deleted-events')).json).toEqual([]);
    expect((await boss('PATCH', `/api/events/${ev.id}`, { status: 'published' })).status).toBe(200);

    // Their own deletion they do; and so may an admin.
    expect((await gabi('POST', `/api/events/${ev.id}/delete`)).status).toBe(200);
    expect((await gabi('GET', here)).json).toMatchObject([{ id: ev.id }]);
    expect((await boss('GET', '/api/admin/deleted-events')).json).toMatchObject([{ id: ev.id }]);
    expect((await mari('POST', `/api/events/${ev.id}/restore`)).status).toBe(403);
    expect((await gabi<PlayEventRes>('POST', `/api/events/${ev.id}/restore`)).json.event.status).toBe('cancelled');
    expect((await s.storage.getPlayEvent(ev.id))!.deletedLocally).toBeUndefined();
    await gabi('PATCH', `/api/events/${ev.id}`, { status: 'published' });

    // A past one keeps its state, and nobody is told.
    s.tick(at + 5 * 3600_000 - Date.UTC(2026, 11, 7, 17, 0));
    const before = s.mails.length;
    await boss('POST', `/api/events/${ev.id}/delete`);
    expect((await anna<PlayEventSummary[]>('GET', '/api/events?past=1')).json).toEqual([]);
    expect(s.mails.length).toBe(before);
    expect((await boss<PlayEventRes>('POST', `/api/events/${ev.id}/restore`)).json.event.status).toBe('published');
  });
});
