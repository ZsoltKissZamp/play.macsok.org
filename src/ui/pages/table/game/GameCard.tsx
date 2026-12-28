// The game on the table's page: who joined, its results, its tournament.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { GameRes, TableRes } from '../../../../../shared/api';
import type { GameFormat } from '../../../../../shared/types';
import { api, refreshMe } from '../../../../api';
import { useT } from '../../../../i18n';
import { useAsk } from '../../../components/Ask';
import { Card, ErrorBox, gearKey } from '../../../components';
import { useAction, usePoll } from '../../../lib/hooks';
import { GameLine, PlayerName } from './GameLine';
import { NewGame } from './NewGame';
import { FORMAT_KEYS, FormatSelect } from './choice';

/**
 * The game at the booking on this table: the booker manages the players (registered ones say
 * "I'm in" here, local ones are added by name), everyone in it enters results.
 */
export function GameCard({ qr, table, onTable }: { qr: string; table: TableRes['table']; onTable: (r: TableRes) => void }) {
  const t = useT();
  const ask = useAsk();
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
      {!info.inPlay && info.mine && <p className="muted small">{t(gearKey('gm_wait_ball', table.sport))}</p>}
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

          {info.inPlay && <NewGame g={g} sport={table.sport} busy={act.busy} onSave={(body) => send('POST', '/results', body)} onToss={(body) => send('POST', '/toss', body)} />}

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
            <button className="btn btn-sm btn-ghost self-start" disabled={act.busy} onClick={() => ask({ text: t('gm_off_confirm'), yes: t('gm_off'), onYes: () => void setFormat(null) })}>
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
