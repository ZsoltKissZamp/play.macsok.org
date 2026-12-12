// Setup and oversight: locations, tables and their QR stickers, users and their roles, the log. Admins
// see everything; a location's local admin sees its own page, without the admins' parts.
import { locKey, useLocId } from '../where';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { AdminFeedbackView, AdminLocationRes, TableTypesRes, TableTypeView, TableView, AdminLocationSummary, AdminUserView, BarRes, EventView, LocationSummary, LocationUserView, SignupStatsRes, UserFilter, UserSort } from '../../../shared/api';
import { USER_FILTERS, USER_SORTS } from '../../../shared/api';
import { MAX_NEW_TABLES, MAX_OFFICIAL_TEXT, OWN_MAX_TABLES, ROLES, SPORTS, TABLE_INFO_LIMITS, type EquipmentItem, type Role, type Settings, type Sport } from '../../../shared/types';
import { api, refreshMe } from '../../api';
import { useT, type Key } from '../../i18n';
import { Avatar, BackLink, fromHere, BarStatus, Card, ErrorBox, HiddenBadge, HiddenTag, Loading, Qr, SportCounts, SportLabel, StateBadge, tableLink, UnofficialTag } from '../components';
import { fmtDateTime, lockKey } from '../format';
import { HoursForm } from '../Hours';
import { Tabs } from '../Tabs';
import { useAction, useMe, usePoll } from '../hooks';

/** A local admin's "Admin" button: their locations, each with its setup and its bar. */
export function ManagePage() {
  const t = useT();
  const me = useMe();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [], 0);
  const mine = (locs.data ?? []).filter((l) => me?.manageOf.includes(l.id));
  if (me && !me.user) return <Navigate to="/login?next=/manage" replace />;
  return (
    <div className="stack narrow">
      <h1>{t('manage_choose')}</h1>
      {!locs.data ? (
        <Loading />
      ) : mine.length === 0 ? (
        !me?.canCreateLocation && (
          <Card>
            <p>{t('manage_none')}</p>
          </Card>
        )
      ) : (
        mine.map((l) => (
          <Card key={l.id} className="tile">
            <div className="tile-head">
              <h3>{l.name}</h3>
              <HiddenTag isPublic={l.public} />
            </div>
            {l.address && <p className="muted small">{l.address}</p>}
            <SportCounts sports={l.sports} />
            {l.id === me?.ownLocationId && <p className="muted small">{t('own_yours')}</p>}
            <BarStatus open={l.barOpen} free={l.free} total={l.tables} />
            <div className="row">
              <Link className="btn btn-primary" to={`/admin/l/${locKey(l.id)}`} state={fromHere('/manage')}>
                {t('manage_setup')}
              </Link>
              <Link className="btn" to={`/bar/${locKey(l.id)}`} state={fromHere('/manage')}>
                {t('nav_bar')} →
              </Link>
            </div>
          </Card>
        ))
      )}
      <OwnLocationCta />
    </div>
  );
}

/** PLAN.md 13.: a user who has no own location yet may make one. */
export function OwnLocationCta() {
  const t = useT();
  const me = useMe();
  if (!me?.canCreateLocation) return null;
  return (
    <Card>
      <h3>{t('own_create')}</h3>
      <p className="muted small">{t('own_create_text')}</p>
      <Link className="btn self-start" to="/new-location">
        + {t('own_create')}
      </Link>
    </Card>
  );
}

/** A user's own location: name, address, tables; they are its local admin at once. */
export function NewOwnLocationPage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const act = useAction();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [sports, setSports] = useState<SportCounts>({ foosball: 1 });
  if (me && !me.user) return <Navigate to="/login?next=/new-location" replace />;
  if (me?.ownLocationId) return <Navigate to={`/admin/l/${locKey(me.ownLocationId)}`} replace />;
  return (
    <div className="stack narrow">
      <h1>{t('own_create')}</h1>
      <p className="muted">{t('own_create_text')}</p>
      {me?.user && !me.user.verified && <p className="alert alert-warn">{t('err_not_verified')}</p>}
      <Card>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act
              .run(() => api<AdminLocationRes>('POST', '/locations', { name, address, sports: sportRows(sports) }))
              .then(async (r) => {
                if (!r) return;
                await refreshMe().catch(() => undefined);
                nav(`/admin/l/${locKey(r.location.id)}`);
              });
          }}
        >
          <label>
            {t('admin_name')}
            <input autoComplete="off" name="name" value={name} required minLength={2} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            {t('admin_address')}
            <input autoComplete="off" name="address" value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <SportCountsField label={t('own_tables', { n: OWN_MAX_TABLES })} max={OWN_MAX_TABLES} value={sports} onChange={setSports} />
          <ErrorBox error={act.error} />
          <button className="btn btn-primary" disabled={act.busy || !me?.canCreateLocation || !sportRows(sports).length}>
            {t('own_submit')}
          </button>
        </form>
      </Card>
      <BackLink to="/" />
    </div>
  );
}

export function AdminHomePage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const locs = usePoll(() => api<AdminLocationSummary[]>('GET', '/admin/locations'), [], 0);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [barEmail, setBarEmail] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [sports, setSports] = useState<SportCounts>({ foosball: 1 });
  // Who can be the new location's bar: registered users who are not blocked (an admin too).
  const candidates = usePoll(() => api<AdminUserView[]>('GET', '/admin/users'), [], 0);
  const feedback = usePoll(() => api<AdminFeedbackView[]>('GET', '/admin/feedback'), [], 0);
  const types = usePoll(() => api<TableTypesRes>('GET', '/table-types'), [], 0);
  const openFeedback = feedback.data?.filter((f) => !f.doneAt).length ?? 0;
  const act = useAction();
  const user = me?.user;
  if (!user) return <Navigate to="/login?next=/admin" replace />;
  if (user.role !== 'admin') return <ErrorBox error="err_forbidden" />;
  const mine = locs.data?.filter((l) => !l.deletedAt);
  const deleted = locs.data?.filter((l) => l.deletedAt) ?? [];
  const pending = mine?.filter((l) => l.official === 'pending') ?? [];
  const changed = mine?.filter((l) => l.changedAt) ?? [];
  return (
    <div className="stack">
      <div className="row between">
        <h1>{t('admin_title')}</h1>
        <div className="row">
          <Link className="btn btn-sm" to="/admin/feedback">
            💬 {t('admin_feedback')}
            {openFeedback > 0 && <span className="badge badge-warn">{t('admin_feedback_new', { n: openFeedback })}</span>}
          </Link>
          <Link className="btn btn-sm" to="/admin/users">
            {t('admin_users')}
          </Link>
        </div>
      </div>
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
                              ?.filter((u) => !u.banned)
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
          { id: 'types', label: t('tt_admin_title'), count: types.data?.requests.filter((x) => x.status === 'pending').length, content: <AdminTableTypes res={types} /> },
          { id: 'signups', label: t('tab_signups'), content: <SignupSources /> },
        ]}
      />
    </div>
  );
}

