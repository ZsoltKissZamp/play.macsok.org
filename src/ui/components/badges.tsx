// The states of tables and locations, as badges.
import type { TableState } from '../../../shared/api';
import { useT } from '../../i18n';
import { stateKey } from '../lib/format';
import { Tag } from './basics';
import { Icon } from './Icon';

export function StateBadge({ state }: { state: TableState }) {
  const t = useT();
  return <span className={`badge badge-${state}`}>{t(stateKey(state))}</span>;
}

/** Marks a location only admins and its bar see. */
export function HiddenBadge({ isPublic }: { isPublic: boolean }) {
  const t = useT();
  return isPublic ? null : <span className="badge badge-locked">{t('loc_not_public')}</span>;
}

/** A hidden (non-public) location's tag, for the cards. */
export function HiddenTag({ isPublic }: { isPublic: boolean }) {
  const t = useT();
  return isPublic ? null : <Tag><Icon name="lock" /> {t('loc_not_public')}</Tag>;
}

/** A user's own location an admin has not approved yet (PLAN.md 13.). */
export function UnofficialTag({ official }: { official: boolean }) {
  const t = useT();
  return official ? null : <Tag tone="warn">{t('off_badge')}</Tag>;
}

/** A location's bar: open with free tables (green dot), or closed (grey dot). */
export function BarStatus({ open, free, total }: { open: boolean; free: number; total: number }) {
  const t = useT();
  return open ? (
    <span className="status status-open">{t('home_free_tables', { free, total })}</span>
  ) : (
    <span className="status status-closed">{t('state_closed')}</span>
  );
}
