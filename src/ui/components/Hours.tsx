// The opening hours of a location: what visitors see, and the form of its admins (PLAN.md 20.).
import { useState } from 'react';
import type { LocationView } from '../../../shared/api';
import { clock, weekdayAt, type DayHours, type OpeningHours } from '../../../shared/location/hours';
import { useT, type T } from '../../i18n';
import { otherClock, toDay } from '../lib/format';
import { useNow } from '../lib/hooks';
import { Card } from '.';
import { ExceptionList } from './HoursExceptions';
import { Button } from './controls';

/** Monday is 0 (2024-01-01 was a Monday). */
export const dayName = (t: T, day: number, weekday: 'long' | 'short' = 'long') => new Date(Date.UTC(2024, 0, 1 + day)).toLocaleDateString(t.locale, { weekday, timeZone: 'UTC' });
/** "10:00–22:00", "0–24" or "closed". */
export const fmtDayHours = (t: T, d: DayHours | null) => (!d ? t('t_closed_title') : d.open === d.close ? '0–24' : `${clock(d.open)}–${clock(d.close)}`);

/** "22:00", or with the day when it is not today. In the location's time. */
function fmtWhen(t: T, at: number, tz: string, now: number) {
  return new Date(at).toLocaleString(t.locale, {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    ...(otherClock(tz, at) ? { timeZoneName: 'short' } : {}),
    ...(toDay(at, tz) === toDay(now, tz) ? {} : { weekday: 'long' }),
  });
}

/** Whether the bar is open, and what comes next by the opening hours. */
export function BarAlert({ loc, bySwitch = false }: { loc: LocationView; bySwitch?: boolean }) {
  const t = useT();
  const now = useNow(60_000);
  const next = loc.hours?.next;
  // Beside the bar's own switch "open" is said already; when it closes is not.
  if (bySwitch && loc.barOpen && (!next || next.open)) return null;
  return (
    <div className={`alert ${loc.barOpen ? 'alert-ok' : 'alert-warn'}`}>
      {loc.barOpen ? t('bar_open') : t('bar_closed')}
      {/* Closed by hand during the hours (or open outside them): the next change says nothing new. */}
      {next && next.open !== loc.barOpen && ` · ${t(next.open ? 'hours_opens' : 'hours_closes', { time: fmtWhen(t, next.at, loc.hours!.tz, now) })}`}
    </div>
  );
}

export function HoursCard({ hours }: { hours: OpeningHours }) {
  const t = useT();
  const today = weekdayAt(useNow(60_000), hours.tz);
  return (
    <Card>
      <h2>{t('hours_title')}</h2>
      <dl className="facts hours">
        {hours.days.map((d, i) => (
          <div key={i} className={i === today ? 'today' : ''}>
            <dt>{dayName(t, i)}</dt>
            <dd>{fmtDayHours(t, d)}</dd>
          </div>
        ))}
      </dl>
      <ExceptionList hours={hours} />
      {hours.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone && <p className="muted small">{t('hours_tz', { tz: hours.tz })}</p>}
    </Card>
  );
}

export const toMinutes = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
};

interface Row {
  on: boolean;
  open: string;
  close: string;
}

export function HoursForm({ hours, busy, onSave }: { hours?: OpeningHours; busy: boolean; onSave: (h: OpeningHours | null) => void }) {
  const t = useT();
  const [use, setUse] = useState(!!hours);
  const [auto, setAuto] = useState(hours?.auto ?? true);
  const [rows, setRows] = useState<Row[]>(() =>
    Array.from({ length: 7 }, (_, i) => {
      const d = hours?.days[i];
      return { on: hours ? !!d : true, open: d ? clock(d.open) : '10:00', close: d ? clock(d.close) : '22:00' };
    }),
  );
  // The location's time zone stays as it was set; a new one gets the zone of whoever sets it.
  const tz = hours?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const set = (i: number, x: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r)));
  const first = rows.find((r) => r.on);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(use ? { tz, auto, days: rows.map((r) => (r.on ? { open: toMinutes(r.open), close: toMinutes(r.close) } : null)) } : null);
      }}
    >
      <label className="check">
        <input name="useHours" type="checkbox" checked={use} onChange={(e) => setUse(e.target.checked)} />
        {t('hours_use')}
      </label>
      {use && (
        <>
          <div className="hours-form">
            {rows.map((r, i) => {
              const name = dayName(t, i);
              return (
                <div key={i} className="hours-row">
                  <label className="check">
                    <input name={`day${i}`} type="checkbox" checked={r.on} onChange={(e) => set(i, { on: e.target.checked })} />
                    {name}
                  </label>
                  {r.on ? (
                    <span className="hours-times">
                      <input autoComplete="off" name={`open${i}`} type="time" required aria-label={`${name}: ${t('hours_from')}`} value={r.open} onChange={(e) => set(i, { open: e.target.value })} />
                      –
                      <input autoComplete="off" name={`close${i}`} type="time" required aria-label={`${name}: ${t('hours_to')}`} value={r.close} onChange={(e) => set(i, { close: e.target.value })} />
                    </span>
                  ) : (
                    <span className="muted">{t('t_closed_title')}</span>
                  )}
                </div>
              );
            })}
          </div>
          {first && (
            <Button type="button" size="dense" className="self-start" onClick={() => setRows(rows.map((r) => (r.on ? { ...r, open: first.open, close: first.close } : r)))}>
              {t('hours_same', { time: `${first.open}–${first.close}` })}
            </Button>
          )}
          <p className="muted small">
            {t('hours_hint')} {t('hours_tz', { tz })}
          </p>
          <label className="check">
            <input name="auto" type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            {t('hours_auto')}
          </label>
          {auto && <p className="muted small">{t('hours_auto_text')}</p>}
        </>
      )}
      <Button kind="primary" className="self-start" disabled={busy || (use && !first)}>
        {t('save')}
      </Button>
    </form>
  );
}
