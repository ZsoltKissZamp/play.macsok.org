// A location's page: who is coming, its events and its tables, in tabs; for those who work it, the
// bar's controls and the setup's tabs too (staff.tsx).
import { staffPages } from '../../../app/lazyPages';
import { EnterButtons } from '../../components/Enter';
import { BarAlert, HoursCard } from '../../components/Hours';
import { ScanTableButton } from '../../components/ScanTable';
import { type Tab, Tabs } from '../../components/Tabs';
import { locKey, useLocId } from '../../lib/where';
import { Suspense, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LocationView } from '../../../../shared/api';
import { tabShown } from '../../../../shared/location/features';
import { INTENT_MINUTES, type IntentMinutes } from '../../../../shared/types';
import { api, refreshMe, serverNow } from '../../../api';
import { useT } from '../../../i18n';
import { Button, BackLink, Card, ErrorBox, Gallery, HiddenBadge, Loading, TableDetails, UnofficialTag, StateBadge } from '../../components';
import { PageError } from '../../components/NotFound';
import { Stale } from '../../components/Stale';
import { dayStart, fmtLength, fmtTime, fromInput, lockKey, otherClock, toDay, toInput, type Zone, zoneName } from '../../lib/format';
import { useAction, useMe, usePageTitle, usePoll } from '../../lib/hooks';
import { EventList } from '../event';
import { RankingCard } from './Ranking';

type Res = { location: LocationView; serverNow: number };

/** The tables' tab for who works the bar (from staff.tsx). */
export interface TablesOfStaff {
  /** Above it: a failed action, and that the location is hidden. */
  top: ReactNode;
  /** What is to be done and the tables; until it has come (null), the visitors' cards. */
  work: ReactNode;
  /** What waits for the bar there. */
  count: number;
}

// Downloaded by those who work the location only.
const { DeletedLocation, LocationStaffTabs } = staffPages(() => import('./staff'));

