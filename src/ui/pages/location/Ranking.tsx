// Who wins the most: at a location, where its local admin switched it on, or at all of those together
// (the home page); and, on the profile page, asking to be on it and whether to see it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { MeRes, RankingRes } from '../../../../shared/api';
import { RANKING_PERIODS, type RankingPeriod } from '../../../../shared/location/ranking';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Avatar, Card, ErrorBox, Loading } from '../../components';
import { useAction, useMe, usePoll } from '../../lib/hooks';

/** Without `id`: every public location with a ranking, added up. */
export function RankingCard({ id }: { id?: string }) {
  const t = useT();
  const me = useMe();
  const [period, setPeriod] = useState<RankingPeriod>('month');
  const res = usePoll(() => api<RankingRes>('GET', `${id ? `/locations/${id}` : ''}/ranking?period=${period}`), [id, period, me?.user?.ranking], 0);
  return (
    <Card>
      <div className="row between">
        <h2>{t('feat_ranking')}</h2>
        <div className="seg" role="group" aria-label={t('st_period')}>
          {RANKING_PERIODS.map((p) => (
            <button key={p} type="button" className={period === p ? 'on' : ''} aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {t(p === 'month' ? 'rank_month' : 'st_all')}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">{t(id ? 'rank_text' : 'rank_text_all')}</p>
      <ErrorBox error={res.error} />
      {!res.data ? (
        !res.error && <Loading />
      ) : res.data.rows.length === 0 ? (
        <p className="muted">{t('rank_none')}</p>
      ) : (
        <table className="rank-table">
          <thead>
            <tr>
              <td />
              <th scope="col">{t('rank_player')}</th>
              <th scope="col">{t('st_won')}</th>
              <th scope="col">{t('st_matches')}</th>
            </tr>
          </thead>
          <tbody>
            {res.data.rows.map((r, i) => (
              <tr key={i} className={r.me ? 'me' : ''}>
                <td>{r.place <= 3 ? <span className={`medal medal-${r.place}`}>{r.place}</span> : r.place}</td>
                <td>
                  <span className="rank-who">
                    <Avatar id={r.avatarId} name={r.name} size={28} /> {r.name}
                  </span>
                </td>
                <td>{r.won}</td>
                <td>{r.played}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {res.data && !res.data.listed && (
        <p className="muted small">
          {t('rank_join_profile')} <Link to="/profile">{t('profile_title')}</Link>
        </p>
      )}
    </Card>
  );
}

/** On the profile page: being on the rankings, and seeing them (the home page's tab, the locations'). */
export function RankingSettings() {
  const t = useT();
  const me = useMe();
  const act = useAction();
  if (!me?.user) return null;
  const check = (name: 'ranking' | 'rankingShown', label: string, text: string) => (
    <li>
      <label className="check">
        <input
          name={name}
          type="checkbox"
          checked={me.user![name]}
          disabled={act.busy}
          onChange={(e) => void act.run(() => api<MeRes>('PATCH', '/me', { [name]: e.target.checked }))}
        />
        <b>{label}</b>
      </label>
      <p className="muted small">{text}</p>
    </li>
  );
  return (
    <Card>
      <h2>{t('feat_ranking')}</h2>
      <ul className="list">
        {check('rankingShown', t('rank_show'), t('rank_show_text'))}
        {check('ranking', t('rank_join'), t('rank_join_text'))}
      </ul>
      <ErrorBox error={act.error} />
    </Card>
  );
}
