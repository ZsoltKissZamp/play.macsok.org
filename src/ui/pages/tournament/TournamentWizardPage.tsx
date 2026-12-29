// The wizard that starts a tournament from the players who are here.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { BarRes, PlayEventRes, TournamentRes } from '../../../../shared/api';
import { endless, endsLate, estimate, matchMinutes, usualRounds } from '../../../../shared/engine/estimate';
import { modeById, MODES } from '../../../../shared/engine/modes';
import { type NewTournamentInput, validateInput } from '../../../../shared/engine/tournament';
import {
  DEFAULT_OPTIONS,
  type Formation,
  type MatchSettings,
  type ModeId,
  type ModeOptions,
  type Player,
  TOSS_DECIDES,
  TOSS_MODES,
  type TossRule,
} from '../../../../shared/engine/types';
import { settingsFor } from '../../../../shared/engine/sports';
import type { Sport, TeamForm } from '../../../../shared/types';
import { api, serverNow } from '../../../api';
import { useT } from '../../../i18n';
import { BackLink, Card, ErrorBox, Loading, SportLabel, Steps, useSports } from '../../components';
import { PageError } from '../../components/NotFound';
import { fmtDateTime, fmtDuration, fmtTime } from '../../lib/format';
import { useAction, usePageTitle, usePoll } from '../../lib/hooks';
import { formationLabel, modeDesc, modeLabel } from '../../tournament/labels';
import { SettingsForm, settingsSummary, TablePicker } from '../../tournament';
import { type Choices, dropDraft, playersNow, readDraft, saveDraft } from './draft';
import { Icon } from '../../components/Icon';

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Teams/units for a player count in a formation. */
const unitsFor = (n: number, f: Formation) => (f === 'fixed_pairs' || f === 'draw_pairs' ? Math.floor(n / 2) : n);

/** Matches played at the same time in one round. */
const matchesPerRound = (n: number, f: Formation) => (f === 'rotating' ? Math.floor(n / 4) : Math.floor(unitsFor(n, f) / 2));

/** The event's team form as the engine's formation. */
const formationOf = (x: TeamForm): Formation => (x === 'doubles' ? 'fixed_pairs' : x === 'dyp' ? 'draw_pairs' : 'single');