export function LocationPage() {
  const t = useT();
  const id = useLocId();
  const me = useMe();
  const res = usePoll(() => api<Res>('GET', `/locations/${id}`), [id, me?.user?.id], 15000);
  const act = useAction();
  const [params] = useSearchParams();
  const loc = res.data?.location;
  usePageTitle(loc?.name);
  // An admin may do both anywhere; a local admin both, a bar user the bar, at their own locations.
  const admin = me?.user?.role === 'admin';
  // Deleted: only the admins see it, to restore it.
  if (res.error === 'err_not_found' && admin)
    return (
      <Suspense fallback={<Loading />}>
        <DeletedLocation id={id} onRestored={() => void res.reload()} />
      </Suspense>
    );
  // A lost connection leaves what is there (a half-filled form too); a location that is gone goes.
  if (res.error && (!loc || res.error === 'err_not_found')) return <PageError error={res.error} why={t('nf_location')} />;
  if (!loc) return <Loading />;
  const mine = loc.intents.find((i) => i.mine);
  const canEdit = admin || !!me?.manageOf.includes(loc.id);
  const canBar = admin || !!me?.barOf.includes(loc.id);
  // A link to the bar (an old one to its page, a bookmark: ?tab=bar, there is no such tab), opened
  // by somebody who does not work it. Who does lands on the tables, with the bar's controls.
  const notBar = params.get('tab') === 'bar' && !canBar;

  /** The tables' tab; with `bar`, for those who work the location. */
  const tablesTab = (bar?: TablesOfStaff): Tab => ({
    id: 'tables',
    label: t('loc_tables'),
    count: bar?.count,
    content: (
      <>
        <h2 className="sr-only">{t('loc_tables')}</h2>
        {bar?.top}
        {/* The cards lead nowhere: how to get a table. */}
        {!bar && loc.barOpen && (
          <div className="scan-hint">
            <p className="muted small">{t('home_scan_text')}</p>
            <ScanTableButton />
          </div>
        )}
        {bar?.work ?? (
          <div className="grid">
            {loc.tables.map((tb) => (
              <Card key={tb.id}>
                <div className="row between">
                  <h3>{tb.name}</h3>
                  <StateBadge state={tb.state} />
                </div>
                <p className="muted small">
                  {tb.state === 'busy' && tb.endsAt && t('loc_free_at', { time: fmtTime(t, tb.endsAt, loc.tz) })}
                  {tb.state === 'locked' && tb.lockReason && t(lockKey(tb.lockReason))}
                  {tb.lockNote && tb.eventId && ` – ${tb.lockNote}`}
                  {tb.state !== 'locked' && tb.eventSoon && t('t_event_soon_short', { time: fmtTime(t, tb.eventSoon.at, loc.tz) })}
                  {tb.queue > 0 && ` · ${t('loc_queue_n', { n: tb.queue })}`}
                </p>
                <TableDetails table={tb} />
                {tb.photos && <Gallery ids={tb.photos} alt={tb.name} small />}
              </Card>
            ))}
          </div>
        )}
        {loc.hours && <HoursCard hours={loc.hours} />}

        {me?.user?.rankingShown && loc.features.ranking && <RankingCard id={loc.id} />}
      </>
    ),
  });

  // The visitors' tabs: the tables first (what most come to look at), who is coming, then the events.
  const tabs: Tab[] = [
    tablesTab(),
    {
      id: 'intents',
      label: t('loc_intents'),
      count: loc.intents.length,
      content: (
        <>
          <h2 className="sr-only">{t('loc_intents')}</h2>
          {!me?.user ? (
            <Card>
              <p className="muted">{t('loc_intents_login')}</p>
              <EnterButtons next={`/l/${locKey(id)}?tab=intents`} goal={loc.name} />
            </Card>
          ) : (
          <Card>
            {loc.intents.length === 0 && <p className="muted">{t('loc_no_intents')}</p>}
            <ul className="list">
              {loc.intents.map((i) => (
                <li key={i.id} className="stack">
                  <div className="row between">
                    <span>
                      <b>{i.userName}</b> {i.mine && <span className="muted">{t('loc_intent_mine')}</span>}
                    </span>
                    <span className="muted">{t('loc_intent_row', { time: fmtTime(t, i.at, loc.tz), length: fmtLength(t, i.minutes) })}</span>
                    {i.mine ? (
                      <Button
                        size="dense"
                        disabled={act.busy}
                        onClick={() => act.run(() => api<Res>('DELETE', `/locations/${id}/intents/${i.id}`)).then((r) => r && res.set(r))}
                      >
                        {t('loc_intent_remove')}
                      </Button>
                    ) : (
                      <Button
                        kind={i.joined ? undefined : 'primary'}
                        size="dense"
                        disabled={act.busy}
                        aria-pressed={i.joined}
                        onClick={() =>
                          act.run(() => api<Res>(i.joined ? 'DELETE' : 'POST', `/locations/${id}/intents/${i.id}/join`)).then((r) => r && res.set(r))
                        }
                      >
                        {i.joined ? t('loc_join_leave') : t('loc_join')}
                      </Button>
                    )}
                  </div>
                  {i.joiners.length > 0 && <p className="muted small">{t('loc_joiners', { names: i.joiners.join(', ') })}</p>}
                </li>
              ))}
            </ul>
          </Card>
          )}

          {me?.user && (
            <IntentForm
              tz={loc.tz}
              key={mine?.id ?? 'new'}
              busy={act.busy}
              onSend={(at, minutes) =>
                act.run(() => api<Res>('POST', `/locations/${id}/intents`, { at, minutes })).then((r) => {
                  if (!r) return;
                  res.set(r);
                  // For the strip under the header. If it does not come now, the next poll brings it.
                  void refreshMe().catch(() => undefined);
                })
              }
            />
          )}
          <ErrorBox error={act.error} />
        </>
      ),
    },
    { id: 'events', label: t('ev_title'), content: <EventList locationId={loc.id} intents={tabShown(loc.features, 'intents')} /> },
  ];

  // The name; beside it, for who works the bar, its buttons (staff.tsx).
  const head = (
    <div>
      <h1>
        {loc.name} <HiddenBadge isPublic={loc.public} /> <UnofficialTag official={loc.official} />
      </h1>
      {loc.address && <p className="muted">{loc.address}</p>}
    </div>
  );
  const below = (
    <>
      <Gallery ids={loc.photos} alt={loc.name} />
      {loc.photosHidden && !me?.user && (
        <p className="muted small">
          {t('photos_login')} <Link className="link-line" to={`/login?next=/l/${locKey(id)}`}>{t('auth_login')}</Link>
        </p>
      )}
      <BarAlert loc={loc} bySwitch={canBar} />
      {notBar &&
        (me?.user ? (
          <p className="alert alert-warn">{t('bar_not_staff')}</p>
        ) : (
          <Card>
            <h2>{t('bar_login_title')}</h2>
            <p>{t('bar_login_text')}</p>
            <Button kind="primary" className="self-start" to={`/login?next=${encodeURIComponent(`/l/${locKey(id)}`)}`}>
              {t('auth_login')}
            </Button>
          </Card>
        ))}
    </>
  );

  return (
    <div className="stack">
      <BackLink to="/?tab=locations" />
      <Stale trouble={res.trouble} />
      {canEdit || canBar ? (
        <Suspense
          fallback={
            <>
              {head}
              {below}
              <Loading />
            </>
          }
        >
          <LocationStaffTabs id={id} head={head} below={below} tabs={tabs} tablesTab={tablesTab} canBar={canBar} canEdit={canEdit} features={loc.features} onChange={() => void res.reload()} />
        </Suspense>
      ) : (
        <>
          {head}
          {below}
          <Tabs key={id} tabs={tabs.filter((x) => tabShown(loc.features, x.id))} />
        </>
      )}
    </div>
  );
}

