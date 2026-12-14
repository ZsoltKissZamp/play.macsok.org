import { AtLocation, locKey } from '../ui/lib/where';
import { Component, Suspense, useEffect, useState, type ReactNode } from 'react';
import { HashRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { TERMS_VERSION } from '../../shared/account/legal';
import { RULES_VERSION } from '../../shared/types';
import { api, refreshMe } from '../api';
import { LANGS, setLang, useT, type Key, type Lang } from '../i18n';
import { Avatar, Loading } from '../ui/components';
import { pages } from './lazyPages';
import { keepPush } from './push';
import { useAction, useMe } from '../ui/lib/hooks';
import { ForgotPage, LoginPage, RegisterPage, ResetPage, VerifyPage } from '../ui/pages/account/Auth';
import { OldArchiveLink, MyEventsPage, NOW_KEYS, nowPath, EventFormPage, EventPage, EventPosterPage } from '../ui/pages/event';
import { HomePage } from '../ui/pages/Home';
import { LocationPage } from '../ui/pages/location/Location';
import { FirstVisitNotice, LegalLinks, LegalPage, TermsGate } from '../ui/pages/info/Legal';
import { RulesPage } from '../ui/pages/info/Rules';
import { TablePage } from '../ui/pages/table';

// What players rarely (or never) open is downloaded when it is first opened.
const { AdminHomePage, AdminLocationPage, ManagePage, NewOwnLocationPage } = pages(() => import('../ui/pages/admin'));
const { BarListPage, BarPage, ConfirmLinkPage } = pages(() => import('../ui/pages/bar'));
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
  const manages = me?.manageOf ?? [];
  const localAdmin = user?.role !== 'admin' && manages.length > 0;
  const barsOnly = (me?.barOf ?? []).filter((id) => !localAdmin || !manages.includes(id));
  // On one of their locations' setup or bar pages, the local admin's "Admin" stays lit.
  const { pathname, search } = useLocation();
  const at = pathname.match(/^\/(?:admin\/l|bar)\/([^/]+)/)?.[1];
  const onManaged = !!at && manages.includes(at);
  // First what they are playing in now, else the events ahead: straight to the only one, or a choice.
  const myNow = me?.myNow ?? [];
  const myEvents = me?.myEvents ?? [];
  const mine: Array<{ to: string; label: Key }> = myNow.length
    ? myNow.map((x) => ({ to: nowPath(x), label: NOW_KEYS[x.kind] }))
    : myEvents.map((id) => ({ to: `/e/${id}`, label: 'nav_my_event' }));
  const onMine = mine.some((x) => pathname === x.to || pathname.startsWith(`${x.to}/`));
  // An organizer may add or remove them, tournaments start, bookings end: looked up again now and then.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    void keepPush(userId).catch(() => undefined);
    const refresh = () => void (document.visibilityState === 'visible' && refreshMe().catch(() => undefined));
    const timer = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId]);
  return (
    <header className="top no-print">
      <Link to="/" className="brand" aria-label={t('app_name')} title={t('app_name')}>
        <BrandIcon />
      </Link>
      <nav>
        {mine.length > 0 && (
          <NavLink to={mine.length === 1 ? mine[0].to : '/my-events'} className={({ isActive }) => (isActive || onMine ? 'active' : undefined)}>
            {t(mine.length === 1 ? mine[0].label : myNow.length ? 'nav_my_now' : 'nav_my_events')}
          </NavLink>
        )}
        {/* Bar users: straight to their bar, or a choice. A local admin's bars are on their Admin page. */}
        {barsOnly.length > 0 && <NavLink to={barsOnly.length === 1 ? `/bar/${locKey(barsOnly[0])}` : '/bar'}>{t('nav_bar')}</NavLink>}
        <Link to="/?tab=locations" className={pathname === '/' && new URLSearchParams(search).get('tab') === 'locations' ? 'active' : undefined}>
          {t('nav_locations')}
        </Link>
        {localAdmin && (
          <NavLink to="/manage" className={({ isActive }) => (isActive || onManaged ? 'active' : undefined)}>
            {t('nav_admin')}
          </NavLink>
        )}
        {user?.role === 'admin' && <NavLink to="/admin">{t('nav_admin')}</NavLink>}
        {user ? (
          <NavLink to="/profile" className="nav-me" title={t('nav_profile_of', { name: user.name })} aria-label={t('nav_profile_of', { name: user.name })}>
            {user.avatarId && <Avatar id={user.avatarId} name={user.name} size={24} />}
            {user.name}
          </NavLink>
        ) : (
          <NavLink to="/login">{t('nav_login')}</NavLink>
        )}
      </nav>
    </header>
  );
}

/** The address of a page that is a tab now: old links and mails still find it. */
function ToTab({ of, tab }: { of: string; tab: string }) {
  const { id } = useParams();
  return <Navigate to={`${of}${id ? `/${encodeURIComponent(id)}` : ''}?tab=${tab}`} replace />;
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
          <Route path="/l/:id/photos" element={<ToTab of="/bar" tab="photos" />} />
          <Route path="/t/:qr" element={<TablePage />} />
          <Route path="/events/past" element={<OldArchiveLink />} />
          <Route path="/my-events" element={<MyEventsPage />} />
          <Route path="/e/:id" element={<EventPage />} />
          <Route path="/e/:id/poster" element={<EventPosterPage />} />
          <Route path="/e/:id/tv" element={<ScreenPage />} />
          <Route path="/e/:id/edit" element={<EventFormPage />} />
          <Route path="/e/:id/tournament/new" element={<TournamentWizardPage />} />
          <Route path="/e/:id/t/:tid" element={<TournamentPage />} />
          <Route path="/l/:id/events/new" element={<AtLocation><EventFormPage /></AtLocation>} />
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
          <Route path="/admin/feedback" element={<ToTab of="/admin" tab="feedback" />} />
          <Route path="/me/stats" element={<StatsPage />} />
          <Route path="/bar" element={<BarListPage />} />
          <Route path="/bar/:id" element={<AtLocation><BarPage /></AtLocation>} />
          <Route path="/bar/:id/qr" element={<ToTab of="/bar" tab="qr" />} />
          <Route path="/c/:token" element={<ConfirmLinkPage />} />
          <Route path="/manage" element={<ManagePage />} />
          <Route path="/new-location" element={<NewOwnLocationPage />} />
          <Route path="/admin" element={<AdminHomePage />} />
          <Route path="/admin/users" element={<ToTab of="/admin" tab="users" />} />
          <Route path="/admin/l/:id" element={<AtLocation><AdminLocationPage /></AtLocation>} />
          <Route path="/admin/l/:id/qr" element={<ToTab of="/admin/l" tab="qr" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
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
  const user = me?.user;
  if (!user) return null;
  return (
    <div className="no-print">
      {user.banned && <div className="alert alert-danger">{t('banned_banner')}</div>}
      {!user.verified && (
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
