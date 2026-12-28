// The lists of events: on the home, location, bar and admin pages (ahead, past, a new one), and one's own.
import { type ReactNode, useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import type { NowView, PlayEventSummary } from '../../../../shared/api';
import { ARCHIVE_PAGE } from '../../../../shared/types';
import { api, serverNow } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { ErrorBox, fromHere, Loading, Tag } from '../../components';
import { fmtTime } from '../../lib/format';
import { useAction, useMe, usePageTitle, usePoll } from '../../lib/hooks';
import { countLine, evTypeKey, fmtSpan, Podium, statusKey } from './common';
import { NewEventForm } from './EventFormPage';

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
      <p className="small">{fmtSpan(t, e.startsAt, e.endsAt, e.endOpen)}</p>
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

/** The form of a new event: at the only location, or, when there are more, at the one chosen here. */
function NewEvent({ locations }: { locations: Array<{ id: string; name?: string }> }) {
  const t = useT();
  const [chosen, setChosen] = useState('');
  if (!locations.length)
    return (
      <p>
        {t('home_no_locations')} <Link to="/?tab=locations">{t('admin_locations')}</Link>
      </p>
    );
  const id = locations.length === 1 ? locations[0].id : chosen;
  return (
    <>
      {locations.length > 1 && (
        <label className="narrow">
          {t('t_location')}
          <select name="eventLocation" value={chosen} onChange={(e) => setChosen(e.target.value)}>
            <option value="">{t('t_location')}…</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {id && <NewEventForm key={id} locationId={id} />}
    </>
  );
}

const VIEWS = { upcoming: 'ev_upcoming', past: 'ev_past', new: 'ev_new' } as const satisfies Record<string, Key>;
type View = keyof typeof VIEWS;

/**
 * The events everywhere, or of one location, by what one looks for: the ones ahead, the past ones
 * (logged in), and a new one, for the organizers of the location (`manage`) or the admins at any of
 * `locations`. Which one is open is in the address (?ev=), like the tab it is on. `pastExtra`: under the past ones.
 */
export function EventList({ locationId, manage = false, locations, pastExtra }: { locationId?: string; manage?: boolean; locations?: Array<{ id: string; name: string }>; pastExtra?: ReactNode }) {
  const t = useT();
  const me = useMe();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const at = locations ?? (manage && locationId ? [{ id: locationId }] : null);
  const views: View[] = ['upcoming', ...(me?.user ? (['past'] as const) : []), ...(at ? (['new'] as const) : [])];
  const view = views.find((x) => x === params.get('ev')) ?? 'upcoming';
  // Once opened it stays: a half-filled form is still there after a look at the others.
  const [made, setMade] = useState(view === 'new');
  if (view === 'new' && !made) setMade(true);
  const go = (x: View) =>
    setParams(
      (p) => {
        if (x === 'upcoming') p.delete('ev');
        else p.set('ev', x);
        return p;
      },
      { replace: true, state },
    );
  return (
    <>
      {views.length > 1 && (
        <div className="chips" role="group" aria-label={t('ev_title')}>
          {views.map((x) => (
            <button key={x} type="button" className={`chip ${view === x ? 'on' : ''}`} aria-pressed={view === x} onClick={() => go(x)}>
              {x === 'new' && '+ '}
              {t(VIEWS[x])}
            </button>
          ))}
        </div>
      )}
      {view === 'upcoming' && <Upcoming locationId={locationId} />}
      {view === 'past' && (
        <>
          <Past key={locationId ?? ''} locationId={locationId} />
          {pastExtra}
        </>
      )}
      {at && made && (
        <div className="stack" hidden={view !== 'new'}>
          <NewEvent locations={at} />
        </div>
      )}
    </>
  );
}

function Upcoming({ locationId }: { locationId?: string }) {
  const t = useT();
  const me = useMe();
  const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
  const list = usePoll(() => api<PlayEventSummary[]>('GET', `/events${q}`), [q, me?.user?.id], 30000);
  // One that runs late stays until it is closed (the server sends it for a day); the others are among the past ones.
  const ahead = list.data?.filter((e) => e.endsAt > serverNow() || e.status === 'published');
  return (
    <>
      <ErrorBox error={list.error} />
      {!ahead && !list.error && <Loading />}
      {ahead?.length === 0 && <p className="muted">{t('ev_none')}</p>}
      <div className="grid">
        {ahead?.map((e) => (
          <EventCard key={e.id} e={e} showLocation={!locationId} />
        ))}
      </div>
    </>
  );
}

/** Newest first, with the podiums. */
function Past({ locationId }: { locationId?: string }) {
  const t = useT();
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
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <ErrorBox error={act.error} params={act.params} />
      {!items && !act.error && <Loading />}
      {items?.length === 0 && <p className="muted">{t('ev_archive_none')}</p>}
      <div className="grid">
        {items?.map((e) => (
          <EventCard key={e.id} e={e} showLocation={!locationId} past />
        ))}
      </div>
      {more && items && (
        <button className="btn self-start" disabled={act.busy} onClick={() => load(items[items.length - 1].startsAt)}>
          {t('ev_archive_more')}
        </button>
      )}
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
  usePageTitle(t('nav_my_events'));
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

/** The past events' own page before: now a part of the lists (old links). */
export function OldArchiveLink() {
  const [params] = useSearchParams();
  const l = params.get('l');
  return <Navigate to={`${l ? `/l/${encodeURIComponent(l)}` : '/'}?tab=events&ev=past`} replace />;
}
