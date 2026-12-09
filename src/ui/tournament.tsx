// The tournament views, from Sevent: matches by round, the bracket, the standings, the result
// editor and the match settings. The engine (shared/engine) does the work; these only show it.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { bracketPlaces, modeById } from '../../shared/engine/modes';
import { evaluateSets, formatScore } from '../../shared/engine/result';
import { computeStandings } from '../../shared/engine/standings';
import { canEditMatch } from '../../shared/engine/tournament';
import type { Formation, Match, MatchSettings, ModeId, SetScore, Side, Tournament } from '../../shared/engine/types';
import { useT, type Key, type T } from '../i18n';

// ------------------------------------------------------------------ words

export const modeLabel = (t: T, id: ModeId) => t(`tn_mode_${id}` as Key);
export const modeDesc = (t: T, id: ModeId) => t(`tn_mode_${id}_desc` as Key);
export const formationLabel = (t: T, f: Formation) => t(`tn_formation_${f}` as Key);

export function settingsSummary(t: T, s: MatchSettings): string {
  const parts = [
    s.scoring === 'quick' ? t('tn_sum_quick') : t('tn_sum_goals', { n: s.goalsToWin }),
    s.winningSets > 1 ? t('tn_sum_sets', { n: s.winningSets }) : null,
    s.allowDraw ? t('tn_sum_draw') : null,
  ];
  return parts.filter(Boolean).join(', ');
}

export const tournamentSummary = (t: T, x: Tournament) =>
  `${modeLabel(t, x.mode)} · ${formationLabel(t, x.formation)} · ${settingsSummary(t, x.settings)}`;

export const sideName = (t: Tournament, side: Side): string =>
  side.participantIds.map((id) => t.participants.find((p) => p.id === id)?.name ?? '?').join(' & ');

// ------------------------------------------------------------------ result editor

interface EditorProps {
  tournament: Tournament;
  match: Match;
  onSave(sets: SetScore[]): void;
  onClear?(): void;
  onCancel(): void;
}

type Partial = { a: number | null; b: number | null };

