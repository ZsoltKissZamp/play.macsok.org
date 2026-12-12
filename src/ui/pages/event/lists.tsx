// The lists of events: on the home, location and bar pages, the archive, and one's own.
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { NowView, PlayEventSummary } from '../../../../shared/api';
import { ARCHIVE_PAGE } from '../../../../shared/types';
import { api } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { BackLink, ErrorBox, fromHere, Loading, Tag } from '../../components';
import { fmtTime } from '../../lib/format';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { locKey, useLocationId } from '../../lib/where';
import { countLine, evTypeKey, fmtSpan, Podium, statusKey } from './common';

const archiveLink = (locationId?: string) => `/events/past${locationId ? `?l=${locKey(locationId)}` : ''}`;

function EventCard({ e, showLocation, past = false }: { e: PlayEventSummary; showLocation: boolean; past?: boolean }) {
  const t = useT();
  const { pathname, search } = useLocation();
  const tag =
    e.status === 'draft' ? <Tag tone="warn">{t(e.announced ? 'ev_announced' : statusKey(e.status))}</Tag> : e.status === 'cancelled' ? <Tag tone="danger">{t(statusKey(e.status))}</Tag> : null;
  return (
    <Link to={`/e/${e.id}`} state={fromHere(pathname + search)} className="card card-link tile">
      <div className="tile-head">
        <p className="tile-kicker">
          {t(evTypeKey(e.type))}
          {showLocation && ` · ${e.locationName}`}
        </p>
        {tag}
      </div>
      <h3>{e.name}</h3>
      <p className="small">{fmtSpan(t, e.startsAt, e.endsAt)}</p>
      {past ? (
        e.results.length > 0 && <div className="tile-foot tile-foot-stack">
          {e.results.map((r, i) => (
            <p key={i} className="small">
              {e.results.length > 1 && <span className="muted">{r.name}: </span>}
              <Podium podium={r.podium} />
            </p>
          ))}
        </div>
      ) : (
        <div className="tile-foot">
          <span className="muted">{e.announced ? t('ev_interested_n', { n: e.interested ?? 0 }) : countLine(t, e)}</span>
          {e.myInterest && <span className="tile-me tile-me-soft">★ {t('ev_interested_me')}</span>}
          {e.my && (
            <span className={e.my === 'registered' ? 'tile-me' : 'tile-me tile-me-soft'}>
              {e.my === 'waitlist' ? t('ev_me_waitlist') : e.my === 'invited' ? t('ev_me_invited') : `✓ ${t('ev_me_in')}`}
            </span>
          )}
        </div>
      )}
    </Link>
  );
}

/** "New event", of the location given or, when there are more, of the one chosen here. */
function NewEvent({ locations }: { locations: Array<{ id: string; name?: string }> }) {
  const t = useT();
  const nav = useNavigate();
  const { pathname, search } = useLocation();
  const [chosen, setChosen] = useState('');
  const path = (id: string) => `/l/${locKey(id)}/events/new`;
  const state = fromHere(pathname + search);
  if (locations.length === 1)
    return (
      <Link className="btn btn-sm btn-primary" to={path(locations[0].id)} state={state}>
        {t('ev_new')}
      </Link>
    );
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        nav(path(chosen), { state });
      }}
    >
      <select name="eventLocation" aria-label={t('t_location')} required value={chosen} onChange={(e) => setChosen(e.target.value)}>
        <option value="">{t('t_location')}…</option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      <button className="btn btn-sm btn-primary" disabled={!chosen}>
        {t('ev_new')}
      </button>
    </form>
  );
}

/**
 * Upcoming events: everywhere, or of one location. With a "new event" button for the organizers of
 * the location (`manage`), or for the admins at any of `locations`.
 */
export function EventList({ locationId, manage = false, locations }: { locationId?: string; manage?: boolean; locations?: Array<{ id: string; name: string }> }) {
  const t = useT();
  const me = useMe();
  const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
  const at = locations ?? (manage && locationId ? [{ id: locationId }] : []);
  const list = usePoll(() => api<PlayEventSummary[]>('GET', `/events${q}`), [q, me?.user?.id], 30000);
  // Past events are for logged-in users.
  const archive = me?.user ? (
    <p className="small">
      <Link to={archiveLink(locationId)}>{t('ev_archive_link')}</Link>
    </p>
  ) : null;
  if (!list.data) return null;
  // On the home page the list is only there when it has something.
  if (!list.data.length && !at.length && !locationId) return archive;
  return (
    <>
      <div className="row between">
        <h2>{t('ev_title')}</h2>
        {at.length > 0 && <NewEvent locations={at} />}
      </div>
      <ErrorBox error={list.error} />
      {list.data.length === 0 && <p className="muted">{t('ev_none')}</p>}
      <div className="grid">
        {list.data.map((e) => (
          <EventCard key={e.id} e={e} showLocation={!locationId} />
        ))}
      </div>
      {archive}
    </>
  );
}

