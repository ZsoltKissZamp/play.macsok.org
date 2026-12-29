import { Link } from 'react-router-dom';
import { useT } from '../../i18n';
import { useMe } from '../lib/hooks';
import { Icon } from './Icon';

/** PLAN.md 13.: a user who has no own location yet may make one (what it is good for: on its page). */
export function OwnLocationCta() {
  const t = useT();
  const me = useMe();
  if (!me?.canCreateLocation) return null;
  return (
    <Link className="link-line self-start" to="/new-location">
      {t('own_create')} <Icon name="forward" />
    </Link>
  );
}
