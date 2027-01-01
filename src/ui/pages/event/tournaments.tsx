// An event's tournaments on its page, and the page of a booking's own tournaments.
import { Suspense } from 'react';
import { Link } from 'react-router-dom';
import type { CupView, PlayEventRes, PlayEventView } from '../../../../shared/api';
import { pages } from '../../../app/lazyPages';
import { useT } from '../../../i18n';
import { MyBreak, PlayQueue } from '../../components/PlayQueue';
import { PushOffer } from '../../components/Push';
import { Button, BackLink, Card, SportLabel } from '../../components';
import { fmtTime } from '../../lib/format';
import { modeLabel } from '../../tournament/labels';
import { Running } from '../../tournament/MatchClock';
import { locKey } from '../../lib/where';
import { Podium } from './common';
import { Icon } from '../../components/Icon';

// With the rules of the matches, which only who plays downloads.
export const { MyMatchHere } = pages(() => import('../tournament'));

/**
 * The viewer's match at the event now, as the event tells it: until the tournament is here (MyMatchHere).
 * In the same order as there (MyMatchCard), so that what is under it stays where it is.
 */
export function MyMatch({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  if (!ev.myMatch) return null;
  const { tournamentId, tournamentName, tableName, opponent, position, firstTable, toStart, startedAt } = ev.myMatch;
  const path = `/e/${ev.id}/t/${tournamentId}`;
  return (
    <Card className="card-accent">
      <p className="muted small">{t('tn_my_match')}</p>
      <h2>{t('ev_my_match_vs', { name: opponent })}</h2>
      <p>
        <b>{tableName ? t('tn_my_match_table', { table: tableName }) : t('tn_my_match_wait')}</b>
      </p>
      {position && <p>{t(`tn_position_${position}`)}</p>}
      {firstTable && <p className="muted small">{t('tn_alternate', { table: firstTable })}</p>}
      {startedAt && (
        <p className="match-clock">
          <Running since={startedAt} />
        </p>
      )}
      {tableName ? (
        <Button kind="primary" size="big" to={path}>
          {toStart && <Icon name="play" />} {t(toStart ? 'tn_start' : 'tn_enter_result')}
        </Button>
      ) : (
        <PushOffer />
      )}
      {toStart && <p className="muted small">{t('tn_start_hint')}</p>}
      {ev.queue?.plays && <MyBreak eventId={ev.id} tz={ev.tz} q={ev.queue} onChange={onChange} />}
      <Link className="link-line self-start" to={path}>
        {t('ev_my_match_open')}: {tournamentName}
      </Link>
    </Card>
  );
}

export function TournamentList({ ev, canStart }: { ev: PlayEventView; canStart: boolean }) {
  const t = useT();
  if (!ev.tournaments.length && !canStart) return null;
  return (
    <Card>
    <div className="row between">
      <h2>{t('ev_tournaments')}</h2>
      {canStart && (
        <Button kind="primary" size="dense" to={`/e/${ev.id}/tournament/new`}>
          {t('ev_tournament_new')}
        </Button>
      )}
    </div>
    {ev.canManage && !ev.cup && ev.status === 'published' && (
      <Button size="dense" className="self-start" to={`/e/${ev.id}/tv`}>
        <Icon name="screen" /> {t('tv_open')}
      </Button>
    )}
    {ev.tournaments.length === 0 && <p className="muted small">{t('ev_tournament_none')}</p>}
    <ul className="list">
      {ev.tournaments.map((x) => (
        <li key={x.id} className="row between">
          <Link to={`/e/${ev.id}/t/${x.id}`}>
            <b>{x.name}</b>
          </Link>
          <span className="muted small">
            {x.sport !== 'foosball' && (
              <>
                <SportLabel sport={x.sport} /> ·{' '}
              </>
            )}
            {modeLabel(t, x.mode)} · {x.status === 'finished' ? t('tn_finished') : t('tn_round_n', { n: x.round })}
          </span>
          {x.podium.length > 0 && (
            <span className="small full">
              <Podium podium={x.podium} />
            </span>
          )}
        </li>
      ))}
    </ul>
  </Card>
  );
}

/** The tournaments of a booking (PLAN.md 19.): no sign-up, no organizer's tools, the booker runs them. */
export function CupPage({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const cup = ev.cup!;
  const table = `/t/${encodeURIComponent(cup.qrToken)}`;
  return (
    <div className="stack narrow">
      <BackLink to={table} />
      <div>
        <p className="muted small">
          <Link className="link-line" to={`/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link>
        </p>
        <h1>{t('cup_title', { table: cup.tableName })}</h1>
        {cup.active && <p className="muted">{t('cup_until', { time: fmtTime(t, cup.until!, ev.tz) })}</p>}
      </div>
      <CupOver cup={cup} running={ev.tournaments.some((x) => x.status === 'running')} />
      {ev.myMatch && (
        <Suspense fallback={<MyMatch ev={ev} onChange={onChange} />}>
          <MyMatchHere key={ev.myMatch.tournamentId} eventId={ev.id} tid={ev.myMatch.tournamentId} wait={<MyMatch ev={ev} onChange={onChange} />} />
        </Suspense>
      )}
      {ev.queue && <PlayQueue eventId={ev.id} tz={ev.tz} q={ev.queue} canManage={ev.canManage} ownBreak={!ev.myMatch} onChange={onChange} />}
      <TournamentList ev={ev} canStart={ev.canManage && cup.active} />
      <Card>
        <h2>{t('gm_players')}</h2>
        <p>{(ev.participants ?? []).map((p) => p.name).join(', ')}</p>
        {ev.canManage && cup.active && (
          <p className="muted small">
            {t('cup_players_hint')} <Link to={table}>{t('home_open_table')}</Link>
          </p>
        )}
      </Card>
    </div>
  );
}

/** The booking is over, its tournament is not: the table may be someone else's by now. */
export function CupOver({ cup, running }: { cup: CupView; running: boolean }) {
  const t = useT();
  return cup.active || !running ? null : <div className="alert alert-warn">{t('cup_over', { table: cup.tableName })}</div>;
}
