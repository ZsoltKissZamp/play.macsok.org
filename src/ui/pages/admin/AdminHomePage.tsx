// The admins' start page: the locations (and a new one), events, users, feedback, sports, sign-ups.
import { Link, Navigate, useLocation } from 'react-router-dom';
import type { AdminFeedbackView, AdminLocationSummary, TableTypesRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Tabs } from '../../components/Tabs';
import { BarStatus, Card, ErrorBox, fromHere, HiddenTag, Loading, UnofficialTag } from '../../components';
import { fmtDateTime } from '../../lib/format';
import { useMe, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { EventList } from '../event';
import { AdminFeedback } from '../info/Feedback';
import { AdminUsers } from './AdminUsers';
import { DeletedEvents } from './DeletedEvents';
import { NewLocation } from './NewLocation';
import { SignupSources } from './signups';
import { AdminSports } from './tableTypes';

export function AdminHomePage() {
  const t = useT();
  const me = useMe();
  const { search } = useLocation();
  const locs = usePoll(() => api<AdminLocationSummary[]>('GET', '/admin/locations'), [], 0);
  const feedback = usePoll(() => api<AdminFeedbackView[]>('GET', '/admin/feedback'), [], 0);
  const types = usePoll(() => api<TableTypesRes>('GET', '/table-types'), [], 0);
  const openFeedback = feedback.data?.filter((f) => !f.doneAt).length ?? 0;
  const user = me?.user;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(`/admin${search}`)}`} replace />;
  if (user.role !== 'admin') return <ErrorBox error="err_forbidden" />;
  const mine = locs.data?.filter((l) => !l.deletedAt);
  const deleted = locs.data?.filter((l) => l.deletedAt) ?? [];
  const pending = mine?.filter((l) => l.official === 'pending') ?? [];
  const changed = mine?.filter((l) => l.changedAt) ?? [];
  return (
    <div className="stack">
      <h1>{t('admin_title')}</h1>
      <Tabs
        tabs={[
          {
            id: 'locations',
            label: t('admin_locations'),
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
                          <Link to={`/admin/l/${locKey(l.id)}`} state={fromHere('/admin')}>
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
                          <Link to={`/admin/l/${locKey(l.id)}`} state={fromHere('/admin')}>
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
                {!mine ? (
                  <Loading />
                ) : (
                  <div className="grid">
                    {mine.map((l) => (
                      <Link key={l.id} to={`/admin/l/${locKey(l.id)}`} state={fromHere('/admin')} className="card card-link tile">
                        <div className="tile-head">
                          <h3>{l.name}</h3>
                          <HiddenTag isPublic={l.public} />
                          <UnofficialTag official={l.official === 'approved'} />
                        </div>
                        {l.address && <p className="muted small">{l.address}</p>}
                        {l.owner && <p className="muted small">{t('off_owner', { name: l.owner.name })}</p>}
                        <div className="tile-foot">
                          <BarStatus open={l.barOpen} free={l.free} total={l.tables} />
                          <span className="card-arrow" aria-hidden>
                            →
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
                {deleted.length > 0 && (
                  <details>
                    <summary className="muted">{t('admin_deleted_n', { n: deleted.length })}</summary>
                    <div className="grid">
                      {deleted.map((l) => (
                        <Link key={l.id} to={`/admin/l/${locKey(l.id)}`} className="card card-link deleted">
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
          },
          { id: 'events', label: t('ev_title'), content: mine ? <EventList locations={mine} pastExtra={<DeletedEvents />} /> : <Loading /> },
          { id: 'users', label: t('admin_users'), content: <AdminUsers /> },
          { id: 'feedback', label: t('admin_feedback'), count: openFeedback, content: <AdminFeedback list={feedback} /> },
          { id: 'types', label: t('sp_title'), count: types.data?.requests.filter((x) => x.status === 'pending').length, content: <AdminSports res={types} /> },
          { id: 'signups', label: t('tab_signups'), content: <SignupSources /> },
        ]}
      />
    </div>
  );
}
