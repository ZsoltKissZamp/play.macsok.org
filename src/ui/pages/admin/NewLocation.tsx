// A new location, made by an admin: opened from the locations' list.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AdminLocationRes, AdminUsersRes } from '../../../../shared/api';
import { MAX_NEW_TABLES } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Button, Card, ErrorBox } from '../../components';
import { deviceZone } from '../../lib/format';
import { useAction, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { type CountBySport, SportCountsField, sportRows } from './tables';

export function NewLocation() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return open ? (
    <NewLocationForm onClose={() => setOpen(false)} />
  ) : (
    <Button type="button" kind="primary" className="self-start" onClick={() => setOpen(true)}>
      + {t('admin_new_location')}
    </Button>
  );
}

function NewLocationForm({ onClose }: { onClose: () => void }) {
  const t = useT();
  const nav = useNavigate();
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
  const act = useAction();
  return (
    <Card>
      <h2>{t('admin_new_location')}</h2>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void act
            .run(() => api<AdminLocationRes>('POST', '/admin/locations', { name, address, tz: deviceZone(), barEmail, public: isPublic, sports: sportRows(sports) }))
            .then((r) => r && nav(`/l/${locKey(r.location.id)}?tab=details`));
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
        <div className="row">
          <Button kind="primary" disabled={act.busy}>
            {t('admin_create')}
          </Button>
          <Button type="button" onClick={onClose}>
            {t('cancel')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