function IntentForm({ tz, busy, onSend }: { tz: Zone; busy: boolean; onSend: (at: number, minutes: IntentMinutes) => void }) {
  const t = useT();
  // An hour from now, on the hour; late in the evening that is already tomorrow.
  const [start] = useState(() => toInput(serverNow() + 60 * 60_000, tz));
  const today = () => toDay(serverNow(), tz);
  const [day, setDay] = useState<0 | 1>(start.slice(0, 10) === today() ? 0 : 1);
  const [time, setTime] = useState(`${start.slice(11, 13)}:00`);
  const [minutes, setMinutes] = useState<IntentMinutes>(60);
  const submit = () => onSend(fromInput(`${toDay(dayStart(today(), tz, day), tz)}T${time}`, tz), minutes);
  return (
    <Card>
      <h3>{t('loc_intent_title')}</h3>
      <p className="muted small">
        {t('loc_intent_text')} {otherClock(tz, serverNow()) && t('hours_tz', { tz: zoneName(tz) })}
      </p>
      <div className="form-row">
        <label>
          {t('loc_intent_day')}
          <select name="day" value={day} onChange={(e) => setDay(Number(e.target.value) as 0 | 1)}>
            <option value={0}>{t('loc_intent_today')}</option>
            <option value={1}>{t('loc_intent_tomorrow')}</option>
          </select>
        </label>
        <label>
          {t('loc_intent_time')}
          <input autoComplete="off" name="time" type="time" value={time} step={900} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label>
          {t('loc_intent_length')}
          <select name="minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value) as IntentMinutes)}>
            {INTENT_MINUTES.map((m) => (
              <option key={m} value={m}>
                {fmtLength(t, m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Button kind="primary" disabled={busy || !time} onClick={submit}>
        {t('loc_intent_send')}
      </Button>
    </Card>
  );
}
