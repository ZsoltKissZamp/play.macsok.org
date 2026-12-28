// Passing an event on: its link, its QR code, its poster.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PlayEventView } from '../../../../shared/api';
import { useT } from '../../../i18n';
import { Qr } from '../../components';
import { Dialog } from '../../components/Dialog';
import { eventLink } from './common';

export function ShareEvent({ ev, path }: { ev: PlayEventView; path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = eventLink(ev.id);
  const close = () => {
    setOpen(false);
    setCopied(false);
  };
  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>
        {t('ev_share')}
      </button>
      {open && (
        <Dialog title={t('ev_share')} closeOutside onClose={close}>
          <div className="stack center">
            <Qr value={url} size={200} />
            <p className="muted small">{t('ev_qr_text')}</p>
            <input autoComplete="off" name="link" aria-label={t('ev_share')} readOnly value={url} onFocus={(e) => e.target.select()} />
          </div>
          <div className="row">
            {/* The phone's own sheet: a chat, a message. Turned away from, nothing happens. */}
            {!!navigator.share && (
              <button type="button" className="btn btn-primary" data-autofocus onClick={() => void navigator.share({ title: ev.name, url }).catch(() => undefined)}>
                {t('ev_share_send')}
              </button>
            )}
            {!!navigator.clipboard && (
              <button type="button" className="btn" data-autofocus={!!navigator.share ? undefined : true} onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => undefined)}>
                <span role="status">{copied ? t('ev_copied') : t('ev_copy')}</span>
              </button>
            )}
            <Link className="btn" to={`${path}/poster`}>
              {t('ev_poster')}
            </Link>
            <button type="button" className="btn btn-ghost" onClick={close}>
              {t('close')}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
