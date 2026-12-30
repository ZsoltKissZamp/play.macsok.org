// The users, on the admins' page: search, filters, sort.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { type AdminUsersRes, type AdminUserView, type LocationSummary, USER_FILTERS, USER_SORTS, type UserFilter, type UserSort } from '../../../../shared/api';
import { api } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { Button, Avatar, ErrorBox, fromHere } from '../../components';
import { pageIn, Pager, usePaging } from '../../components/Pager';
import { fmtDateTime, HERE } from '../../lib/format';
import { useMe, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { UserDialog } from './UserDialog';
import { UserLog } from './logs';
import { sourceText } from './signups';
import { Icon } from '../../components/Icon';

export function AdminUsers() {
  const t = useT();
  const me = useMe();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<UserFilter>('all');
  const [sort, setSort] = useState<UserSort>('new');
  // Whose log is open: one at a time.
  const [logOf, setLogOf] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminUserView | null>(null);
  const paging = usePaging();
  const { page, size, go } = paging;
  const users = usePoll(
    () => api<AdminUsersRes>('GET', `/admin/users?q=${encodeURIComponent(q)}&filter=${filter}&sort=${sort}&limit=${size}&offset=${page * size}`).then((r) => ({ ...r, page, size })),
    [q, filter, sort],
    0,
  );
  // Not among the deps above: the list stays in place while another page of it comes.
  const { reload, data } = users;
  const turning = !!data && !users.error && (data.page !== page || data.size !== size);
  useEffect(() => {
    if (turning) void reload();
  }, [turning, reload]);
  // The last one of the last page is gone: the page before it.
  const last = data ? pageIn({ page, size }, data.total) : page;
  useEffect(() => {
    if (last < page) go(last);
    // oxlint-disable-next-line react/exhaustive-deps -- `go` is another function at every drawing
  }, [last, page]);
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [], 0);
  const locName = (id: string) => locs.data?.find((l) => l.id === id)?.name ?? (locs.data ? t('admin_deleted') : '…');
  if (me?.user?.role !== 'admin') return <ErrorBox error="err_forbidden" />;
  return (
    <>
      <h2>{t('admin_users')}</h2>
      <p className="muted small">{t('admin_roles_text')}</p>
      <input autoComplete="off" name="q" placeholder={t('admin_search')} value={q} onChange={(e) => (setQ(e.target.value), paging.go(0))} />
      <div className="row between user-tools">
        <label className="check user-sort">
          {t('uf_label')}
          <select name="filter" value={filter} onChange={(e) => (setFilter(e.target.value as UserFilter), paging.go(0))}>
            {USER_FILTERS.map((f) => (
              <option key={f} value={f}>
                {t(`uf_${f}` as Key)}
              </option>
            ))}
          </select>
        </label>
        <label className="check user-sort">
          {t('us_label')}
          <select name="sort" value={sort} onChange={(e) => (setSort(e.target.value as UserSort), paging.go(0))}>
            {USER_SORTS.map((x) => (
              <option key={x} value={x}>
                {t(`us_${x}` as Key)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorBox error={users.error ?? locs.error} />
      {users.data && <p className="muted small">{t('uf_count', { n: users.data.total })}</p>}
      <ul className="user-list">
          {users.data?.users.map((u) => {
            const locked = u.fixedAdmin || u.id === me.user!.id;
            return (
              <li key={u.id} className="user-card">
                <div className="user-who">
                  <div className="user-head">
                    <Avatar id={u.avatarId} name={u.name} size={40} />
                    <div className="user-id">
                      <b>{u.name}</b>
                      <div className="muted small user-email">{u.email}</div>
                      <div className="muted small">
                        {t('admin_registered', { date: fmtDateTime(t, u.createdAt, HERE) })}
                        {!u.verified && ` · ${t('admin_unverified')}`}
                      </div>
                      <div className="muted small">{t('src_came', { what: sourceText(t, u.source) })}</div>
                    </div>
                  </div>
                </div>
                <div className="user-role small">
                  <span className={u.role === 'user' ? 'badge badge-closed' : 'badge badge-ok'}>
                    {t(`role_${u.role}`)}
                    {u.fixedAdmin && ` · ${t('admin_role_fixed')}`}
                  </span>
                  {u.role === 'bar' && <span>{u.barOf.map(locName).join(', ')}</span>}
                  {u.managerOf.length > 0 && (
                    <span>
                      {t('role_manager')}: {u.managerOf.map(locName).join(', ')}
                    </span>
                  )}
                  {u.banned && (
                    <span className="badge badge-locked">
                      {t('admin_banned')}
                      {u.banNote && `: ${u.banNote}`}
                    </span>
                  )}
                  {u.locationBans.map((b) => (
                    <Link key={b.locationId} to={`/l/${locKey(b.locationId)}?tab=guests`} state={fromHere('/admin?tab=users')} className="badge badge-busy" title={b.note}>
                      {t('loc_banned_at', { name: b.locationName })}
                    </Link>
                  ))}
                </div>
                <div className="user-actions">
                  {(!locked || u.avatarId) && (
                    <Button type="button" size="dense" onClick={() => setEditing(u)}>
                      <Icon name="edit" /> {t('ev_edit')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="dense"
                    aria-expanded={logOf === u.id}
                    aria-controls={`log-${u.id}`}
                    onClick={() => setLogOf(logOf === u.id ? null : u.id)}
                  >
                    {t('admin_log')} <Icon name={logOf === u.id ? 'up' : 'down'} />
                  </Button>
                </div>
                {logOf === u.id && <UserLog id={u.id} name={u.name} />}
              </li>
            );
          })}
      </ul>
      {data && <Pager paging={paging} total={data.total} busy={turning} />}
      {editing && locs.data && (
        <UserDialog
          key={editing.id}
          user={editing}
          locked={editing.fixedAdmin || editing.id === me.user.id}
          locations={locs.data}
          onChange={() => users.reload()}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
