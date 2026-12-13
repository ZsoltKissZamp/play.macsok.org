// Table makes: asking for one that is not in the list, and the admins' decision.
import { useState } from 'react';
import type { TableTypesRes, TableTypeView } from '../../../../shared/api';
import { type Sport, SPORTS } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox, Loading, SportLabel } from '../../components';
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
    <div className={locationId ? 'stack card-inset' : 'card'}>
      <h3>{t(locationId ? 'tt_request' : 'tt_admin_add')}</h3>
      <div className={locationId ? 'stack' : 'form-row form-row-top'}>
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
      </div>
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

/** The admins' part: the requests to decide, a type added at once, the catalog with a card per sport. */
export function AdminTableTypes({ res }: { res: Pick<ReturnType<typeof usePoll<TableTypesRes>>, 'data' | 'set'> }) {
  const t = useT();
  const act = useAction();
  const [adding, setAdding] = useState(false);
  if (!res.data) return <Loading />;
  const { catalog, requests } = res.data;
  const pending = requests.filter((x) => x.status === 'pending');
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
    <>
      {pending.length > 0 && (
        <Card className="card-accent">
          <h2>{t('tt_admin_pending', { n: pending.length })}</h2>
          <TypeRequestList items={pending} onDecide={decide} />
        </Card>
      )}
      <ErrorBox error={act.error} />
      {adding ? (
        <TypeRequestForm sport="foosball" onDone={(r) => res.set(r)} onCancel={() => setAdding(false)} />
      ) : (
        <button className="btn btn-primary self-start" onClick={() => setAdding(true)}>
          + {t('tt_admin_add')}
        </button>
      )}
      <div className="grid">
        {SPORTS.map((sp) => (
          <Card key={sp} className="tile">
            <div className="tile-head">
              <h3>
                <SportLabel sport={sp} />
              </h3>
              <span className="muted small">{catalog[sp].length}</span>
            </div>
            {catalog[sp].length > 0 ? (
              <ul className="type-list">
                {catalog[sp].map((label) => {
                  // Only what was added here can be taken out: the built-in ones stay.
                  const own = requests.find((x) => x.status === 'approved' && x.sport === sp && x.label === label);
                  return (
                    <li key={label} className={own && 'own'} title={own && [own.requester?.name, own.locationName, fmtDateTime(t, own.createdAt)].filter(Boolean).join(' · ')}>
                      {label}
                      {own && (
                        <button type="button" aria-label={`${t('admin_remove')}: ${label}`} disabled={act.busy} onClick={() => decide(own, 'remove')}>
                          ×
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted small">–</p>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
