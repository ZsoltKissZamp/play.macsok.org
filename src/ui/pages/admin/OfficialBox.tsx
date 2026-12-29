// Whether a location is an official one: asking for it, and the admins' answer.
import { useState } from 'react';
import type { AdminLocationRes } from '../../../../shared/api';
import { MAX_OFFICIAL_TEXT, OWN_MAX_TABLES } from '../../../../shared/types';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Card } from '../../components';
import { fmtDateTime } from '../../lib/format';
import { Icon } from '../../components/Icon';

/**
 * PLAN.md 13.: where a location's official approval stands. Its local admin asks for it (with a
 * message); an admin approves (public too, if ticked), rejects or revokes it with a reason.
 */
export function OfficialBox({
  official,
  ownerName,
  admin,
  busy,
  send,
}: {
  official: AdminLocationRes['official'];
  ownerName?: string;
  admin: boolean;
  busy: boolean;
  send: (path: string, body: unknown) => Promise<unknown>;
}) {
  const t = useT();
  const ask = useAsk();
  const [note, setNote] = useState('');
  const [makePublic, setMakePublic] = useState(true);
  const decide = (decision: 'approve' | 'reject' | 'revoke' | 'ack') => {
    const done = (reason?: string) => void send('/official', { decision, reason, public: decision === 'approve' && makePublic });
    if (decision === 'approve' || decision === 'ack') return done();
    ask({
      text: t('off_reason_prompt'),
      yes: t(decision === 'reject' ? 'off_reject' : 'off_revoke'),
      danger: true,
      field: { max: MAX_OFFICIAL_TEXT },
      onYes: done,
    });
  };
  const o = official;
  const canAsk = o.state === 'none' || (o.state === 'rejected' && (!o.requestAgainAt || Date.now() >= o.requestAgainAt));
  return (
    <Card className={o.state === 'approved' ? undefined : 'card-accent'}>
      <h2>{t('off_title')}</h2>
      {ownerName && <p className="muted small">{t('off_owner', { name: ownerName })}</p>}
      {o.state === 'approved' && <p><Icon name="check" /> {t('off_approved')}</p>}
      {o.state === 'none' && <p>{t('off_none', { n: OWN_MAX_TABLES })}</p>}
      {o.state === 'pending' && <p>{t('off_pending', { time: fmtDateTime(t, o.requestedAt ?? 0) })}</p>}
      {o.state === 'rejected' && <p className="alert alert-warn">{t('off_rejected')}</p>}
      {o.reason && o.state !== 'approved' && <p className="small pre">{t('off_reason', { reason: o.reason })}</p>}
      {o.note && o.state === 'pending' && <p className="small pre muted">{o.note}</p>}
      {o.state === 'rejected' && o.requestAgainAt && Date.now() < o.requestAgainAt && (
        <p className="muted small">{t('off_again_at', { time: fmtDateTime(t, o.requestAgainAt) })}</p>
      )}
      {!admin && canAsk && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void send('/official-request', { note }).then((r) => r && setNote(''));
          }}
        >
          <label>
            {t('off_note')}
            <textarea autoComplete="off" name="note" rows={3} maxLength={MAX_OFFICIAL_TEXT} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="btn btn-primary self-start" disabled={busy}>
            {t('off_request')}
          </button>
        </form>
      )}
      {admin && o.state !== 'approved' && (
        <div className="stack">
          <label className="check">
            <input type="checkbox" checked={makePublic} onChange={(e) => setMakePublic(e.target.checked)} />
            {t('off_approve_public')}
          </label>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => decide('approve')}>
              {t('off_approve')}
            </button>
            {o.state === 'pending' && (
              <button className="btn btn-danger-outline" disabled={busy} onClick={() => decide('reject')}>
                {t('off_reject')}
              </button>
            )}
          </div>
        </div>
      )}
      {admin && o.state === 'approved' && (
        <div className="row">
          {o.changedAt && (
            <>
              <span className="muted small">{t('off_changed', { time: fmtDateTime(t, o.changedAt) })}</span>
              <button className="btn btn-sm" disabled={busy} onClick={() => decide('ack')}>
                {t('off_ack')}
              </button>
            </>
          )}
          <button className="btn btn-sm btn-danger-outline" disabled={busy} onClick={() => decide('revoke')}>
            {t('off_revoke')}
          </button>
        </div>
      )}
    </Card>
  );
}
