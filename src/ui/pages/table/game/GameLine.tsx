// A played game in a line, and those waiting for the player's confirmation.
import type { GameRowView, MyGamesRes } from '../../../../../shared/api';
import { api } from '../../../../api';
import { type Key, useT } from '../../../../i18n';
import { Card, ErrorBox } from '../../../components';
import { fmtDateTime } from '../../../lib/format';
import { useAction, usePoll } from '../../../lib/hooks';

export function PlayerName({ name, local, me }: { name: string; local: boolean; me?: boolean }) {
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
