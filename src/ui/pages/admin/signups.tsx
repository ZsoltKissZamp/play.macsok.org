// Where the users came from.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdminUserView, SignupStatsRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox, fromHere, Loading } from '../../components';
import { usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';

/** Where a user first came from, in a line: "Table QR code · MACSOK Pub · #3". */
export function sourceText(t: ReturnType<typeof useT>, s: AdminUserView['source']): string {
  if (!s) return t('src_unknown');
  const parts: string[] = [t(`src_${s.kind}`)];
  if (s.kind === 'event' && s.eventName) parts.push(s.eventName);
  if (s.locationName) parts.push(s.locationName);
  if (s.tableName) parts.push(s.tableName);
  if (s.invite) parts.push(t('src_invite'));
  return parts.join(' · ');
}

/** Sign-ups by where they came from (PLAN.md 17): the last 30 days, or all time. */
export function SignupSources() {
  const t = useT();
  const [days, setDays] = useState(30);
  const r = usePoll(() => api<SignupStatsRes>('GET', `/admin/signups?days=${days}`), [days], 0);
  return (
    <Card>
      <div className="row between">
        <h2>{t('src_title')}</h2>
        <div className="chips" role="group" aria-label={t('src_title')}>
          {[30, 0].map((d) => (
            <button key={d} type="button" className={`chip ${days === d ? 'on' : ''}`} aria-pressed={days === d} onClick={() => setDays(d)}>
              {t(d ? 'src_30' : 'src_all')}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox error={r.error} />
      {!r.data ? (
        <Loading />
      ) : (
        <>
          <p className="muted small">{t('src_total', { n: r.data.total })}</p>
          <ul className="list">
            {r.data.kinds
              .filter((k) => k.n > 0)
              .map((k) => (
                <li key={k.kind} className="row between">
                  <span>{t(`src_${k.kind}`)}</span>
                  <b>{k.n}</b>
                </li>
              ))}
          </ul>
          {r.data.locations.length > 0 && (
            <>
              <h3>{t('src_by_location')}</h3>
              <ul className="list">
                {r.data.locations.map((l) => (
                  <li key={l.locationId} className="row between">
                    <Link to={`/admin/l/${locKey(l.locationId)}`} state={fromHere('/admin?tab=signups')}>{l.name}</Link>
                    <b>{l.n}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}
