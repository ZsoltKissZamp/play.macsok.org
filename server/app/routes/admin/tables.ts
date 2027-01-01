// A location's tables and its log.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { EventView } from '../../../../shared/api';
import { fail } from '../../../../shared/errors';
import * as L from '../../../../shared/logic';
import * as O from '../../../../shared/location/official';
import { applyTableInfo, parseTableInfo, sportOf } from '../../../../shared/location/tableInfo';
import { newKey } from '../../../auth';
import { body, isStr } from '../../config';
import type { Ctx } from '../../context';

export function adminTablesRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, loadDoc, needLocalAdmin, names, adminChange, checkModel } = ctx;

  app.post('/api/admin/locations/:id/tables', async (c) => {
    const b = await body<Record<string, unknown> & { name?: string }>(c);
    if (!isStr(b.name, 1, 60)) fail('err_bad_name');
    const info = parseTableInfo(b, await storage.listSports());
    const own = await storage.listTableTypes();
    return adminChange(c, (d) => {
      O.checkTableRoom(d);
      checkModel(info, own, info.sport ?? 'foosball');
      const t = { id: randomUUID(), name: b.name!.trim(), qrToken: newKey(9), active: true };
      applyTableInfo(t, info);
      d.tables.push(t);
    });
  });

  app.patch('/api/admin/locations/:id/tables/:tid', async (c) => {
    const b = await body<Record<string, unknown> & { name?: string; active?: boolean }>(c);
    if (b.name !== undefined && !isStr(b.name, 1, 60)) fail('err_bad_name');
    const info = parseTableInfo(b, await storage.listSports());
    const own = await storage.listTableTypes();
    return adminChange(c, (d) => {
      const t = L.tableOf(d, c.req.param('tid'));
      checkModel(info, own, info.sport ?? sportOf(t), t.model);
      if (b.name !== undefined) t.name = b.name.trim();
      // Back again after a while: whoever still waits for it gets their whole turn.
      if (b.active === true && !t.active) t.unlockedAt = now();
      if (typeof b.active === 'boolean') t.active = b.active;
      applyTableInfo(t, info);
    });
  });

  // A new QR token: the old sticker stops working (e.g. it was copied and misused).
  app.post('/api/admin/locations/:id/tables/:tid/qr', async (c) =>
    adminChange(c, (d) => {
      Object.assign(L.tableOf(d, c.req.param('tid')), { qrToken: newKey(9), qrAt: now() });
    }),
  );

  app.get('/api/admin/locations/:id/events', async (c) => {
    const doc = await loadDoc(c.req.param('id'), true);
    await needLocalAdmin(c, doc);
    const q = c.req.query();
    const num = (s?: string) => (s && Number.isFinite(Number(s)) ? Number(s) : undefined);
    const events = await storage.events({
      locationId: doc.id,
      tableId: q.tableId || undefined,
      from: num(q.from),
      to: num(q.to),
      limit: Math.min(num(q.limit) ?? 300, 1000),
    });
    const n = await names(events.flatMap((e) => [e.userId, e.by]));
    const out: EventView[] = events.map((e) => ({
      ...e,
      userName: e.userId ? n.get(e.userId) : undefined,
      byName: e.by ? n.get(e.by) : undefined,
      tableName: doc.tables.find((t) => t.id === e.tableId)?.name,
    }));
    return c.json(out);
  });
}
