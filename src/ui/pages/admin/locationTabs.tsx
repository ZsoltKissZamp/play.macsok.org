// One location's setup on its page: the parts of its management (../location/Manage.tsx). For its local admin, and for the
// admins with their own parts.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AdminLocationRes, TableTypesRes } from '../../../../shared/api';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { HoursForm } from '../../components/Hours';
import { ExceptionsForm } from '../../components/HoursExceptions';
import type { Tab } from '../../components/Tabs';
import { BackLink, Button, Card, ErrorBox, Loading, Switch } from '../../components';
import { PageError } from '../../components/NotFound';
import { toast } from '../../components/Toast';
import { fmtDateTime, HERE } from '../../lib/format';
import { useAction, useMe, usePoll, usePageTitle } from '../../lib/hooks';
import { FeaturesCard } from './Features';
import { LocationUsers } from './LocationUsers';
import { OfficialBox } from './OfficialBox';
import { DetailsForm, EmailAdd, SettingsForm, ZoneForm } from './locationForms';
import { EventLog } from './logs';
import { TypeRequestList } from './tableTypes';
import { AddTableForm, RenameTable, TableInfoForm } from './tables';
import { Usage } from './Usage';

/** A location's setup on its page. */
export interface AdminParts {
  data: AdminLocationRes | null;
  /** Above the tabs: its official state, a failed change. */
  top: ReactNode;
  /** On a table's card in the setup: its details, renaming, switching off, a new QR code. */
  table: (id: string) => ReactNode;
  /** Under the tables: a new one; the sports asked for. */
  tablesEnd: ReactNode;
  /** By id: details, staff, hours, rules, usage, guests, log. */
  tabs: Record<string, Tab>;
  /** What is on there, which tabs are shown; `labels`: the hideable tabs' names, by id. */
  features: ((labels: Record<string, string>) => Tab) | null;
}

const NONE: AdminParts = { data: null, top: null, table: () => null, tablesEnd: null, tabs: {}, features: null };

/**
 * A location's setup: the tables' part on their tab, and its own tabs. `on`: the viewer is
 * its local admin, or an admin; else nothing is asked and there are no tabs. `onChange`: after each
 * change (the page above shows the location too).
 */
