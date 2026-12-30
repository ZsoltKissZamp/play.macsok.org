// A location's visitors, and banning them from it.
import { useState } from 'react';
import type { LocationUserView } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Button, Avatar, Card, ErrorBox } from '../../components';
import { pageOf, Pager, usePaging } from '../../components/Pager';
import { fmtDateTime, HERE } from '../../lib/format';
import { useAction, usePoll } from '../../lib/hooks';

/**
 * Who has been here (opened a table's QR code or an event, booked, planned, signed up): the local
 * admin can bar them from this location, with the reason, or let them back. Names and pictures only.
 */
export function LocationUsers({ id }: { id: string }) {
  const t = useT();
  const ask = useAsk();
  const [q, setQ] = useState('');
  const paging = usePaging();
  const users = usePoll(() => api<LocationUserView[]>('GET', `/admin/locations/${id}/users?q=${encodeURIComponent(q)}`), [id, q], 0);
  const act = useAction();
  const send = (u: LocationUserView, banned: boolean, note: string) =>
    void act.run(() => api('POST', `/admin/locations/${id}/users/${u.id}/ban`, { banned, note })).then((r) => r && users.reload());
  const ban = (u: LocationUserView) =>
    ask({
      text: t('loc_ban_note', { name: u.name }),
      yes: t('admin_ban'),
      danger: true,
      field: { min: 3, max: 500, tooShort: t('err_ban_note') },
      onYes: (note) => send(u, true, note),
    });
  const unban = (u: LocationUserView) => ask({ text: t('loc_unban_confirm', { name: u.name }), yes: t('admin_unban'), onYes: () => send(u, false, '') });
  return (
    <Card>
      <h2>{t('loc_users_title')}</h2>
      <p className="muted small">{t('loc_users_text')}</p>
      <input autoComplete="off" name="q" placeholder={t('admin_search')} value={q} onChange={(e) => (setQ(e.target.value), paging.go(0))} />
      <ErrorBox error={users.error ?? act.error} />
      {users.data && users.data.length === 0 && <p className="muted small">{t('loc_users_none')}</p>}
      <ul className="list">
        {pageOf(users.data ?? [], paging).map((u) => (
          <li key={u.id} className="loc-user">
            <Avatar id={u.avatarId} name={u.name} size={36} />
            <div className="loc-user-who">
              <b>{u.name}</b>
              <div className="muted small">{t('loc_users_seen', { date: fmtDateTime(t, u.lastSeen, HERE) })}</div>
              {u.bannedHere && (
                <div className="small loc-user-ban">
                  <span className="badge badge-busy">{t('loc_banned')}</span> {u.bannedHere.note}
                  <span className="muted">
                    {' '}
                    · {fmtDateTime(t, u.bannedHere.at, HERE)}
                    {u.bannedHere.byName && ` · ${u.bannedHere.byName}`}
                  </span>
                </div>
              )}
              {u.bannedEverywhere && <span className="badge badge-locked">{t('admin_banned')}</span>}
            </div>
            {!u.locked &&
              (u.bannedHere ? (
                <Button size="dense" disabled={act.busy} onClick={() => unban(u)}>
                  {t('admin_unban')}
                </Button>
              ) : (
                <Button kind="danger" size="dense" disabled={act.busy} onClick={() => ban(u)}>
                  {t('admin_ban')}
                </Button>
              ))}
          </li>
        ))}
      </ul>
      <Pager paging={paging} total={users.data?.length ?? 0} />
    </Card>
  );
}
