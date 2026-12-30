// What is going on with the user now, the most urgent first: the strip under the header
// (StatusStrip.tsx) shows the first one on every page.
import type { MeRes } from '../../shared/api';
import type { Sport } from '../../shared/types';

/** So close to its end a booking says how much is left. */
export const ENDING_MS = 5 * 60_000;

export type StatusItem = {
  key: string;
  /** Its page; the ball to bring back has none. */
  to?: string;
  locationName: string;
} & (
  | { kind: 'offer'; tableName: string; until?: number }
  | { kind: 'ball'; tableName: string; sport: Sport }
  | { kind: 'ending' | 'running'; tableName: string; endsAt: number; tz: string | null }
  | { kind: 'match'; name: string; tableName: string | null; opponent: string }
  | { kind: 'pending'; tableName: string }
  | { kind: 'queue'; tableName: string; position: number }
  | { kind: 'tournament'; name: string }
);

const ORDER: Array<StatusItem['kind']> = ['offer', 'ball', 'ending', 'match', 'pending', 'running', 'queue', 'tournament'];

const tablePath = (qrToken: string) => `/t/${encodeURIComponent(qrToken)}`;

/** `me` may be a little old: what is over by now is left out. */
export function statusItems(me: MeRes | null, now: number): StatusItem[] {
  const items: StatusItem[] = [];
  const act = me?.activity;
  if (act?.queue) {
    const { qrToken, offered, offerUntil: until, position, tableName, locationName } = act.queue;
    const at = { key: `queue ${qrToken}`, to: tablePath(qrToken), tableName, locationName };
    if (!offered) items.push({ kind: 'queue', position, ...at });
    else if (until === undefined || until > now) items.push({ kind: 'offer', ...(until === undefined ? {} : { until }), ...at });
  }
  if (act?.ballDue) items.push({ kind: 'ball', key: 'ball', ...act.ballDue });
  for (const x of me?.myNow ?? []) {
    if (x.kind === 'tournament') {
      const at = { key: `tournament ${x.tournamentId}`, to: `/e/${x.eventId}/t/${x.tournamentId}`, locationName: x.locationName, name: x.name };
      items.push(x.match ? { kind: 'match', ...at, ...x.match } : { kind: 'tournament', ...at });
      continue;
    }
    const at = { key: `table ${x.qrToken}`, to: tablePath(x.qrToken), tableName: x.tableName, locationName: x.locationName };
    if (x.pending) items.push({ kind: 'pending', ...at });
    else if (x.endsAt > now) items.push({ kind: x.endsAt - now < ENDING_MS ? 'ending' : 'running', endsAt: x.endsAt, tz: x.tz, ...at });
  }
  return items.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

const OFTEN_MS = 10_000;
const SELDOM_MS = 60_000;

/** How soon to look at "me" again: often while somebody else's step (the bar's, the one playing) changes it. */
export function meDelay(me: MeRes | null, now: number): number {
  const act = me?.activity;
  const waits = !!act?.queue || !!act?.ballDue || !!act?.booking?.pending || (!!act?.booking && act.booking.endsAt - now < SELDOM_MS);
  return waits ? OFTEN_MS : SELDOM_MS;
}
