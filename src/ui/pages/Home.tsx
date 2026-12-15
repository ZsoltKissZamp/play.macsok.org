import { Suspense, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { LocationSummary } from '../../../shared/api';
import { api } from '../../api';
import { staffPages } from '../../app/lazyPages';
import { scannedRoute } from '../../app/links';
import { useT } from '../../i18n';
import { BarStatus, Card, ErrorBox, fromHere, HiddenTag, Loading, SportCounts, SportLabel, useSports } from '../components';
import { InstallHint } from '../components/InstallHint';
import { OwnLocationCta } from '../components/OwnLocationCta';
import { Scanner } from '../components/Scanner';
import { type Tab, Tabs } from '../components/Tabs';
import { fmtLength, fmtTime } from '../lib/format';
import { useMe, usePoll } from '../lib/hooks';
import { smallImgUrl } from '../lib/images';
import { locKey } from '../lib/where';
import { EventList } from './event';
import { RankingCard } from './location/Ranking';
import { GamesToConfirm } from './table/game';

// The admins' tabs, and the tables of those who work some bars: downloaded by them only.
const { AdminHomeTabs } = staffPages(() => import('./admin'));
const { MyTables } = staffPages(() => import('./location/myTables'));

export function HomePage() {
  const t = useT();
  const me = useMe();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [me?.user?.id], 15000);
  const act = me?.activity;
  const nav = useNavigate();
  // In the address: "← Back" from a location, and a reload, keep it.
  const [query, setQuery] = useSearchParams();
  const sports = useSports().ids.filter((s) => locs.data?.some((l) => l.sports.some((x) => x.sport === s)));
  const sport = sports.length > 1 ? sports.find((s) => s === query.get('sport')) : undefined;
  const pickSport = (s?: string) =>
    setQuery(
      (q) => {
        if (s) q.set('sport', s);
        else q.delete('sport');
        return q;
      },
      { replace: true },
    );
  // Those who work some of them (local admins, bar users) find theirs first.
  const works = (id: string) => !!me?.barOf.includes(id) || !!me?.manageOf.includes(id);
  const shown = locs.data?.filter((l) => !sport || l.sports.some((x) => x.sport === sport)).sort((a, b) => Number(works(b.id)) - Number(works(a.id)));
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  /** A scanned code: one of ours opens its page (a table, an event…), anything else is said so. */
  const scanned = (text: string) => {
    const route = scannedRoute(text);
    if (!route) return setScanError('home_scan_not_ours');
    setScanning(false);
    nav(route);
  };
  const tabs = ([
    {
      id: 'locations',
      label: t('nav_locations'),
      content: (
        <>
          <ErrorBox error={locs.error} />
          {!locs.data && !locs.error && <Loading />}
          {locs.data?.length === 0 && <p className="muted">{t('home_no_locations')}</p>}
          {sports.length > 1 && (
            <div className="chips" role="group" aria-label={t('home_sport_filter')}>
              {[undefined, ...sports].map((s) => (
                <button key={s ?? 'all'} type="button" className={`chip ${sport === s ? 'on' : ''}`} aria-pressed={sport === s} onClick={() => pickSport(s)}>
                  {s ? (
                    <SportLabel sport={s} />
                  ) : (
                    t('home_sport_all')
                  )}
                </button>
              ))}
            </div>
          )}
          <div className="grid">
            {shown?.map((l) => (
              <Link key={l.id} to={`/l/${locKey(l.id)}`} state={fromHere(`/?tab=locations${sport ? `&sport=${sport}` : ''}`)} className={`card card-link tile ${l.cover ? 'has-cover' : ''}`}>
                {l.cover && <img className="cover" src={smallImgUrl(l.cover)} alt="" loading="lazy" />}
                <div className="tile-head">
                  <h3>{l.name}</h3>
                  <HiddenTag isPublic={l.public} />
                </div>
                {l.address && <p className="muted small">{l.address}</p>}
                {l.id === me?.ownLocationId && <p className="muted small">{t('own_yours')}</p>}
                <SportCounts sports={l.sports} />
                <div className="tile-foot">
                  <BarStatus open={l.barOpen} free={l.free} total={l.tables} />
                  {l.intents > 0 && <span className="muted">{t('home_intents', { n: l.intents })}</span>}
                </div>
              </Link>
            ))}
          </div>
          <OwnLocationCta />
        </>
      ),
    },
    // Those who work some bars: their tables, by location (the admins: all of them).
    !!me?.user && (me.user.role === 'admin' || me.barOf.length > 0) && {
      id: 'tables',
      label: t('loc_tables'),
      content: (
        <Suspense fallback={<Loading />}>
          <MyTables />
        </Suspense>
      ),
    },
    { id: 'events', label: t('ev_title'), content: <EventList /> },
    me?.user && {
      id: 'ranking',
      label: t('feat_ranking'),
      content: (
        <>
          <RankingCard />
          <Link className="btn self-start" to="/me/stats">
            {t('st_title')}
          </Link>
        </>
      ),
    },
  ] as Array<Tab | false | undefined>).filter((x): x is Tab => !!x);

  return (
    <div className="stack">
      <InstallHint />
      {act?.booking && (
        <Card className="card-accent">
          <h2>{t('home_my_booking')}</h2>
          <p>
            {act.booking.locationName} · <b>{act.booking.tableName}</b> ·{' '}
            {act.booking.pending ? t('home_pending') : t('until', { time: fmtTime(t, act.booking.endsAt) })}
          </p>
          <Link className="btn btn-primary" to={`/t/${act.booking.qrToken}`}>
            {t('home_open_table')}
          </Link>
        </Card>
      )}
      {act?.queue && (
        <Card className="card-accent">
          <h2>{t('home_my_queue')}</h2>
          <p>
            {act.queue.locationName} · <b>{act.queue.tableName}</b> · {t('t_queue_pos', { n: act.queue.position })}
          </p>
          <Link className="btn btn-primary" to={`/t/${act.queue.qrToken}`}>
            {t('home_open_table')}
          </Link>
        </Card>
      )}
      {act?.intent && (
        <Card>
          <h2>{t('home_my_intent')}</h2>
          <p>
            <Link to={`/l/${locKey(act.intent.locationId)}`}>{act.intent.locationName}</Link> ·{' '}
            {t('loc_intent_row', { time: fmtTime(t, act.intent.at), length: fmtLength(t, act.intent.minutes) })}
          </p>
        </Card>
      )}

      {me?.user && <GamesToConfirm />}

      {!act?.booking && (
        <Card className="scan">
          <div className="scan-icon" aria-hidden>
            ▣
          </div>
          <div>
            <h2>{t('home_scan_title')}</h2>
            <p className="muted">{t('home_scan_text')}</p>
            <button
              type="button"
              className="btn btn-primary scan-btn"
              onClick={() => {
                setScanError(null);
                setScanning(true);
              }}
            >
              <span aria-hidden>▣</span> {t('home_scan_button')}
            </button>
            {!me?.user && (
              <p>
                {t('home_welcome')}{' '}
                <Link to="/register">{t('auth_register')}</Link> · <Link to="/login">{t('auth_login')}</Link>
              </p>
            )}
          </div>
        </Card>
      )}

      {scanning && (
        <Scanner
          title={t('home_scan_camera')}
          noCameraText={t('home_scan_no_camera')}
          error={scanError}
          onText={scanned}
          onClose={() => setScanning(false)}
        />
      )}

      {me?.user?.role === 'admin' ? (
        <Suspense fallback={<Loading />}>
          <AdminHomeTabs tabs={tabs} />
        </Suspense>
      ) : (
        <Tabs tabs={tabs} />
      )}
    </div>
  );
}
