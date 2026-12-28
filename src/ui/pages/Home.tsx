import { Suspense } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { LocationSummary } from '../../../shared/api';
import { api } from '../../api';
import { staffPages } from '../../app/lazyPages';
import { useT } from '../../i18n';
import { BarStatus, Card, ErrorBox, fromHere, HiddenTag, Loading, SportCounts, SportLabel, useSports } from '../components';
import { InstallHint } from '../components/InstallHint';
import { OwnLocationCta } from '../components/OwnLocationCta';
import { ScanTableButton } from '../components/ScanTable';
import { fmtLength, fmtTime } from '../lib/format';
import { useMe, usePageTitle, usePoll } from '../lib/hooks';
import { smallImgUrl } from '../lib/images';
import { locKey } from '../lib/where';
import { GamesToConfirm } from './table/game';

// The home page: the camera for a table's code, and the locations. The admins' tabs are downloaded by them only.
const { AdminHomeTabs } = staffPages(() => import('./admin'));

export function HomePage() {
  const t = useT();
  usePageTitle();
  const me = useMe();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [me?.user?.id], 15000);
  const act = me?.activity;
  // The sport, in the address: "← Back" from a location, and a reload, keep it.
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
  const list = (
    <>
      {!act?.booking && (
        <div className="scan">
          <ScanTableButton className="btn-big" />
          <p className="muted small">{t('home_scan_text')}</p>
          {!me?.user && (
            <p className="small">
              {t('home_welcome')} <Link to="/register">{t('auth_register')}</Link> · <Link to="/login">{t('auth_login')}</Link>
            </p>
          )}
        </div>
      )}
      <ErrorBox error={locs.error} />
      {!locs.data && !locs.error && <Loading />}
      {locs.data?.length === 0 && <p className="muted">{t('home_no_locations')}</p>}
      {sports.length > 1 && (
        <div className="chips" role="group" aria-label={t('home_sport_filter')}>
          {[undefined, ...sports].map((s) => (
            <button key={s ?? 'all'} type="button" className={`chip ${sport === s ? 'on' : ''}`} aria-pressed={sport === s} onClick={() => pickSport(s)}>
              {s ? <SportLabel sport={s} /> : t('home_sport_all')}
            </button>
          ))}
        </div>
      )}
      <div className="grid">
        {shown?.map((l) => (
          <Link key={l.id} to={`/l/${locKey(l.id)}`} state={fromHere(`/?tab=locations${sport ? `&sport=${sport}` : ''}`)} className={`card card-link tile ${l.cover ? 'has-cover' : ''}`}>
            {l.cover && <img className="cover" src={smallImgUrl(l.cover)} alt="" loading="lazy" />}
            <div className="tile-head">
              <h2>{l.name}</h2>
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
      {me?.user?.rankingShown && (
        <Link className="link-line self-start" to="/ranking">
          {t('feat_ranking')} →
        </Link>
      )}
      <OwnLocationCta />
    </>
  );

  return (
    <div className="stack">
      <h1>{t('nav_locations')}</h1>
      <InstallHint />
      {act?.intent && (
        <Card>
          <h2>{t('home_my_intent')}</h2>
          <p>
            <Link to={`/l/${locKey(act.intent.locationId)}?tab=intents`}>{act.intent.locationName}</Link> ·{' '}
            {t('loc_intent_row', { time: fmtTime(t, act.intent.at), length: fmtLength(t, act.intent.minutes) })}
          </p>
        </Card>
      )}
      {me?.user && <GamesToConfirm />}
      {me?.user?.role === 'admin' ? (
        <Suspense fallback={<Loading />}>
          <AdminHomeTabs locations={list} />
        </Suspense>
      ) : (
        list
      )}
    </div>
  );
}
