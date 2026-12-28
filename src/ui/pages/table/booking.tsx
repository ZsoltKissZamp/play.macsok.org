// Asking for the table, the ticket shown at the bar, one's running booking.
import { useState } from 'react';
import type { TableRes } from '../../../../shared/api';
import { BOOKING_MINUTES, type BookingMinutes, type GameFormat } from '../../../../shared/types';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Card, confirmLink, gearKey, Qr } from '../../components';
import { fmtLeft, fmtLength, fmtTime } from '../../lib/format';
import { PushOffer } from '../../components/Push';
import { useMe, useNow } from '../../lib/hooks';
import { FaultPhoto } from './FaultPhoto';
import { GameChoice } from './game';

export type OnAction = (method: 'POST' | 'DELETE', sub: string, body?: unknown) => Promise<unknown>;

export function BookFlow({
  busy,
  until,
  photos,
  onBook,
}: {
  busy: boolean;
  /** An event takes the table then: longer bookings cannot be asked for. */
  until?: number;
  /** A fault may come with a photo here. */
  photos: boolean;
  onBook: (b: { minutes: BookingMinutes; conditionOk: boolean; note?: string; game?: GameFormat; data?: string }) => void;
}) {
  const t = useT();
  const now = useNow(15000);
  const [condition, setCondition] = useState<'ask' | 'ok' | 'bad'>('ask');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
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
      {condition === 'bad' && photos && <FaultPhoto photo={photo} busy={busy} onChange={setPhoto} />}
      <GameChoice format={game} onChange={setGame} />
      <h3>{t('t_choose_length')}</h3>
      <div className="row">
        {BOOKING_MINUTES.map((m) => (
          <button
            key={m}
            className="btn btn-primary btn-big"
            disabled={busy || (condition === 'bad' && !note.trim()) || (until !== undefined && now + m * 60_000 > until)}
            onClick={() =>
              onBook({
                minutes: m,
                conditionOk: condition === 'ok',
                ...(condition === 'bad' ? { note: note.trim(), ...(photo && photos ? { data: photo } : {}) } : {}),
                ...(game ? { game } : {}),
              })
            }
          >
            {t('t_book', { length: fmtLength(t, m) })}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The request waiting for the bar: the QR code the bar scans, with a live clock against screenshots. */
export function PendingTicket({ res, busy, onAction }: { res: TableRes; busy: boolean; onAction: OnAction }) {
  const t = useT();
  const ask = useAsk();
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
      <p className="muted small">{t(gearKey('t_pending_text', res.table.sport))}</p>
      <button className="btn btn-ghost" disabled={busy} onClick={() => ask({ text: t('t_pending_cancel_confirm'), yes: t('t_pending_cancel'), danger: true, onYes: () => void onAction('DELETE', 'book') })}>
        {t('t_pending_cancel')}
      </button>
    </>
  );
}

export function MyBooking({ res, busy, onAction }: { res: TableRes; busy: boolean; onAction: OnAction }) {
  const t = useT();
  const ask = useAsk();
  const me = useMe();
  const now = useNow();
  const mine = res.table.mine!;
  const { sport, queue } = res.table;
  const left = mine.endsAt - now;
  const soon = left < 5 * 60_000;
  const fits = BOOKING_MINUTES.filter((m) => mine.endsAt + m * 60_000 <= mine.maxEndsAt);
  /** Why it cannot be made longer now; else the lengths that can be had. */
  const notNow =
    queue > 0 ? t('t_extend_queue') : !fits.length ? t('t_extend_max') : now < mine.extendFrom ? t('t_extend_from', { time: fmtTime(t, mine.extendFrom) }) : null;
  return (
    <>
      {/* The card shown at the bar: a live clock, so a screenshot does not pass. */}
      <Card className={`ticket ${mine.ball === 'out' ? 'ticket-ball' : ''}`}>
        <p className="ticket-label">{t('t_mine_title')}</p>
        <p className="ticket-name">{me?.user?.name}</p>
        <p className="ticket-table">{res.table.name}</p>
        {/* In minutes, for a glance; to the second when it is about to end. */}
        <p className={`ticket-time ${soon ? 'warn' : ''}`}>{t('remaining', { time: soon ? fmtLeft(left) : fmtLength(t, Math.ceil(left / 60_000)) })}</p>
        <p className="ticket-clock small">{new Date(now).toLocaleTimeString(t.locale)}</p>
        <p className="ticket-ball-state">
          {t(gearKey(mine.ball === 'none' ? 't_show_bar' : mine.ball === 'back' ? 't_ball_back' : soon ? 't_ending_soon' : 't_ball_out', sport))}
        </p>
      </Card>

      <div className="row between booking-actions">
        {notNow ? (
          <p className="muted small">{notNow}</p>
        ) : (
          <div className="row">
            {fits.map((m, i) => (
              <button key={m} className={`btn ${i ? '' : 'btn-primary'}`} disabled={busy} onClick={() => onAction('POST', 'extend', { minutes: m })}>
                {t('t_extend', { length: fmtLength(t, m) })}
              </button>
            ))}
          </div>
        )}
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            ask({
              text: [t('t_end_confirm'), ...(mine.ball === 'out' ? [t(gearKey('ball_due', sport))] : [])].join(' '),
              yes: t('t_end'),
              danger: true,
              onYes: () => void onAction('POST', 'end'),
            })
          }
        >
          {t('t_end')}
        </button>
      </div>
      <PushOffer />
    </>
  );
}
