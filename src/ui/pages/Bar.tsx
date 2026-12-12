// The bar's screen: every table at a glance, the requests to approve, the balls, opening and
// closing. For the location's bar users and for admins, logged in with their own accounts.
import { locKey, useLocId } from '../where';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { BarRes, ConfirmView, LocationSummary, TableView } from '../../../shared/api';
import { LOCK_MINUTES, LOCK_REASONS, REJECT_REASONS, type LockReason, type RejectReason } from '../../../shared/types';
import { ApiError, api, noteServerTime } from '../../api';
import { useT } from '../../i18n';
import { BackLink, fromHere, Avatar, Card, ErrorBox, Loading, StateBadge, tokenOfScan } from '../components';
import { fmtDateTime, fmtLeft, fmtLength, fmtTime, lockKey } from '../format';
import { useAction, useMe, useNow, usePoll } from '../hooks';
import { Tabs } from '../Tabs';
import { Scanner } from '../Scanner';
import { EventList } from './Event';

/** A bar user who works several bars picks one. */
export function BarListPage() {
  const t = useT();
  const me = useMe();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [], 0);
  const mine = (locs.data ?? []).filter((l) => me?.barOf.includes(l.id));
  if (mine.length === 1) return <Navigate to={`/bar/${locKey(mine[0].id)}`} replace />;
  return (
    <div className="stack narrow">
      <h1>{t('bar_choose')}</h1>
      {!locs.data ? (
        <Loading />
      ) : mine.length === 0 ? (
        <Card>
          <p>{t('bar_not_staff')}</p>
        </Card>
      ) : (
        mine.map((l) => (
          <Link key={l.id} to={`/bar/${locKey(l.id)}`} state={fromHere('/bar')} className="card card-link">
            <h3>{l.name}</h3>
            <p className="muted small">{l.address}</p>
          </Link>
        ))
      )}
    </div>
  );
}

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

/**
 * A player's booking-request QR code opened with a phone's own camera. For the location's bar
 * staff it opens the approval screen; anyone else is told that the bar scans it.
 */
export function ConfirmLinkPage() {
  const t = useT();
  const me = useMe();
  const { token = '' } = useParams();
  const nav = useNavigate();
  const [notBar, setNotBar] = useState(false);
  useEffect(() => {
    api<{ locationId: string }>('GET', `/confirm/${encodeURIComponent(token)}`)
      .then((r) => nav(`/bar/${locKey(r.locationId)}?confirm=${encodeURIComponent(token)}`, { replace: true }))
      .catch(() => setNotBar(true));
  }, [token, nav]);
  if (!notBar) return <Loading />;
  return (
    <Card className="narrow">
      <h1>{t('confirm_link_title')}</h1>
      <p>{t('confirm_link_text')}</p>
      {!me?.user && (
        <p className="muted small">
          {t('confirm_link_staff')} <Link to={`/login?next=${encodeURIComponent(`/c/${token}`)}`}>{t('auth_login')}</Link>
        </p>
      )}
    </Card>
  );
}

type Post = (path: string, body?: unknown) => Promise<boolean>;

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
          {/* The bar can show or reprint the table stickers (e.g. a torn one) itself. */}
          <Link className="btn" to={`/bar/${locKey(id)}/qr`}>
            {t('admin_qr_sheet')}
          </Link>
          <Link className="btn" to={`/l/${locKey(id)}/photos`}>
            {t('photos_manage')}
          </Link>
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
      <div className={`alert ${loc.barOpen ? 'alert-ok' : 'alert-warn'}`}>{loc.barOpen ? t('bar_open') : t('bar_closed')}</div>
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
                                ↩ {t('bar_ball_back')}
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
            label: t('bar_balls'),
            count: data.ballsOut.length,
            content: (
              <>
                <Card>
                  <h2>{t('bar_balls')}</h2>
                  {data.ballsOut.length === 0 && <p className="muted">{t('bar_no_balls')}</p>}
                  <ul className="list">
                    {data.ballsOut.map((b) => (
                      <li key={b.bookingId} className={b.overdue ? 'overdue' : ''}>
                        <div>
                          <b>{b.player}</b> · {b.tableName} · <span className="muted">{t('bar_ball_since', { time: fmtTime(t, b.since) })}</span>
                          {b.overdue && <span className="badge badge-locked">{t('bar_overdue')}</span>}
                        </div>
                        <div className="row">
                          <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => post(`/bookings/${b.bookingId}/ball`, { ball: 'back' })}>
                            {t('bar_ball_back')}
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            disabled={act.busy}
                            onClick={() => confirm(t('bar_ball_lost_confirm')) && post(`/bookings/${b.bookingId}/ball`, { ball: 'lost' })}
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
                      </li>
                    ))}
                  </ul>
                </Card>
              </>
            ),
          },
        ]}
      />
    </div>
  );
}

