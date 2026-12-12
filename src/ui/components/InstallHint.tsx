import { useState } from 'react';
import { useT } from '../../i18n';
import { canAddToHomeScreen, thisDevice } from '../../app/install';
import { noticeSeen } from '../pages/info/Legal';

const KEY = 'play_install_hint';

const dismissed = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
};

/** iOS's share icon (a box with an arrow up), as it looks in Safari's toolbar. */
function ShareIcon() {
  return (
    <svg className="share-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
    </svg>
  );
}

/** Once, on iPhones and iPads: how to put the app on the home screen. After the welcome notice. */
export function InstallHint() {
  const t = useT();
  const [show, setShow] = useState(() => !dismissed() && noticeSeen() && canAddToHomeScreen(thisDevice()));
  if (!show) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* private mode */
    }
    setShow(false);
  };
  return (
    <div className="card install-hint no-print" role="note">
      <div className="row install-head">
        <img src="/apple-touch-icon.png" alt="" width="40" height="40" className="install-icon" />
        <strong>{t('install_title')}</strong>
        <button type="button" className="btn btn-sm btn-ghost install-close" onClick={close} aria-label={t('close')}>
          ✕
        </button>
      </div>
      <p className="muted small">{t('install_text')}</p>
      <ol className="install-steps">
        <li>
          {t('install_step1')} <ShareIcon />
        </li>
        <li>{t('install_step2')}</li>
      </ol>
    </div>
  );
}
