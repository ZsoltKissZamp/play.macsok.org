// The event's common queue of matches (PLAN.md 19): who plays now, who is next, short breaks.
// On the event's page and on the tournaments' pages.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PlayEventRes, PlayQueueRow, PlayQueueView } from '../../../shared/api';
import { BREAK_MINUTES } from '../../../shared/events/playQueue';
import { api } from '../../api';
import { useT } from '../../i18n';
import { Card, ErrorBox } from '.';
import { fmtTime } from '../lib/format';
import { useAction } from '../lib/hooks';

export function PlayQueue({ eventId, q, canManage, onChange }: { eventId: string; q: PlayQueueView; canManage: boolean; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const act = useAction();
  const [who, setWho] = useState('');
  const send = (method: 'POST' | 'DELETE', path: string, body?: unknown) =>
    void act.run(() => api<PlayEventRes>(method, `/events/${encodeURIComponent(eventId)}${path}`, body)).then((r) => r && onChange(r));
  const move = (matchId: string, to: 'next' | 'later') => send('POST', '/queue', { matchId, move: to });

  const row = (x: PlayQueueRow) => (
    <li key={x.matchId} className={x.mine ? 'pq-row pq-mine' : 'pq-row'}>
      <span className="pq-place">{x.tableName ?? `${x.position}.`}</span>
      <span className="pq-match">
        <b>
          {x.sides[0]} – {x.sides[1]}
        </b>
        {q.several && (
          <Link className="small" to={`/e/${eventId}/t/${x.tournamentId}`}>
            {x.tournamentName}
          </Link>
        )}
        {x.away.length > 0 && (
          <span className={x.overdue ? 'small pq-overdue' : 'small muted'}>{t(x.overdue ? 'pq_overdue' : 'pq_away', { names: x.away.join(', ') })}</span>
        )}
      </span>
      {canManage && (
        <span className="pq-actions">
          {!x.tableName && x.position !== 1 && (
            <button className="btn btn-sm" disabled={act.busy} onClick={() => move(x.matchId, 'next')}>
              {t('pq_call')}
            </button>
          )}
          {!x.tableName && x.position === 1 && x.away.length > 0 && !x.overdue && (
            <button className="btn btn-sm" disabled={act.busy} onClick={() => move(x.matchId, 'next')}>
              {t('pq_call')}
            </button>
          )}
          {(x.tableName ? q.waiting > 0 : x.position !== q.waiting) && (
            <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => move(x.matchId, 'later')}>
              {t('pq_later')}
            </button>
          )}
        </span>
      )}
    </li>
  );

  const free = q.people?.filter((p) => !q.breaks.some((b) => b.userId === p.userId)) ?? [];
  return (
    <Card>
      <h2>{t('pq_title')}</h2>
      <h3>{t('pq_now')}</h3>
      {q.now.length ? <ul className="list">{q.now.map(row)}</ul> : <p className="muted small">{t('pq_none')}</p>}
      {q.next.length > 0 && (
        <>
          <h3>{t('pq_next')}</h3>
          <ul className="list">{q.next.map(row)}</ul>
          {q.waiting > q.next.length && <p className="muted small">{t('pq_more', { n: q.waiting - q.next.length })}</p>}
        </>
      )}

      {q.plays &&
        (q.breakUntil ? (
          <div className="pq-break">
            <b>{t('pq_on_break', { time: fmtTime(t, q.breakUntil) })}</b>
            <button className="btn btn-primary" disabled={act.busy} onClick={() => send('DELETE', '/break')}>
              {t('pq_back')}
            </button>
          </div>
        ) : (
          <div className="pq-break">
            <b>{t('pq_break')}</b>
            {q.breaksLeft > 0 ? (
              <>
                <div className="row">
                  {BREAK_MINUTES.map((n) => (
                    <button key={n} className="btn" disabled={act.busy} onClick={() => send('POST', '/break', { minutes: n })}>
                      {t('pq_minutes', { n })}
                    </button>
                  ))}
                </div>
                <p className="muted small">
                  {t('pq_break_text')} {t('pq_break_left', { n: q.breaksLeft })}
                </p>
              </>
            ) : (
              <p className="muted small">{t('err_break_limit')}</p>
            )}
          </div>
        ))}

      {canManage && (
        <div className="pq-break">
          {q.breaks.length > 0 && (
            <>
              <h3>{t('pq_breaks')}</h3>
              <ul className="list">
                {q.breaks.map((b) => (
                  <li key={b.userId} className="row between">
                    <span>
                      <b>{b.name}</b> <span className="muted">{t('until', { time: fmtTime(t, b.until) })}</span>
                    </span>
                    <button className="btn btn-sm" disabled={act.busy} onClick={() => send('DELETE', `/participants/${b.userId}/break`)}>
                      {t('pq_end')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>{t('pq_give')}</h3>
          <div className="row">
            <select name="breakFor" aria-label={t('pq_player')} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">{t('pq_player')}…</option>
              {free.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </select>
            {BREAK_MINUTES.map((n) => (
              <button
                key={n}
                className="btn btn-sm"
                disabled={act.busy || !free.some((p) => p.userId === who)}
                onClick={() => send('POST', `/participants/${who}/break`, { minutes: n })}
              >
                {t('pq_minutes', { n })}
              </button>
            ))}
          </div>
        </div>
      )}
      <ErrorBox error={act.error} params={act.params} />
    </Card>
  );
}
