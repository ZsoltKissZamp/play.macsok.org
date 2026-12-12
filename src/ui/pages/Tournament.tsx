// A tournament at an event: the wizard that starts it from the players who are here, and its
// page (matches, bracket, standings). Players enter their own match (the other side confirms
// or disputes it), organizers any match and settle disputes; everyone who sees the event
// follows it live.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { BarRes, PlayEventRes, TournamentRes } from '../../../shared/api';
import { isLocalId } from '../../../shared/cup';
import { endless, estimate, matchMinutes, usualRounds } from '../../../shared/engine/estimate';
import { MODES, modeById } from '../../../shared/engine/modes';
import { canStartNextRound, isComplete, roundComplete, validateInput, type NewTournamentInput } from '../../../shared/engine/tournament';
import {
  DEFAULT_OPTIONS,
  DEFAULT_SETTINGS,
  type Formation,
  type MatchSettings,
  type ModeId,
  type ModeOptions,
  type Match,
  type Player,
  type SetScore,
  type Tournament,
} from '../../../shared/engine/types';
import type { TeamForm } from '../../../shared/types';
import { api, noteServerTime, refreshMe } from '../../api';
import { useT } from '../../i18n';
import { BackLink, Card, ErrorBox, Loading, Steps } from '../components';
import { CupOver, PastLogin } from './Event';
import { fmtDuration } from '../format';
import { useAction, useMe, usePoll } from '../hooks';
import { PlayQueue } from '../PlayQueue';
import {
  Bracket,
  RoundList,
  SettingsForm,
  StandingsTable,
  settingsSummary,
  sideName,
  tournamentSummary,
} from '../tournament';
import { formationLabel, modeDesc, modeLabel } from '../tnWords';

// ------------------------------------------------------------------ the tournament page

type Reports = TournamentRes['reports'];
const fmtSets = (sets: SetScore[]) => sets.map((s) => `${s.a}:${s.b}`).join(', ');
const lastOf = (rs: Reports, matchId: string, side: 0 | 1) => rs.filter((r) => r.matchId === matchId && r.side === side).at(-1);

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
      noteServerTime(r.serverNow);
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
  const note = (m: Match) => {
    const rs = reports.filter((r) => r.matchId === m.id);
    if (!rs.length || m.bye) return null;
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
          <p className="muted small">{tournamentSummary(t, tn)}</p>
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
          tableName={tableName}
          busy={act.busy}
          onEnter={() => setEditing(myMatch.id)}
          onConfirm={(sets) => save(myMatch.id, sets)}
        />
      )}
      {event.cup && <CupOver cup={event.cup} running={running} />}
      {running && res.data.queue && (
        <PlayQueue eventId={event.id} q={res.data.queue} canManage={canManage} onChange={() => void res.reload()} />
      )}
      {outcome === 'disputed' && <div className="alert alert-warn">{t('tn_outcome_disputed')}</div>}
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
            .filter((x) => x.active)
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
      {!canManage && running && <p className="muted small">{t('tn_view_only')}</p>}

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

