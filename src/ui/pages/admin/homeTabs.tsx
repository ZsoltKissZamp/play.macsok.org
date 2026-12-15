// The admins' tabs on the home page: beside everyone's locations (with the new one, the ones to
// approve and the deleted ones) and events, the users, the feedback, the sports and the sign-ups.
// Downloaded by the admins only.
import { Link } from 'react-router-dom';
import type { AdminFeedbackView, AdminLocationSummary, TableTypesRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { type Tab, Tabs } from '../../components/Tabs';
import { Card, fromHere, Loading } from '../../components';
import { fmtDateTime } from '../../lib/format';
import { usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { EventList } from '../event';
import { AdminFeedback } from '../info/Feedback';
import { AdminUsers } from './AdminUsers';
import { DeletedEvents } from './DeletedEvents';
import { NewLocation } from './NewLocation';
import { SignupSources } from './signups';
import { AdminSports } from './tableTypes';

/** `tabs`: everyone's (locations, events…); the admins' parts go into these, and their own tabs after them. */
export function AdminHomeTabs({ tabs }: { tabs: Tab[] }) {
  const t = useT();
  const locs = usePoll(() => api<AdminLocationSummary[]>('GET', '/admin/locations'), [], 0);
  const feedback = usePoll(() => api<AdminFeedbackView[]>('GET', '/admin/feedback'), [], 0);
  const types = usePoll(() => api<TableTypesRes>('GET', '/table-types'), [], 0);
  const openFeedback = feedback.data?.filter((f) => !f.doneAt).length ?? 0;
  const live = locs.data?.filter((l) => !l.deletedAt);
  const deleted = locs.data?.filter((l) => l.deletedAt) ?? [];
  const pending = live?.filter((l) => l.official === 'pending') ?? [];
  const changed = live?.filter((l) => l.changedAt) ?? [];
  const from = fromHere('/?tab=locations');

  const mine: Record<string, (x: Tab) => Tab> = {
    locations: (x) => ({
      ...x,
      count: pending.length,
      content: (
        <>
          <NewLocation />
          {pending.length > 0 && (
            <Card className="card-accent">
              <h2>{t('admin_pending_n', { n: pending.length })}</h2>
              <ul className="list">
                {pending.map((l) => (
                  <li key={l.id}>
                    <Link to={`/l/${locKey(l.id)}?tab=details`} state={from}>
                      <b>{l.name}</b>
                    </Link>{' '}
                    <span className="muted small">
                      {l.address} · {t('admin_tables')}: {l.tables}
                      {l.owner && ` · ${l.owner.name} <${l.owner.email}>`}
                      {l.requestedAt && ` · ${fmtDateTime(t, l.requestedAt)}`}
                    </span>
                    {l.note && <p className="small pre">{l.note}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {changed.length > 0 && (
            <Card>
              <h2>{t('admin_changed_n', { n: changed.length })}</h2>
              <ul className="list">
                {changed.map((l) => (
                  <li key={l.id}>
                    <Link to={`/l/${locKey(l.id)}?tab=details`} state={from}>
                      <b>{l.name}</b>
                    </Link>{' '}
                    <span className="muted small">
                      {l.address}
                      {l.owner && ` · ${l.owner.name}`} · {fmtDateTime(t, l.changedAt!)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {x.content}
          {deleted.length > 0 && (
            <details>
              <summary className="muted">{t('admin_deleted_n', { n: deleted.length })}</summary>
              <div className="grid">
                {deleted.map((l) => (
                  <Link key={l.id} to={`/l/${locKey(l.id)}?tab=details`} state={from} className="card card-link deleted">
                    <h3>
                      {l.name} <span className="badge badge-locked">{t('admin_deleted')}</span>
                    </h3>
                    <p className="muted small">{l.address}</p>
                  </Link>
                ))}
              </div>
            </details>
          )}
        </>
      ),
    }),
    // Any location's events, a new one at any of them, and the deleted ones.
    events: (x) => ({ ...x, content: live ? <EventList locations={live} pastExtra={<DeletedEvents />} /> : <Loading /> }),
  };
  return (
    <Tabs
      tabs={[
        ...tabs.map((x) => mine[x.id]?.(x) ?? x),
        { id: 'users', label: t('admin_users'), content: <AdminUsers /> },
        { id: 'feedback', label: t('admin_feedback'), count: openFeedback, content: <AdminFeedback list={feedback} /> },
        { id: 'types', label: t('sp_title'), count: types.data?.requests.filter((x) => x.status === 'pending').length, content: <AdminSports res={types} /> },
        { id: 'signups', label: t('tab_signups'), content: <SignupSources /> },
      ]}
    />
  );
}