export function ResultEditor({ tournament: tn, match, onSave, onClear, onCancel }: EditorProps) {
  const t = useT();
  const { settings } = tn;
  const maxSets = settings.winningSets * 2 - 1;
  const [sets, setSets] = useState<Partial[]>(() => (match.sets.length ? match.sets.map((s) => ({ ...s })) : [{ a: null, b: null }]));
  const complete = sets.filter((s): s is SetScore => s.a !== null && s.b !== null);
  const check = useMemo(() => evaluateSets(complete, settings), [complete, settings]);

  // Show the next set row once the previous one is filled and the match is still open.
  useEffect(() => {
    const last = sets[sets.length - 1];
    if (last.a !== null && last.b !== null && !check.ok && sets.length < maxSets) setSets((s) => [...s, { a: null, b: null }]);
  }, [sets, check.ok, maxSets]);

  const nameA = sideName(tn, match.sides[0]);
  const nameB = sideName(tn, match.sides[1]);
  const pick = (i: number, side: 'a' | 'b', v: number) =>
    setSets((all) =>
      all.slice(0, i + 1).map((s, k) => {
        if (k !== i) return s;
        const other = side === 'a' ? 'b' : 'a';
        const next = { ...s, [side]: v };
        // Picking the loser's score fills in the winner's.
        if (next[other] === null && v < settings.goalsToWin) next[other] = settings.goalsToWin;
        return next;
      }),
    );
  const save = () => check.ok && onSave(complete);
  const foot = (
    <>
      {onClear && match.status === 'done' && (
        <button className="btn btn-ghost" onClick={onClear}>
          {t('tn_clear_result')}
        </button>
      )}
      <button className="btn btn-ghost" onClick={onCancel}>
        {t('cancel')}
      </button>
    </>
  );

  if (settings.scoring === 'quick')
    return (
      <>
        <div className="sheet-backdrop" onClick={onCancel} />
        <div className="editor">
          <div className="row quick-btns center">
            <button className="btn btn-big btn-primary" onClick={() => onSave([{ a: 1, b: 0 }])}>
              {t('tn_won', { name: nameA })}
            </button>
            {settings.allowDraw && (
              <button className="btn btn-big" onClick={() => onSave([{ a: 0, b: 0 }])}>
                {t('tn_draw_btn')}
              </button>
            )}
            <button className="btn btn-big btn-primary" onClick={() => onSave([{ a: 0, b: 1 }])}>
              {t('tn_won', { name: nameB })}
            </button>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            {foot}
          </div>
        </div>
      </>
    );

  const scores = Array.from({ length: settings.goalsToWin + 1 }, (_, i) => i);
  return (
    <>
      <div className="sheet-backdrop" onClick={onCancel} />
      <div className="editor" onKeyDown={(e) => e.key === 'Enter' && save()} tabIndex={-1}>
        <div className="who">
          <span>{nameA}</span>
          <span className="muted small">{t('tn_vs')}</span>
          <span className="b">{nameB}</span>
        </div>
        {sets.map((s, i) => (
          <div key={i} className="score-row">
            <div>
              <div className="score-name">{nameA}</div>
              <div className="score-btns">
                {scores.map((v) => (
                  <button key={v} className={s.a === v ? 'on' : ''} onClick={() => pick(i, 'a', v)}>
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className="mid">
              {s.a ?? '–'}:{s.b ?? '–'}
              {maxSets > 1 && <div className="muted small">{t('tn_set_n', { n: i + 1 })}</div>}
            </div>
            <div>
              <div className="score-name">{nameB}</div>
              <div className="score-btns b">
                {scores.map((v) => (
                  <button key={v} className={s.b === v ? 'on' : ''} onClick={() => pick(i, 'b', v)}>
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
        <div className="row" style={{ marginTop: 10 }}>
          <span className="err grow">{complete.length > 0 && !check.ok && check.error ? t(check.error.key, check.error.params) : ''}</span>
          {foot}
          <button className="btn btn-primary" disabled={!check.ok} onClick={save}>
            {t('save')}
          </button>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ matches

export interface MatchProps {
  t: Tournament;
  tableName(id: string | null): string;
  /** Who may enter this match's result: organizers any, players their own. */
  editable(m: Match): boolean;
  /** A line under the match (who entered it, confirmed, disputed). */
  note?(m: Match): ReactNode;
  /** The viewer's own matches are marked. */
  mineId?: string;
  editingId: string | null;
  setEditing(id: string | null): void;
  onSave(matchId: string, sets: SetScore[]): void;
  /** Organizers only: take a result back. */
  onClear?(matchId: string): void;
}

const isMine = (tn: Tournament, m: Match, userId?: string) =>
  !!userId && m.sides.some((s) => s.participantIds.some((id) => tn.participants.find((p) => p.id === id)?.playerIds.includes(userId)));

export function MatchRow({ t: tn, m, tableName, editable: canEditThis, note, mineId, editingId, setEditing, onSave, onClear }: MatchProps & { m: Match }) {
  const t = useT();
  if (m.bye) {
    const side = m.sides[0].participantIds.length ? m.sides[0] : m.sides[1];
    return <div className="bye-row">{t('tn_bye_for', { name: sideName(tn, side) })}</div>;
  }
  const editable = canEditThis(m) && canEditMatch(tn, m);
  const cls = (i: 0 | 1) => (m.status === 'done' && m.winner !== 'draw' ? (m.winner === i ? 'winner' : 'loser') : '');
  const playing = m.status === 'pending' && !!m.tableId;
  return (
    <>
      <div
        className={`match ${editable ? 'clickable' : ''} ${playing ? 'playing' : ''} ${isMine(tn, m, mineId) ? 'mine' : ''}`}
        onClick={() => editable && setEditing(editingId === m.id ? null : m.id)}
      >
        <span className={`table-name ${playing ? 'on' : ''}`}>
          {m.status === 'done' ? t('tn_m_done') : m.tableId ? tableName(m.tableId) : t('tn_m_waiting')}
        </span>
        <span className={`side-a ${cls(0)}`}>{sideName(tn, m.sides[0])}</span>
        <span className="score">
          {m.status === 'done' ? formatScore(m, tn.settings, { bye: t('tn_bye'), draw: t('tn_draw') }) : editable ? '– : –' : '–'}
        </span>
        <span className={`side-b ${cls(1)}`}>{sideName(tn, m.sides[1])}</span>
      </div>
      {note?.(m)}
      {editingId === m.id && (
        <ResultEditor
          tournament={tn}
          match={m}
          onSave={(sets) => onSave(m.id, sets)}
          onClear={onClear && (() => onClear(m.id))}
          onCancel={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** Matches grouped by round; the latest round of a round-by-round mode comes first and open. */
export function RoundList(props: MatchProps & { latestFirst: boolean }) {
  const { t: tn, latestFirst } = props;
  const t = useT();
  const rounds = [...new Set(tn.matches.map((m) => m.round))].sort((a, b) => (latestFirst ? b - a : a - b));
  const order = (m: Match) => (m.bye ? 3 : m.status === 'done' ? 2 : m.tableId ? 0 : 1);
  const openRound = latestFirst ? tn.round : rounds.find((r) => tn.matches.some((m) => m.round === r && m.status === 'pending'));
  return (
    <div className="stack">
      {rounds.map((r) => {
        const ms = tn.matches.filter((m) => m.round === r).sort((a, b) => order(a) - order(b));
        const done = ms.filter((m) => m.status === 'done' && !m.bye).length;
        const total = ms.filter((m) => !m.bye).length;
        return (
          <details key={r} className="round" open={r === openRound || ms.some((m) => m.id === props.editingId)}>
            <summary>
              <b>{t('tn_round_n', { n: r })}</b>
              <span className="badge">{t('tn_round_progress', { done, total })}</span>
            </summary>
            <div style={{ marginTop: 6 }}>
              {ms.map((m) => (
                <MatchRow key={m.id} {...props} m={m} />
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}

interface Column {
  title: string;
  matches: Match[];
}
interface Section {
  title: string;
  cols: Column[];
}

/** Column title by how many rounds are left after this one. */
const roundTitle = (t: T, left: number, r: number) =>
  left === 0 ? t('tn_br_final') : left === 1 ? t('tn_br_semi') : left === 2 ? t('tn_br_quarter') : t('tn_round_n', { n: r });
const upperTitle = (t: T, left: number, r: number) =>
  left === 0 ? t('tn_br_upper_final') : left === 1 ? t('tn_br_upper_semi') : t('tn_round_n', { n: r });

/** Bracket columns: one section for single elimination, upper/lower/final for double. */
function bracketSections(tn: Tournament, t: T): Section[] {
  const bySlot = (a: Match, b: Match) => a.bracket!.slot - b.bracket!.slot;
  const columns = (stage: string, title: (r: number, max: number) => string, hide: (m: Match) => boolean = () => false) => {
    const ms = tn.matches.filter((m) => m.bracket?.stage === stage);
    const r = (m: Match) => m.bracket!.round ?? m.round;
    const max = Math.max(0, ...ms.map(r));
    return Array.from({ length: max }, (_, i) => i + 1)
      .map((round) => ({ title: title(round, max), matches: ms.filter((m) => r(m) === round && !hide(m)).sort(bySlot) }))
      .filter((c) => c.matches.length);
  };
  if (tn.mode !== 'double_elimination') {
    const third = tn.matches.find((m) => m.bracket?.stage === 'third');
    return [
      {
        title: '',
        cols: [...columns('main', (r, max) => roundTitle(t, max - r, r)), ...(third ? [{ title: t('tn_br_third'), matches: [third] }] : [])],
      },
    ];
  }
  const void_ = (m: Match) => m.bye && m.sides.every((s) => !s.participantIds.length);
  const final = tn.matches.find((m) => m.bracket?.stage === 'final')!;
  const reset = tn.matches.find((m) => m.bracket?.stage === 'reset')!;
  return [
    { title: t('tn_br_upper'), cols: columns('winners', (r, max) => upperTitle(t, max - r, r)) },
    // Lower-bracket byes are only bookkeeping; hide them.
    {
      title: t('tn_br_lower'),
      cols: columns('losers', (r, max) => (r === max ? t('tn_br_lower_final') : t('tn_round_n', { n: r })), (m) => m.bye),
    },
    {
      title: t('tn_br_final'),
      cols: [{ title: t('tn_br_grand_final'), matches: [final] }, ...(void_(reset) ? [] : [{ title: t('tn_br_reset'), matches: [reset] }])],
    },
  ];
}

export function Bracket(props: MatchProps) {
  const { t: tn, tableName, editingId, setEditing, editable: canEditThis, note, mineId } = props;
  const t = useT();
  const editing = tn.matches.find((m) => m.id === editingId);
  const box = (m: Match) => {
    const editable = canEditThis(m) && canEditMatch(tn, m);
    const line = (i: 0 | 1) => {
      const ids = m.sides[i].participantIds;
      const win = m.status === 'done' && m.winner === i;
      const score = m.status === 'done' && !m.bye && tn.settings.scoring === 'goals' ? m.sets.map((s) => (i === 0 ? s.a : s.b)).join(' ') : '';
      return (
        <div className={`line ${win ? 'win' : ''}`}>
          {ids.length ? <span>{sideName(tn, m.sides[i])}</span> : <span className="tbd">{m.bye ? t('tn_bye') : '–'}</span>}
          <span>{score}</span>
        </div>
      );
    };
    return (
      <div
        key={m.id}
        className={`bm ${editable ? '' : 'locked'} ${isMine(tn, m, mineId) ? 'mine' : ''}`}
        onClick={() => editable && setEditing(editingId === m.id ? null : m.id)}
      >
        {line(0)}
        {line(1)}
        {!m.bye && (
          <div className="meta">
            {m.status === 'done' ? t('tn_m_done') : m.tableId ? tableName(m.tableId) : canEditMatch(tn, m) ? t('tn_m_waiting') : t('tn_m_not_ready')}
          </div>
        )}
        {note?.(m)}
      </div>
    );
  };
  return (
    <div className="stack">
      {bracketSections(tn, t).map((sec) => (
        <div key={sec.title}>
          {sec.title && <h3 className="bracket-title">{sec.title}</h3>}
          <div className="bracket">
            {sec.cols.map((col, i) => (
              <div key={i} className="col">
                <h3>{col.title}</h3>
                {col.matches.map(box)}
              </div>
            ))}
          </div>
        </div>
      ))}
      {editing && (
        <ResultEditor
          tournament={tn}
          match={editing}
          onSave={(sets) => props.onSave(editing.id, sets)}
          onClear={props.onClear && (() => props.onClear!(editing.id))}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ standings

export function StandingsTable({ t: tn }: { t: Tournament }) {
  const t = useT();
  const mode = modeById(tn.mode);
  if (mode.bracket) return <EliminationPlaces t={tn} />;
  const rows = computeStandings(tn);
  const showGoals = tn.settings.scoring === 'goals';
  const groups = [...new Set(rows.map((r) => r.group ?? 0))];
  return (
    <div className="stack">
      {groups.map((g) => (
        <div key={g}>
          {groups.length > 1 && <h3>{t('tn_group_n', { g: String.fromCharCode(65 + g) })}</h3>}
          <table className="tn-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('tn_col_name')}</th>
                {tn.mode === 'last_one_standing' && <th className="num">{t('tn_col_lives')}</th>}
                <th className="num opt" title={t('tn_col_played_t')}>
                  {t('tn_col_played')}
                </th>
                <th className="num" title={t('tn_col_won_t')}>
                  {t('tn_col_won')}
                </th>
                {tn.settings.allowDraw && (
                  <th className="num" title={t('tn_col_drawn_t')}>
                    {t('tn_col_drawn')}
                  </th>
                )}
                <th className="num" title={t('tn_col_lost_t')}>
                  {t('tn_col_lost')}
                </th>
                {showGoals && (
                  <th className="num" title={t('tn_col_gd_t')}>
                    {t('tn_col_gd')}
                  </th>
                )}
                {tn.mode === 'swiss' && (
                  <th className="num opt" title={t('tn_col_bh_t')}>
                    {t('tn_col_bh')}
                  </th>
                )}
                {mode.usesPoints && <th className="num">{t('tn_col_points')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((r) => (r.group ?? 0) === g)
                .map((r) => (
                  <tr key={r.participantId} className={(r.lives === 0 ? 'tn-dim ' : '') + (r.rank === 1 ? 'tn-top' : '')}>
                    <td>{r.rank}.</td>
                    <td>{r.name}</td>
                    {tn.mode === 'last_one_standing' && <td className="num">{'❤'.repeat(r.lives ?? 0) || '–'}</td>}
                    <td className="num opt">{r.played}</td>
                    <td className="num">{r.won}</td>
                    {tn.settings.allowDraw && <td className="num">{r.drawn}</td>}
                    <td className="num">{r.lost}</td>
                    {showGoals && (
                      <td className="num">
                        {r.goalsFor - r.goalsAgainst > 0 ? '+' : ''}
                        {r.goalsFor - r.goalsAgainst}
                      </td>
                    )}
                    {tn.mode === 'swiss' && <td className="num opt">{r.buchholz}</td>}
                    {mode.usesPoints && (
                      <td className="num">
                        <b>{r.points}</b>
                      </td>
                    )}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function EliminationPlaces({ t: tn }: { t: Tournament }) {
  const t = useT();
  const places = bracketPlaces(tn);
  const rows = tn.participants
    .map((p) => ({ p, place: places.get(p.id) }))
    .sort((a, b) => (a.place ?? 999) - (b.place ?? 999) || a.p.seed - b.p.seed);
  return (
    <table className="tn-table">
      <thead>
        <tr>
          <th>{t('tn_col_place')}</th>
          <th>{t('tn_col_name')}</th>
          <th className="num">{t('tn_col_seed')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ p, place }) => (
          <tr key={p.id} className={place === 1 ? 'tn-top' : place ? '' : 'tn-dim'}>
            <td>{place ? `${place}.` : t('tn_still_in')}</td>
            <td>{p.name}</td>
            <td className="num">{p.seed}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------ settings

const nums = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export function SettingsForm({
  value,
  onChange,
  usesPoints = true,
  allowsDraw = true,
}: {
  value: MatchSettings;
  onChange(v: MatchSettings): void;
  usesPoints?: boolean;
  allowsDraw?: boolean;
}) {
  const t = useT();
  const set = <K extends keyof MatchSettings>(k: K, v: MatchSettings[K]) => onChange({ ...value, [k]: v });
  const select = (k: 'goalsToWin' | 'winningSets' | 'pointsWin' | 'pointsDraw', from: number, to: number) => (
    <select name={k} value={value[k]} onChange={(e) => set(k, Number(e.target.value))}>
      {nums(from, to).map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
  return (
    <div className="stack">
      <div className="row between">
        <span>{t('tn_set_scoring')}</span>
        <div className="seg">
          <button type="button" className={value.scoring === 'goals' ? 'on' : ''} onClick={() => set('scoring', 'goals')}>
            {t('tn_set_goals')}
          </button>
          <button type="button" className={value.scoring === 'quick' ? 'on' : ''} onClick={() => set('scoring', 'quick')}>
            {t('tn_set_quick')}
          </button>
        </div>
      </div>
      {value.scoring === 'goals' && (
        <div className="row between">
          <span>{t('tn_set_goals_to_win')}</span>
          {select('goalsToWin', 1, 21)}
        </div>
      )}
      <div className="row between">
        <span>{t('tn_set_win_sets')}</span>
        {select('winningSets', 1, 5)}
      </div>
      {allowsDraw && value.winningSets === 1 && (
        <label className="check">
          <input name="allowDraw" type="checkbox" checked={value.allowDraw} onChange={(e) => set('allowDraw', e.target.checked)} />
          {t('tn_set_allow_draw')}
        </label>
      )}
      {usesPoints && (
        <>
          <div className="row between">
            <span>{t('tn_set_pts_win')}</span>
            {select('pointsWin', 1, 5)}
          </div>
          {allowsDraw && value.allowDraw && (
            <div className="row between">
              <span>{t('tn_set_pts_draw')}</span>
              {select('pointsDraw', 0, 3)}
            </div>
          )}
          <label className="check">
            <input name="rateByes" type="checkbox" checked={value.rateByes} onChange={(e) => set('rateByes', e.target.checked)} />
            {t('tn_set_rate_byes')}
          </label>
        </>
      )}
    </div>
  );
}
