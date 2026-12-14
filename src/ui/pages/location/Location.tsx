// A location, for its visitors: its tables, events, and who is coming, in tabs.
import { BarAlert, HoursCard } from '../../components/Hours';
import { Tabs } from '../../components/Tabs';
import { locKey, useLocId } from '../../lib/where';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocationView } from '../../../../shared/api';
import { INTENT_MINUTES, type IntentMinutes } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { BackLink, Card, ErrorBox, Gallery, HiddenBadge, Loading, TableDetails, UnofficialTag, StateBadge } from '../../components';
import { fmtLength, fmtTime, lockKey } from '../../lib/format';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { EventList } from '../event';
import { RankingCard } from './Ranking';

type Res = { location: LocationView; serverNow: number };

export function LocationPage() {
  const t = useT();
  const id = useLocId();
  const me = useMe();
  const res = usePoll(() => api<Res>('GET', `/locations/${id}`), [id, me?.user?.id], 15000);
  const act = useAction();
  const loc = res.data?.location;
  // A lost connection leaves what is there (a half-filled form too); a location that is gone goes.
  if (res.error && (!loc || res.error === 'err_not_found')) return <ErrorBox error={res.error} />;
  if (!loc) return <Loading />;
  const mine = loc.intents.find((i) => i.mine);
  // An admin may do both anywhere; a local admin both, a bar user the bar, at their own locations.
  const admin = me?.user?.role === 'admin';
  const canEdit = admin || !!me?.manageOf.includes(loc.id);
  const canBar = admin || !!me?.barOf.includes(loc.id);

  return (
    <div className="stack">
      <BackLink to="/?tab=locations" />
      <ErrorBox error={res.error} />
      <div className="row between">
        <div>
          <h1>
            {loc.name} <HiddenBadge isPublic={loc.public} /> <UnofficialTag official={loc.official} />
          </h1>
          {loc.address && <p className="muted">{loc.address}</p>}
        </div>
        {(canEdit || canBar) && (
          <div className="row">
            {canBar && (
              <Link className="btn" to={`/bar/${locKey(loc.id)}`}>
                {t('nav_bar')}
              </Link>
            )}
            {canEdit && (
              <Link className="btn" to={`/admin/l/${locKey(loc.id)}`}>
                {t('loc_edit')}
              </Link>
            )}
          </div>
        )}
      </div>
      <Gallery ids={loc.photos} alt={loc.name} />
      {loc.photosHidden && !me?.user && (
        <p className="muted small">
          {t('photos_login')} <Link to={`/login?next=/l/${locKey(id)}`}>{t('auth_login')}</Link>
        </p>
      )}
      <BarAlert loc={loc} />

      <Tabs
        key={id}
        tabs={[
          {
            id: 'tables',
            label: t('loc_tables'),
            content: (
              <>
                <div className="grid">
                  {loc.tables.map((tb) => (
                    <Card key={tb.id}>
                      <div className="row between">
                        <h3>{tb.name}</h3>
                        <StateBadge state={tb.state} />
                      </div>
                      <p className="muted small">
                        {tb.state === 'busy' && tb.endsAt && t('loc_free_at', { time: fmtTime(t, tb.endsAt) })}
                        {tb.state === 'locked' && tb.lockReason && t(lockKey(tb.lockReason))}
                        {tb.lockNote && tb.eventId && ` – ${tb.lockNote}`}
                        {tb.state !== 'locked' && tb.eventSoon && t('t_event_soon_short', { time: fmtTime(t, tb.eventSoon.at) })}
                        {tb.queue > 0 && ` · ${t('loc_queue_n', { n: tb.queue })}`}
                      </p>
                      <TableDetails table={tb} />
                      {tb.photos && <Gallery ids={tb.photos} alt={tb.name} small />}
                    </Card>
                  ))}
                </div>

                {loc.hours && <HoursCard hours={loc.hours} />}

                {me?.user && loc.features.ranking && <RankingCard id={loc.id} />}
              </>
            ),
          },
          { id: 'events', label: t('ev_title'), content: <EventList locationId={loc.id} /> },
          {
            id: 'intents',
            label: t('loc_intents'),
            count: loc.intents.length,
            content: (
              <>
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
        ]}
      />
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
