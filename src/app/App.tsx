import { AtLocation } from '../ui/lib/where';
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { HashRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import type { MeRes } from '../../shared/api';
import { TERMS_VERSION } from '../../shared/account/legal';
import { RULES_VERSION } from '../../shared/types';
import { api, getMe, refreshMe, serverNow } from '../api';
import { LANGS, setLang, useT, type Lang } from '../i18n';
import { Avatar, Loading } from '../ui/components';
import { NotFound } from '../ui/components/NotFound';
import { pages, staffPages } from './lazyPages';
import { keepPush } from './push';
import { usePageStart } from './pageStart';
import { meDelay } from './status';
import { StatusStrip } from './StatusStrip';
import { pollDelay, useAction, useMe } from '../ui/lib/hooks';
import { ForgotPage, LoginPage, RegisterPage, ResetPage, VerifyPage } from '../ui/pages/account/Auth';
import { OldArchiveLink, MyEventsPage, EventPage, EventPosterPage } from '../ui/pages/event';
import { HomePage } from '../ui/pages/Home';
import { LocationPage } from '../ui/pages/location/Location';
import { enterPath } from '../ui/components/Enter';
import { FirstVisitNotice, LegalLinks, LegalPage, TermsGate } from '../ui/pages/info/Legal';
import { RulesPage } from '../ui/pages/info/Rules';
import { TablePage } from '../ui/pages/table';

// What players rarely (or never) open is downloaded when it is first opened.
const { NewOwnLocationPage } = staffPages(() => import('../ui/pages/admin'));
const { ConfirmLinkPage } = staffPages(() => import('../ui/pages/bar'));
const { FeedbackPage } = pages(() => import('../ui/pages/info/Feedback'));
const { ScreenPage, TournamentPage, TournamentWizardPage } = pages(() => import('../ui/pages/tournament'));
const { ProfilePage } = pages(() => import('../ui/pages/account/Profile'));
const { StatsPage } = pages(() => import('../ui/pages/account/Stats'));

/** `me`: the first look at who is logged in, under way since the start (main.tsx). */
export function App({ me }: { me: Promise<unknown> }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void me.then(() => setReady(true));
  }, [me]);
  return (
    <HashRouter>
      <Header />
      <main className="main">{ready ? <SafeGate /> : null}</main>
      <Footer />
      <FirstVisitNotice />
    </HashRouter>
  );
}

/**
 * A page that throws shows a message with a reload button, not a blank screen. Keyed by the
 * path, so going to another page (or back) tries again.
 */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error('play: page failed', e);
  }
  render() {
    return this.state.failed ? <Crashed /> : this.props.children;
  }
}

function Crashed() {
  const t = useT();
  return (
    <div className="card narrow stack">
      <p>{t('crash_text')}</p>
      <button className="btn btn-primary self-start" onClick={() => location.reload()}>
        {t('crash_reload')}
      </button>
    </div>
  );
}

function SafeGate() {
  const { pathname } = useLocation();
  usePageStart();
  return (
    <Boundary key={pathname}>
      <Gate />
    </Boundary>
  );
}

function Header() {
  const t = useT();
  const me = useMe();
  const user = me?.user;
  // No menu for locations, their bars and setup, nor the admins' parts: those are tabs of the home
  // page (the icon) and of a location's page, for who may see them.
  const { pathname, search } = useLocation();
  // Logging in leads back to the page one is on.
  const next = /^\/(login|register|forgot|reset|verify)$/.test(pathname) ? (new URLSearchParams(search).get('next') ?? '/') : pathname + search;
  // Straight to their only event ahead, or a choice. What goes on now is in the strip below.
  const myEvents = me?.myEvents ?? [];
  const only = myEvents.length === 1 ? `/e/${myEvents[0]}` : null;
  const onMine = !!only && pathname.startsWith(`${only}/`);
  useFreshMe(user?.id, me);
  return (
    <header className="top-bar no-print">
      <div className="top">
        <Link to="/" className="brand" aria-label={t('app_name')} title={t('app_name')}>
          <BrandIcon />
        </Link>
        <nav>
          {myEvents.length > 0 && (
            <NavLink to={only ?? '/my-events'} className={({ isActive }) => (isActive || onMine ? 'active' : undefined)}>
              {t(only ? 'nav_my_event' : 'nav_my_events')}
            </NavLink>
          )}
          {user ? (
            <NavLink to="/profile" className="nav-me" title={t('nav_profile_of', { name: user.name })} aria-label={t('nav_profile_of', { name: user.name })}>
              {user.avatarId && <Avatar id={user.avatarId} name={user.name} size={24} />}
              {user.name}
            </NavLink>
          ) : (
            <NavLink to={enterPath('login', next)}>{t('nav_login')}</NavLink>
          )}
        </nav>
      </div>
      <StatusStrip />
    </header>
  );
}

