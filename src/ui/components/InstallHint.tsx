import { useState } from 'react';
import { useT } from '../../i18n';
import { canAddToHomeScreen, thisDevice } from '../../app/install';
import { noticeSeen } from '../pages/info/Legal';
import { Icon } from './Icon';
import { Button } from './controls';

const KEY = 'play_install_hint';

const dismissed = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
};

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
        <Button type="button" kind="ghost" size="dense" className="install-close" onClick={close} aria-label={t('close')}>
          <Icon name="close" />
        </Button>
      </div>
      <p className="muted small">{t('install_text')}</p>
      <ol className="install-steps">
        <li>
          {t('install_step1')} <Icon name="share" className="share-icon" />
        </li>
        <li>{t('install_step2')}</li>
      </ol>
    </div>
  );
}
