// The events of every location: ahead, one's own, past, and a new one for the admins.
import { Suspense } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { staffPages } from '../../../app/lazyPages';
import { useT } from '../../../i18n';
import { Loading } from '../../components';
import { useMe, usePageTitle } from '../../lib/hooks';
import { EventList } from './lists';

// Downloaded by the admins only.
const { AdminEvents } = staffPages(() => import('../admin'));

export function EventsPage() {
  const t = useT();
  const me = useMe();
  usePageTitle(t('ev_title'));
  return (
    <div className="stack">
      <h1>{t('ev_title')}</h1>
      {me?.user?.role === 'admin' ? (
        <Suspense fallback={<Loading />}>
          <AdminEvents />
        </Suspense>
      ) : (
        <EventList />
      )}
    </div>
  );
}

/** One's own events' page before: a part of the events now (old links). */
export function OldMineLink() {
  const me = useMe();
  if (!me) return <Loading />;
  return <Navigate to={me.user ? '/events?ev=mine' : `/login?next=${encodeURIComponent('/my-events')}`} replace />;
}

/** The past events' own page before: now a part of the lists (old links). */
export function OldArchiveLink() {
  const [params] = useSearchParams();
  const l = params.get('l');
  return <Navigate to={l ? `/l/${encodeURIComponent(l)}?tab=events&ev=past` : '/events?ev=past'} replace />;
}
