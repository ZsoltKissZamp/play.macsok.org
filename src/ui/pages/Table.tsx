// The page a table's QR code opens: the most used screen of the app.
import { locKey } from '../where';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { TableRes } from '../../../shared/api';
import { BOOKING_MINUTES, type BookingMinutes, type GameFormat } from '../../../shared/types';
import { api, noteServerTime, serverNow } from '../../api';
import { useT } from '../../i18n';
import { BackLink, Card, ErrorBox, Gallery, Loading, Qr, StateBadge, TableDetails, confirmLink } from '../components';
import { fmtLeft, fmtLength, fmtTime, lockKey } from '../format';
import { useAction, useMe, useNow, usePoll } from '../hooks';
import { GameCard, GameChoice, GameStarter } from './Game';

export function TablePage() {
  const t = useT();
  const { qr = '' } = useParams();
  const me = useMe();
  const res = usePoll(
    async () => {
      const r = await api<TableRes>('GET', `/t/${encodeURIComponent(qr)}`);
      noteServerTime(r.serverNow);
      return r;
    },
    [qr, me?.user?.id],
    3000,
  );
  const act = useAction();
  const path = `/t/${encodeURIComponent(qr)}`;
  /** Runs an action; its answer is the fresh table, and the user's activity changes too. */
  const doAction = (method: 'POST' | 'DELETE', sub: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<TableRes>(method, `${path}/${sub}`, body);
      noteServerTime(r.serverNow);
      res.set(r);
      void api('GET', '/me');
      return r;
    });

  if (res.error === 'err_not_found') return <div className="alert alert-danger">{t('t_not_found')}</div>;
  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const { location, table } = res.data;
  const user = me?.user;

  return (
    <div className="stack narrow">
      <BackLink to={`/l/${locKey(location.id)}`} />
      <div className="row between">
        <div>
          <p className="muted small">
            <Link to={`/l/${locKey(location.id)}`}>{location.name}</Link>
          </p>
          <h1>{table.name}</h1>
        </div>
        <StateBadge state={table.state} />
      </div>
      <TableDetails table={table} />
      {table.photos && <Gallery ids={table.photos} alt={table.name} small />}

      {table.myRejected && (
        <div className="alert alert-danger">
          {t('t_rejected', { reason: t(`reject_${table.myRejected.reason}`) })}
          {table.myRejected.note && ` – ${table.myRejected.note}`}
        </div>
      )}

      {/* Within the longest booking: closing ends it. */}
      {location.closesAt && location.closesAt - serverNow() < 2 * 60 * 60_000 && (
        <div className="alert alert-warn">{t('hours_table', { time: fmtTime(t, location.closesAt) })}</div>
      )}

      {table.eventSoon && table.state !== 'locked' && (
        <div className="alert alert-warn">
          {t('t_event_soon', { time: fmtTime(t, table.eventSoon.at), name: table.eventSoon.name })}{' '}
          <Link to={`/e/${table.eventSoon.eventId}`}>{t('t_event_open')}</Link>
        </div>
      )}

      {table.mine?.pending ? (
        <PendingTicket res={res.data} busy={act.busy} onAction={doAction} />
      ) : table.mine ? (
        <MyBooking res={res.data} busy={act.busy} onAction={doAction} />
      ) : table.state === 'closed' ? (
        <Card>
          <h2>{t('t_closed_title')}</h2>
          <p>{t('bar_closed')}</p>
        </Card>
      ) : table.state === 'locked' ? (
        <Card>
          <h2>{t('t_locked_title')}</h2>
          <p>
            <b>{table.lockReason && t(lockKey(table.lockReason))}</b>
            {table.lockNote && ` – ${table.lockNote}`}
          </p>
          {table.eventId && (
            <Link className="btn btn-primary" to={`/e/${table.eventId}`}>
              {t('t_event_open')}
            </Link>
          )}
        </Card>
      ) : res.data.bannedHere ? (
        <Card>
          <Status res={res.data} />
          <div className="alert alert-danger">{t('err_banned_here')}</div>
        </Card>
      ) : !user ? (
        <Card>
          <Status res={res.data} />
          <Link className="btn btn-primary btn-big" to={`/login?next=${encodeURIComponent(path)}`}>
            {t('t_login_to_book')}
          </Link>
        </Card>
      ) : table.state === 'free' || table.myQueue?.offered ? (
        <Card className="card-accent">
          {table.myQueue?.offered && table.offerUntil ? (
            <h2>{t('t_queue_offered', { time: fmtTime(t, table.offerUntil) })}</h2>
          ) : (
            <h2>{t('t_free_title')}</h2>
          )}
          <BookFlow
            busy={act.busy}
            until={table.eventSoon?.at}
            onBook={(minutes, conditionOk, note, game) => doAction('POST', 'book', { minutes, conditionOk, note, ...(game ? { game } : {}) })}
          />
        </Card>
      ) : (
        <Card>
          <Status res={res.data} />
          <QueueBox res={res.data} busy={act.busy} onAction={doAction} />
        </Card>
      )}

      {/* PLAN.md 16.: the game for the stats; its booker may start one later too. */}
      {user && table.game && (table.game.mine || table.game.inPlay) && <GameCard qr={qr} table={table} onTable={res.set} />}
      {table.mine && !table.mine.pending && !table.game && (
        <GameStarter
          busy={act.busy}
          onStart={(format) =>
            act.run(async () => {
              const r = await api<TableRes>('PATCH', `${path}/game`, { format });
              res.set(r);
              return r;
            })
          }
        />
      )}

      <ErrorBox error={act.error} />
      {user && table.state !== 'closed' && <ReportBox path={path} />}
    </div>
  );
}

