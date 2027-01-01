// The lists of events: on their own page and on a location's (ahead, one's own, past, a new one).
import { type ReactNode, Suspense, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { NowView, PlayEventSummary } from '../../../../shared/api';
import { ARCHIVE_PAGE } from '../../../../shared/types';
import { pages } from '../../../app/lazyPages';
import { api, serverNow } from '../../../api';
import { type Key, type T, useT } from '../../../i18n';
import { Button, Chip, Empty, ErrorBox, Loading, Tag, fromHere } from '../../components';
import { EnterButtons } from '../../components/Enter';
import { fmtTime } from '../../lib/format';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { countLine, evTypeKey, fmtSpan, Podium, statusKey } from './common';
import { Icon } from '../../components/Icon';

// Only an organizer needs it.
const { NewEventForm } = pages(() => import('./EventFormPage'));

type Playing = Extract<NowView, { kind: 'tournament' }>;
const playing = (now: NowView[] = []) => now.filter((x): x is Playing => x.kind === 'tournament');

/** An event; the viewer's tournaments running at it are lines of its card, each a way to the tournament itself. */
function EventCard({ e, showLocation, past = false }: { e: PlayEventSummary; showLocation: boolean; past?: boolean }) {
  const t = useT();
  const me = useMe();
  const { pathname, search } = useLocation();
  const state = fromHere(pathname + search);
  const running = past ? [] : playing(me?.myNow).filter((x) => x.eventId === e.id);
  const tag =
    e.status === 'draft' ? <Tag tone="warn">{t(e.announced ? 'ev_announced' : statusKey(e.status))}</Tag> : e.status === 'cancelled' ? <Tag tone="danger">{t(statusKey(e.status))}</Tag> : null;
  const inside = (
    <>
      <div className="tile-head">
        <p className="tile-kicker">
          {t(evTypeKey(e.type))}
          {showLocation && ` · ${e.locationName}`}
        </p>
        {tag}
      </div>
      <h3>
        {running.length ? (
          <Link className="tile-over" to={`/e/${e.id}`} state={state}>
            {e.name}
          </Link>
        ) : (
          e.name
        )}
      </h3>
      <p className="small">{fmtSpan(t, e.tz, e.startsAt, e.endsAt, e.endOpen)}</p>
      {running.map((x) => (
        <Link key={x.tournamentId} className="tile-now" to={nowPath(x)} state={state}>
          <span>
            <b>{x.name === e.name ? t('nav_my_tournament') : x.name}</b> · {x.match ? matchLine(t, x.match) : t('nav_my_now')}
          </span>
          <Icon name="right" />
        </Link>
      ))}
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
          {e.myInterest && <span className="tile-me tile-me-soft"><Icon name="star" /> {t('ev_interested_me')}</span>}
          {e.my && (
            <span className={e.my === 'registered' ? 'tile-me' : 'tile-me tile-me-soft'}>
              {e.my === 'waitlist' ? t('ev_me_waitlist') : e.my === 'invited' ? t('ev_me_invited') : <><Icon name="check" /> {t('ev_me_in')}</>}
            </span>
          )}
        </div>
      )}
    </>
  );
  // A link cannot be inside another: with one in it the card is not a link itself, only its name's reaches all over it.
  return running.length ? (
    <article className="card card-accent tile">{inside}</article>
  ) : (
    <Link to={`/e/${e.id}`} state={state} className="card card-link tile">
      {inside}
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
        {t('home_no_locations')} <Link to="/admin?tab=locations">{t('admin_locations')}</Link>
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
      <Suspense fallback={<Loading />}>{id && <NewEventForm key={id} locationId={id} />}</Suspense>
    </>
  );
}

const VIEWS = { upcoming: 'ev_upcoming', mine: 'nav_my_events', past: 'ev_past', new: 'ev_new' } as const satisfies Record<string, Key>;
type View = keyof typeof VIEWS;

/**
 * The events everywhere, or of one location, by what one looks for: the ones ahead, one's own (from
 * everywhere only) and the past ones (logged in), and a new one, for the organizers of the location (`manage`) or the admins at any of
 * `locations`. Which one is open is in the address (?ev=), like the tab it is on. `pastExtra`: under the past ones.
 * `intents`: the location has its "who is coming" tab, the way on from an empty list.
 */
export function EventList({
  locationId,
  manage = false,
  locations,
  pastExtra,
  intents = false,
}: {
  locationId?: string;
  manage?: boolean;
  locations?: Array<{ id: string; name: string }>;
  pastExtra?: ReactNode;
  intents?: boolean;
}) {
  const t = useT();
  const me = useMe();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const at = locations ?? (manage && locationId ? [{ id: locationId }] : null);
  const views: View[] = ['upcoming', ...(me?.user && !locationId ? (['mine'] as const) : []), ...(me?.user ? (['past'] as const) : []), ...(at ? (['new'] as const) : [])];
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
            <Chip key={x} on={view === x} onClick={() => go(x)}>
              {x === 'new' && '+ '}
              {t(VIEWS[x])}
            </Chip>
          ))}
        </div>
      )}
      {view === 'upcoming' && <Upcoming locationId={locationId} intents={intents} onNew={at ? () => go('new') : undefined} />}
      {view === 'mine' && <Mine onUpcoming={() => go('upcoming')} />}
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

