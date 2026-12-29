// The game on the table's page: who joined, its results, its tournament.
import { useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { GameRes, TableRes } from '../../../../../shared/api';
import type { GameFormat } from '../../../../../shared/types';
import { api, refreshMe } from '../../../../api';
import { useT } from '../../../../i18n';
import { useAsk } from '../../../components/Ask';
import { Button, Card, ErrorBox, gearKey } from '../../../components';
import { useAction, usePoll } from '../../../lib/hooks';
import { GameLine, PlayerName } from './GameLine';
import { NewGame, type NewResult } from './NewGame';
import { FORMAT_KEYS, FormatSelect, SIZE } from './choice';

/**
 * The game at the booking on this table: the booker manages the players (registered ones say
 * "I'm in" here, local ones are added by name), everyone in it enters results.
 */
export function GameCard({ qr, table, onTable }: { qr: string; table: TableRes['table']; onTable: (r: TableRes) => void }) {
  const t = useT();
  const base = `/t/${encodeURIComponent(qr)}/game`;
  const res = usePoll(() => api<GameRes>('GET', base), [qr], 5000);
  const act = useAction();
  const g = res.data;
  const info = table.game!;
  const toConfirm = g?.games.filter((x) => x.canConfirm) ?? [];
  const others = g?.games.filter((x) => !x.canConfirm) ?? [];
  const send = (method: 'POST' | 'DELETE', sub: string, body?: unknown) =>
    void act.run(() => api<GameRes>(method, `${base}${sub}`, body)).then((r) => r && res.set(r));
  /** The result sent last, until it is known to be kept: the same one entered again gets the same id, and is one game. */
  const unsure = useRef<{ content: string; id: string | undefined } | null>(null);
  const saveResult = async (result: NewResult) => {
    const content = JSON.stringify(result);
    const kept = g?.games.some((x) => x.id === unsure.current?.id);
    // An old browser gives no id: the server does.
    if (kept || unsure.current?.content !== content) unsure.current = { content, id: crypto.randomUUID?.() };
    const { id } = unsure.current;
    const r = await act.run(() => api<GameRes>('POST', `${base}/results`, { ...result, id }));
    if (!r) return;
    unsure.current = null;
    res.set(r);
  };
  const setFormat = (format: GameFormat | null) =>
    void act.run(() => api<TableRes>('PATCH', base, { format })).then((r) => r && onTable(r));

  return (
    <Card className="card-accent">
      <div className="row between">
        <h2>{t('gm_title')}</h2>
        <span className="muted">{t(FORMAT_KEYS[info.format])}</span>
      </div>
      {!info.mine && <p className="muted small">{t('gm_booker', { name: info.booker })}</p>}
      {!info.inPlay && info.mine && <p className="muted small">{t(gearKey('gm_wait_ball', table.sport))}</p>}
      {info.mine && !!table.mine?.joiners?.length && <p className="small">{t('gm_joiners', { names: table.mine.joiners.join(', ') })}</p>}
      <ErrorBox error={act.error || res.error} />

      {info.inPlay && !info.mine && (
        <div className="stack">
          {!info.joined && <p>{t('gm_join_text', { name: info.booker })}</p>}
          <Button
            kind={info.joined ? undefined : 'primary'}
            className="self-start"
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
          </Button>
        </div>
      )}

      {g && (info.mine || info.joined) && (
        <>
          {/* What waits for the viewer comes before a new one. */}
          {toConfirm.length > 0 && (
            <section className="gm-part">
              <h3>{t('gm_to_confirm')}</h3>
              <ul className="list">
                {toConfirm.map((x) => (
                  <GameLine key={x.id} g={x} onChange={() => void res.reload()} />
                ))}
              </ul>
            </section>
          )}
          {info.inPlay && <NewGame g={g} sport={table.sport} busy={act.busy} onSave={(result) => void saveResult(result)} onToss={(body) => send('POST', '/toss', body)} />}

          {others.length > 0 && (
            <section className="gm-part">
              <h3>{t('gm_games')}</h3>
              <ul className="list">
                {others.map((x) => (
                  <GameLine key={x.id} g={x} onChange={() => void res.reload()} />
                ))}
              </ul>
            </section>
          )}

          <CupStart qr={qr} g={g} inPlay={info.inPlay} />
          <Players g={g} info={info} busy={act.busy} send={send} setFormat={setFormat} />
        </>
      )}
    </Card>
  );
}

/**
 * Who plays, and how: folded, with the names on it, once there are enough of them for a game. The
 * booker adds and takes out players here, changes the format, or turns the game off.
 */
function Players({
  g,
  info,
  busy,
  send,
  setFormat,
}: {
  g: GameRes;
  info: NonNullable<TableRes['table']['game']>;
  busy: boolean;
  send: (method: 'POST' | 'DELETE', sub: string, body?: unknown) => void;
  setFormat: (format: GameFormat | null) => void;
}) {
  const t = useT();
  const ask = useAsk();
  const [local, setLocal] = useState('');
  const missing = info.inPlay && g.players.length < SIZE[g.format] * 2;
  /** As the user left it; until then by whether somebody is still to be added. */
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? (g.isBooker && missing);
  const id = useId();
  return (
    <section className="gm-part">
      <h3>
        <button type="button" className="fold" aria-expanded={shown} aria-controls={shown ? id : undefined} onClick={() => setOpen(!shown)}>
          <span>
            {t('gm_players')} ({g.players.length})
            {!shown && <span className="muted small fold-more">{g.players.map((p) => p.name || t('gm_local_player')).join(', ')}</span>}
          </span>
        </button>
      </h3>
      {shown && (
        <div id={id} className="stack">
          <ul className="list">
            {g.players.map((p, i) => (
              <li key={p.key} className="row between">
                <span>
                  <PlayerName name={p.name} local={p.local} me={p.me} />
                  {p.joinedPlan && <span className="badge badge-free"> {t('gm_joined_plan')}</span>}
                </span>
                {g.isBooker && i > 0 && (
                  <Button size="dense" disabled={busy} onClick={() => send('DELETE', `/players/${encodeURIComponent(p.key)}`)}>
                    {t('admin_remove')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {g.isBooker && info.inPlay && g.players.length < g.maxPlayers && (
            <form
              className="form-row"
              // Somebody is being added, maybe another one too: it does not fold under their hand.
              onFocus={() => setOpen(true)}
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
              <Button disabled={busy || local.trim().length < 2}>
                {t('gm_add')}
              </Button>
            </form>
          )}
          {g.isBooker && <p className="muted small">{t('gm_local_hint')}</p>}
          {info.mine && (
            <>
              <label>
                {t('gm_format')}
                <FormatSelect value={info.format} disabled={busy} onChange={setFormat} />
              </label>
              <Button
                type="button"
                size="dense"
                className="self-start"
                disabled={busy}
                onClick={() => ask({ text: t('gm_off_confirm'), yes: t('gm_off'), onYes: () => setFormat(null) })}
              >
                {t('gm_off')}
              </Button>
            </>
          )}
        </div>
      )}
    </section>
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
  // Too few for one yet: the players' part says who is missing.
  if (!g.cup?.tournaments.length && !(start && (g.players.length > 1 || g.resumable))) return null;
  return (
    <section className="gm-part">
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
        g.players.length > 1 && (
          <Button type="button" className="self-start" disabled={act.busy} onClick={() => open(false)}>
            {t('ev_tournament_new')}
          </Button>
        )}
      {start && g.resumable && (
        <>
          <p className="small">{t('cup_resume_text', { names: g.resumable.names.join(', ') })}</p>
          <Button type="button" className="self-start" disabled={act.busy} onClick={() => open(true)}>
            {t('cup_resume')}
          </Button>
        </>
      )}
      <ErrorBox error={act.error} />
    </section>
  );
}
