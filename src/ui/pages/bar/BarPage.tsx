// The bar's screen of one location: the requests, the tables, the balls.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { BarRes, TableView } from '../../../../shared/api';
import { api, noteServerTime } from '../../../api';
import { useT } from '../../../i18n';
import { BarAlert } from '../../components/Hours';
import { QrStickers } from '../../components/QrStickers';
import { Scanner } from '../../components/Scanner';
import { Tabs } from '../../components/Tabs';
import { BackLink, Card, ErrorBox, Gallery, gearKey, Loading, StateBadge, tokenOfScan } from '../../components';
import { fmtDateTime, fmtLeft, fmtLength, fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, useNow, usePoll } from '../../lib/hooks';
import { locKey, useLocId } from '../../lib/where';
import { EventList } from '../event';
import { Photos } from '../location/Photos';
import { CodeDialog, ConfirmDialog, LockDialog, type Post, RejectDialog } from './dialogs';

export function BarPage() {
  const t = useT();
  const id = useLocId();
  const [q] = useSearchParams();
  const nav = useNavigate();
  const me = useMe();
  // A player's QR code opened with this device's own camera (via /c/<token>).
  const confirmToken = q.get('confirm');
  const here = `/bar/${locKey(id)}${confirmToken ? `?confirm=${encodeURIComponent(confirmToken)}` : ''}`;

  const res = usePoll(
    async () => {
      const r = await api<BarRes>('GET', `/bar/${id}`);
      noteServerTime(r.serverNow);
      return r;
    },
    [id, me?.user?.id],
    5000,
  );

  if (res.error === 'err_login_required' || (!me?.user && res.error))
    return (
      <Card className="narrow">
        <h1>{t('bar_login_title')}</h1>
        <p>{t('bar_login_text')}</p>
        <Link className="btn btn-primary" to={`/login?next=${encodeURIComponent(here)}`}>
          {t('auth_login')}
        </Link>
      </Card>
    );
  if (res.error === 'err_forbidden')
    return (
      <Card className="narrow">
        <p>{t('bar_not_staff')}</p>
      </Card>
    );
  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  return (
    <BarView id={id} data={res.data} set={res.set} initialToken={confirmToken} onTokenDone={() => nav(`/bar/${locKey(id)}`, { replace: true })} />
  );
}

