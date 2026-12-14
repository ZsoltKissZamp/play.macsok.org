// One location's setup, in tabs. Its local admin sees it too, without the admins' parts.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AdminLocationRes, TableTypesRes } from '../../../../shared/api';
import type { Sport } from '../../../../shared/types';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { HoursForm } from '../../components/Hours';
import { ExceptionsForm } from '../../components/HoursExceptions';
import { QrStickers } from '../../components/QrStickers';
import { Tabs } from '../../components/Tabs';
import { BackLink, Card, ErrorBox, fromHere, HiddenBadge, Loading, SportLabel, StateBadge, UnofficialTag } from '../../components';
import { fmtDateTime, lockKey } from '../../lib/format';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { locKey, useLocId } from '../../lib/where';
import { EventList } from '../event';
import { Photos } from '../location/Photos';
import { DeletedEvents } from './DeletedEvents';
import { FeaturesCard } from './Features';
import { LocationUsers } from './LocationUsers';
import { OfficialBox } from './OfficialBox';
import { DetailsForm, EmailAdd, SettingsForm } from './locationForms';
import { EventLog } from './logs';
import { TypeRequestList } from './tableTypes';
import { SportSelect, TableInfoForm } from './tables';
import { Usage } from './Usage';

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
          {/* Admins have no bar button in the menu, but may work any bar. */}
          <Link className="btn btn-sm" to={`/bar/${locKey(id)}`} state={fromHere(`/admin/l/${locKey(id)}`)}>
            {t('nav_bar')}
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
          { id: 'qr', label: t('tab_qr'), content: <QrStickers name={loc.name} tables={loc.tables} /> },
          { id: 'photos', label: t('photos_manage'), content: <Photos id={id} /> },
          { id: 'events', label: t('ev_title'), content: <EventList locationId={id} manage pastExtra={<DeletedEvents locationId={id} />} /> },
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
                    <Link className="btn btn-sm self-start" to="/admin?tab=users">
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
              <>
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
              {loc.features.hoursExceptions && (
                <Card>
                  <h2>{t('feat_hoursExceptions')}</h2>
                  <p className="muted small">{loc.hours ? t('hx_text') : t('hx_need')}</p>
                  {loc.hours && (
                    <ExceptionsForm
                      key={JSON.stringify(loc.hours.exceptions)}
                      hours={loc.hours}
                      busy={act.busy}
                      onSave={(exceptions) => change('PATCH', '', { exceptions })}
                    />
                  )}
                </Card>
              )}
              </>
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
          {
            id: 'features',
            label: t('feat_title'),
            content: <FeaturesCard features={loc.features} busy={act.busy} onChange={(features) => change('PATCH', '', { features })} />,
          },
          loc.features.usage && { id: 'usage', label: t('feat_usage'), content: <Usage id={id} /> },
          { id: 'guests', label: t('tab_guests'), content: <LocationUsers id={id} /> },
          { id: 'log', label: t('admin_log'), content: <EventLog id={id} tables={loc.tables.map((x) => ({ id: x.id, name: x.name }))} /> },
        ]}
      />
    </div>
  );
}
