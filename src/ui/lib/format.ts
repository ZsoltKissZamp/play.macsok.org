import type { Key } from '../../i18n';
import type { T } from '../../i18n';

export const fmtTime = (t: T, ms: number) => new Date(ms).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });

export function fmtDateTime(t: T, ms: number) {
  return new Date(ms).toLocaleString(t.locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** "Monday, 28 December" as said there; with the year, if it is not this one. */
export const fmtDay = (t: T, ms: number) => new Date(ms).toLocaleDateString(t.locale, { weekday: 'long', month: 'long', day: 'numeric', ...otherYear(ms) });
/** "28 Dec", with the year if it is not this one. */
export const fmtDayShort = (t: T, ms: number) => new Date(ms).toLocaleDateString(t.locale, { month: 'short', day: 'numeric', ...otherYear(ms) });
const otherYear = (ms: number) => (new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const });

const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** For <input type="date">: the day here ("2026-12-24"), not in London. */
export const toDay = (ms: number) => day(new Date(ms));

/** When a day begins here, or the one `plus` days later: some days have 23 or 25 hours. */
export function dayStart(iso: string, plus = 0) {
  const d = new Date(`${iso}T00:00`);
  d.setDate(d.getDate() + plus);
  return d.getTime();
}

/** For <input type="datetime-local">: local time, minutes. */
export function toInput(ms: number) {
  const d = new Date(ms);
  return `${day(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const fromInput = (s: string) => (s ? new Date(s).getTime() : NaN);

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
