// What comes round by itself: reminders, and deleting what is past its time. The server's timer does
// it every hour while it runs; GET /api/cron does it when called.
import * as C from '../../../shared/games/cup';
import * as E from '../../../shared/events';
import * as G from '../../../shared/games/games';
import { LOG_RETENTION_DAYS } from '../../../shared/account/legal';
import { DELETED_NAME } from '../../../shared/account/privacy';
import { groupProblems, type Problem } from '../../../shared/problems';
import { problemsMailText } from '../../mail';
import { DAY, MIN } from '../config';
import type { base } from './base';
import { leftPictures } from './leftPictures';
import type { deletion } from './deletion';
import type { events } from './events';
import type { locations } from './locations';

type Base = ReturnType<typeof base>;

export function chores(ctx: Base & ReturnType<typeof events> & ReturnType<typeof locations> & ReturnType<typeof deletion>) {
  const { storage, failed, admins, mailQuietly, timeZone, now, log, eventLine, mailEvent, ids, dropFeedback, liveLocations, takeTables, syncHold, finishDeletions } = ctx;

  const { dropLeftPictures } = leftPictures(ctx);

  /** An event and the hold on its tables are written one after the other: puts right what stopped in between. */
  async function fixHolds() {
    const docs = await liveLocations();
    const events = await storage.listPlayEvents();
    for (const doc of docs)
      for (const id of E.wrongHolds(doc, events.filter((ev) => ev.locationId === doc.id), now())) {
        const ev = await storage.getPlayEvent(id); // as it is by now
        if (!ev) continue;
        try {
          await takeTables(ev);
          await syncHold(ev); // and ends what runs into it
          await log({ kind: 'event_change', locationId: doc.id, by: 'system', data: { eventId: ev.id, name: ev.name, change: 'holds' } });
        } catch (e) {
          // Another event has the tables: the organizers have to decide.
          console.error(`play: the tables of event ${ev.id}`, e);
        }
      }
  }

  /** What failed since the last such mail, to the admins: at most once a day, and only if there was something. */
  async function mailProblems() {
    const t = now();
    const [last] = await storage.events({ kinds: ['problem_mail'], limit: 1 });
    if (last && last.at > t - DAY) return;
    // Up to now, without this very moment: the next mail starts with it.
    const kept = await storage.events({ kinds: ['problem'], from: last?.at, to: t, limit: 5000 });
    if (!kept.length) return;
    const groups = groupProblems(kept.map((e) => ({ ...(e.data as unknown as Problem), time: e.at })));
    const mail = problemsMailText(groups, timeZone);
    const went = await Promise.all([...admins].map((to) => mailQuietly({ to, ...mail })));
    // None went: with the next round again.
    if (went.some(Boolean)) await log({ kind: 'problem_mail', at: t, by: 'system', data: { count: kept.length } });
  }

  /** Safe to call as often as wanted, by two servers too: every event is reminded once. */
  async function doChores() {
    const t = now();
    // First, and by itself: a round that fails further down is told about too.
    await mailProblems().catch((e) => failed('the mail about the problems', e));
    // Before the reminders: they are not for somebody who left.
    await finishDeletions();
    let reminded = 0;
    for (const old of await storage.listPlayEvents({ startsFrom: t, startsBefore: t + 2 * DAY })) {
      if (!E.reminderDue(old, t)) continue;
      const r = await storage.updatePlayEvent(old.id, (ev, logWith) => {
        if (!E.reminderDue(ev, t)) return false;
        ev.remindedAt = t;
        logWith(eventLine('event_remind', ev, 'system'));
        return true;
      });
      if (!r?.result) continue;
      await mailEvent('reminder', r.ev, ids(r.ev.participants.filter((p) => p.status === 'registered')));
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
    await dropLeftPictures();
    await fixHolds();
    return { reminded, purged, locals };
  }

  /** 0: at the first look after the start, as the server may have been stopped for long. */
  let choresAt = 0;

  /** The hourly round, asked by the timer more often than that. */
  async function choresDue() {
    const t = now();
    if (t < choresAt) return;
    choresAt = t + 60 * MIN; // at once: no second round meanwhile, and after an error in an hour
    try {
      await doChores();
    } catch (e) {
      failed('hourly round', e);
    }
  }

  return { doChores, choresDue };
}
