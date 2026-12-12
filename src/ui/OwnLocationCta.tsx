import { Link } from 'react-router-dom';
import { useT } from '../i18n';
import { Card } from './components';
import { useMe } from './hooks';

/** PLAN.md 13.: a user who has no own location yet may make one. */
export function OwnLocationCta() {
  const t = useT();
  const me = useMe();
  if (!me?.canCreateLocation) return null;
  return (
    <Card>
      <h3>{t('own_create')}</h3>
      <p className="muted small">{t('own_create_text')}</p>
      <Link className="btn self-start" to="/new-location">
        + {t('own_create')}
      </Link>
    </Card>
  );
}
