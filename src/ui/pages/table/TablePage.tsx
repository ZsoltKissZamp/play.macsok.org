// The page a table's QR code opens: the most used screen of the app.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { TableRes } from '../../../../shared/api';
import { ApiError, api, noteServerTime, serverNow } from '../../../api';
import { useT } from '../../../i18n';
import { BackLink, Card, ErrorBox, Gallery, Loading, PhotoButton, StateBadge, TableDetails } from '../../components';
import { fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { toJpeg } from '../../lib/images';
import { locKey } from '../../lib/where';
import { BookFlow, MyBooking, PendingTicket } from './booking';
import { GameCard, GameStarter } from './game';
import { QueueBox, Status } from './queue';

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

function ReportBox({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  /** A photo of the damage, if they want: base64 JPEG. */
  const [photo, setPhoto] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const act = useAction();
  const pick = (f: File) =>
    void act.run(async () =>
      setPhoto(
        await toJpeg(f, 1600).catch(() => {
          throw new ApiError('err_bad_image', 400);
        }),
      ),
    );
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
      {photo ? (
        <div className="fb-thumb">
          <img src={`data:image/jpeg;base64,${photo}`} alt="" />
          <button type="button" className="fb-thumb-x" aria-label={t('fb_remove_image')} title={t('fb_remove_image')} onClick={() => setPhoto(null)}>
            ×
          </button>
        </div>
      ) : (
        <PhotoButton className="btn btn-sm self-start" label={t('fb_add_image')} busy={act.busy} onFile={pick} />
      )}
      <div className="row">
        <button
          className="btn btn-primary"
          disabled={act.busy || !note.trim()}
          onClick={() => act.run(() => api('POST', `${path}/report`, { note: note.trim(), ...(photo ? { data: photo } : {}) })).then((r) => r && setSent(true))}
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