export const NOW_KEYS: Record<NowView['kind'], Key> = { booking: 'nav_my_booking', game: 'nav_my_game', tournament: 'nav_my_tournament' };
export const nowPath = (x: NowView) => (x.kind === 'tournament' ? `/e/${x.eventId}/t/${x.tournamentId}` : `/t/${encodeURIComponent(x.qrToken)}`);

function NowCard({ x }: { x: NowView }) {
  const t = useT();
  const match = x.kind === 'tournament' ? x.match : undefined;
  return (
    <Link to={nowPath(x)} state={fromHere('/my-events')} className="card card-link card-accent tile">
      <p className="tile-kicker">
        {t(NOW_KEYS[x.kind])} · {x.locationName}
      </p>
      <h3>{x.kind === 'tournament' ? x.name : x.tableName}</h3>
      {x.kind === 'tournament' ? (
        <>
          {x.eventName !== x.name && <p className="small">{x.eventName}</p>}
          {match && (
            <p className="small">
              {match.tableName && <b>{match.tableName} · </b>}
              {t('ev_my_match_vs', { name: match.opponent })}
            </p>
          )}
        </>
      ) : (
        <p className="small">{x.pending ? t('home_pending') : t('until', { time: fmtTime(t, x.endsAt) })}</p>
      )}
    </Link>
  );
}

/** What the user is playing in now, and their events ahead, when there are more (the header's first button). */
export function MyEventsPage() {
  const t = useT();
  const me = useMe();
  const list = usePoll(() => api<PlayEventSummary[]>('GET', '/events'), [me?.user?.id], 30000);
  if (!me) return <Loading />;
  if (!me.user) return <Navigate to={`/login?next=${encodeURIComponent('/my-events')}`} replace />;
  const mine = list.data?.filter((e) => me.myEvents.includes(e.id));
  return (
    <div className="stack">
      {me.myNow.length > 0 && (
        <>
          <h1>{t('nav_my_now')}</h1>
          <div className="grid">
            {me.myNow.map((x) => (
              <NowCard key={nowPath(x)} x={x} />
            ))}
          </div>
        </>
      )}
      {me.myNow.length ? <h2>{t('nav_my_events')}</h2> : <h1>{t('nav_my_events')}</h1>}
      <ErrorBox error={list.error} />
      {!mine && !list.error && <Loading />}
      {mine?.length === 0 && <p className="muted">{t('ev_none')}</p>}
      <div className="grid">
        {mine?.map((e) => (
          <EventCard key={e.id} e={e} showLocation />
        ))}
      </div>
    </div>
  );
}

/** Past events, newest first, with the podiums: everywhere, or of one location (?l=). */
export function EventArchivePage() {
  const t = useT();
  const me = useMe();
  const [params] = useSearchParams();
  const locationId = useLocationId(params.get('l') ?? '');
  const [items, setItems] = useState<PlayEventSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const act = useAction();
  const load = (before?: number) =>
    act.run(async () => {
      const q = new URLSearchParams({ past: '1' });
      if (locationId) q.set('locationId', locationId);
      if (before) q.set('before', String(before));
      const r = await api<PlayEventSummary[]>('GET', `/events?${q}`);
      setItems((x) => (before && x ? [...x, ...r] : r));
      setMore(r.length >= ARCHIVE_PAGE);
    });
  useEffect(() => {
    if (me?.user && locationId !== null) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationId, me?.user?.id]);
  const here = archiveLink(locationId ?? undefined);
  if (!me) return <Loading />;
  if (!me.user) return <Navigate to={`/login?next=${encodeURIComponent(here)}`} replace />;
  const back = locationId ? `/l/${locKey(locationId)}` : '/';
  return (
    <div className="stack">
      <BackLink to={back} />
      <h1>
        {t('ev_archive')}
        {locationId && items?.[0] && <span className="muted"> · {items[0].locationName}</span>}
      </h1>
      <ErrorBox error={act.error} params={act.params} />
      {!items && !act.error && <Loading />}
      {items?.length === 0 && <p className="muted">{t('ev_archive_none')}</p>}
      <div className="grid">
        {items?.map((e) => (
          <EventCard key={e.id} e={e} showLocation={!locationId} past />
        ))}
      </div>
      {more && items && (
        <button className="btn" disabled={act.busy} onClick={() => load(items[items.length - 1].startsAt)}>
          {t('ev_archive_more')}
        </button>
      )}
    </div>
  );
}
