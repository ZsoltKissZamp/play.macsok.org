// The days unlike the others: holidays, a day off, a longer evening. What visitors see, and the form.
import { useState } from 'react';
import { clock, dateAt, MAX_HOURS_EXCEPTIONS, MAX_HOURS_NOTE, type HoursException, type OpeningHours } from '../../../shared/location/hours';
import { serverNow } from '../../api';
import { useT, type T } from '../../i18n';
import { fmtDayHours, toMinutes } from '../lib/format';
import { useNow } from '../lib/hooks';
import { Button } from './controls';

/** The day of the week only where it is one day: in a range it says little. */
function fmtDay(t: T, day: string, single: boolean) {
  const otherYear = day.slice(0, 4) !== new Date(serverNow()).toISOString().slice(0, 4);
  return new Date(day).toLocaleDateString(t.locale, { timeZone: 'UTC', month: 'short', day: 'numeric', ...(single ? { weekday: 'short' } : {}), ...(otherYear ? { year: 'numeric' } : {}) });
}

export function ExceptionList({ hours }: { hours: OpeningHours }) {
  const t = useT();
  const today = dateAt(useNow(60_000), hours.tz);
  if (!hours.exceptions?.length) return null;
  return (
    <>
      <h3>{t('feat_hoursExceptions')}</h3>
      <dl className="facts hx-list">
        {hours.exceptions.map((x, i) => (
          <div key={i} className={x.from <= today && today <= x.to ? 'today' : ''}>
            <dt>
              {fmtDay(t, x.from, x.to === x.from)}
              {x.to !== x.from && ` – ${fmtDay(t, x.to, false)}`}
            </dt>
            <dd>
              {fmtDayHours(t, x.hours)}
              {x.note && <span className="muted"> · {x.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

interface Row {
  from: string;
  to: string;
  closed: boolean;
  open: string;
  close: string;
  note: string;
}

export function ExceptionsForm({ hours, busy, onSave }: { hours: OpeningHours; busy: boolean; onSave: (x: HoursException[]) => void }) {
  const t = useT();
  const today = dateAt(serverNow(), hours.tz);
  const [rows, setRows] = useState<Row[]>(() =>
    (hours.exceptions ?? []).map((x) => ({
      from: x.from,
      to: x.to,
      closed: !x.hours,
      open: clock(x.hours?.open ?? 600),
      close: clock(x.hours?.close ?? 1320),
      note: x.note ?? '',
    })),
  );
  const set = (i: number, x: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...x } : r)));
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(
          rows.map((r) => ({
            from: r.from,
            to: r.to,
            hours: r.closed ? null : { open: toMinutes(r.open), close: toMinutes(r.close) },
            ...(r.note.trim() ? { note: r.note.trim() } : {}),
          })),
        );
      }}
    >
      {rows.map((r, i) => (
        <div key={i} className="hx-row" role="group" aria-label={r.note || r.from || t('hx_add')}>
          <label>
            {t('hx_from')}
            {/* One day unless the last is moved further: it follows the first. */}
            <input autoComplete="off" name={`hxFrom${i}`} type="date" required min={r.from && r.from < today ? r.from : today} value={r.from} onChange={(e) => set(i, { from: e.target.value, ...(r.to < e.target.value || r.to === r.from ? { to: e.target.value } : {}) })} />
          </label>
          <label>
            {t('hx_to')}
            <input autoComplete="off" name={`hxTo${i}`} type="date" required min={r.from || today} value={r.to} onChange={(e) => set(i, { to: e.target.value })} />
          </label>
          <label>
            {t('hx_note')}
            <input autoComplete="off" name={`hxNote${i}`} value={r.note} maxLength={MAX_HOURS_NOTE} onChange={(e) => set(i, { note: e.target.value })} />
          </label>
          <div className="hx-hours">
            <label className="check">
              <input name={`hxClosed${i}`} type="checkbox" checked={r.closed} onChange={(e) => set(i, { closed: e.target.checked })} />
              {t('hx_closed')}
            </label>
            {!r.closed && (
              <span className="hours-times">
                <input autoComplete="off" name={`hxOpen${i}`} type="time" required aria-label={t('hours_from')} value={r.open} onChange={(e) => set(i, { open: e.target.value })} />
                –
                <input autoComplete="off" name={`hxClose${i}`} type="time" required aria-label={t('hours_to')} value={r.close} onChange={(e) => set(i, { close: e.target.value })} />
              </span>
            )}
            <Button type="button" kind="ghost" size="dense" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
              {t('admin_remove')}
            </Button>
          </div>
        </div>
      ))}
      {rows.length < MAX_HOURS_EXCEPTIONS && (
        <Button type="button" size="dense" className="self-start" onClick={() => setRows([...rows, { from: '', to: '', closed: true, open: '10:00', close: '22:00', note: '' }])}>
          {t('hx_add')}
        </Button>
      )}
      {(rows.length > 0 || !!hours.exceptions?.length) && (
        <Button kind="primary" className="self-start" disabled={busy}>
          {t('save')}
        </Button>
      )}
    </form>
  );
}
