import { OwnLocationCta } from '../OwnLocationCta';
import { locKey } from '../where';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LocationSummary } from '../../../shared/api';
import { api } from '../../api';
import { useT } from '../../i18n';
import { BarStatus, Card, ErrorBox, HiddenTag, Loading, SportCounts } from '../components';
import { imgUrl } from '../images';
import { fmtLength, fmtTime } from '../format';
import { useMe, usePoll } from '../hooks';
import { EventList } from './Event';
import { GamesToConfirm } from './Game';
import { scannedRoute } from '../links';
import { Scanner } from '../Scanner';
import { InstallHint } from '../InstallHint';

export function HomePage() {
  const t = useT();
  const me = useMe();
  const locs = usePoll(() => api<LocationSummary[]>('GET', '/locations'), [me?.user?.id], 15000);
  const act = me?.activity;
  const nav = useNavigate();
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  /** A scanned code: one of ours opens its page (a table, an event…), anything else is said so. */
  const scanned = (text: string) => {
    const route = scannedRoute(text);
    if (!route) return setScanError('home_scan_not_ours');
    setScanning(false);
    nav(route);
  };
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

      <EventList />

      <h2>{t('nav_locations')}</h2>
      <ErrorBox error={locs.error} />
      {!locs.data && !locs.error && <Loading />}
      {locs.data?.length === 0 && <p className="muted">{t('home_no_locations')}</p>}
      <div className="grid">
        {locs.data?.map((l) => (
          <Link key={l.id} to={`/l/${locKey(l.id)}`} className={`card card-link tile ${l.cover ? 'has-cover' : ''}`}>
            {l.cover && <img className="cover" src={imgUrl(l.cover)} alt="" loading="lazy" />}
            <div className="tile-head">
              <h3>{l.name}</h3>
              <HiddenTag isPublic={l.public} />
            </div>
            {l.address && <p className="muted small">{l.address}</p>}
            <SportCounts sports={l.sports} />
            <div className="tile-foot">
              <BarStatus open={l.barOpen} free={l.free} total={l.tables} />
              {l.intents > 0 && <span className="muted">{t('home_intents', { n: l.intents })}</span>}
            </div>
          </Link>
        ))}
      </div>
      <OwnLocationCta />
    </div>
  );
}