function Status({ res }: { res: TableRes }) {
  const t = useT();
  const { table } = res;
  return (
    <>
      <h2>
        {table.state === 'offered'
          ? t('t_offered_title')
          : table.state === 'busy'
            ? t('t_busy_title')
            : table.state === 'pending'
              ? t('state_pending')
              : t('t_free_title')}
      </h2>
      {table.state === 'pending' && <p>{t('t_pending_other')}</p>}
      {table.state === 'busy' && table.endsAt && <p>{t('t_ends', { time: fmtTime(t, table.endsAt) })}</p>}
      {table.state === 'offered' && table.offerUntil && <p>{t('t_free_until_offer', { time: fmtTime(t, table.offerUntil) })}</p>}
      {table.queue > 0 && <p className="muted">{t('t_queue_count', { n: table.queue })}</p>}
    </>
  );
}

type OnAction = (method: 'POST' | 'DELETE', sub: string, body?: unknown) => Promise<unknown>;

function QueueBox({ res, busy, onAction }: { res: TableRes; busy: boolean; onAction: OnAction }) {
  const t = useT();
  const q = res.table.myQueue;
  if (q)
    return (
      <div className="stack">
        <div className="alert alert-ok big-text">{t('t_queue_pos', { n: q.position })}</div>
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => onAction('POST', 'queue')}>
            {t('t_queue_still')}
          </button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => onAction('DELETE', 'queue')}>
            {t('t_queue_leave')}
          </button>
        </div>
      </div>
    );
  return (
    <div className="stack">
      <p className="muted small">{t('t_queue_text', { n: res.location.settings.offerMin })}</p>
      <button className="btn btn-primary btn-big" disabled={busy} onClick={() => onAction('POST', 'queue')}>
        {t('t_queue_join')}
      </button>
    </div>
  );
}

