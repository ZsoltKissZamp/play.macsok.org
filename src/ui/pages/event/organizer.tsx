// The organizer's part of the event page: its state, results, walk-ins, invitations.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { PlayEventRes, PlayEventView } from '../../../../shared/api';
import type { EventStatus } from '../../../../shared/types';
import { api, refreshMe } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { Card, ErrorBox, fromHere, Qr } from '../../components';
import { useAction, useNow, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { eventLink } from './common';
import type { Send } from './signup';

export function Manage({ ev, busy, onSend }: { ev: PlayEventView; busy: boolean; onSend: Send }) {
  const t = useT();
  const status = (s: EventStatus, ask?: Key) => () => (!ask || confirm(t(ask))) && onSend('PATCH', '', { status: s });
  const open = ev.status === 'draft' || ev.status === 'published';
  const nav = useNavigate();
  const del = useAction();
  const remove = () =>
    confirm(t('ev_delete_confirm', { name: ev.name })) &&
    void del
      .run(() => api('POST', `/events/${ev.id}/delete`))
      .then((r) => {
        if (!r) return;
        // It may have been the header's "My event".
        refreshMe().catch(() => undefined);
        nav(`/l/${locKey(ev.locationId)}?tab=events`, { replace: true });
      });
  const canUnpublish = ev.status === 'published' && ev.registered + ev.waitlist === 0;
  const now = useNow(15000);
  // An unofficial location's event stays a draft: not published again either.
  const canReopen = ev.status === 'cancelled' && now < ev.endsAt && ev.locationOfficial;
  return (
    <Card>
      <h2>{t('ev_manage')}</h2>
      {/* Going somewhere: always the same two, side by side. */}
      <div className="manage-links">
        {open && (
          <Link className="btn" to={`/e/${ev.id}/edit`}>
            ✎ {t('ev_edit')}
          </Link>
        )}
        <Link className="btn" to={`/bar/${locKey(ev.locationId)}`} state={fromHere(`/e/${ev.id}`)}>
          {t('ev_to_bar')} →
        </Link>
      </div>
      {/* The event's next step, on its own, with what it does. */}
      {ev.status === 'draft' && (
        <div className="manage-section">
          <p className="muted small">{t('ev_draft_text')}</p>
          {ev.access === 'open' && (
            <label className="check">
              <input type="checkbox" checked={ev.announced} disabled={busy} onChange={(e) => onSend('PATCH', '', { announced: e.target.checked })} />
              {t('ev_announce')}
            </label>
          )}
          {ev.access === 'open' && <p className="muted small">{t(ev.announced ? 'ev_announce_on' : 'ev_announce_hint')}</p>}
          {ev.announced && ev.interestedCount > 0 && <p className="small">{t('ev_publish_interested', { n: ev.interestedCount })}</p>}
          {!ev.locationOfficial && (
            <div className="alert alert-warn">
              {t('err_event_not_official')} <Link to={`/admin/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link>
            </div>
          )}
          <button
            className="btn btn-primary btn-wide"
            disabled={busy || !ev.locationOfficial}
            onClick={() =>
              (!ev.interestedCount || confirm(t('ev_publish_interested', { n: ev.interestedCount }))) && onSend('PATCH', '', { status: 'published' })
            }
          >
            {t('ev_publish')}
          </button>
        </div>
      )}
      {ev.status === 'published' && (
        <div className="manage-section">
          <button className="btn btn-wide" disabled={busy} onClick={status('finished', 'ev_finish_confirm')}>
            {t('ev_finish_btn')}
          </button>
          <p className="muted small">{t('ev_finish_hint')}</p>
          {canUnpublish && (
            <button type="button" className="btn-link" disabled={busy} onClick={status('draft', 'ev_unpublish_confirm')}>
              {t('ev_unpublish')}
            </button>
          )}
        </div>
      )}
      {canReopen && (
        <div className="manage-section">
          <p className="muted small">{t('ev_reopen_hint')}</p>
          <button className="btn btn-primary btn-wide" disabled={busy} onClick={status('published', 'ev_reopen_confirm')}>
            {t('ev_reopen')}
          </button>
        </div>
      )}
      <div className="manage-section">
        <ResultConfirmBox ev={ev} busy={busy} onSend={onSend} />
      </div>
      {(open || ev.canSetResultConfirm) && (
        <div className="danger-zone">
          <ErrorBox error={del.error} />
          <div className="row">
            {open && (
              <button className="btn btn-sm btn-danger-outline" disabled={busy || del.busy} onClick={status('cancelled', 'ev_cancel_confirm')}>
                {t('ev_cancel')}
              </button>
            )}
            {/* Who sets this rule, deletes too: the admins and the local admin. */}
            {ev.canSetResultConfirm && (
              <button className="btn btn-sm btn-danger-outline" disabled={busy || del.busy} onClick={remove}>
                {t('ev_delete')}
              </button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * How players' results count: both sides, or one entry. Admins and local admins switch it any
 * time; the event stays the same (its link and QR code too). Other organizers see the rule.
 */
function ResultConfirmBox({ ev, busy, onSend }: { ev: PlayEventView; busy: boolean; onSend: Send }) {
  const t = useT();
  const set = (mode: PlayEventView['resultConfirm']) => () =>
    mode !== ev.resultConfirm &&
    (mode === 'both' || confirm(t('rc_single_confirm'))) &&
    onSend('POST', '/result-confirm', { mode });
  return (
    <div className="stack">
      <h3>
        {t('rc_title')}
        {ev.canSetResultConfirm && (
          <span className="muted small rc-any" title={t('rc_any_time')}>
            {' '}
            · {t('rc_any_time_short')}
          </span>
        )}
      </h3>
      {ev.canSetResultConfirm ? (
        <>
          <div className="row">
            {(['both', 'single'] as const).map((mode) => (
              <button
                key={mode}
                className={`btn btn-sm ${ev.resultConfirm === mode ? 'btn-primary' : ''}`}
                aria-pressed={ev.resultConfirm === mode}
                disabled={busy}
                onClick={set(mode)}
              >
                {t(mode === 'both' ? 'rc_both' : 'rc_single')}
              </button>
            ))}
          </div>
          <p className="muted small">{t(ev.resultConfirm === 'both' ? 'rc_both_hint' : 'rc_single_hint')}</p>
        </>
      ) : (
        <p className="muted small">
          <b>{t(ev.resultConfirm === 'both' ? 'rc_both' : 'rc_single')}</b> – {t(ev.resultConfirm === 'both' ? 'rc_both_hint' : 'rc_single_hint')}
        </p>
      )}
    </div>
  );
}

/** Someone is here without having signed up: the organizer finds them and puts them in. */
export function WalkInBox({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const act = useAction();
  const [q, setQ] = useState('');
  const found = usePoll(
    () =>
      q.trim().length >= 2
        ? api<Array<{ id: string; name: string }>>('GET', `/events/${ev.id}/candidates?q=${encodeURIComponent(q.trim())}`)
        : Promise.resolve([]),
    [q, ev.participants?.length],
    0,
  );
  return (
    <Card>
      <h2>{t('ev_walkin')}</h2>
      <p className="muted small">{t('ev_walkin_hint')}</p>
      <input autoComplete="off" name="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ev_invite_search_ph')} />
      {found.data && found.data.length > 0 && (
        <ul className="list">
          {found.data.map((u) => (
            <li key={u.id} className="row between">
              <b>{u.name}</b>
              <button
                className="btn btn-sm btn-primary"
                disabled={act.busy}
                onClick={() =>
                  act.run(() => api<PlayEventRes>('POST', `/events/${ev.id}/participants`, { userId: u.id })).then((r) => {
                    if (!r) return;
                    onChange(r);
                    setQ('');
                  })
                }
              >
                {t('ev_walkin_btn')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorBox error={act.error} />
    </Card>
  );
}

/** Inviting registered users: by name, by email, or with the invitation link and its QR code. */
export function InviteBox({ ev, onChange }: { ev: PlayEventView; onChange: (r: PlayEventRes) => void }) {
  const t = useT();
  const act = useAction();
  const [q, setQ] = useState('');
  const [emails, setEmails] = useState('');
  const [result, setResult] = useState<{ invited: number; notFound: string[] } | null>(null);
  const [copied, setCopied] = useState(false);
  const found = usePoll(
    () => (q.trim().length >= 2 ? api<Array<{ id: string; name: string }>>('GET', `/events/${ev.id}/candidates?q=${encodeURIComponent(q.trim())}`) : Promise.resolve([])),
    [q, ev.participants?.length],
    0,
  );
  const send = (body: unknown) =>
    act
      .run(() => api<PlayEventRes & { invited: number; notFound: string[] }>('POST', `/events/${ev.id}/invite`, body))
      .then((r) => {
        if (!r) return;
        onChange(r);
        setResult({ invited: r.invited, notFound: r.notFound });
      });
  const newLink = () =>
    (!ev.inviteToken || confirm(t('ev_invite_link_new_confirm'))) &&
    act.run(() => api<PlayEventRes>('POST', `/events/${ev.id}/invite-link`)).then((r) => r && onChange(r));
  const link = ev.inviteToken ? eventLink(ev.id, ev.inviteToken) : null;
  return (
    <Card>
      <h2>{t('ev_invite')}</h2>
      <label>
        {t('ev_invite_search')}
        <input autoComplete="off" name="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('ev_invite_search_ph')} />
      </label>
      {found.data && found.data.length > 0 && (
        <ul className="list">
          {found.data.map((u) => (
            <li key={u.id} className="row between">
              <b>{u.name}</b>
              <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => send({ userIds: [u.id] })}>
                {t('ev_invite_btn')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <label>
        {t('ev_invite_emails')}
        <textarea autoComplete="off" name="emails" rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="anna@example.com, bela@example.com" />
      </label>
      <button
        className="btn"
        disabled={act.busy || !emails.trim()}
        onClick={() => send({ emails: emails.split(/[\s,;]+/).filter(Boolean) }).then(() => setEmails(''))}
      >
        {t('ev_invite_send')}
      </button>
      {result && (
        <div className={`alert ${result.notFound.length ? 'alert-warn' : 'alert-ok'}`}>
          {t('ev_invite_sent', { n: result.invited })}
          {result.notFound.length > 0 && <div>{t('ev_invite_not_found', { emails: result.notFound.join(', ') })}</div>}
        </div>
      )}
      <ErrorBox error={act.error} />

      <h3>{t('ev_invite_link')}</h3>
      <p className="muted small">{t('ev_invite_link_hint')}</p>
      {link && (
        <div className="stack center">
          <Qr value={link} size={160} />
          <input autoComplete="off" name="link" readOnly value={link} onFocus={(e) => e.target.select()} />
        </div>
      )}
      <div className="row">
        {link && (
          <button
            className="btn btn-sm"
            onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}
          >
            {copied ? t('ev_copied') : t('ev_copy')}
          </button>
        )}
        {link && (
          <Link className="btn btn-sm" to={`/e/${ev.id}/poster?invite=1`}>
            {t('ev_invite_poster')}
          </Link>
        )}
        <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={newLink}>
          {link ? t('ev_invite_link_new') : t('ev_invite_link_make')}
        </button>
      </div>
    </Card>
  );
}