/**
 * Who is logged in and what goes on with them: looked up again on every page they go to, when the
 * app is looked at again, and now and then (the bar approves, a table frees up, a tournament starts).
 */
function useFreshMe(userId: string | undefined, me: MeRes | null) {
  const { pathname } = useLocation();
  const last = useRef(pathname);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    if (userId) void refreshMe().catch(() => undefined);
  }, [pathname, userId]);
  // Changes the moment the user begins to wait for somebody: not only after the long pause.
  const delay = meDelay(me, serverNow());
  useEffect(() => {
    if (!userId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    let failures = 0;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      await refreshMe().then(
        () => (failures = 0),
        () => failures++,
      );
    };
    const wait = () => {
      timer = setTimeout(() => void look().then(() => void (over || wait())), pollDelay(Math.min(delay, meDelay(getMe(), serverNow())), failures));
    };
    wait();
    const now = () => void look();
    document.addEventListener('visibilitychange', now);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', now);
    };
  }, [userId, delay]);
  useEffect(() => {
    if (userId) void keepPush(userId).catch(() => undefined);
  }, [userId]);
}

/**
 * The address of a page that is a tab now: old links, mails and bookmarks still find it. `to`: the
 * page (its :id from this address); `tab`: the one to open when the address names none. The rest
 * of the address stays.
 */
function Moved({ to, tab }: { to: string; tab?: string }) {
  const { id = '' } = useParams();
  const { search, state } = useLocation();
  const q = new URLSearchParams(search);
  if (tab && !q.get('tab')) q.set('tab', tab);
  const rest = q.toString();
  return <Navigate to={`${to.replace(':id', encodeURIComponent(id))}${rest ? `?${rest}` : ''}`} state={state} replace />;
}

