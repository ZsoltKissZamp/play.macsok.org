// In the place of the booking for who has not confirmed their email: the server would refuse them
// after all the questions.
import { useEffect, useState } from 'react';
import { api, refreshMe } from '../../../api';
import { keepReturn } from '../../../app/afterVerify';
import { useT } from '../../../i18n';
import { ErrorBox } from '../../components';
import { useAction } from '../../lib/hooks';

export function VerifyFirst({ email, path, name }: { email: string; path: string; name: string }) {
  const t = useT();
  const act = useAction();
  const [sent, setSent] = useState(false);
  const [notYet, setNotYet] = useState(false);
  // The link in the email leads back here.
  useEffect(() => keepReturn({ path, name }), [path, name]);
  return (
    <div className="stack">
      <h3>{t('verify_first_title')}</h3>
      <p>{t('verify_first_text', { email })}</p>
      <div className="row">
        <button
          className="btn btn-primary btn-big"
          disabled={act.busy}
          onClick={() => act.run(refreshMe).then((r) => r && setNotYet(!r.user?.verified))}
        >
          {t('verify_done')}
        </button>
        {sent ? (
          <span className="muted">{t('verify_sent')}</span>
        ) : (
          <button className="btn btn-big" disabled={act.busy} onClick={() => act.run(() => api('POST', '/auth/resend')).then((r) => r && setSent(true))}>
            {t('verify_resend')}
          </button>
        )}
      </div>
      <div role="status">{notYet && <p className="alert alert-warn">{t('verify_not_yet')}</p>}</div>
      <ErrorBox error={act.error} />
    </div>
  );
}
