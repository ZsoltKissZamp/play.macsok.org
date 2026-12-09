import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api';
import { LANGS, setLang, useT, type Lang } from '../../i18n';
import { Avatar, Card, ErrorBox, PhotoButton } from '../components';
import { toJpeg } from '../images';
import { useAction, useMe } from '../hooks';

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
