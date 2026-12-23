// A tournament's page: matches, bracket, standings. Players enter their own match (the other side
// confirms or disputes it), organizers any match and settle disputes; everyone who sees the event
// follows it live.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { TournamentRes } from '../../../../shared/api';
import { isLocalId } from '../../../../shared/games/cup';
import { modeById } from '../../../../shared/engine/modes';
import { canStartNextRound, isComplete, roundComplete } from '../../../../shared/engine/tournament';
import type { Match, SetScore } from '../../../../shared/engine/types';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { PlayQueue } from '../../components/PlayQueue';
import { BackLink, Card, ErrorBox, Loading, SportLabel } from '../../components';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { Bracket, RoundList, sideName, StandingsTable, tournamentSummary } from '../../tournament';
import { CupOver, PastLogin } from '../event';
import { fmtSets, lastOf, MyMatchCard } from './MyMatchCard';

export function TournamentPage() {
  const t = useT();
  const { id = '', tid = '' } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const base = `/events/${encodeURIComponent(id)}/tournaments/${encodeURIComponent(tid)}`;
  // Polls often but cheaply: the server answers "unchanged" while the version is the same.
  const last = useRef<TournamentRes | null>(null);
  const res = usePoll(
    async () => {
      const v = last.current && last.current.tournament.id === tid ? `?v=${last.current.version}` : '';
      const r = await api<TournamentRes | { unchanged: true; serverNow: number }>('GET', `${base}${v}`);
      if ('unchanged' in r) return last.current!;
      last.current = r;
      return r;
    },
    [base, me?.user?.id],
    4000,
  );
  const act = useAction();
  const [editingId, setEditing] = useState<string | null>(null);
  const [showTables, setShowTables] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  const put = (r: TournamentRes) => {
    last.current = r;
    res.set(r);
  };
  const step = (action: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<TournamentRes & { outcome?: string }>('POST', `${base}/${action}`, body ?? {});
      put(r);
      setOutcome(r.outcome ?? null);
      return r;
    });

  // Started, finished or reopened: the header's button follows.
  const state = res.data?.tournament.status;
  const viewer = me?.user?.id;
  useEffect(() => {
    if (state && viewer) refreshMe().catch(() => undefined);
  }, [state, viewer]);

  if (res.error === 'err_login_required' && !res.data) return <PastLogin next={`/e/${id}/t/${tid}`} />;
  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const { tournament: tn, event, tables, canManage, reports, disputes, resultConfirm } = res.data;
  const tosses = res.data.tosses ?? [];
  const tossOf = (m: Match) => tosses.find((x) => x.matchId === m.id);
  const tossRule = res.data.toss ?? { mode: 'button', decides: 'choice' };
  const single = resultConfirm === 'single';
  const mode = modeById(tn.mode);
  const userId = me?.user?.id;
  const tableName = (x: string | null) => tables.find((y) => y.id === x)?.name ?? '?';
  const running = tn.status === 'running';
  const complete = isComplete(tn);
  const pending = tn.matches.filter((m) => m.status === 'pending' && m.sides.every((s) => s.participantIds.length)).length;
  const sideOf = (m: Match): 0 | 1 | null => {
    if (!userId) return null;
    const mine = new Set(tn.participants.filter((p) => p.playerIds.includes(userId)).map((p) => p.id));
    const i = m.sides.findIndex((s) => s.participantIds.some((x) => mine.has(x)));
    return i === 0 || i === 1 ? i : null;
  };
  /** Staff decided, both sides agree, or (one entry is enough) someone entered it: players cannot change it any more. */
  const settled = (m: Match) => {
    if (reports.some((r) => r.matchId === m.id && r.staff)) return true;
    if (single && (m.status === 'done' || reports.some((r) => r.matchId === m.id))) return true;
    // Only local players (nicknames) on the other side: one entry is enough.
    if (m.status === 'done' && m.sides.some((x) => x.participantIds.every((pid) => tn.participants.find((p) => p.id === pid)?.playerIds.every(isLocalId)))) return true;
    const a = lastOf(reports, m.id, 0);
    const b = lastOf(reports, m.id, 1);
    return !!a && !!b && fmtSets(a.sets) === fmtSets(b.sets);
  };
  const editable = (m: Match) => running && (canManage || (sideOf(m) !== null && !settled(m)));
  /** Before the match: who won the coin toss; the organizers toss for a match on a table (or again). */
  const tossNote = (m: Match) => {
    const x = tossOf(m);
    const canToss = canManage && !!m.tableId && tossRule.mode !== 'off';
    if (!x && !canToss) return null;
    return (
      <p className="match-note">
        {x && t(`tn_toss_short_${tossRule.decides}`, { name: sideName(tn, m.sides[x.winner]) })}{' '}
        {canToss && (
          <button type="button" className="btn-link" disabled={act.busy} onClick={() => void step('toss', { matchId: m.id })}>
            {x ? t('tn_toss_again') : t('tn_toss_btn')}
          </button>
        )}
      </p>
    );
  };
  const note = (m: Match) => {
    const rs = reports.filter((r) => r.matchId === m.id);
    if (m.bye) return null;
    if (!rs.length) return running && m.status === 'pending' && m.sides.every((s) => s.participantIds.length) ? tossNote(m) : null;
    if (disputes.includes(m.id)) {
      const a = lastOf(reports, m.id, 0)!;
      const b = lastOf(reports, m.id, 1)!;
      return (
        <p className="match-note disputed">
          ⚠ {t('tn_disputed')}: {a.name} {fmtSets(a.sets)} · {b.name} {fmtSets(b.sets)}
        </p>
      );
    }
    const staff = rs.find((r) => r.staff);
    if (staff) return <p className="match-note">{t('tn_entered_by', { name: staff.name })}</p>;
    const only = rs.at(-1)!;
    if (single && !lastOf(reports, m.id, only.side === 0 ? 1 : 0)) return <p className="match-note">{t('tn_entered_by', { name: only.name })}</p>;
    if (settled(m)) return <p className="match-note ok">✓ {t('tn_confirmed')}</p>;
    return <p className="match-note">{t('tn_awaiting', { name: only.name })}</p>;
  };
  const save = (matchId: string, sets: SetScore[]) =>
    step(canManage ? 'result' : 'report', { matchId, sets }).then((r) => r && setEditing(null));
  const clear = (matchId: string) => step('clear', { matchId }).then((r) => r && setEditing(null));
  const finish = () => (complete || confirm(t('tn_finish_confirm'))) && step('finish');
  const remove = () =>
    confirm(t('tn_t_delete_confirm', { name: tn.name })) &&
    act.run(() => api('DELETE', base)).then((r) => r && nav(`/e/${event.id}`));
  const props = {
    t: tn,
    tableName,
    editable,
    note,
    mineId: userId,
    editingId,
    setEditing,
    onSave: save,
    onClear: canManage ? clear : undefined,
  };
  // The viewer's match: the one on a table first, then a waiting one, then one awaiting confirmation.
  const myMatch = running
    ? tn.matches
        .filter((m) => !m.bye && m.sides.every((s) => s.participantIds.length) && sideOf(m) !== null && !settled(m))
        .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || Number(!!b.tableId) - Number(!!a.tableId) || a.round - b.round)[0]
    : undefined;

  return (
    <div className="stack">
      <BackLink to={`/e/${event.id}`} />
      <div className="row between">
        <div>
          <p className="muted small">
            <Link to={`/e/${event.id}`}>{event.name}</Link>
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
          <p className="muted small">{t(single ? 'rc_single_short' : 'rc_both_short')}</p>
        </div>
        <div className="row">
          {running ? (
            <span className="badge">{mode.roundByRound ? t('tn_round_n', { n: tn.round }) : t('tn_n_matches_left', { n: pending })}</span>
          ) : (
            <span className="badge badge-ok">{t('tn_finished')}</span>
          )}
        </div>
      </div>

      {myMatch && (
        <MyMatchCard
          t={tn}
          m={myMatch}
          side={sideOf(myMatch)!}
          reports={reports}
          toss={tossOf(myMatch)}
          rule={tossRule}
          tableName={tableName}
          busy={act.busy}
          onEnter={() => setEditing(myMatch.id)}
          onConfirm={(sets) => save(myMatch.id, sets)}
          onToss={() => void step('toss', { matchId: myMatch.id })}
        />
      )}
      {event.cup && <CupOver cup={event.cup} running={running} />}
      {running && res.data.queue && (
        <PlayQueue eventId={event.id} q={res.data.queue} canManage={canManage} onChange={() => void res.reload()} />
      )}
      {outcome === 'confirmed' && <div className="alert alert-ok">{t('tn_outcome_confirmed')}</div>}

      {canManage && disputes.length > 0 && (
        <Card className="card-accent">
          <h2>⚠ {t('tn_disputes_title')}</h2>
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
                        <button key={sd} className="btn btn-sm" disabled={act.busy} onClick={() => step('result', { matchId: mid, sets: r.sets })}>
                          {t('tn_accept', { name: r.name, score: fmtSets(r.sets) })}
                        </button>
                      );
                    })}
                    <button className="btn btn-sm btn-ghost" onClick={() => setEditing(mid)}>
                      {t('tn_enter_other')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {canManage && (
        <div className="row">
          {running && canStartNextRound(tn) && (
            <button className="btn btn-primary btn-big" disabled={act.busy || disputes.length > 0} onClick={() => step('next')}>
              {t('tn_next_round')}
            </button>
          )}
          {running ? (
            <button className={`btn ${complete ? 'btn-primary btn-big' : ''}`} disabled={act.busy} onClick={finish}>
              {t('tn_finish')}
            </button>
          ) : (
            <button className="btn" disabled={act.busy} onClick={() => step('reopen')}>
              {t('tn_reopen')}
            </button>
          )}
          {running && !event.cup && (
            <button className="btn btn-sm" onClick={() => setShowTables((v) => !v)}>
              {t('tn_tables_btn', { n: tn.tableIds.length })}
            </button>
          )}
        </div>
      )}
      {showTables && canManage && running && (
        <div className="people">
          {tables
            .filter((x) => x.active && (x.sport === (tn.sport ?? 'foosball') || tn.tableIds.includes(x.id)))
            .map((x) => {
              const on = tn.tableIds.includes(x.id);
              return (
                <button
                  key={x.id}
                  className={`chip ${on ? 'on' : ''}`}
                  disabled={act.busy}
                  onClick={() => step('tables', { tableIds: on ? tn.tableIds.filter((y) => y !== x.id) : [...tn.tableIds, x.id] })}
                >
                  {x.name}
                </button>
              );
            })}
        </div>
      )}

      <ErrorBox error={act.error} params={act.params} />
      {canManage && running && complete && <div className="alert alert-ok">{t('tn_all_played')}</div>}
      {canManage && running && !complete && mode.roundByRound && roundComplete(tn) && (
        <div className="alert alert-ok">{t('tn_round_done', { n: tn.round })}</div>
      )}
      {!canManage && running && <p className="muted small">{t(single ? 'rc_single_hint' : 'tn_view_only')}</p>}

      <div className={`tn-cols ${mode.bracket ? 'wide' : ''}`}>
        <Card>
          <h2>{t('tn_tab_matches')}</h2>
          {mode.bracket ? <Bracket {...props} /> : <RoundList {...props} latestFirst={mode.roundByRound} />}
        </Card>
        <Card>
          <h2>{mode.bracket ? t('tn_tab_places') : t('tn_tab_table')}</h2>
          <StandingsTable t={tn} />
        </Card>
      </div>

      {canManage && (
        <div className="row">
          <span className="grow" />
          <button className="btn btn-ghost" disabled={act.busy} onClick={remove}>
            {t('tn_t_delete')}
          </button>
        </div>
      )}
    </div>
  );
}
