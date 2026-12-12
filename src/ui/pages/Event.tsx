// Events (tournaments, club nights…): the event page its QR code opens, the poster with that
// code, the organizer's form, and the lists on the home, location and bar pages.
import { locKey, useLocId, useLocationId } from '../where';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { BarRes, CupView, NowView, Placing, PlayEventRes, PlayEventSummary, PlayEventView } from '../../../shared/api';
import { checkEventForm, EVENT_CAPACITY, eventMaxMs, isMultiDay, type EventField } from '../../../shared/eventForm';
import {
  ARCHIVE_PAGE,
  EVENT_MODES,
  EVENT_TYPES,
  TEAM_FORMS,
  type EventAccess,
  type EventMode,
  type EventStatus,
  type EventType,
  type TeamForm,
} from '../../../shared/types';
import { api, noteServerTime, getMe, refreshMe } from '../../api';
import { useT, type Key, type T } from '../../i18n';
import { BackLink, fromHere, Card, ErrorBox, Loading, Qr, Tag, UnofficialTag } from '../components';
import { fmtDateTime, fmtTime } from '../format';
import { useAction, useMe, useNow, usePoll } from '../hooks';
import { PlayQueue } from '../PlayQueue';
import { Tabs } from '../Tabs';
import { modeLabel } from '../tournament';

/** The link in an event's QR code; with the invitation's secret, its invitation link. */
export const eventLink = (id: string, invite?: string) =>
  `${location.origin}/?e=${encodeURIComponent(id)}${invite ? `&i=${encodeURIComponent(invite)}` : ''}`;

export const evTypeKey = (x: EventType) => `ev_type_${x}` as Key;
const teamKey = (x: TeamForm) => `ev_team_${x}` as Key;
const modeKey = (x: EventMode) => `ev_mode_${x}` as Key;
const statusKey = (x: EventStatus) => `ev_status_${x}` as Key;

/** 12 Dec 19:00–23:00 (the end with its date when it is another day). */
export function fmtSpan(t: T, from: number, to: number) {
  const sameDay = new Date(from).toDateString() === new Date(to).toDateString();
  return `${fmtDateTime(t, from)}–${sameDay ? fmtTime(t, to) : fmtDateTime(t, to)}`;
}

function StatusBadge({ status, announced = false }: { status: EventStatus; announced?: boolean }) {
  const t = useT();
  if (status === 'published') return null;
  if (status === 'draft' && announced) return <span className="badge badge-pending">{t('ev_announced')}</span>;
  const cls = status === 'cancelled' ? 'badge-locked' : status === 'draft' ? 'badge-pending' : 'badge-closed';
  return <span className={`badge ${cls}`}>{t(statusKey(status))}</span>;
}

function countLine(t: T, e: { registered: number; waitlist: number; capacity: number | null }) {
  const n = e.capacity === null ? t('ev_count', { n: e.registered }) : t('ev_count_of', { n: e.registered, max: e.capacity });
  return e.waitlist ? `${n} · ${t('ev_waitlist_n', { n: e.waitlist })}` : n;
}

// ------------------------------------------------------------------ lists

/** Places 1–3 of a finished tournament, in one line. */
export function Podium({ podium }: { podium: Placing[] }) {
  if (!podium.length) return null;
  return (
    <span className="podium">
      {podium.map((p, i) => (
        <span key={i}>
          <span className={`medal medal-${p.place}`}>{p.place}</span> {p.name}
        </span>
      ))}
    </span>
  );
}

/** A past event opened without logging in: its results are for members. */
export function PastLogin({ next }: { next: string }) {
  const t = useT();
  return (
    <Card className="narrow">
      <p>{t('ev_past_login')}</p>
      <Link className="btn btn-primary" to={`/login?next=${encodeURIComponent(next)}`}>
        {t('auth_login')}
      </Link>
    </Card>
  );
}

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

