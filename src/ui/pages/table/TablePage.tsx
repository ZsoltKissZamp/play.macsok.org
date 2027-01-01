// The page a table's QR code opens: the most used screen of the app.
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { TableRes } from '../../../../shared/api';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { Button, BackLink, Card, ErrorBox, Gallery, Loading, StateBadge, TableDetails } from '../../components';
import { EnterButtons } from '../../components/Enter';
import { PageError } from '../../components/NotFound';
import { Stale } from '../../components/Stale';
import { fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, useNow, usePageTitle, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { BookFlow, MyBooking, PendingTicket } from './booking';
import { FaultPhoto } from './FaultPhoto';
import { GameCard, GameStarter } from './game';
import { LeaveQueue, QueueBox, Status } from './queue';
import { VerifyFirst } from './VerifyFirst';
import { Icon } from '../../components/Icon';

export function TablePage() {
  const t = useT();
  const { qr = '' } = useParams();
  const me = useMe();
  const now = useNow(60_000);
  const res = usePoll(
    () => api<TableRes>('GET', `/t/${encodeURIComponent(qr)}`),
    [qr, me?.user?.id],
    3000,
  );
  usePageTitle(res.data?.table.name, res.data?.location.name);
  const act = useAction();
  const path = `/t/${encodeURIComponent(qr)}`;
  /** Runs an action; its answer is the fresh table, and the user's activity changes too. */
  const doAction = (method: 'POST' | 'DELETE', sub: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<TableRes>(method, `${path}/${sub}`, body);
      res.set(r);
      void refreshMe().catch(() => undefined);
      return r;
    });

  // The bar approved, the queue moved…: the strip on the other pages must not say the old state.
  const own = res.data && JSON.stringify([res.data.table.mine?.endsAt, !!res.data.table.mine?.pending, res.data.table.mine?.ball, res.data.table.myQueue]);
  const seen = useRef(own);
  useEffect(() => {
    if (own === seen.current) return;
    const first = seen.current === null;
    seen.current = own;
    if (!first && me?.user) void refreshMe().catch(() => undefined);
  }, [own, me?.user]);

  if (res.error && (!res.data || res.error === 'err_not_found')) return <PageError error={res.error} why={t('t_not_found')} />;
  if (!res.data) return <Loading />;
  const { location, table } = res.data;
  const user = me?.user;
  // With one's own booking the ticket is on top: it says the state, and what the table is like comes after it.
  const about = (
    <>
      <TableDetails table={table} />
      {table.photos && <Gallery ids={table.photos} alt={table.name} small />}
    </>
  );

  return (
    <div className="stack narrow">
      <BackLink to={`/l/${locKey(location.id)}`} />
      <Stale trouble={res.trouble} />
      <div className="row between">
        <div>
          <p className="muted small">
            <Link className="link-line" to={`/l/${locKey(location.id)}`}>{location.name}</Link>
          </p>
          <h1>{table.name}</h1>
        </div>
        {!table.mine && !table.off && <StateBadge state={table.state} />}
      </div>
      {!table.mine && about}

      {table.myRejected && (
        <div className="alert alert-danger">
          {t('t_rejected', { reason: t(`reject_${table.myRejected.reason}`) })}
          {table.myRejected.note && ` – ${table.myRejected.note}`}
        </div>
      )}

      {/* While they play, it is said where the booking could be made longer. */}
      {table.off && (!table.mine || table.mine.pending) && <div className="alert alert-warn">{t('err_table_off')}</div>}

      {/* Within the longest booking: closing ends it. */}
      {location.closesAt && location.closesAt - now < 2 * 60 * 60_000 && (
        <div className="alert alert-warn">{t('hours_table', { time: fmtTime(t, location.closesAt, location.tz) })}</div>
      )}

      {table.eventSoon && table.state !== 'locked' && (
        <div className="alert alert-warn">
          {t(table.state === 'closed' ? 't_event_soon_closed' : 't_event_soon', { time: fmtTime(t, table.eventSoon.at, location.tz), name: table.eventSoon.name })}{' '}
          <Link to={`/e/${table.eventSoon.eventId}`}>{t('t_event_open')}</Link>
        </div>
      )}

      {table.mine?.pending ? (
        <PendingTicket res={res.data} busy={act.busy} onAction={doAction} />
      ) : table.mine ? (
        <MyBooking res={res.data} busy={act.busy} onAction={doAction} />
      ) : table.off ? (
        table.myQueue && <LeaveQueue busy={act.busy} onAction={doAction} />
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
            <Button kind="primary" to={`/e/${table.eventId}`}>
              {t('t_event_open')}
            </Button>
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
          <p>{t('t_login_to_book')}</p>
          <EnterButtons next={path} goal={table.name} />
        </Card>
      ) : !user.verified ? (
        <Card className="card-accent">
          <Status res={res.data} />
          <VerifyFirst email={user.email} path={path} name={table.name} />
        </Card>
      ) : table.state === 'free' || table.myQueue?.offered ? (
        <Card className="card-accent">
          {table.myQueue?.offered && table.offerUntil ? (
            <h2>{t('t_queue_offered', { time: fmtTime(t, table.offerUntil, location.tz) })}</h2>
          ) : (
            <h2>{t('t_free_title')}</h2>
          )}
          <BookFlow
            busy={act.busy}
            until={table.eventSoon?.at}
            photos={location.faultPhoto}
            onBook={(b) => doAction('POST', 'book', b)}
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
      {table.mine && about}
      {user && table.state !== 'closed' && <ReportBox path={path} />}
    </div>
  );
}

function ReportBox({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  /** If they want. */
  const [photo, setPhoto] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const act = useAction();
  if (sent) return <p className="muted small">{t('t_report_sent')}</p>;
  if (!open)
    return (
      <Button kind="ghost" size="dense" onClick={() => setOpen(true)}>
        <Icon name="warn" /> {t('t_report')}
      </Button>
    );
  return (
    <Card>
      <h3>{t('t_report_title')}</h3>
      <textarea autoComplete="off" name="note" value={note} rows={3} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
      <FaultPhoto photo={photo} busy={act.busy} onChange={setPhoto} />
      <div className="row">
        <Button
          kind="primary"
          disabled={act.busy || !note.trim()}
          onClick={() => act.run(() => api('POST', `${path}/report`, { note: note.trim(), ...(photo ? { data: photo } : {}) })).then((r) => r && setSent(true))}
        >
          {t('t_report_send')}
        </Button>
        <Button kind="ghost" onClick={() => setOpen(false)}>
          {t('cancel')}
        </Button>
      </div>
      <ErrorBox error={act.error} />
    </Card>
  );
}
