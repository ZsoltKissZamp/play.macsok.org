import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api';
import { useT } from '../../i18n';
import { Card, ErrorBox } from '../components';
import { useAction } from '../hooks';

/** Where to go after logging in: only paths inside the app. */
function useNext() {
  const [q] = useSearchParams();
  const next = q.get('next') ?? '/';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export function LoginPage() {
  const t = useT();
  const nav = useNavigate();
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act.run(() => api('POST', '/auth/login', { email, password })).then((r) => r && nav(next, { replace: true }));
  };
  return (
    <Card className="narrow">
      <h1>{t('auth_login')}</h1>
      <form className="stack" onSubmit={submit}>
        <label>
          {t('auth_email')}
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t('auth_password')}
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <ErrorBox error={act.error} />
        <button className="btn btn-primary btn-big" disabled={act.busy}>
          {t('auth_login')}
        </button>
      </form>
      <p>
        {t('auth_no_account')} <Link to={`/register?next=${encodeURIComponent(next)}`}>{t('auth_register')}</Link>
      </p>
      <p>
        <Link to="/forgot">{t('auth_forgot')}</Link>
      </p>
    </Card>
  );
}

export function RegisterPage() {
  const t = useT();
  const nav = useNavigate();
  const next = useNext();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act
      .run(() => api('POST', '/auth/register', { name, email, password, lang: t.lang }))
      .then((r) => r && nav(next, { replace: true })); // the rules gate comes first
  };
  return (
    <Card className="narrow">
      <h1>{t('auth_register')}</h1>
      <form className="stack" onSubmit={submit}>
        <label>
          {t('auth_name')}
          <input autoComplete="name" required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <span className="hint">{t('auth_name_hint')}</span>
        </label>
        <label>
          {t('auth_email')}
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t('auth_password')}
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <span className="hint">{t('auth_password_hint')}</span>
        </label>
        <ErrorBox error={act.error} />
        <button className="btn btn-primary btn-big" disabled={act.busy}>
          {t('auth_register')}
        </button>
      </form>
      <p>
        {t('auth_have_account')} <Link to={`/login?next=${encodeURIComponent(next)}`}>{t('auth_login')}</Link>
      </p>
    </Card>
  );
}

export function ForgotPage() {
  const t = useT();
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
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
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
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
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
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    void act.run(() => api('POST', '/auth/verify', { token: q.get('token') })).then((r) => r && setDone(true));
  }, [act, q]);
  return (
    <Card className="narrow">
      {done ? <h2>{t('auth_verified')}</h2> : act.error ? <ErrorBox error={act.error} /> : <p>{t('auth_verifying')}</p>}
      <Link to="/">{t('nav_locations')}</Link>
    </Card>
  );
}
