// The log of a location and of a user.
import { useState } from 'react';
import type { EventView } from '../../../../shared/api';
import { api, serverNow } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { Card, ErrorBox, Gallery, Loading } from '../../components';
import { pageOf, Pager, usePaging } from '../../components/Pager';
import { dayStart, fmtDateTime, toDay } from '../../lib/format';
import { usePoll } from '../../lib/hooks';

export function EventLog({ id, tables }: { id: string; tables: Array<{ id: string; name: string }> }) {
  const t = useT();
  const today = toDay(serverNow());
  const [tableId, setTableId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [filtering, setFiltering] = useState(false);
  const paging = usePaging(25);
  // Opens on today only: from an empty list the way on is to look further back, at every table.
  const week = toDay(dayStart(today, -6));
  const narrow = !!tableId || !(from <= week && (!to || to >= today));
  const log = usePoll(() => {
    const p = new URLSearchParams();
    if (tableId) p.set('tableId', tableId);
    if (from) p.set('from', String(dayStart(from)));
    if (to) p.set('to', String(dayStart(to, 1)));
    return api<EventView[]>('GET', `/admin/locations/${id}/events?${p}`);
  }, [id, tableId, from, to], 0);
  return (
    <Card>
      <h2>{t('admin_log')}</h2>
      {/* On a phone the filters are behind a button that says what they are set to. */}
      <button type="button" className="btn log-filter" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>
        <b>{t('log_filter')}:</b> {[tables.find((x) => x.id === tableId)?.name ?? t('admin_log_all'), [...new Set([from, to])].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}
      </button>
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
        <button className="btn btn-sm" onClick={() => log.reload()}>
          {t('refresh')}
        </button>
      </div>
      <ErrorBox error={log.error} />
      {log.data?.length === 0 && (
        <>
          <p>
            {t('admin_log_empty')} <span className="muted">{t('admin_log_empty_text')}</span>
          </p>
          {narrow && (
            <button
              type="button"
              className="btn self-start"
              onClick={() => {
                setTableId('');
                setFrom(week);
                setTo(today);
              }}
            >
              {t('admin_log_week')}
            </button>
          )}
        </>
      )}
      <table className="log log-of-place">
        <tbody>
          {pageOf(log.data ?? [], paging).map((e, i) => (
            <tr key={i}>
              <td className="nowrap">{fmtDateTime(t, e.at)}</td>
              <td className="nowrap">{e.tableName ?? ''}</td>
              <td className="log-what">
                <LogText e={e} />
              </td>
              <td className="log-who">
                {e.userName} <span className="muted small">{e.by === 'bar' ? t('nav_bar') : e.byName && e.byName !== e.userName ? t('admin_log_by', { name: e.byName }) : ''}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager paging={paging} total={log.data?.length ?? 0} />
    </Card>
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
      <table className="log">
        <tbody>
          {log.data?.map((e, i) => (
            <tr key={i}>
              <td className="nowrap">{fmtDateTime(t, e.at)}</td>
              <td>
                <LogText e={e} />
                <div className="muted small">
                  {[e.locationName, e.tableName, e.by === 'bar' ? t('nav_bar') : e.byName && e.by !== id ? t('admin_log_by', { name: e.byName }) : '']
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {log.data && log.data.length >= limit && limit < USER_LOG_MAX && (
        <button type="button" className="btn btn-sm" onClick={() => setLimit(Math.min(limit * 2, USER_LOG_MAX))}>
          {t('ev_archive_more')}
        </button>
      )}
    </section>
  );
}
