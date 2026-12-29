// The user's own page: their results first, then the settings and their data.
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { MeRes } from '../../../../shared/api';
import { api, ApiError } from '../../../api';
import { LANGS, setLang, useT, type Lang } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Avatar, Card, ErrorBox, PhotoButton } from '../../components';
import { toJpeg } from '../../lib/images';
import { useAction, useMe, usePageTitle } from '../../lib/hooks';
import { MeSwitches } from '../../components/MeSwitches';
import { PushCard } from '../../components/Push';
import { Tabs } from '../../components/Tabs';
import { disablePush } from '../../../app/push';
import { StatsCard } from './Stats';
import { RankingSettings } from '../location/Ranking';
import { THEMES, type Theme } from '../../../../shared/types';
import { getTheme, setTheme } from '../../../app/theme';
import type { Key } from '../../../i18n';
import { LOG_RETENTION_DAYS } from '../../../../shared/account/legal';
import { Icon } from '../../components/Icon';

/** Who they are, then what they come for: their results; what is set rarely, and their data, on tabs. */
export function ProfilePage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const user = me?.user;
  const act = useAction();
  usePageTitle(t('profile_title'));
  if (!user) return <Navigate to="/login?next=/profile" replace />;
  return (
    <div className="stack narrow">
      <div className="profile-head">
        <Avatar id={user.avatarId} name={user.name} size={56} />
        <div className="profile-who">
          <h1>{user.name}</h1>
          <p className="muted small">{user.email}</p>
        </div>
        <button
          className="btn btn-ghost btn-sm"
          disabled={act.busy}
          onClick={() => act.run(async () => (await disablePush().catch(() => undefined), api('POST', '/auth/logout'))).then(() => nav('/'))}
        >
          {t('auth_logout')}
        </button>
      </div>
      {user.role === 'admin' && (
        <Link className="card card-link" to="/admin">
          <span className="row">
            <b>{t('role_admin')}</b>
            {!!me.adminTodo && <span className="tab-count">{me.adminTodo}</span>}
            <span className="push-right">
              <Icon name="forward" />
            </span>
          </span>
        </Link>
      )}
      <Tabs
        tabs={[
          {
            id: 'results',
            label: t('profile_results'),
            content: (
              <>
                <StatsCard />
                <RankingSettings />
              </>
            ),
          },
          {
            id: 'settings',
            label: t('profile_settings'),
            // The look had a tab of its own.
            also: ['look'],
            content: (
              <>
                <MeCard user={user} />
                <PushCard />
                <MailCard />
                <LangCard />
                <ThemeCard />
              </>
            ),
          },
          { id: 'data', label: t('data_title'), content: <DataCard /> },
        ]}
      />
    </div>
  );
}

/** Their picture and name, as the bar and the others see them. */
function MeCard({ user }: { user: NonNullable<MeRes['user']> }) {
  const t = useT();
  const [name, setName] = useState(user.name);
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const pic = useAction();
  return (
    <Card>
      <div className="row">
        <Avatar id={user.avatarId} name={user.name} size={64} />
        <div className="stack">
          <PhotoButton
            label={user.avatarId ? t('profile_photo_change') : t('profile_photo_add')}
            busy={pic.busy}
            onFile={(f) =>
              void pic.run(async () => {
                const data = await toJpeg(f, 512, true).catch(() => {
                  throw new ApiError('err_bad_image', 400);
                });
                return api('POST', '/me/avatar', { data });
              })
            }
          />
          {user.avatarId && (
            <button type="button" className="btn btn-sm btn-ghost" disabled={pic.busy} onClick={() => void pic.run(() => api('DELETE', '/me/avatar'))}>
              {t('profile_photo_remove')}
            </button>
          )}
        </div>
      </div>
      <p className="muted small">{t('profile_photo_hint')}</p>
      <ErrorBox error={pic.error} />
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(() => api('PATCH', '/me', { name })).then((r) => r && setSaved(true));
        }}
      >
        <label>
          {t('auth_name')}
          <input name="name" autoComplete="name" value={name} minLength={2} maxLength={60} onChange={(e) => (setName(e.target.value), setSaved(false))} />
        </label>
        <ErrorBox error={act.error} />
        <div className="row">
          <button className="btn btn-primary" disabled={act.busy}>
            {t('save')}
          </button>
          <span className="muted" role="status">
            {saved && t('profile_saved')}
          </span>
        </div>
      </form>
    </Card>
  );
}

