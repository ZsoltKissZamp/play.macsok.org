// Setup and oversight: locations, tables and their QR stickers, admins, the bar key, the log.
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import type { AdminLocationRes, AdminUserView, EventView, LocationSummary } from '../../../shared/api';
import type { Settings } from '../../../shared/types';
import { api } from '../../api';
import { useT, type Key } from '../../i18n';
import { Card, ErrorBox, Loading, Qr, StateBadge, tableLink } from '../components';
import { fmtDateTime, lockKey } from '../format';
import { useAction, useMe, usePoll } from '../hooks';

export function AdminHomePage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [], 0);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const act = useAction();
  const user = me?.user;
  if (!user) return <Navigate to="/login?next=/admin" replace />;
  const mine = locs.data?.filter((l) => user.superadmin || user.adminOf.includes(l.id));
  return (
    <div className="stack">
      <div className="row between">
        <h1>{t('admin_title')}</h1>
        {user.superadmin && (
          <Link className="btn btn-sm" to="/admin/users">
            {t('admin_users')}
          </Link>
        )}
      </div>
      <h2>{t('admin_locations')}</h2>
      {!mine ? (
        <Loading />
      ) : (
        <div className="grid">
          {mine.map((l) => (
            <Link key={l.id} to={`/admin/l/${l.id}`} className="card card-link">
              <h3>{l.name}</h3>
              <p className="muted small">{l.address}</p>
            </Link>
          ))}
        </div>
      )}
      {user.superadmin && (
        <Card>
          <h3>{t('admin_new_location')}</h3>
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              void act
                .run(() => api<AdminLocationRes>('POST', '/admin/locations', { name, address }))
                .then((r) => r && nav(`/admin/l/${r.location.id}`));
            }}
          >
            <label>
              {t('admin_name')}
              <input value={name} required minLength={2} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              {t('admin_address')}
              <input value={address} onChange={(e) => setAddress(e.target.value)} />
            </label>
            <button className="btn btn-primary" disabled={act.busy}>
              {t('admin_create')}
            </button>
          </form>
          <ErrorBox error={act.error} />
        </Card>
      )}
    </div>
  );
}

const SETTING_KEYS: Array<keyof Settings> = ['extendWindowMin', 'maxTotalMin', 'offerMin', 'queueTtlMin', 'ballGraceMin', 'pickupMin'];

