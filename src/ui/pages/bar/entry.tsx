// A player's QR code opened with the phone's camera: to the bar, on the location's page.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../../../api';
import { useT } from '../../../i18n';
import { Card, Loading } from '../../components';
import { PageError } from '../../components/NotFound';
import { useMe, usePageTitle } from '../../lib/hooks';
import { barTab } from '../../lib/where';

/**
 * A player's booking-request QR code opened with a phone's own camera. For the location's bar
 * staff it opens the approval on the bar's tab; anyone else is told that the bar scans it. What else went
 * wrong (the code is used up, no network) is said as it is.
 */
export function ConfirmLinkPage() {
  const t = useT();
  usePageTitle(t('confirm_link_title'));
  const me = useMe();
  const { token = '' } = useParams();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    api<{ locationId: string }>('GET', `/confirm/${encodeURIComponent(token)}`)
      .then((r) => nav(`${barTab(r.locationId)}&confirm=${encodeURIComponent(token)}`, { replace: true }))
      .catch((e) => setError(e instanceof ApiError ? e.key : 'err_network'));
  }, [token, nav]);
  if (!error) return <Loading />;
  if (error !== 'err_forbidden' && error !== 'err_login_required') return <PageError error={error} />;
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
