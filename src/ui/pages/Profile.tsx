import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { LANGS, setLang, useT, type Lang } from '../../i18n';
import { Card, ErrorBox } from '../components';
import { useAction, useMe } from '../hooks';

export function ProfilePage() {
  const t = useT();
  const me = useMe();
  const nav = useNavigate();
  const user = me?.user;
  const [name, setName] = useState(user?.name ?? '');
  const [saved, setSaved] = useState(false);
  const act = useAction();
  if (!user) return <Navigate to="/login?next=/profile" replace />;
  const changeLang = (l: Lang) => {
    setLang(l);
    void api('PATCH', '/me', { lang: l });
  };
  return (
    <div className="stack narrow">
      <Card>
        <h1>{t('profile_title')}</h1>
        <p className="muted">{user.email}</p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run(() => api('PATCH', '/me', { name })).then((r) => r && setSaved(true));
          }}
        >
          <label>
            {t('auth_name')}
            <input value={name} minLength={2} maxLength={60} onChange={(e) => (setName(e.target.value), setSaved(false))} />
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
          <select value={t.lang} onChange={(e) => changeLang(e.target.value as Lang)}>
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
