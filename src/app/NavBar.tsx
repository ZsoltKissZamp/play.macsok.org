// Where one can go, on every page: at the bottom of the screen on a phone, in the header on a wide
// one (base.css). Not on the page for the TV, nor on a poster.
import { Link, useLocation } from 'react-router-dom';
import { useT } from '../i18n';
import { Avatar } from '../ui/components';
import { enterPath } from '../ui/components/Enter';
import { useScanTable } from '../ui/components/ScanTable';
import { useMe } from '../ui/lib/hooks';
import { Icon } from '../ui/components/Icon';

type Part = 'home' | 'events' | 'admin' | 'profile';

/** Which of them a page belongs to: a table and the rankings are the locations'. */
export function partOf(pathname: string): Part | null {
  if (/^\/(events|my-events|e)(\/|$)/.test(pathname)) return 'events';
  if (/^\/(profile|me|login|register|forgot|reset)(\/|$)/.test(pathname)) return 'profile';
  if (/^\/admin(\/|$)/.test(pathname)) return 'admin';
  if (pathname === '/' || /^\/(l|t|ranking|new-location)(\/|$)/.test(pathname)) return 'home';
  return null;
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
          <span className="nav-icon">
            <Icon name="home" />
          </span>
          {t('nav_home')}
        </Link>
        <button type="button" aria-haspopup="dialog" onClick={scan.open}>
          <span className="nav-icon">
            <Icon name="scan" />
          </span>
          {t('nav_scan')}
        </button>
        <Link {...to('events', '/events')}>
          <span className="nav-icon">
            <Icon name="events" />
          </span>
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
            <span className="nav-icon">{user.avatarId ? <Avatar id={user.avatarId} name={user.name} size={24} /> : <Icon name="profile" />}</span>
            <span className="nav-short">{t('profile_title')}</span>
            <span className="nav-name">{user.name}</span>
            {todo > 0 && <span className="nav-count nav-short">{todo}</span>}
          </Link>
        ) : (
          <Link {...to('profile', enterPath('login', next))}>
            <span className="nav-icon">
              <Icon name="profile" />
            </span>
            {t('nav_login')}
          </Link>
        )}
      </nav>
      {scan.window}
    </>
  );
}
