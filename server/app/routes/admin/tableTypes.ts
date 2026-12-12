// Table makes (PLAN.md 15.): the catalog, and asking for a new one.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { TableTypesRes, TableTypeView } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import * as O from '../../../../shared/location/official';
import * as TT from '../../../../shared/location/tableTypes';
import type { TableType, User } from '../../../../shared/types';
import { tableTypeRequestMailText } from '../../../mail';
import { body } from '../../config';
import type { Ctx } from '../../context';

export function tableTypesRoutes(app: Hono, ctx: Ctx) {
  const {
    cfg, storage, mailer, now, admins, isAdmin, log, needActive, managedLocations, liveLocations, loadDoc, needAdmin,
    needLocalAdmin,
  } = ctx;

  async function typeViews(list: TableType[], withRequester: boolean): Promise<TableTypeView[]> {
    const out: TableTypeView[] = [];
    for (const x of list) {
      const u = withRequester && x.requestedBy ? await storage.getUser(x.requestedBy) : null;
      const loc = x.locationId ? await storage.getLocation(x.locationId) : null;
      out.push({
        id: x.id,
        sport: TT.typeSport(x),
        label: TT.typeLabel(x),
        brand: x.brand,
        model: x.model,
        status: x.status,
        createdAt: x.createdAt,
        ...(x.note ? { note: x.note } : {}),
        ...(x.reason ? { reason: x.reason } : {}),
        ...(loc ? { locationName: loc.name } : {}),
        ...(u ? { requester: { name: u.name, email: u.email } } : {}),
      });
    }
    return out.reverse();
  }

  async function tableTypesRes(u: User): Promise<TableTypesRes> {
    const own = await storage.listTableTypes();
    const admin = isAdmin(u);
    return { catalog: TT.catalogs(own), requests: await typeViews(admin ? own : own.filter((x) => x.requestedBy === u.id), admin) };
  }

  // The catalog, for those who set up tables: admins and local admins.
  app.get('/api/table-types', async (c) => {
    const u = await needActive(c);
    if (!isAdmin(u) && !managedLocations(u, await liveLocations()).length) fail('err_forbidden', 403);
    return c.json(await tableTypesRes(u));
  });

  // A local admin asks for a type for one of their locations (the admins get an email); an admin adds it at once.
  app.post('/api/table-types', async (c) => {
    const b = await body<{ brand?: unknown; model?: unknown; note?: unknown; locationId?: unknown }>(c);
    const u = await needActive(c);
    const admin = isAdmin(u);
    const doc = admin && !b.locationId ? null : await loadDoc(typeof b.locationId === 'string' ? b.locationId : '');
    if (doc) await needLocalAdmin(c, doc);
    const input = TT.parseTypeInput(b);
    const own = await storage.listTableTypes();
    TT.checkNewType(input.sport, TT.typeLabel(input), own);
    if (!admin && own.filter((x) => x.requestedBy === u.id && x.status === 'pending').length >= TT.MAX_PENDING_TYPE_REQUESTS)
      fail('err_too_many_requests', 429);
    const t = now();
    const entry: TableType = {
      id: randomUUID(),
      ...input,
      status: admin ? 'approved' : 'pending',
      createdAt: t,
      requestedBy: u.id,
      ...(doc ? { locationId: doc.id } : {}),
      ...(admin ? { decidedAt: t, decidedBy: u.id } : {}),
    };
    if (!entry.note) delete entry.note;
    await storage.putTableType(entry);
    await log({ kind: 'table_type', locationId: doc?.id, by: u.id, data: { action: admin ? 'add' : 'request', label: TT.typeLabel(entry) } });
    if (!admin) {
      const m = tableTypeRequestMailText({ label: TT.typeLabel(entry), location: doc!.name, note: entry.note }, u, `${cfg.publicUrl}/#/admin`);
      for (const to of admins) {
        try {
          await mailer({ to, replyTo: u.email, ...m });
        } catch (e) {
          console.error('play: mail failed', e);
        }
      }
    }
    return c.json(await tableTypesRes(u));
  });

  // An admin approves or rejects (with a reason) a request.
  app.post('/api/admin/table-types/:id', async (c) => {
    const admin = await needAdmin(c);
    const b = await body<{ decision?: unknown; reason?: unknown }>(c);
    if (b.decision !== 'approve' && b.decision !== 'reject') fail('err_bad_request');
    const reason = O.officialText(b.reason);
    const x = (await storage.listTableTypes()).find((y) => y.id === c.req.param('id')) ?? fail('err_not_found', 404);
    if (x.status !== 'pending') fail('err_official_state');
    if (b.decision === 'reject' && !reason) fail('err_reason_required');
    const next: TableType = { ...x, status: b.decision === 'approve' ? 'approved' : 'rejected', decidedAt: now(), decidedBy: admin.id, ...(reason ? { reason } : {}) };
    await storage.putTableType(next);
    await log({ kind: 'table_type', locationId: x.locationId, by: admin.id, data: { action: b.decision, label: TT.typeLabel(x), ...(reason ? { reason } : {}) } });
    return c.json(await tableTypesRes(admin));
  });

  // Out of the catalog (the tables that have it keep their label). The built-in ones stay.
  app.delete('/api/admin/table-types/:id', async (c) => {
    const admin = await needAdmin(c);
    const id = c.req.param('id');
    if (TT.isBuiltin(id)) fail('err_bad_request');
    await storage.deleteTableType(id);
    await log({ kind: 'table_type', by: admin.id, data: { action: 'remove', id } });
    return c.json(await tableTypesRes(admin));
  });
}
