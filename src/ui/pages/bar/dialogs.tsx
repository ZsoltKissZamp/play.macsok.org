// The bar's dialogs: approving by QR code or by code, rejecting, locking a table.
import { useEffect, useState } from 'react';
import type { ConfirmView, TableView } from '../../../../shared/api';
import { LOCK_MINUTES, LOCK_REASONS, type LockReason, REJECT_REASONS, type RejectReason } from '../../../../shared/types';
import { api, ApiError } from '../../../api';
import { useT } from '../../../i18n';
import { Avatar, Card, ErrorBox, Gallery, gearKey, Loading, SportIcon } from '../../components';
import { fmtLength, fmtTime, lockKey } from '../../lib/format';

export type Post = (path: string, body?: unknown) => Promise<boolean>;

/** After a scan: who asks for which table; approve (the ball goes out) or reject. */
export function ConfirmDialog({ id, token, busy, post, onClose }: { id: string; token: string; busy: boolean; post: Post; onClose: () => void }) {
  const t = useT();
  const [view, setView] = useState<ConfirmView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  useEffect(() => {
    api<ConfirmView>('GET', `/bar/${id}/confirm/${encodeURIComponent(token)}`)
      .then(setView)
      .catch((e: ApiError) => setError(e.key));
  }, [id, token]);
  const path = `/confirm/${encodeURIComponent(token)}`;

  if (rejecting && view)
    return (
      <RejectDialog
        name={view.player}
        busy={busy}
        onCancel={() => setRejecting(false)}
        onReject={(reason, note) => post(path, { approve: false, reason, note }).then((ok) => ok && onClose())}
      />
    );
  const blocked = !!view && (view.overdueBalls > 0 || view.banned);
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_confirm_title')}</h2>
        {error && <ErrorBox error={error} />}
        {!view && !error && <Loading />}
        {view && (
          <div className="stack">
            {view.avatarId && (
              <div className="center">
                <Avatar id={view.avatarId} name={view.player} size={140} />
              </div>
            )}
            <p className="ticket-name">{view.player}</p>
            <p className="big-text">
              <b>{view.tableName}</b>
            </p>
            <p>{t('bar_confirm_length', { length: fmtLength(t, view.minutes) })}</p>
            <p className="muted small">{t('bar_confirm_expires', { time: fmtTime(t, view.expiresAt) })}</p>
            {!view.conditionOk && <div className="alert alert-warn">{t('bar_condition_bad', { note: view.conditionNote ?? '' })}</div>}
            {view.conditionImageId && <Gallery ids={[view.conditionImageId]} alt={t('bar_reports')} small noSmall />}
            {view.overdueBalls > 0 && <div className="alert alert-danger">{t('bar_confirm_overdue')}</div>}
            {view.banned && <div className="alert alert-danger">{t('bar_confirm_banned')}</div>}
            <button className="btn btn-primary btn-big" disabled={busy || blocked} onClick={() => post(path, { approve: true }).then((ok) => ok && onClose())}>
              <SportIcon sport={view.sport} /> {t(gearKey('bar_approve', view.sport))}
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={() => setRejecting(true)}>
              {t('bar_reject')}
            </button>
          </div>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          {t('cancel')}
        </button>
      </Card>
    </div>
  );
}

/** Approving without a camera: the four digits on the player's screen. */
export function CodeDialog({
  table,
  busy,
  error,
  onCancel,
  onApprove,
}: {
  table: TableView;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onApprove: (code: string) => void;
}) {
  const t = useT();
  const [code, setCode] = useState('');
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>
          {table.player} · {table.name}
        </h2>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            onApprove(code);
          }}
        >
          <label>
            {t('bar_code')}
            <input name="code"
              className="code-input"
              value={code}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              autoFocus
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <ErrorBox error={error} />
          <button className="btn btn-primary btn-big" disabled={busy || code.length !== 4}>
            <SportIcon sport={table.sport} /> {t(gearKey('bar_approve', table.sport))}
          </button>
        </form>
        <button className="btn btn-ghost" onClick={onCancel}>
          {t('cancel')}
        </button>
      </Card>
    </div>
  );
}

export function RejectDialog({
  name,
  busy,
  onCancel,
  onReject,
}: {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onReject: (reason: RejectReason, note: string) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<RejectReason>('not_here');
  const [note, setNote] = useState('');
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_reject_title', { name })}</h2>
        <label>
          {t('bar_lock_reason')}
          <select name="reason" value={reason} onChange={(e) => setReason(e.target.value as RejectReason)}>
            {REJECT_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`reject_${r}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_reject_note')}
          <input autoComplete="off" name="note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn btn-danger" disabled={busy} onClick={() => onReject(reason, note.trim())}>
            {t('bar_reject')}
          </button>
          <button className="btn btn-ghost" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      </Card>
    </div>
  );
}

export function LockDialog({
  table,
  busy,
  onCancel,
  onLock,
}: {
  table: TableView;
  busy: boolean;
  onCancel: () => void;
  onLock: (reason: LockReason, note: string, minutes?: number) => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<LockReason>('damage');
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState(0);
  return (
    <div className="modal" role="dialog" aria-modal>
      <Card className="narrow">
        <h2>{t('bar_lock_title', { name: table.name })}</h2>
        <label>
          {t('bar_lock_reason')}
          <select name="reason" value={reason} onChange={(e) => setReason(e.target.value as LockReason)}>
            {LOCK_REASONS.map((r) => (
              <option key={r} value={r}>
                {t(lockKey(r))}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_lock_until')}
          <select name="minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            <option value={0}>{t('bar_lock_forever')}</option>
            {LOCK_MINUTES.map((m) => (
              <option key={m} value={m}>
                {fmtLength(t, m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('bar_lock_note')}
          <input autoComplete="off" name="note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn btn-danger" disabled={busy} onClick={() => onLock(reason, note.trim(), minutes || undefined)}>
            {t('bar_lock')}
          </button>
          <button className="btn btn-ghost" onClick={onCancel}>
            {t('cancel')}
          </button>
        </div>
      </Card>
    </div>
  );
}