/** The player's own match on top: where to play, and entering or confirming its result. */
function MyMatchCard({
  t: tn,
  m,
  side,
  reports,
  tableName,
  busy,
  onEnter,
  onConfirm,
}: {
  t: Tournament;
  m: Match;
  side: 0 | 1;
  reports: Reports;
  tableName: (id: string | null) => string;
  busy: boolean;
  onEnter: () => void;
  onConfirm: (sets: SetScore[]) => void;
}) {
  const t = useT();
  const mine = lastOf(reports, m.id, side);
  const theirs = lastOf(reports, m.id, side === 0 ? 1 : 0);
  return (
    <Card className="card-accent">
      <p className="muted small">{t('tn_my_match')}</p>
      <h2>
        {sideName(tn, m.sides[0])} – {sideName(tn, m.sides[1])}
      </h2>
      {m.status === 'pending' && (
        <p>
          <b>{m.tableId ? t('tn_my_match_table', { table: tableName(m.tableId) }) : t('tn_my_match_wait')}</b>
        </p>
      )}
      {theirs && !mine ? (
        <>
          <p>{t('tn_other_reported', { name: theirs.name, score: fmtSets(theirs.sets) })}</p>
          <div className="row">
            <button className="btn btn-primary btn-big" disabled={busy} onClick={() => onConfirm(theirs.sets)}>
              {t('tn_confirm')}
            </button>
            <button className="btn btn-big" disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </button>
          </div>
        </>
      ) : mine ? (
        <p className="muted">{t('tn_reported_wait', { score: fmtSets(mine.sets) })}</p>
      ) : (
        m.status === 'pending' &&
        m.tableId && (
          <button className="btn btn-primary btn-big" disabled={busy} onClick={onEnter}>
            {t('tn_enter_result')}
          </button>
        )
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ the wizard

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Teams/units for a player count in a formation. */
const unitsFor = (n: number, f: Formation) => (f === 'fixed_pairs' || f === 'draw_pairs' ? Math.floor(n / 2) : n);
/** Matches played at the same time in one round. */
const matchesPerRound = (n: number, f: Formation) => (f === 'rotating' ? Math.floor(n / 4) : Math.floor(unitsFor(n, f) / 2));
/** The event's team form as the engine's formation. */
const formationOf = (x: TeamForm): Formation => (x === 'doubles' ? 'fixed_pairs' : x === 'dyp' ? 'draw_pairs' : 'single');

export function TournamentWizardPage() {
  const { id = '' } = useParams();
  const ev = usePoll(() => api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}`), [id], 0);
  const locId = ev.data?.event.locationId;
  // A booking's tournament is played on its table; the booker has no access to the bar's page.
  const cup = !!ev.data?.event.cup;
  const bar = usePoll(() => (locId && !cup ? api<BarRes>('GET', `/bar/${locId}`) : Promise.resolve(null)), [locId, cup], 0);
  if (ev.error || bar.error) return <ErrorBox error={ev.error ?? bar.error} />;
  if (!ev.data || (!bar.data && !cup)) return <Loading />;
  if (!ev.data.event.canManage) return <ErrorBox error="err_forbidden" />;
  const tables = cup ? ev.data.event.tables : bar.data!.location.tables.filter((x) => x.active);
  return <Wizard res={ev.data} tablesAll={tables} />;
}

function Wizard({ res, tablesAll }: { res: PlayEventRes; tablesAll: Array<{ id: string; name: string }> }) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  const ev = res.event;
  const people = (ev.participants ?? []).filter((p) => p.status === 'registered' || p.status === 'waitlist');
  const here = people.filter((p) => p.checkedIn);
  const [selected, setSelected] = useState<string[]>(() => here.map((p) => p.userId));
  const [mode, setMode] = useState<ModeId>(ev.mode ?? 'swiss');
  const [formation, setFormation] = useState<Formation>(formationOf(ev.teamForm));
  const [options, setOptions] = useState<ModeOptions>(DEFAULT_OPTIONS);
  // Pairs that named each other at sign-up.
  const [pairs, setPairs] = useState<Array<[string, string]>>(() => {
    const out: Array<[string, string]> = [];
    for (const p of here)
      if (p.partnerConfirmed && p.partnerId && p.userId < p.partnerId && here.some((x) => x.userId === p.partnerId))
        out.push([p.userId, p.partnerId]);
    return out;
  });
  const [pickFirst, setPickFirst] = useState<string | null>(null);
  const [tableIds, setTableIds] = useState<string[]>(() => (ev.tables.length ? ev.tables.map((x) => x.id) : tablesAll.map((x) => x.id)));
  const [settings, setSettings] = useState<MatchSettings>(DEFAULT_SETTINGS);
  const [name, setName] = useState('');
  /** For the estimate: what the organizer set, else a guess from the rules and the players. */
  const [perMatch, setPerMatch] = useState<number | null>(null);
  const [roundsToPlay, setRoundsToPlay] = useState<number | null>(null);
  const [step, setStep] = useState(0);
  /** The steps one could not go on from: what is wrong shows there. */
  const [tried, setTried] = useState<number[]>([]);
  const top = useRef<HTMLHeadingElement>(null);

  const byId = useMemo(() => new Map(people.map((p) => [p.userId, p])), [people]);
  const def = modeById(mode);
  const fm: Formation = def.formations.includes(formation) ? formation : def.formations[0];
  const chosen: Player[] = selected
    .map((uid) => byId.get(uid))
    .filter((p) => !!p)
    .map((p) => ({ id: p!.userId, name: p!.name, level: null, position: 'any', archived: false, createdAt: 0 }));
  const n = chosen.length;
  const nth = ev.tournaments.length ? ` #${ev.tournaments.length + 1}` : '';
  const finalName = name.trim() || (ev.cup ? modeLabel(t, mode) + nth : ev.tournaments.length ? `${ev.name} – ${modeLabel(t, mode)} #${ev.tournaments.length + 1}` : ev.name);
  const validPairs = pairs.filter(([a, b]) => selected.includes(a) && selected.includes(b));
  const input: NewTournamentInput = {
    name: finalName,
    eventId: ev.id,
    mode,
    formation: fm,
    players: chosen,
    pairs: fm === 'fixed_pairs' ? validPairs : undefined,
    tableIds,
    settings,
    options,
  };
  const problem = validateInput(input);
  const toggle = (uid: string) => setSelected((s) => (s.includes(uid) ? s.filter((x) => x !== uid) : [...s, uid]));
  const move = (i: number, d: -1 | 1) =>
    setSelected((s) => {
      const a = s.slice();
      const j = i + d;
      if (j < 0 || j >= a.length) return s;
      [a[i], a[j]] = [a[j], a[i]];
      return a;
    });
  const paired = new Set(validPairs.flat());
  const clickPair = (uid: string) => {
    if (!pickFirst) return setPickFirst(uid);
    if (pickFirst !== uid) setPairs((ps) => [...ps, [pickFirst, uid]]);
    setPickFirst(null);
  };
  const drawRest = () => {
    const rest = chosen
      .filter((p) => !paired.has(p.id))
      .map((p) => p.id)
      .sort(() => Math.random() - 0.5);
    const extra: Array<[string, string]> = [];
    for (let i = 0; i + 1 < rest.length; i += 2) extra.push([rest[i], rest[i + 1]]);
    setPairs((ps) => [...ps, ...extra]);
  };
  const perRound = matchesPerRound(n, fm);
  const minutes = perMatch ?? matchMinutes(settings);
  const rounds = roundsToPlay ?? usualRounds(mode, unitsFor(n, fm));
  // Only on the step that shows it, and not on every poll or key press in the name.
  const est = useMemo(
    () => (step === 2 ? estimate(input, rounds) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [step, rounds, mode, fm, selected, pairs, tableIds, settings, options],
  );
  const waiting = Math.max(0, perRound - tableIds.length);
  const start = () =>
    act
      .run(() =>
        api<TournamentRes>('POST', `/events/${ev.id}/tournaments`, {
          name: finalName,
          mode,
          formation: fm,
          playerIds: selected,
          pairs: input.pairs,
          tableIds,
          settings,
          options,
        }),
      )
      .then((r) => r && nav(`/e/${ev.id}/t/${r.tournament.id}`));

  // The steps: who plays, how, and on what with what rules. One goes on only over good ones.
  const titles = [t('tn_step_players'), t('tn_step_system'), t(ev.cup ? 'tn_wiz_rules' : 'tn_step_rules')];
  const least = Math.min(...MODES.map((m) => m.minParticipants));
  const problems = [
    n < least ? { key: 'err_min_players' as const, params: { n: least } } : null,
    problem && problem.key !== 'err_no_table' ? problem : null,
    problem,
  ];
  const go = (i: number) => {
    const first = problems.findIndex((x, k) => k < i && x);
    const to = first < 0 ? i : first;
    if (first >= 0) setTried((x) => [...new Set([...x, first])]);
    if (to === step) return;
    setStep(to);
    // After the new step is drawn: from its top.
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  const shown = tried.includes(step) || step === 2 ? problems[step] : null;

  return (
    <div className="stack">
      <BackLink to={`/e/${ev.id}`} />
      <div>
        <p className="muted small">
          <Link to={`/e/${ev.id}`}>{ev.name}</Link>
        </p>
        <h1>{t('tn_new_tournament')}</h1>
      </div>
      <Steps titles={titles} step={step} bad={(i) => tried.includes(i) && !!problems[i]} onGo={go} />
      <h2 ref={top} tabIndex={-1} className="step-title">
        {titles[step]}
      </h2>

      {step === 0 && (
        <>
          <div className="tn-cols">
            <Card>
              <div className="row between">
                <h2>
                  {t('tn_wiz_who_plays')} <span className="badge badge-ok">{n}</span>
                </h2>
                <button className="btn btn-sm btn-ghost" onClick={() => setSelected(here.map((p) => p.userId))}>
                  {t('tn_wiz_here')}
                </button>
              </div>
              {here.length === 0 && <div className="alert alert-warn">{t('tn_wiz_nobody_here')}</div>}
              <div className="people">
                {people.map((p) => (
                  <button key={p.userId} className={`chip ${selected.includes(p.userId) ? 'on' : ''}`} onClick={() => toggle(p.userId)}>
                    {selected.includes(p.userId) ? '✓ ' : ''}
                    {p.name}
                    {!p.checkedIn && <span className="tag">{t('tn_wiz_not_here')}</span>}
                  </button>
                ))}
              </div>
              <p className="muted small">{t(ev.cup ? 'cup_players_hint' : 'tn_wiz_add_hint')}</p>
            </Card>
            <Card>
              <h2>{t('tn_wiz_order')}</h2>
              <div className="seg">
                <button className={options.seeding === 'random' ? 'on' : ''} onClick={() => setOptions({ ...options, seeding: 'random' })}>
                  {t('tn_order_random')}
                </button>
                <button className={options.seeding === 'order' ? 'on' : ''} onClick={() => setOptions({ ...options, seeding: 'order' })}>
                  {t('tn_order_strength')}
                </button>
              </div>
              {options.seeding === 'order' ? (
                <table className="tn-table">
                  <tbody>
                    {chosen.map((p, i) => (
                      <tr key={p.id}>
                        <td>{i + 1}.</td>
                        <td>{p.name}</td>
                        <td className="num">
                          <button className="btn btn-sm btn-ghost" onClick={() => move(i, -1)} disabled={i === 0}>
                            ▲
                          </button>
                          <button className="btn btn-sm btn-ghost" onClick={() => move(i, 1)} disabled={i === n - 1}>
                            ▼
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted small">{t('tn_wiz_order_hint')}</p>
              )}
            </Card>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <div className="mode-grid">
            {MODES.map((m) => {
              const f = m.formations.includes(formation) ? formation : m.formations[0];
              const units = unitsFor(n, f);
              const sizeProblem = units >= m.minParticipants ? m.sizeProblem?.(units) : null;
              const ok = units >= m.minParticipants && !sizeProblem;
              return (
                <button key={m.id} className={`mode ${mode === m.id ? 'on' : ''}`} disabled={!ok} onClick={() => setMode(m.id)}>
                  <h3>{modeLabel(t, m.id)}</h3>
                  <p>{modeDesc(t, m.id)}</p>
                  <p>
                    {ok ? (
                      <span className="badge badge-ok">{t(f === 'single' || f === 'rotating' ? 'tn_n_players' : 'tn_n_pairs', { n: units })}</span>
                    ) : (
                      <span className="badge badge-warn">
                        {sizeProblem ? t('tn_size_bad', { n: units }) : t('tn_min_needed', { n: m.minParticipants })}
                      </span>
                    )}{' '}
                    <span className="badge">{m.roundByRound ? t('tn_badge_per_round') : t('tn_badge_full')}</span>
                  </p>
                </button>
              );
            })}
          </div>

          <div className="tn-cols">
            <Card>
              <h2>{t('tn_wiz_teams')}</h2>
              <div className="people">
                {def.formations.map((f) => (
                  <button key={f} className={`chip ${fm === f ? 'on' : ''}`} onClick={() => setFormation(f)}>
                    {formationLabel(t, f)}
                  </button>
                ))}
              </div>
              {fm === 'draw_pairs' && <p className="muted small">{t('tn_draw_pairs_hint')}</p>}
              {fm === 'rotating' && <p className="muted small">{t('tn_rotating_hint')}</p>}
              {fm === 'fixed_pairs' && (
                <div className="stack">
                  <p className="muted small">{t('tn_pairs_click_hint')}</p>
                  <div className="people">
                    {chosen
                      .filter((p) => !paired.has(p.id))
                      .map((p) => (
                        <button key={p.id} className={`chip ${pickFirst === p.id ? 'on' : ''}`} onClick={() => clickPair(p.id)}>
                          {p.name}
                        </button>
                      ))}
                  </div>
                  <div className="row">
                    <button className="btn btn-sm" onClick={drawRest} disabled={chosen.length - paired.size < 2}>
                      {t('tn_pairs_draw_rest')}
                    </button>
                    <button className="btn btn-sm btn-ghost" onClick={() => setPairs([])} disabled={!pairs.length}>
                      {t('tn_pairs_clear')}
                    </button>
                  </div>
                  <ul className="list">
                    {validPairs.map(([a, b], i) => (
                      <li key={i} className="row between">
                        <span>
                          {byId.get(a)?.name} / {byId.get(b)?.name}
                        </span>
                        <button className="btn btn-sm btn-ghost" onClick={() => setPairs((ps) => ps.filter((x) => x !== validPairs[i]))}>
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
            <Card>
              <h2>{t('tn_mode_settings', { mode: modeLabel(t, mode) })}</h2>
              {mode === 'round_robin' && (
                <>
                  <div className="row between">
                    <span>{t('tn_groups_count')}</span>
                    <select name="groups" value={options.groups} onChange={(e) => setOptions({ ...options, groups: Number(e.target.value) })}>
                      {[1, 2, 3, 4].map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="check">
                    <input name="doubleRound" type="checkbox" checked={options.doubleRound} onChange={(e) => setOptions({ ...options, doubleRound: e.target.checked })} />
                    {t('tn_double_round')}
                  </label>
                </>
              )}
              {mode === 'elimination' && (
                <label className="check">
                  <input name="thirdPlace" type="checkbox" checked={options.thirdPlace} onChange={(e) => setOptions({ ...options, thirdPlace: e.target.checked })} />
                  {t('tn_third_place')}
                </label>
              )}
              {mode === 'last_one_standing' && (
                <div className="row between">
                  <span>{t('tn_lives_count')}</span>
                  <select name="lives" value={options.lives} onChange={(e) => setOptions({ ...options, lives: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {['swiss', 'rounds', 'monster_dyp'].includes(mode) && <p className="muted small">{t('tn_no_options')}</p>}
              {mode === 'double_elimination' && <p className="muted small">{t('tn_de_hint')}</p>}
              {mode === 'whist' && (
                <p className="muted small">
                  {t('tn_whist_hint', { n: n % 4 === 1 ? n : n - 1 })} {n % 4 === 1 ? t('tn_whist_rest') : ''}
                </p>
              )}
            </Card>
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <div className="tn-cols">
            {!ev.cup && (<Card>
              <h2>{t('tn_wiz_tables')}</h2>
              <div className="people">
                {tablesAll.map((x) => (
                  <button
                    key={x.id}
                    className={`chip ${tableIds.includes(x.id) ? 'on' : ''}`}
                    onClick={() => setTableIds((ids) => (ids.includes(x.id) ? ids.filter((y) => y !== x.id) : [...ids, x.id]))}
                  >
                    {x.name}
                  </button>
                ))}
              </div>
              <p className="muted small">
                {t('tn_tables_hint', { matches: perRound, tables: tableIds.length })}
                {waiting > 0 ? ` ${t('tn_tables_wait', { n: waiting })}` : ''}
                {tableIds.length > perRound && perRound > 0 ? ` ${t('tn_tables_idle', { n: tableIds.length - perRound })}` : ''}
              </p>
            </Card>)}
            <Card>
              <h2>{t('tn_wiz_rules')}</h2>
              <SettingsForm value={settings} onChange={setSettings} usesPoints={def.usesPoints} allowsDraw={def.allowsDraw} />
            </Card>
          </div>

          {est && (
            <Card>
              <h2>{t('tn_est_title')}</h2>
              <p className="big-text" role="status">
                <b>{t('tn_est_about', { time: fmtDuration(t, est.turns * minutes) })}</b>
              </p>
              <p className="muted small">{t('tn_est_sum', { matches: est.matches, tables: tableIds.length })}</p>
              <div className="form-row">
                {endless(input) && (
                  <label>
                    {t('tn_est_rounds')}
                    <select name="estRounds" value={rounds} onChange={(e) => setRoundsToPlay(Number(e.target.value))}>
                      {upTo(15).map((x) => (
                        <option key={x} value={x}>
                          {x}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  {t('tn_est_match')}
                  <select name="estMatch" value={minutes} onChange={(e) => setPerMatch(Number(e.target.value))}>
                    {upTo(60).map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="muted small">{t('tn_est_hint')}</p>
            </Card>
          )}

          <Card>
            <label>
              {t('tn_wiz_name')}
              <input autoComplete="off" name="name" placeholder={finalName} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </label>
            <p className="muted small">
              {modeLabel(t, mode)} · {formationLabel(t, fm)} · {settingsSummary(t, settings)} · {n}
            </p>
          </Card>
        </>
      )}

      {shown && (
        <div className="alert alert-warn" role="alert">
          {t(shown.key, shown.params)}
        </div>
      )}
      <ErrorBox error={act.error} params={act.params} />
      <div className="row">
        {step > 0 && (
          <button type="button" className="btn" onClick={() => go(step - 1)}>
            ← {t('back')}
          </button>
        )}
        {/* Keyed: a double tap on "Next" must not land on "Start". */}
        {step < 2 ? (
          <button key="next" type="button" className="btn btn-primary" onClick={() => go(step + 1)}>
            {t('ev_next')} →
          </button>
        ) : (
          <button key="start" type="button" className="btn btn-primary" disabled={!!problem || act.busy} onClick={start}>
            {t('tn_start_tournament')}
          </button>
        )}
        <Link className="btn btn-ghost" to={`/e/${ev.id}`}>
          {t('cancel')}
        </Link>
      </div>
    </div>
  );
}