export function useAdminParts(id: string, on: boolean, onChange?: () => void): AdminParts {
  const t = useT();
  const ask = useAsk();
  const res = usePoll(() => (on ? api<AdminLocationRes>('GET', `/admin/locations/${id}`) : Promise.resolve(null)), [id, on], 0);
  const types = usePoll(() => (on ? api<TableTypesRes>('GET', '/table-types') : Promise.resolve(null)), [id, on], 0);
  const act = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const me = useMe();
  const nav = useNavigate();
  // A local admin sees the same page, without the parts that are the admins' only.
  const admin = me?.user?.role === 'admin';
  if (!on) return NONE;
  if (!res.data) {
    const wait = res.error ? <ErrorBox error={res.error} /> : <Loading />;
    return { ...NONE, tabs: { details: { id: 'details', label: t('admin_details'), content: wait } } };
  }
  const { location: loc, barUsers, managers, official, owner, canDelete, maxTables } = res.data;
  const managerIds = new Set(managers.map((u) => u.id));
  const change = (method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
    act.run(() => api<AdminLocationRes>(method, `/admin/locations/${id}${path}`, body)).then((r) => {
      if (r) {
        res.set(r);
        onChange?.();
      }
      return r;
    });
  /** What stays on the page as it is when it is saved: said so. */
  const save = (body: unknown) => change('PATCH', '', body).then((r) => (r && toast(t('profile_saved')), r));

  const top = (
    <>
      <ErrorBox error={act.error} />
      {(owner || official.state !== 'approved') && (
        <OfficialBox official={official} ownerName={owner?.name} admin={admin} busy={act.busy} send={(path, body) => change('POST', path, body)} />
      )}
    </>
  );

  const table = (tableId: string) => {
    const tb = loc.tables.find((x) => x.id === tableId);
    if (!tb) return null;
    const switchTable = () => void change('PATCH', `/tables/${tb.id}`, { active: !tb.active });
    // Somebody has it now: they are asked first.
    const askToSwitch = () => ask({ text: t('admin_deactivate_busy', { name: tb.player ?? '?' }), yes: t('admin_deactivate'), danger: true, onYes: switchTable });
    return (
      <div className="stack table-setup">
        {!tb.active && <span className="badge self-start">{t('admin_inactive')}</span>}
        <div className="row">
          <Button kind="ghost" size="dense" aria-expanded={editing === tb.id} onClick={() => setEditing(editing === tb.id ? null : tb.id)}>
            {t('tbl_details')}
          </Button>
          <Button kind="ghost" size="dense" aria-expanded={renaming === tb.id} onClick={() => setRenaming(renaming === tb.id ? null : tb.id)}>
            {t('admin_rename')}
          </Button>
          <Button kind="ghost" size="dense" onClick={tb.active && tb.bookingId ? askToSwitch : switchTable}>
            {tb.active ? t('admin_deactivate') : t('admin_activate')}
          </Button>
          <Button kind="danger" size="dense" onClick={() => ask({ text: t('admin_new_qr_confirm'), yes: t('admin_new_qr'), danger: true, onYes: () => void change('POST', `/tables/${tb.id}/qr`) })}>
            {t('admin_new_qr')}
          </Button>
        </div>
        {renaming === tb.id && (
          <RenameTable
            name={tb.name}
            busy={act.busy}
            onCancel={() => setRenaming(null)}
            onSave={(name) => change('PATCH', `/tables/${tb.id}`, { name }).then((r) => r && setRenaming(null))}
          />
        )}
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
      </div>
    );
  };

  const tablesEnd = (
    <>
      <Card>
        <h2>{t('admin_add_table')}</h2>
        <AddTableForm
          locationId={id}
          count={loc.tables.length}
          max={maxTables}
          onAdded={(r) => {
            res.set(r);
            onChange?.();
          }}
        />
      </Card>
      {!admin && !!types.data?.requests.length && (
        <Card>
          <h2>{t('tt_mine')}</h2>
          <TypeRequestList items={types.data.requests} />
        </Card>
      )}
    </>
  );

  const list: Array<Tab | false | undefined> = [
    {
      id: 'details',
      label: t('admin_details'),
      content: (
        <>
          <Card>
            <h2>{t('admin_visibility')}</h2>
            <Switch name="public" on={loc.public} disabled={act.busy || (!loc.official && !loc.public)} onChange={(on) => void save({ public: on })}>
              {t('admin_public')}
            </Switch>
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
              onSave={(name, address) => save({ name, address })}
            />
          </Card>

          <Card>
            <h2>{t('admin_zone')}</h2>
            <ZoneForm key={loc.tz} tz={loc.tz} busy={act.busy} onSave={(tz) => save({ tz })} />
          </Card>

          {canDelete && (
            <Card>
              <h2>{t('admin_delete_title')}</h2>
              <p className="muted small">{admin ? t('admin_delete_text') : t('own_delete_text')}</p>
              <Button
                kind="danger"
                className="self-start"
                disabled={act.busy}
                onClick={() =>
                  ask({
                    text: t('admin_delete_confirm', { name: loc.name }),
                    yes: t('admin_delete'),
                    danger: true,
                    onYes: () =>
                      void change('POST', '/delete').then(async (r) => {
                        // Their own location: gone for them; back to the start, where a new one can be made.
                        if (r && !admin) {
                          await refreshMe().catch(() => undefined);
                          nav('/');
                        }
                      }),
                  })
                }
              >
                {t('admin_delete')}
              </Button>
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
                      <Button
                        size="dense"
                        disabled={act.busy}
                        onClick={() =>
                          ask({
                            text: t('admin_bar_remove_confirm', { name: u.name }),
                            yes: t('admin_remove'),
                            danger: true,
                            onYes: () => void change('DELETE', `/bar-users/${u.id}`),
                          })
                        }
                      >
                        {t('admin_remove')}
                      </Button>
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
              <Button size="dense" className="self-start" to="/admin?tab=users">
                {t('admin_users')}
              </Button>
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
                      <Button
                        size="dense"
                        disabled={act.busy}
                        onClick={() =>
                          ask({
                            text: t('admin_manager_remove_confirm', { name: u.name }),
                            yes: t('admin_remove'),
                            danger: true,
                            onYes: () => void change('DELETE', `/managers/${u.id}`),
                          })
                        }
                      >
                        {t('admin_remove')}
                      </Button>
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
            zone={loc.tz}
            busy={act.busy}
            onSave={(hours) => save({ hours })}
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
                onSave={(exceptions) => save({ exceptions })}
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
            <SettingsForm key={JSON.stringify(loc.settings)} settings={loc.settings} busy={act.busy} onSave={(s) => save({ settings: s })} />
          </Card>
        </>
      ),
    },
    loc.features.usage && { id: 'usage', label: t('feat_usage'), content: <Usage id={id} /> },
    { id: 'guests', label: t('tab_guests'), content: <LocationUsers id={id} /> },
    { id: 'log', label: t('admin_log'), content: <EventLog id={id} tz={loc.tz} tables={loc.tables.map((x) => ({ id: x.id, name: x.name }))} /> },
  ];
  const tabs: Record<string, Tab> = {};
  for (const x of list) if (x) tabs[x.id] = x;
  const features = (labels: Record<string, string>): Tab => ({
    id: 'features',
    label: t('feat_title'),
    content: <FeaturesCard features={loc.features} tabs={labels} busy={act.busy} onChange={(f) => void save({ features: f })} />,
  });
  return { data: res.data, top, table, tablesEnd, tabs, features };
}

/**
 * A soft-deleted location, for the admins (its page is not found for anyone else): the restore, and
 * the log. `onRestored`: it is back, its page can be shown.
 */
export function DeletedLocation({ id, onRestored }: { id: string; onRestored: () => void }) {
  const t = useT();
  const act = useAction();
  const res = usePoll(() => api<AdminLocationRes>('GET', `/admin/locations/${id}`), [id], 0);
  usePageTitle(res.data?.location.name);
  if (res.error) return <PageError error={res.error} why={t('nf_location')} />;
  if (!res.data) return <Loading />;
  const { location: loc, deletedAt } = res.data;
  if (!deletedAt) return <PageError error="err_not_found" why={t('nf_location')} />;
  return (
    <div className="stack">
      <h1>
        {loc.name} <span className="badge badge-locked">{t('admin_deleted')}</span>
      </h1>
      <div className="alert alert-warn">{t('admin_deleted_text', { time: fmtDateTime(t, deletedAt, HERE) })}</div>
      <ErrorBox error={act.error} />
      <div className="row">
        <Button
          kind="primary"
          disabled={act.busy}
          onClick={() => act.run(() => api('POST', `/admin/locations/${id}/restore`)).then((r) => r && onRestored())}
        >
          {t('admin_restore')}
        </Button>
        <BackLink to="/admin?tab=locations" />
      </div>
      <EventLog id={id} tz={loc.tz} tables={loc.tables.map((x) => ({ id: x.id, name: x.name }))} />
    </div>
  );
}
