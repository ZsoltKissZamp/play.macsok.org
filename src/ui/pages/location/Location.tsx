// A location's page: who is coming, its events and its tables, in tabs; for those who work it, the
// bar's controls and the setup's tabs too (staff.tsx).
import { staffPages } from '../../../app/lazyPages';
import { BarAlert, HoursCard } from '../../components/Hours';
import { ScanTableButton } from '../../components/ScanTable';
import { type Tab, Tabs } from '../../components/Tabs';
import { locKey, useLocId } from '../../lib/where';
import { Suspense, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LocationView, TableView } from '../../../../shared/api';
import { tabShown } from '../../../../shared/location/features';
import { INTENT_MINUTES, type IntentMinutes } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { BackLink, Card, ErrorBox, Gallery, HiddenBadge, Loading, TableDetails, UnofficialTag, StateBadge } from '../../components';
import { PageError } from '../../components/NotFound';
import { fmtLength, fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, usePageTitle, usePoll } from '../../lib/hooks';
import { EventList } from '../event';
import { RankingCard } from './Ranking';

type Res = { location: LocationView; serverNow: number };

/**
 * What those who work the location put on the tables' tab: their own view of the tables (the
 * switched-off ones too), the requests on top, each table's controls, a new table at the end.
 */
export interface TablesOfStaff {
  /** Until it has come, the visitors' view. */
  tables?: TableView[];
  top: ReactNode;
  /** What waits for the bar there. */
  count: number;
  table: (id: string) => { className: string; content: ReactNode } | null;
  end: ReactNode;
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
        <div className="grid">
          {(bar?.tables ?? loc.tables).map((tb) => {
            const ours = bar?.table(tb.id);
            return (
              <Card key={tb.id} className={ours?.className}>
                <div className="row between">
                  <h3>{tb.name}</h3>
                  <StateBadge state={tb.state} />
                </div>
                {/* The bar has its own, fuller line. */}
                {!ours && (
                  <p className="muted small">
                    {tb.state === 'busy' && tb.endsAt && t('loc_free_at', { time: fmtTime(t, tb.endsAt) })}
                    {tb.state === 'locked' && tb.lockReason && t(lockKey(tb.lockReason))}
                    {tb.lockNote && tb.eventId && ` – ${tb.lockNote}`}
                    {tb.state !== 'locked' && tb.eventSoon && t('t_event_soon_short', { time: fmtTime(t, tb.eventSoon.at) })}
                    {tb.queue > 0 && ` · ${t('loc_queue_n', { n: tb.queue })}`}
                  </p>
                )}
                <TableDetails table={tb} />
                {tb.photos && <Gallery ids={tb.photos} alt={tb.name} small />}
                {ours?.content}
              </Card>
            );
          })}
        </div>
        {bar?.end}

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
              <Link className="btn btn-primary" to={`/login?next=${encodeURIComponent(`/l/${locKey(id)}?tab=intents`)}`}>
                {t('auth_login')}
              </Link>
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
                    <span className="muted">{t('loc_intent_row', { time: fmtTime(t, i.at), length: fmtLength(t, i.minutes) })}</span>
                    {i.mine ? (
                      <button
                        className="btn btn-sm"
                        disabled={act.busy}
                        onClick={() => act.run(() => api<Res>('DELETE', `/locations/${id}/intents/${i.id}`)).then((r) => r && res.set(r))}
                      >
                        {t('loc_intent_remove')}
                      </button>
                    ) : (
                      <button
                        className={`btn btn-sm ${i.joined ? '' : 'btn-primary'}`}
                        disabled={act.busy}
                        aria-pressed={i.joined}
                        onClick={() =>
                          act.run(() => api<Res>(i.joined ? 'DELETE' : 'POST', `/locations/${id}/intents/${i.id}/join`)).then((r) => r && res.set(r))
                        }
                      >
                        {i.joined ? t('loc_join_leave') : t('loc_join')}
                      </button>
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
              key={mine?.id ?? 'new'}
              busy={act.busy}
              onSend={(at, minutes) =>
                act.run(() => api<Res>('POST', `/locations/${id}/intents`, { at, minutes })).then((r) => {
                  if (r) res.set(r);
                  void api('GET', '/me');
                })
              }
            />
          )}
          <ErrorBox error={act.error} />
        </>
      ),
    },
    { id: 'events', label: t('ev_title'), content: <EventList locationId={loc.id} /> },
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
      <BarAlert loc={loc} />
      {notBar &&
        (me?.user ? (
          <p className="alert alert-warn">{t('bar_not_staff')}</p>
        ) : (
          <Card>
            <h2>{t('bar_login_title')}</h2>
            <p>{t('bar_login_text')}</p>
            <Link className="btn btn-primary self-start" to={`/login?next=${encodeURIComponent(`/l/${locKey(id)}`)}`}>
              {t('auth_login')}
            </Link>
          </Card>
        ))}
    </>
  );

  return (
    <div className="stack">
      <BackLink to="/?tab=locations" />
      <ErrorBox error={res.error} />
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

function IntentForm({ busy, onSend }: { busy: boolean; onSend: (at: number, minutes: IntentMinutes) => void }) {
  const t = useT();
  // An hour from now, on the hour; late in the evening that is already tomorrow.
  const [start] = useState(() => new Date(Date.now() + 60 * 60_000));
  const [day, setDay] = useState<0 | 1>(start.getDate() === new Date().getDate() ? 0 : 1);
  const [time, setTime] = useState(`${String(start.getHours()).padStart(2, '0')}:00`);
  const [minutes, setMinutes] = useState<IntentMinutes>(60);
  const submit = () => {
    const [h, m] = time.split(':').map(Number);
    const d = new Date();
    d.setDate(d.getDate() + day);
    d.setHours(h, m, 0, 0);
    onSend(d.getTime(), minutes);
  };
  return (
    <Card>
      <h3>{t('loc_intent_title')}</h3>
      <p className="muted small">{t('loc_intent_text')}</p>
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
      <button className="btn btn-primary" disabled={busy || !time} onClick={submit}>
        {t('loc_intent_send')}
      </button>
    </Card>
  );
}
