// One user: their role, ban, picture, log.
import { useState } from 'react';
import type { AdminUserView, LocationSummary } from '../../../../shared/api';
import { type Role, ROLES } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Avatar, ErrorBox } from '../../components';
import { Dialog } from '../../components/Dialog';
import { useAction } from '../../lib/hooks';
import { Icon } from '../../components/Icon';

/** Changing one user, in a window of its own: role, profile picture, ban. Closes once saved. */
export function UserDialog({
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
  const ask = useAsk();
  const act = useAction();
  const [note, setNote] = useState('');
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
    <Dialog className="modal card user-dialog" label={user.name} onClose={onClose}>
      <div className="user-head">
        <Avatar id={user.avatarId} name={user.name} size={48} />
        <div className="user-id">
          <h2>{user.name}</h2>
          <div className="muted small user-email">{user.email}</div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost user-dialog-close" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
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
            onClick={() =>
              ask({
                text: t('admin_avatar_remove_confirm', { name: user.name }),
                yes: t('admin_avatar_remove'),
                danger: true,
                onYes: () => void save('DELETE', 'avatar'),
              })
            }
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
    </Dialog>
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
  const ask = useAsk();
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
        onClick={() =>
          role === 'admin'
            ? ask({ text: t('admin_make_admin_confirm', { name: user.name }), yes: t('admin_make_admin'), onYes: () => onSave('admin', []) })
            : onSave(role, role === 'bar' ? barOf : [])
        }
      >
        {t('save')}
      </button>
    </div>
  );
}