/** Upcoming events: everywhere, or of one location (with a "new event" button for its organizers). */
export function EventList({ locationId, manage = false }: { locationId?: string; manage?: boolean }) {
  const t = useT();
  const me = useMe();
  const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : '';
  const list = usePoll(() => api<PlayEventSummary[]>('GET', `/events${q}`), [q, me?.user?.id], 30000);
  // Past events are for logged-in users.
  const archive = me?.user ? (
    <p className="small">
      <Link to={archiveLink(locationId)}>{t('ev_archive_link')}</Link>
    </p>
  ) : null;
  if (!list.data) return null;
  if (!list.data.length && !manage) return archive;
  return (
    <>
      <div className="row between">
        <h2>{t('ev_title')}</h2>
        {manage && locationId && (
          <Link className="btn btn-sm btn-primary" to={`/l/${locKey(locationId)}/events/new`}>
            {t('ev_new')}
          </Link>
        )}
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

/** The viewer's match at the event now, with the way to it. */
function MyMatch({ ev }: { ev: PlayEventView }) {
  const t = useT();
  if (!ev.myMatch) return null;
  return (
  <Card className="card-accent">
    <p className="muted small">
      {t('tn_my_match')} · {ev.myMatch.tournamentName}
    </p>
    <h2>{ev.myMatch.tableName ? t('tn_my_match_table', { table: ev.myMatch.tableName }) : t('tn_my_match_wait')}</h2>
    <p>{t('ev_my_match_vs', { name: ev.myMatch.opponent })}</p>
    <Link className="btn btn-primary btn-big" to={`/e/${ev.id}/t/${ev.myMatch.tournamentId}`}>
      {t('ev_my_match_open')}
    </Link>
  </Card>
  );
}

function TournamentList({ ev, canStart }: { ev: PlayEventView; canStart: boolean }) {
  const t = useT();
  if (!ev.tournaments.length && !canStart) return null;
  return (
    <Card>
    <div className="row between">
      <h2>{t('ev_tournaments')}</h2>
      {canStart && (
        <Link className="btn btn-sm btn-primary" to={`/e/${ev.id}/tournament/new`}>
          {t('ev_tournament_new')}
        </Link>
      )}
    </div>
    {ev.tournaments.length === 0 && <p className="muted small">{t('ev_tournament_none')}</p>}
    <ul className="list">
      {ev.tournaments.map((x) => (
        <li key={x.id} className="row between">
          <Link to={`/e/${ev.id}/t/${x.id}`}>
            <b>{x.name}</b>
          </Link>
          <span className="muted small">
            {modeLabel(t, x.mode)} · {x.status === 'finished' ? t('tn_finished') : t('tn_round_n', { n: x.round })}
          </span>
          {x.podium.length > 0 && (
            <span className="small full">
              <Podium podium={x.podium} />
            </span>
          )}
        </li>
      ))}
    </ul>
  </Card>
  );
}

/** The tournaments of a booking (PLAN.md 19.): no sign-up, no organizer's tools, the booker runs them. */
function CupPage({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const cup = ev.cup!;
  const table = `/t/${encodeURIComponent(cup.qrToken)}`;
  return (
    <div className="stack narrow">
      <BackLink to={table} />
      <div>
        <p className="muted small">
          <Link to={`/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link>
        </p>
        <h1>{t('cup_title', { table: cup.tableName })}</h1>
        {cup.active && <p className="muted">{t('cup_until', { time: fmtTime(t, cup.until!) })}</p>}
      </div>
      <CupOver cup={cup} running={ev.tournaments.some((x) => x.status === 'running')} />
      <MyMatch ev={ev} />
      {ev.queue && <PlayQueue eventId={ev.id} q={ev.queue} canManage={ev.canManage} onChange={onChange} />}
      <TournamentList ev={ev} canStart={ev.canManage && cup.active} />
      <Card>
        <h2>{t('gm_players')}</h2>
        <p>{(ev.participants ?? []).map((p) => p.name).join(', ')}</p>
        {ev.canManage && cup.active && (
          <p className="muted small">
            {t('cup_players_hint')} <Link to={table}>{t('home_open_table')}</Link>
          </p>
        )}
      </Card>
    </div>
  );
}

/** The booking is over, its tournament is not: the table may be someone else's by now. */
export function CupOver({ cup, running }: { cup: CupView; running: boolean }) {
  const t = useT();
  return cup.active || !running ? null : <div className="alert alert-warn">{t('cup_over', { table: cup.tableName })}</div>;
}

// ------------------------------------------------------------------ the event page

export function EventPage() {
  const t = useT();
  const { id = '' } = useParams();
  const me = useMe();
  const now = useNow(15000);
  const [params] = useSearchParams();
  const invite = params.get('i') ?? undefined;
  const res = usePoll(
    async () => {
      const r = await api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}${invite ? `?i=${encodeURIComponent(invite)}` : ''}`);
      noteServerTime(r.serverNow);
      return r;
    },
    [id, invite, me?.user?.id],
    15000,
  );
  const act = useAction();
  const path = `/e/${encodeURIComponent(id)}${invite ? `?i=${encodeURIComponent(invite)}` : ''}`;
  const send = (method: 'POST' | 'PATCH' | 'DELETE', sub: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<PlayEventRes>(method, `/events/${encodeURIComponent(id)}${sub}`, body);
      res.set(r);
      return r;
    });

  // Signed up, left, published, called off…: the header's "My event" button follows at once.
  const loaded = res.data?.event;
  const takesPart = loaded && !loaded.cup && loaded.status === 'published' && now < loaded.endsAt && (loaded.me?.status === 'registered' || loaded.me?.status === 'waitlist');
  const userId = me?.user?.id;
  useEffect(() => {
    if (takesPart !== undefined && userId && takesPart !== getMe()?.myEvents.includes(loaded!.id)) refreshMe().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [takesPart, loaded?.id, userId]);
  // A tournament started or ended: the button leads there, or no more.
  const runningIds = loaded?.tournaments.filter((x) => x.status === 'running').map((x) => x.id).join();
  useEffect(() => {
    if (runningIds !== undefined && userId) refreshMe().catch(() => undefined);
  }, [runningIds, userId]);

  if (res.error === 'err_not_found') return <div className="alert alert-danger">{t('ev_not_found')}</div>;
  if (res.error === 'err_login_required' && !res.data) return <PastLogin next={path} />;
  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const ev = res.data.event;
  if (ev.cup) return <CupPage ev={ev} onChange={res.set} />;
  const user = me?.user;
  const canStart = ev.canManage && (ev.status === 'published' || ev.status === 'finished');
  const hasPeople = !!ev.participants?.length || !!ev.gone?.length;

  return (
    <div className={ev.canManage ? 'stack ev-page' : 'stack narrow'}>
      <BackLink to={`/l/${locKey(ev.locationId)}`} />
      <div>
        <p className="muted small">
          {t(evTypeKey(ev.type))} · <Link to={`/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link> <UnofficialTag official={ev.locationOfficial} />
        </p>
        <h1>
          {ev.name} <StatusBadge status={ev.status} announced={ev.announced} />
        </h1>
        <p>
          <b>{fmtSpan(t, ev.startsAt, ev.endsAt)}</b>
          {ev.locationAddress && <span className="muted"> · {ev.locationAddress}</span>}
        </p>
      </div>
      {ev.status === 'cancelled' && <div className="alert alert-danger">{t('ev_cancelled_text')}</div>}
      {ev.status === 'published' && now >= ev.endsAt && <div className="alert alert-warn">{t('ev_over')}</div>}

      <ErrorBox error={act.error} params={act.params} />
      <MyMatch ev={ev} />

      <Tabs
        key={ev.id}
        // What matters now: the matches while they are played, the publishing of a draft.
        first={ev.queue ? 'play' : ev.canManage && ev.status === 'draft' ? 'manage' : 'info'}
        tabs={[
          {
            id: 'info',
            label: t('admin_details'),
            content: (
              <>
                <Card>
                  {ev.description && <p className="pre">{ev.description}</p>}
                  <dl className="facts">
                    {ev.prizes && (
                      <>
                        <dt>{t('ev_prizes')}</dt>
                        <dd className="pre">{ev.prizes}</dd>
                      </>
                    )}
                    {ev.fee && (
                      <>
                        <dt>{t('ev_fee')}</dt>
                        <dd>{ev.fee}</dd>
                      </>
                    )}
                    <dt>{t('ev_team_form')}</dt>
                    <dd>{t(teamKey(ev.teamForm))}</dd>
                    {ev.mode && (
                      <>
                        <dt>{t('ev_mode')}</dt>
                        <dd>{t(modeKey(ev.mode))}</dd>
                      </>
                    )}
                    {ev.tables.length > 0 && (
                      <>
                        <dt>{t('ev_tables')}</dt>
                        <dd>{ev.tables.map((x) => x.name).join(', ')}</dd>
                      </>
                    )}
                    <dt>{t('ev_players')}</dt>
                    <dd>{countLine(t, ev)}</dd>
                    {ev.status === 'published' && (
                      <>
                        <dt>{t('ev_reg_until')}</dt>
                        <dd>{fmtDateTime(t, ev.registrationEndsAt)}</dd>
                      </>
                    )}
                  </dl>
                </Card>

                {ev.status === 'published' && (
                  <Signup ev={ev} now={now} loginPath={path} busy={act.busy} onSend={send} loggedIn={!!user} invite={invite} />
                )}
                {ev.announced && <Interest ev={ev} loginPath={path} loggedIn={!!user} busy={act.busy} onSend={send} />}
                {!user && ev.registered + ev.waitlist > 0 && <p className="muted small">{t('ev_names_login')}</p>}

                {ev.access === 'open' && (ev.status !== 'draft' || ev.announced) && ev.status !== 'cancelled' && (
                  <Card className="center">
                    <Qr value={eventLink(ev.id)} size={180} />
                    <p className="muted small">{t('ev_qr_text')}</p>
                    <div className="row center">
                      <Link className="btn btn-sm" to={`${path}/poster`}>
                        {t('ev_poster')}
                      </Link>
                    </div>
                  </Card>
                )}
              </>
            ),
          },
          (ev.tournaments.length > 0 || canStart) && {
            id: 'play',
            label: t('ev_tournaments'),
            content: (
              <>
                {ev.queue && <PlayQueue eventId={ev.id} q={ev.queue} canManage={ev.canManage} onChange={res.set} />}
                <TournamentList ev={ev} canStart={canStart} />
              </>
            ),
          },
          (hasPeople || (ev.canManage && ev.status === 'published')) && {
            id: 'people',
            label: t('ev_participants'),
            content: (
              <div className={ev.canManage && ev.status === 'published' && hasPeople ? 'ev-cols ev-cols-2' : 'ev-cols'}>
                {hasPeople && (
                  <div className="stack ev-main">
                    {ev.participants && ev.participants.length > 0 && (
                      <Card>
                        <div className="row between">
                          <h2>{t('ev_participants')}</h2>
                          {(ev.checkInOpen || ev.checkedIn > 0) && (
                            <span className="badge badge-ok">{t('ev_here_n', { n: ev.checkedIn, total: ev.registered + ev.waitlist })}</span>
                          )}
                        </div>
                        <ol className="list">
                          {ev.participants.map((p) => (
                            <li key={p.userId} className="ev-person">
                              <span className="ev-person-name">
                                <b>{p.name}</b>
                                {p.partnerName && (
                                  <span className="muted">
                                    {' '}
                                    + {p.partnerName}
                                    {!p.partnerConfirmed && ` (${t('ev_partner_unconfirmed')})`}
                                  </span>
                                )}
                                {p.status === 'waitlist' && <span className="badge badge-pending">{t('ev_waitlist_pos', { n: p.position ?? 0 })}</span>}
                                {p.status === 'invited' && <span className="badge badge-closed">{t('ev_status_invited')}</span>}
                                {p.checkedIn && !ev.canManage && <span className="badge badge-ok">{t('ev_here')}</span>}
                              </span>
                              {ev.canManage && ev.status === 'published' && p.status !== 'invited' && (
                                <label className="here-toggle">
                                  <input
                                    name="checkedIn"
                                    type="checkbox"
                                    checked={p.checkedIn}
                                    disabled={act.busy}
                                    onChange={(e) => send('POST', `/participants/${p.userId}/checkin`, { checkedIn: e.target.checked })}
                                  />
                                  {t('ev_here')}
                                </label>
                              )}
                              {ev.canManage && ev.status !== 'finished' && ev.status !== 'cancelled' && (
                                <button
                                  className="btn btn-sm btn-ghost btn-danger-text ev-person-remove"
                                  disabled={act.busy}
                                  onClick={() => confirm(t('ev_remove_confirm', { name: p.name })) && send('DELETE', `/participants/${p.userId}`)}
                                >
                                  {t('ev_remove')}
                                </button>
                              )}
                            </li>
                          ))}
                        </ol>
                      </Card>
                    )}
                    {ev.gone && ev.gone.length > 0 && (
                      <Card>
                        <h2>{t('ev_gone_title', { n: ev.gone.length })}</h2>
                        <p className="muted small">{t('ev_gone_hint')}</p>
                        <ul className="list">
                          {ev.gone.map((g) => (
                            <li key={g.userId} className="row between">
                              <b>{g.name}</b>
                              <span className="muted small">
                                {t(
                                  g.status === 'removed'
                                    ? 'ev_gone_removed'
                                    : g.from === 'invited'
                                      ? 'ev_gone_declined'
                                      : g.from === 'waitlist'
                                        ? 'ev_gone_waitlist'
                                        : 'ev_gone_left',
                                )}
                                {g.at !== undefined && ` · ${fmtDateTime(t, g.at)}`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </Card>
                    )}
                  </div>
                )}
                {ev.canManage && ev.status === 'published' && (
                  <aside className="stack ev-side">
                    <WalkInBox ev={ev} onChange={(r) => res.set(r)} />
                    <InviteBox ev={ev} onChange={(r) => res.set(r)} />
                  </aside>
                )}
              </div>
            ),
          },
          ev.canManage && { id: 'manage', label: t('ev_manage'), content: <Manage ev={ev} busy={act.busy} onSend={send} /> },
        ]}
      />
    </div>
  );
}

type Send = (method: 'POST' | 'PATCH' | 'DELETE', sub: string, body?: unknown) => Promise<unknown>;

/** An announced draft (PLAN.md 18): "I'm interested", signed up automatically when it opens. */
function Interest({ ev, loginPath, loggedIn, busy, onSend }: { ev: PlayEventView; loginPath: string; loggedIn: boolean; busy: boolean; onSend: Send }) {
  const t = useT();
  return (
    <Card className="card-accent">
      <h2>{t('ev_announced_title')}</h2>
      <p className="muted small">{t('ev_announced_text')}</p>
      <p>
        <b>{t('ev_interested_n', { n: ev.interestedCount })}</b>
        {ev.interested && ev.interested.length > 0 && <span className="muted small"> · {ev.interested.join(', ')}</span>}
      </p>
      {!loggedIn ? (
        <Link className="btn btn-primary btn-big" to={`/login?next=${encodeURIComponent(loginPath)}`}>
          {t('auth_login')}
        </Link>
      ) : ev.myInterest ? (
        <>
          <div className="alert alert-ok">★ {t('ev_interested_yes')}</div>
          <button className="btn" disabled={busy} onClick={() => onSend('DELETE', '/interest')}>
            {t('ev_interest_off')}
          </button>
        </>
      ) : (
        ev.interestOpen && (
          <button className="btn btn-primary btn-big" disabled={busy} onClick={() => onSend('POST', '/interest')}>
            ★ {t('ev_interest')}
          </button>
        )
      )}
    </Card>
  );
}

function Signup({
  ev,
  now,
  loginPath,
  loggedIn,
  busy,
  onSend,
  invite,
}: {
  ev: PlayEventView;
  now: number;
  loginPath: string;
  loggedIn: boolean;
  busy: boolean;
  onSend: Send;
  invite?: string;
}) {
  const t = useT();
  const mine = ev.me;
  const join = () => onSend('POST', '/register', invite ? { invite } : {});
  if (!loggedIn)
    return (
      <Card className="card-accent">
        <p>{ev.registrationOpen ? t('ev_login_to_join') : t('ev_reg_closed')}</p>
        {ev.registrationOpen && (
          <Link className="btn btn-primary btn-big" to={`/login?next=${encodeURIComponent(loginPath)}`}>
            {t('auth_login')}
          </Link>
        )}
      </Card>
    );
  if (mine?.status === 'invited')
    return (
      <Card className="card-accent">
        <h2>{t('ev_invited_title')}</h2>
        {ev.registrationOpen ? (
          <div className="row">
            <button className="btn btn-primary btn-big" disabled={busy} onClick={join}>
              {t('ev_accept')}
            </button>
            <button className="btn btn-big" disabled={busy} onClick={() => confirm(t('ev_decline_confirm')) && onSend('DELETE', '/register')}>
              {t('ev_decline')}
            </button>
          </div>
        ) : (
          <p className="muted">{t('ev_reg_closed')}</p>
        )}
      </Card>
    );
  if (mine) {
    const others = (ev.participants ?? []).filter((p) => p.userId !== mine.userId && p.status !== 'invited');
    return (
      <Card className="card-accent">
        <h2>{mine.status === 'waitlist' ? t('ev_me_waitlist_pos', { n: mine.position ?? 0 }) : t('ev_me_in_title')}</h2>
        {mine.checkedIn ? (
          <div className="alert alert-ok">{t('ev_checked_in')}</div>
        ) : (
          ev.checkInOpen && (
            <button className="btn btn-primary btn-big" disabled={busy} onClick={() => onSend('POST', '/checkin')}>
              {t('ev_checkin')}
            </button>
          )
        )}
        {ev.teamForm === 'doubles' && (
          <label>
            {t('ev_partner')}
            <select name="partnerId" disabled={busy} value={mine.partnerId ?? ''} onChange={(e) => onSend('POST', '/partner', { partnerId: e.target.value || null })}>
              <option value="">{t('ev_partner_none')}</option>
              {others.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </select>
            {mine.partnerId && (
              <span className="muted small">{mine.partnerConfirmed ? t('ev_partner_ok') : t('ev_partner_wait', { name: mine.partnerName ?? '' })}</span>
            )}
          </label>
        )}
        {now < ev.startsAt && (
          <button className="btn" disabled={busy} onClick={() => confirm(t('ev_leave_confirm')) && onSend('DELETE', '/register')}>
            {t('ev_leave')}
          </button>
        )}
      </Card>
    );
  }
  if (!ev.registrationOpen)
    return (
      <Card>
        <p className="muted">{ev.access === 'invite' ? t('ev_invite_only') : t('ev_reg_closed')}</p>
      </Card>
    );
  const full = ev.capacity !== null && ev.registered >= ev.capacity;
  return (
    <Card className="card-accent">
      {ev.invited && <h2>{t('ev_invited_title')}</h2>}
      {full && <p>{t('ev_full')}</p>}
      <button className="btn btn-primary btn-big" disabled={busy} onClick={join}>
        {full ? t('ev_join_waitlist') : t('ev_join')}
      </button>
    </Card>
  );
}

function Manage({ ev, busy, onSend }: { ev: PlayEventView; busy: boolean; onSend: Send }) {
  const t = useT();
  const status = (s: EventStatus, ask?: Key) => () => (!ask || confirm(t(ask))) && onSend('PATCH', '', { status: s });
  const open = ev.status === 'draft' || ev.status === 'published';
  const canUnpublish = ev.status === 'published' && ev.registered + ev.waitlist === 0;
  const now = useNow(15000);
  // An unofficial location's event stays a draft: not published again either.
  const canReopen = ev.status === 'cancelled' && now < ev.endsAt && ev.locationOfficial;
  return (
    <Card>
      <h2>{t('ev_manage')}</h2>
      {/* Going somewhere: always the same two, side by side. */}
      <div className="manage-links">
        {open && (
          <Link className="btn" to={`/e/${ev.id}/edit`}>
            ✎ {t('ev_edit')}
          </Link>
        )}
        <Link className="btn" to={`/bar/${locKey(ev.locationId)}`} state={fromHere(`/e/${ev.id}`)}>
          {t('ev_to_bar')} →
        </Link>
      </div>
      {/* The event's next step, on its own, with what it does. */}
      {ev.status === 'draft' && (
        <div className="manage-section">
          <p className="muted small">{t('ev_draft_text')}</p>
          {ev.access === 'open' && (
            <label className="check">
              <input type="checkbox" checked={ev.announced} disabled={busy} onChange={(e) => onSend('PATCH', '', { announced: e.target.checked })} />
              {t('ev_announce')}
            </label>
          )}
          {ev.access === 'open' && <p className="muted small">{t(ev.announced ? 'ev_announce_on' : 'ev_announce_hint')}</p>}
          {ev.announced && ev.interestedCount > 0 && <p className="small">{t('ev_publish_interested', { n: ev.interestedCount })}</p>}
          {!ev.locationOfficial && (
            <div className="alert alert-warn">
              {t('err_event_not_official')} <Link to={`/admin/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link>
            </div>
          )}
          <button
            className="btn btn-primary btn-wide"
            disabled={busy || !ev.locationOfficial}
            onClick={() =>
              (!ev.interestedCount || confirm(t('ev_publish_interested', { n: ev.interestedCount }))) && onSend('PATCH', '', { status: 'published' })
            }
          >
            {t('ev_publish')}
          </button>
        </div>
      )}
      {ev.status === 'published' && (
        <div className="manage-section">
          <button className="btn btn-wide" disabled={busy} onClick={status('finished', 'ev_finish_confirm')}>
            {t('ev_finish_btn')}
          </button>
          <p className="muted small">{t('ev_finish_hint')}</p>
          {canUnpublish && (
            <button type="button" className="btn-link" disabled={busy} onClick={status('draft', 'ev_unpublish_confirm')}>
              {t('ev_unpublish')}
            </button>
          )}
        </div>
      )}
      {canReopen && (
        <div className="manage-section">
          <p className="muted small">{t('ev_reopen_hint')}</p>
          <button className="btn btn-primary btn-wide" disabled={busy} onClick={status('published', 'ev_reopen_confirm')}>
            {t('ev_reopen')}
          </button>
        </div>
      )}
      <div className="manage-section">
        <ResultConfirmBox ev={ev} busy={busy} onSend={onSend} />
      </div>
      {open && (
        <div className="danger-zone">
          <button className="btn btn-sm btn-danger-outline" disabled={busy} onClick={status('cancelled', 'ev_cancel_confirm')}>
            {t('ev_cancel')}
          </button>
        </div>
      )}
    </Card>
  );
}

