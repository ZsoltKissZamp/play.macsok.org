// Under the past events on the admins' events page, and on a location's own one: the deleted ones, to restore.
import { useNavigate } from 'react-router-dom';
import type { DeletedEvent } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Button, ErrorBox, fromHere } from '../../components';
import { fmtDateTime, HERE } from '../../lib/format';
import { useAction, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { fmtSpan } from '../event';

export function DeletedEvents({ locationId }: { locationId?: string }) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  const list = usePoll(() => api<DeletedEvent[]>('GET', `/admin/deleted-events${locationId ? `?locationId=${encodeURIComponent(locationId)}` : ''}`), [locationId], 0);
  if (!list.data?.length) return <ErrorBox error={list.error} />;
  return (
    <details>
      <summary className="muted">{t('ev_deleted_n', { n: list.data.length })}</summary>
      <ErrorBox error={act.error} />
      <ul className="list">
        {list.data.map((e) => (
          <li key={e.id}>
            <div>
              <b>{e.name}</b>{' '}
              <span className="muted small">
                {e.locationName} · {fmtSpan(t, e.tz, e.startsAt, e.endsAt)} · {t('admin_deleted')}: {fmtDateTime(t, e.deletedAt, HERE)}
              </span>
            </div>
            <Button
              size="dense"
              disabled={act.busy}
              onClick={() => void act.run(() => api('POST', `/events/${e.id}/restore`)).then((r) => r && nav(`/e/${e.id}`, { state: fromHere(locationId ? `/admin/l/${locKey(locationId)}?tab=events&ev=past` : '/events?ev=past') }))}
            >
              {t('admin_restore')}
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