export function AdminLocationPage() {
  const t = useT();
  const { id = '' } = useParams();
  const res = usePoll(() => api<AdminLocationRes>('GET', `/admin/locations/${id}`), [id], 0);
  const act = useAction();
  const [newTable, setNewTable] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [barLink, setBarLink] = useState<string | null>(null);
  if (res.error) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const { location: loc, admins, hasBarKey } = res.data;
  const change = (method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
    act.run(() => api<AdminLocationRes>(method, `/admin/locations/${id}${path}`, body)).then((r) => r && res.set(r));

  return (
    <div className="stack">
      <div className="row between">
        <h1>{loc.name}</h1>
        <div className="row">
          <Link className="btn btn-sm" to={`/bar/${id}`}>
            {t('nav_bar')}
          </Link>
          <Link className="btn btn-sm" to={`/admin/l/${id}/qr`}>
            {t('admin_qr_sheet')}
          </Link>
        </div>
      </div>
      <ErrorBox error={act.error} />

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

      <Card>
        <h2>{t('admin_tables')}</h2>
        <ul className="list">
          {loc.tables.map((tb) => (
            <li key={tb.id} className="row between">
              <span>
                <b>{tb.name}</b> {tb.active ? <StateBadge state={tb.state} /> : <span className="badge">{t('admin_inactive')}</span>}
                {tb.lockReason && <span className="muted small"> {t(lockKey(tb.lockReason))}</span>}
              </span>
              <span className="row">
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
            </li>
          ))}
        </ul>
        <form
          className="form-row"
          onSubmit={(e) => {
            e.preventDefault();
            void change('POST', '/tables', { name: newTable }).then(() => setNewTable(''));
          }}
        >
          <label>
            {t('admin_table_name')}
            <input value={newTable} required onChange={(e) => setNewTable(e.target.value)} placeholder={`#${loc.tables.length + 1}`} />
          </label>
          <button className="btn btn-primary" disabled={act.busy}>
            {t('admin_add_table')}
          </button>
        </form>
      </Card>

      <Card>
        <h2>{t('admin_bar_key')}</h2>
        <p className="muted">{hasBarKey ? t('admin_bar_key_set') : t('admin_bar_key_none')}</p>
        {barLink && (
          <div className="stack center">
            <p>{t('admin_bar_key_show')}</p>
            <Qr value={barLink} size={180} />
            <code className="break">{barLink}</code>
            <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(barLink)}>
              {t('copy')}
            </button>
          </div>
        )}
        <button
          className="btn"
          disabled={act.busy}
          onClick={() =>
            act
              .run(() => api<{ key: string; link: string }>('POST', `/admin/locations/${id}/bar-key`))
              .then((r) => r && (setBarLink(r.link), res.reload()))
          }
        >
          {t('admin_bar_key_new')}
        </button>
      </Card>

      <Card>
        <h2>{t('admin_settings')}</h2>
        <SettingsForm key={JSON.stringify(loc.settings)} settings={loc.settings} busy={act.busy} onSave={(s) => change('PATCH', '', { settings: s })} />
      </Card>

      <Card>
        <h2>{t('admin_admins')}</h2>
        <ul className="list">
          {admins.map((a) => (
            <li key={a.id} className="row between">
              <span>
                {a.name} <span className="muted small">{a.email}</span>
              </span>
              <button className="btn btn-sm btn-ghost" onClick={() => change('DELETE', `/admins/${a.id}`)}>
                {t('admin_remove')}
              </button>
            </li>
          ))}
        </ul>
        <form
          className="form-row"
          onSubmit={(e) => {
            e.preventDefault();
            void change('POST', '/admins', { email: adminEmail }).then(() => setAdminEmail(''));
          }}
        >
          <label>
            {t('admin_add_admin')}
            <input type="email" value={adminEmail} required onChange={(e) => setAdminEmail(e.target.value)} />
          </label>
          <button className="btn" disabled={act.busy}>
            {t('admin_add')}
          </button>
        </form>
      </Card>

      <EventLog id={id} tables={loc.tables.map((x) => ({ id: x.id, name: x.name }))} />
    </div>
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
        <input value={name} required minLength={2} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('admin_address')}
        <input value={address} onChange={(e) => setAddress(e.target.value)} />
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
            <input type="number" min={0} value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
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
          <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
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
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          {t('admin_log_to')}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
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
                <b>{t(`ev_${e.kind}` as Key)}</b>
                {typeof e.data?.minutes === 'number' && ` · ${t('min', { n: e.data.minutes })}`}
                {typeof e.data?.note === 'string' && e.data.note && ` · „${e.data.note}”`}
                {typeof e.data?.reason === 'string' && ` · ${e.data.reason}`}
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

/** One sticker per table, ready to print. */
export function QrSheetPage() {
  const t = useT();
  const { id = '' } = useParams();
  const res = usePoll(() => api<AdminLocationRes>('GET', `/admin/locations/${id}`), [id], 0);
  if (res.error) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const loc = res.data.location;
  const tables = loc.tables.filter((x) => x.active && x.qrToken);
  return (
    <div className="stack">
      {tables.length === 0 && <div className="alert alert-warn">{t('admin_qr_none')}</div>}
      <div className="row no-print">
        <Link className="btn btn-sm" to={`/admin/l/${id}`}>
          {t('back')}
        </Link>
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
  const [q, setQ] = useState('');
  const users = usePoll(() => api<AdminUserView[]>('GET', `/admin/users?q=${encodeURIComponent(q)}`), [q], 0);
  const act = useAction();
  return (
    <div className="stack">
      <h1>{t('admin_users')}</h1>
      <input placeholder={t('admin_search')} value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorBox error={users.error ?? act.error} />
      <table className="log">
        <tbody>
          {users.data?.map((u) => (
            <tr key={u.id}>
              <td>
                <b>{u.name}</b>
                <div className="muted small">{u.email}</div>
              </td>
              <td className="small">
                {fmtDateTime(t, u.createdAt)}
                {!u.verified && <div className="muted">{t('admin_unverified')}</div>}
              </td>
              <td>
                {u.banned && (
                  <span className="badge badge-locked">
                    {t('admin_banned')}
                    {u.banNote && `: ${u.banNote}`}
                  </span>
                )}
              </td>
              <td>
                {u.banned ? (
                  <button
                    className="btn btn-sm"
                    disabled={act.busy}
                    onClick={() => act.run(() => api('POST', `/admin/users/${u.id}/ban`, { banned: false })).then(() => users.reload())}
                  >
                    {t('admin_unban')}
                  </button>
                ) : (
                  <button
                    className="btn btn-sm btn-danger"
                    disabled={act.busy}
                    onClick={() => {
                      const note = prompt(t('admin_ban_note'));
                      if (note !== null)
                        void act.run(() => api('POST', `/admin/users/${u.id}/ban`, { banned: true, note })).then(() => users.reload());
                    }}
                  >
                    {t('admin_ban')}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
