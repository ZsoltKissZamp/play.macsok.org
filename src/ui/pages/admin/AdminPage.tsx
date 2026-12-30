// The admins' page: what only they look after, a list of parts like a location's management. The
// locations: a new one, the ones to approve, changed and deleted, and the way to each one's setup; the users, the feedback, the sign-ups, the
// sports. Downloaded by the admins only.
import { useEffect } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import type { AdminFeedbackView, AdminLocationSummary, TableTypesRes } from '../../../../shared/api';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { enterPath } from '../../components/Enter';
import { type PartGroups, Parts } from '../../components/Parts';
import type { Tab } from '../../components/Tabs';
import { Card, ErrorBox, fromHere, HiddenTag, Loading, UnofficialTag } from '../../components';
import { fmtDateTime, HERE } from '../../lib/format';
import { useMe, usePageTitle, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { AdminFeedback } from '../info/Feedback';
import { AdminUsers } from './AdminUsers';
import { NewLocation } from './NewLocation';
import { SignupSources } from './signups';
import { AdminSports } from './tableTypes';

const GROUPS: PartGroups = [
  {
    title: 'manage_daily',
    parts: [
      ['locations', 'ad_locations'],
      ['feedback', 'ad_feedback'],
      ['users', 'ad_users'],
      ['signups', 'ad_signups'],
    ],
  },
  { title: 'manage_setup', parts: [['types', 'ad_types']] },
];

export function AdminPage() {
  const me = useMe();
  const { pathname, search } = useLocation();
  if (!me) return <Loading />;
  if (!me.user) return <Navigate to={enterPath('login', pathname + search)} replace />;
  if (me.user.role !== 'admin') return <Navigate to="/" replace />;
  return <AdminParts />;
}

function AdminParts() {
  const t = useT();
  usePageTitle(t('role_admin'));
  const locs = usePoll(() => api<AdminLocationSummary[]>('GET', '/admin/locations'), [], 0);
  const feedback = usePoll(() => api<AdminFeedbackView[]>('GET', '/admin/feedback'), [], 0);
  const types = usePoll(() => api<TableTypesRes>('GET', '/table-types'), [], 0);
  const parts: Record<string, Tab> = {
    locations: { id: 'locations', label: t('nav_locations'), count: locs.data?.filter(waits).length, content: <AdminLocations locs={locs.data} error={locs.error} /> },
    feedback: { id: 'feedback', label: t('admin_feedback'), count: feedback.data?.filter((f) => !f.doneAt).length, content: <AdminFeedback list={feedback} /> },
    users: { id: 'users', label: t('admin_users'), content: <AdminUsers /> },
    signups: { id: 'signups', label: t('tab_signups'), content: <SignupSources /> },
    types: { id: 'types', label: t('sp_title'), count: types.data?.requests.filter((x) => x.status === 'pending').length, content: <AdminSports res={types} /> },
  };
  // One of them dealt with here: the number in the navigation follows at once.
  const todo = locs.data && feedback.data && types.data ? Object.values(parts).reduce((n, x) => n + (x.count ?? 0), 0) : undefined;
  useEffect(() => {
    if (todo !== undefined) void refreshMe().catch(() => undefined);
  }, [todo]);
  return (
    <div className="stack">
      <h1>{t('role_admin')}</h1>
      <Parts title={t('role_admin')} home="" groups={GROUPS} parts={parts} />
    </div>
  );
}

const waits = (l: AdminLocationSummary) => !l.deletedAt && l.official === 'pending';

function AdminLocations({ locs, error }: { locs: AdminLocationSummary[] | null | undefined; error: string | null | undefined }) {
  const t = useT();
  const deleted = locs?.filter((l) => l.deletedAt) ?? [];
  const live = locs?.filter((l) => !l.deletedAt) ?? [];
  const pending = locs?.filter(waits) ?? [];
  const changed = locs?.filter((l) => !l.deletedAt && l.changedAt) ?? [];
  const from = fromHere('/admin?tab=locations');
  return (
    <>
      <h2>{t('nav_locations')}</h2>
      <NewLocation />
      <ErrorBox error={error} />
      {!locs && !error && <Loading />}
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
                  {l.requestedAt && ` · ${fmtDateTime(t, l.requestedAt, HERE)}`}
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
                  {l.owner && ` · ${l.owner.name}`} · {fmtDateTime(t, l.changedAt!, HERE)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {live.length > 0 && (
        <Card>
          <ul className="list">
            {live.map((l) => (
              <li key={l.id} className="row">
                <Link className="link-line" to={`/l/${locKey(l.id)}?tab=manage`} state={from}>
                  <b>{l.name}</b>
                </Link>
                <span className="muted small">{l.address}</span>
                <HiddenTag isPublic={l.public} />
                <UnofficialTag official={l.official === 'approved'} />
              </li>
            ))}
          </ul>
        </Card>
      )}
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
  );
}
