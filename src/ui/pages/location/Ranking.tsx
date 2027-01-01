// Who wins the most, a ranking for each type of event: at a location, where its local admin switched it on, or at all of those together
// (its own page); and, on the profile page, asking to be on it and whether to see it.
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import type { RankingRes } from '../../../../shared/api';
import { RANKING_LISTS, RANKING_PERIODS, type RankingList, type RankingPeriod } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Avatar, BackLink, Button, Card, ErrorBox, Loading, Segmented } from '../../components';
import { MeSwitches } from '../../components/MeSwitches';
import { evTypeKey } from '../event';
import { useMe, usePageTitle, usePoll } from '../../lib/hooks';

/** Without `id`: every public location with a ranking, added up. */
export function RankingCard({ id }: { id?: string }) {
  const t = useT();
  const me = useMe();
  const [period, setPeriod] = useState<RankingPeriod>('month');
  const [list, setList] = useState<RankingList>('tournament');
  const res = usePoll(() => api<RankingRes>('GET', `${id ? `/locations/${id}` : ''}/ranking?list=${list}&period=${period}`), [id, list, period, me?.user?.ranking], 0);
  return (
    <Card>
      <div className="row between">
        {id ? <h2>{t('feat_ranking')}</h2> : <h1>{t('feat_ranking')}</h1>}
        <Segmented label={t('st_period')} value={period} onChange={setPeriod} options={RANKING_PERIODS.map((p) => [p, t(p === 'month' ? 'rank_month' : 'st_all')] as const)} />
      </div>
      <label>
        {t('ev_type')}
        <select name="list" value={list} onChange={(e) => setList(e.target.value as RankingList)}>
          {RANKING_LISTS.map((x) => (
            <option key={x} value={x}>
              {t(evTypeKey(x))}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small">
        {t(id ? 'rank_text' : 'rank_text_all', { type: t(evTypeKey(list)) })} {list === 'other' && t('rank_other')}
      </p>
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

/** All the locations' together: for who is logged in and wants to see the rankings. */
export function RankingPage() {
  const t = useT();
  const me = useMe();
  usePageTitle(t('feat_ranking'));
  if (!me) return <Loading />;
  if (!me.user) return <Navigate to="/login?next=/ranking" replace />;
  if (!me.user.rankingShown) return <Navigate to="/" replace />;
  return (
    <div className="stack narrow">
      <BackLink />
      <RankingCard />
      <Button className="self-start" to="/me/stats">
        {t('st_title')}
      </Button>
    </div>
  );
}

/** On the profile page: being on the rankings, and seeing them (their own page, the locations'). */
export function RankingSettings() {
  return (
    <MeSwitches
      title="feat_ranking"
      items={[
        { name: 'rankingShown', label: 'rank_show', text: 'rank_show_text' },
        { name: 'ranking', label: 'rank_join', text: 'rank_join_text' },
      ]}
    />
  );
}