function BookFlow({
  busy,
  until,
  onBook,
}: {
  busy: boolean;
  /** An event takes the table then: longer bookings cannot be asked for. */
  until?: number;
  onBook: (m: BookingMinutes, ok: boolean, note?: string, game?: GameFormat) => void;
}) {
  const t = useT();
  const now = useNow(15000);
  const [condition, setCondition] = useState<'ask' | 'ok' | 'bad'>('ask');
  const [note, setNote] = useState('');
  const [game, setGame] = useState<GameFormat | null>(null);
  if (condition === 'ask')
    return (
      <div className="stack">
        <h3>{t('t_condition_q')}</h3>
        <p className="muted small">{t('t_condition_text')}</p>
        <div className="row">
          <button className="btn btn-primary btn-big" onClick={() => setCondition('ok')}>
            {t('t_condition_ok')}
          </button>
          <button className="btn btn-big" onClick={() => setCondition('bad')}>
            {t('t_condition_bad')}
          </button>
        </div>
      </div>
    );
  return (
    <div className="stack">
      {condition === 'bad' && (
        <label>
          {t('t_condition_note')}
          <textarea autoComplete="off" name="note" value={note} maxLength={1000} rows={3} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <GameChoice format={game} onChange={setGame} />
      <h3>{t('t_choose_length')}</h3>
      <div className="row">
        {BOOKING_MINUTES.map((m) => (
          <button
            key={m}
            className="btn btn-primary btn-big"
            disabled={busy || (condition === 'bad' && !note.trim()) || (until !== undefined && now + m * 60_000 > until)}
            onClick={() => onBook(m, condition === 'ok', condition === 'bad' ? note.trim() : undefined, game ?? undefined)}
          >
            {t('t_book', { length: fmtLength(t, m) })}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The request waiting for the bar: the QR code the bar scans, with a live clock against screenshots. */
function PendingTicket({ res, busy, onAction }: { res: TableRes; busy: boolean; onAction: OnAction }) {
  const t = useT();
  const me = useMe();
  const now = useNow();
  const p = res.table.mine!.pending!;
  return (
    <>
      <Card className="ticket ticket-pending">
        <p className="ticket-label">{t('t_pending_title')}</p>
        <p className="ticket-name">{me?.user?.name}</p>
        <p className="ticket-table">
          {res.table.name} · {fmtLength(t, p.minutes)}
        </p>
        <div className="ticket-qr">
          <Qr value={confirmLink(p.token)} size={240} />
        </div>
        <p className="ticket-clock">{new Date(now).toLocaleTimeString(t.locale)}</p>
        <p className="ticket-code">{t('t_pending_code', { code: p.code })}</p>
        <p className="ticket-left">{t('t_pending_expires', { time: fmtLeft(p.expiresAt - now) })}</p>
      </Card>
      <p className="muted small">{t('t_pending_text')}</p>
      <button className="btn btn-ghost" disabled={busy} onClick={() => confirm(t('t_pending_cancel_confirm')) && onAction('DELETE', 'book')}>
        {t('t_pending_cancel')}
      </button>
    </>
  );
}

function MyBooking({ res, busy, onAction }: { res: TableRes; busy: boolean; onAction: OnAction }) {
  const t = useT();
  const me = useMe();
  const now = useNow();
  const mine = res.table.mine!;
  const left = mine.endsAt - now;
  const soon = left < 5 * 60_000;
  const canExtendNow = now >= mine.extendFrom && res.table.queue === 0;
  return (
    <>
      {/* The card shown at the bar: a live clock, so a screenshot does not pass. */}
      <Card className={`ticket ${mine.ball === 'out' ? 'ticket-ball' : ''}`}>
        <p className="ticket-label">{t('t_mine_title')}</p>
        <p className="ticket-name">{me?.user?.name}</p>
        <p className="ticket-table">{res.table.name}</p>
        <p className="ticket-clock">{new Date(now).toLocaleTimeString(t.locale)}</p>
        <p className={`ticket-left ${soon ? 'warn' : ''}`}>{t('remaining', { time: fmtLeft(left) })}</p>
        <p className="ticket-ball-state">
          {mine.ball === 'none' ? t('t_show_bar') : mine.ball === 'out' ? t('t_ball_out') : t('t_ball_back')}
        </p>
      </Card>
      {soon && mine.ball === 'out' && <div className="alert alert-warn">{t('t_ending_soon')}</div>}

      <Card>
        <div className="row">
          {BOOKING_MINUTES.map((m) => (
            <button
              key={m}
              className="btn"
              disabled={busy || !canExtendNow || mine.endsAt + m * 60_000 > mine.maxEndsAt}
              onClick={() => onAction('POST', 'extend', { minutes: m })}
            >
              {t('t_extend', { length: fmtLength(t, m) })}
            </button>
          ))}
        </div>
        <p className="muted small">
          {res.table.queue > 0
            ? t('t_extend_queue')
            : mine.endsAt + 30 * 60_000 > mine.maxEndsAt
              ? t('t_extend_max')
              : now < mine.extendFrom
                ? t('t_extend_from', { time: fmtTime(t, mine.extendFrom) })
                : ''}
        </p>
        <button
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => confirm(t('t_end_confirm')) && onAction('POST', 'end')}
        >
          {t('t_end')}
        </button>
      </Card>
    </>
  );
}

function ReportBox({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const act = useAction();
  if (sent) return <p className="muted small">{t('t_report_sent')}</p>;
  if (!open)
    return (
      <button className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
        ⚠ {t('t_report')}
      </button>
    );
  return (
    <Card>
      <h3>{t('t_report_title')}</h3>
      <textarea autoComplete="off" name="note" value={note} rows={3} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      <div className="row">
        <button
          className="btn btn-primary"
          disabled={act.busy || !note.trim()}
          onClick={() => act.run(() => api('POST', `${path}/report`, { note: note.trim() })).then((r) => r && setSent(true))}
        >
          {t('t_report_send')}
        </button>
        <button className="btn btn-ghost" onClick={() => setOpen(false)}>
          {t('cancel')}
        </button>
      </div>
      <ErrorBox error={act.error} />
    </Card>
  );
}
