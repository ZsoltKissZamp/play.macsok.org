// Small parts the event pages share: links, words, the podium.
import { Link } from 'react-router-dom';
import type { Placing } from '../../../../shared/api';
import type { EventMode, EventStatus, EventType, TeamForm } from '../../../../shared/types';
import { type Key, type T, useT } from '../../../i18n';
import { Card } from '../../components';
import { fmtDateTime, fmtTime } from '../../lib/format';

/** The link in an event's QR code; with the invitation's secret, its invitation link. */
export const eventLink = (id: string, invite?: string) =>
  `${location.origin}/?e=${encodeURIComponent(id)}${invite ? `&i=${encodeURIComponent(invite)}` : ''}`;

export const evTypeKey = (x: EventType) => `ev_type_${x}` as Key;
export const teamKey = (x: TeamForm) => `ev_team_${x}` as Key;
export const modeKey = (x: EventMode) => `ev_mode_${x}` as Key;
export const statusKey = (x: EventStatus) => `ev_status_${x}` as Key;

/** 12 Dec 19:00–23:00 (the end with its date when it is another day); with no end given, 12 Dec 19:00–until closed. */
export function fmtSpan(t: T, from: number, to: number, open = false) {
  if (open) return `${fmtDateTime(t, from)}–${t('ev_until_closed')}`;
  const sameDay = new Date(from).toDateString() === new Date(to).toDateString();
  return `${fmtDateTime(t, from)}–${sameDay ? fmtTime(t, to) : fmtDateTime(t, to)}`;
}

export function StatusBadge({ status, announced = false }: { status: EventStatus; announced?: boolean }) {
  const t = useT();
  if (status === 'published') return null;
  if (status === 'draft' && announced) return <span className="badge badge-pending">{t('ev_announced')}</span>;
  const cls = status === 'cancelled' ? 'badge-locked' : status === 'draft' ? 'badge-pending' : 'badge-closed';
  return <span className={`badge ${cls}`}>{t(statusKey(status))}</span>;
}

export function countLine(t: T, e: { registered: number; waitlist: number; capacity: number | null }) {
  const n = e.capacity === null ? t('ev_count', { n: e.registered }) : t('ev_count_of', { n: e.registered, max: e.capacity });
  return e.waitlist ? `${n} · ${t('ev_waitlist_n', { n: e.waitlist })}` : n;
}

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
