// Playing together at a booking (PLAN.md 16.): the game for the stats on the table's page, and the
// games waiting for the viewer's confirmation.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { GameRes, GameRowView, MyGamesRes, TableRes } from '../../../shared/api';
import { drawDyp } from '../../../shared/games';
import { GAME_FORMATS, type GameFormat } from '../../../shared/types';
import { api, refreshMe } from '../../api';
import { useT, type Key } from '../../i18n';
import { Card, ErrorBox } from '../components';
import { fmtDateTime } from '../format';
import { useAction, usePoll } from '../hooks';

const FORMAT_KEYS: Record<GameFormat, Key> = { singles: 'gm_singles', doubles: 'gm_doubles', dyp: 'gm_dyp' };
const SIZE: Record<GameFormat, number> = { singles: 1, doubles: 2, dyp: 2 };

export function FormatSelect({ value, onChange, disabled }: { value: GameFormat; onChange: (f: GameFormat) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <select name="format" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as GameFormat)}>
      {GAME_FORMATS.map((f) => (
        <option key={f} value={f}>
          {t(FORMAT_KEYS[f])}
        </option>
      ))}
    </select>
  );
}

/** At booking: a game for the stats, and its format. */
export function GameChoice({ format, onChange }: { format: GameFormat | null; onChange: (f: GameFormat | null) => void }) {
  const t = useT();
  return (
    <div className="stack">
      <label className="check">
        <input type="checkbox" checked={format !== null} onChange={(e) => onChange(e.target.checked ? 'singles' : null)} />
        {t('gm_toggle')}
      </label>
      {format !== null && (
        <label>
          {t('gm_format')}
          <FormatSelect value={format} onChange={onChange} />
        </label>
      )}
    </div>
  );
}

/** The booker's running booking without a game: they can still start one. */
export function GameStarter({ onStart, busy }: { onStart: (f: GameFormat) => void; busy: boolean }) {
  const t = useT();
  const [format, setFormat] = useState<GameFormat>('singles');
  return (
    <Card>
      <h2>{t('gm_title')}</h2>
      <div className="form-row">
        <label>
          {t('gm_format')}
          <FormatSelect value={format} onChange={setFormat} />
        </label>
        <button className="btn btn-primary" disabled={busy} onClick={() => onStart(format)}>
          {t('gm_start')}
        </button>
      </div>
    </Card>
  );
}

function PlayerName({ name, local, me }: { name: string; local: boolean; me?: boolean }) {
  const t = useT();
  return (
    <span className={me ? 'gm-me' : undefined}>
      {name || t('gm_local_player')}
      {local && <span className="badge"> {t('gm_local')}</span>}
    </span>
  );
}

const STATUS_KEYS: Record<GameRowView['status'], Key> = { pending: 'gm_pending', confirmed: 'gm_confirmed', disputed: 'gm_disputed', final: 'gm_final' };
const STATUS_CLS: Record<GameRowView['status'], string> = { pending: 'badge-pending', confirmed: 'badge-free', disputed: 'badge-locked', final: 'badge' };

/** One game: the two sides and the score, its status, and what the viewer can do with it. */
export function GameLine({ g, onChange, where }: { g: GameRowView; onChange: () => void; where?: boolean }) {
  const t = useT();
  const act = useAction();
  const side = (s: GameRowView['sides'][0]) =>
    s.map((p, i) => (
      <span key={p.key}>
        {i > 0 && ' & '}
        <PlayerName name={p.name} local={p.local} me={p.me} />
      </span>
    ));
  const run = (method: 'POST' | 'DELETE', path: string, body?: unknown) => void act.run(() => api(method, path, body)).then((r) => r && onChange());
  return (
    <li className="stack">
      <div className="row between">
        <span>
          {side(g.sides[0])} <b className="gm-score">{g.score[0]}–{g.score[1]}</b> {side(g.sides[1])}
        </span>
        <span className={`badge ${STATUS_CLS[g.status]}`}>{t(STATUS_KEYS[g.status])}</span>
      </div>
      {where && (
        <span className="muted small">
          {[g.locationName, g.tableName, fmtDateTime(t, g.at)].filter(Boolean).join(' · ')}
        </span>
      )}
      {(g.canConfirm || g.canDelete) && (
        <div className="row">
          {g.canConfirm && (
            <>
              <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => run('POST', `/games/${g.id}/confirm`, { ok: true })}>
                {t('gm_confirm')}
              </button>
              <button className="btn btn-sm btn-danger-outline" disabled={act.busy} onClick={() => run('POST', `/games/${g.id}/confirm`, { ok: false })}>
                {t('gm_dispute')}
              </button>
            </>
          )}
          {g.canDelete && (
            <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => run('DELETE', `/games/${g.id}`)}>
              {t('gm_take_back')}
            </button>
          )}
        </div>
      )}
      <ErrorBox error={act.error} />
    </li>
  );
}

