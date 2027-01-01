// Making one's own location: its maker is its local admin at once.
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { AdminLocationRes } from '../../../../shared/api';
import { OWN_MAX_TABLES } from '../../../../shared/types';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { Button, BackLink, Card, ErrorBox } from '../../components';
import { deviceZone } from '../../lib/format';
import { useAction, useMe, usePageTitle } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { type CountBySport, SportCountsField, sportRows } from './tables';

/** A user's own location: name, address, tables; they are its local admin at once. */
export function NewOwnLocationPage() {
  const t = useT();
  usePageTitle(t('own_create'));
  const me = useMe();
  const nav = useNavigate();
  const act = useAction();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [sports, setSports] = useState<CountBySport>({ foosball: 1 });
  if (me && !me.user) return <Navigate to="/login?next=/new-location" replace />;
  if (me?.ownLocationId) return <Navigate to={`/l/${locKey(me.ownLocationId)}?tab=details`} replace />;
  return (
    <div className="stack narrow">
      <BackLink to="/" />
      <h1>{t('own_create')}</h1>
      <p className="muted">{t('own_create_text')}</p>
      {me?.user && !me.user.verified && <p className="alert alert-warn">{t('err_not_verified')}</p>}
      <Card>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act
              .run(() => api<AdminLocationRes>('POST', '/locations', { name, address, tz: deviceZone(), sports: sportRows(sports) }))
              .then(async (r) => {
                if (!r) return;
                await refreshMe().catch(() => undefined);
                nav(`/l/${locKey(r.location.id)}?tab=details`);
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
          <Button kind="primary" disabled={act.busy || !me?.canCreateLocation || !sportRows(sports).length}>
            {t('own_submit')}
          </Button>
        </form>
      </Card>
    </div>
  );
}
