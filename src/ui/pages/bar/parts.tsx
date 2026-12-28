// The bar's part of a location's page, for its bar users, local admins and the admins: a switch
// for open or closed beside its name, under it the scanner and printing the stickers; the requests on the tables' tab,
// and on each table's card its controls, its balls out and its QR code; the reports' tab.
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { BarRes, TableView } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { PrintSheet } from '../../components/QrStickers';
import { Qr, tableLink } from '../../components/qr';
import { Scanner } from '../../components/Scanner';
import type { Tab } from '../../components/Tabs';
import { Card, ErrorBox, Gallery, gearKey, Loading, tokenOfScan } from '../../components';
import { fmtDateTime, fmtLeft, fmtLength, fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, useNow, usePoll } from '../../lib/hooks';
import { CodeDialog, ConfirmDialog, LockDialog, type Post, RejectDialog } from './dialogs';

/** What the bar adds to a location's page. */
export interface BarParts {
  data: BarRes | null;
  /** Beside the location's name: the bar is open or closed. */
  openSwitch: ReactNode;
  /** Under it: the scanner, printing the stickers. */
  actions: ReactNode;
  /** On top of the tables' tab: the requests to approve, a failed action, balls of tables not shown. */
  top: ReactNode;
  /** What waits for the bar: the requests and the balls out. */
  count: number;
  /** A table's part of its card, in place of the visitors' line: who plays and till when, the end, the lock, its balls out, its QR code. */
  table: (id: string) => { className: string; content: ReactNode } | null;
  /** The dialogs (approving, rejecting, locking, the scanner): over any tab. */
  dialogs: ReactNode;
  /** By id: `reports`. */
  tabs: Record<string, Tab>;
  /** Asks again now (something was changed elsewhere on the page). */
  reload: () => void;
}

const NONE: Omit<BarParts, 'reload'> = { data: null, openSwitch: null, actions: null, top: null, count: 0, table: () => null, dialogs: null, tabs: {} };

/**
 * The bar's data (looked at every few seconds) and its parts of the page.
 * `on`: the viewer works this bar; else nothing is asked and there are no tabs. `onChange`: after
 * each change (the page above shows whether the bar is open, and the tables).
 */
