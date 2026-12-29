// Table makes: asking for one that is not in the list, and the admins' page of the sports and their makes.
import { useState } from 'react';
import type { TableTypesRes, TableTypeView } from '../../../../shared/api';
import { SPORT_ICON_CHOICES } from '../../../../shared/location/sports';
import { type CustomSport, isBuiltinSport, MAX_OFFICIAL_TEXT, type Sport } from '../../../../shared/types';
import { api, refreshMe } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Card, ErrorBox, Loading, SportLabel, useSports } from '../../components';
import { fmtDateTime } from '../../lib/format';
import { useAction, usePoll } from '../../lib/hooks';
import { SportSelect } from './tables';
import { Icon } from '../../components/Icon';

/**
 * A table type that is not in the catalog: a local admin asks for it.
 * Not a form of its own: it sits inside the table's form.
 */
export function TypeRequestForm({
  sport: sport0,
  locationId,
  onDone,
  onCancel,
}: {
  sport: Sport;
  locationId: string;
  onDone: (r: TableTypesRes) => void;
  onCancel: () => void;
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
      <label>
        {t('tt_note')}
        <textarea autoComplete="off" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <ErrorBox error={act.error} />
      <div className="row">
        <button type="button" className="btn btn-primary" disabled={act.busy || brand.trim().length < 2} onClick={send}>
          {t('tt_send')}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t('cancel')}
        </button>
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

/** The admins' brand and model for one sport: a new type, or another name for an added one. */
function TypeForm({ sport, type, onDone, onClose }: { sport: Sport; type?: TableTypeView; onDone: (r: TableTypesRes) => void; onClose: () => void }) {
  const t = useT();
  const act = useAction();
  const [brand, setBrand] = useState(type?.brand ?? '');
  const [model, setModel] = useState(type?.model ?? '');
  return (
    <form
      className="stack card-inset"
      onSubmit={(e) => {
        e.preventDefault();
        void act
          .run(() =>
            type
              ? api<TableTypesRes>('PATCH', `/admin/table-types/${type.id}`, { brand, model })
              : api<TableTypesRes>('POST', '/table-types', { sport, brand, model }),
          )
          .then((r) => r && (onDone(r), onClose()));
      }}
    >
      <label>
        {t('tt_brand')}
        <input autoComplete="off" autoFocus value={brand} maxLength={40} onChange={(e) => setBrand(e.target.value)} />
      </label>
      <label>
        {t('tt_model')}
        <input autoComplete="off" value={model} maxLength={40} onChange={(e) => setModel(e.target.value)} />
      </label>
      <ErrorBox error={act.error} />
      <div className="row">
        <button className="btn btn-sm btn-primary" disabled={act.busy || brand.trim().length < 2}>
          {t('save')}
        </button>
        <button type="button" className="btn btn-sm" onClick={onClose}>
          {t('cancel')}
        </button>
      </div>
    </form>
  );
}

/** A sport of the admins' own: a new one, or an added one changed or deleted. */
function SportForm({ sport, onDone, onClose }: { sport?: Pick<CustomSport, 'id' | 'name' | 'icon'>; onDone: (r: TableTypesRes) => void; onClose: () => void }) {
  const t = useT();
  const ask = useAsk();
  const act = useAction();
  const sports = useSports();
  const [name, setName] = useState(sport?.name ?? '');
  const [icon, setIcon] = useState(sport?.icon ?? SPORT_ICON_CHOICES[0]);
  const send = (method: 'POST' | 'PATCH' | 'DELETE') =>
    void act
      .run(async () => {
        const r = await api<TableTypesRes>(method, sport ? `/admin/sports/${sport.id}` : '/admin/sports', method === 'DELETE' ? undefined : { name, icon });
        // The names and icons come with "me".
        await refreshMe();
        return r;
      })
      .then((r) => r && (onDone(r), onClose()));
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        // The built-in names are known only here, in the admin's language.
        const same = (x: Sport) => x !== sport?.id && sports.name(x).toLowerCase() === name.trim().toLowerCase();
        if (sports.ids.some(same)) return act.setError('err_sport_exists');
        send(sport ? 'PATCH' : 'POST');
      }}
    >
      <h3>{sport ? <SportLabel sport={sport.id} /> : t('sp_new')}</h3>
      <label>
        {t('sp_name')}
        <input autoComplete="off" autoFocus name="sportName" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="chips" role="group" aria-label={t('sp_icon')}>
        {SPORT_ICON_CHOICES.map((x) => (
          <button key={x} type="button" className={`chip ${icon === x ? 'on' : ''}`} aria-pressed={icon === x} aria-label={`${t('sp_icon')} ${x}`} onClick={() => setIcon(x)}>
            {x}
          </button>
        ))}
      </div>
      <p className="muted small">{t('sp_hint')}</p>
      <ErrorBox error={act.error} />
      <div className="row">
        <button className="btn btn-primary" disabled={act.busy || name.trim().length < 2}>
          {t('save')}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          {t('cancel')}
        </button>
        {sport && (
          <button
            type="button"
            className="btn btn-danger-outline"
            disabled={act.busy}
            onClick={() => ask({ text: t('sp_delete_confirm', { name: sport.name }), yes: t('ev_remove'), danger: true, onYes: () => void send('DELETE') })}
          >
            {t('ev_remove')}
          </button>
        )}
      </div>
    </form>
  );
}

