import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox } from '../../components';
import { enterPath, type EnterState } from '../../components/Enter';
import { useAction, useMe, usePageTitle } from '../../lib/hooks';
import { forgetReturn, insidePath, keepReturn, readReturn } from '../../../app/afterVerify';
import { signupSource } from '../../../app/source';
import { allChosen, LegalChecks, NO_CHOICE } from '../info/Legal';
import { Icon } from '../../components/Icon';

/** Messenger, Facebook, Instagram…: Google refuses to log in inside their built-in browsers. */
const inAppBrowser = () => /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|; wv\)/.test(navigator.userAgent);

/** "Continue with Google" (when the server has it), then "or" before the form. */
function GoogleLogin({ next }: { next: string }) {
  const t = useT();
  const me = useMe();
  const [q] = useSearchParams();
  const failed = q.get('error') === 'err_google';
  const src = signupSource();
  if (!me?.google) return null;
  return (
    <>
      {failed && <ErrorBox error="err_google" />}
      <a className="btn btn-big btn-google" href={`/api/auth/google/start?next=${encodeURIComponent(next)}&lang=${t.lang}${src ? `&src=${encodeURIComponent(src)}` : ''}`}>
        <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        {t('auth_google')}
      </a>
      {inAppBrowser() && <p className="muted small">{t('auth_google_in_app')}</p>}
      <div className="or">
        <span>{t('auth_or')}</span>
      </div>
    </>
  );
}

/** Where to go after logging in: only paths inside the app. */
function useNext() {
  const [q] = useSearchParams();
  const next = q.get('next') ?? '/';
  return insidePath(next) ? next : '/';
}

/** What the page before told: where they go on to, and the email typed on the other form. */
function useEnterState(): EnterState {
  const s = (useLocation().state ?? {}) as Record<keyof EnterState, unknown>;
  const text = (x: unknown) => (typeof x === 'string' && x ? x : undefined);
  return { goal: text(s.goal), email: text(s.email) };
}

/** Above both forms: one or the other (the email typed goes along), and what comes after it. */
function EnterHead({ page, next, goal, email }: { page: 'login' | 'register'; next: string; goal?: string; email: string }) {
  const t = useT();
  const state: EnterState = { goal, email };
  const way = (to: 'login' | 'register') => (
    <Link to={enterPath(to, next)} state={state} replace aria-current={to === page ? 'page' : undefined}>
      {t(`auth_${to}`)}
    </Link>
  );
  return (
    <>
      <h1 className="sr-only">{t(`auth_${page}`)}</h1>
      <nav className="enter-switch" aria-label={`${t('auth_login')} / ${t('auth_register')}`}>
        {way('login')}
        {way('register')}
      </nav>
      {goal && <p className="muted">{t('auth_then', { name: goal })}</p>}
    </>
  );
}

export function LoginPage() {
  const t = useT();
  usePageTitle(t('auth_login'));
  const nav = useNavigate();
  const next = useNext();
  const from = useEnterState();
  const [email, setEmail] = useState(from.email ?? '');
  const [password, setPassword] = useState('');
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.run(() => api('POST', '/auth/login', { email, password })).then((r) => r && nav(next, { replace: true }));
  };
  return (
    <Card className="narrow">
      <EnterHead page="login" next={next} goal={from.goal} email={email} />
      <GoogleLogin next={next} />
      <form className="stack" onSubmit={submit}>
        <label>
          {t('auth_email')}
          <input name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t('auth_password')}
          <input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <ErrorBox error={act.error} />
        <button className="btn btn-primary btn-big" disabled={act.busy}>
          {t('auth_login')}
        </button>
      </form>
      <p>
        <Link className="link-line" to="/forgot">{t('auth_forgot')}</Link>
      </p>
    </Card>
  );
}

export function RegisterPage() {
  const t = useT();
  usePageTitle(t('auth_register'));
  const nav = useNavigate();
  const next = useNext();
  const from = useEnterState();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(from.email ?? '');
  const [password, setPassword] = useState('');
  const [legal, setLegal] = useState(NO_CHOICE);
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act
      .run(() => api('POST', '/auth/register', { name, email, password, lang: t.lang, source: signupSource(), acceptTerms: legal.terms && legal.privacy, ageOk: legal.age }))
      .then((r) => {
        if (!r) return;
        keepReturn({ path: next, name: from.goal });
        nav(next, { replace: true }); // the rules gate comes first
      });
  };
  return (
    <Card className="narrow">
      <EnterHead page="register" next={next} goal={from.goal} email={email} />
      <GoogleLogin next={next} />
      <form className="stack" onSubmit={submit}>
        <label>
          {t('auth_name')}
          <input name="name" autoComplete="name" required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <span className="hint">{t('auth_name_hint')}</span>
        </label>
        <label>
          {t('auth_email')}
          <input name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t('auth_password')}
          <input name="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="hint">{t('auth_password_hint')}</span>
        </label>
        <LegalChecks value={legal} onChange={setLegal} />
        <ErrorBox error={act.error} />
        <button className="btn btn-primary btn-big" disabled={act.busy || !allChosen(legal)}>
          {t('auth_register')}
        </button>
      </form>
    </Card>
  );
}

export function ForgotPage() {
  const t = useT();
  usePageTitle(t('auth_forgot'));
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const act = useAction();
  return (
    <Card className="narrow">
      <h1>{t('auth_forgot')}</h1>
      {sent ? (
        <p>{t('auth_forgot_sent')}</p>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run(() => api('POST', '/auth/forgot', { email })).then((r) => r && setSent(true));
          }}
        >
          <p className="muted">{t('auth_forgot_text')}</p>
          <label>
            {t('auth_email')}
            <input autoComplete="email" name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <ErrorBox error={act.error} />
          <button className="btn btn-primary" disabled={act.busy}>
            {t('auth_forgot_send')}
          </button>
        </form>
      )}
    </Card>
  );
}

export function ResetPage() {
  const t = useT();
  usePageTitle(t('auth_reset_title'));
  const nav = useNavigate();
  const [q] = useSearchParams();
  const [password, setPassword] = useState('');
  const act = useAction();
  return (
    <Card className="narrow">
      <h1>{t('auth_reset_title')}</h1>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(() => api('POST', '/auth/reset', { token: q.get('token'), password })).then((r) => r && nav('/', { replace: true }));
        }}
      >
        <label>
          {t('auth_new_password')}
          <input name="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="hint">{t('auth_password_hint')}</span>
        </label>
        <ErrorBox error={act.error} />
        <button className="btn btn-primary" disabled={act.busy}>
          {t('save')}
        </button>
      </form>
    </Card>
  );
}

export function VerifyPage() {
  const t = useT();
  const [q] = useSearchParams();
  const act = useAction();
  const [done, setDone] = useState(false);
  const title = done ? t('auth_verified') : act.error ? t('err_page_title') : t('auth_verifying');
  usePageTitle(title);
  const once = useRef(false);
  // The table (or another page) they were at when they were asked to confirm it.
  const [back] = useState(() => readReturn());
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    void act.run(() => api('POST', '/auth/verify', { token: q.get('token') })).then((r) => r && setDone(true));
  }, [act, q]);
  return (
    <Card className="narrow">
      <h1>
        {done && <Icon name="check" />} {title}
      </h1>
      <ErrorBox error={act.error} />
      {done && back && (
        <Link className="btn btn-primary btn-big" to={back.path} onClick={forgetReturn}>
          {back.name ? t('verify_back', { name: back.name }) : t('verify_go_on')}
        </Link>
      )}
      <Link className="link-line" to="/?tab=locations">{t('nav_locations')}</Link>
    </Card>
  );
}
