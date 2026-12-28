// The events page for the admins: a new one at any location, and the deleted ones.
import type { AdminLocationSummary } from '../../../../shared/api';
import { api } from '../../../api';
import { ErrorBox, Loading } from '../../components';
import { usePoll } from '../../lib/hooks';
import { EventList } from '../event';
import { DeletedEvents } from './DeletedEvents';

export function AdminEvents() {
  const locs = usePoll(() => api<AdminLocationSummary[]>('GET', '/admin/locations'), [], 0);
  if (!locs.data) return locs.error ? <ErrorBox error={locs.error} /> : <Loading />;
  return <EventList locations={locs.data.filter((l) => !l.deletedAt)} pastExtra={<DeletedEvents />} />;
}
