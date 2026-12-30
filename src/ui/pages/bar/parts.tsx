// The bar's part of a location's page, for its bar users, local admins and the admins: a switch
// for open or closed beside its name, under it the scanner; on the tables' tab what is to be done
// (the requests, the balls out) and a line for each table, what is rarely needed in its menu; the reports' tab.
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { BarRes, TableView } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { PrintSheet } from '../../components/QrStickers';
import { Qr, tableLink } from '../../components/qr';
import { Scanner } from '../../components/Scanner';
import type { Tab } from '../../components/Tabs';
import { Button, Card, ErrorBox, Gallery, Loading, SportLabel, StateBadge, Switch, TableDetails, gearKey, tokenOfScan } from '../../components';
import { Dialog } from '../../components/Dialog';
import { Menu } from '../../components/Menu';
import { fmtDateTime, fmtLeft, fmtLength, fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, useNow, usePoll } from '../../lib/hooks';
import { CodeDialog, ConfirmDialog, LockDialog, type Post, RejectDialog } from './dialogs';
import { Icon } from '../../components/Icon';
import { Stale } from '../../components/Stale';

/** What the bar adds to a location's page. */
export interface BarParts {
  data: BarRes | null;
  /** Beside the location's name: the bar is open or closed. */
  openSwitch: ReactNode;
  /** Under it: the scanner. */
  actions: ReactNode;
  /** On top of the tables' tab: a failed action or question. */
  top: ReactNode;
  /** The tables' tab for the bar, in place of the visitors' cards: what is to be done, and the tables. Until it has come, null. */
  work: ReactNode;
  /** What waits for the bar: the requests and the balls out. */
  count: number;
  /** Prints the stickers of these tables. */
  print: (tables: TableView[]) => void;
  /** The dialogs (approving, rejecting, locking, the scanner): over any tab. */
  dialogs: ReactNode;
  /** By id: `reports`. */
  tabs: Record<string, Tab>;
  /** Asks again now (something was changed elsewhere on the page). */
  reload: () => void;
}

const NONE: Omit<BarParts, 'reload'> = { data: null, openSwitch: null, actions: null, top: null, work: null, count: 0, print: () => undefined, dialogs: null, tabs: {} };

/**
 * The bar's data (looked at every few seconds) and its parts of the page.
 * `on`: the viewer works this bar; else nothing is asked and there are no tabs. `onChange`: after
 * each change (the page above shows whether the bar is open, and the tables).
 */
