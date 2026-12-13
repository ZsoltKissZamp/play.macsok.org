// The admins' start page: every location and event, a new location, feedback, users, table types, sign-ups.
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import type { AdminFeedbackView, AdminLocationRes, AdminLocationSummary, AdminUsersRes, TableTypesRes } from '../../../../shared/api';
import { MAX_NEW_TABLES } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Tabs } from '../../components/Tabs';
import { BarStatus, Card, ErrorBox, fromHere, HiddenTag, Loading, UnofficialTag } from '../../components';
import { fmtDateTime } from '../../lib/format';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { EventList } from '../event';
import { AdminFeedback } from '../info/Feedback';
import { AdminUsers } from './AdminUsers';
import { DeletedEvents } from './DeletedEvents';
import { SignupSources } from './signups';
import { AdminTableTypes } from './tableTypes';
import { type CountBySport, SportCountsField, sportRows } from './tables';

export function AdminHomePage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const { search } = useLocation();
  const locs = usePoll(() => api<AdminLocationSummary[]>('GET', '/admin/locations'), [], 0);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [barEmail, setBarEmail] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [sports, setSports] = useState<CountBySport>({ foosball: 1 });
  // Who can be the new location's bar: registered users who are not blocked (an admin too), by what is typed.
  const typed = barEmail.trim();
  const candidates = usePoll(
    () => (typed.length >= 2 ? api<AdminUsersRes>('GET', `/admin/users?q=${encodeURIComponent(typed)}&limit=20`) : Promise.resolve(null)),
    [typed],
    0,
  );
  const feedback = usePoll(() => api<AdminFeedbackView[]>('GET', '/admin/feedback'), [], 0);
  const types = usePoll(() => api<TableTypesRes>('GET', '/table-types'), [], 0);
  const openFeedback = feedback.data?.filter((f) => !f.doneAt).length ?? 0;
  const act = useAction();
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
          { id: 'events', label: t('ev_title'), content: <><EventList locations={mine ?? []} /><DeletedEvents /></> },
          {
            id: 'new',
            label: t('admin_new_location'),
            content: (
              <>
                <Card>
                    <h3>{t('admin_new_location')}</h3>
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void act
                          .run(() => api<AdminLocationRes>('POST', '/admin/locations', { name, address, barEmail, public: isPublic, sports: sportRows(sports) }))
                          .then((r) => r && nav(`/admin/l/${locKey(r.location.id)}`));
                      }}
                    >
                      <div className="form-row">
                        <label>
                          {t('admin_name')}
                          <input autoComplete="off" name="name" value={name} required minLength={2} onChange={(e) => setName(e.target.value)} />
                        </label>
                        <label>
                          {t('admin_address')}
                          <input autoComplete="off" name="address" value={address} onChange={(e) => setAddress(e.target.value)} />
                        </label>
                        <label>
                          {t('admin_bar_email')}
                          <input autoComplete="off" name="barEmail" type="email" list="bar-candidates" placeholder={t('optional_ph')} value={barEmail} onChange={(e) => setBarEmail(e.target.value)} />
                          <datalist id="bar-candidates">
                            {candidates.data
                              ?.users.filter((u) => !u.banned)
                              .map((u) => (
                                <option key={u.id} value={u.email}>
                                  {u.name}
                                </option>
                              ))}
                          </datalist>
                        </label>
                      </div>
                      <SportCountsField label={t('admin_table_count')} max={MAX_NEW_TABLES} value={sports} onChange={setSports} />
                      <label className="check">
                        <input name="isPublic" type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                        {t('admin_public')}
                      </label>
                      <p className="muted small">{t('admin_new_location_hint')}</p>
                      <ErrorBox error={act.error} />
                      <button className="btn btn-primary self-start" disabled={act.busy}>
                        {t('admin_create')}
                      </button>
                    </form>
                  </Card>
              </>
            ),
          },
          { id: 'feedback', label: t('admin_feedback'), count: openFeedback, content: <AdminFeedback list={feedback} /> },
          { id: 'users', label: t('admin_users'), content: <AdminUsers /> },
          { id: 'types', label: t('tt_admin_title'), count: types.data?.requests.filter((x) => x.status === 'pending').length, content: <AdminTableTypes res={types} /> },
          { id: 'signups', label: t('tab_signups'), content: <SignupSources /> },
        ]}
      />
    </div>
  );
}
