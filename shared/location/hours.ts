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
  /** Days unlike the others; they go before the days of the week. */
  exceptions?: HoursException[];
}

/** From a day to another (both included), in the location's time zone: "2026-12-24". */
export interface HoursException {
  from: string;
  to: string;
  /** null: closed. */
  hours: DayHours | null;
  /** Why: "Christmas". */
  note?: string;
}
export const MAX_HOURS_EXCEPTIONS = 40;
export const MAX_HOURS_NOTE = 80;

/** The location's time zone, if it has one. Those from before it had its own: the opening hours tell it. */
export const zoneOf = (doc: { tz?: string; hours?: OpeningHours }): string | null => doc.hours?.tz ?? doc.tz ?? null;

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
export function wallOf(at: number, tz: string): number {
  const p: Record<string, number> = {};
  for (const x of formatOf(tz).formatToParts(at)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/** The moment the clock there shows this. In the hour skipped in spring: an hour later. */
export function atWall(wall: number, tz: string): number {
  const off = (at: number) => wallOf(at, tz) - Math.floor(at / MIN) * MIN;
  const first = wall - off(wall);
  const second = wall - off(first);
  return off(second) === wall - second ? second : Math.max(first, second);
}

/** The day of the week there: 0 is Monday. */
export const weekdayAt = (at: number, tz: string) => (new Date(wallOf(at, tz)).getUTCDay() + 6) % 7;

/** The day there: "2026-12-24". */
export const dateAt = (at: number, tz: string) => isoDay(wallOf(at, tz));
const isoDay = (wall: number) => new Date(wall).toISOString().slice(0, 10);

/** When the month began there. */
export function monthStart(at: number, tz: string): number {
  const d = new Date(wallOf(at, tz));
  return atWall(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), tz);
}

/** The exception for a day, if any; of more than one, the one that starts later (a day within a longer holiday). */
export function exceptionOn(h: OpeningHours, day: string): HoursException | undefined {
  return (h.exceptions ?? []).filter((x) => x.from <= day && day <= x.to).sort((a, b) => b.from.localeCompare(a.from))[0];
}

/** Goes through a stretch of time by the hours of the clock there: the day of the week (0 is Monday), the hour, how long. */
export function eachHour(from: number, to: number, tz: string, fn: (day: number, hour: number, ms: number) => void): void {
  for (let at = from; at < to; ) {
    const wall = new Date(wallOf(at, tz));
    const end = Math.min(to, (Math.floor(at / MIN) + 60 - wall.getUTCMinutes()) * MIN);
    fn((wall.getUTCDay() + 6) % 7, wall.getUTCHours(), end - at);
    at = end;
  }
}

/** When it opens and closes around a moment, in order; what touches or overlaps is one span. */
function spans(h: OpeningHours, now: number): Array<[number, number]> {
  const today = Math.floor(wallOf(now, h.tz) / (DAY_MIN * MIN)) * DAY_MIN * MIN;
  const out: Array<[number, number]> = [];
  for (let i = -8; i <= 8; i++) {
    const day = today + i * DAY_MIN * MIN;
    const other = exceptionOn(h, isoDay(day));
    const x = other ? other.hours : h.days[(new Date(day).getUTCDay() + 6) % 7];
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

const isMinute = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < DAY_MIN;
const isDayHours = (x: unknown): x is DayHours => !!x && typeof x === 'object' && isMinute((x as DayHours).open) && isMinute((x as DayHours).close);
const isDate = (x: unknown): x is string => typeof x === 'string' && /^20\d\d-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) && isoDay(Date.parse(x)) === x;

/** The exceptions sent, checked, in order, without those already over (`today`: the day there); null when something is wrong. */
export function parseExceptions(x: unknown, today: string): HoursException[] | null {
  if (!Array.isArray(x) || x.length > MAX_HOURS_EXCEPTIONS) return null;
  const out: HoursException[] = [];
  for (const e of x as Array<Partial<HoursException> | null>) {
    if (!e || !isDate(e.from) || !isDate(e.to) || e.to < e.from) return null;
    if (e.hours !== null && !isDayHours(e.hours)) return null;
    if (e.note !== undefined && (typeof e.note !== 'string' || e.note.trim().length > MAX_HOURS_NOTE)) return null;
    const note = e.note?.trim();
    if (e.to >= today) out.push({ from: e.from, to: e.to, hours: e.hours && { open: e.hours.open, close: e.hours.close }, ...(note ? { note } : {}) });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** A time zone known here ("Europe/Budapest"). */
export function isZone(x: unknown): x is string {
  if (typeof x !== 'string' || !x || x.length > 64) return false;
  try {
    formatOf(x);
    return true;
  } catch {
    return false;
  }
}

/** What was sent, checked; null when it is not opening hours (or there is no open day). */
export function parseHours(x: unknown): OpeningHours | null {
  const h = x as Partial<OpeningHours> | null;
  if (!h || typeof h !== 'object' || !Array.isArray(h.days) || h.days.length !== 7 || typeof h.auto !== 'boolean') return null;
  if (!isZone(h.tz)) return null;
  const days: OpeningHours['days'] = [];
  for (const d of h.days) {
    if (d === null) days.push(null);
    else if (isDayHours(d)) days.push({ open: d.open, close: d.close });
    else return null;
  }
  return days.some(Boolean) ? { days, tz: h.tz, auto: h.auto } : null;
}

export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