function BarView({
  id,
  data,
  set,
  initialToken,
  onTokenDone,
}: {
  id: string;
  data: BarRes;
  set: (r: BarRes) => void;
  initialToken: string | null;
  onTokenDone: () => void;
}) {
  const t = useT();
  const now = useNow();
  const act = useAction();
  const [locking, setLocking] = useState<TableView | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(initialToken);
  const [withCode, setWithCode] = useState<TableView | null>(null);
  const [rejecting, setRejecting] = useState<TableView | null>(null);
  const loc = data.location;
  const tables = loc.tables.filter((tb) => tb.active);
  const sports = tables.map((tb) => tb.sport);
  const pending = tables.filter((tb) => tb.state === 'pending' && tb.bookingId);
  const post: Post = async (path, body) =>
    !!(await act.run(async () => {
      const r = await api<BarRes>('POST', `/bar/${id}${path}`, body);
      noteServerTime(r.serverNow);
      set(r);
      return true;
    }));
  const closeToken = () => {
    setToken(null);
    if (initialToken) onTokenDone();
  };

  return (
    <div className="stack bar">
      <BackLink to={`/l/${locKey(id)}`} />
      <div className="row between">
        <h1>{t('bar_title', { name: loc.name })}</h1>
        <span className="row">
          {loc.barOpen ? (
            <button className="btn btn-danger" disabled={act.busy} onClick={() => confirm(t('bar_close_confirm')) && post('/open', { open: false })}>
              {t('bar_close_btn')}
            </button>
          ) : (
            <button className="btn btn-primary btn-big" disabled={act.busy} onClick={() => post('/open', { open: true })}>
              {t('bar_open_btn')}
            </button>
          )}
        </span>
      </div>
      <BarAlert loc={loc} />
      {loc.barOpen && (
        <button
          className="btn btn-primary btn-big bar-scan"
          onClick={() => {
            setScanError(null);
            setScanning(true);
          }}
        >
          ▣ {t('bar_scan')}
        </button>
      )}
      <ErrorBox error={act.error} />

      {pending.length > 0 && (
        <Card className="card-accent">
          <h2>
            {t('bar_pending')} ({pending.length})
          </h2>
          <ul className="list">
            {pending.map((tb) => (
              <li key={tb.id}>
                <div>
                  <b>{tb.player}</b> · {tb.name} ·{' '}
                  <span className="muted">
                    {t('bar_pending_row', { length: fmtLength(t, tb.minutes ?? 30), time: fmtTime(t, tb.endsAt!) })}
                  </span>
                  {!tb.conditionOk && <div className="small warn">{t('bar_condition_bad', { note: tb.conditionNote ?? '' })}</div>}
                  {tb.conditionImageId && <Gallery ids={[tb.conditionImageId]} alt={t('bar_reports')} small noSmall />}
                </div>
                <div className="row">
                  <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => setWithCode(tb)}>
                    {t('bar_approve_code')}
                  </button>
                  <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => setRejecting(tb)}>
                    {t('bar_reject')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {scanning && (
        <Scanner
          error={scanError}
          onClose={() => setScanning(false)}
          onText={(text) => {
            const tok = tokenOfScan(text);
            if (!tok) return setScanError('bar_scan_bad');
            setScanning(false);
            setToken(tok);
          }}
        />
      )}
      {token && <ConfirmDialog id={id} token={token} busy={act.busy} post={post} onClose={closeToken} />}
      {withCode && (
        <CodeDialog
          table={withCode}
          busy={act.busy}
          error={act.error}
          onCancel={() => setWithCode(null)}
          onApprove={(code) => post(`/bookings/${withCode.bookingId}/approve`, { code }).then((ok) => ok && setWithCode(null))}
        />
      )}
      {rejecting && (
        <RejectDialog
          name={rejecting.player ?? ''}
          busy={act.busy}
          onCancel={() => setRejecting(null)}
          onReject={(reason, note) => post(`/bookings/${rejecting.bookingId}/reject`, { reason, note }).then((ok) => ok && setRejecting(null))}
        />
      )}
      {locking && (
        <LockDialog
          table={locking}
          busy={act.busy}
          onCancel={() => setLocking(null)}
          onLock={(reason, note, minutes) => post(`/tables/${locking.id}/lock`, { reason, note, minutes }).then((ok) => ok && setLocking(null))}
        />
      )}

      <Tabs
        key={id}
        tabs={[
          {
            id: 'tables',
            label: t('loc_tables'),
            content: (
              <>
                <div className="grid">
                  {tables.map((tb) => (
                    <Card key={tb.id} className={`bar-table state-${tb.state}`}>
                      <div className="row between">
                        <h2>{tb.name}</h2>
                        <StateBadge state={tb.state} />
                      </div>
                      {tb.state === 'busy' && tb.bookingId && (
                        <div className="stack">
                          <p className="big-text">
                            <b>{tb.player}</b>
                          </p>
                          <p>
                            {fmtTime(t, tb.startsAt!)}–{fmtTime(t, tb.endsAt!)} · {t('remaining', { time: fmtLeft(tb.endsAt! - now) })}
                          </p>
                          <div className="row">
                            {tb.ball === 'out' && (
                              <button className="btn btn-big" disabled={act.busy} onClick={() => post(`/bookings/${tb.bookingId}/ball`, { ball: 'back' })}>
                                ↩ {t(gearKey('bar_ball_back', tb.sport))}
                              </button>
                            )}
                            <button
                              className="btn btn-ghost"
                              disabled={act.busy}
                              onClick={() => confirm(t('bar_end_confirm', { name: tb.player ?? '' })) && post(`/bookings/${tb.bookingId}/end`)}
                            >
                              {t('bar_end')}
                            </button>
                          </div>
                        </div>
                      )}
                      {tb.state === 'pending' && (
                        <p>
                          <b>{tb.player}</b> · {t('bar_pending_row', { length: fmtLength(t, tb.minutes ?? 30), time: fmtTime(t, tb.endsAt!) })}
                        </p>
                      )}
                      {tb.state === 'offered' && tb.offerUntil && (
                        <p>
                          {tb.waiting?.[0]} · {t('until', { time: fmtTime(t, tb.offerUntil) })}
                        </p>
                      )}
                      {tb.state === 'locked' && (
                        <p>
                          <b>{tb.lockReason && t(lockKey(tb.lockReason))}</b>
                          {tb.lockNote && ` – ${tb.lockNote}`}
                          {tb.lockUntil && <span className="muted"> · {t('bar_locked_until', { time: fmtTime(t, tb.lockUntil) })}</span>}
                        </p>
                      )}
                      {tb.state !== 'locked' && tb.eventSoon && (
                        <p className="muted small">{t('t_event_soon', { time: fmtTime(t, tb.eventSoon.at), name: tb.eventSoon.name })}</p>
                      )}
                      {tb.waiting && tb.waiting.length > 0 && <p className="muted small">{t('bar_waiting', { names: tb.waiting.join(', ') })}</p>}
                      <div className="row table-actions">
                        {tb.eventId ? (
                          <Link className="btn btn-sm" to={`/e/${tb.eventId}`}>
                            {t('t_event_open')}
                          </Link>
                        ) : tb.state === 'locked' ? (
                          <button className="btn btn-sm" disabled={act.busy} onClick={() => post(`/tables/${tb.id}/unlock`)}>
                            {t('bar_unlock')}
                          </button>
                        ) : (
                          <button className="btn btn-sm" disabled={act.busy} onClick={() => setLocking(tb)}>
                            🔒 {t('bar_lock_table')}
                          </button>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              </>
            ),
          },
          { id: 'events', label: t('ev_title'), content: <EventList locationId={id} manage /> },
          {
            id: 'balls',
            label: t(gearKey('bar_balls', ...sports)),
            count: data.ballsOut.length,
            content: (
              <>
                <Card>
                  <h2>{t(gearKey('bar_balls', ...sports))}</h2>
                  {data.ballsOut.length === 0 && <p className="muted">{t(gearKey('bar_no_balls', ...sports))}</p>}
                  <ul className="list">
                    {data.ballsOut.map((b) => (
                      <li key={b.bookingId} className={b.overdue ? 'overdue' : ''}>
                        <div>
                          <b>{b.player}</b> · {b.tableName} · <span className="muted">{t('bar_ball_since', { time: fmtTime(t, b.since) })}</span>
                          {b.overdue && <span className="badge badge-locked">{t('bar_overdue')}</span>}
                        </div>
                        <div className="row">
                          <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => post(`/bookings/${b.bookingId}/ball`, { ball: 'back' })}>
                            {t(gearKey('bar_ball_back', b.sport))}
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            disabled={act.busy}
                            onClick={() => confirm(t(gearKey('bar_ball_lost_confirm', b.sport))) && post(`/bookings/${b.bookingId}/ball`, { ball: 'lost' })}
                          >
                            {t('bar_ball_lost')}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              </>
            ),
          },
          {
            id: 'reports',
            label: t('bar_reports'),
            count: data.reports.length,
            content: (
              <>
                <Card>
                  <h2>{t('bar_reports')}</h2>
                  {data.reports.length === 0 && <p className="muted">{t('bar_no_reports')}</p>}
                  <ul className="list">
                    {data.reports.map((r, i) => (
                      <li key={i}>
                        <span className="muted small">
                          {fmtDateTime(t, r.at)} · {r.tableName} · {r.userName}
                        </span>
                        <div>{r.note || '—'}</div>
                        {r.imageId && <Gallery ids={[r.imageId]} alt={t('bar_reports')} small noSmall />}
                      </li>
                    ))}
                  </ul>
                </Card>
              </>
            ),
          },
          // The bar can show or reprint the table stickers (e.g. a torn one) itself.
          { id: 'qr', label: t('tab_qr'), content: <QrStickers name={loc.name} tables={loc.tables} /> },
          { id: 'photos', label: t('photos_manage'), content: <Photos id={id} /> },
        ]}
      />
    </div>
  );
}
