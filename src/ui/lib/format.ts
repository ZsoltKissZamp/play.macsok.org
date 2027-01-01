// Times, days and lengths as words. A time at a location is told as the clock there shows it, whatever the phone's is.
import { atWall, clock, type DayHours, wallOf } from '../../../shared/location/hours';
import { getMe } from '../../api';
import type { Key, T } from '../../i18n';

/** Whose clock a time is told by: a location's zone (null: it has none of its own, the server's default), or this device's. */
export type Zone = string | null;
/** For what belongs to no location. */
export const HERE = 'here';

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const zoneName = (tz: Zone): string => (tz === HERE ? deviceZone() : (tz ?? getMe()?.timeZone ?? deviceZone()));

const MIN = 60_000;
/** The clock there shows something else than this device's: then its zone is told too. */
export const otherClock = (tz: Zone, ms: number) => tz !== HERE && Number.isFinite(ms) && wallOf(ms, zoneName(tz)) !== wallOf(ms, deviceZone());

const HOUR_MIN = { hour: '2-digit', minute: '2-digit' } as const;
const DAY = { month: 'short', day: 'numeric' } as const;
/** `label` false: in a span, where the end tells the zone. */
const zoned = (tz: Zone, ms: number, label = true) => ({ timeZone: zoneName(tz), ...(label && otherClock(tz, ms) ? { timeZoneName: 'short' as const } : {}) });

export const fmtTime = (t: T, ms: number, tz: Zone, label = true) => new Date(ms).toLocaleTimeString(t.locale, { ...HOUR_MIN, ...zoned(tz, ms, label) });
export const fmtDateTime = (t: T, ms: number, tz: Zone, label = true) => new Date(ms).toLocaleString(t.locale, { ...DAY, ...HOUR_MIN, ...zoned(tz, ms, label) });
/** The clock on the wall there, with seconds. */
export const fmtClock = (t: T, ms: number, tz: Zone) => new Date(ms).toLocaleTimeString(t.locale, { timeZone: zoneName(tz) });

/** "Monday, 28 December" as said there; with the year, if it is not this one. */
export const fmtDay = (t: T, ms: number, tz: Zone) =>
  new Date(ms).toLocaleDateString(t.locale, { timeZone: zoneName(tz), weekday: 'long', month: 'long', day: 'numeric', ...otherYear(ms, tz) });
/** "28 Dec", with the year if it is not this one. */
export const fmtDayShort = (t: T, ms: number, tz: Zone) => new Date(ms).toLocaleDateString(t.locale, { timeZone: zoneName(tz), ...DAY, ...otherYear(ms, tz) });
const otherYear = (ms: number, tz: Zone) => (toDay(ms, tz).slice(0, 4) === toDay(Date.now(), tz).slice(0, 4) ? {} : { year: 'numeric' as const });

const pad = (n: number) => String(n).padStart(2, '0');

/** For <input type="datetime-local">: the clock there, in minutes. */
export const toInput = (ms: number, tz: Zone) => (Number.isFinite(ms) ? new Date(wallOf(ms, zoneName(tz))).toISOString().slice(0, 16) : '');
export const fromInput = (s: string, tz: Zone) => moment(Date.parse(`${s}Z`), tz);
/** The moment the clock there shows this; NaN for what is not a time (a field half filled in). */
const moment = (wall: number, tz: Zone) => (Number.isFinite(wall) ? atWall(wall, zoneName(tz)) : NaN);

/** For <input type="date">: the day there ("2026-12-24"), not in London. */
export const toDay = (ms: number, tz: Zone) => toInput(ms, tz).slice(0, 10);

/** When a day begins there, or the one `plus` days later: some days have 23 or 25 hours. */
export const dayStart = (iso: string, tz: Zone, plus = 0) => moment(Date.parse(iso) + plus * 24 * 60 * MIN, tz);

/** 12:34 or 1:02:03 */
export function fmtLeft(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export function fmtLength(t: T, minutes: number) {
  if (minutes === 60) return t('hour');
  if (minutes === 90) return t('hour_half');
  if (minutes === 120) return t('hours_2');
  return t('min', { n: minutes });
}

/** "1 hour 40 minutes" in the app's language, to the nearest five minutes. */
export function fmtDuration(t: T, minutes: number) {
  const all = Math.max(5, Math.round(minutes / 5) * 5);
  const unit = (value: number, name: 'hour' | 'minute') =>
    value ? new Intl.NumberFormat(t.locale, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value) : '';
  return [unit(Math.floor(all / 60), 'hour'), unit(all % 60, 'minute')].filter(Boolean).join(' ');
}

export const stateKey = (s: string) => `state_${s}` as Key;
export const lockKey = (r: string) => `lock_${r}` as Key;

/** "3.5 hours", from minutes. */
export const fmtHours = (t: T, minutes: number) =>
  t('st_hours_n', { n: (minutes / 60).toLocaleString(t.locale, { maximumFractionDigits: minutes < 600 ? 1 : 0 }) });

/** Monday is 0 (2024-01-01 was a Monday). */
export const dayName = (t: T, day: number, weekday: 'long' | 'short' = 'long') => new Date(Date.UTC(2024, 0, 1 + day)).toLocaleDateString(t.locale, { weekday, timeZone: 'UTC' });
/** "10:00–22:00", "0–24" or "closed". */
export const fmtDayHours = (t: T, d: DayHours | null) => (!d ? t('t_closed_title') : d.open === d.close ? '0–24' : `${clock(d.open)}–${clock(d.close)}`);

/** From <input type="time">: the minutes since midnight. */
export const toMinutes = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};
