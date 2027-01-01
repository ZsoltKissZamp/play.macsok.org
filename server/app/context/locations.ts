// A location and its tables: the table page, the bar's and the admin's view, visits, pictures.
import type { Context } from 'hono';
import type { AdminLocationRes, BarRes, ReportView, TableRes } from '../../../shared/api';
import * as C from '../../../shared/games/cup';
import { fail } from '../../../shared/errors';
import { cleanJpeg } from '../../../shared/images';
import * as L from '../../../shared/logic';
import { featureOn } from '../../../shared/location/features';
import { zoneOf } from '../../../shared/location/hours';
import * as O from '../../../shared/location/official';
import { sportOf, type TableInfoInput } from '../../../shared/location/tableInfo';
import * as TT from '../../../shared/location/tableTypes';
import {
  type Feedback,
  type Id,
  type LocationDoc,
  type LogEvent,
  MAX_IMAGE_BYTES,
  MAX_SMALL_IMAGE_BYTES,
  OWN_MAX_TABLES,
  type Sport,
  type TableType,
  type User,
} from '../../../shared/types';
import { MIN, VISIT_EVERY, VISIT_KINDS } from '../config';
import type { base, LogWith } from './base';

export function locations(ctx: ReturnType<typeof base>) {
  const { storage, now, actionLimit, limit, roleOf, isAdmin, needUser, canSee, liveLocations, loadDoc, update, needLocalAdmin } = ctx;

  async function tableByQr(qr: string, viewer: User | null): Promise<{ doc: LocationDoc; tableId: Id }> {
    const locId = await storage.locationOfQr(qr);
    const doc = locId ? await storage.getLocation(locId) : null;
    const table = doc?.tables.find((t) => t.qrToken === qr);
    if (!doc || doc.deletedAt || !table) return fail('err_not_found', 404);
    const open = table.active && canSee(viewer, doc);
    if (!open && !L.takesPartAt(doc, table.id, viewer?.id, now())) fail('err_not_found', 404);
    return { doc, tableId: table.id };
  }

  function tableRes(doc: LocationDoc, tableId: Id, userId: Id | null): TableRes {
    const t = now();
    const closesAt = L.closesAt(doc, t);
    return {
      location: { id: doc.id, name: doc.name, tz: zoneOf(doc), barOpen: doc.barOpen, settings: doc.settings, ...(closesAt ? { closesAt } : {}), faultPhoto: featureOn(doc, 'faultPhoto') },
      table: L.tableView(doc, L.tableOf(doc, tableId), t, userId),
      ...(userId && L.bannedHere(doc, userId) ? { bannedHere: true } : {}),
      serverNow: t,
    };
  }

  /** Runs a player action on the table: activity is worked out inside the transaction. Its log lines are the player's, at this table. */
  async function playerAction<R>(
    c: Context,
    fn: (x: { d: LocationDoc; tableId: Id; user: User; activity: ReturnType<typeof L.activityOf>; t: number; logWith: LogWith }) => R,
  ) {
    const user = await needUser(c);
    limit(actionLimit(user.id));
    const { doc, tableId } = await tableByQr(c.req.param('qr') ?? '', user);
    const others = (await liveLocations()).filter((d) => d.id !== doc.id);
    const t = now();
    const r = await update(doc.id, (d, logWith) =>
      fn({
        d, tableId, user, t,
        activity: L.activityOf([d, ...others], user.id, t),
        logWith: (e) => logWith({ tableId, userId: user.id, by: user.id, ...e }),
      }),
    );
    return { user, tableId, ...r };
  }

  /** Has a table, or waits for one, at `here`: not in a queue anywhere else. */
  async function leaveElsewhere(userId: Id, here: Id) {
    for (const d of await liveLocations())
      if (d.id !== here && d.queue.some((e) => e.userId === userId))
        await update(d.id, (x, logWith) => {
          if (L.leaveQueue(x, userId, now())) logWith({ kind: 'queue_leave', userId, by: userId });
        });
  }

  /** The JPEG in an upload's body ({ data: base64 }), checked and without its metadata. */
  function uploadedImage(b: { data?: unknown }): Uint8Array {
    if (typeof b.data !== 'string') return fail('err_bad_image');
    const raw = Buffer.from(b.data.replace(/^data:image\/jpeg;base64,/, ''), 'base64');
    if (!raw.length || raw.length > MAX_IMAGE_BYTES) return fail('err_bad_image');
    return cleanJpeg(new Uint8Array(raw)).data;
  }

  /** A photo's small version, made by the browser along with it (the server cannot resize). */
  function uploadedSmall(data: unknown): Uint8Array {
    const small = uploadedImage({ data });
    if (small.length > MAX_SMALL_IMAGE_BYTES) fail('err_bad_image');
    return small;
  }

  // Photos of a location and its tables: added and removed by its bar and the admins.
  // ------------------------------------------------------------------ feedback

  /** Removes feedback with its pictures. */
  async function dropFeedback(f: Feedback) {
    for (const id of f.imageIds) await storage.deleteImage(id);
    await storage.deleteFeedback(f.id);
  }

  async function barRes(doc: LocationDoc): Promise<BarRes> {
    const t = now();
    const reports = await storage.events({ locationId: doc.id, kinds: ['report'], from: t - 24 * 60 * MIN, limit: 30 });
    return {
      location: L.locationView(doc, t, null, true),
      ballsOut: doc.bookings
        .filter((b) => b.ball === 'out')
        .sort((a, b) => (a.ballOutAt ?? 0) - (b.ballOutAt ?? 0))
        .map((b) => ({
          bookingId: b.id,
          tableId: b.tableId,
          tableName: doc.tables.find((x) => x.id === b.tableId)?.name ?? '?',
          sport: sportOf(doc.tables.find((x) => x.id === b.tableId) ?? {}),
          player: b.userName,
          since: b.ballOutAt ?? b.startsAt,
          endedAt: L.bookingEnd(b),
          overdue: !L.isRunning(b, t) && t > L.bookingEnd(b) + doc.settings.ballGraceMin * MIN,
        })),
      reports: await reportViews(doc, reports),
      serverNow: t,
    };
  }

  async function names(ids: Iterable<string | undefined>): Promise<Map<string, string>> {
    const real = [...new Set(ids)].filter((id): id is string => !!id && id !== 'bar' && id !== 'system');
    return new Map((await storage.getUsers(real)).map((u) => [u.id, u.name]));
  }

  async function reportViews(doc: LocationDoc, events: LogEvent[]): Promise<ReportView[]> {
    const n = await names(events.map((e) => e.userId));
    return events.map((e) => ({
      at: e.at,
      kind: e.kind,
      tableId: e.tableId,
      tableName: doc.tables.find((t) => t.id === e.tableId)?.name,
      userName: e.userId ? n.get(e.userId) : undefined,
      note: String(e.data?.note ?? ''),
      ...(typeof e.data?.imageId === 'string' ? { imageId: e.data.imageId } : {}),
    }));
  }

  async function adminRes(doc: LocationDoc, viewer: User): Promise<AdminLocationRes> {
    const users = await storage.usersOfLocation(doc.id);
    const brief = (u: User) => ({ id: u.id, name: u.name, email: u.email });
    const owner = doc.createdBy ? (users.find((u) => u.id === doc.createdBy) ?? (await storage.getUser(doc.createdBy))) : undefined;
    const o = doc.official;
    return {
      location: L.locationView(doc, now(), null, true),
      barUsers: users.filter((u) => roleOf(u) === 'bar' && u.barOf?.includes(doc.id)).map(brief),
      managers: users.filter((u) => !isAdmin(u) && u.managerOf?.includes(doc.id)).map(brief),
      official: {
        state: O.officialState(doc),
        ...(o?.note ? { note: o.note } : {}),
        ...(o?.requestedAt ? { requestedAt: o.requestedAt } : {}),
        ...(o?.decidedAt ? { decidedAt: o.decidedAt } : {}),
        ...(o?.reason ? { reason: o.reason } : {}),
        ...(o?.changedAt ? { changedAt: o.changedAt } : {}),
        ...(o?.state === 'rejected' ? { requestAgainAt: (o.decidedAt ?? 0) + O.REQUEST_AGAIN_AFTER } : {}),
      },
      ...(owner ? { owner: brief(owner) } : {}),
      canDelete: isAdmin(viewer) || (doc.createdBy === viewer.id && !O.isOfficial(doc)),
      ...(O.isOfficial(doc) ? {} : { maxTables: OWN_MAX_TABLES }),
      ...(doc.deletedAt ? { deletedAt: doc.deletedAt } : {}),
      serverNow: now(),
    };
  }

  /** A logged-in user opened something at a location: noted, at most every few hours per person. */
  const visitNoted = new Map<string, number>();

  async function noteVisit(locationId: Id, userId: Id) {
    const key = `${locationId}:${userId}`;
    const t = now();
    if (t - (visitNoted.get(key) ?? 0) < VISIT_EVERY) return;
    visitNoted.set(key, t);
    if (visitNoted.size > 50_000) visitNoted.clear();
    await update(locationId, (d) => {
      if (t - (d.visitors?.[userId] ?? 0) < VISIT_EVERY) return;
      d.visitors = { ...d.visitors, [userId]: t };
    }).catch(() => undefined);
  }

  /**
   * Who has been at a location, and when last: opened a table's QR code or an event there (noted
   * since this was added), and before that the log (bookings, plans, the bar's decisions) and the
   * events held there.
   */
  async function visitorsOf(doc: LocationDoc): Promise<Map<Id, number>> {
    const seen = new Map<Id, number>(Object.entries(doc.visitors ?? {}));
    const note = (id: Id | undefined, at: number) => id && at > (seen.get(id) ?? 0) && seen.set(id, at);
    for (const e of await storage.events({ locationId: doc.id, kinds: [...VISIT_KINDS], limit: 100_000 })) note(e.userId, e.at);
    for (const ev of await storage.listPlayEvents({ locationId: doc.id }))
      for (const p of ev.participants) if (!C.isLocalId(p.userId)) note(p.userId, Math.min(ev.startsAt, now()));
    for (const b of doc.bans ?? []) note(b.userId, b.at);
    return seen;
  }

  /** A change to a location's setup, by an admin or its local admin. */
  async function adminChange(c: Context, fn: (doc: LocationDoc, by: User) => void) {
    const doc0 = await loadDoc(c.req.param('id') ?? '');
    const by = await needLocalAdmin(c, doc0);
    const { doc } = await update(doc0.id, (d) => fn(d, by));
    return c.json(await adminRes(doc, by));
  }

  /** A table's make is one from its sport's catalog (or the one it has, kept as it was). */
  function checkModel(info: TableInfoInput, own: TableType[], sport: Sport, current?: string) {
    if (info.model && info.model !== current && !TT.catalogLabels(own, sport).includes(info.model)) fail('err_unknown_table_type');
  }

  return {
    tableByQr, tableRes, playerAction, leaveElsewhere, uploadedImage, uploadedSmall, dropFeedback, barRes, names, adminRes, noteVisit, visitorsOf,
    adminChange, checkModel,
  };
}