/** The way on from an empty list: a new event for who can make one; else what else there is to do there, or for a visitor what they would see logged in. */
function Upcoming({ locationId, intents, onNew }: { locationId?: string; intents: boolean; onNew?: () => void }) {
  const t = useT();
  const me = useMe();
  const { state } = useLocation();
  const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
  const list = usePoll(() => api<PlayEventSummary[]>('GET', `/events${q}`), [q, me?.user?.id], 30000);
  // One that runs late stays until it is closed (the server sends it for a day); the others are among the past ones.
  const ahead = list.data?.filter((e) => e.endsAt > serverNow() || e.status === 'published');
  return (
    <>
      <ErrorBox error={list.error} />
      {!ahead && !list.error && <Loading />}
      {ahead?.length === 0 && (
        <Empty title={t('ev_none')} text={t(me && !me.user && !locationId ? 'ev_none_guest' : 'ev_none_text')}>
          {onNew ? (
            <Button type="button" kind="primary" className="self-start" onClick={onNew}>
              + {t('ev_new')}
            </Button>
          ) : locationId ? (
            intents && (
              <Button className="self-start" to="?tab=intents" replace state={state}>
                {t('loc_intent_title')}
              </Button>
            )
          ) : me?.user ? (
            <Link className="link-line self-start" to="/">
              {t('nav_locations')} <Icon name="forward" />
            </Link>
          ) : (
            me && <EnterButtons next="/events" goal={t('ev_title')} />
          )}
        </Empty>
      )}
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
    // oxlint-disable-next-line react/exhaustive-deps -- the first page once; the button asks for the next ones
  }, []);
  return (
    <>
      <ErrorBox error={act.error} params={act.params} />
      {!items && !act.error && <Loading />}
      {items?.length === 0 && <Empty title={t('ev_archive_none')} text={t('ev_archive_none_text')} />}
      <div className="grid">
        {items?.map((e) => (
          <EventCard key={e.id} e={e} showLocation={!locationId} past />
        ))}
      </div>
      {more && items && (
        <Button className="self-start" disabled={act.busy} onClick={() => load(items[items.length - 1].startsAt)}>
          {t('ev_archive_more')}
        </Button>
      )}
    </>
  );
}

export const NOW_KEYS: Record<NowView['kind'], Key> = { booking: 'nav_my_booking', game: 'nav_my_game', tournament: 'nav_my_tournament' };
export const nowPath = (x: NowView) => (x.kind === 'tournament' ? `/e/${x.eventId}/t/${x.tournamentId}` : `/t/${encodeURIComponent(x.qrToken)}`);

const matchLine = (t: T, m: NonNullable<Playing['match']>) => `${m.tableName ? `${m.tableName} · ` : ''}${t('ev_my_match_vs', { name: m.opponent })}`;

/** What has no event's card to be on: a booking, a game; a tournament only where its event is not listed. */
function NowCard({ x }: { x: NowView }) {
  const t = useT();
  const match = x.kind === 'tournament' ? x.match : undefined;
  return (
    <Link to={nowPath(x)} state={fromHere('/events?ev=mine')} className="card card-link card-accent tile">
      <p className="tile-kicker">
        {t(NOW_KEYS[x.kind])} · {x.locationName}
      </p>
      <h3>{x.kind === 'tournament' ? x.name : x.tableName}</h3>
      {x.kind === 'tournament' ? (
        <>
          {x.eventName !== x.name && <p className="small">{x.eventName}</p>}
          {match && <p className="small">{matchLine(t, match)}</p>}
        </>
      ) : (
        <p className="small">{x.pending ? t('home_pending') : t('until', { time: fmtTime(t, x.endsAt, x.tz) })}</p>
      )}
    </Link>
  );
}

/** What the user is playing in now, and their events ahead: the ones a tournament of theirs runs at first. */
function Mine({ onUpcoming }: { onUpcoming: () => void }) {
  const t = useT();
  const me = useMe();
  const list = usePoll(() => api<PlayEventSummary[]>('GET', '/events'), [me?.user?.id], 30000);
  const at = new Set(playing(me?.myNow).map((x) => x.eventId));
  const mine = list.data?.filter((e) => at.has(e.id) || me?.myEvents.includes(e.id)).sort((a, b) => Number(at.has(b.id)) - Number(at.has(a.id)));
  // Until the list is here a tournament waits: it is not to jump from one place to the other.
  const now = me?.myNow.filter((x) => x.kind !== 'tournament' || (mine ? !mine.some((e) => e.id === x.eventId) : !!list.error)) ?? [];
  const others = list.data?.some((e) => e.status === 'published' && e.endsAt > serverNow());
  return (
    <>
      {now.length > 0 && (
        <>
          <h2>{t('nav_my_now')}</h2>
          <div className="grid">
            {now.map((x) => (
              <NowCard key={nowPath(x)} x={x} />
            ))}
          </div>
          <h2>{t('nav_my_events')}</h2>
        </>
      )}
      <ErrorBox error={list.error} />
      {!mine && !list.error && <Loading />}
      {mine?.length === 0 && (
        <Empty title={t('ev_mine_none')} text={t('ev_mine_none_text')}>
          {/* Not from one empty list to another. */}
          {others && (
            <Button type="button" kind="primary" className="self-start" onClick={onUpcoming}>
              {t('ev_see_upcoming')}
            </Button>
          )}
        </Empty>
      )}
      <div className="grid">
        {mine?.map((e) => (
          <EventCard key={e.id} e={e} showLocation />
        ))}
      </div>
    </>
  );
}
