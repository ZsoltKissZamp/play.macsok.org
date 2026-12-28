// Where one can go, on every page: at the bottom of the screen on a phone, in the header on a wide
// one (base.css). Not on the page for the TV, nor on a poster.
import { type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useT } from '../i18n';
import { Avatar } from '../ui/components';
import { enterPath } from '../ui/components/Enter';
import { useScanTable } from '../ui/components/ScanTable';
import { useMe } from '../ui/lib/hooks';

type Part = 'home' | 'events' | 'admin' | 'profile';

/** Which of them a page belongs to: a table and the rankings are the locations'. */
export function partOf(pathname: string): Part | null {
  if (/^\/(events|my-events|e)(\/|$)/.test(pathname)) return 'events';
  if (/^\/(profile|me|login|register|forgot|reset)(\/|$)/.test(pathname)) return 'profile';
  if (/^\/admin(\/|$)/.test(pathname)) return 'admin';
  if (pathname === '/' || /^\/(l|t|ranking|new-location)(\/|$)/.test(pathname)) return 'home';
  return null;
}

const ICONS = {
  home: 'M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5z',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  events: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM4 10.5h16M8 3.5v4M16 3.5v4',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.7 3.7-5.5 7.5-5.5s6.7 1.8 7.5 5.5',
};

function Icon({ name, children }: { name: keyof typeof ICONS; children?: ReactNode }) {
  return (
    <span className="nav-icon">
      {children ?? (
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d={ICONS[name]} />
        </svg>
      )}
    </span>
  );
}

export function NavBar() {
  const t = useT();
  const me = useMe();
  const user = me?.user;
  const { pathname, search } = useLocation();
  const scan = useScanTable();
  if (/^\/e\/[^/]+\/(tv|poster)$/.test(pathname)) return null;
  // Logging in leads back to the page one is on.
  const next = /^\/(login|register|forgot|reset|verify)$/.test(pathname) ? (new URLSearchParams(search).get('next') ?? '/') : pathname + search;
  const part = partOf(pathname);
  const mine = me?.myEvents.length ?? 0;
  // The admins' page: on a phone it opens from the profile, which has its number then.
  const admin = user?.role === 'admin';
  const todo = me?.adminTodo ?? 0;
  const to = (p: Part, path: string) => ({
    to: path,
    'aria-current': part !== p && !(part === 'admin' && p === 'profile') ? undefined : pathname === path.split('?')[0] ? ('page' as const) : ('true' as const),
    // On its first page already: to the top of it.
    onClick: () => pathname === path && window.scrollTo(0, 0),
  });
  return (
    <>
      <nav className="nav-bar" aria-label={t('nav_main')}>
        <Link {...to('home', '/')}>
          <Icon name="home" />
          {t('nav_home')}
        </Link>
        <button type="button" aria-haspopup="dialog" onClick={scan.open}>
          <Icon name="scan" />
          {t('nav_scan')}
        </button>
        <Link {...to('events', '/events')}>
          <Icon name="events" />
          {t('nav_events')}
          {mine > 0 && (
            <>
              <span className="nav-count" aria-hidden>
                {mine}
              </span>
              <span className="sr-only">
                , {t('nav_my_events')}: {mine}
              </span>
            </>
          )}
        </Link>
        {admin && (
          <Link {...to('admin', '/admin')} className="nav-admin">
            {t('role_admin')}
            {todo > 0 && <span className="nav-count">{todo}</span>}
          </Link>
        )}
        {user ? (
          <Link {...to('profile', '/profile')} title={t('nav_profile_of', { name: user.name })} aria-label={t('nav_profile_of', { name: user.name }) + (todo ? `, ${t('role_admin')}: ${todo}` : '')}>
            <Icon name="profile">{user.avatarId && <Avatar id={user.avatarId} name={user.name} size={24} />}</Icon>
            <span className="nav-short">{t('profile_title')}</span>
            <span className="nav-name">{user.name}</span>
            {todo > 0 && <span className="nav-count nav-short">{todo}</span>}
          </Link>
        ) : (
          <Link {...to('profile', enterPath('login', next))}>
            <Icon name="profile" />
            {t('nav_login')}
          </Link>
        )}
      </nav>
      {scan.window}
    </>
  );
}