const SETTING_KEYS: Array<keyof Settings> = ['extendWindowMin', 'maxTotalMin', 'offerMin', 'queueTtlMin', 'ballGraceMin', 'confirmMin'];
/** Shown on the inputs; the server checks the same limits. */
const SETTING_LIMITS: Partial<Record<keyof Settings, [number, number]>> = { confirmMin: [2, 30] };

export function AdminLocationPage() {
  const t = useT();
  const id = useLocId();
  const res = usePoll(() => api<AdminLocationRes>('GET', `/admin/locations/${id}`), [id], 0);
  const types = usePoll(() => api<TableTypesRes>('GET', '/table-types'), [id], 0);
  const act = useAction();
  const [newTable, setNewTable] = useState('');
  const [newSport, setNewSport] = useState<Sport>('foosball');
  const [editing, setEditing] = useState<string | null>(null);
  const me = useMe();
  const nav = useNavigate();
  // A local admin sees the same page, without the parts that are the admins' only.
  const admin = me?.user?.role === 'admin';
  if (res.error) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const { location: loc, barUsers, managers, official, owner, canDelete, maxTables } = res.data;
  const tablesFull = maxTables !== undefined && loc.tables.length >= maxTables;
  const managerIds = new Set(managers.map((u) => u.id));
  const change = (method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
    act.run(() => api<AdminLocationRes>(method, `/admin/locations/${id}${path}`, body)).then((r) => {
      if (r) res.set(r);
      return r;
    });

  // Soft-deleted: only the restore, and the log.
  if (res.data.deletedAt)
    return (
      <div className="stack">
        <h1>
          {loc.name} <span className="badge badge-locked">{t('admin_deleted')}</span>
        </h1>
        <div className="alert alert-warn">{t('admin_deleted_text', { time: fmtDateTime(t, res.data.deletedAt) })}</div>
        <ErrorBox error={act.error} />
        <div className="row">
          <button className="btn btn-primary" disabled={act.busy} onClick={() => change('POST', '/restore')}>
            {t('admin_restore')}
          </button>
          <BackLink to="/admin" />
        </div>
        <EventLog id={id} tables={loc.tables.map((x) => ({ id: x.id, name: x.name }))} />
      </div>
    );

  return (
    <div className="stack">
      <BackLink to={`/l/${locKey(id)}`} />
      <div className="row between">
        <h1>
          {loc.name} <HiddenBadge isPublic={loc.public} /> <UnofficialTag official={loc.official} />
        </h1>
        <div className="row">
          <Link className="btn btn-sm" to={`/admin/l/${locKey(id)}/qr`}>
            {t('admin_qr_sheet')}
          </Link>
          {/* Admins have no bar button in the menu, but may work any bar. */}
          <Link className="btn btn-sm" to={`/bar/${locKey(id)}`} state={fromHere(`/admin/l/${locKey(id)}`)}>
            {t('nav_bar')}
          </Link>
          <Link className="btn btn-sm" to={`/l/${locKey(id)}/photos`}>
            {t('photos_manage')}
          </Link>
        </div>
      </div>
      <ErrorBox error={act.error} />

      {(owner || official.state !== 'approved') && (
        <OfficialBox official={official} ownerName={owner?.name} admin={admin} busy={act.busy} send={(path, body) => change('POST', path, body)} />
      )}

      <Tabs
        key={id}
        tabs={[
          {
            id: 'details',
            label: t('admin_details'),
            content: (
              <>
                <Card>
                  <h2>{t('admin_visibility')}</h2>
                  <label className="check">
                    <input
                      name="public"
                      type="checkbox"
                      checked={loc.public}
                      disabled={act.busy || (!loc.official && !loc.public)}
                      onChange={(e) => change('PATCH', '', { public: e.target.checked })}
                    />
                    {t('admin_public')}
                  </label>
                  {!loc.official ? (
                    <p className="muted small">{t('off_public_locked')}</p>
                  ) : (
                    <p className={loc.public ? 'muted small' : 'alert alert-warn'}>{loc.public ? t('admin_public_on') : t('admin_public_off')}</p>
                  )}
                </Card>

                <Card>
                  <h2>{t('admin_details')}</h2>
                  <DetailsForm
                    key={loc.name + loc.address}
                    name={loc.name}
                    address={loc.address}
                    busy={act.busy}
                    onSave={(name, address) => change('PATCH', '', { name, address })}
                  />
                </Card>

                {canDelete && (
                  <Card>
                    <h2>{t('admin_delete_title')}</h2>
                    <p className="muted small">{admin ? t('admin_delete_text') : t('own_delete_text')}</p>
                    <button
                      className="btn btn-danger self-start"
                      disabled={act.busy}
                      onClick={() =>
                        confirm(t('admin_delete_confirm', { name: loc.name })) &&
                        change('POST', '/delete').then(async (r) => {
                          // Their own location: gone for them; back to the start, where a new one can be made.
                          if (r && !admin) {
                            await refreshMe().catch(() => undefined);
                            nav('/');
                          }
                        })
                      }
                    >
                      {t('admin_delete')}
                    </button>
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'tables',
            label: t('admin_tables'),
            content: (
              <>
                <Card>
                  <h2>{t('admin_tables')}</h2>
                  <ul className="list">
                    {loc.tables.map((tb) => (
                      <li key={tb.id} className="stack">
                        <div className="row between">
                          <span>
                            <b>{tb.name}</b> {tb.active ? <StateBadge state={tb.state} /> : <span className="badge">{t('admin_inactive')}</span>}
                            {tb.lockReason && <span className="muted small"> {t(lockKey(tb.lockReason))}</span>}
                            <br />
                            <span className="muted small">
                              <SportLabel sport={tb.sport} />
                              {tb.model && ` · ${tb.model}`}
                              {tb.equipment && ` · ${tb.equipment.map((x) => `${x.count}× ${x.name}`).join(', ')}`}
                            </span>
                          </span>
                          <span className="row">
                            <button className="btn btn-sm btn-ghost" aria-expanded={editing === tb.id} onClick={() => setEditing(editing === tb.id ? null : tb.id)}>
                              {t('tbl_details')}
                            </button>
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                const name = prompt(t('admin_table_name'), tb.name);
                                if (name?.trim()) void change('PATCH', `/tables/${tb.id}`, { name: name.trim() });
                              }}
                            >
                              {t('admin_rename')}
                            </button>
                            <button className="btn btn-sm btn-ghost" onClick={() => change('PATCH', `/tables/${tb.id}`, { active: !tb.active })}>
                              {tb.active ? t('admin_deactivate') : t('admin_activate')}
                            </button>
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => confirm(t('admin_new_qr_confirm')) && change('POST', `/tables/${tb.id}/qr`)}
                            >
                              {t('admin_new_qr')}
                            </button>
                          </span>
                        </div>
                        {editing === tb.id && (
                          <TableInfoForm
                            table={tb}
                            catalog={types.data?.catalog}
                            locationId={id}
                            onTypes={types.set}
                            busy={act.busy}
                            onCancel={() => setEditing(null)}
                            onSave={(info) => change('PATCH', `/tables/${tb.id}`, info).then((r) => r && setEditing(null))}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  <form
                    className="form-row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void change('POST', '/tables', { name: newTable, sport: newSport }).then(() => setNewTable(''));
                    }}
                  >
                    <label>
                      {t('admin_table_name')}
                      <input autoComplete="off" name="newTable" value={newTable} required onChange={(e) => setNewTable(e.target.value)} placeholder={`#${loc.tables.length + 1}`} />
                    </label>
                    <label>
                      {t('tbl_sport')}
                      <SportSelect value={newSport} onChange={setNewSport} />
                    </label>
                    <button className="btn btn-primary" disabled={act.busy || tablesFull}>
                      {t('admin_add_table')}
                    </button>
                  </form>
                  {maxTables !== undefined && <p className="muted small">{t('off_tables_max', { n: maxTables })}</p>}
                </Card>

                {!admin && !!types.data?.requests.length && (
                  <Card>
                    <h2>{t('tt_mine')}</h2>
                    <TypeRequestList items={types.data.requests} />
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'staff',
            label: t('tab_staff'),
            content: (
              <>
                <Card>
                  <h2>{t('admin_bar_users')}</h2>
                  {barUsers.length === 0 ? (
                    loc.official && <p className="alert alert-warn">{t('admin_no_bar_users')}</p>
                  ) : (
                    <ul className="list">
                      {barUsers.map((u) => (
                        <li key={u.id} className="row between">
                          <span>
                            <b>{u.name}</b> <span className="muted small">{u.email}</span>
                          </span>
                          {(admin || (u.id !== me?.user?.id && !managerIds.has(u.id))) && (
                            <button
                              className="btn btn-sm btn-ghost"
                              disabled={act.busy}
                              onClick={() => confirm(t('admin_bar_remove_confirm', { name: u.name })) && change('DELETE', `/bar-users/${u.id}`)}
                            >
                              {t('admin_remove')}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {admin || loc.official ? (
                    <EmailAdd name="barEmail" label={t('admin_bar_add')} busy={act.busy} onAdd={(email) => change('POST', '/bar-users', { email })} />
                  ) : (
                    <p className="muted small">{t('off_bar_hint')}</p>
                  )}
                  {admin && (
                    <Link className="btn btn-sm self-start" to="/admin/users">
                      {t('admin_users')}
                    </Link>
                  )}
                </Card>

                {admin && (
                  <Card>
                    <h2>{t('admin_managers')}</h2>
                    <p className="muted small">{t('admin_managers_text')}</p>
                    {managers.length === 0 ? (
                      <p className="muted">{t('admin_no_managers')}</p>
                    ) : (
                      <ul className="list">
                        {managers.map((u) => (
                          <li key={u.id} className="row between">
                            <span>
                              <b>{u.name}</b> <span className="muted small">{u.email}</span>
                            </span>
                            <button
                              className="btn btn-sm btn-ghost"
                              disabled={act.busy}
                              onClick={() => confirm(t('admin_manager_remove_confirm', { name: u.name })) && change('DELETE', `/managers/${u.id}`)}
                            >
                              {t('admin_remove')}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <EmailAdd name="managerEmail" label={t('admin_manager_add')} busy={act.busy} onAdd={(email) => change('POST', '/managers', { email })} />
                  </Card>
                )}
              </>
            ),
          },
          {
            id: 'hours',
            label: t('hours_title'),
            content: (
              <Card>
                <h2>{t('hours_title')}</h2>
                <p className="muted small">{t('hours_text')}</p>
                <HoursForm
                  key={JSON.stringify([loc.hours?.days, loc.hours?.auto])}
                  hours={loc.hours}
                  busy={act.busy}
                  onSave={(hours) => change('PATCH', '', { hours })}
                />
              </Card>
            ),
          },
          {
            id: 'rules',
            label: t('admin_settings'),
            content: (
              <>
                <Card>
                  <h2>{t('admin_settings')}</h2>
                  <SettingsForm key={JSON.stringify(loc.settings)} settings={loc.settings} busy={act.busy} onSave={(s) => change('PATCH', '', { settings: s })} />
                </Card>
              </>
            ),
          },
          { id: 'guests', label: t('tab_guests'), content: <LocationUsers id={id} /> },
          { id: 'log', label: t('admin_log'), content: <EventLog id={id} tables={loc.tables.map((x) => ({ id: x.id, name: x.name }))} /> },
        ]}
      />
    </div>
  );
}

/**
 * A table type that is not in the catalog: a local admin asks for it (an admin adds it at once).
 * Not a form of its own: it sits inside the table's form.
 */
function TypeRequestForm({
  sport: sport0,
  locationId,
  onDone,
  onCancel,
}: {
  sport: Sport;
  locationId?: string;
  onDone: (r: TableTypesRes) => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const act = useAction();
  const [sport, setSport] = useState<Sport>(sport0);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [note, setNote] = useState('');
  const send = () =>
    void act.run(() => api<TableTypesRes>('POST', '/table-types', { sport, brand, model, note, locationId })).then((r) => {
      if (!r) return;
      setBrand('');
      setModel('');
      setNote('');
      onDone(r);
    });
  return (
    <div className="stack card-inset">
      <h3>{t('tt_request')}</h3>
      <label>
        {t('tbl_sport')}
        <SportSelect value={sport} onChange={setSport} />
      </label>
      <label>
        {t('tt_brand')}
        <input autoComplete="off" value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} />
      </label>
      <label>
        {t('tt_model')}
        <input autoComplete="off" value={model} maxLength={40} onChange={(e) => setModel(e.target.value)} />
      </label>
      {locationId && (
        <label>
          {t('tt_note')}
          <textarea autoComplete="off" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <ErrorBox error={act.error} />
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={act.busy || brand.trim().length < 2} onClick={send}>
          {locationId ? t('tt_send') : t('tt_admin_add')}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t('cancel')}
          </button>
        )}
      </div>
    </div>
  );
}

const TT_STATUS = { pending: 'tt_pending', approved: 'tt_approved', rejected: 'tt_rejected' } as const;

/** Requests: the asker's own, or (with the buttons) the admins' list. */
function TypeRequestList({ items, onDecide }: { items: TableTypeView[]; onDecide?: (x: TableTypeView, d: 'approve' | 'reject' | 'remove') => void }) {
  const t = useT();
  return (
    <ul className="list">
      {items.map((x) => (
        <li key={x.id} className="stack">
          <div className="row between">
            <span>
              <SportLabel sport={x.sport} /> · <b>{x.label}</b>{' '}
              <span className={`badge ${x.status === 'rejected' ? 'badge-locked' : x.status === 'pending' ? 'badge-pending' : 'badge-free'}`}>
                {t(TT_STATUS[x.status])}
              </span>
              <br />
              <span className="muted small">
                {[x.requester && `${x.requester.name} <${x.requester.email}>`, x.locationName, fmtDateTime(t, x.createdAt)].filter(Boolean).join(' · ')}
              </span>
            </span>
            {onDecide && (
              <span className="row">
                {x.status === 'pending' ? (
                  <>
                    <button className="btn btn-sm btn-primary" onClick={() => onDecide(x, 'approve')}>
                      {t('off_approve')}
                    </button>
                    <button className="btn btn-sm btn-danger-outline" onClick={() => onDecide(x, 'reject')}>
                      {t('off_reject')}
                    </button>
                  </>
                ) : (
                  x.status === 'approved' && (
                    <button className="btn btn-sm btn-ghost" onClick={() => onDecide(x, 'remove')}>
                      {t('admin_remove')}
                    </button>
                  )
                )}
              </span>
            )}
          </div>
          {x.note && <p className="small pre muted">{x.note}</p>}
          {x.reason && <p className="small pre">{t('off_reason', { reason: x.reason })}</p>}
        </li>
      ))}
    </ul>
  );
}

/** The admins' part: the requests to decide, the catalog by sport, a type added at once. */
function AdminTableTypes({ res }: { res: Pick<ReturnType<typeof usePoll<TableTypesRes>>, 'data' | 'set'> }) {
  const t = useT();
  const act = useAction();
  const [adding, setAdding] = useState(false);
  if (!res.data) return null;
  const pending = res.data.requests.filter((x) => x.status === 'pending');
  const decide = (x: TableTypeView, d: 'approve' | 'reject' | 'remove') => {
    if (d === 'remove') {
      if (!confirm(t('tt_remove_confirm', { label: x.label }))) return;
      return void act.run(() => api<TableTypesRes>('DELETE', `/admin/table-types/${x.id}`)).then((r) => r && res.set(r));
    }
    let reason: string | undefined;
    if (d === 'reject') {
      reason = prompt(t('tt_reason_prompt'))?.trim();
      if (!reason) return;
    }
    void act.run(() => api<TableTypesRes>('POST', `/admin/table-types/${x.id}`, { decision: d, reason })).then((r) => r && res.set(r));
  };
  return (
    <Card className={pending.length ? 'card-accent' : undefined}>
      <h2>{t('tt_admin_title')}</h2>
      <ErrorBox error={act.error} />
      {pending.length > 0 && (
        <>
          <h3>{t('tt_admin_pending', { n: pending.length })}</h3>
          <TypeRequestList items={pending} onDecide={decide} />
        </>
      )}
      <dl className="facts">
        {SPORTS.map((sp) => (
          <div key={sp} className="contents">
            <dt>
              <SportLabel sport={sp} />
            </dt>
            <dd>{res.data!.catalog[sp].join(', ') || '–'}</dd>
          </div>
        ))}
      </dl>
      {res.data.requests.some((x) => x.status === 'approved') && (
        <details>
          <summary className="muted">{t('tt_admin_added')}</summary>
          <TypeRequestList items={res.data.requests.filter((x) => x.status === 'approved')} onDecide={decide} />
        </details>
      )}
      {adding ? (
        <TypeRequestForm sport="foosball" onDone={(r) => res.set(r)} onCancel={() => setAdding(false)} />
      ) : (
        <button className="btn btn-sm self-start" onClick={() => setAdding(true)}>
          + {t('tt_admin_add')}
        </button>
      )}
    </Card>
  );
}

type SportCounts = Partial<Record<Sport, number>>;
/** For the server: only those there are any of. */
const sportRows = (c: SportCounts) => SPORTS.flatMap((sport) => (c[sport] ? [{ sport, count: c[sport] }] : []));

/** How many tables of each sport a new location has: 2 ping-pong, 1 foosball… */
function SportCountsField({ label, max, value, onChange }: { label: string; max: number; value: SportCounts; onChange: (c: SportCounts) => void }) {
  const t = useT();
  const total = sportRows(value).reduce((n, x) => n + x.count, 0);
  const set = (sport: Sport, n: number) => {
    const now = value[sport] ?? 0;
    onChange({ ...value, [sport]: Math.max(0, Math.min(now + max - total, Math.floor(n) || 0)) });
  };
  return (
    <fieldset className="stack">
      <legend>
        {label}: {total}
      </legend>
      <div className="sport-counts">
        {SPORTS.map((sport) => {
          const n = value[sport] ?? 0;
          const name = t(`sport_${sport}`);
          return (
            <div key={sport} className={`row between ${n ? 'on' : ''}`} role="group" aria-label={name}>
              <span>{name}</span>
              <span className="row">
                <button type="button" className="btn btn-sm" aria-label={`${name} −1`} disabled={!n} onClick={() => set(sport, n - 1)}>
                  −
                </button>
                <input
                  autoComplete="off"
                  name={`count_${sport}`}
                  aria-label={name}
                  inputMode="numeric"
                  value={n}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set(sport, Number(e.target.value.replace(/\D/g, '')))}
                />
                <button type="button" className="btn btn-sm" aria-label={`${name} +1`} disabled={total >= max} onClick={() => set(sport, n + 1)}>
                  +
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function SportSelect({ value, onChange }: { value: Sport; onChange: (s: Sport) => void }) {
  const t = useT();
  return (
    <select name="sport" value={value} onChange={(e) => onChange(e.target.value as Sport)}>
      {SPORTS.map((x) => (
        <option key={x} value={x}>
          {t(`sport_${x}`)}
        </option>
      ))}
    </select>
  );
}

/** A table's details: sport, make and model (with suggestions), the equipment that goes with it, a note. */
function TableInfoForm({
  table,
  catalog,
  locationId,
  onTypes,
  busy,
  onSave,
  onCancel,
}: {
  table: TableView;
  catalog?: TableTypesRes['catalog'];
  locationId: string;
  onTypes: (r: TableTypesRes) => void;
  busy: boolean;
  onSave: (info: { sport: Sport; model: string; equipment: EquipmentItem[]; note: string }) => unknown;
  onCancel: () => void;
}) {
  const t = useT();
  const [sport, setSport] = useState<Sport>(table.sport);
  const [model, setModel] = useState(table.model ?? '');
  const [items, setItems] = useState<EquipmentItem[]>(table.equipment ?? []);
  const [note, setNote] = useState(table.note ?? '');
  const setItem = (i: number, x: Partial<EquipmentItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...x } : it)));
  const [asking, setAsking] = useState(false);
  const labels = catalog?.[sport] ?? [];
  return (
    <form
      className="stack card-inset"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ sport, model, note, equipment: items.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), count: x.count })) });
      }}
    >
      <label>
        {t('tbl_sport')}
        <SportSelect
          value={sport}
          onChange={(x) => {
            setSport(x);
            // Another sport's make does not fit.
            if (x !== sport) setModel('');
          }}
        />
      </label>
      <label>
        {t('tbl_model')}
        <select name="model" value={model} onChange={(e) => setModel(e.target.value)}>
          <option value="">{t('tt_none_selected')}</option>
          {model && !labels.includes(model) && (
            <option value={model}>
              {model} {t('tt_not_listed')}
            </option>
          )}
          {labels.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      {!asking ? (
        <p className="muted small">
          {t('tt_request_hint')}{' '}
          <button type="button" className="btn-link" onClick={() => setAsking(true)}>
            {t('tt_request')}
          </button>
        </p>
      ) : (
        <TypeRequestForm
          sport={sport}
          locationId={locationId}
          onDone={(r) => {
            onTypes(r);
            setAsking(false);
          }}
          onCancel={() => setAsking(false)}
        />
      )}
      <fieldset className="stack">
        <legend>{t('tbl_equipment')}</legend>
        <p className="muted small">{t('tbl_equipment_hint')}</p>
        {items.map((it, i) => (
          <div key={i} className="equip-row">
            <label>
              {t('tbl_item_name')}
              <input autoComplete="off" value={it.name} maxLength={TABLE_INFO_LIMITS.itemName} placeholder={t('tbl_item_ph')} onChange={(e) => setItem(i, { name: e.target.value })} />
            </label>
            <label>
              {t('tbl_count')}
              <input autoComplete="off"
                type="number"
                min={1}
                max={TABLE_INFO_LIMITS.count}
                value={it.count}
                onChange={(e) => setItem(i, { count: Math.max(1, Math.min(TABLE_INFO_LIMITS.count, Math.floor(Number(e.target.value) || 1))) })}
              />
            </label>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setItems(items.filter((_, j) => j !== i))}>
              {t('admin_remove')}
            </button>
          </div>
        ))}
        {items.length < TABLE_INFO_LIMITS.items && (
          <button type="button" className="btn btn-sm self-start" onClick={() => setItems([...items, { name: '', count: 1 }])}>
            + {t('tbl_add_item')}
          </button>
        )}
      </fieldset>
      <label>
        {t('tbl_note')}
        <textarea autoComplete="off" name="note" rows={2} maxLength={TABLE_INFO_LIMITS.note} placeholder={t('tbl_note_ph')} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button className="btn btn-primary" disabled={busy}>
          {t('save')}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t('cancel')}
        </button>
      </div>
    </form>
  );
}

/**
 * PLAN.md 13.: where a location's official approval stands. Its local admin asks for it (with a
 * message); an admin approves (public too, if ticked), rejects or revokes it with a reason.
 */
function OfficialBox({
  official,
  ownerName,
  admin,
  busy,
  send,
}: {
  official: AdminLocationRes['official'];
  ownerName?: string;
  admin: boolean;
  busy: boolean;
  send: (path: string, body: unknown) => Promise<unknown>;
}) {
  const t = useT();
  const [note, setNote] = useState('');
  const [makePublic, setMakePublic] = useState(true);
  const decide = (decision: 'approve' | 'reject' | 'revoke' | 'ack') => {
    let reason: string | undefined;
    if (decision === 'reject' || decision === 'revoke') {
      reason = prompt(t('off_reason_prompt'))?.trim();
      if (!reason) return;
    }
    void send('/official', { decision, reason, public: decision === 'approve' && makePublic });
  };
  const o = official;
  const canAsk = o.state === 'none' || (o.state === 'rejected' && (!o.requestAgainAt || Date.now() >= o.requestAgainAt));
  return (
    <Card className={o.state === 'approved' ? undefined : 'card-accent'}>
      <h2>{t('off_title')}</h2>
      {ownerName && <p className="muted small">{t('off_owner', { name: ownerName })}</p>}
      {o.state === 'approved' && <p>✓ {t('off_approved')}</p>}
      {o.state === 'none' && <p>{t('off_none', { n: OWN_MAX_TABLES })}</p>}
      {o.state === 'pending' && <p>{t('off_pending', { time: fmtDateTime(t, o.requestedAt ?? 0) })}</p>}
      {o.state === 'rejected' && <p className="alert alert-warn">{t('off_rejected')}</p>}
      {o.reason && o.state !== 'approved' && <p className="small pre">{t('off_reason', { reason: o.reason })}</p>}
      {o.note && o.state === 'pending' && <p className="small pre muted">{o.note}</p>}
      {o.state === 'rejected' && o.requestAgainAt && Date.now() < o.requestAgainAt && (
        <p className="muted small">{t('off_again_at', { time: fmtDateTime(t, o.requestAgainAt) })}</p>
      )}
      {!admin && canAsk && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void send('/official-request', { note }).then((r) => r && setNote(''));
          }}
        >
          <label>
            {t('off_note')}
            <textarea autoComplete="off" name="note" rows={3} maxLength={MAX_OFFICIAL_TEXT} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="btn btn-primary self-start" disabled={busy}>
            {t('off_request')}
          </button>
        </form>
      )}
      {admin && o.state !== 'approved' && (
        <div className="stack">
          <label className="check">
            <input type="checkbox" checked={makePublic} onChange={(e) => setMakePublic(e.target.checked)} />
            {t('off_approve_public')}
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => decide('approve')}>
              {t('off_approve')}
            </button>
            {o.state === 'pending' && (
              <button className="btn btn-danger-outline" disabled={busy} onClick={() => decide('reject')}>
                {t('off_reject')}
              </button>
            )}
          </div>
        </div>
      )}
      {admin && o.state === 'approved' && (
        <div className="row">
          {o.changedAt && (
            <>
              <span className="muted small">{t('off_changed', { time: fmtDateTime(t, o.changedAt) })}</span>
              <button className="btn btn-sm" disabled={busy} onClick={() => decide('ack')}>
                {t('off_ack')}
              </button>
            </>
          )}
          <button className="btn btn-sm btn-danger-outline" disabled={busy} onClick={() => decide('revoke')}>
            {t('off_revoke')}
          </button>
        </div>
      )}
    </Card>
  );
}

/**
 * Who has been here (opened a table's QR code or an event, booked, planned, signed up): the local
 * admin can bar them from this location, with the reason, or let them back. Names and pictures only.
 */
function LocationUsers({ id }: { id: string }) {
  const t = useT();
  const [q, setQ] = useState('');
  const users = usePoll(() => api<LocationUserView[]>('GET', `/admin/locations/${id}/users?q=${encodeURIComponent(q)}`), [id, q], 0);
  const act = useAction();
  const ban = (u: LocationUserView, banned: boolean) => {
    let note: string | null = '';
    if (banned) {
      note = prompt(t('loc_ban_note', { name: u.name }));
      if (note === null) return;
      if (note.trim().length < 3) return alert(t('err_ban_note'));
    } else if (!confirm(t('loc_unban_confirm', { name: u.name }))) return;
    void act.run(() => api('POST', `/admin/locations/${id}/users/${u.id}/ban`, { banned, note })).then((r) => r && users.reload());
  };
  return (
    <Card>
      <h2>{t('loc_users_title')}</h2>
      <p className="muted small">{t('loc_users_text')}</p>
      <input autoComplete="off" name="q" placeholder={t('admin_search')} value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorBox error={users.error ?? act.error} />
      {users.data && users.data.length === 0 && <p className="muted small">{t('loc_users_none')}</p>}
      <ul className="list">
        {users.data?.map((u) => (
          <li key={u.id} className="loc-user">
            <Avatar id={u.avatarId} name={u.name} size={36} />
            <div className="loc-user-who">
              <b>{u.name}</b>
              <div className="muted small">{t('loc_users_seen', { date: fmtDateTime(t, u.lastSeen) })}</div>
              {u.bannedHere && (
                <div className="small loc-user-ban">
                  <span className="badge badge-busy">{t('loc_banned')}</span> {u.bannedHere.note}
                  <span className="muted">
                    {' '}
                    · {fmtDateTime(t, u.bannedHere.at)}
                    {u.bannedHere.byName && ` · ${u.bannedHere.byName}`}
                  </span>
                </div>
              )}
              {u.bannedEverywhere && <span className="badge badge-locked">{t('admin_banned')}</span>}
            </div>
            {!u.locked &&
              (u.bannedHere ? (
                <button className="btn btn-sm" disabled={act.busy} onClick={() => ban(u, false)}>
                  {t('admin_unban')}
                </button>
              ) : (
                <button className="btn btn-sm btn-danger-outline" disabled={act.busy} onClick={() => ban(u, true)}>
                  {t('admin_ban')}
                </button>
              ))}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** A registered user's e-mail, to give them something here. */
function EmailAdd({ name, label, busy, onAdd }: { name: string; label: string; busy: boolean; onAdd: (email: string) => Promise<unknown> }) {
  const t = useT();
  const [email, setEmail] = useState('');
  return (
    <form
      className="form-row"
      onSubmit={(e) => {
        e.preventDefault();
        void onAdd(email.trim()).then((r) => r && setEmail(''));
      }}
    >
      <label>
        {label}
        <input autoComplete="off" name={name} type="email" value={email} required onChange={(e) => setEmail(e.target.value)} />
      </label>
      <button className="btn btn-primary" disabled={busy}>
        {t('admin_add')}
      </button>
    </form>
  );
}

function DetailsForm({ name: n0, address: a0, busy, onSave }: { name: string; address: string; busy: boolean; onSave: (n: string, a: string) => void }) {
  const t = useT();
  const [name, setName] = useState(n0);
  const [address, setAddress] = useState(a0);
  return (
    <form
      className="form-row"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name, address);
      }}
    >
      <label>
        {t('admin_name')}
        <input autoComplete="off" name="name" value={name} required minLength={2} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('admin_address')}
        <input autoComplete="off" name="address" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <button className="btn" disabled={busy}>
        {t('save')}
      </button>
    </form>
  );
}

function SettingsForm({ settings, busy, onSave }: { settings: Settings; busy: boolean; onSave: (s: Settings) => void }) {
  const t = useT();
  const [s, setS] = useState(settings);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(s);
      }}
    >
      <div className="settings-grid">
        {SETTING_KEYS.map((k) => (
          <label key={k}>
            {t(`set_${k}` as Key)}
            <input autoComplete="off" name={k}
              type="number"
              min={SETTING_LIMITS[k]?.[0] ?? 0}
              max={SETTING_LIMITS[k]?.[1]}
              value={s[k]}
              onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <button className="btn" disabled={busy}>
        {t('save')}
      </button>
    </form>
  );
}

function EventLog({ id, tables }: { id: string; tables: Array<{ id: string; name: string }> }) {
  const t = useT();
  const today = new Date().toISOString().slice(0, 10);
  const [tableId, setTableId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const log = usePoll(() => {
    const p = new URLSearchParams();
    if (tableId) p.set('tableId', tableId);
    if (from) p.set('from', String(new Date(`${from}T00:00`).getTime()));
    if (to) p.set('to', String(new Date(`${to}T00:00`).getTime() + 86_400_000));
    return api<EventView[]>('GET', `/admin/locations/${id}/events?${p}`);
  }, [id, tableId, from, to], 0);
  return (
    <Card>
      <h2>{t('admin_log')}</h2>
      <div className="form-row">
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
      {log.data?.length === 0 && <p className="muted">{t('admin_log_empty')}</p>}
      <table className="log">
        <tbody>
          {log.data?.map((e, i) => (
            <tr key={i}>
              <td className="nowrap">{fmtDateTime(t, e.at)}</td>
              <td>{e.tableName ?? ''}</td>
              <td>
                <LogText e={e} />
              </td>
              <td>{e.userName ?? ''}</td>
              <td className="muted small">{e.by === 'bar' ? t('nav_bar') : e.byName && e.byName !== e.userName ? t('admin_log_by', { name: e.byName }) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
      {typeof e.data?.reason === 'string' && ` · ${e.data.reason}`}
      {typeof e.data?.name === 'string' && ` · ${e.data.name}`}
    </>
  );
}

const USER_LOG_PAGE = 50;
const USER_LOG_MAX = 1000;

/** One user's log, opened under their card in the admin's list. */
function UserLog({ id, name }: { id: string; name: string }) {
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

/** One sticker per table, ready to print: for the admins, and for the location's bar. */
export function QrSheetPage({ bar = false }: { bar?: boolean }) {
  const t = useT();
  const id = useLocId();
  const res = usePoll(
    (): Promise<{ location: AdminLocationRes['location'] | BarRes['location'] }> =>
      bar ? api<BarRes>('GET', `/bar/${id}`) : api<AdminLocationRes>('GET', `/admin/locations/${id}`),
    [id, bar],
    0,
  );
  if (res.error) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const loc = res.data.location;
  const tables = loc.tables.filter((x) => x.active && x.qrToken);
  return (
    <div className="stack">
      {tables.length === 0 && <div className="alert alert-warn">{t('admin_qr_none')}</div>}
      <div className="row no-print">
        <BackLink to={bar ? `/bar/${locKey(id)}` : `/admin/l/${locKey(id)}`} />
        <button className="btn btn-sm btn-primary" onClick={() => print()}>
          {t('print')}
        </button>
      </div>
      <div className="stickers">
        {tables.map((x) => (
          <div key={x.id} className="sticker">
            <div className="sticker-brand">
              MACSOK <span>Play</span>
            </div>
            <div className="sticker-name">
              {loc.name} · {x.name}
            </div>
            <Qr value={tableLink(x.qrToken!)} size={210} />
            {/* The same link in writing, for a phone that cannot scan. */}
            <a className="sticker-link" href={tableLink(x.qrToken!)}>
              {tableLink(x.qrToken!).replace(/^https?:\/\//, '')}
            </a>
            <div className="sticker-hint">{t('admin_qr_hint')}</div>
            <div className="sticker-rules">🦾 🦵 🍺 🔧 ⚽</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminUsersPage() {
  const t = useT();
  const me = useMe();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<UserFilter>('all');
  const [sort, setSort] = useState<UserSort>('new');
  // Whose log is open: one at a time.
  const [logOf, setLogOf] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminUserView | null>(null);
  const users = usePoll(
    () => api<AdminUserView[]>('GET', `/admin/users?q=${encodeURIComponent(q)}&filter=${filter}&sort=${sort}`),
    [q, filter, sort],
    0,
  );
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [], 0);
  const locName = (id: string) => locs.data?.find((l) => l.id === id)?.name ?? (locs.data ? t('admin_deleted') : '…');
  if (me?.user?.role !== 'admin') return <ErrorBox error="err_forbidden" />;
  return (
    <div className="stack">
      <BackLink fallback="/admin" />
      <h1>{t('admin_users')}</h1>
      <p className="muted small">{t('admin_roles_text')}</p>
      <input autoComplete="off" name="q" placeholder={t('admin_search')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row between user-tools">
        <label className="check user-sort">
          {t('uf_label')}
          <select name="filter" value={filter} onChange={(e) => setFilter(e.target.value as UserFilter)}>
            {USER_FILTERS.map((f) => (
              <option key={f} value={f}>
                {t(`uf_${f}` as Key)}
              </option>
            ))}
          </select>
        </label>
        <label className="check user-sort">
          {t('us_label')}
          <select name="sort" value={sort} onChange={(e) => setSort(e.target.value as UserSort)}>
            {USER_SORTS.map((x) => (
              <option key={x} value={x}>
                {t(`us_${x}` as Key)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorBox error={users.error ?? locs.error} />
      {users.data && <p className="muted small">{t('uf_count', { n: users.data.length })}</p>}
      <ul className="user-list">
          {users.data?.map((u) => {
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
                        {t('admin_registered', { date: fmtDateTime(t, u.createdAt) })}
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
                    <Link key={b.locationId} to={`/admin/l/${locKey(b.locationId)}`} state={fromHere('/admin/users')} className="badge badge-busy" title={b.note}>
                      {t('loc_banned_at', { name: b.locationName })}
                    </Link>
                  ))}
                </div>
                <div className="user-actions">
                  {(!locked || u.avatarId) && (
                    <button type="button" className="btn btn-sm" onClick={() => setEditing(u)}>
                      ✎ {t('ev_edit')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-expanded={logOf === u.id}
                    aria-controls={`log-${u.id}`}
                    onClick={() => setLogOf(logOf === u.id ? null : u.id)}
                  >
                    {t('admin_log')} {logOf === u.id ? '▴' : '▾'}
                  </button>
                </div>
                {logOf === u.id && <UserLog id={u.id} name={u.name} />}
              </li>
            );
          })}
      </ul>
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
    </div>
  );
}

/** Changing one user, in a window of its own: role, profile picture, ban. Closes once saved. */
function UserDialog({
  user,
  locked,
  locations,
  onChange,
  onClose,
}: {
  user: AdminUserView;
  /** An ADMIN_EMAILS admin, or the admin themselves: only the picture can go. */
  locked: boolean;
  locations: LocationSummary[];
  onChange: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const act = useAction();
  const ref = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState('');
  // The native dialog: keeps the focus inside, and Escape closes it.
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const save = (method: 'POST' | 'DELETE', sub: string, body?: unknown) =>
    act
      .run(async () => {
        await api(method, `/admin/users/${user.id}/${sub}`, body);
        return true;
      })
      .then((ok) => {
        if (!ok) return;
        onChange();
        onClose();
      });
  return (
    <dialog ref={ref} className="card stack user-dialog" aria-labelledby="user-dialog-title" onClose={onClose}>
      <div className="user-head">
        <Avatar id={user.avatarId} name={user.name} size={48} />
        <div className="user-id">
          <h2 id="user-dialog-title">{user.name}</h2>
          <div className="muted small user-email">{user.email}</div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost user-dialog-close" aria-label={t('close')} onClick={onClose}>
          ✕
        </button>
      </div>
      <ErrorBox error={act.error} params={act.params} />
      {!locked && (
        <section className="manage-section">
          <h3>{t('admin_role')}</h3>
          <RoleEditor user={user} locations={locations} busy={act.busy} onSave={(role, barOf) => void save('POST', 'role', { role, barOf })} />
        </section>
      )}
      {user.avatarId && (
        <section className="manage-section">
          <button
            type="button"
            className="btn btn-sm"
            disabled={act.busy}
            onClick={() => confirm(t('admin_avatar_remove_confirm', { name: user.name })) && void save('DELETE', 'avatar')}
          >
            {t('admin_avatar_remove')}
          </button>
        </section>
      )}
      {!locked && (
        <section className="manage-section">
          {user.banned ? (
            <>
              <span className="badge badge-locked">
                {t('admin_banned')}
                {user.banNote && `: ${user.banNote}`}
              </span>
              <button type="button" className="btn btn-sm" disabled={act.busy} onClick={() => void save('POST', 'ban', { banned: false })}>
                {t('admin_unban')}
              </button>
            </>
          ) : (
            <>
              <label>
                {t('admin_ban_note')}
                <input autoComplete="off" name="banNote" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <button
                type="button"
                className="btn btn-sm btn-danger-outline"
                disabled={act.busy}
                onClick={() => void save('POST', 'ban', { banned: true, note: note.trim() })}
              >
                {t('admin_ban')}
              </button>
            </>
          )}
        </section>
      )}
    </dialog>
  );
}

/** Where a user first came from, in a line: "Table QR code · MACSOK Pub · #3". */
function sourceText(t: ReturnType<typeof useT>, s: AdminUserView['source']): string {
  if (!s) return t('src_unknown');
  const parts: string[] = [t(`src_${s.kind}`)];
  if (s.kind === 'event' && s.eventName) parts.push(s.eventName);
  if (s.locationName) parts.push(s.locationName);
  if (s.tableName) parts.push(s.tableName);
  if (s.invite) parts.push(t('src_invite'));
  return parts.join(' · ');
}

/** Sign-ups by where they came from (PLAN.md 17): the last 30 days, or all time. */
function SignupSources() {
  const t = useT();
  const [days, setDays] = useState(30);
  const r = usePoll(() => api<SignupStatsRes>('GET', `/admin/signups?days=${days}`), [days], 0);
  return (
    <Card>
      <div className="row between">
        <h2>{t('src_title')}</h2>
        <div className="chips" role="group" aria-label={t('src_title')}>
          {[30, 0].map((d) => (
            <button key={d} type="button" className={`chip ${days === d ? 'on' : ''}`} aria-pressed={days === d} onClick={() => setDays(d)}>
              {t(d ? 'src_30' : 'src_all')}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox error={r.error} />
      {!r.data ? (
        <Loading />
      ) : (
        <>
          <p className="muted small">{t('src_total', { n: r.data.total })}</p>
          <ul className="list">
            {r.data.kinds
              .filter((k) => k.n > 0)
              .map((k) => (
                <li key={k.kind} className="row between">
                  <span>{t(`src_${k.kind}`)}</span>
                  <b>{k.n}</b>
                </li>
              ))}
          </ul>
          {r.data.locations.length > 0 && (
            <>
              <h3>{t('src_by_location')}</h3>
              <ul className="list">
                {r.data.locations.map((l) => (
                  <li key={l.locationId} className="row between">
                    <Link to={`/admin/l/${locKey(l.locationId)}`} state={fromHere('/admin?tab=signups')}>{l.name}</Link>
                    <b>{l.n}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** A user's role; for the bar role, the locations whose bar they work. */
function RoleEditor({
  user,
  locations,
  busy,
  onSave,
}: {
  user: AdminUserView;
  locations: LocationSummary[];
  busy: boolean;
  onSave: (role: Role, barOf: string[]) => void;
}) {
  const t = useT();
  const [role, setRole] = useState<Role>(user.role);
  const [barOf, setBarOf] = useState<string[]>(() => user.barOf.filter((id) => locations.some((l) => l.id === id)));
  const changed = role !== user.role || (role === 'bar' && barOf.slice().sort().join() !== user.barOf.slice().sort().join());
  return (
    <div className="stack role-editor">
      <select name="role" aria-label={t('admin_role')} value={role} onChange={(e) => setRole(e.target.value as Role)}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {t(`role_${r}`)}
          </option>
        ))}
      </select>
      {role === 'bar' && (
        <fieldset className="stack">
          <legend className="small">{t('admin_bar_locations')}</legend>
          {locations.map((l) => (
            <label key={l.id} className="check">
              <input
                name="barOf"
                type="checkbox"
                checked={barOf.includes(l.id)}
                onChange={(e) => setBarOf(e.target.checked ? [...barOf, l.id] : barOf.filter((x) => x !== l.id))}
              />
              {l.name}
            </label>
          ))}
        </fieldset>
      )}
      <button
        type="button"
        className="btn btn-primary"
        disabled={!changed || busy || (role === 'bar' && barOf.length === 0)}
        onClick={() => (role !== 'admin' || confirm(t('admin_make_admin_confirm', { name: user.name }))) && onSave(role, role === 'bar' ? barOf : [])}
      >
        {t('save')}
      </button>
    </div>
  );
}
