// A tournament's page: the viewer's own match, the matches, the bracket or the standings. Players
// enter their own match (the other side confirms or disputes it), organizers any match and settle
// disputes; everyone who sees the event follows it live.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { TournamentRes } from '../../../../shared/api';
import { modeById } from '../../../../shared/engine/modes';
import { canStartNextRound, isComplete, roundComplete, waitsForStart } from '../../../../shared/engine/tournament';
import type { Match } from '../../../../shared/engine/types';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Away, queueMoves, StaffBreaks, WaitsForTable } from '../../components/PlayQueue';
import { Menu } from '../../components/Menu';
import { Tabs } from '../../components/Tabs';
import { Button, BackLink, Card, ErrorBox, Loading, SportLabel } from '../../components';
import { PageError } from '../../components/NotFound';
import { Stale } from '../../components/Stale';
import { useMe, useMedia, usePageTitle } from '../../lib/hooks';
import { Bracket, MatchClock, MatchGroups, type MatchPlace, type MatchProps, ResultEditor, sideName, StandingsTable, TablePicker, tournamentSummary } from '../../tournament';
import { PastLogin } from '../event';
import { CupOver } from '../event/tournaments';
import { MyMatchBox } from './MyMatchBox';
import { fmtSets, lastOf } from './MyMatchCard';
import { type LiveTournament, useTournament, viewerIn } from './useTournament';
import { Icon } from '../../components/Icon';