/** The language, in the account too: their emails come in it. */
function LangCard() {
  const t = useT();
  const change = (l: Lang) => {
    void setLang(l);
    void api('PATCH', '/me', { lang: l }).catch(() => undefined);
  };
  return (
    <Card>
      <label>
        {t('profile_lang')}
        <select name="lang" value={t.lang} onChange={(e) => change(e.target.value as Lang)}>
          {LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
    </Card>
  );
}

/** The notification emails, on or off (an invitation to an event comes either way). */
const MailCard = () => <MeSwitches title="mail_title" items={[{ name: 'mailOn', label: 'mail_on', text: 'mail_on_text' }]} />;

/** The table makers' looks go by their names; the plain ones are translated. */
const MAKERS: Partial<Record<Theme, string>> = { garlando: 'Garlando', leonhart: 'Leonhart', tornado: 'Tornado', bonzini: 'Bonzini' };
/** Each look's swatch: header, page, its colour (what the choice will look like). */
const SWATCH: Record<Theme, [string, string, string]> = {
  system: ['#17201c', 'linear-gradient(135deg, #f4f5f2 50%, #111614 50%)', '#1f7a4d'],
  light: ['#17201c', '#f4f5f2', '#1f7a4d'],
  dark: ['#0b0f0d', '#111614', '#4cc38a'],
  garlando: ['#123f8c', '#ffffff', '#c8102e'],
  leonhart: ['#050806', '#0d2318', '#3ddc84'],
  tornado: ['#0a0a0a', '#2a2c30', '#f5c400'],
  bonzini: ['#1e3f8a', '#2b1e15', '#ff6a5e'],
};

/** The look: on this device at once, and in the account (so the other devices follow). */
function ThemeCard() {
  const t = useT();
  const [theme, setLocal] = useState<Theme>(getTheme());
  const choose = (x: Theme) => {
    setLocal(x);
    setTheme(x);
    void api('PATCH', '/me', { theme: x }).catch(() => undefined);
  };
  const label = (x: Theme) => MAKERS[x] ?? t(`theme_${x}` as Key);
  return (
    <Card>
      <h2>{t('theme_title')}</h2>
      <div className="theme-grid" role="radiogroup" aria-label={t('theme_title')}>
        {THEMES.map((x) => {
          const [bar, page, accent] = SWATCH[x];
          return (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={theme === x}
              className={`theme-option${theme === x ? ' on' : ''}`}
              onClick={() => choose(x)}
            >
              <span className="theme-swatch" style={{ background: page }} aria-hidden>
                <span style={{ background: bar }} />
                <span style={{ background: accent }} />
              </span>
              {label(x)}
            </button>
          );
        })}
      </div>
      <p className="muted small">{t('theme_hint')}</p>
    </Card>
  );
}

/** The user's data: download all of it, or delete the account (GDPR art. 15, 17, 20). */
function DataCard() {
  const t = useT();
  const ask = useAsk();
  const me = useMe();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState('');
  const act = useAction();
  const user = me?.user;
  if (!user) return null;
  const remove = () =>
    void act
      .run(() => api('DELETE', '/me', user.hasPassword ? { password: secret } : { email: secret }))
      .then((r) => {
        if (!r) return;
        nav('/', { replace: true });
        ask({ text: t('data_deleted') });
      });
  return (
    <Card>
      <h2>{t('data_title')}</h2>
      <p className="muted">{t('data_text')}</p>
      <p className="row">
        <a className="btn" href="/api/me/export" download>
          {t('data_export')}
        </a>
        {!open && (
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>
            {t('data_delete')}
          </button>
        )}
      </p>
      {open && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            ask({ text: t('data_delete_confirm'), yes: t('data_delete'), danger: true, onYes: remove });
          }}
        >
          <p className="small">{t('data_delete_text', { years: Math.round(LOG_RETENTION_DAYS / 365) })}</p>
          <label>
            {user.hasPassword ? t('data_delete_password') : t('data_delete_email')}
            {user.hasPassword ? (
              <input name="password" type="password" autoComplete="current-password" required value={secret} onChange={(e) => setSecret(e.target.value)} />
            ) : (
              <input name="email" type="email" autoComplete="off" required value={secret} onChange={(e) => setSecret(e.target.value)} />
            )}
          </label>
          <ErrorBox error={act.error} />
          <div className="row">
            <button className="btn btn-danger" disabled={act.busy || !secret}>
              {t('data_delete')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => (setOpen(false), setSecret(''))}>
              {t('cancel')}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}
