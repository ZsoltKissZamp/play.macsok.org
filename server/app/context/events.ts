// Events: who sees and who runs one, changing it, its emails and log.
import { randomInt } from 'node:crypto';
import type { Context } from 'hono';
import type { PlayEventRes } from '../../../shared/api';
import * as C from '../../../shared/games/cup';
import { fail } from '../../../shared/errors';
import * as E from '../../../shared/events';
import * as L from '../../../shared/logic';
import * as Q from '../../../shared/events/playQueue';
import type { EventKind, Id, LocationDoc, LogEvent, Participant, PlayEvent, User } from '../../../shared/types';
import { type EventMailKind, eventMailText, eventPushText, wantsMail } from '../../mail';
import type { base } from './base';
import type { push } from './push';

export function events(ctx: ReturnType<typeof base> & ReturnType<typeof push>) {
  const { cfg, storage, inBackground, mailLater, now, zoneAt, isAdmin, logLine, currentUser, barLocations, managedLocations, loadDoc, update, pushText, pushTo } = ctx;

  /** Admins, the location's local admins and its bar users organize its events. */
  const canManage = (u: User | null, doc: LocationDoc) =>
    !!u && u.status !== 'banned' && (isAdmin(u) || barLocations(u, [doc]).length > 0);

  /** Who runs this event: the staff, and at a booking's tournaments the booker too. */
  const runsEvent = (u: User | null, ev: PlayEvent, doc: LocationDoc) =>
    canManage(u, doc) || (!!u && !!ev.booking && ev.organizerId === u.id && u.status !== 'banned' && !L.bannedHere(doc, u.id));

  /** What there is to do at a booking's tournaments; the rest of an event's actions is not for them. */
  const CUP_PATHS = /^\/api\/events\/[^/]+(\/break|\/queue|\/participants\/[^/]+\/break|\/tournaments(\/.*)?)?$/;

  /** The viewer came with the event's invitation link. */
  const linkOk = (ev: PlayEvent, token: string | undefined | null) => !!ev.inviteToken && !!token && token === ev.inviteToken;

  /**
   * A deleted one nobody sees. Organizers see every other event of their location. Others: not drafts; an open event at a
   * public location is for everyone, any other for those on its list, the invited and those
   * with its invitation link.
   */
  function canSeeEvent(u: User | null, ev: PlayEvent, doc: LocationDoc, token?: string | null): boolean {
    if (ev.deletedAt) return false;
    if (runsEvent(u, ev, doc)) return true;
    // A draft shown ahead (PLAN.md 18): like a published open event.
    if (ev.status === 'draft') return !!ev.announced && ev.access === 'open' && doc.public;
    if (ev.access === 'open' && doc.public) return true;
    if (linkOk(ev, token)) return true;
    const p = u && u.status !== 'banned' ? ev.participants.find((x) => x.userId === u.id) : undefined;
    return !!p && (E.isActive(p) || E.isInvited(p));
  }

  async function loadEvent(c: Context, token?: string | null): Promise<{ ev: PlayEvent; doc: LocationDoc; u: User | null }> {
    let ev = (await storage.getPlayEvent(c.req.param('id') ?? '')) ?? fail('err_not_found', 404);
    const doc = await loadDoc(ev.locationId);
    const u = await currentUser(c);
    if (!canSeeEvent(u, ev, doc, token ?? c.req.query('i'))) fail('err_not_found', 404);
    if (ev.booking && (!CUP_PATHS.test(c.req.path) || c.req.method === 'PATCH')) fail('err_forbidden', 403);
    // Past events (and their results) are for logged-in users.
    if (!u && ev.endsAt <= now()) fail('err_login_required', 401);
    // A break ran out since: whoever looks first moves the matches on.
    if (Q.scheduleDue(ev, now())) ev = (await changeEvent(ev.id, () => undefined)).ev;
    return { ev, doc, u };
  }

  async function needManager(c: Context) {
    const r = await loadEvent(c);
    if (!r.u || !runsEvent(r.u, r.ev, r.doc)) return fail('err_forbidden', 403);
    return { ...r, u: r.u };
  }

  /** Every change moves the version on (updatedAt): pages that poll see it. */
  async function changeEvent<R>(id: Id, fn: (ev: PlayEvent, logWith: (e: LogEvent) => void) => R): Promise<{ ev: PlayEvent; result: R }> {
    let called: ReturnType<typeof Q.calledSince> = [];
    const r = await storage.updatePlayEvent(id, (ev, logWith) => {
      const before = ev.updatedAt;
      const tables = Q.tablesNow(ev);
      const result = fn(ev, logWith);
      Q.schedule(ev, now(), tables);
      E.autoToss(ev, () => (randomInt(2) === 0 ? 0 : 1), now()); // where the server tosses: as a match gets its table
      called = Q.calledSince(ev, tables);
      ev.updatedAt = Math.max(now(), before + 1, ev.updatedAt);
      return result;
    });
    if (r && called.length) inBackground(pushCalled(r.ev, called));
    return r ?? fail('err_not_found', 404);
  }

  /** Those whose match just got a table are told where to go. */
  async function pushCalled(ev: PlayEvent, called: ReturnType<typeof Q.calledSince>) {
    const doc = await storage.getLocation(ev.locationId).catch(() => null);
    for (const m of called) {
      const table = doc ? E.tableNameOf(m, (id) => doc.tables.find((t) => t.id === id)?.name)! : '';
      inBackground(pushTo(
        m.players.filter((id) => !C.isLocalId(id)),
        (u) => ({ title: pushText(u, 'match', { table }).title, body: m.names.join(' – '), url: `/#/e/${ev.id}/t/${m.tournamentId}`, tag: `match-${ev.id}` }),
        10 * 60,
      ));
    }
  }

  /**
   * Puts the event's hold on its tables (or takes it off) in the location's document. The bookings it
   * cuts short: their players are told the new end, and it is in the log.
   */
  async function syncHold(ev: PlayEvent) {
    const { doc, result: cut } = await update(ev.locationId, (doc, logWith) => {
      E.applyHold(doc, ev, now());
      const cut = E.cutForEvent(doc, ev, now());
      for (const b of cut)
        logWith({ kind: 'shorten', tableId: b.tableId, userId: b.userId, by: 'system', bookingId: b.id, data: { until: b.endsAt, eventId: ev.id, name: ev.name } });
      return cut;
    });
    for (const b of cut) {
      const table = L.tableOf(doc, b.tableId);
      inBackground(pushTo([b.userId], (u) => ({ ...pushText(u, 'shortened', { table: table.name, at: b.endsAt, doc }), url: `/?t=${encodeURIComponent(table.qrToken)}`, tag: `table-${table.id}` }), 10 * 60));
    }
  }

  /** The tables of an event, if nobody else's event has them; `askCuts`: and no booking on them would end sooner. */
  const takeTables = (ev: PlayEvent, askCuts = false) =>
    update(ev.locationId, (doc) => {
      const hold = E.holdOf(ev);
      if (hold) E.checkHoldFree(doc, hold);
      if (hold && askCuts) E.checkNoCuts(doc, hold, now());
      E.applyHold(doc, ev, now());
    });

  /**
   * A change after which the event may hold other tables, or hold them at another time. The event and
   * the location are two documents: the tables are taken first, checked under the location's lock, so
   * of two events at once one gets them. If the event is not written then, they are given back; if the
   * server stops in between, the hourly round does that (chores.ts). Bookings are cut short only once the
   * event is written. `change` runs twice, first on a copy (which logs nothing).
   */
  async function changeWithTables<R>(old: PlayEvent, change: (ev: PlayEvent, logWith: (e: LogEvent) => void) => R, askCuts: boolean) {
    const planned = structuredClone(old);
    change(planned, () => undefined);
    const holds = !!E.holdOf(planned);
    if (holds) await takeTables(planned, askCuts);
    try {
      const r = await changeEvent(old.id, change);
      await syncHold(r.ev);
      return r;
    } catch (e) {
      const stored = holds && (await storage.getPlayEvent(old.id).catch(() => null));
      if (stored) await syncHold(stored).catch(() => undefined);
      throw e;
    }
  }

  /** An event with its location as they are now; not read again where the request has just read them. */
  async function current(x: Id | { ev: PlayEvent; doc: LocationDoc }): Promise<{ ev: PlayEvent; doc: LocationDoc }> {
    if (typeof x !== 'string') return x;
    const ev = (await storage.getPlayEvent(x)) ?? fail('err_not_found', 404);
    return { ev, doc: await loadDoc(ev.locationId) };
  }

  async function eventRes(x: Parameters<typeof current>[0], u: User | null, withLink = false): Promise<PlayEventRes> {
    const { ev, doc } = await current(x);
    const view = E.eventView(ev, doc, u?.id ?? null, runsEvent(u, ev, doc), now(), withLink);
    return { event: { ...view, cup: C.cupView(ev, doc, now()), canSetResultConfirm: canSetResultConfirm(u, doc) }, serverNow: now() };
  }

  /** Admins and the location's local admins decide how players' results count. */
  const canSetResultConfirm = (u: User | null, doc: LocationDoc) =>
    !!u && u.status !== 'banned' && (isAdmin(u) || managedLocations(u, [doc]).length > 0);

  /** A line of the log about an event, for the `logWith` of its change. */
  const eventLine = (kind: EventKind, ev: PlayEvent, by: Id, data?: Record<string, unknown>, userId?: Id) =>
    logLine({ kind, locationId: ev.locationId, userId, by, data: { eventId: ev.id, name: ev.name, ...data } });

  /** The answer to the player's own step needs no notification: they are looking at it. */
  const OWN_STEP: EventMailKind[] = ['joined', 'waitlist'];

  /**
   * Event emails (and notifications), each in its reader's language. They go after the answer, and a
   * failed one does not fail the action.
   * Those who switched the emails off get only the invitations by email (the notification still goes).
   */
  async function mailEvent(kind: EventMailKind, ev: PlayEvent, userIds: Id[], by?: string) {
    if (!userIds.length) return;
    const doc = await storage.getLocation(ev.locationId);
    const where = doc ? [doc.name, doc.address].filter(Boolean).join(', ') : '';
    const link = `${cfg.publicUrl}/?e=${encodeURIComponent(ev.id)}`;
    const info = { event: ev.name, startsAt: ev.startsAt, where, link, by };
    if (!OWN_STEP.includes(kind))
      inBackground(pushTo(
        userIds,
        (u) => ({ ...eventPushText(u.lang, kind, { ...info, name: u.name }, zoneAt(doc)), url: link.slice(cfg.publicUrl.length), tag: `event-${ev.id}` }),
        12 * 3600,
      ));
    const readers = (await storage.getUsers([...new Set(userIds)])).filter((u) => wantsMail(u, kind === 'invite'));
    mailLater(readers.map((u) => ({ to: u.email, ...eventMailText(u.lang, kind, { ...info, name: u.name }, zoneAt(doc)) })));
  }

  const ids = (ps: Participant[]) => ps.map((p) => p.userId);

  return { canManage, runsEvent, linkOk, canSeeEvent, loadEvent, needManager, changeEvent, changeWithTables, syncHold, takeTables, current, eventRes, eventLine, mailEvent, ids };
}
