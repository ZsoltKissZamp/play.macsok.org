// Locations as visitors see them, and who plans to come.
import type { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { fail } from '../../../../shared/errors';
import * as G from '../../../../shared/games/games';
import * as L from '../../../../shared/logic';
import { findLocation } from '../../../../shared/location/slug';
import { INTENT_MINUTES, type IntentMinutes } from '../../../../shared/types';
import { body } from '../../config';
import type { Ctx } from '../../context';

export function locationsRoutes(app: Hono, ctx: Ctx) {
  const { storage, now, actionLimit, limit, log, currentUser, needUser, canSee, liveLocations, loadDoc, update } = ctx;

  // Who is coming is for registered players only: visitors see neither the names nor the count.
  app.get('/api/locations', async (c) => {
    const t = now();
    const u = await currentUser(c);
    const docs = await liveLocations();
    return c.json(
      docs
        .filter((d) => canSee(u, d))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => L.locationSummary(d, t, !!u))
        .map((s) => (u ? s : { ...s, intents: 0 })),
    );
  });

  /** The location behind what is in an address: its name (or a former one), or its id. */
  app.get('/api/where/:key', async (c) => {
    const u = await currentUser(c);
    const doc = findLocation(await storage.listLocations(), c.req.param('key'));
    if (!doc || !canSee(u, doc)) return fail('err_not_found', 404);
    return c.json({ id: doc.id, slug: doc.slug ?? doc.id });
  });

  app.get('/api/locations/:id', async (c) => {
    const doc = await loadDoc(c.req.param('id'));
    const u = await currentUser(c);
    if (!canSee(u, doc)) fail('err_not_found', 404);
    const view = L.locationView(doc, now(), u?.id ?? null);
    if (!u) view.intents = [];
    return c.json({ location: view, serverNow: now() });
  });

  app.post('/api/locations/:id/intents', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const b = await body<{ at?: number; minutes?: number }>(c);
    if (!INTENT_MINUTES.includes(b.minutes as IntentMinutes)) fail('err_bad_request');
    const id = c.req.param('id');
    if (!canSee(u, await loadDoc(id))) fail('err_not_found', 404);
    const t = now();
    const { doc, result } = await update(id, (d) => L.addIntent(d, u, Number(b.at), b.minutes as IntentMinutes, t, randomUUID()));
    // One plan at a time: drop the user's plans elsewhere.
    for (const other of await liveLocations())
      if (other.id !== id && other.intents.some((i) => i.userId === u.id))
        await update(other.id, (d) => void (d.intents = d.intents.filter((i) => i.userId !== u.id)));
    await log({ kind: 'intent', locationId: id, userId: u.id, by: u.id, data: { at: result.at, minutes: result.minutes } });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  // PLAN.md 16.1: others say they would join a plan; nothing is held by it.
  app.post('/api/locations/:id/intents/:intentId/join', async (c) => {
    const u = await needUser(c);
    limit(actionLimit(u.id));
    const id = c.req.param('id');
    if (!canSee(u, await loadDoc(id))) fail('err_not_found', 404);
    const { doc } = await update(id, (d) => G.joinIntent(d, u, c.req.param('intentId'), now()));
    await log({ kind: 'intent_join', locationId: id, userId: u.id, by: u.id });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId/join', async (c) => {
    const u = await needUser(c);
    const { doc, result } = await update(c.req.param('id'), (d) => G.leaveIntent(d, u.id, c.req.param('intentId')));
    if (result) await log({ kind: 'intent_leave', locationId: doc.id, userId: u.id, by: u.id });
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });

  app.delete('/api/locations/:id/intents/:intentId', async (c) => {
    const u = await needUser(c);
    const { doc } = await update(c.req.param('id'), (d) => L.removeIntent(d, u.id, c.req.param('intentId')));
    return c.json({ location: L.locationView(doc, now(), u.id), serverNow: now() });
  });
}
