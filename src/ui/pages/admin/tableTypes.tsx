// Table makes: asking for one that is not in the list, and the admins' decision.
import { useState } from 'react';
import type { TableTypesRes, TableTypeView } from '../../../../shared/api';
import { type Sport, SPORTS } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox, SportLabel } from '../../components';
import { fmtDateTime } from '../../lib/format';
import { useAction, usePoll } from '../../lib/hooks';
import { SportSelect } from './tables';

/**
 * A table type that is not in the catalog: a local admin asks for it (an admin adds it at once).
 * Not a form of its own: it sits inside the table's form.
 */
export function TypeRequestForm({
  sport: sport0,
  locationId,
  onDone,
  onCancel,
}: {
  sport: Sport;
  locationId?: string;
  onDone: (r: TableTypesRes) => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const act = useAction();
  const [sport, setSport] = useState<Sport>(sport0);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [note, setNote] = useState('');
  const send = () =>
    void act.run(() => api<TableTypesRes>('POST', '/table-types', { sport, brand, model, note, locationId })).then((r) => {
      if (!r) return;
      setBrand('');
      setModel('');
      setNote('');
      onDone(r);
    });
  return (
    <div className="stack card-inset">
      <h3>{t('tt_request')}</h3>
      <label>
        {t('tbl_sport')}
        <SportSelect value={sport} onChange={setSport} />
      </label>
      <label>
        {t('tt_brand')}
        <input autoComplete="off" value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} />
      </label>
      <label>
        {t('tt_model')}
        <input autoComplete="off" value={model} maxLength={40} onChange={(e) => setModel(e.target.value)} />
      </label>
      {locationId && (
        <label>
          {t('tt_note')}
          <textarea autoComplete="off" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <ErrorBox error={act.error} />
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={act.busy || brand.trim().length < 2} onClick={send}>
          {locationId ? t('tt_send') : t('tt_admin_add')}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t('cancel')}
          </button>
        )}
      </div>
    </div>
  );
}

const TT_STATUS = { pending: 'tt_pending', approved: 'tt_approved', rejected: 'tt_rejected' } as const;

/** Requests: the asker's own, or (with the buttons) the admins' list. */
export function TypeRequestList({ items, onDecide }: { items: TableTypeView[]; onDecide?: (x: TableTypeView, d: 'approve' | 'reject' | 'remove') => void }) {
  const t = useT();
  return (
    <ul className="list">
      {items.map((x) => (
        <li key={x.id} className="stack">
          <div className="row between">
            <span>
              <SportLabel sport={x.sport} /> · <b>{x.label}</b>{' '}
              <span className={`badge ${x.status === 'rejected' ? 'badge-locked' : x.status === 'pending' ? 'badge-pending' : 'badge-free'}`}>
                {t(TT_STATUS[x.status])}
              </span>
              <br />
              <span className="muted small">
                {[x.requester && `${x.requester.name} <${x.requester.email}>`, x.locationName, fmtDateTime(t, x.createdAt)].filter(Boolean).join(' · ')}
              </span>
            </span>
            {onDecide && (
              <span className="row">
                {x.status === 'pending' ? (
                  <>
                    <button className="btn btn-sm btn-primary" onClick={() => onDecide(x, 'approve')}>
                      {t('off_approve')}
                    </button>
                    <button className="btn btn-sm btn-danger-outline" onClick={() => onDecide(x, 'reject')}>
                      {t('off_reject')}
                    </button>
                  </>
                ) : (
                  x.status === 'approved' && (
                    <button className="btn btn-sm btn-ghost" onClick={() => onDecide(x, 'remove')}>
                      {t('admin_remove')}
                    </button>
                  )
                )}
              </span>
            )}
          </div>
          {x.note && <p className="small pre muted">{x.note}</p>}
          {x.reason && <p className="small pre">{t('off_reason', { reason: x.reason })}</p>}
        </li>
      ))}
    </ul>
  );
}

/** The admins' part: the requests to decide, the catalog by sport, a type added at once. */
export function AdminTableTypes({ res }: { res: Pick<ReturnType<typeof usePoll<TableTypesRes>>, 'data' | 'set'> }) {
  const t = useT();
  const act = useAction();
  const [adding, setAdding] = useState(false);
  if (!res.data) return null;
  const pending = res.data.requests.filter((x) => x.status === 'pending');
  const decide = (x: TableTypeView, d: 'approve' | 'reject' | 'remove') => {
    if (d === 'remove') {
      if (!confirm(t('tt_remove_confirm', { label: x.label }))) return;
      return void act.run(() => api<TableTypesRes>('DELETE', `/admin/table-types/${x.id}`)).then((r) => r && res.set(r));
    }
    let reason: string | undefined;
    if (d === 'reject') {
      reason = prompt(t('tt_reason_prompt'))?.trim();
      if (!reason) return;
    }
    void act.run(() => api<TableTypesRes>('POST', `/admin/table-types/${x.id}`, { decision: d, reason })).then((r) => r && res.set(r));
  };
  return (
    <Card className={pending.length ? 'card-accent' : undefined}>
      <h2>{t('tt_admin_title')}</h2>
      <ErrorBox error={act.error} />
      {pending.length > 0 && (
        <>
          <h3>{t('tt_admin_pending', { n: pending.length })}</h3>
          <TypeRequestList items={pending} onDecide={decide} />
        </>
      )}
      <dl className="facts">
        {SPORTS.map((sp) => (
          <div key={sp} className="contents">
            <dt>
              <SportLabel sport={sp} />
            </dt>
            <dd>{res.data!.catalog[sp].join(', ') || '–'}</dd>
          </div>
        ))}
      </dl>
      {res.data.requests.some((x) => x.status === 'approved') && (
        <details>
          <summary className="muted">{t('tt_admin_added')}</summary>
          <TypeRequestList items={res.data.requests.filter((x) => x.status === 'approved')} onDecide={decide} />
        </details>
      )}
      {adding ? (
        <TypeRequestForm sport="foosball" onDone={(r) => res.set(r)} onCancel={() => setAdding(false)} />
      ) : (
        <button className="btn btn-sm self-start" onClick={() => setAdding(true)}>
          + {t('tt_admin_add')}
        </button>
      )}
    </Card>
  );
}