export function TournamentWizardPage() {
  const t = useT();
  const { id = '' } = useParams();
  const ev = usePoll(() => api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}`), [id], 0);
  const locId = ev.data?.event.locationId;
  // A booking's tournament is played on its table; the booker has no access to the bar's page.
  const cup = !!ev.data?.event.cup;
  const bar = usePoll(() => (locId && !cup ? api<BarRes>('GET', `/bar/${locId}`) : Promise.resolve(null)), [locId, cup], 0);
  usePageTitle(t('tn_new_tournament'), ev.data?.event.name);
  /** Started over: how many times. */
  const [again, setAgain] = useState(0);
  const failed = ev.error ?? bar.error;
  if (failed) return <PageError error={failed} why={t('ev_not_found')} />;
  if (!ev.data || (!bar.data && !cup)) return <Loading />;
  if (!ev.data.event.canManage) return <PageError error="err_forbidden" />;
  const tables = cup ? ev.data.event.tables : bar.data!.location.tables.filter((x) => x.active);
  return <Wizard key={`${id} ${again}`} res={ev.data} tablesAll={tables} onAgain={() => setAgain(again + 1)} />;
}

/**
 * Who plays, then a summary of what it starts with: enough for the usual tournament. "Change" leads
 * through all of it: the system, the tables and the rules.
 */
function Wizard({ res, tablesAll, onAgain }: { res: PlayEventRes; tablesAll: Array<{ id: string; name: string; sport: Sport }>; onAgain: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  const ev = res.event;
  const people = (ev.participants ?? []).filter((p) => p.status === 'registered' || p.status === 'waitlist');
  const here = people.filter((p) => p.checkedIn);
  const hereIds = here.map((p) => p.userId);
  /** Left half-done in this browser: goes on from there. */
  const [draft] = useState(() => readDraft(ev.id));
  const [resumed, setResumed] = useState(!!draft);
  const [selected, setSelected] = useState<string[]>(() => (draft ? playersNow(draft, people.map((p) => p.userId), hereIds) : hereIds));
  const [mode, setMode] = useState<ModeId>(draft?.mode ?? ev.mode ?? 'swiss');
  const [formation, setFormation] = useState<Formation>(draft?.formation ?? formationOf(ev.teamForm));
  const [options, setOptions] = useState<ModeOptions>({ ...DEFAULT_OPTIONS, ...draft?.options });
  // Pairs that named each other at sign-up.
  const [pairs, setPairs] = useState<Array<[string, string]>>(() => {
    if (draft) return draft.pairs;
    const out: Array<[string, string]> = [];
    for (const p of here)
      if (p.partnerConfirmed && p.partnerId && p.userId < p.partnerId && here.some((x) => x.userId === p.partnerId))
        out.push([p.userId, p.partnerId]);
    return out;
  });
  const [pickFirst, setPickFirst] = useState<string | null>(null);
  // One sport at a time: its tables, and its usual rules. First the sport the event has the most tables of.
  const offered = ev.tables.length ? ev.tables : tablesAll;
  const tablesOf = (x: Sport) => (offered.some((y) => y.sport === x) ? offered : tablesAll).filter((y) => y.sport === x).map((y) => y.id);
  const sportList = useSports().ids;
  const sports = sportList.filter((x) => tablesAll.some((y) => y.sport === x));
  const [sport, setSport] = useState<Sport>(() => (draft && sports.includes(draft.sport) ? draft.sport : [...sportList].sort((a, b) => offered.filter((x) => x.sport === b).length - offered.filter((x) => x.sport === a).length)[0]));
  const [tableIds, setTableIds] = useState<string[]>(() =>
    draft?.sport === sport ? draft.tableIds.filter((x) => tablesAll.some((y) => y.id === x && y.sport === sport)) : tablesOf(sport),
  );
  const [settings, setSettings] = useState<MatchSettings>(() => ({ ...settingsFor(sport), ...(draft?.sport === sport ? draft.settings : {}) }));
  const chooseSport = (x: Sport) => {
    if (x === sport) return;
    setSport(x);
    setTableIds(tablesOf(x));
    setSettings(settingsFor(x));
    setPerMatch(null);
  };
  const [name, setName] = useState(draft?.name ?? '');
  /** The coin toss before the matches: none, unless the organizer asks for it. */
  const [toss, setToss] = useState<TossRule>(draft?.toss ?? { mode: 'off', decides: 'choice' });
  /** For the estimate: what the organizer set, else a guess from the rules and the players. */
  const [perMatch, setPerMatch] = useState<number | null>(draft?.perMatch ?? null);
  const [roundsToPlay, setRoundsToPlay] = useState<number | null>(draft?.rounds ?? null);
  /** All the steps, not only the summary. */
  const [full, setFull] = useState(draft?.full ?? false);
  const [step, setStep] = useState(draft?.step ?? 0);
  /** The steps one could not go on from: what is wrong shows there. */
  const [tried, setTried] = useState<number[]>([]);
  const top = useRef<HTMLHeadingElement>(null);

  // Kept as it is changed; what is only looked at is not worth going back to.
  const choices = JSON.stringify({ selected, mode, formation, options, pairs, sport, tableIds, settings, name, toss, perMatch, rounds: roundsToPlay } satisfies Choices);
  const untouched = useRef(draft ? null : choices);
  const started = useRef(false);
  const wasHere = hereIds.join();
  useEffect(() => {
    if (started.current) return;
    if (choices === untouched.current) dropDraft(ev.id);
    else saveDraft(ev.id, { ...(JSON.parse(choices) as Choices), here: wasHere ? wasHere.split(',') : [], full, step });
  }, [ev.id, choices, wasHere, full, step]);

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
    sport,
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
  const minutes = perMatch ?? matchMinutes(settings, sport);
  const rounds = roundsToPlay ?? usualRounds(mode, unitsFor(n, fm));
  // Only on the step that shows it, and not on every poll or key press in the name.
  const steps = full ? (['players', 'system', 'rules'] as const) : (['players', 'summary'] as const);
  const view = steps[Math.min(step, steps.length - 1)];
  const last = step >= steps.length - 1;
  const est = useMemo(
    () => (last ? estimate(input, rounds) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [last, rounds, mode, fm, selected, pairs, tableIds, settings, options],
  );
  const late = est && endsLate(est.turns * minutes, ev, serverNow());
  const clock = (at: number) => (new Date(at).toDateString() === new Date(late || at).toDateString() ? fmtTime(t, at) : fmtDateTime(t, at));
  const waiting = Math.max(0, perRound - tableIds.length);
  const start = () => {
    // Until the tournament's page is drawn the button is still here: a second tap is not a second tournament.
    if (started.current) return;
    return act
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
          toss,
        }),
      )
      .then((r) => {
        if (!r) return;
        started.current = true;
        dropDraft(ev.id);
        nav(`/e/${ev.id}/t/${r.tournament.id}`);
      });
  };

  // The steps: who plays, how, and on what with what rules. One goes on only over good ones.
  const titleOf = { players: t('tn_step_players'), summary: t('tn_step_summary'), system: t('tn_step_system'), rules: t(ev.cup ? 'tn_wiz_rules' : 'tn_step_rules') };
  const least = Math.min(...MODES.map((m) => m.minParticipants));
  const problemOf = {
    players: n < least ? { key: 'err_min_players' as const, params: { n: least } } : null,
    system: problem && problem.key !== 'err_no_table' ? problem : null,
    summary: problem,
    rules: problem,
  };
  const problems = steps.map((x) => problemOf[x]);
  const go = (i: number) => {
    const first = problems.findIndex((x, k) => k < i && x);
    const to = first < 0 ? i : first;
    if (first >= 0) setTried((x) => [...new Set([...x, first])]);
    if (to === step) return;
    show(to);
  };
  const show = (to: number) => {
    setResumed(false);
    setStep(to);
    // After the new step is drawn: from its top.
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  const change = () => {
    setFull(true);
    show(1);
  };
  const shown = tried.includes(step) || last ? problems[step] : null;

  return (
    <div className="stack">
      <BackLink to={`/e/${ev.id}`} />
      <div>
        <p className="muted small">
          <Link className="link-line" to={`/e/${ev.id}`}>{ev.name}</Link>
        </p>
        <h1>{t('tn_new_tournament')}</h1>
      </div>
      <Steps titles={steps.map((x) => titleOf[x])} step={step} bad={(i) => tried.includes(i) && !!problems[i]} onGo={go} />
      <h2 ref={top} tabIndex={-1} className="step-title">
        {titleOf[view]}
      </h2>
      {resumed && (
        <div className="alert alert-ok row between" role="status">
          <span>{t('tn_draft_on')}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              started.current = true; // not saved again on the way out
              dropDraft(ev.id);
              onAgain();
            }}
          >
            {t('tn_draft_drop')}
          </button>
        </div>
      )}

      {view === 'players' && (
        <>
          {sports.length > 1 && (
            <Card>
              <h2>{t('tbl_sport')}</h2>
              <div className="people" role="group" aria-label={t('tbl_sport')}>
                {sports.map((x) => (
                  <button key={x} type="button" className={`chip ${sport === x ? 'on' : ''}`} aria-pressed={sport === x} onClick={() => chooseSport(x)}>
                    <SportLabel sport={x} />
                  </button>
                ))}
              </div>
              <p className="muted small">{t('tn_wiz_sport_hint')}</p>
            </Card>
          )}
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
                  <button key={p.userId} type="button" className={`chip ${selected.includes(p.userId) ? 'on' : ''}`} aria-pressed={selected.includes(p.userId)} onClick={() => toggle(p.userId)}>
                    {selected.includes(p.userId) && <Icon name="check" />}
                    {p.name}
                    {!p.checkedIn && <span className="tag">{t('tn_wiz_not_here')}</span>}
                  </button>
                ))}
              </div>
              <p className="muted small">{t(ev.cup ? 'cup_players_hint' : 'tn_wiz_add_hint')}</p>
            </Card>
            <details className="card">
              <summary>
                {t('tn_wiz_order')} <span className="muted fold-now">{t(options.seeding === 'order' ? 'tn_order_strength' : 'tn_order_random')}</span>
              </summary>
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
                          <button type="button" className="btn btn-sm btn-ghost" aria-label={t('tn_move_up', { name: p.name })} onClick={() => move(i, -1)} disabled={i === 0}>
                            <Icon name="up" />
                          </button>
                          <button type="button" className="btn btn-sm btn-ghost" aria-label={t('tn_move_down', { name: p.name })} onClick={() => move(i, 1)} disabled={i === n - 1}>
                            <Icon name="down" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted small">{t('tn_wiz_order_hint')}</p>
              )}
            </details>
          </div>
        </>
      )}
      {view === 'summary' && (
        <Card>
          <h3>{finalName}</h3>
          <dl className="facts wizard-facts">
            <dt>{t('tn_step_players')}</dt>
            <dd>
              <b>{n}</b>
              <br />
              <span className="muted small">
                {fm === 'fixed_pairs' && validPairs.length ? validPairs.map(([a, b]) => `${byId.get(a)?.name} / ${byId.get(b)?.name}`).join(', ') : chosen.map((p) => p.name).join(', ')}
              </span>
            </dd>
            <dt>{t('tn_step_system')}</dt>
            <dd>
              <b>{modeLabel(t, mode)}</b> · {formationLabel(t, fm)}
              <br />
              <span className="muted small">{modeDesc(t, mode)}</span>
            </dd>
            <dt>{t('tn_wiz_tables')}</dt>
            <dd>{tablesAll.filter((x) => tableIds.includes(x.id)).map((x) => x.name).join(', ') || '–'}</dd>
            <dt>{t('tn_wiz_rules')}</dt>
            <dd>
              {settingsSummary(t, settings, sport)}
              {toss.mode !== 'off' && ` · ${t('tn_toss_title')}`}
            </dd>
            {est && (
              <>
                <dt>{t('tn_est_title')}</dt>
                <dd>
                  <b>{t('tn_est_about', { time: fmtDuration(t, est.turns * minutes) })}</b>
                  {endless(input) && (
                    <>
                      <br />
                      <span className="muted small">
                        {t('tn_est_rounds')}: {rounds}
                      </span>
                    </>
                  )}
                </dd>
              </>
            )}
          </dl>
          {late && <div className="alert alert-warn">{t('tn_est_late', { end: clock(late), until: clock(ev.endsAt) })}</div>}
          <button type="button" className={`btn self-start ${problem ? 'btn-primary' : ''}`} onClick={change}>
            {t('tn_change')}
          </button>
        </Card>
      )}
      {view === 'system' && (
        <>
          <div className="mode-grid">
            {MODES.map((m) => {
              const f = m.formations.includes(formation) ? formation : m.formations[0];
              const units = unitsFor(n, f);
              const sizeProblem = units >= m.minParticipants ? m.sizeProblem?.(units) : null;
              const ok = units >= m.minParticipants && !sizeProblem;
              return (
                <button key={m.id} className={`mode ${mode === m.id ? 'on' : ''}`} aria-pressed={mode === m.id} disabled={!ok} onClick={() => setMode(m.id)}>
                  <h3>{modeLabel(t, m.id)}</h3>
                  <p className="mode-desc">{modeDesc(t, m.id)}</p>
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
                        <button type="button" className="btn btn-sm btn-ghost" aria-label={`${t('ev_remove')}: ${byId.get(a)?.name} / ${byId.get(b)?.name}`} onClick={() => setPairs((ps) => ps.filter((x) => x !== validPairs[i]))}>
                          <Icon name="close" />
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
              {mode === 'elimination' && unitsFor(n, fm) >= 4 && (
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
              {(['swiss', 'rounds', 'monster_dyp'].includes(mode) || (mode === 'elimination' && unitsFor(n, fm) < 4)) && <p className="muted small">{t('tn_no_options')}</p>}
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
      {view === 'rules' && (
        <>
          <div className="tn-cols">
            {!ev.cup && (<Card>
              <h2>{t('tn_wiz_tables')}</h2>
              <TablePicker
                tables={tablesAll.filter((x) => x.sport === sport).map((x) => ({ ...x, held: ev.tables.some((y) => y.id === x.id) }))}
                value={tableIds}
                onChange={setTableIds}
              />
              <p className="muted small">
                {t('tn_tables_hint', { matches: perRound, tables: tableIds.length })}
                {waiting > 0 ? ` ${t('tn_tables_wait', { n: waiting })}` : ''}
                {tableIds.length > perRound && perRound > 0 ? ` ${t('tn_tables_idle', { n: tableIds.length - perRound })}` : ''}
              </p>
            </Card>)}
            <Card>
              <h2>{t('tn_wiz_rules')}</h2>
              <SettingsForm sport={sport} value={settings} onChange={setSettings} usesPoints={def.usesPoints} allowsDraw={def.allowsDraw} />
            </Card>
            <details className="card">
              <summary>
                {t('tn_toss_title')} <span className="muted fold-now">{t(`tn_toss_mode_${toss.mode}`)}</span>
              </summary>
              <div className="form-row">
                <label>
                  {t('tn_toss_mode')}
                  <select name="tossMode" value={toss.mode} onChange={(e) => setToss({ ...toss, mode: e.target.value as TossRule['mode'] })}>
                    {TOSS_MODES.map((x) => (
                      <option key={x} value={x}>
                        {t(`tn_toss_mode_${x}`)}
                      </option>
                    ))}
                  </select>
                </label>
                {toss.mode !== 'off' && (
                  <label>
                    {t('tn_toss_decides')}
                    <select name="tossDecides" value={toss.decides} onChange={(e) => setToss({ ...toss, decides: e.target.value as TossRule['decides'] })}>
                      {TOSS_DECIDES.map((x) => (
                        <option key={x} value={x}>
                          {t(`tn_toss_dec_${x}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <p className="muted small">{t(`tn_toss_about_${toss.mode}`)}</p>
            </details>
          </div>

          {est && (
            <Card>
              <h2>{t('tn_est_title')}</h2>
              <p className="big-text" role="status">
                <b>{t('tn_est_about', { time: fmtDuration(t, est.turns * minutes) })}</b>
              </p>
              <p className="muted small">{t('tn_est_sum', { matches: est.matches, tables: tableIds.length })}</p>
              {late && (
                <div className="alert alert-warn" role="status">
                  {t('tn_est_late', { end: clock(late), until: clock(ev.endsAt) })}
                </div>
              )}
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
              {modeLabel(t, mode)} · {formationLabel(t, fm)} · {settingsSummary(t, settings, sport)} · {n}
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
      {/* On a phone it stays at the bottom: the way on is in reach from anywhere on a long step. */}
      <div className="row wizard-bar">
        {step > 0 && (
          <button type="button" className="btn" onClick={() => go(step - 1)}>
            <Icon name="back" /> {t('back')}
          </button>
        )}
        {/* Keyed: a double tap on "Next" must not land on "Start". */}
        {!last ? (
          <button key="next" type="button" className="btn btn-primary" onClick={() => go(step + 1)}>
            {t('ev_next')} <Icon name="forward" />
          </button>
        ) : (
          <button key="start" type="button" className="btn btn-primary" disabled={!!problem || act.busy} onClick={start}>
            <Icon name="play" /> {t('tn_start_tournament')}
          </button>
        )}
        <Link className="btn btn-ghost wizard-cancel" to={`/e/${ev.id}`}>
          {t('cancel')}
        </Link>
      </div>
    </div>
  );
}