/** One sport and its table types: the added ones can be renamed and taken out, the built-in ones stay. */
function SportCard({ sport, res, onTypes, onEdit, onRemove }: { sport: Sport; res: TableTypesRes; onTypes: (r: TableTypesRes) => void; onEdit: () => void; onRemove: (x: TableTypeView) => void }) {
  const t = useT();
  const [form, setForm] = useState<'new' | TableTypeView | null>(null);
  const labels = res.catalog[sport] ?? [];
  return (
    <Card className="tile">
      <div className="tile-head">
        <h3>
          <SportLabel sport={sport} />
        </h3>
        {!isBuiltinSport(sport) && (
          <button type="button" className="btn-link small" onClick={onEdit}>
            {t('ev_edit')}
          </button>
        )}
      </div>
      {labels.length > 0 ? (
        <ul className="type-list">
          {labels.map((label) => {
            const own = res.requests.find((x) => x.status === 'approved' && x.sport === sport && x.label === label);
            if (!own) return <li key={label}>{label}</li>;
            return (
              <li key={label} className="own" title={[own.requester?.name, own.locationName, fmtDateTime(t, own.createdAt)].filter(Boolean).join(' · ')}>
                <button type="button" className="type-name" aria-label={`${t('ev_edit')}: ${label}`} onClick={() => setForm(own)}>
                  {label}
                </button>
                <button type="button" className="type-x" aria-label={`${t('admin_remove')}: ${label}`} onClick={() => onRemove(own)}>
                  <Icon name="close" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted small">–</p>
      )}
      {form ? (
        <TypeForm key={form === 'new' ? 'new' : form.id} sport={sport} type={form === 'new' ? undefined : form} onDone={onTypes} onClose={() => setForm(null)} />
      ) : (
        <div className="tile-foot">
          <button type="button" className="btn btn-sm" onClick={() => setForm('new')}>
            + {t('tt_admin_add')}
          </button>
        </div>
      )}
    </Card>
  );
}

/** The admins' part: the requests to decide, the sports, and each sport's table types. */
export function AdminSports({ res }: { res: Pick<ReturnType<typeof usePoll<TableTypesRes>>, 'data' | 'set'> }) {
  const t = useT();
  const ask = useAsk();
  const act = useAction();
  const sports = useSports();
  /** The sport form: a new one, or the one being changed. */
  const [form, setForm] = useState<'new' | Sport | null>(null);
  if (!res.data) return <Loading />;
  const pending = res.data.requests.filter((x) => x.status === 'pending');
  const decide = (x: TableTypeView, d: 'approve' | 'reject' | 'remove') => {
    if (d === 'remove')
      return ask({
        text: t('tt_remove_confirm', { label: x.label }),
        yes: t('admin_remove'),
        danger: true,
        onYes: () => void act.run(() => api<TableTypesRes>('DELETE', `/admin/table-types/${x.id}`)).then((r) => r && res.set(r)),
      });
    const send = (reason?: string) =>
      void act.run(() => api<TableTypesRes>('POST', `/admin/table-types/${x.id}`, { decision: d, reason })).then((r) => r && res.set(r));
    if (d === 'approve') return send();
    ask({ text: t('tt_reason_prompt'), yes: t('off_reject'), danger: true, field: { max: MAX_OFFICIAL_TEXT }, onYes: send });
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
      {form === 'new' ? (
        <SportForm onDone={res.set} onClose={() => setForm(null)} />
      ) : (
        <button className="btn btn-primary self-start" onClick={() => setForm('new')}>
          + {t('sp_new')}
        </button>
      )}
      <div className="grid">
        {sports.ids.map((sp) =>
          form === sp ? (
            <SportForm key={sp} sport={sports.find(sp)} onDone={res.set} onClose={() => setForm(null)} />
          ) : (
            <SportCard key={sp} sport={sp} res={res.data!} onTypes={res.set} onEdit={() => setForm(sp)} onRemove={(x) => decide(x, 'remove')} />
          ),
        )}
      </div>
    </>
  );
}