/** Banners about the account, and the terms and rules gates before anything a player does. */
function Gate() {
  const me = useMe();
  const { pathname } = useLocation();
  const user = me?.user;
  const free = /^\/(profile|verify|reset|bar|c\/|login|register|forgot|terms|privacy|rules|feedback)/.test(pathname);
  if (user && user.termsVersion < TERMS_VERSION && !free) return <TermsGate />;
  if (user && user.rulesVersion < RULES_VERSION && !free) return <RulesPage />;
  return (
    <>
      <Banners />
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/l/:id" element={<AtLocation><LocationPage /></AtLocation>} />
          <Route path="/l/:id/photos" element={<Moved to="/l/:id" tab="photos" />} />
          <Route path="/t/:qr" element={<TablePage />} />
          <Route path="/events/past" element={<OldArchiveLink />} />
          <Route path="/my-events" element={<MyEventsPage />} />
          <Route path="/e/:id" element={<EventPage />} />
          <Route path="/e/:id/poster" element={<EventPosterPage />} />
          <Route path="/e/:id/tv" element={<ScreenPage />} />
          <Route path="/e/:id/edit" element={<Moved to="/e/:id" tab="edit" />} />
          <Route path="/e/:id/tournament/new" element={<TournamentWizardPage />} />
          <Route path="/e/:id/t/:tid" element={<TournamentPage />} />
          <Route path="/l/:id/events/new" element={<Moved to="/l/:id" tab="events" />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot" element={<ForgotPage />} />
          <Route path="/reset" element={<ResetPage />} />
          <Route path="/verify" element={<VerifyPage />} />
          <Route path="/rules" element={<RulesPage />} />
          <Route path="/terms" element={<LegalPage doc="terms" />} />
          <Route path="/privacy" element={<LegalPage doc="privacy" />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/feedback" element={<FeedbackPage />} />
          <Route path="/admin/feedback" element={<Moved to="/" tab="feedback" />} />
          <Route path="/me/stats" element={<StatsPage />} />
          <Route path="/bar" element={<Moved to="/" tab="locations" />} />
          <Route path="/bar/:id" element={<Moved to="/l/:id" tab="bar" />} />
          <Route path="/bar/:id/qr" element={<Moved to="/l/:id" tab="qr" />} />
          <Route path="/c/:token" element={<ConfirmLinkPage />} />
          <Route path="/manage" element={<Moved to="/" tab="locations" />} />
          <Route path="/new-location" element={<NewOwnLocationPage />} />
          <Route path="/admin" element={<Moved to="/" />} />
          <Route path="/admin/users" element={<Moved to="/" tab="users" />} />
          <Route path="/admin/l/:id" element={<Moved to="/l/:id" tab="details" />} />
          <Route path="/admin/l/:id/qr" element={<Moved to="/l/:id" tab="qr" />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}

function Banners() {
  const t = useT();
  const me = useMe();
  const { busy, run } = useAction();
  const [sent, setSent] = useState(false);
  const { pathname } = useLocation();
  const user = me?.user;
  if (!user) return null;
  return (
    <div className="no-print">
      {user.banned && <div className="alert alert-danger">{t('banned_banner')}</div>}
      {/* The table's page says it itself, in the place of the booking. */}
      {!user.verified && !pathname.startsWith('/t/') && (
        <div className="alert alert-warn row">
          <span>{t('verify_banner', { email: user.email })}</span>
          {sent ? (
            <span className="muted">{t('verify_sent')}</span>
          ) : (
            <button className="btn btn-sm" disabled={busy} onClick={() => run(() => api('POST', '/auth/resend')).then(() => setSent(true))}>
              {t('verify_resend')}
            </button>
          )}
        </div>
      )}
      {(me.activity?.overdueBalls ?? 0) > 0 && <div className="alert alert-danger">{t('overdue_banner')}</div>}
    </div>
  );
}

/** "Feedback", remembering the page it was opened from (the admins see it with the message). */
function FeedbackLink() {
  const t = useT();
  const { pathname } = useLocation();
  if (pathname.startsWith('/feedback')) return null;
  return <Link to={`/feedback?from=${encodeURIComponent(pathname)}`}>💬 {t('fb_button')}</Link>;
}

function Footer() {
  const t = useT();
  const me = useMe();
  // The same links for everyone (here only, not repeated on the pages); the language for
  // logged-in users is on their profile page.
  return (
    <footer className="foot no-print">
      {me?.user ? (
        <FeedbackLink />
      ) : (
        <select name="lang" aria-label={t('profile_lang')} value={t.lang} onChange={(e) => void setLang(e.target.value as Lang)}>
          {LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      )}
      <Link to="/rules">{t('rules_title')}</Link>
      <LegalLinks />
      <a href="https://macsok.org">macsok.org</a>
    </footer>
  );
}

/** The app's icon (a table seen from above), in the look's table colour. */
function BrandIcon() {
  return (
    <svg className="brand-icon" viewBox="0 0 64 64" width="36" height="36" aria-hidden>
      <rect x="6" y="14" width="52" height="36" rx="5" className="brand-table" />
      <path d="M32 14v36" className="brand-line" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="7" fill="none" className="brand-line" strokeWidth="2.5" />
      <circle cx="41.5" cy="26" r="4" className="brand-ball" />
    </svg>
  );
}
