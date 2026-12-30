// The log of a location and of a user.
import { type ReactNode, useState } from 'react';
import type { EventView } from '../../../../shared/api';
import { api, serverNow } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { Button, Card, ErrorBox, Gallery, Loading } from '../../components';
import { pageOf, Pager, usePaging } from '../../components/Pager';
import { dayStart, fmtDay, fmtDayShort, fmtTime, HERE, toDay, type Zone } from '../../lib/format';
import { usePoll } from '../../lib/hooks';

/** As many as the server sends at once. */
const PLACE_LOG_MAX = 1000;

export function EventLog({ id, tz, tables }: { id: string; tz: Zone; tables: Array<{ id: string; name: string }> }) {
  const t = useT();
  const today = toDay(serverNow(), tz);
  const [tableId, setTableId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [filtering, setFiltering] = useState(false);
  const paging = usePaging(25);
  // Opens on today only: from an empty list the way on is to look further back, at every table.
  const week = toDay(dayStart(today, tz, -6), tz);
  const narrow = !!tableId || !(from <= week && (!to || to >= today));
  const log = usePoll(() => {
    const p = new URLSearchParams({ limit: String(PLACE_LOG_MAX) });
    if (tableId) p.set('tableId', tableId);
    if (from) p.set('from', String(dayStart(from, tz)));
    if (to) p.set('to', String(dayStart(to, tz, 1)));
    return api<EventView[]>('GET', `/admin/locations/${id}/events?${p}`);
  }, [id, tableId, from, to], 0);
  const span = from === today && to === today ? t('loc_intent_today') : [...new Set([from, to])].filter(Boolean).map((x) => fmtDayShort(t, dayStart(x, tz), tz)).join(' – ');
  return (
    <Card>
      <div className="row between">
        <h2>{t('admin_log')}</h2>
        <Button type="button" size="dense" onClick={() => log.reload()}>
          {t('refresh')}
        </Button>
      </div>
      {/* On a phone the filters are behind a button that says what they are set to. */}
      <Button type="button" className="log-filter" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>
        <b>{t('log_filter')}:</b> {[tables.find((x) => x.id === tableId)?.name ?? t('admin_log_all'), span].filter(Boolean).join(' · ')}
      </Button>
      <div className={`form-row log-filters ${filtering ? 'on' : ''}`}>
        <label>
          {t('admin_log_table')}
          <select name="tableId" value={tableId} onChange={(e) => setTableId(e.target.value)}>
            <option value="">{t('admin_log_all')}</option>
            {tables.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('admin_log_from')}
          <input autoComplete="off" name="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          {t('admin_log_to')}
          <input autoComplete="off" name="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <ErrorBox error={log.error} />
      {!log.data && !log.error && <Loading />}
      {log.data?.length === PLACE_LOG_MAX && <p className="muted small">{t('admin_log_cut', { n: PLACE_LOG_MAX })}</p>}
      {log.data?.length === 0 && (
        <>
          <p>
            {t('admin_log_empty')} <span className="muted">{t('admin_log_empty_text')}</span>
          </p>
          {narrow && (
            <Button
              type="button"
              className="self-start"
              onClick={() => {
                setTableId('');
                setFrom(week);
                setTo(today);
              }}
            >
              {t('admin_log_week')}
            </Button>
          )}
        </>
      )}
      <LogRows
        list={pageOf(log.data ?? [], paging)}
        tz={tz}
        place
        under={(e) => {
          const by = e.by === 'bar' ? t('nav_bar') : e.byName && e.byName !== e.userName ? t('admin_log_by', { name: e.byName }) : '';
          return (
            (e.userName || by) && (
              <>
                {e.userName} {by && <span className="muted small">{by}</span>}
              </>
            )
          );
        }}
      />
      <Pager paging={paging} total={log.data?.length ?? 0} />
    </Card>
  );
}

/**
 * The entries, newest first, by days. On a phone two lines each: when, at which table (`place`) and
 * what, then what `under` says; on a wide screen a location's are in columns.
 */
function LogRows({ list, tz, place = false, under }: { list: EventView[]; tz: Zone; place?: boolean; under: (e: EventView) => ReactNode }) {
  const t = useT();
  const days: Array<{ day: string; list: EventView[] }> = [];
  for (const e of list) {
    const day = toDay(e.at, tz);
    if (days[days.length - 1]?.day !== day) days.push({ day, list: [] });
    days[days.length - 1].list.push(e);
  }
  return (
    <div className={`log ${place ? 'log-of-place' : ''}`}>
      {days.map((d) => (
        <section key={d.day}>
          <h3>{fmtDay(t, d.list[0].at, tz)}</h3>
          <ul>
            {d.list.map((e, i) => {
              const more = under(e);
              return (
                <li key={i}>
                  <time dateTime={new Date(e.at).toISOString()}>{fmtTime(t, e.at, tz)}</time>
                  <div className="log-main">
                    {place && <span className="log-table">{e.tableName}</span>}
                    <span className="log-what">
                      <LogText e={e} />
                    </span>
                  </div>
                  {more && <div className="log-who">{more}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** What happened, with its details. */
function LogText({ e }: { e: EventView }) {
  const t = useT();
  return (
    <>
      <b>{t(`ev_${e.kind}` as Key)}</b>
      {typeof e.data?.minutes === 'number' && ` · ${t('min', { n: e.data.minutes })}`}
      {typeof e.data?.note === 'string' && e.data.note && ` · „${e.data.note}”`}
      {e.kind === 'report' && typeof e.data?.imageId === 'string' && <Gallery ids={[e.data.imageId]} alt={t('ev_report')} small noSmall />}
      {typeof e.data?.reason === 'string' && ` · ${e.data.reason}`}
      {typeof e.data?.name === 'string' && ` · ${e.data.name}`}
    </>
  );
}

const USER_LOG_PAGE = 50;
const USER_LOG_MAX = 1000;

/** One user's log, opened under their card in the admin's list. */
export function UserLog({ id, name }: { id: string; name: string }) {
  const t = useT();
  const [limit, setLimit] = useState(USER_LOG_PAGE);
  const log = usePoll(() => api<EventView[]>('GET', `/admin/users/${id}/events?limit=${limit}`), [id, limit], 0);
  return (
    <section className="user-log" id={`log-${id}`} aria-label={`${t('admin_log')}: ${name}`}>
      <ErrorBox error={log.error} />
      {!log.data && !log.error && <Loading />}
      {log.data?.length === 0 && <p className="muted">{t('admin_log_empty')}</p>}
      <LogRows
        list={log.data ?? []}
        tz={HERE}
        under={(e) => {
          const parts = [e.locationName, e.tableName, e.by === 'bar' ? t('nav_bar') : e.byName && e.by !== id ? t('admin_log_by', { name: e.byName }) : ''].filter(Boolean);
          return parts.length > 0 && <span className="muted small">{parts.join(' · ')}</span>;
        }}
      />
      {log.data && log.data.length >= limit && limit < USER_LOG_MAX && (
        <Button type="button" size="dense" onClick={() => setLimit(Math.min(limit * 2, USER_LOG_MAX))}>
          {t('ev_archive_more')}
        </Button>
      )}
    </section>
  );
}
