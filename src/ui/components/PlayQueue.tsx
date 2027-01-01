// The event's common queue of matches (PLAN.md 19): who plays now, who is next, short breaks.
// On the event's page; the parts of it on the tournaments' pages too.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PlayEventRes, PlayQueueRow, PlayQueueView } from '../../../shared/api';
import { BREAK_MINUTES } from '../../../shared/events/playQueue';
import { api } from '../../api';
import { useT } from '../../i18n';
import { Card, ErrorBox } from '.';
import { fmtTime, type Zone } from '../lib/format';
import { useAction } from '../lib/hooks';
import { Button } from './controls';

type Send = (method: 'POST' | 'DELETE', path: string, body?: unknown) => void;
interface QueueProps {
  eventId: string;
  /** The event's zone. */
  tz: Zone;
  q: PlayQueueView;
  onChange: (r: PlayEventRes) => void;
}

function useQueue(eventId: string, onChange: QueueProps['onChange']) {
  const act = useAction();
  const send: Send = (method, path, body) =>
    void act.run(() => api<PlayEventRes>(method, `/events/${encodeURIComponent(eventId)}${path}`, body)).then((r) => r && onChange(r));
  return { act, send };
}

/** What an organizer can do about a match's turn: called to a table next, or moved back. */
export function queueMoves(q: PlayQueueView, x: PlayQueueRow) {
  return {
    call: !x.tableName && (x.position !== 1 || (x.away.length > 0 && !x.overdue) || !!x.tableModels),
    later: x.tableName ? q.waiting > 0 : x.position !== q.waiting,
  };
}

/** The makes of table a match waits for. */
export function WaitsForTable({ x }: { x: PlayQueueRow }) {
  const t = useT();
  return x.tableModels ? <span className="small muted">{t('pq_table', { types: x.tableModels.join(' / ') })}</span> : null;
}

/** Who of a match is on a break. */
export function Away({ x }: { x: PlayQueueRow }) {
  const t = useT();
  if (!x.away.length) return null;
  return <span className={x.overdue ? 'small pq-overdue' : 'small muted'}>{t(x.overdue ? 'pq_overdue' : 'pq_away', { names: x.away.join(', ') })}</span>;
}

/** `ownBreak`: false where the player's own match, with the asking for a break, is on the same page. */
export function PlayQueue({ eventId, tz, q, canManage, ownBreak = true, onChange }: QueueProps & { canManage: boolean; ownBreak?: boolean }) {
  const t = useT();
  const { act, send } = useQueue(eventId, onChange);
  const move = (matchId: string, to: 'next' | 'later') => send('POST', '/queue', { matchId, move: to });

  const row = (x: PlayQueueRow) => {
    const can = queueMoves(q, x);
    return (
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
          <WaitsForTable x={x} />
          <Away x={x} />
        </span>
        {canManage && (
          <span className="pq-actions">
            {can.call && (
              <Button size="dense" disabled={act.busy} onClick={() => move(x.matchId, 'next')}>
                {t('pq_call')}
              </Button>
            )}
            {can.later && (
              <Button kind="ghost" size="dense" disabled={act.busy} onClick={() => move(x.matchId, 'later')}>
                {t('pq_later')}
              </Button>
            )}
          </span>
        )}
      </li>
    );
  };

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
      {ownBreak && <MyBreak eventId={eventId} tz={tz} q={q} onChange={onChange} />}
      {canManage && <StaffBreaks eventId={eventId} tz={tz} q={q} onChange={onChange} />}
      <ErrorBox error={act.error} params={act.params} />
    </Card>
  );
}

/** The player's own break: a small button that asks how long, or until when it lasts and "I'm back". */
export function MyBreak({ eventId, tz, q, onChange }: QueueProps) {
  const t = useT();
  const { act, send } = useQueue(eventId, onChange);
  const [asking, setAsking] = useState(false);
  if (!q.plays) return null;
  return (
    <div className="pq-break">
      {q.breakUntil ? (
        <>
          <b>{t('pq_on_break', { time: fmtTime(t, q.breakUntil, tz) })}</b>
          <Button kind="primary" disabled={act.busy} onClick={() => send('DELETE', '/break')}>
            {t('pq_back')}
          </Button>
        </>
      ) : (
        <>
          <Button size="dense" aria-expanded={asking} onClick={() => setAsking(!asking)}>
            {t('pq_break')}
          </Button>
          {asking &&
            (q.breaksLeft > 0 ? (
              <>
                <div className="row">
                  {BREAK_MINUTES.map((n) => (
                    <Button
                      key={n}
                      disabled={act.busy}
                      onClick={() => {
                        setAsking(false);
                        send('POST', '/break', { minutes: n });
                      }}
                    >
                      {t('pq_minutes', { n })}
                    </Button>
                  ))}
                </div>
                <p className="muted small">
                  {t('pq_break_text')} {t('pq_break_left', { n: q.breaksLeft })}
                </p>
              </>
            ) : (
              <p className="muted small">{t('err_break_limit')}</p>
            ))}
        </>
      )}
      <ErrorBox error={act.error} params={act.params} />
    </div>
  );
}

/** For the organizers: who is on a break, and giving one. */
export function StaffBreaks({ eventId, tz, q, onChange }: QueueProps) {
  const t = useT();
  const { act, send } = useQueue(eventId, onChange);
  const [who, setWho] = useState('');
  const free = q.people?.filter((p) => !q.breaks.some((b) => b.userId === p.userId)) ?? [];
  return (
    <div className="pq-break">
      {q.breaks.length > 0 && (
        <>
          <h3>{t('pq_breaks')}</h3>
          <ul className="list">
            {q.breaks.map((b) => (
              <li key={b.userId} className="row between">
                <span>
                  <b>{b.name}</b> <span className="muted">{t('until', { time: fmtTime(t, b.until, tz) })}</span>
                </span>
                <Button size="dense" disabled={act.busy} onClick={() => send('DELETE', `/participants/${b.userId}/break`)}>
                  {t('pq_end')}
                </Button>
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
          <Button
            key={n}
            size="dense"
            disabled={act.busy || !free.some((p) => p.userId === who)}
            onClick={() => send('POST', `/participants/${who}/break`, { minutes: n })}
          >
            {t('pq_minutes', { n })}
          </Button>
        ))}
      </div>
      <ErrorBox error={act.error} params={act.params} />
    </div>
  );
}
