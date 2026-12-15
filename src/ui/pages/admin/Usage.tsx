// How much the location's tables are booked: when, and which ones. For its admins, without names.
import { useState } from 'react';
import type { UsageRes } from '../../../../shared/api';
import { USAGE_DAYS } from '../../../../shared/location/usage';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox, Loading } from '../../components';
import { dayName } from '../../components/Hours';
import { fmtHours } from '../../lib/format';
import { usePoll } from '../../lib/hooks';

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;

export function Usage({ id }: { id: string }) {
  const t = useT();
  const [days, setDays] = useState<(typeof USAGE_DAYS)[number]>(30);
  const res = usePoll(() => api<UsageRes>('GET', `/admin/locations/${id}/usage?days=${days}`), [id, days], 0);
  const u = res.data;
  const label = { 7: t('us_7d'), 30: t('st_30d'), 90: t('us_90d') };
  return (
    <>
      <div className="seg self-start" role="group" aria-label={t('st_period')}>
        {USAGE_DAYS.map((d) => (
          <button key={d} type="button" className={days === d ? 'on' : ''} aria-pressed={days === d} onClick={() => setDays(d)}>
            {label[d]}
          </button>
        ))}
      </div>
      <ErrorBox error={res.error} />
      {!u ? (
        !res.error && <Loading />
      ) : (
        <>
          <Card>
            <h2>{t('feat_usage')}</h2>
            <p className="muted small">{t('us_text')}</p>
            {u.sessions === 0 ? (
              <p>{t('us_none')}</p>
            ) : (
              <div className="stat-tiles">
                {[
                  [u.sessions, t('st_sessions')],
                  [fmtHours(t, u.minutes), t('st_hours')],
                  [u.players, t('us_players')],
                ].map(([value, text]) => (
                  <div key={text} className="stat">
                    <span className="stat-value">{value}</span>
                    <span className="stat-label">{text}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
          {u.sessions > 0 && (
            <>
              <UsageGrid grid={u.grid} />
              <Card>
                <h2>{t('us_by_table')}</h2>
                <ul className="list">
                  {u.tables.map((x) => (
                    <li key={x.id}>
                      <div className="row between">
                        <b>{x.name}</b>
                        <span className="muted small nowrap">{t('st_sessions_n', { n: x.sessions, time: fmtHours(t, x.minutes) })}</span>
                      </div>
                      <div className="us-bar" aria-hidden>
                        <span style={{ width: `${(x.minutes / Math.max(1, u.tables[0].minutes)) * 100}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}

/** The week by the hours: the deeper the colour, the fuller; the number is in each cell too. */
function UsageGrid({ grid }: { grid: number[][] }) {
  const t = useT();
  const max = Math.max(...grid.flat());
  const used = (h: number) => grid.some((d) => d[h] > 0);
  // The hours with bookings, and a single empty one between two of them.
  const rows = HOURS.filter((h) => used(h) || (h > 0 && h < 23 && used(h - 1) && used(h + 1)));
  const pct = (x: number) => (x > 0 ? Math.max(1, Math.round(x * 100)) : 0);
  const day = grid.findIndex((d) => d.includes(max));
  return (
    <Card>
      <h2>{t('us_grid')}</h2>
      <p>{t('us_busiest', { day: dayName(t, day), time: hour(grid[day].indexOf(max)), pct: pct(max) })}</p>
      <table className="us-grid">
        <thead>
          <tr>
            <td />
            {grid.map((_, d) => (
              <th key={d} scope="col">
                <abbr title={dayName(t, d)}>{dayName(t, d, 'short')}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((h) => (
            <tr key={h}>
              <th scope="row">{hour(h)}</th>
              {grid.map((x, d) => (
                <td
                  key={d}
                  title={`${dayName(t, d)}, ${hour(h)}: ${pct(x[h])}%`}
                  style={x[h] > 0 ? { background: `color-mix(in srgb, var(--accent) ${Math.round(6 + (24 * x[h]) / max)}%, var(--card))` } : undefined}
                >
                  {x[h] > 0 && `${pct(x[h])}%`}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">{t('us_grid_text')}</p>
    </Card>
  );
}
