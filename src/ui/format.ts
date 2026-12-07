import type { Key } from '../i18n';
import type { T } from '../i18n';

export const fmtTime = (t: T, ms: number) => new Date(ms).toLocaleTimeString(t.locale, { hour: '2-digit', minute: '2-digit' });

export function fmtDateTime(t: T, ms: number) {
  return new Date(ms).toLocaleString(t.locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** 12:34 or 1:02:03 */
export function fmtLeft(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

export function fmtLength(t: T, minutes: number) {
  if (minutes === 60) return t('hour');
  if (minutes === 90) return t('hour_half');
  if (minutes === 120) return t('hours_2');
  return t('min', { n: minutes });
}

export const stateKey = (s: string) => `state_${s}` as Key;
export const lockKey = (r: string) => `lock_${r}` as Key;