export function useBarParts(id: string, on: boolean, onChange?: () => void): BarParts {
  const t = useT();
  const ask = useAsk();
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
  const [showing, setShowing] = useState<string | null>(null);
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
  const top = (
    <>
      <Stale trouble={res.trouble} />
      <ErrorBox error={act.error} />
    </>
  );

  const running = tables.filter((tb) => tb.state === 'busy').length;
  /** Its words stay ("open"), the switch says yes or no. Closing ends bookings: asked first. */
  const openSwitch = (
    <Switch
      className="no-print"
      on={loc.barOpen}
      disabled={act.busy}
      onChange={() =>
        loc.barOpen
          ? ask({
              text: [...(running ? [t('bar_running', { n: running })] : []), t('bar_close_confirm')].join(' '),
              yes: t('bar_close_yes'),
              danger: true,
              onYes: () => void post('/open', { open: false }),
            })
          : void post('/open', { open: true })
      }
    >
      {t('bar_switch')}
    </Switch>
  );

  const actions = loc.barOpen && (
    <Button
      type="button"
      kind="primary"
      size="big"
      className="bar-scan"
      onClick={() => {
        setScanError(null);
        setScanning(true);
      }}
    >
      <Icon name="scan" /> {t('bar_scan')}
    </Button>
  );

  // The balls: the overdue ones first, then of who has finished, then of who still plays.
  const order = (b: BarRes['ballsOut'][number]) => (b.overdue ? 0 : b.endedAt <= now ? 1 : 2);
  const balls = [...data.ballsOut].sort((a, b) => order(a) - order(b));
  const count = pending.length + balls.length;

  const todo = (
    <Card className="card-accent bar-todo">
      <h2>
        {t('bar_todo')} {count > 0 && `(${count})`}
      </h2>
      {count === 0 && <p className="muted">{t('bar_todo_none')}</p>}
      <ul className="list">
        {pending.map((tb) => (
          <li key={tb.id}>
            <div>
              <b>{tb.player}</b> · {tb.name} · <span className="muted">{t('bar_pending_row', { length: fmtLength(t, tb.minutes ?? 30), time: fmtTime(t, tb.endsAt!, loc.tz) })}</span>
              {!tb.conditionOk && <div className="small warn">{t('bar_condition_bad', { note: tb.conditionNote ?? '' })}</div>}
              {tb.conditionImageId && <Gallery ids={[tb.conditionImageId]} alt={t('bar_reports')} small noSmall />}
            </div>
            <div className="row">
              <Button kind="primary" className="grow" disabled={act.busy} onClick={() => setWithCode(tb)}>
                {t('bar_approve_code')}
              </Button>
              <Button kind="danger" disabled={act.busy} onClick={() => setRejecting(tb)}>
                {t('bar_reject')}
              </Button>
            </div>
          </li>
        ))}
        {balls.map((b) => (
          <li key={b.bookingId} className={`bar-ball ${b.overdue ? 'overdue' : ''}`}>
            <div>
              <b>{b.player}</b> · {b.tableName}
              <div className="muted small">
                {t('bar_ball_since', { time: fmtTime(t, b.since, loc.tz) })} {b.overdue && <span className="badge badge-locked">{t('bar_overdue')}</span>}
              </div>
            </div>
            {/* Who still plays has it for good reason: not the colour of what is to be done now. */}
            <Button kind={order(b) < 2 ? 'primary' : undefined} disabled={act.busy} onClick={() => post(`/bookings/${b.bookingId}/ball`, { ball: 'back' })}>
              <Icon name="undo" /> {t(gearKey('bar_ball_back', b.sport))}
            </Button>
            <Menu
              name={t('more_of', { name: `${b.player}, ${b.tableName}` })}
              items={[
                {
                  label: t('bar_ball_lost'),
                  danger: true,
                  disabled: act.busy,
                  onPick: () =>
                    ask({
                      text: t(gearKey('bar_ball_lost_confirm', b.sport)),
                      yes: t('bar_ball_lost'),
                      danger: true,
                      onYes: () => void post(`/bookings/${b.bookingId}/ball`, { ball: 'lost' }),
                    }),
                },
              ]}
            />
          </li>
        ))}
      </ul>
    </Card>
  );

  const sports = tables.some((tb) => tb.sport !== 'foosball');
  /** How a table stands, in a line. */
  const line = (tb: TableView) => {
    const parts: ReactNode[] = [];
    if (sports) parts.push(<SportLabel sport={tb.sport} />);
    if (tb.state === 'busy' && tb.bookingId)
      parts.push(
        <b>{tb.player}</b>,
        <>
          {fmtTime(t, tb.startsAt!, loc.tz, false)}–{fmtTime(t, tb.endsAt!, loc.tz)}
        </>,
        t('remaining', { time: fmtLeft(tb.endsAt! - now) }),
      );
    if (tb.state === 'offered' && tb.offerUntil) parts.push(tb.waiting?.[0], t('until', { time: fmtTime(t, tb.offerUntil, loc.tz) }));
    if (tb.state === 'locked') {
      parts.push(
        <>
          <b>{tb.lockReason && t(lockKey(tb.lockReason))}</b>
          {tb.lockNote && ` – ${tb.lockNote}`}
        </>,
      );
      if (tb.lockUntil) parts.push(t('bar_locked_until', { time: fmtTime(t, tb.lockUntil, loc.tz) }));
    } else if (tb.eventSoon) parts.push(t(tb.state === 'closed' ? 't_event_soon_closed' : 't_event_soon', { time: fmtTime(t, tb.eventSoon.at, loc.tz), name: tb.eventSoon.name }));
    if (tb.waiting?.length) parts.push(t('bar_waiting', { names: tb.waiting.join(', ') }));
    return parts.map((x, i) => (
      <span key={i}>
        {i > 0 && ' · '}
        {x}
      </span>
    ));
  };

  const list = (
    <Card className="bar-tables">
      <div className="row between nowrap-row">
        <h2>{t('loc_tables')}</h2>
        <Menu
          name={t('more_of', { name: t('loc_tables') })}
          items={[tables.some((tb) => tb.qrToken) && { icon: 'print', label: `${t('print')}: ${t('tab_qr')}`, onPick: () => setPrinting(tables) }]}
        />
      </div>
      <ul>
        {tables.map((tb) => (
          <li key={tb.id} className={`bar-table state-${tb.state}`}>
            <div className="bar-table-what">
              <div className="row">
                <h3>{tb.name}</h3>
                <StateBadge state={tb.state} />
              </div>
              <p className="small">{line(tb)}</p>
            </div>
            {tb.eventId ? (
              <Button size="dense" to={`/e/${tb.eventId}`}>
                {t('t_event_open')}
              </Button>
            ) : (
              tb.state === 'locked' && (
                <Button size="dense" disabled={act.busy} onClick={() => post(`/tables/${tb.id}/unlock`)}>
                  {t('bar_unlock')}
                </Button>
              )
            )}
            <Menu
              name={t('more_of', { name: tb.name })}
              items={[
                !tb.eventId && tb.state !== 'locked' && { icon: 'lock', label: t('bar_lock_table'), disabled: act.busy, onPick: () => setLocking(tb) },
                { icon: 'info', label: t('bar_table_info'), onPick: () => setShowing(tb.id) },
                tb.state === 'busy' &&
                  !!tb.bookingId && {
                    icon: 'stop',
                    label: t('bar_end'),
                    danger: true,
                    disabled: act.busy,
                    onPick: () =>
                      ask({
                        text: t('bar_end_confirm', { name: tb.player ?? '' }),
                        yes: t('bar_end'),
                        danger: true,
                        onYes: () => void post(`/bookings/${tb.bookingId}/end`),
                      }),
                  },
              ]}
            />
          </li>
        ))}
      </ul>
    </Card>
  );

  const work = (
    <div className="bar-work">
      {todo}
      {list}
    </div>
  );
  const shown = tables.find((tb) => tb.id === showing);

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
      {shown && (
        <Dialog title={shown.name} onClose={() => setShowing(null)}>
          {shown.qrToken && (
            <div className="center table-qr">
              <Qr value={tableLink(shown.qrToken)} size={220} />
            </div>
          )}
          <TableDetails table={shown} />
          {shown.photos && <Gallery ids={shown.photos} alt={shown.name} small />}
          <div className="row">
            {shown.qrToken && (
              <Button type="button" kind="primary" aria-label={`${t('print')}: ${shown.name}`} onClick={() => setPrinting([shown])}>
                <Icon name="print" /> {t('print')}
              </Button>
            )}
            <Button type="button" onClick={() => setShowing(null)}>
              {t('close')}
            </Button>
          </div>
        </Dialog>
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
                {fmtDateTime(t, r.at, loc.tz)} · {r.tableName} · {r.userName}
              </span>
              <div>{r.note || '—'}</div>
              {r.imageId && <Gallery ids={[r.imageId]} alt={t('bar_reports')} small noSmall />}
            </li>
          ))}
        </ul>
      </Card>
    ),
  };

  return { data, openSwitch, actions, top, work, count, print: setPrinting, dialogs, tabs: { reports }, reload };
}
