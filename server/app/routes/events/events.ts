// Events: making, changing, signing up, inviting.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { DeletedEvent, PlayEventSummary } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import { EVENT_MAX_MS, isMultiDay } from '../../../../shared/events/eventForm';
import * as E from '../../../../shared/events';
import { zoneOf } from '../../../../shared/location/hours';
import * as L from '../../../../shared/logic';
import * as O from '../../../../shared/location/official';
import { ARCHIVE_PAGE, type Id, type PlayEvent, RESULT_CONFIRMS, type ResultConfirm, TABLE_INFO_LIMITS, type User } from '../../../../shared/types';
import { newKey } from '../../../auth';
import { body, DAY, EMAIL_RE, isStr } from '../../config';
import type { Ctx } from '../../context';

export function eventsRoutes(app: Hono, ctx: Ctx) {
  const {
    storage, now, actionLimit, searchLimit, limit, currentUser, needUser, isAdmin, needAdmin, liveLocations, loadDoc, needLocalAdmin, canManage, linkOk,
    canSeeEvent, loadEvent, needManager, changeEvent, changeWithTables, syncHold, eventRes, eventLine, mailEvent, ids, noteVisit,
  } = ctx;

  // Upcoming and running events (and those of the last day), optionally of one location.
  // Upcoming (and up to a day past) events; with ?past=1 the archive, newest first, a page at a
  // time (?before=<startsAt of the last one shown>).
  app.get('/api/events', async (c) => {
    const t = now();
    const u = await currentUser(c);
    const locationId = c.req.query('locationId') || undefined;
    const docs = new Map((await liveLocations()).map((d) => [d.id, d]));
    const list: PlayEventSummary[] = [];
    const visible = (ev: PlayEvent) => {
      const doc = docs.get(ev.locationId);
      if (ev.booking) return null; // a booking's tournaments: in no list
      return doc && canSeeEvent(u, ev, doc) ? doc : null;
    };
    if (c.req.query('past')) {
      if (!u) fail('err_login_required', 401);
      const before = Number(c.req.query('before'));
      let cursor = Number.isFinite(before) && before > 0 ? before : t;
      // Hidden events (drafts, invitation-only) are skipped, so read on until a page is full.
      for (let reads = 0; list.length < ARCHIVE_PAGE && reads < 10; reads++) {
        const batch = await storage.listPlayEvents({ locationId, startsBefore: cursor, newestFirst: true, limit: ARCHIVE_PAGE * 2 });
        for (const ev of batch) {
          const doc = ev.endsAt <= t ? visible(ev) : null;
          if (doc && list.length < ARCHIVE_PAGE) list.push(E.eventSummary(ev, doc, u?.id ?? null));
        }
        if (batch.length < ARCHIVE_PAGE * 2) break;
        cursor = batch[batch.length - 1].startsAt;
      }
      return c.json(list);
    }
    // One that started earlier than the longest event and a day ago is over by more than a day.
    // Logged-in users still see them for a day after the end; visitors only what is ahead.
    for (const ev of await storage.listPlayEvents({ locationId, startsFrom: t - EVENT_MAX_MS - DAY })) {
      const doc = (u ? ev.endsAt >= t - DAY : ev.endsAt > t) ? visible(ev) : null;
      if (doc) list.push(E.eventSummary(ev, doc, u?.id ?? null));
    }
    return c.json(list);
  });

  app.get('/api/events/:id', async (c) => {
    const { ev, doc, u } = await loadEvent(c);
    if (u) await noteVisit(ev.locationId, u.id);
    return c.json(await eventRes({ ev, doc }, u, linkOk(ev, c.req.query('i'))));
  });

  /** Until there are leagues, a round of one is made by the admins only (PLAN.md 24). */
  function checkLeague(u: User, input: E.EventInput) {
    if (input.type === 'league' && !isAdmin(u)) fail('err_event_league', 403);
  }

  app.post('/api/events', async (c) => {
    const u = await needUser(c);
    const b = await body<{ locationId?: string }>(c);
    const doc = await loadDoc(isStr(b.locationId, 1, 64) ? b.locationId : '');
    if (!canManage(u, doc)) fail('err_forbidden', 403);
    const input = E.parseEventInput(b, doc);
    checkLeague(u, input);
    const ev = E.createEvent(input, doc, u.id, now(), randomUUID());
    await storage.createPlayEvent(ev, [eventLine('event_change', ev, u.id, { change: 'create' })]);
    return c.json(await eventRes(ev.id, u));
  });

  /** The organizer's changes: the fields (the whole form) and/or the status. */
  app.patch('/api/events/:id', async (c) => {
    const { ev: old, doc, u } = await needManager(c);
    const b = await body<Record<string, unknown> & { status?: string; announced?: unknown }>(c);
    const input = b.name !== undefined ? E.parseEventInput(b, doc) : undefined;
    if (input && old.type !== 'league') checkLeague(u, input);
    const status = b.status as PlayEvent['status'] | undefined;
    if (status !== undefined && !['draft', 'published', 'finished', 'cancelled'].includes(status)) fail('err_bad_request');
    if (b.announced !== undefined && typeof b.announced !== 'boolean') fail('err_bad_request');
    if (b.editedAt !== undefined && typeof b.editedAt !== 'number') fail('err_bad_request');
    const seen = b.editedAt as number | undefined;
    // The organizer wants to know first if it ends somebody's booking sooner.
    if (b.askCuts !== undefined && typeof b.askCuts !== 'boolean') fail('err_bad_request');
    // An unofficial location's events stay drafts (PLAN.md 13.7c); one already published runs on.
    if (status === 'published' && old.status !== 'published' && !O.isOfficial(doc)) fail('err_event_not_official', 403);
    // More than a day only at a public location: one drafted before it was hidden cannot be published.
    if (status === 'published' && old.status !== 'published' && !input && !doc.public && isMultiDay(old.startsAt, old.endsAt)) fail('err_event_long');
    const announce = b.announced as boolean | undefined;
    const t = now();
    // Published from an announced draft: the interested are signed up (PLAN.md 18).
    const interested = new Map<Id, User>();
    if (status === 'published' && old.status === 'draft')
      for (const x of old.interested ?? []) {
        const v = await storage.getUser(x.userId);
        if (v) interested.set(v.id, v);
      }
    const { ev, result } = await changeWithTables(old, (ev, logWith) => {
      const wasAnnounced = !!ev.announced;
      const up = input ? E.updateEvent(ev, input, t, seen) : [];
      if (announce !== undefined && announce !== !!ev.announced) E.setAnnounced(ev, announce, t);
      const wasDraft = ev.status === 'draft';
      if (status && status !== ev.status) E.setStatus(ev, status, t);
      const auto = wasDraft && ev.status === 'published' ? E.signUpInterested(ev, interested, t, (id) => L.bannedHere(doc, id)) : null;
      if (announce !== undefined && announce !== wasAnnounced) logWith(eventLine('event_announce', ev, u.id, { on: announce }));
      if (input || status) logWith(eventLine('event_change', ev, u.id, { change: status ?? 'edit', promoted: ids(up) }));
      for (const p of auto?.joined ?? []) logWith(eventLine('event_join', ev, p.userId, { status: p.status, auto: true }, p.userId));
      return { up, auto };
    }, b.askCuts === true);
    const { up, auto } = result;
    if (auto) {
      await mailEvent('opened_in', ev, ids(auto.joined.filter((p) => p.status === 'registered')));
      await mailEvent('opened_waitlist', ev, ids(auto.joined.filter((p) => p.status === 'waitlist')));
      await mailEvent('opened', ev, auto.skipped);
    }
    // Tell the players what concerns them.
    const active = ids(ev.participants.filter(E.isActive));
    if (ev.status === 'cancelled' && old.status === 'published')
      await mailEvent('cancelled', ev, [...active, ...ids(ev.participants.filter((p) => p.status === 'invited'))]);
    else if (ev.status === 'cancelled' && old.status === 'draft' && old.announced) await mailEvent('cancelled', ev, (old.interested ?? []).map((x) => x.userId));
    else if (ev.status === 'published' && old.status === 'published' && ev.startsAt !== old.startsAt)
      await mailEvent('changed', ev, active.filter((id) => !up.some((p) => p.userId === id)));
    await mailEvent('promoted', ev, ids(up));
    return c.json(await eventRes(ev.id, u));
  });

  /**
   * An admin deletes an event, whatever its state: it disappears for everyone, its results count
   * nowhere, but its data stays and an admin may restore it. One that was still ahead (or on) is
   * called off with it: its tables are free, its players are told; restored, it is a cancelled one.
   */
  app.post('/api/events/:id/delete', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needLocalAdmin(c, doc);
    const t = now();
    const { ev, result: calledOff } = await changeEvent(old.id, (ev, logWith) => {
      if (ev.deletedAt) return false;
      const ahead = ev.status === 'published' && ev.endsAt > t;
      if (ahead) E.setStatus(ev, 'cancelled', t);
      ev.deletedAt = t;
      if (!isAdmin(u)) ev.deletedLocally = true;
      logWith(eventLine('event_delete', ev, u.id));
      return ahead;
    });
    await syncHold(ev);
    if (calledOff) await mailEvent('cancelled', ev, ids(ev.participants.filter((p) => E.isActive(p) || E.isInvited(p))));
    else if (ev.status === 'draft' && ev.announced) await mailEvent('cancelled', ev, (ev.interested ?? []).map((x) => x.userId));
    return c.json({ ok: true });
  });

  app.post('/api/events/:id/restore', async (c) => {
    const old = await storage.getPlayEvent(c.req.param('id'));
    if (!old?.deletedAt) return fail('err_not_found', 404);
    const doc = await loadDoc(old.locationId); // not at a deleted location
    const u = old.deletedLocally ? await needLocalAdmin(c, doc) : await needAdmin(c);
    const { ev } = await changeEvent(old.id, (ev, logWith) => {
      delete ev.deletedAt;
      delete ev.deletedLocally;
      logWith(eventLine('event_restore', ev, u.id));
    });
    return c.json(await eventRes(ev.id, u));
  });

  /** The deleted ones that the asker may restore, the last deleted first: everywhere, or of one location (?locationId=). */
  app.get('/api/admin/deleted-events', async (c) => {
    const at = c.req.query('locationId');
    const one = at ? await loadDoc(at) : null;
    const u = one ? await needLocalAdmin(c, one) : await needAdmin(c);
    const docs = new Map((one ? [one] : await liveLocations()).map((d) => [d.id, d]));
    const list: DeletedEvent[] = (await storage.listPlayEvents())
      .filter((ev) => ev.deletedAt && docs.has(ev.locationId) && (isAdmin(u) || ev.deletedLocally))
      .map((ev) => ({ id: ev.id, name: ev.name, locationName: docs.get(ev.locationId)!.name, tz: zoneOf(docs.get(ev.locationId)!), startsAt: ev.startsAt, endsAt: ev.endsAt, deletedAt: ev.deletedAt! }))
      .sort((a, b) => b.deletedAt - a.deletedAt);
    return c.json(list);
  });

  /**
   * Whether players' results need both sides or one entry. Any time, even while playing: the
   * event, its link and its QR code stay as they are.
   */
  app.post('/api/events/:id/result-confirm', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needLocalAdmin(c, doc);
    const b = await body<{ mode?: unknown }>(c);
    const mode = RESULT_CONFIRMS.includes(b.mode as ResultConfirm) ? (b.mode as ResultConfirm) : fail('err_bad_request');
    const { ev } = await changeEvent(old.id, (ev, logWith) => {
      const before = E.resultConfirmOf(ev);
      const applied = E.setResultConfirm(ev, mode, now());
      if (before !== mode) logWith(eventLine('event_change', ev, u.id, { change: 'result_confirm', mode, applied }));
    });
    return c.json(await eventRes(ev.id, u));
  });

  const modelIn = (x: unknown): string | null => (x === null || isStr(x, 1, TABLE_INFO_LIMITS.model) ? x : fail('err_bad_request'));

  app.post('/api/events/:id/register', async (c) => {
    // The body is optional: the invitation link's secret, and the table type chosen, if any.
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { invite?: string; tableModel?: unknown };
    const { ev: old, doc } = await loadEvent(c, typeof b.invite === 'string' ? b.invite : undefined);
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const withLink = linkOk(old, b.invite);
    const model = modelIn(b.tableModel ?? null);
    if (L.bannedHere(await loadDoc(old.locationId, true), u.id)) fail('err_banned_here', 403);
    const { ev, result: p } = await changeEvent(old.id, (ev, logWith) => {
      const p = E.register(ev, u, now(), withLink && linkOk(ev, b.invite));
      if (model !== null) E.setTableModel(ev, doc, u.id, model);
      logWith(eventLine('event_join', ev, u.id, { status: p.status, link: withLink || undefined }, u.id));
      return p;
    });
    await mailEvent(p.status === 'waitlist' ? 'waitlist' : 'joined', ev, [u.id]);
    return c.json(await eventRes(ev.id, u, withLink));
  });

  /** "I'm interested" in an announced draft (PLAN.md 18): signed up when it is published. */
  app.post('/api/events/:id/interest', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needUser(c);
    limit(actionLimit(u.id));
    if (L.bannedHere(doc, u.id)) fail('err_banned_here', 403);
    const { ev } = await changeEvent(old.id, (ev, logWith) => {
      if (E.addInterest(ev, u, now())) logWith(eventLine('event_interest', ev, u.id, undefined, u.id));
    });
    return c.json(await eventRes(ev.id, u));
  });

  app.delete('/api/events/:id/interest', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    const { ev } = await changeEvent(old.id, (ev, logWith) => {
      if (E.removeInterest(ev, u.id)) logWith(eventLine('event_uninterest', ev, u.id, undefined, u.id));
    });
    return c.json(await eventRes(ev.id, u));
  });

  app.delete('/api/events/:id/register', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    const { ev, result: up } = await changeEvent(old.id, (ev, logWith) => {
      const up = E.leave(ev, u.id, now());
      logWith(eventLine('event_leave', ev, u.id, { promoted: ids(up) }, u.id));
      return up;
    });
    await mailEvent('promoted', ev, ids(up));
    return c.json(await eventRes(ev.id, u));
  });

  app.post('/api/events/:id/partner', async (c) => {
    const { ev: old } = await loadEvent(c);
    const u = await needUser(c);
    const b = await body<{ partnerId?: string | null }>(c);
    const partnerId = b.partnerId === null ? null : isStr(b.partnerId, 1, 64) ? b.partnerId : fail('err_bad_request');
    await changeEvent(old.id, (ev) => E.setPartner(ev, u.id, partnerId));
    return c.json(await eventRes(old.id, u));
  });

  /** The player's own table type (PLAN.md 24); null: any. */
  app.post('/api/events/:id/table-type', async (c) => {
    const { ev: old, doc } = await loadEvent(c);
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const model = modelIn((await body<{ tableModel?: unknown }>(c)).tableModel);
    await changeEvent(old.id, (ev) => E.setTableModel(ev, doc, u.id, model));
    return c.json(await eventRes(old.id, u));
  });

  app.delete('/api/events/:id/participants/:uid', async (c) => {
    const { ev: old, u } = await needManager(c);
    const uid = c.req.param('uid');
    const { ev, result: up } = await changeEvent(old.id, (ev, logWith) => {
      const up = E.removeParticipant(ev, uid, now());
      logWith(eventLine('event_leave', ev, u.id, { removed: true, promoted: ids(up) }, uid));
      return up;
    });
    await mailEvent('promoted', ev, ids(up));
    return c.json(await eventRes(ev.id, u));
  });

  /**
   * Registered users to invite: by a part of the name, or by the whole email (organizers only).
   * A part of an email finds nobody: anyone can organize, and could read an address out letter by letter.
   */
  app.get('/api/events/:id/candidates', async (c) => {
    const { u, ev } = await needManager(c);
    const q = (c.req.query('q') ?? '').trim();
    // Players are added to a published event only, so a draft needs no search.
    if (q.length < 2 || ev.status !== 'published') return c.json([]);
    limit(searchLimit(u.id));
    const taken = new Set(ev.participants.filter((p) => E.isActive(p) || p.status === 'invited').map((p) => p.userId));
    const exact = EMAIL_RE.test(q) ? await storage.getUserByEmail(q) : null;
    const users = exact ? [exact] : await storage.usersByName(q, 20);
    return c.json(users.filter((x) => x.status !== 'banned' && x.verified && !taken.has(x.id)).map((x) => ({ id: x.id, name: x.name })));
  });

  /** The organizer invites registered users (by id, or by email); each gets an email. */
  app.post('/api/events/:id/invite', async (c) => {
    const { ev: old, u } = await needManager(c);
    limit(actionLimit(u.id));
    const b = await body<{ userIds?: unknown; emails?: unknown }>(c);
    const userIds = Array.isArray(b.userIds) ? b.userIds.filter((x): x is string => isStr(x, 1, 64)) : [];
    const emails = Array.isArray(b.emails) ? b.emails.filter((x): x is string => typeof x === 'string' && EMAIL_RE.test(x.trim())) : [];
    if (!userIds.length && !emails.length) fail('err_bad_request');
    if (userIds.length + emails.length > 50) fail('err_bad_request');
    const users: User[] = [];
    const notFound: string[] = [];
    for (const id of userIds) {
      const x = await storage.getUser(id);
      if (x) users.push(x);
    }
    for (const e of emails) {
      const x = await storage.getUserByEmail(e.trim());
      if (x && x.verified) users.push(x);
      else notFound.push(e.trim());
    }
    const t = now();
    const here = await loadDoc(old.locationId, true);
    const { ev, result: added } = await changeEvent(old.id, (ev, logWith) => {
      const added = users.filter((x) => x.status !== 'banned' && !L.bannedHere(here, x.id)).filter((x) => E.invite(ev, x, u.id, t));
      for (const x of added) logWith(eventLine('event_invite', ev, u.id, undefined, x.id));
      return added;
    });
    await mailEvent('invite', ev, added.map((x) => x.id), u.name);
    return c.json({ ...(await eventRes(ev.id, u)), invited: added.length, notFound });
  });

  /** A new invitation link (and QR code); the old one stops working. */
  app.post('/api/events/:id/invite-link', async (c) => {
    const { ev: old, u } = await needManager(c);
    await changeEvent(old.id, (ev) => void (ev.inviteToken = newKey(16)));
    return c.json(await eventRes(old.id, u));
  });
}
