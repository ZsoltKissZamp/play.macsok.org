import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { LANGS, setLang, useT, type Lang } from '../../i18n';
import { Avatar, Card, ErrorBox, PhotoButton } from '../components';
import { toJpeg } from '../images';
import { useAction, useMe } from '../hooks';
import { StatsCard } from './Stats';
import { THEMES, type Theme } from '../../../shared/types';
import { getTheme, setTheme } from '../theme';
import type { Key } from '../../i18n';

export function ProfilePage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const user = me?.user;
  const [name, setName] = useState(user?.name ?? '');
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const pic = useAction();
  if (!user) return <Navigate to="/login?next=/profile" replace />;
  const changeLang = (l: Lang) => {
    void setLang(l);
    void api('PATCH', '/me', { lang: l });
  };
  return (
    <div className="stack narrow">
      <Card>
        <h1>{t('profile_title')}</h1>
        <p className="muted">{user.email}</p>
        <div className="row">
          <Avatar id={user.avatarId} name={user.name} size={96} />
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
            <input name="name" value={name} minLength={2} maxLength={60} onChange={(e) => (setName(e.target.value), setSaved(false))} />
          </label>
          <ErrorBox error={act.error} />
          <div className="row">
            <button className="btn btn-primary" disabled={act.busy}>
              {t('save')}
            </button>
            {saved && <span className="muted">{t('profile_saved')}</span>}
          </div>
        </form>
      </Card>
      <StatsCard />
      <ThemeCard />
      <Card>
        <label>
          {t('profile_lang')}
          <select name="lang" value={t.lang} onChange={(e) => changeLang(e.target.value as Lang)}>
            {LANGS.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <p>
          <Link to="/rules">{t('rules_title')}</Link>
        </p>
      </Card>
      <button className="btn btn-ghost" onClick={() => act.run(() => api('POST', '/auth/logout')).then(() => nav('/'))}>
        {t('auth_logout')}
      </button>
    </div>
  );
}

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
