// Notifications on the users' devices: who gets what, and what is due by the clock.
import * as L from '../../../shared/logic';
import { onlyBall, sportOf } from '../../../shared/location/tableInfo';
import type { Id, PushDevice, User } from '../../../shared/types';
import type { MailLang } from '../../mail';
import { fetchTransport, PUSH_TEXTS, type PushMessage, pushRequest, vapidKeys } from '../../push';
import type { base } from './base';

/** How often the clock's notices are looked for, at most. */
const EVERY = 10_000;

export function push(ctx: ReturnType<typeof base>) {
  const { cfg, storage, now, timeZone, liveLocations, update } = ctx;
  const keys = vapidKeys(cfg.secret);
  const transport = cfg.push ?? fetchTransport;

  const langOf = (u: User): MailLang => ((u.lang ?? '') in PUSH_TEXTS ? (u.lang as MailLang) : 'hu');

  /** One of the texts, in the user's language. */
  function pushText(u: User, kind: keyof (typeof PUSH_TEXTS)['hu'], p: { table?: string; at?: number } = {}): { title: string; body: string } {
    const l = langOf(u);
    const time = p.at === undefined ? '' : new Intl.DateTimeFormat(l === 'en' ? 'en-GB' : l, { timeZone, hour: '2-digit', minute: '2-digit' }).format(p.at);
    const [title, body] = PUSH_TEXTS[l][kind].map((s) => s.replaceAll('{time}', time).replaceAll('{table}', p.table ?? ''));
    return { title, body };
  }

  async function sendTo(u: User, d: PushDevice, m: PushMessage, ttl: number) {
    try {
      const status = await transport(pushRequest(d, m, ttl, cfg.publicUrl, keys, now()));
      // Gone: the browser took its permission back, or was removed.
      if (status === 404 || status === 410)
        await storage.updateUser(u.id, (x) => ({ ...x, pushDevices: x.pushDevices?.filter((y) => y.endpoint !== d.endpoint) }));
      else if (status >= 400) console.error(`play: push refused (${status}) by ${new URL(d.endpoint).hostname}`);
    } catch (e) {
      console.error('play: push failed', e instanceof Error ? e.message : e);
    }
  }

  /**
   * To every device of these users. Never fails, and nobody waits for it: a push service that
   * does not answer must not hold up the bar. A device signed up before a password change or a
   * ban gets nothing (it is logged out too).
   */
  async function pushTo(userIds: Iterable<Id>, message: (u: User) => PushMessage, ttl: number) {
    try {
      for (const id of new Set(userIds)) {
        const u = await storage.getUser(id);
        if (!u || u.status === 'banned') continue;
        const devices = (u.pushDevices ?? []).filter((d) => d.session === u.sessionVersion);
        await Promise.all(devices.map((d) => sendTo(u, d, message(u), ttl)));
      }
    } catch (e) {
      console.error('play: push', e);
    }
  }

  let checkAt = 0;
  let running = false;

  /**
   * What the clock brings: a table offered to the next in the queue, a booking about to end.
   * Looked for at the requests and by the server's timer (server/main.ts); marked in the
   * location's document first, so two servers do not both send it. `changed`: somebody just did
   * something, so it may be due right now.
   */
  async function pushDue(changed = false) {
    if (running || (!changed && now() < checkAt)) return;
    running = true;
    checkAt = now() + EVERY;
    try {
      for (const d of await liveLocations()) {
        if (!L.noticesDue(d, now())) continue;
        const { result } = await update(d.id, (x) => L.takeNotices(x, now()));
        for (const n of result)
          void pushTo(
            [n.userId],
            (u) => ({ ...pushText(u, n.kind === 'ending' && !onlyBall(sportOf(n.table)) ? 'ending_gear' : n.kind, { table: n.table.name, at: n.until }), url: `/?t=${encodeURIComponent(n.table.qrToken)}`, tag: `table-${n.table.id}` }),
            (n.until - now()) / 1000,
          );
      }
    } catch (e) {
      console.error('play: notices', e);
    } finally {
      running = false;
    }
  }

  return { pushKey: keys.publicKey, pushText, pushTo, pushDue, sendTo };
}
