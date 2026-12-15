// A local admin's pages: their locations, and making their own one.
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { AdminLocationRes, LocationSummary } from '../../../../shared/api';
import { OWN_MAX_TABLES } from '../../../../shared/types';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { OwnLocationCta } from '../../components/OwnLocationCta';
import { BackLink, BarStatus, Card, ErrorBox, fromHere, HiddenTag, Loading, SportCounts } from '../../components';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { type CountBySport, SportCountsField, sportRows } from './tables';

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

/** A user's own location: name, address, tables; they are its local admin at once. */
export function NewOwnLocationPage() {
  const t = useT();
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
          <button className="btn btn-primary" disabled={act.busy || !me?.canCreateLocation || !sportRows(sports).length}>
            {t('own_submit')}
          </button>
        </form>
      </Card>
      <BackLink to="/" />
    </div>
  );
}