/** After a scan: who asks for which table; approve (the ball goes out) or reject. */
function ConfirmDialog({ id, token, busy, post, onClose }: { id: string; token: string; busy: boolean; post: Post; onClose: () => void }) {
  const t = useT();
  const [view, setView] = useState<ConfirmView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  useEffect(() => {
    api<ConfirmView>('GET', `/bar/${id}/confirm/${encodeURIComponent(token)}`)
      .then(setView)
      .catch((e: ApiError) => setError(e.key));
  }, [id, token]);
  const path = `/confirm/${encodeURIComponent(token)}`;

  if (rejecting && view)
    return (
      <RejectDialog
        name={view.player}
        busy={busy}
        onCancel={() => setRejecting(false)}
        onReject={(reason, note) => post(path, { approve: false, reason, note }).then((ok) => ok && onClose())}
      />
    );
  const blocked = !!view && (view.overdueBalls > 0 || view.banned);
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_confirm_title')}</h2>
        {error && <ErrorBox error={error} />}
        {!view && !error && <Loading />}
        {view && (
          <div className="stack">
            {view.avatarId && (
              <div className="center">
                <Avatar id={view.avatarId} name={view.player} size={140} />
              </div>
            )}
            <p className="ticket-name">{view.player}</p>
            <p className="big-text">
              <b>{view.tableName}</b>
            </p>
            <p>{t('bar_confirm_length', { length: fmtLength(t, view.minutes) })}</p>
            <p className="muted small">{t('bar_confirm_expires', { time: fmtTime(t, view.expiresAt) })}</p>
            {!view.conditionOk && <div className="alert alert-warn">{t('bar_condition_bad', { note: view.conditionNote ?? '' })}</div>}
            {view.overdueBalls > 0 && <div className="alert alert-danger">{t('bar_confirm_overdue')}</div>}
            {view.banned && <div className="alert alert-danger">{t('bar_confirm_banned')}</div>}
            <button className="btn btn-primary btn-big" disabled={busy || blocked} onClick={() => post(path, { approve: true }).then((ok) => ok && onClose())}>
              ⚽ {t('bar_approve')}
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={() => setRejecting(true)}>
              {t('bar_reject')}
            </button>
          </div>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          {t('cancel')}
        </button>
      </Card>
    </div>
  );
}

/** Approving without a camera: the four digits on the player's screen. */
function CodeDialog({
  table,
  busy,
  error,
  onCancel,
  onApprove,
}: {
  table: TableView;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onApprove: (code: string) => void;
}) {
  const t = useT();
  const [code, setCode] = useState('');
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>
          {table.player} · {table.name}
        </h2>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            onApprove(code);
          }}
        >
          <label>
            {t('bar_code')}
            <input name="code"
              className="code-input"
              value={code}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              autoFocus
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <ErrorBox error={error} />
          <button className="btn btn-primary btn-big" disabled={busy || code.length !== 4}>
            ⚽ {t('bar_approve')}
          </button>
        </form>
        <button className="btn btn-ghost" onClick={onCancel}>
          {t('cancel')}
        </button>
      </Card>
    </div>
  );
}

function RejectDialog({
  name,
  busy,
  onCancel,
  onReject,
}: {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onReject: (reason: RejectReason, note: string) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<RejectReason>('not_here');
  const [note, setNote] = useState('');
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_reject_title', { name })}</h2>
        <label>
          {t('bar_lock_reason')}
          <select name="reason" value={reason} onChange={(e) => setReason(e.target.value as RejectReason)}>
            {REJECT_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`reject_${r}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_reject_note')}
          <input autoComplete="off" name="note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn btn-danger" disabled={busy} onClick={() => onReject(reason, note.trim())}>
            {t('bar_reject')}
          </button>
          <button className="btn btn-ghost" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      </Card>
    </div>
  );
}

function LockDialog({
  table,
  busy,
  onCancel,
  onLock,
}: {
  table: TableView;
  busy: boolean;
  onCancel: () => void;
  onLock: (reason: LockReason, note: string, minutes?: number) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<LockReason>('damage');
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState(0);
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_lock_title', { name: table.name })}</h2>
        <label>
          {t('bar_lock_reason')}
          <select name="reason" value={reason} onChange={(e) => setReason(e.target.value as LockReason)}>
            {LOCK_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(lockKey(r))}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_lock_until')}
          <select name="minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            <option value={0}>{t('bar_lock_forever')}</option>
            {LOCK_MINUTES.map((m) => (
              <option key={m} value={m}>
                {fmtLength(t, m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_lock_note')}
          <input autoComplete="off" name="note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn btn-danger" disabled={busy} onClick={() => onLock(reason, note.trim(), minutes || undefined)}>
            {t('bar_lock')}
          </button>
          <button className="btn btn-ghost" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      </Card>
    </div>
  );
}
