// The two ways in, side by side: for who is new, and for who has an account. Both lead back to where
// they were asked (the table of the QR code, the event).
import { Link } from 'react-router-dom';
import { useT } from '../../i18n';

/** What the login and sign-up pages are told besides the address. Not in it: anybody could write it there. */
export interface EnterState {
  /** The name of what they go on to: the table's, the event's. */
  goal?: string;
  /** Typed on the other form already. */
  email?: string;
}

export const enterPath = (page: 'login' | 'register', next: string) => `/${page}${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`;

export function EnterButtons({ next, goal }: { next: string; goal?: string }) {
  const t = useT();
  const state: EnterState = { goal };
  return (
    <div className="enter">
      <Link className="btn btn-primary btn-big" to={enterPath('register', next)} state={state}>
        {t('auth_no_account')}
      </Link>
      <Link className="btn btn-big" to={enterPath('login', next)} state={state}>
        {t('auth_have_account')}
      </Link>
    </div>
  );
}
