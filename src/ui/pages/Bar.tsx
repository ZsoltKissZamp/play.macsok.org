// The bar's screen: every table at a glance, the balls, opening and closing.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { BarRes, TableView } from '../../../shared/api';
import { LOCK_REASONS, type LockReason } from '../../../shared/types';
import { ApiError, api, noteServerTime } from '../../api';
import { useT } from '../../i18n';
import { Card, ErrorBox, Loading, StateBadge } from '../components';
import { fmtDateTime, fmtLeft, fmtTime, lockKey } from '../format';
import { useAction, useNow, usePoll } from '../hooks';

export function BarPage() {
  const { id = '' } = useParams();
  const [q] = useSearchParams();
  const nav = useNavigate();
  const key = q.get('key');
  const [loggedIn, setLoggedIn] = useState(0);
  const login = useAction();

  // Opening the link with the key logs this device in, then the key leaves the address bar.
  const tried = useRef(false);
  useEffect(() => {
    if (!key || tried.current) return;
    tried.current = true;
    void login.run(() => api('POST', '/bar/login', { locationId: id, key })).then((r) => {
      nav(`/bar/${id}`, { replace: true });
      if (r) {
        setLoggedIn((n) => n + 1);
        void api('GET', '/me');
      }
    });
  }, [key, id, nav, login]);

  const res = usePoll(
    async () => {
      const r = await api<BarRes>('GET', `/bar/${id}`);
      noteServerTime(r.serverNow);
      return r;
    },
    [id, loggedIn],
    5000,
  );

  if (key) return <Loading />;
  if (res.error === 'err_forbidden' || res.error === 'err_login_required')
    return <BarLogin id={id} error={login.error} onDone={() => setLoggedIn((n) => n + 1)} />;
  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  return <BarView id={id} data={res.data} set={res.set} />;
}

function BarLogin({ id, error, onDone }: { id: string; error: string | null; onDone: () => void }) {
  const t = useT();
  const [key, setKey] = useState('');
  const act = useAction();
  return (
    <Card className="narrow">
      <h1>{t('bar_login_title')}</h1>
      <p className="muted">{t('bar_not_staff')}</p>
      <p>{t('bar_login_text')}</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(() => api('POST', '/bar/login', { locationId: id, key: key.trim() })).then((r) => {
            if (r) {
              onDone();
              void api('GET', '/me');
            }
          });
        }}
      >
        <label>
          {t('bar_key')}
          <input value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
        </label>
        <ErrorBox error={act.error ?? error} />
        <button className="btn btn-primary" disabled={act.busy || !key.trim()}>
          {t('bar_login')}
        </button>
      </form>
    </Card>
  );
}

function BarView({ id, data, set }: { id: string; data: BarRes; set: (r: BarRes) => void }) {
  const t = useT();
  const now = useNow();
  const act = useAction();
  const [locking, setLocking] = useState<TableView | null>(null);
  const loc = data.location;
  const post = (path: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<BarRes>('POST', `/bar/${id}${path}`, body);
      noteServerTime(r.serverNow);
      set(r);
    });

  return (
    <div className="stack bar">
      <div className="row between">
        <h1>{t('bar_title', { name: loc.name })}</h1>
        {loc.barOpen ? (
          <button className="btn btn-danger" disabled={act.busy} onClick={() => confirm(t('bar_close_confirm')) && post('/open', { open: false })}>
            {t('bar_close_btn')}
          </button>
        ) : (
          <button className="btn btn-primary btn-big" disabled={act.busy} onClick={() => post('/open', { open: true })}>
            {t('bar_open_btn')}
          </button>
        )}
      </div>
      <div className={`alert ${loc.barOpen ? 'alert-ok' : 'alert-warn'}`}>{loc.barOpen ? t('bar_open') : t('bar_closed')}</div>
      <ErrorBox error={act.error} />

      <div className="grid">
        {loc.tables
          .filter((tb) => tb.active)
          .map((tb) => (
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
                  {tb.pickupLate && <div className="alert alert-warn">{t('bar_pickup_late')}</div>}
                  <div className="row">
                    {tb.ball === 'none' || tb.ball === 'back' ? (
                      <button className="btn btn-primary btn-big" disabled={act.busy} onClick={() => post(`/bookings/${tb.bookingId}/ball`, { ball: 'out' })}>
                        ⚽ {t('bar_ball_give')}
                      </button>
                    ) : tb.ball === 'out' ? (
                      <button className="btn btn-big" disabled={act.busy} onClick={() => post(`/bookings/${tb.bookingId}/ball`, { ball: 'back' })}>
                        ↩ {t('bar_ball_back')}
                      </button>
                    ) : null}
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
              {tb.state === 'offered' && tb.offerUntil && (
                <p>
                  {tb.waiting?.[0]} · {t('until', { time: fmtTime(t, tb.offerUntil) })}
                </p>
              )}
              {tb.state === 'locked' && (
                <p>
                  <b>{tb.lockReason && t(lockKey(tb.lockReason))}</b>
                  {tb.lockNote && ` – ${tb.lockNote}`}
                </p>
              )}
              {tb.waiting && tb.waiting.length > 0 && <p className="muted small">{t('bar_waiting', { names: tb.waiting.join(', ') })}</p>}
              <div className="row">
                {tb.state === 'locked' ? (
                  <button className="btn btn-sm" disabled={act.busy} onClick={() => post(`/tables/${tb.id}/unlock`)}>
                    {t('bar_unlock')}
                  </button>
                ) : (
                  <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => setLocking(tb)}>
                    🔒 {t('bar_lock')}
                  </button>
                )}
              </div>
            </Card>
          ))}
      </div>

      {locking && (
        <LockDialog
          table={locking}
          busy={act.busy}
          onCancel={() => setLocking(null)}
          onLock={(reason, note) => post(`/tables/${locking.id}/lock`, { reason, note }).then(() => setLocking(null))}
        />
      )}

      <div className="two-col">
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
      </div>
      <button
        className="btn btn-ghost btn-sm"
        onClick={() =>
          api('POST', `/bar/${id}/logout`)
            .then(() => api('GET', '/me'))
            .catch((e: ApiError) => act.setError(e.key))
        }
      >
        {t('bar_logout')}
      </button>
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
  onLock: (reason: LockReason, note: string) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<LockReason>('damage');
  const [note, setNote] = useState('');
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_lock_title', { name: table.name })}</h2>
        <label>
          {t('bar_lock_reason')}
          <select value={reason} onChange={(e) => setReason(e.target.value as LockReason)}>
            {LOCK_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(lockKey(r))}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_lock_note')}
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn btn-danger" disabled={busy} onClick={() => onLock(reason, note.trim())}>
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