export function useBarParts(id: string, on: boolean, onChange?: () => void): BarParts {
  const t = useT();
  const me = useMe();
  const now = useNow();
  const act = useAction();
  // A player's QR code opened with this device's own camera (via /c/<token>).
  const [params, setParams] = useSearchParams();
  const [token, setToken] = useState<string | null>(() => params.get('confirm'));
  const [locking, setLocking] = useState<TableView | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [withCode, setWithCode] = useState<TableView | null>(null);
  const [rejecting, setRejecting] = useState<TableView | null>(null);
  const [printing, setPrinting] = useState<TableView[] | null>(null);
  const res = usePoll(() => (on ? api<BarRes>('GET', `/bar/${id}`) : Promise.resolve(null)), [id, on, me?.user?.id], 5000);
  const data = res.data;
  const reload = () => void res.reload();
  if (!on) return { ...NONE, reload };
  if (!data) return { ...NONE, reload, top: res.error ? <ErrorBox error={res.error} /> : <Loading /> };

  const loc = data.location;
  const tables = loc.tables.filter((tb) => tb.active);
  const pending = tables.filter((tb) => tb.state === 'pending' && tb.bookingId);
  const post: Post = async (path, body) =>
    !!(await act.run(async () => {
      res.set(await api<BarRes>('POST', `/bar/${id}${path}`, body));
      onChange?.();
      return true;
    }));
  const closeToken = () => {
    setToken(null);
    if (params.has('confirm'))
      setParams(
        (p) => {
          p.delete('confirm');
          return p;
        },
        { replace: true },
      );
  };
  const error = <ErrorBox error={act.error ?? res.error} />;

  const running = tables.filter((tb) => tb.state === 'busy').length;
  /** Its words stay ("open"), the switch says yes or no. Closing ends bookings: asked first. */
  const openSwitch = (
    <button
      type="button"
      role="switch"
      aria-checked={loc.barOpen}
      className="switch no-print"
      disabled={act.busy}
      onClick={() =>
        (!loc.barOpen || confirm([...(running ? [t('bar_running', { n: running })] : []), t('bar_close_confirm')].join(' '))) && post('/open', { open: !loc.barOpen })
      }
    >
      {t('bar_switch')}
      <span className="switch-track" aria-hidden />
    </button>
  );

  const actions = (
    <>
      {loc.barOpen && (
        <button
          type="button"
          className="btn btn-primary btn-big bar-scan"
          onClick={() => {
            setScanError(null);
            setScanning(true);
          }}
        >
          <span aria-hidden>▣</span> {t('bar_scan')}
        </button>
      )}
      {tables.some((tb) => tb.qrToken) && (
        <button
          type="button"
          className="btn btn-icon"
          aria-label={`${t('print')}: ${t('tab_qr')}`}
          title={`${t('print')}: ${t('tab_qr')}`}
          onClick={() => setPrinting(tables)}
        >
          <span aria-hidden>🖨</span>
        </button>
      )}
    </>
  );

  /** A ball out, to take back (or to write off as lost). */
  const ballRow = (b: BarRes['ballsOut'][number], withTable: boolean) => (
    <li key={b.bookingId} className={b.overdue ? 'overdue' : ''}>
      <div>
        <b>{b.player}</b>
        {withTable && ` · ${b.tableName}`} · <span className="muted">{t('bar_ball_since', { time: fmtTime(t, b.since) })}</span>
        {b.overdue && <span className="badge badge-locked">{t('bar_overdue')}</span>}
      </div>
      <div className="row">
        <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => post(`/bookings/${b.bookingId}/ball`, { ball: 'back' })}>
          ↩ {t(gearKey('bar_ball_back', b.sport))}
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
  );
  // Of a table switched off since (or gone): not on a card, so here.
  const elsewhere = data.ballsOut.filter((b) => !tables.some((tb) => tb.id === b.tableId));

  const top = (
    <>
      {error}
      {elsewhere.length > 0 && (
        <Card className="card-accent">
          <h2>{t(gearKey('bar_balls', ...elsewhere.map((b) => b.sport)))}</h2>
          <ul className="list">{elsewhere.map((b) => ballRow(b, true))}</ul>
        </Card>
      )}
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
                  <span className="muted">{t('bar_pending_row', { length: fmtLength(t, tb.minutes ?? 30), time: fmtTime(t, tb.endsAt!) })}</span>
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
    </>
  );

  const table = (tableId: string) => {
    const tb = tables.find((x) => x.id === tableId);
    if (!tb) return null;
    const balls = data.ballsOut.filter((b) => b.tableId === tb.id);
    return {
      className: `bar-table state-${tb.state}`,
      content: (
        <>
          {tb.state === 'busy' && tb.bookingId && (
            <div className="stack">
              <p className="big-text">
                <b>{tb.player}</b>
              </p>
              <p>
                {fmtTime(t, tb.startsAt!)}–{fmtTime(t, tb.endsAt!)} · {t('remaining', { time: fmtLeft(tb.endsAt! - now) })}
              </p>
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
          {tb.state !== 'locked' && tb.eventSoon && <p className="muted small">{t(tb.state === 'closed' ? 't_event_soon_closed' : 't_event_soon', { time: fmtTime(t, tb.eventSoon.at), name: tb.eventSoon.name })}</p>}
          {tb.waiting && tb.waiting.length > 0 && <p className="muted small">{t('bar_waiting', { names: tb.waiting.join(', ') })}</p>}
          <div className="row table-actions">
            {tb.state === 'busy' && tb.bookingId && (
              <button
                className="btn btn-sm btn-ghost"
                disabled={act.busy}
                onClick={() => confirm(t('bar_end_confirm', { name: tb.player ?? '' })) && post(`/bookings/${tb.bookingId}/end`)}
              >
                {t('bar_end')}
              </button>
            )}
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
          {balls.length > 0 && (
            <div className="table-balls">
              <p className="small">
                <b>{t(gearKey('bar_balls', tb.sport))}</b>
              </p>
              <ul className="list">{balls.map((b) => ballRow(b, false))}</ul>
            </div>
          )}
          {tb.qrToken && (
            <div className="row table-qr">
              <Qr value={tableLink(tb.qrToken)} size={88} />
              <button type="button" className="btn btn-sm" aria-label={`${t('print')}: ${tb.name}`} onClick={() => setPrinting([tb])}>
                🖨 {t('print')}
              </button>
            </div>
          )}
        </>
      ),
    };
  };

  const dialogs = (
    <>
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
      {printing && <PrintSheet name={loc.name} tables={printing} onDone={() => setPrinting(null)} />}
      {locking && (
        <LockDialog
          table={locking}
          busy={act.busy}
          onCancel={() => setLocking(null)}
          onLock={(reason, note, minutes) => post(`/tables/${locking.id}/lock`, { reason, note, minutes }).then((ok) => ok && setLocking(null))}
        />
      )}
    </>
  );

  const reports: Tab = {
    id: 'reports',
    label: t('bar_reports'),
    count: data.reports.length,
    content: (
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
    ),
  };

  return { data, openSwitch, actions, top, count: pending.length + data.ballsOut.length, table, dialogs, tabs: { reports }, reload };
}
