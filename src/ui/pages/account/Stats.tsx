// The player's own summary: a card on the profile page, and the whole of it on /me/stats
// (tournament matches and team goals, places, events, time at the tables). Only their own.
import { locKey } from '../../lib/where';
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import type { PlayedTable, UserStats, UserStatsRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT, type T } from '../../../i18n';
import { BackLink, Button, Card, ErrorBox, Loading, Segmented, fromHere } from '../../components';
import { fmtHours as hours } from '../../lib/format';
import { useMe, usePageTitle, usePoll } from '../../lib/hooks';
import { Icon } from '../../components/Icon';
import { evTypeKey } from '../event';

type Period = 'all' | 'year' | '30d';
const DAY = 24 * 60 * 60_000;

/** The start of the period, in the viewer's time (none: all time). */
function fromOf(p: Period, now = Date.now()): number | null {
  if (p === 'year') return new Date(new Date(now).getFullYear(), 0, 1).getTime();
  if (p === '30d') return now - 30 * DAY;
  return null;
}

function useStats(period: Period) {
  return usePoll(
    () => {
      const from = fromOf(period);
      return api<UserStatsRes>('GET', `/me/stats${from === null ? '' : `?from=${from}`}`);
    },
    [period],
    0,
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const fmtDate = (t: T, ms: number) => new Date(ms).toLocaleDateString(t.locale, { year: 'numeric', month: 'short', day: 'numeric' });

function Tile({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

/** The main numbers. What there is none of yet is left out: no tiles of zeros. */
function Headline({ s }: { s: UserStats }) {
  const t = useT();
  return (
    <div className="stat-tiles">
      {s.matches.played > 0 && (
        <>
          <Tile value={s.matches.played} label={t('st_matches')} />
          <Tile value={pct(s.matches.won, s.matches.played)} label={t('st_win_rate')} />
          <Tile value={s.matches.goalsFor} label={t('st_goals')} />
        </>
      )}
      {s.casual.played > 0 && <Tile value={s.casual.played} label={t('st_casual_title')} />}
      {/* Under this it would be written as 0 hours. */}
      {s.tables.minutes >= 3 && <Tile value={hours(t, s.tables.minutes)} label={t('st_hours')} />}
      {s.tables.locations.length > 0 && <Tile value={s.tables.locations.length} label={t('st_locations')} />}
      {s.tournaments.podiums > 0 && <Tile value={s.tournaments.podiums} label={t('st_podiums')} />}
    </div>
  );
}

/** The tables played at, each leading to its page. */
function PlayedTables({ tables, max, from = '/me/stats' }: { tables: PlayedTable[]; max?: number; from?: string }) {
  const t = useT();
  if (!tables.length) return null;
  return (
    <>
      <h3>{t('st_top_tables')}</h3>
      <ul className="list">
        {tables.slice(0, max).map((x) => (
          <li key={`${x.locationId}/${x.tableId}`} className="row between">
            <span>
              {x.qrToken ? (
                <Link to={`/t/${encodeURIComponent(x.qrToken)}`} state={fromHere(from)}>
                  <b>{x.tableName}</b>
                </Link>
              ) : (
                <b>{x.tableName}</b>
              )}{' '}
              <span className="muted small">· {x.locationName}</span>
            </span>
            <span className="muted small nowrap">{x.sessions ? t('st_sessions_n', { n: x.sessions, time: hours(t, x.minutes) }) : fmtDate(t, x.lastAt)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const isEmpty = (s: UserStats) => !s.matches.played && !s.casual.played && !s.tournaments.played && !s.tables.sessions && !s.tables.top.length && !s.events.joined;

/** In place of a row of zeros: what will be here, and the way to a table. */
function NoGames({ text }: { text: 'st_first' | 'st_empty' }) {
  const t = useT();
  return (
    <>
      <p>{t(text)}</p>
      <Button kind="primary" className="self-start" to="/">
        {t('st_find_table')}
      </Button>
    </>
  );
}

/** On the profile page: the main numbers of all time, and the way to the rest. */
export function StatsCard() {
  const t = useT();
  const me = useMe();
  const res = useStats('all');
  return (
    <Card>
      <div className="row between">
        <h2>{t('st_title')}</h2>
        {res.data && !isEmpty(res.data.stats) && (
          <Button size="dense" to="/me/stats">
            {t('st_more')}
          </Button>
        )}
      </div>
      {res.error && !res.data ? (
        <ErrorBox error={res.error} />
      ) : !res.data ? (
        <Loading />
      ) : isEmpty(res.data.stats) ? (
        <NoGames text="st_first" />
      ) : (
        <Headline s={res.data.stats} />
      )}
      {res.data && <PlayedTables tables={res.data.stats.tables.top} max={5} from="/profile" />}
      <p className="muted small">{t('st_private')}</p>
      {me?.user?.rankingShown && (
        <Link className="link-line self-start" to="/ranking">
          {t('feat_ranking')} <Icon name="forward" />
        </Link>
      )}
    </Card>
  );
}

export function StatsPage() {
  const t = useT();
  const me = useMe();
  const [period, setPeriod] = useState<Period>('all');
  const res = useStats(period);
  usePageTitle(t('st_title'));
  if (me && !me.user) return <Navigate to="/login?next=/me/stats" replace />;
  const s = res.data?.stats;
  const periods: Array<[Period, string]> = [
    ['all', t('st_all')],
    ['year', t('st_year')],
    ['30d', t('st_30d')],
  ];
  return (
    <div className="stack narrow">
      <BackLink fallback="/profile" />
      <div className="row between">
        <div>
          <h1>{t('st_title')}</h1>
          <p className="muted small">{t('st_private')}</p>
        </div>
        <Segmented label={t('st_period')} value={period} onChange={setPeriod} options={periods} />
      </div>
      {res.error && !s && <ErrorBox error={res.error} />}
      {!s ? (
        !res.error && <Loading />
      ) : isEmpty(s) ? (
        <Card>
          <NoGames text={period === 'all' ? 'st_first' : 'st_empty'} />
        </Card>
      ) : (
        <>
          <Card>
            <Headline s={s} />
            {s.lastPlayedAt && <p className="muted small">{t('st_last_played', { date: fmtDate(t, s.lastPlayedAt) })}</p>}
          </Card>

          <Card>
            <h2>{t('st_games_title')}</h2>
            <dl className="facts">
              <dt>{t('st_won')}</dt>
              <dd>{s.matches.won}</dd>
              <dt>{t('st_drawn')}</dt>
              <dd>{s.matches.drawn}</dd>
              <dt>{t('st_lost')}</dt>
              <dd>{s.matches.lost}</dd>
              <dt>{t('st_goals_for')}</dt>
              <dd>{s.matches.goalsFor}</dd>
              <dt>{t('st_goals_against')}</dt>
              <dd>{s.matches.goalsAgainst}</dd>
              <dt>{t('st_goal_diff')}</dt>
              <dd>{(s.matches.goalsFor - s.matches.goalsAgainst > 0 ? '+' : '') + (s.matches.goalsFor - s.matches.goalsAgainst)}</dd>
            </dl>
            {s.byType.length > 0 && (
              <table className="type-table">
                <thead>
                  <tr>
                    <th scope="col">{t('ev_type')}</th>
                    <th scope="col">{t('st_won')}</th>
                    <th scope="col">{t('st_matches')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.byType.map((x) => (
                    <tr key={x.type}>
                      <td>{t(evTypeKey(x.type))}</td>
                      <td>{x.won}</td>
                      <td>{x.played}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="muted small">{t('st_team_goals_hint')}</p>
          </Card>

          <Card>
            <h2>{t('st_casual_title')}</h2>
            <dl className="facts">
              <dt>{t('st_casual_played')}</dt>
              <dd>{s.casual.played}</dd>
              <dt>{t('st_won')}</dt>
              <dd>{s.casual.won}</dd>
              <dt>{t('st_drawn')}</dt>
              <dd>{s.casual.drawn}</dd>
              <dt>{t('st_lost')}</dt>
              <dd>{s.casual.lost}</dd>
              <dt>{t('st_goals_for')}</dt>
              <dd>{s.casual.goalsFor}</dd>
              <dt>{t('st_goals_against')}</dt>
              <dd>{s.casual.goalsAgainst}</dd>
            </dl>
            <p className="muted small">{t('st_casual_hint')}</p>
          </Card>

          <Card>
            <h2>{t('st_tournaments_title')}</h2>
            <dl className="facts">
              <dt>{t('st_tournaments_played')}</dt>
              <dd>{s.tournaments.played}</dd>
              <dt>{t('st_wins')}</dt>
              <dd>{s.tournaments.wins}</dd>
              <dt>{t('st_podiums')}</dt>
              <dd>{s.tournaments.podiums}</dd>
              <dt>{t('st_best')}</dt>
              <dd>{s.tournaments.best === null ? '–' : t('st_place_short', { place: s.tournaments.best })}</dd>
              <dt>{t('st_events_joined')}</dt>
              <dd>{s.events.joined}</dd>
              <dt>{t('st_events_attended')}</dt>
              <dd>{s.events.attended}</dd>
            </dl>
            {s.tournaments.list.length > 0 && (
              <ul className="list">
                {s.tournaments.list.map((x) => (
                  <li key={x.tournamentId} className="row between">
                    <span>
                      <Link to={`/e/${x.eventId}/t/${x.tournamentId}`}>{x.name}</Link>
                      <span className="muted small">
                        {' '}
                        · {x.name !== x.eventName && `${x.eventName} · `}
                        {fmtDate(t, x.at)}
                      </span>
                    </span>
                    <span className="nowrap">
                      {!x.finished ? (
                        <span className="badge">{t('st_running')}</span>
                      ) : x.place === null ? (
                        <span className="muted small">{t('st_no_place')}</span>
                      ) : (
                        <>
                          {x.place <= 3 && <span className={`medal medal-${x.place}`}>{x.place}</span>}{' '}
                          {t('st_place', { place: x.place, of: x.of })}
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2>{t('st_tables_title')}</h2>
            <dl className="facts">
              <dt>{t('st_sessions')}</dt>
              <dd>{s.tables.sessions}</dd>
              <dt>{t('st_hours')}</dt>
              <dd>{hours(t, s.tables.minutes)}</dd>
            </dl>
            <PlayedTables tables={s.tables.top} />
            {s.tables.locations.length > 0 && (
              <>
                <h3>{t('st_locations')}</h3>
                <ul className="list">
                  {s.tables.locations.map((x) => (
                    <li key={x.id} className="row between">
                      <Link to={`/l/${locKey(x.id)}`}>{x.name}</Link>
                      <span className="muted small nowrap">{t('st_sessions_n', { n: x.sessions, time: hours(t, x.minutes) })}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