/**
 * How players' results count: both sides, or one entry. Admins and local admins switch it any
 * time; the event stays the same (its link and QR code too). Other organizers see the rule.
 */
function ResultConfirmBox({ ev, busy, onSend }: { ev: PlayEventView; busy: boolean; onSend: Send }) {
  const t = useT();
  const set = (mode: PlayEventView['resultConfirm']) => () =>
    mode !== ev.resultConfirm &&
    (mode === 'both' || confirm(t('rc_single_confirm'))) &&
    onSend('POST', '/result-confirm', { mode });
  return (
    <div className="stack">
      <h3>
        {t('rc_title')}
        {ev.canSetResultConfirm && (
          <span className="muted small rc-any" title={t('rc_any_time')}>
            {' '}
            · {t('rc_any_time_short')}
          </span>
        )}
      </h3>
      {ev.canSetResultConfirm ? (
        <>
          <div className="row">
            {(['both', 'single'] as const).map((mode) => (
              <button
                key={mode}
                className={`btn btn-sm ${ev.resultConfirm === mode ? 'btn-primary' : ''}`}
                aria-pressed={ev.resultConfirm === mode}
                disabled={busy}
                onClick={set(mode)}
              >
                {t(mode === 'both' ? 'rc_both' : 'rc_single')}
              </button>
            ))}
          </div>
          <p className="muted small">{t(ev.resultConfirm === 'both' ? 'rc_both_hint' : 'rc_single_hint')}</p>
        </>
      ) : (
        <p className="muted small">
          <b>{t(ev.resultConfirm === 'both' ? 'rc_both' : 'rc_single')}</b> – {t(ev.resultConfirm === 'both' ? 'rc_both_hint' : 'rc_single_hint')}
        </p>
      )}
    </div>
  );
}