export function TournamentPage() {
  const t = useT();
  const ask = useAsk();
  const { id = '', tid = '' } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const userId = me?.user?.id;
  const live = useTournament(id, tid, userId);
  const { base, res, act, step } = live;
  usePageTitle(res.data?.tournament.name, res.data?.event.name);
  const [showTables, setShowTables] = useState(false);

  // Started, finished or reopened: the strip and the navigation follow.
  const state = res.data?.tournament.status;
  useEffect(() => {
    if (state && userId) refreshMe().catch(() => undefined);
  }, [state, userId]);

  if (res.error === 'err_login_required' && !res.data) return <PastLogin next={`/e/${id}/t/${tid}`} />;
  if (res.error && !res.data) return <PageError error={res.error} />;
  if (!res.data) return <Loading />;
  const { tournament: tn, event, tables, canManage, disputes, resultConfirm, queue } = res.data;
  const single = resultConfirm === 'single';
  const mode = modeById(tn.mode);
  const running = tn.status === 'running';
  const complete = isComplete(tn);
  const pending = tn.matches.filter((m) => m.status === 'pending' && m.sides.every((s) => s.participantIds.length)).length;
  const finish = () =>
    complete ? void step('finish') : ask({ text: t('tn_finish_confirm'), yes: t('tn_finish'), onYes: () => void step('finish') });
  const remove = () =>
    ask({
      text: t('tn_t_delete_confirm', { name: tn.name }),
      yes: t('tn_t_delete'),
      danger: true,
      onYes: () => void act.run(() => api('DELETE', base)).then((r) => r && nav(`/e/${event.id}`)),
    });
  return (
    <div className="stack">
      <BackLink to={`/e/${event.id}`} />
      <Stale trouble={res.trouble} />
      <div className="row between">
        <div>
          <p className="muted small">
            <Link className="link-line" to={`/e/${event.id}`}>{event.name}</Link>
          </p>
          <h1>{tn.name}</h1>
          <p className="muted small">
            {tn.sport && (
              <>
                <SportLabel sport={tn.sport} /> ·{' '}
              </>
            )}
            {tournamentSummary(t, tn)}
          </p>
        </div>
        <div className="row">
          {running ? (
            <span className="badge">{mode.roundByRound ? t('tn_round_n', { n: tn.round }) : t('tn_n_matches_left', { n: pending })}</span>
          ) : (
            <span className="badge badge-ok">{t('tn_finished')}</span>
          )}
        </div>
      </div>

      <MyMatchBox key={tn.id} live={live} data={res.data} userId={userId} />
      {event.cup && <CupOver cup={event.cup} running={running} />}

      {canManage && disputes.length > 0 && <Disputes live={live} data={res.data} />}

      {canManage && (
        <div className="row">
          {running && canStartNextRound(tn) && (
            <Button kind="primary" size="big" disabled={act.busy || disputes.length > 0} onClick={() => step('next')}>
              <Icon name="play" /> {t('tn_next_round')}
            </Button>
          )}
          {running ? (
            <Button kind={complete ? 'primary' : undefined} size={complete ? 'big' : undefined} disabled={act.busy} onClick={finish}>
              {t('tn_finish')}
            </Button>
          ) : (
            <Button disabled={act.busy} onClick={() => step('reopen')}>
              {t('tn_reopen')}
            </Button>
          )}
          {running && !event.cup && (
            <Button size="dense" onClick={() => setShowTables((v) => !v)}>
              {t('tn_tables_btn', { n: tn.tableIds.length })}
            </Button>
          )}
        </div>
      )}
      {showTables && canManage && running && (
        <TablePicker
          tables={tables.filter((x) => x.active && (x.sport === (tn.sport ?? 'foosball') || tn.tableIds.includes(x.id)))}
          value={tn.tableIds}
          disabled={act.busy}
          onChange={(tableIds) => step('tables', { tableIds })}
        />
      )}

      <ErrorBox error={act.error} params={act.params} />
      {canManage && running && complete && <div className="alert alert-ok">{t('tn_all_played')}</div>}
      {canManage && running && !complete && mode.roundByRound && roundComplete(tn) && (
        <div className="alert alert-ok">{t('tn_round_done', { n: tn.round })}</div>
      )}

      {tn.mode === 'fixed_positions' && <p className="muted small">{t('tn_positions_hint')}</p>}
      <Views key={tn.id} live={live} data={res.data} userId={userId} />
      {running && queue?.several && (
        <Link className="link-line self-start" to={`/e/${event.id}?tab=play`}>
          {t('tn_whole_queue')}
        </Link>
      )}
      {canManage && running && queue && (
        <details className="card">
          <summary>
            {t('pq_breaks')} {queue.breaks.length > 0 && <span className="badge">{queue.breaks.length}</span>}
          </summary>
          <StaffBreaks eventId={event.id} tz={event.tz} q={queue} onChange={() => void res.reload()} />
        </details>
      )}
      {running && <p className="muted small">{t(canManage ? (single ? 'rc_single_short' : 'rc_both_short') : single ? 'rc_single_hint' : 'tn_view_only')}</p>}

      {canManage && (
        <div className="row">
          <span className="grow" />
          <Button kind="danger" disabled={act.busy} onClick={remove}>
            {t('tn_t_delete')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The two sides entered different results: the organizer says which one stands, or enters another. */
function Disputes({ live, data }: { live: LiveTournament; data: TournamentRes }) {
  const t = useT();
  const { tournament: tn, disputes, reports } = data;
  const [entering, setEntering] = useState<string | null>(null);
  const { act, save } = live;
  return (
    <Card className="card-accent">
      <h2><Icon name="warn" /> {t('tn_disputes_title')}</h2>
      <p className="muted small">{t('tn_dispute_hint')}</p>
      <ul className="list">
        {disputes.map((mid) => {
          const m = tn.matches.find((x) => x.id === mid)!;
          return (
            <li key={mid}>
              <b>
                {sideName(tn, m.sides[0])} – {sideName(tn, m.sides[1])}
              </b>
              <div className="row">
                {([0, 1] as const).map((sd) => {
                  const r = lastOf(reports, mid, sd)!;
                  return (
                    <Button key={sd} size="dense" disabled={act.busy} onClick={() => save(mid, r.sets, m.sets)}>
                      {t('tn_accept', { name: r.name, score: fmtSets(r.sets) })}
                    </Button>
                  );
                })}
                <Button kind="ghost" size="dense" onClick={() => setEntering(mid)}>
                  {t('tn_enter_other')}
                </Button>
              </div>
              {entering === mid && (
                <ResultEditor tournament={tn} match={m} onSave={(sets, seen) => save(mid, sets, seen, () => setEntering(null))} onCancel={() => setEntering(null)} />
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/**
 * The matches, and how it stands: two tabs on a phone, side by side where there is room. A knockout's
 * bracket needs all the width: always a tab, the first one on a wide screen.
 */
function Views({ live, data, userId }: { live: LiveTournament; data: TournamentRes; userId?: string }) {
  const t = useT();
  const [params] = useSearchParams();
  const wide = useMedia('(min-width: 1001px)');
  const [editingId, setEditing] = useState<string | null>(null);
  const { tournament: tn, event, tables, canManage, reports, disputes, resultConfirm, queue } = data;
  const { act, step } = live;
  const tosses = data.tosses ?? [];
  const tossOf = (m: Match) => tosses.find((x) => x.matchId === m.id);
  const tossRule = data.toss ?? { mode: 'button', decides: 'choice' };
  const single = resultConfirm === 'single';
  const mode = modeById(tn.mode);
  const running = tn.status === 'running';
  const { sideOf, settled } = viewerIn(data, userId);
  const other = mode.bracket ? 'bracket' : 'table';
  // Decided once, as in Tabs.
  const [first] = useState(running && !(mode.bracket && wide) ? 'matches' : other);
  const asked = params.get('tab');
  const open = asked === 'matches' || asked === other ? asked : first;

  /** Before the match: who won the coin toss; the organizers toss for a match on a table (or again). */
  const tossNote = (m: Match) => {
    const x = tossOf(m);
    const canToss = canManage && !!m.tableId && tossRule.mode !== 'off';
    if (!x && !canToss) return null;
    return (
      <p className="match-note">
        {x && (
          <>
            <Icon name="coin" /> {t(`tn_toss_short_${tossRule.decides}`, { name: sideName(tn, m.sides[x.winner]) })}{' '}
          </>
        )}
        {canToss && (
          <Button type="button" kind="link" disabled={act.busy} onClick={() => void step('toss', { matchId: m.id })}>
            {!x && <Icon name="coin" />} {x ? t('tn_toss_again') : t('tn_toss_btn')}
          </Button>
        )}
      </p>
    );
  };
  /** The clock of a match, and for the organizers its start (or a new one). */
  const clockNote = (m: Match) => {
    const canStart = canManage && running && m.status === 'pending' && !!m.tableId && !!tn.startsByButton && !reports.some((r) => r.matchId === m.id);
    if (!m.startedAt && !canStart) return null;
    return (
      <p className="match-note">
        <MatchClock m={m} />{' '}
        {canStart && (
          <Button type="button" kind="link" disabled={act.busy} onClick={() => void step('start', { matchId: m.id, again: !!m.startedAt })}>
            {!m.startedAt && <Icon name="play" />} {m.startedAt ? t('tn_start_again') : t('tn_start')}
          </Button>
        )}
      </p>
    );
  };
  const resultNote = (m: Match) => {
    const rs = reports.filter((r) => r.matchId === m.id);
    if (m.bye) return null;
    if (!rs.length) return running && m.status === 'pending' && m.sides.every((s) => s.participantIds.length) ? tossNote(m) : null;
    if (disputes.includes(m.id)) {
      const a = lastOf(reports, m.id, 0)!;
      const b = lastOf(reports, m.id, 1)!;
      return (
        <p className="match-note disputed">
          <Icon name="warn" /> {t('tn_disputed')}: {a.name} {fmtSets(a.sets)} · {b.name} {fmtSets(b.sets)}
        </p>
      );
    }
    const staff = rs.find((r) => r.staff);
    if (staff) return <p className="match-note">{t('tn_entered_by', { name: staff.name })}</p>;
    const only = rs.at(-1)!;
    if (single && !lastOf(reports, m.id, only.side === 0 ? 1 : 0)) return <p className="match-note">{t('tn_entered_by', { name: only.name })}</p>;
    if (settled(m)) return <p className="match-note ok"><Icon name="check" /> {t('tn_confirmed')}</p>;
    return <p className="match-note">{t('tn_awaiting', { name: only.name })}</p>;
  };
  const note = (m: Match) => (
    <>
      {clockNote(m)}
      {resultNote(m)}
    </>
  );
  const placeOf = (m: Match): MatchPlace | undefined => {
    const x = running && queue ? [...queue.now, ...queue.next].find((y) => y.matchId === m.id) : undefined;
    if (!queue || !x) return undefined;
    const can = queueMoves(queue, x);
    const move = (to: 'next' | 'later') => () =>
      void act.run(() => api('POST', `/events/${encodeURIComponent(event.id)}/queue`, { matchId: m.id, move: to })).then((r) => r && live.res.reload());
    return {
      position: x.position,
      away: (x.away.length > 0 || x.tableModels) && (
        <p className="match-note">
          <WaitsForTable x={x} />
          <Away x={x} />
        </p>
      ),
      menu: canManage && (
        <Menu
          name={t('more_of', { name: `${x.sides[0]} – ${x.sides[1]}` })}
          items={[
            can.call && { label: t('pq_call'), icon: 'play', disabled: act.busy, onPick: move('next') },
            can.later && { label: t('pq_later'), icon: 'later', disabled: act.busy, onPick: move('later') },
          ]}
        />
      ),
    };
  };
  const props = (id: string): MatchProps => ({
    t: tn,
    tableName: (x) => tables.find((y) => y.id === x)?.name ?? '?',
    editable: (m) => running && (canManage || (sideOf(m) !== null && !settled(m) && !waitsForStart(tn, m))),
    note,
    mineId: userId,
    // One editor: a tab opened before stays in the page, out of sight.
    editingId: id === open || (wide && !mode.bracket) ? editingId : null,
    setEditing,
    onSave: (matchId, sets, seen) => live.save(matchId, sets, seen, () => setEditing(null)),
    onClear: canManage ? (matchId, seen) => live.clear(matchId, seen, () => setEditing(null)) : undefined,
  });
  const matches = <MatchGroups {...props('matches')} placeOf={placeOf} roundByRound={mode.roundByRound} />;
  if (wide && !mode.bracket)
    return (
      <div className="tn-cols">
        <Card>
          <h2>{t('tn_tab_matches')}</h2>
          {matches}
        </Card>
        <Card>
          <h2>{t('tn_tab_table')}</h2>
          <StandingsTable t={tn} />
        </Card>
      </div>
    );
  return (
    <Tabs
      first={first}
      tabs={[
        { id: 'matches', label: t('tn_tab_matches'), content: <Card>{matches}</Card> },
        mode.bracket
          ? {
              id: 'bracket',
              label: t('tn_tab_bracket'),
              content: (
                <Card>
                  <Bracket {...props('bracket')} />
                  <h2>{t('tn_tab_places')}</h2>
                  <StandingsTable t={tn} />
                </Card>
              ),
            }
          : { id: 'table', label: t('tn_tab_table'), content: <Card><StandingsTable t={tn} /></Card> },
      ]}
    />
  );
}