/**
 * The game at the booking on this table: the booker manages the players (registered ones say
 * "I'm in" here, local ones are added by name), everyone in it enters results.
 */
export function GameCard({ qr, table, onTable }: { qr: string; table: TableRes['table']; onTable: (r: TableRes) => void }) {
  const t = useT();
  const base = `/t/${encodeURIComponent(qr)}/game`;
  const res = usePoll(() => api<GameRes>('GET', base), [qr], 5000);
  const act = useAction();
  const [local, setLocal] = useState('');
  const g = res.data;
  const info = table.game!;
  const send = (method: 'POST' | 'DELETE', sub: string, body?: unknown) =>
    void act.run(() => api<GameRes>(method, `${base}${sub}`, body)).then((r) => r && res.set(r));
  const setFormat = (format: GameFormat | null) =>
    void act.run(() => api<TableRes>('PATCH', base, { format })).then((r) => r && onTable(r));

  return (
    <Card className="card-accent">
      <div className="row between">
        <h2>{t('gm_title')}</h2>
        {info.mine ? (
          <FormatSelect value={info.format} disabled={act.busy} onChange={setFormat} />
        ) : (
          <span className="muted">{t(FORMAT_KEYS[info.format])}</span>
        )}
      </div>
      {!info.mine && <p className="muted small">{t('gm_booker', { name: info.booker })}</p>}
      {!info.inPlay && info.mine && <p className="muted small">{t('gm_wait_ball')}</p>}
      {info.mine && !!table.mine?.joiners?.length && <p className="small">{t('gm_joiners', { names: table.mine.joiners.join(', ') })}</p>}
      <ErrorBox error={act.error || res.error} />

      {info.inPlay && !info.mine && (
        <div className="stack">
          {!info.joined && <p>{t('gm_join_text', { name: info.booker })}</p>}
          <button
            className={`btn self-start ${info.joined ? '' : 'btn-primary'}`}
            disabled={act.busy}
            onClick={() =>
              void act.run(() => api<GameRes>(info.joined ? 'DELETE' : 'POST', `${base}/join`)).then(async (r) => {
                if (!r) return;
                res.set(r);
                void refreshMe().catch(() => undefined);
                onTable(await api<TableRes>('GET', `/t/${encodeURIComponent(qr)}`));
              })
            }
          >
            {info.joined ? t('gm_leave') : t('gm_join')}
          </button>
        </div>
      )}

      {g && (info.mine || info.joined) && (
        <>
          <h3>{t('gm_players')}</h3>
          <ul className="list">
            {g.players.map((p, i) => (
              <li key={p.key} className="row between">
                <span>
                  <PlayerName name={p.name} local={p.local} me={p.me} />
                  {p.joinedPlan && <span className="badge badge-free"> {t('gm_joined_plan')}</span>}
                </span>
                {g.isBooker && i > 0 && (
                  <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => send('DELETE', `/players/${encodeURIComponent(p.key)}`)}>
                    {t('admin_remove')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {g.isBooker && info.inPlay && g.players.length < g.maxPlayers && (
            <form
              className="form-row"
              onSubmit={(e) => {
                e.preventDefault();
                send('POST', '/locals', { name: local });
                setLocal('');
              }}
            >
              <label>
                {t('gm_add_local')}
                <input autoComplete="off" value={local} maxLength={30} placeholder={t('gm_add_local_ph')} onChange={(e) => setLocal(e.target.value)} />
              </label>
              <button className="btn" disabled={act.busy || local.trim().length < 2}>
                {t('gm_add')}
              </button>
            </form>
          )}
          {g.isBooker && <p className="muted small">{t('gm_local_hint')}</p>}

          <CupStart qr={qr} g={g} inPlay={info.inPlay} />

          {info.inPlay && <NewGame g={g} busy={act.busy} onSave={(body) => send('POST', '/results', body)} />}

          {g.games.length > 0 && (
            <>
              <h3>{t('gm_games')}</h3>
              <ul className="list">
                {g.games.map((x) => (
                  <GameLine key={x.id} g={x} onChange={() => void res.reload()} />
                ))}
              </ul>
            </>
          )}
          {g.isBooker && (
            <button className="btn btn-sm btn-ghost self-start" disabled={act.busy} onClick={() => confirm(t('gm_off_confirm')) && setFormat(null)}>
              {t('gm_off')}
            </button>
          )}
        </>
      )}
    </Card>
  );
}

/** The booking's tournaments: a link for everyone in the game; the booker starts (or goes on with) them. */
function CupStart({ qr, g, inPlay }: { qr: string; g: GameRes; inPlay: boolean }) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  const open = (resume: boolean) =>
    void act
      .run(() => api<{ eventId: string }>('POST', `/t/${encodeURIComponent(qr)}/game/cup`, { resume }))
      .then((r) => r && nav(resume ? `/e/${r.eventId}` : `/e/${r.eventId}/tournament/new`));
  const start = g.isBooker && inPlay;
  if (!g.cup?.tournaments.length && !start) return null;
  return (
    <div className="stack card-inset">
      <h3>{t('ev_tournaments')}</h3>
      {!!g.cup?.tournaments.length && (
        <ul className="list">
          {g.cup.tournaments.map((x) => (
            <li key={x.id} className="row between">
              <Link to={`/e/${g.cup!.eventId}/t/${x.id}`}>
                <b>{x.name}</b>
              </Link>
              <span className="muted small">{x.status === 'finished' ? t('tn_finished') : t('tn_round_n', { n: x.round })}</span>
            </li>
          ))}
        </ul>
      )}
      {start &&
        (g.players.length < 2 ? (
          <p className="muted small">{t('gm_need_players', { n: 2 })}</p>
        ) : (
          <button type="button" className="btn btn-primary self-start" disabled={act.busy} onClick={() => open(false)}>
            {t('ev_tournament_new')}
          </button>
        ))}
      {start && g.resumable && (
        <>
          <p className="small">{t('cup_resume_text', { names: g.resumable.names.join(', ') })}</p>
          <button type="button" className="btn self-start" disabled={act.busy} onClick={() => open(true)}>
            {t('cup_resume')}
          </button>
        </>
      )}
      <ErrorBox error={act.error} />
    </div>
  );
}

/** A new result: the two sides (DYP: drawn by the app), and the goals. */
function NewGame({ g, busy, onSave }: { g: GameRes; busy: boolean; onSave: (body: { sides: [string[], string[]]; score: [number, number] }) => void }) {
  const t = useT();
  const size = SIZE[g.format];
  const empty = () => Array.from({ length: size }, () => '');
  const [a, setA] = useState<string[]>(empty);
  const [b, setB] = useState<string[]>(empty);
  const [sa, setSa] = useState('');
  const [sb, setSb] = useState('');
  // The format changed: the sides start again.
  if (a.length !== size) {
    setA(empty());
    setB(empty());
  }
  if (g.players.length < size * 2) return <p className="muted small">{t('gm_need_players', { n: size * 2 })}</p>;
  const chosen = [...a, ...b].filter(Boolean);
  const ready = chosen.length === size * 2 && new Set(chosen).size === chosen.length && sa !== '' && sb !== '';
  const pick = (list: string[], set: (x: string[]) => void, i: number) => (
    <select key={i} value={list[i]} onChange={(e) => set(list.map((x, j) => (j === i ? e.target.value : x)))}>
      <option value="">{t('gm_choose')}</option>
      {g.players.map((p) => (
        <option key={p.key} value={p.key} disabled={chosen.includes(p.key) && list[i] !== p.key}>
          {p.name || t('gm_local_player')}
          {p.local ? ` (${t('gm_local')})` : ''}
        </option>
      ))}
    </select>
  );
  const draw = () => {
    const [x, y] = drawDyp(
      g.players,
      g.games.map((x) => ({ sides: [x.sides[0], x.sides[1]] as never })),
    );
    setA(x);
    setB(y);
  };
  const score = (v: string, set: (s: string) => void) => (
    <input autoComplete="off" type="number" inputMode="numeric" min={0} max={99} value={v} placeholder={String(g.target)} onChange={(e) => set(e.target.value)} />
  );
  return (
    <form
      className="stack card-inset"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ sides: [a, b], score: [Number(sa), Number(sb)] });
        setSa('');
        setSb('');
        if (g.format === 'dyp') {
          setA(empty());
          setB(empty());
        }
      }}
    >
      <div className="row between">
        <h3>{t('gm_new')}</h3>
        {g.format === 'dyp' && g.players.length >= 4 && (
          <button type="button" className="btn btn-sm" onClick={draw}>
            🎲 {t('gm_draw')}
          </button>
        )}
      </div>
      <div className="gm-sides">
        <fieldset className="stack">
          <legend>{t('gm_side_a')}</legend>
          {a.map((_, i) => pick(a, setA, i))}
          {score(sa, setSa)}
        </fieldset>
        <fieldset className="stack">
          <legend>{t('gm_side_b')}</legend>
          {b.map((_, i) => pick(b, setB, i))}
          {score(sb, setSb)}
        </fieldset>
      </div>
      <button className="btn btn-primary self-start" disabled={busy || !ready}>
        {t('gm_save')}
      </button>
    </form>
  );
}

/** Home: the games waiting for the viewer's confirmation (the booking may be over already). */
export function GamesToConfirm() {
  const t = useT();
  const res = usePoll(() => api<MyGamesRes>('GET', '/me/games'), [], 30000);
  const list = res.data?.toConfirm ?? [];
  if (!list.length) return null;
  return (
    <Card className="card-accent">
      <h2>{t('gm_to_confirm')}</h2>
      <ul className="list">
        {list.map((g) => (
          <GameLine key={g.id} g={g} where onChange={() => void res.reload()} />
        ))}
      </ul>
    </Card>
  );
}