/** Someone is here without having signed up: the organizer finds them and puts them in. */
function WalkInBox({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const act = useAction();
  const [q, setQ] = useState('');
  const found = usePoll(
    () =>
      q.trim().length >= 2
        ? api<Array<{ id: string; name: string }>>('GET', `/events/${ev.id}/candidates?q=${encodeURIComponent(q.trim())}`)
        : Promise.resolve([]),
    [q, ev.participants?.length],
    0,
  );
  return (
    <Card>
      <h2>{t('ev_walkin')}</h2>
      <p className="muted small">{t('ev_walkin_hint')}</p>
      <input autoComplete="off" name="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ev_invite_search_ph')} />
      {found.data && found.data.length > 0 && (
        <ul className="list">
          {found.data.map((u) => (
            <li key={u.id} className="row between">
              <b>{u.name}</b>
              <button
                className="btn btn-sm btn-primary"
                disabled={act.busy}
                onClick={() =>
                  act.run(() => api<PlayEventRes>('POST', `/events/${ev.id}/participants`, { userId: u.id })).then((r) => {
                    if (!r) return;
                    onChange(r);
                    setQ('');
                  })
                }
              >
                {t('ev_walkin_btn')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorBox error={act.error} />
    </Card>
  );
}

/** Inviting registered users: by name, by email, or with the invitation link and its QR code. */
function InviteBox({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const act = useAction();
  const [q, setQ] = useState('');
  const [emails, setEmails] = useState('');
  const [result, setResult] = useState<{ invited: number; notFound: string[] } | null>(null);
  const [copied, setCopied] = useState(false);
  const found = usePoll(
    () => (q.trim().length >= 2 ? api<Array<{ id: string; name: string }>>('GET', `/events/${ev.id}/candidates?q=${encodeURIComponent(q.trim())}`) : Promise.resolve([])),
    [q, ev.participants?.length],
    0,
  );
  const send = (body: unknown) =>
    act
      .run(() => api<PlayEventRes & { invited: number; notFound: string[] }>('POST', `/events/${ev.id}/invite`, body))
      .then((r) => {
        if (!r) return;
        onChange(r);
        setResult({ invited: r.invited, notFound: r.notFound });
      });
  const newLink = () =>
    (!ev.inviteToken || confirm(t('ev_invite_link_new_confirm'))) &&
    act.run(() => api<PlayEventRes>('POST', `/events/${ev.id}/invite-link`)).then((r) => r && onChange(r));
  const link = ev.inviteToken ? eventLink(ev.id, ev.inviteToken) : null;
  return (
    <Card>
      <h2>{t('ev_invite')}</h2>
      <label>
        {t('ev_invite_search')}
        <input autoComplete="off" name="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ev_invite_search_ph')} />
      </label>
      {found.data && found.data.length > 0 && (
        <ul className="list">
          {found.data.map((u) => (
            <li key={u.id} className="row between">
              <b>{u.name}</b>
              <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => send({ userIds: [u.id] })}>
                {t('ev_invite_btn')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <label>
        {t('ev_invite_emails')}
        <textarea autoComplete="off" name="emails" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="anna@example.com, bela@example.com" />
      </label>
      <button
        className="btn"
        disabled={act.busy || !emails.trim()}
        onClick={() => send({ emails: emails.split(/[\s,;]+/).filter(Boolean) }).then(() => setEmails(''))}
      >
        {t('ev_invite_send')}
      </button>
      {result && (
        <div className={`alert ${result.notFound.length ? 'alert-warn' : 'alert-ok'}`}>
          {t('ev_invite_sent', { n: result.invited })}
          {result.notFound.length > 0 && <div>{t('ev_invite_not_found', { emails: result.notFound.join(', ') })}</div>}
        </div>
      )}
      <ErrorBox error={act.error} />

      <h3>{t('ev_invite_link')}</h3>
      <p className="muted small">{t('ev_invite_link_hint')}</p>
      {link && (
        <div className="stack center">
          <Qr value={link} size={160} />
          <input autoComplete="off" name="link" readOnly value={link} onFocus={(e) => e.target.select()} />
        </div>
      )}
      <div className="row">
        {link && (
          <button
            className="btn btn-sm"
            onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}
          >
            {copied ? t('ev_copied') : t('ev_copy')}
          </button>
        )}
        {link && (
          <Link className="btn btn-sm" to={`/e/${ev.id}/poster?invite=1`}>
            {t('ev_invite_poster')}
          </Link>
        )}
        <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={newLink}>
          {link ? t('ev_invite_link_new') : t('ev_invite_link_make')}
        </button>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ the poster

export function EventPosterPage() {
  const t = useT();
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const res = usePoll(() => api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}`), [id], 0);
  if (res.error) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const ev = res.data.event;
  // The invitation poster (organizers only): its QR code lets anyone with it sign up.
  const invite = params.get('invite') ? ev.inviteToken : undefined;
  return (
    <div className="stack poster-page">
      <div className="row no-print">
        <BackLink to={`/e/${ev.id}`} />
        <button className="btn btn-sm btn-primary" onClick={() => print()}>
          {t('print')}
        </button>
      </div>
      <div className="poster">
        <div className="sticker-brand">
          MACSOK <span>Play</span>
        </div>
        <p className="poster-type">{t(evTypeKey(ev.type))}</p>
        <h1 className="poster-name">{ev.name}</h1>
        <p className="poster-when">{fmtSpan(t, ev.startsAt, ev.endsAt)}</p>
        <p className="poster-where">
          {ev.locationName}
          {ev.locationAddress && ` · ${ev.locationAddress}`}
        </p>
        {!ev.locationOfficial && <p className="poster-hint">{t('off_badge')}</p>}
        {ev.prizes && <p className="poster-prizes pre">{ev.prizes}</p>}
        {ev.fee && <p>{t('ev_fee')}: {ev.fee}</p>}
        <Qr value={eventLink(ev.id, invite)} size={320} />
        <p className="poster-hint">{invite ? t('ev_invite_poster_hint') : t('ev_poster_hint')}</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the organizer's form

const pad = (n: number) => String(n).padStart(2, '0');
/** For <input autoComplete="off" type="datetime-local">: local time, minutes. */
const toInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromInput = (s: string) => (s ? new Date(s).getTime() : NaN);

interface Form {
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: string;
  endsAt: string;
  registrationEndsAt: string;
  tableIds: string[];
  setupMin: number;
  capacity: string;
  teamForm: TeamForm;
  mode: EventMode | '';
  access: EventAccess;
}

function newForm(): Form {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60_000);
  d.setHours(19, 0, 0, 0);
  return {
    type: 'tournament',
    name: '',
    description: '',
    prizes: '',
    fee: '',
    startsAt: toInput(d.getTime()),
    endsAt: toInput(d.getTime() + 4 * 60 * 60_000),
    registrationEndsAt: '',
    tableIds: [],
    setupMin: 30,
    capacity: '',
    teamForm: 'single',
    mode: '',
    access: 'open',
  };
}

function formOf(ev: PlayEventView): Form {
  return {
    type: ev.type,
    name: ev.name,
    description: ev.description,
    prizes: ev.prizes,
    fee: ev.fee,
    startsAt: toInput(ev.startsAt),
    endsAt: toInput(ev.endsAt),
    registrationEndsAt: ev.registrationEndsAt === ev.startsAt ? '' : toInput(ev.registrationEndsAt),
    tableIds: ev.tables.map((x) => x.id),
    setupMin: ev.setupMin,
    capacity: ev.capacity === null ? '' : String(ev.capacity),
    teamForm: ev.teamForm,
    mode: ev.mode ?? '',
    access: ev.access,
  };
}

/** New event (/l/:id/events/new) or editing one (/e/:id/edit). */
export function EventFormPage() {
  const { id } = useParams();
  const locId = useLocId();
  const ev = usePoll(() => (id ? api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}`) : Promise.resolve(null)), [id], 0);
  const locationId = locId || ev.data?.event.locationId;
  const bar = usePoll(() => (locationId ? api<BarRes>('GET', `/bar/${locationId}`) : Promise.resolve(null)), [locationId], 0);
  if (ev.error || bar.error) return <ErrorBox error={ev.error ?? bar.error} />;
  if ((id && !ev.data) || !bar.data) return <Loading />;
  return <EventForm locationId={locationId!} bar={bar.data} event={ev.data?.event} />;
}

/** The form's steps, and the checked fields on each. */
const EVENT_STEPS: Array<{ title: Key; fields: EventField[] }> = [
  { title: 'ev_step_basics', fields: ['name'] },
  { title: 'ev_step_when', fields: ['startsAt', 'endsAt', 'registrationEndsAt'] },
  { title: 'ev_step_signup', fields: ['capacity'] },
];

function EventForm({ locationId, bar, event }: { locationId: string; bar: BarRes; event?: PlayEventView }) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  const [f, setF] = useState<Form>(() => (event ? formOf(event) : newForm()));
  const [step, setStep] = useState(0);
  // The steps left (or saved) once: all their mistakes show.
  const [tried, setTried] = useState<number[]>([]);
  const top = useRef<HTMLHeadingElement>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const loc = bar.location;
  const tables = loc.tables.filter((x) => x.active);
  const save = () =>
    act
      .run(() => {
        const body = {
          locationId,
          type: f.type,
          name: f.name,
          description: f.description,
          prizes: f.prizes,
          fee: f.fee,
          startsAt: fromInput(f.startsAt),
          endsAt: fromInput(f.endsAt),
          registrationEndsAt: f.registrationEndsAt ? fromInput(f.registrationEndsAt) : null,
          tableIds: f.tableIds.filter((x) => tables.some((y) => y.id === x)), // not one switched off since
          setupMin: f.setupMin,
          capacity: f.capacity ? Number(f.capacity) : null,
          teamForm: f.teamForm,
          mode: f.mode || null,
          access: f.access,
        };
        return event ? api<PlayEventRes>('PATCH', `/events/${event.id}`, body) : api<PlayEventRes>('POST', '/events', body);
      })
      .then((r) => (r ? nav(`/e/${r.event.id}`) : undefined));

  const errors = checkEventForm(
    {
      name: f.name,
      startsAt: fromInput(f.startsAt),
      endsAt: fromInput(f.endsAt),
      registrationEndsAt: f.registrationEndsAt ? fromInput(f.registrationEndsAt) : null,
      capacity: f.capacity ? Number(f.capacity) : null,
    },
    !!loc.public,
    event ? undefined : Date.now(),
  );
  const stepBad = (i: number) => EVENT_STEPS[i].fields.some((k) => errors[k]);
  /** A mistake shows once its step was left, or (but for the name) as soon as it is made. */
  const shown = (k: EventField) =>
    errors[k] && (tried.some((i) => EVENT_STEPS[i].fields.includes(k)) || (k !== 'name' && f[k] !== '')) ? errors[k] : undefined;
  const msg = (k: EventField) => {
    const e = shown(k);
    return e && (
      <span className="field-err" id={`err-${k}`} role="alert">
        {t(e)}
      </span>
    );
  };
  const bad = (k: EventField) => (shown(k) ? { 'aria-invalid': true as const, 'aria-describedby': `err-${k}` } : {});
  /** Moving the start moves the end along: the event stays as long as it was. */
  const setStart = (v: string) =>
    setF((x) => {
      const long = fromInput(x.endsAt) - fromInput(x.startsAt);
      const from = fromInput(v);
      return { ...x, startsAt: v, endsAt: Number.isFinite(from) && long > 0 && long <= eventMaxMs(!!loc.public) ? toInput(from + long) : x.endsAt };
    });
  const go = (i: number) => {
    setStep(i);
    // After the new step is drawn: from its top.
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  /** To a later step only over good ones: else to the first mistake, shown. */
  const goTo = (i: number, then?: () => void) => {
    const upTo = then ? EVENT_STEPS.length : i;
    const first = EVENT_STEPS.findIndex((_, n) => n < upTo && stepBad(n));
    if (first < 0) {
      if (then) then();
      else go(i);
      return;
    }
    setTried((x) => [...new Set([...x, first])]);
    if (first !== step) setStep(first);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.ev-form [aria-invalid="true"]')?.focus());
  };
  const last = step === EVENT_STEPS.length - 1;
  // The tables are taken: that is on the second step.
  useEffect(() => {
    if (act.error === 'err_event_table_taken') setStep(1);
  }, [act.error]);

  return (
    <form
      className="stack narrow ev-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (last) goTo(step, save);
        else goTo(step + 1);
      }}
    >
      <p className="muted small">{loc.name}</p>
      <BackLink to={event ? `/e/${event.id}` : `/l/${locKey(locationId)}`} />
      <h1>{event ? t('ev_edit') : t('ev_new')}</h1>
      <ol className="steps">
        {EVENT_STEPS.map((x, i) => (
          <li key={x.title}>
            <button
              type="button"
              className={`step ${i === step ? 'on' : ''} ${tried.includes(i) && stepBad(i) ? 'bad' : ''}`}
              aria-current={i === step ? 'step' : undefined}
              onClick={() => (i <= step ? go(i) : goTo(i))}
            >
              <span className="step-n">{i + 1}</span>
              {t(x.title)}
            </button>
          </li>
        ))}
      </ol>
      <h2 ref={top} tabIndex={-1} className="step-title">
        {t(EVENT_STEPS[step].title)}
      </h2>
      {step > 0 && (
        <p className="muted small">
          <b>{f.name}</b>
          {step > 1 && ` · ${fmtSpan(t, fromInput(f.startsAt), fromInput(f.endsAt))}`}
        </p>
      )}
      {step === 0 && (
        <>
          <Card>
            <div className="form-row">
              <label>
                {t('ev_type')}
                <select name="type" value={f.type} onChange={(e) => set('type', e.target.value as EventType)}>
                  {EVENT_TYPES.map((x) => (
                    <option key={x} value={x}>
                      {t(evTypeKey(x))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grow">
                {t('ev_name')}
                <input autoComplete="off" name="name" {...bad('name')} value={f.name} maxLength={100} onChange={(e) => set('name', e.target.value)} />
                {msg('name')}
              </label>
            </div>
            <label>
              {t('ev_description')}
              <textarea autoComplete="off" name="description" rows={4} maxLength={4000} value={f.description} onChange={(e) => set('description', e.target.value)} />
            </label>
            <label>
              {t('ev_prizes')}
              <textarea autoComplete="off" name="prizes" rows={2} maxLength={1000} value={f.prizes} onChange={(e) => set('prizes', e.target.value)} />
            </label>
            <label>
              {t('ev_fee')}
              <input autoComplete="off" name="fee" value={f.fee} maxLength={200} onChange={(e) => set('fee', e.target.value)} />
            </label>
          </Card>
        </>
      )}
      {step === 1 && (
        <>
          <Card>
            <div className="form-row form-row-top">
              <label>
                {t('ev_starts')}
                <input autoComplete="off" name="startsAt" {...bad('startsAt')} type="datetime-local" value={f.startsAt} onChange={(e) => setStart(e.target.value)} />
                {msg('startsAt')}
              </label>
              <label>
                {t('ev_ends')}
                <input autoComplete="off" name="endsAt" {...bad('endsAt')} type="datetime-local" value={f.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
                {msg('endsAt')}
              </label>
            </div>
            <label>
              {t('ev_reg_until')}
              <input autoComplete="off" name="registrationEndsAt" {...bad('registrationEndsAt')} type="datetime-local" value={f.registrationEndsAt} onChange={(e) => set('registrationEndsAt', e.target.value)} />
              {msg('registrationEndsAt')}
              <span className="muted small">{t('ev_reg_until_hint')}</span>
            </label>
          </Card>
          <Card>
            <h3>{t('ev_tables')}</h3>
            <p className="muted small">{t('ev_tables_hint')}</p>
            <div className="row">
              {tables.map((x) => (
                <label key={x.id} className="check">
                  <input name="tableIds"
                    type="checkbox"
                    checked={f.tableIds.includes(x.id)}
                    onChange={(e) => set('tableIds', e.target.checked ? [...f.tableIds, x.id] : f.tableIds.filter((y) => y !== x.id))}
                  />
                  {x.name}
                </label>
              ))}
            </div>
            {!errors.endsAt && isMultiDay(fromInput(f.startsAt), fromInput(f.endsAt)) && <p className="alert alert-warn">{t('ev_multi_hint')}</p>}
            {act.error === 'err_event_table_taken' && <ErrorBox error={act.error} params={act.params} />}
            <label>
              {t('ev_setup')}
              <select name="setupMin" value={f.setupMin} onChange={(e) => set('setupMin', Number(e.target.value))}>
                {[0, 15, 30, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {t('min', { n: m })}
                  </option>
                ))}
              </select>
            </label>
          </Card>
        </>
      )}
      {step === 2 && (
        <>
          <Card>
            <div className="form-row form-row-top">
              <label>
                {t('ev_team_form')}
                <select name="teamForm" value={f.teamForm} onChange={(e) => set('teamForm', e.target.value as TeamForm)}>
                  {TEAM_FORMS.map((x) => (
                    <option key={x} value={x}>
                      {t(teamKey(x))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('ev_mode')}
                <select name="mode" value={f.mode} onChange={(e) => set('mode', e.target.value as EventMode | '')}>
                  <option value="">{t('ev_mode_none')}</option>
                  {EVENT_MODES.map((x) => (
                    <option key={x} value={x}>
                      {t(modeKey(x))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('ev_capacity')}
                <input autoComplete="off" name="capacity" {...bad('capacity')} type="number" min={EVENT_CAPACITY.min} max={EVENT_CAPACITY.max} placeholder={t('ev_capacity_none')} value={f.capacity} onChange={(e) => set('capacity', e.target.value)} />
                {msg('capacity')}
              </label>
            </div>
            <label>
              {t('ev_access')}
              <select name="access" value={loc.public ? f.access : 'invite'} disabled={!loc.public} onChange={(e) => set('access', e.target.value as EventAccess)}>
                <option value="open">{t('ev_access_open')}</option>
                <option value="invite">{t('ev_access_invite')}</option>
              </select>
              {!loc.public && <span className="muted small">{t('ev_access_hidden_loc')}</span>}
            </label>
          </Card>
        </>
      )}
      {act.error !== 'err_event_table_taken' && <ErrorBox error={act.error} params={act.params} />}
      <div className="row">
        {step > 0 && (
          <button type="button" className="btn" onClick={() => go(step - 1)}>
            ← {t('back')}
          </button>
        )}
        {/* Keyed: a double tap on "Next" must not land on "Create". */}
        {!last && (
          <button key="next" className={event ? 'btn' : 'btn btn-primary'}>
            {t('ev_next')} →
          </button>
        )}
        {(last || event) && (
          <button key="save" type="button" className="btn btn-primary" disabled={act.busy} onClick={() => goTo(step, save)}>
            {event ? t('save') : t('ev_create')}
          </button>
        )}
        <Link className="btn btn-ghost" to={event ? `/e/${event.id}` : `/bar/${locKey(locationId)}`}>
          {t('cancel')}
        </Link>
      </div>
      {!event && last && <p className="muted small">{t('ev_create_hint')}</p>}
    </form>
  );
}
