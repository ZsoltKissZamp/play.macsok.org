// A location's opening hours (optional): one span for each day of the week, in the location's own
// time zone. Shown to everyone; with `auto` the bar opens and closes by them (PLAN.md 20.).
export interface DayHours {
  /** Minutes from midnight. Closing not later than opening is on the next day (18:00–02:00). */
  open: number;
  close: number;
}

export interface OpeningHours {
  /** Monday first; null: closed that day. */
  days: Array<DayHours | null>;
  /** IANA name, of whoever set it: "Europe/Budapest". */
  tz: string;
  /** The bar opens and closes by itself. */
  auto: boolean;
}

const MIN = 60_000;
const DAY_MIN = 24 * 60;

const formats = new Map<string, Intl.DateTimeFormat>();
function formatOf(tz: string) {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    formats.set(tz, f);
  }
  return f;
}

/** The wall clock there, as if it were UTC (ms, to the minute). */
function wallOf(at: number, tz: string): number {
  const p: Record<string, number> = {};
  for (const x of formatOf(tz).formatToParts(at)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/** The moment the clock there shows this. In the hour skipped in spring: an hour later. */
function atWall(wall: number, tz: string): number {
  const off = (at: number) => wallOf(at, tz) - Math.floor(at / MIN) * MIN;
  const first = wall - off(wall);
  const second = wall - off(first);
  return off(second) === wall - second ? second : Math.max(first, second);
}

/** The day of the week there: 0 is Monday. */
export const weekdayAt = (at: number, tz: string) => (new Date(wallOf(at, tz)).getUTCDay() + 6) % 7;

/** When it opens and closes around a moment, in order; what touches or overlaps is one span. */
function spans(h: OpeningHours, now: number): Array<[number, number]> {
  const today = Math.floor(wallOf(now, h.tz) / (DAY_MIN * MIN)) * DAY_MIN * MIN;
  const out: Array<[number, number]> = [];
  for (let i = -8; i <= 8; i++) {
    const day = today + i * DAY_MIN * MIN;
    const x = h.days[(new Date(day).getUTCDay() + 6) % 7];
    if (!x) continue;
    const from = atWall(day + x.open * MIN, h.tz);
    const to = atWall(day + (x.close <= x.open ? x.close + DAY_MIN : x.close) * MIN, h.tz);
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export interface HoursChange {
  open: boolean;
  at: number;
}
const changes = (h: OpeningHours, now: number): HoursChange[] =>
  spans(h, now)
    .flatMap(([from, to]) => [
      { open: true, at: from },
      { open: false, at: to },
    ])
    // Open all week long: the ends of the days looked at are no closing.
    .filter((x) => Math.abs(x.at - now) < 7.5 * DAY_MIN * MIN);

/** The last opening or closing until now, and the next one. */
export function hoursAround(h: OpeningHours, now: number): { last?: HoursChange; next?: HoursChange } {
  const all = changes(h, now);
  return { last: all.filter((x) => x.at <= now).at(-1), next: all.find((x) => x.at > now) };
}

/** What was sent, checked; null when it is not opening hours (or there is no open day). */
export function parseHours(x: unknown): OpeningHours | null {
  const h = x as Partial<OpeningHours> | null;
  if (!h || typeof h !== 'object' || !Array.isArray(h.days) || h.days.length !== 7 || typeof h.auto !== 'boolean') return null;
  if (typeof h.tz !== 'string' || h.tz.length > 64) return null;
  try {
    formatOf(h.tz);
  } catch {
    return null;
  }
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < DAY_MIN;
  const days: OpeningHours['days'] = [];
  for (const d of h.days) {
    if (d === null) days.push(null);
    else if (d && ok(d.open) && ok(d.close)) days.push({ open: d.open, close: d.close });
    else return null;
  }
  return days.some(Boolean) ? { days, tz: h.tz, auto: h.auto } : null;
}

export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
