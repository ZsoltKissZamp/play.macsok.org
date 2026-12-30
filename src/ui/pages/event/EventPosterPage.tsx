// The printed poster with the event's QR code.
import { useParams, useSearchParams } from 'react-router-dom';
import type { PlayEventRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Button, BackLink, Loading, Qr } from '../../components';
import { PageError } from '../../components/NotFound';
import { usePageTitle, usePoll } from '../../lib/hooks';
import { eventLink, evTypeKey, fmtSpan } from './common';

export function EventPosterPage() {
  const t = useT();
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const res = usePoll(() => api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}`), [id], 0);
  usePageTitle(res.data?.event.name);
  if (res.error) return <PageError error={res.error} why={t('ev_not_found')} />;
  if (!res.data) return <Loading />;
  const ev = res.data.event;
  // The invitation poster (organizers only): its QR code lets anyone with it sign up.
  const invite = params.get('invite') ? ev.inviteToken : undefined;
  return (
    <div className="stack poster-page">
      <div className="row no-print">
        <BackLink to={`/e/${ev.id}`} />
        <Button kind="primary" size="dense" onClick={() => print()}>
          {t('print')}
        </Button>
      </div>
      <div className="poster">
        <div className="sticker-brand">
          MACSOK <span>Play</span>
        </div>
        <p className="poster-type">{t(evTypeKey(ev.type))}</p>
        <h1 className="poster-name">{ev.name}</h1>
        <p className="poster-when">{fmtSpan(t, ev.tz, ev.startsAt, ev.endsAt, ev.endOpen)}</p>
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
