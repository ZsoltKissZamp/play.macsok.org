// The event page: what its QR code opens.
import { Suspense, useEffect } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { PlayEventRes } from '../../../../shared/api';
import { api, getMe, refreshMe } from '../../../api';
import { pages } from '../../../app/lazyPages';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { PlayQueue } from '../../components/PlayQueue';
import { Menu } from '../../components/Menu';
import { type Tab, Tabs } from '../../components/Tabs';
import { BackLink, Card, ErrorBox, Loading, Switch, UnofficialTag } from '../../components';
import { NotFound, PageError } from '../../components/NotFound';
import { Stale } from '../../components/Stale';
import { fmtDateTime } from '../../lib/format';
import { useAction, useMe, useNow, usePageTitle, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { countLine, evTypeKey, fmtSpan, modeKey, PastLogin, StatusBadge, teamKey } from './common';
import { InviteBox, Manage, ManageTab, WalkInBox } from './organizer';
import { useSaveEvent } from './saveEvent';
import { ShareEvent } from './Share';
import { Interest, Signup } from './signup';
import { CupPage, MyMatch, MyMatchHere, TournamentList } from './tournaments';

// Only an organizer needs it.
const { EditEventForm } = pages(() => import('./EventFormPage'));

export function EventPage() {
  const t = useT();
  const ask = useAsk();
  const { id = '' } = useParams();
  const me = useMe();
  const now = useNow(15000);
  const [params] = useSearchParams();
  const { state } = useLocation();
  const nav = useNavigate();
  const invite = params.get('i') ?? undefined;
  const res = usePoll(
    () => api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}${invite ? `?i=${encodeURIComponent(invite)}` : ''}`),
    [id, invite, me?.user?.id],
    15000,
  );
  usePageTitle(res.data?.event.cup ? t('cup_title', { table: res.data.event.cup.tableName }) : res.data?.event.name, res.data?.event.locationName);
  const act = useAction();
  const path = `/e/${encodeURIComponent(id)}${invite ? `?i=${encodeURIComponent(invite)}` : ''}`;
  const send = (method: 'POST' | 'DELETE', sub: string, body?: unknown) =>
    act.run(async () => {
      const r = await api<PlayEventRes>(method, `/events/${encodeURIComponent(id)}${sub}`, body);
      res.set(r);
      return r;
    });
  const saveEvent = useSaveEvent(act);
  const change = (body: object) => void saveEvent(res.data!.event, body, t('ev_publish'), res.set);

  // Signed up, left, published, called off…: the number in the navigation follows at once.
  const loaded = res.data?.event;
  const takesPart = loaded && !loaded.cup && loaded.status === 'published' && now < loaded.endsAt && (loaded.me?.status === 'registered' || loaded.me?.status === 'waitlist');
  const userId = me?.user?.id;
  useEffect(() => {
    if (takesPart !== undefined && userId && takesPart !== getMe()?.myEvents.includes(loaded!.id)) refreshMe().catch(() => undefined);
  }, [takesPart, loaded?.id, userId]);
  // A tournament started or ended: the button leads there, or no more.
  const runningIds = loaded?.tournaments.filter((x) => x.status === 'running').map((x) => x.id).join();
  useEffect(() => {
    if (runningIds !== undefined && userId) refreshMe().catch(() => undefined);
  }, [runningIds, userId]);

  if (res.error === 'err_not_found') return <NotFound why={t('ev_not_found')} />;
  if (res.error === 'err_login_required' && !res.data) return <PastLogin next={path} />;
  if (res.error && !res.data) return <PageError error={res.error} />;
  if (!res.data) return <Loading />;
  const ev = res.data.event;
  if (ev.cup)
    return (
      <>
        <Stale trouble={res.trouble} />
        <CupPage ev={ev} onChange={res.set} />
      </>
    );
  const user = me?.user;
  const canStart = ev.canManage && (ev.status === 'published' || ev.status === 'finished');
  const canEdit = ev.canManage && (ev.status === 'draft' || ev.status === 'published');
  const hasPeople = !!ev.participants?.length || !!ev.gone?.length;

  // The running tournament they play in: their match is what the page is for now.
  const here = me?.myNow.find((x) => x.kind === 'tournament' && x.eventId === ev.id);
  const tid = ev.myMatch?.tournamentId ?? (here?.kind === 'tournament' ? here.tournamentId : undefined);
  /** What a visitor may do about coming. */
  const signup = (
    <>
      {ev.status === 'published' && <Signup ev={ev} now={now} loginPath={path} busy={act.busy} onSend={send} loggedIn={!!user} invite={invite} />}
      {ev.announced && <Interest ev={ev} loginPath={path} loggedIn={!!user} busy={act.busy} onSend={send} />}
    </>
  );
  const signupOnTop = !ev.canManage && !tid;
  // Opened with an invitation, or invited by name: whoever it is, answering it comes first.
  const toAnswer = ev.status === 'published' && (!!invite || ev.me?.status === 'invited');
  const shared = ev.access === 'open' && (ev.status !== 'draft' || ev.announced) && ev.status !== 'cancelled';

  const info: Tab | false = {
    id: 'info',
    label: t('admin_details'),
    content: (
      <>
        {!signupOnTop && signup}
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
            {!ev.inStats && (
              <>
                <dt>{t('st_matches')}</dt>
                <dd>{t('ev_no_stats')}</dd>
              </>
            )}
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
                <dd>
                  {ev.endOpen && ev.registrationEndsAt >= ev.endsAt ? t('ev_until_closed') : fmtDateTime(t, ev.registrationEndsAt, ev.tz)}
                  {ev.lateSignup && ev.registrationEndsAt < ev.endsAt && <div className="muted small">{t('ev_reg_late')}</div>}
                </dd>
              </>
            )}
          </dl>
        </Card>

        {!user && ev.registered + ev.waitlist > 0 && <p className="muted small">{t('ev_names_login')}</p>}

      </>
    ),
  };
  const play: Tab | false = (ev.tournaments.length > 0 || canStart) && {
    id: 'play',
    label: t('ev_tournaments'),
    content: (
      <>
        {ev.queue && <PlayQueue eventId={ev.id} tz={ev.tz} q={ev.queue} canManage={ev.canManage} ownBreak={!tid} onChange={res.set} />}
        <TournamentList ev={ev} canStart={canStart} />
      </>
    ),
  };
  const people: Tab | false = (hasPeople || (ev.canManage && ev.status === 'published')) && {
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
                        {p.tableModel && <span className="muted small">{p.tableModel}</span>}
                        {p.status === 'waitlist' && <span className="badge badge-pending">{t('ev_waitlist_pos', { n: p.position ?? 0 })}</span>}
                        {p.status === 'invited' && <span className="badge badge-closed">{t('ev_status_invited')}</span>}
                        {p.checkedIn && !ev.canManage && <span className="badge badge-ok">{t('ev_here')}</span>}
                      </span>
                      {ev.canManage && ev.status === 'published' && p.status !== 'invited' && (
                        <Switch name="checkedIn" className="here-switch" on={p.checkedIn} disabled={act.busy} onChange={(on) => send('POST', `/participants/${p.userId}/checkin`, { checkedIn: on })}>
                          {t('ev_here')}
                        </Switch>
                      )}
                      {ev.canManage && ev.status !== 'finished' && ev.status !== 'cancelled' && (
                        <Menu
                          name={t('more_of', { name: p.name })}
                          items={[
                            {
                              label: t('ev_remove'),
                              icon: 'close',
                              danger: true,
                              disabled: act.busy,
                              onPick: () =>
                                ask({
                                  text: t('ev_remove_confirm', { name: p.name }),
                                  yes: t('ev_remove'),
                                  danger: true,
                                  onYes: () => void send('DELETE', `/participants/${p.userId}`),
                                }),
                            },
                          ]}
                        />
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
                        {g.at !== undefined && ` · ${fmtDateTime(t, g.at, ev.tz)}`}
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
  };
  const manage: Tab = {
    id: 'manage',
    label: t('ev_manage'),
    also: ['edit'],
    content: (
      <ManageTab
        editing={
          canEdit && (
            <Suspense fallback={<Loading />}>
              <EditEventForm
                event={ev}
                // Saved: what it is like now.
                onSaved={(r) => {
                  res.set(r);
                  nav(`${path}${invite ? '&' : '?'}tab=info`, { replace: true, state });
                }}
              />
            </Suspense>
          )
        }
      >
        {(edit) => <Manage ev={ev} busy={act.busy} edit={edit} onSend={send} onChange={change} />}
      </ManageTab>
    ),
  };

  return (
    <div className={ev.canManage ? 'stack ev-page' : 'stack narrow'}>
      <div className="row between">
        <BackLink to={`/l/${locKey(ev.locationId)}`} />
        {shared && <ShareEvent ev={ev} path={`/e/${encodeURIComponent(ev.id)}`} />}
      </div>
      <div>
        <p className="muted small">
          {t(evTypeKey(ev.type))} · <Link className="link-line" to={`/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link> <UnofficialTag official={ev.locationOfficial} />
        </p>
        <h1>
          {ev.name} <StatusBadge status={ev.status} announced={ev.announced} />
        </h1>
        <p>
          <b>{fmtSpan(t, ev.tz, ev.startsAt, ev.endsAt, ev.endOpen)}</b>
          {ev.locationAddress && <span className="muted"> · {ev.locationAddress}</span>}
        </p>
      </div>
      {ev.status === 'cancelled' && <div className="alert alert-danger">{t('ev_cancelled_text')}</div>}
      {ev.status === 'published' && now >= ev.endsAt && <div className="alert alert-warn">{t('ev_over')}</div>}

      <Stale trouble={res.trouble} />
      <ErrorBox error={act.error} params={act.params} />
      {tid && (
        <Suspense fallback={<MyMatch ev={ev} onChange={res.set} />}>
          <MyMatchHere key={tid} eventId={ev.id} tid={tid} wait={<MyMatch ev={ev} onChange={res.set} />} />
        </Suspense>
      )}
      {signupOnTop && signup}

      <Tabs
        // An invitation opened (scanned) on the event's own page starts anew.
        key={`${ev.id} ${invite ?? ''}`}
        // What matters now: an invitation, the matches while they are played, the publishing of a draft, who comes.
        first={toAnswer ? 'info' : ev.queue ? 'play' : !ev.canManage ? 'info' : ev.status === 'draft' ? 'manage' : ev.status === 'published' ? 'people' : 'info'}
        // The organizer's work first, the visitor's reading first.
        tabs={ev.canManage ? [people, play, info, manage] : [info, play, people]}
      />
    </div>
  );
}
