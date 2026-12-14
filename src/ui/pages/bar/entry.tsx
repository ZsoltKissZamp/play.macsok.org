// Ways into the bar's screen: the choice of bars, and a player's QR code opened with the phone's camera.
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import type { LocationSummary } from '../../../../shared/api';
import { api, ApiError } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox, fromHere, Loading } from '../../components';
import { useMe, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';

/** A bar user who works several bars picks one. */
export function BarListPage() {
  const t = useT();
  const me = useMe();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [], 0);
  const mine = (locs.data ?? []).filter((l) => me?.barOf.includes(l.id));
  if (mine.length === 1) return <Navigate to={`/bar/${locKey(mine[0].id)}`} replace />;
  return (
    <div className="stack narrow">
      <h1>{t('bar_choose')}</h1>
      {!locs.data ? (
        <Loading />
      ) : mine.length === 0 ? (
        <Card>
          <p>{t('bar_not_staff')}</p>
        </Card>
      ) : (
        mine.map((l) => (
          <Link key={l.id} to={`/bar/${locKey(l.id)}`} state={fromHere('/bar')} className="card card-link">
            <h3>{l.name}</h3>
            <p className="muted small">{l.address}</p>
          </Link>
        ))
      )}
    </div>
  );
}

/**
 * A player's booking-request QR code opened with a phone's own camera. For the location's bar
 * staff it opens the approval screen; anyone else is told that the bar scans it. What else went
 * wrong (the code is used up, no network) is said as it is.
 */
export function ConfirmLinkPage() {
  const t = useT();
  const me = useMe();
  const { token = '' } = useParams();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    api<{ locationId: string }>('GET', `/confirm/${encodeURIComponent(token)}`)
      .then((r) => nav(`/bar/${locKey(r.locationId)}?confirm=${encodeURIComponent(token)}`, { replace: true }))
      .catch((e) => setError(e instanceof ApiError ? e.key : 'err_network'));
  }, [token, nav]);
  if (!error) return <Loading />;
  if (error !== 'err_forbidden' && error !== 'err_login_required') return <ErrorBox error={error} />;
  return (
    <Card className="narrow">
      <h1>{t('confirm_link_title')}</h1>
      <p>{t('confirm_link_text')}</p>
      {!me?.user && (
        <p className="muted small">
          {t('confirm_link_staff')} <Link to={`/login?next=${encodeURIComponent(`/c/${token}`)}`}>{t('auth_login')}</Link>
        </p>
      )}
    </Card>
  );
}
