// What a scheduled call does: reminders, and deleting what is past its time.
import type { Hono } from 'hono';
import * as C from '../../../shared/games/cup';
import { fail } from '../../../shared/errors';
import * as E from '../../../shared/events';
import * as G from '../../../shared/games/games';
import { LOG_RETENTION_DAYS } from '../../../shared/account/legal';
import { DELETED_NAME } from '../../../shared/account/privacy';
import { DAY } from '../config';
import type { Ctx } from '../context';

export function cronRoutes(app: Hono, ctx: Ctx) {
  const { cfg, storage, now, log, mailEvent, ids, dropFeedback } = ctx;

  // Called by a scheduled task (Plesk: "Fetch a URL") with the CRON_SECRET: reminders a day
  // before. Safe to call as often as wanted: every event is reminded once.
  app.get('/api/cron', async (c) => {
    if (!cfg.cronSecret || c.req.query('key') !== cfg.cronSecret) return fail('err_not_found', 404);
    const t = now();
    let reminded = 0;
    for (const old of await storage.listPlayEvents({ startsFrom: t, startsBefore: t + 2 * DAY })) {
      if (!E.reminderDue(old, t)) continue;
      const r = await storage.updatePlayEvent(old.id, (ev) => {
        if (!E.reminderDue(ev, t)) return false;
        ev.remindedAt = t;
        return true;
      });
      if (!r?.result) continue;
      await mailEvent('reminder', r.ev, ids(r.ev.participants.filter((p) => p.status === 'registered')));
      await log({ kind: 'event_remind', locationId: r.ev.locationId, by: 'system', data: { eventId: r.ev.id, name: r.ev.name } });
      reminded++;
    }
    // The log is kept for the retention period (the privacy notice says so), then it goes.
    const keepFrom = t - LOG_RETENTION_DAYS * DAY;
    // The photos sent with the fault reports go first: the log is what knows about them.
    for (const e of await storage.events({ kinds: ['report'], to: keepFrom, limit: 100_000 }))
      if (typeof e.data?.imageId === 'string') await storage.deleteImage(e.data.imageId);
    const purged = await storage.purgeLog(keepFrom);
    // The local players' nicknames go after LOCAL_NAME_DAYS (the privacy notice).
    let locals = await storage.clearLocalNames(t - G.LOCAL_NAME_DAYS * DAY);
    for (const old of await storage.listPlayEvents({ startsFrom: t - (G.LOCAL_NAME_DAYS + 60) * DAY, startsBefore: t - G.LOCAL_NAME_DAYS * DAY }))
      if (C.clearCupLocals(structuredClone(old), DELETED_NAME)) {
        await storage.updatePlayEvent(old.id, (ev) => void C.clearCupLocals(ev, DELETED_NAME));
        locals++;
      }
    // Feedback goes after the same time.
    for (const f of await storage.listFeedback({ limit: 100_000 })) if (f.createdAt < t - LOG_RETENTION_DAYS * DAY) await dropFeedback(f);
    return c.json({ ok: true, reminded, purged, locals });
  });
}
