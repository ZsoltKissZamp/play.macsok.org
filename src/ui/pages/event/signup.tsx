// The visitor's part of the event page: interest, sign-up, check-in, the partner.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { PlayEventView } from '../../../../shared/api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Card } from '../../components';
import { EnterButtons } from '../../components/Enter';
import { Icon } from '../../components/Icon';

export type Send = (method: 'POST' | 'PATCH' | 'DELETE', sub: string, body?: unknown) => Promise<unknown>;

/**
 * The page's main button. On a phone, once it has scrolled out of the window, `again` takes its place
 * at the bottom (called with what brings the original back into sight).
 */
function StaysInReach({ children, again }: { children: ReactNode; again: (show: () => void) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Under the header and the navigation it is out of sight too. On a tab that is not open it has no size: it was not scrolled away.
    const seen = new IntersectionObserver(([e]) => setAway(!e.isIntersecting && e.boundingClientRect.height > 0), { rootMargin: '-56px 0px -56px' });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const show = () => {
    ref.current?.scrollIntoView({ block: 'center' });
    ref.current?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
  };
  return (
    <>
      <div className="stack" ref={ref}>
        {children}
      </div>
      {away && <div className="in-reach no-print">{again(show)}</div>}
    </>
  );
}

/** An announced draft (PLAN.md 18): "I'm interested", signed up automatically when it opens. */
export function Interest({ ev, loginPath, loggedIn, busy, onSend }: { ev: PlayEventView; loginPath: string; loggedIn: boolean; busy: boolean; onSend: Send }) {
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
        <EnterButtons next={loginPath} goal={ev.name} />
      ) : ev.myInterest ? (
        <>
          <div className="alert alert-ok"><Icon name="star" /> {t('ev_interested_yes')}</div>
          <button className="btn" disabled={busy} onClick={() => onSend('DELETE', '/interest')}>
            {t('ev_interest_off')}
          </button>
        </>
      ) : (
        ev.interestOpen && (
          <button className="btn btn-primary btn-big" disabled={busy} onClick={() => onSend('POST', '/interest')}>
            <Icon name="star" /> {t('ev_interest')}
          </button>
        )
      )}
    </Card>
  );
}

export function Signup({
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
  const ask = useAsk();
  const leave = () => void onSend('DELETE', '/register');
  const mine = ev.me;
  const join = () => onSend('POST', '/register', invite ? { invite } : {});
  if (!loggedIn)
    return (
      <Card className="card-accent">
        <p>{ev.registrationOpen ? t('ev_login_to_join') : t('ev_reg_closed')}</p>
        {ev.registrationOpen && (
          <StaysInReach again={(show) => <button type="button" className="btn btn-primary btn-big" onClick={show}>{t('ev_join')}</button>}>
            <EnterButtons next={loginPath} goal={ev.name} />
          </StaysInReach>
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
            <button className="btn btn-big" disabled={busy} onClick={() => ask({ text: t('ev_decline_confirm'), yes: t('ev_decline'), danger: true, onYes: leave })}>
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
          <div className="alert alert-ok"><Icon name="check" /> {t('ev_checked_in')}</div>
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
          <button className="btn btn-sm btn-ghost self-start" disabled={busy} onClick={() => ask({ text: t('ev_leave_confirm'), yes: t('ev_leave'), danger: true, onYes: leave })}>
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
  const button = (
    <button type="button" className="btn btn-primary btn-big" disabled={busy} onClick={join}>
      {full ? t('ev_join_waitlist') : t('ev_join')}
    </button>
  );
  return (
    <Card className="card-accent">
      {ev.invited && <h2>{t('ev_invited_title')}</h2>}
      {full && <p>{t('ev_full')}</p>}
      <StaysInReach again={() => button}>{button}</StaysInReach>
    </Card>
  );
}
