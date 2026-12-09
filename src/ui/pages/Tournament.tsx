// A tournament at an event: the wizard that starts it from the players who are here, and its
// page (matches, bracket, standings). Organizers enter results; everyone who sees the event
// can follow it.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { BarRes, PlayEventRes, TournamentRes } from '../../../shared/api';
import { MODES, modeById } from '../../../shared/engine/modes';
import { canStartNextRound, isComplete, roundComplete, validateInput, type NewTournamentInput } from '../../../shared/engine/tournament';
import {
  DEFAULT_OPTIONS,
  DEFAULT_SETTINGS,
  type Formation,
  type MatchSettings,
  type ModeId,
  type ModeOptions,
  type Player,
  type SetScore,
} from '../../../shared/engine/types';
import type { TeamForm } from '../../../shared/types';
import { api, noteServerTime } from '../../api';
import { useT } from '../../i18n';
import { Card, ErrorBox, Loading } from '../components';
import { useAction, useMe, usePoll } from '../hooks';
import {
  Bracket,
  RoundList,
  SettingsForm,
  StandingsTable,
  formationLabel,
  modeDesc,
  modeLabel,
  settingsSummary,
  tournamentSummary,
} from '../tournament';

// ------------------------------------------------------------------ the tournament page

export function TournamentPage() {
  const t = useT();
  const { id = '', tid = '' } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const base = `/events/${encodeURIComponent(id)}/tournaments/${encodeURIComponent(tid)}`;
  const res = usePoll(
    async () => {
      const r = await api<TournamentRes>('GET', base);
      noteServerTime(r.serverNow);
      return r;
    },
    [base, me?.user?.id],
    10000,
  );
  const act = useAction();
  const [editingId, setEditing] = useState<string | null>(null);
  const [showTables, setShowTables] = useState(false);
  const step = (action: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<TournamentRes>('POST', `${base}/${action}`, body ?? {});
      res.set(r);
      return r;
    });

  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const { tournament: tn, event, tables, canManage } = res.data;
  const mode = modeById(tn.mode);
  const tableName = (x: string | null) => tables.find((y) => y.id === x)?.name ?? '?';
  const running = tn.status === 'running';
  const complete = isComplete(tn);
  const canEdit = canManage && running;
  const pending = tn.matches.filter((m) => m.status === 'pending' && m.sides.every((s) => s.participantIds.length)).length;
  const save = (matchId: string, sets: SetScore[]) => step('result', { matchId, sets }).then((r) => r && setEditing(null));
  const clear = (matchId: string) => step('clear', { matchId }).then((r) => r && setEditing(null));
  const finish = () => (complete || confirm(t('tn_finish_confirm'))) && step('finish');
  const remove = () =>
    confirm(t('tn_t_delete_confirm', { name: tn.name })) &&
    act.run(() => api('DELETE', base)).then((r) => r && nav(`/e/${event.id}`));
  const props = { t: tn, tableName, canEdit, mineId: me?.user?.id, editingId, setEditing, onSave: save, onClear: clear };

  return (
    <div className="stack">
      <div className="row between">
        <div>
          <p className="muted small">
            <Link to={`/e/${event.id}`}>{event.name}</Link>
          </p>
          <h1>{tn.name}</h1>
          <p className="muted small">{tournamentSummary(t, tn)}</p>
        </div>
        <div className="row">
          {running ? (
            <span className="badge">{mode.roundByRound ? t('tn_round_n', { n: tn.round }) : t('tn_n_matches_left', { n: pending })}</span>
          ) : (
            <span className="badge badge-ok">{t('tn_finished')}</span>
          )}
        </div>
      </div>

      {canManage && (
        <div className="row">
          {running && canStartNextRound(tn) && (
            <button className="btn btn-primary btn-big" disabled={act.busy} onClick={() => step('next')}>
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
          {running && (
            <button className="btn btn-sm" onClick={() => setShowTables((v) => !v)}>
              {t('tn_tables_btn', { n: tn.tableIds.length })}
            </button>
          )}
        </div>
      )}
      {showTables && canEdit && (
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

// ------------------------------------------------------------------ the wizard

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
  const bar = usePoll(() => (locId ? api<BarRes>('GET', `/bar/${locId}`) : Promise.resolve(null)), [locId], 0);
  if (ev.error || bar.error) return <ErrorBox error={ev.error ?? bar.error} />;
  if (!ev.data || !bar.data) return <Loading />;
  if (!ev.data.event.canManage) return <ErrorBox error="err_forbidden" />;
  return <Wizard res={ev.data} bar={bar.data} />;
}

function Wizard({ res, bar }: { res: PlayEventRes; bar: BarRes }) {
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
  const tablesAll = bar.location.tables.filter((x) => x.active);
  const [tableIds, setTableIds] = useState<string[]>(() => (ev.tables.length ? ev.tables.map((x) => x.id) : tablesAll.map((x) => x.id)));
  const [settings, setSettings] = useState<MatchSettings>(DEFAULT_SETTINGS);
  const [name, setName] = useState('');

  const byId = useMemo(() => new Map(people.map((p) => [p.userId, p])), [people]);
  const def = modeById(mode);
  const fm: Formation = def.formations.includes(formation) ? formation : def.formations[0];
  const chosen: Player[] = selected
    .map((uid) => byId.get(uid))
    .filter((p) => !!p)
    .map((p) => ({ id: p!.userId, name: p!.name, level: null, position: 'any', archived: false, createdAt: 0 }));
  const n = chosen.length;
  const finalName = name.trim() || (ev.tournaments.length ? `${ev.name} – ${modeLabel(t, mode)} #${ev.tournaments.length + 1}` : ev.name);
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

  return (
    <div className="stack">
      <div>
        <p className="muted small">
          <Link to={`/e/${ev.id}`}>{ev.name}</Link>
        </p>
        <h1>{t('tn_new_tournament')}</h1>
      </div>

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
          <p className="muted small">{t('tn_wiz_add_hint')}</p>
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
                <select value={options.groups} onChange={(e) => setOptions({ ...options, groups: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <label className="check">
                <input type="checkbox" checked={options.doubleRound} onChange={(e) => setOptions({ ...options, doubleRound: e.target.checked })} />
                {t('tn_double_round')}
              </label>
            </>
          )}
          {mode === 'elimination' && (
            <label className="check">
              <input type="checkbox" checked={options.thirdPlace} onChange={(e) => setOptions({ ...options, thirdPlace: e.target.checked })} />
              {t('tn_third_place')}
            </label>
          )}
          {mode === 'last_one_standing' && (
            <div className="row between">
              <span>{t('tn_lives_count')}</span>
              <select value={options.lives} onChange={(e) => setOptions({ ...options, lives: Number(e.target.value) })}>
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

      <div className="tn-cols">
        <Card>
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
        </Card>
        <Card>
          <h2>{t('tn_wiz_rules')}</h2>
          <SettingsForm value={settings} onChange={setSettings} usesPoints={def.usesPoints} allowsDraw={def.allowsDraw} />
        </Card>
      </div>

      <Card>
        <label>
          {t('tn_wiz_name')}
          <input placeholder={finalName} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="muted small">
          {modeLabel(t, mode)} · {formationLabel(t, fm)} · {settingsSummary(t, settings)} · {n}
        </p>
        {problem && <div className="alert alert-warn">{t(problem.key, problem.params)}</div>}
        <ErrorBox error={act.error} params={act.params} />
        <div className="row">
          <button className="btn btn-primary btn-big" disabled={!!problem || act.busy} onClick={start}>
            {t('tn_start_tournament')}
          </button>
          <Link className="btn btn-ghost" to={`/e/${ev.id}`}>
            {t('cancel')}
          </Link>
        </div>
      </Card>
    </div>
  );
}
