// The organizer's part of the event page: its state, results, walk-ins, invitations.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { PlayEventRes, PlayEventView } from '../../../../shared/api';
import type { EventStatus } from '../../../../shared/types';
import { api, refreshMe } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Card, ErrorBox, Qr } from '../../components';
import { useAction, useNow, usePoll } from '../../lib/hooks';
import { locKey } from '../../lib/where';
import { eventLink } from './common';
import type { Send } from './signup';
import { Icon } from '../../components/Icon';

/**
 * The organizer's tab: running the event, and one step further the form of its details (?tab=edit). As
 * with the tabs, the form stays once opened: half filled, it is still there after a look elsewhere.
 */
export function ManageTab({ editing, children }: { editing: ReactNode; children: (edit: ReactNode) => ReactNode }) {
  const t = useT();
  const nav = useNavigate();
  const { state } = useLocation();
  const [params] = useSearchParams();
  const tab = params.get('tab');
  const open = !!editing && tab === 'edit';
  const seen = useRef(false);
  if (open) seen.current = true;
  const to = (id: string) => {
    const q = new URLSearchParams(params);
    q.set('tab', id);
    return { search: `?${q}` };
  };
  // Into the form and back: the focus goes along.
  const root = useRef<HTMLDivElement>(null);
  const last = useRef(tab);
  useEffect(() => {
    const before = last.current;
    last.current = tab;
    if (before === tab || !root.current?.offsetParent) return;
    if (tab === 'edit') root.current.querySelector<HTMLElement>('.manage-back')?.focus();
    else if (before === 'edit') root.current.querySelector<HTMLElement>('.ev-edit-link')?.focus();
  }, [tab]);
  return (
    <div className="stack" ref={root}>
      <div className="stack" hidden={open}>
        {children(
          editing && (
            <Link className="btn btn-sm ev-edit-link" to={to('edit')} state={{ ...state, fromManage: true }}>
              {t('ev_edit')}
            </Link>
          ),
        )}
      </div>
      {seen.current && editing && (
        <div className="stack" hidden={!open}>
          <Link
            className="btn btn-ghost btn-sm self-start manage-back"
            to={to('manage')}
            state={state}
            replace
            onClick={(e) => {
              // Opened from there: the same as the phone's Back.
              if (!state?.fromManage) return;
              e.preventDefault();
              nav(-1);
            }}
          >
            <Icon name="back" /> {t('ev_manage')}
          </Link>
          {editing}
        </div>
      )}
    </div>
  );
}

export function Manage({ ev, busy, edit, onSend }: { ev: PlayEventView; busy: boolean; edit?: ReactNode; onSend: Send }) {
  const t = useT();
  const ask = useAsk();
  const status = (s: EventStatus, question: Key, yes: Key, more?: { danger: true; no?: string }) => () =>
    ask({ text: t(question), yes: t(yes), ...more, onYes: () => void onSend('PATCH', '', { status: s }) });
  const open = ev.status === 'draft' || ev.status === 'published';
  const nav = useNavigate();
  const del = useAction();
  const remove = () =>
    ask({
      text: t('ev_delete_confirm', { name: ev.name }),
      yes: t('ev_delete'),
      danger: true,
      onYes: () =>
        void del
          .run(() => api('POST', `/events/${ev.id}/delete`))
          .then((r) => {
            if (!r) return;
            // It may have been counted among one's own in the navigation.
            refreshMe().catch(() => undefined);
            nav(`/l/${locKey(ev.locationId)}?tab=events`, { replace: true });
          }),
    });
  const publish = () => void onSend('PATCH', '', { status: 'published' });
  const canUnpublish = ev.status === 'published' && ev.registered + ev.waitlist === 0;
  const now = useNow(15000);
  // An unofficial location's event stays a draft: not published again either.
  const canReopen = ev.status === 'cancelled' && now < ev.endsAt && ev.locationOfficial;
  return (
    <Card>
      <div className="row between">
        <h2>{t('ev_manage')}</h2>
        {edit}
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
              {t('err_event_not_official')} <Link to={`/l/${locKey(ev.locationId)}`}>{ev.locationName}</Link>
            </div>
          )}
          <button
            className="btn btn-primary btn-wide"
            disabled={busy || !ev.locationOfficial}
            onClick={() =>
              ev.interestedCount ? ask({ text: t('ev_publish_interested', { n: ev.interestedCount }), yes: t('ev_publish'), onYes: publish }) : publish()
            }
          >
            {t('ev_publish')}
          </button>
        </div>
      )}
      {ev.status === 'published' && (
        <div className="manage-section">
          <button className="btn btn-wide" disabled={busy} onClick={status('finished', 'ev_finish_confirm', 'ev_finish_btn')}>
            {t('ev_finish_btn')}
          </button>
          <p className="muted small">{t('ev_finish_hint')}</p>
          {canUnpublish && (
            <button type="button" className="btn-link" disabled={busy} onClick={status('draft', 'ev_unpublish_confirm', 'ev_unpublish')}>
              {t('ev_unpublish')}
            </button>
          )}
        </div>
      )}
      {canReopen && (
        <div className="manage-section">
          <p className="muted small">{t('ev_reopen_hint')}</p>
          <button className="btn btn-primary btn-wide" disabled={busy} onClick={status('published', 'ev_reopen_confirm', 'ev_reopen')}>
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
              <button className="btn btn-sm btn-danger-outline" disabled={busy || del.busy} onClick={status('cancelled', 'ev_cancel_confirm', 'ev_cancel', { danger: true, no: t('back') })}>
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
  const ask = useAsk();
  const set = (mode: PlayEventView['resultConfirm']) => () => {
    if (mode === ev.resultConfirm) return;
    const send = () => void onSend('POST', '/result-confirm', { mode });
    if (mode === 'both') send();
    else ask({ text: t('rc_single_confirm'), yes: t('rc_single'), onYes: send });
  };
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
  const ask = useAsk();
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
  const makeLink = () => void act.run(() => api<PlayEventRes>('POST', `/events/${ev.id}/invite-link`)).then((r) => r && onChange(r));
  const newLink = () =>
    ev.inviteToken ? ask({ text: t('ev_invite_link_new_confirm'), yes: t('ev_invite_link_new'), danger: true, onYes: makeLink }) : makeLink();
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
