// A table's details, a new table, and how many tables of each sport a new location has.
import { useEffect, useRef, useState } from 'react';
import type { AdminLocationRes, TableTypesRes, TableView } from '../../../../shared/api';
import { type EquipmentItem, type Sport, TABLE_INFO_LIMITS } from '../../../../shared/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Button, ErrorBox, useSports } from '../../components';
import { useAction } from '../../lib/hooks';
import { TypeRequestForm } from './tableTypes';

export type CountBySport = Partial<Record<Sport, number>>;

/** For the server: only those there are any of. */
export const sportRows = (c: CountBySport) => (Object.keys(c) as Sport[]).flatMap((sport) => (c[sport] ? [{ sport, count: c[sport] }] : []));

/**
 * A new table at a location, by its local admin or an admin. `count`: how many it has (the next
 * one's name is suggested by it); `max`: how many it may have. `onAdded`: the location as it is now.
 */
export function AddTableForm({ locationId, count, max, onAdded }: { locationId: string; count: number; max?: number; onAdded: (r: AdminLocationRes) => void }) {
  const t = useT();
  const act = useAction();
  const [name, setName] = useState('');
  const [sport, setSport] = useState<Sport>('foosball');
  const full = max !== undefined && count >= max;
  return (
    <>
      <form
        className="form-row"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run(() => api<AdminLocationRes>('POST', `/admin/locations/${locationId}/tables`, { name, sport })).then((r) => {
            if (!r) return;
            setName('');
            onAdded(r);
          });
        }}
      >
        <label>
          {t('admin_table_name')}
          <input autoComplete="off" name="newTable" value={name} required onChange={(e) => setName(e.target.value)} placeholder={`#${count + 1}`} />
        </label>
        <label>
          {t('tbl_sport')}
          <SportSelect value={sport} onChange={setSport} />
        </label>
        <Button kind="primary" disabled={act.busy || full}>
          {t('admin_add_table')}
        </Button>
      </form>
      {max !== undefined && <p className="muted small">{t('off_tables_max', { n: max })}</p>}
      <ErrorBox error={act.error} />
    </>
  );
}

/** A table's new name, where its buttons are. */
export function RenameTable({ name: old, busy, onSave, onCancel }: { name: string; busy: boolean; onSave: (name: string) => void; onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(old);
  return (
    <form
      className="stack card-inset"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name.trim());
      }}
    >
      <label>
        {t('admin_table_name')}
        <input autoComplete="off" name="tableName" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="row">
        <Button kind="primary" disabled={busy || !name.trim() || name.trim() === old}>
          {t('save')}
        </Button>
        <Button type="button" kind="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

/** How many tables of each sport a new location has: foosball, which most have, and the others behind a button. */
export function SportCountsField({ label, max, value, onChange }: { label: string; max: number; value: CountBySport; onChange: (c: CountBySport) => void }) {
  const t = useT();
  const sports = useSports();
  const total = sportRows(value).reduce((n, x) => n + x.count, 0);
  const list = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  // Asked for, the others stay: one set back to none is not to disappear from under the finger.
  const shown = sports.ids.filter((x) => all || x === 'foosball' || value[x]);
  const before = useRef(0);
  useEffect(() => {
    // The button is gone: on to the first of what it opened.
    if (all) list.current?.querySelectorAll<HTMLElement>('[role="group"]')[before.current]?.focus();
  }, [all]);
  const set = (sport: Sport, n: number) => {
    const now = value[sport] ?? 0;
    onChange({ ...value, [sport]: Math.max(0, Math.min(now + max - total, Math.floor(n) || 0)) });
  };
  return (
    <fieldset className="stack plain">
      <legend>
        {label}: {total}
      </legend>
      <div className="sport-counts" ref={list}>
        {shown.map((sport) => {
          const n = value[sport] ?? 0;
          const name = sports.name(sport);
          return (
            <div key={sport} className={`row between ${n ? 'on' : ''}`} role="group" aria-label={name} tabIndex={-1}>
              <span>{name}</span>
              <span className="row">
                <Button type="button" size="dense" aria-label={`${name} −1`} disabled={!n} onClick={() => set(sport, n - 1)}>
                  −
                </Button>
                <input
                  autoComplete="off"
                  name={`count_${sport}`}
                  aria-label={name}
                  inputMode="numeric"
                  value={n}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set(sport, Number(e.target.value.replace(/\D/g, '')))}
                />
                <Button type="button" size="dense" aria-label={`${name} +1`} disabled={total >= max} onClick={() => set(sport, n + 1)}>
                  +
                </Button>
              </span>
            </div>
          );
        })}
      </div>
      {shown.length < sports.ids.length && (
        <Button
          type="button"
          size="dense"
          className="self-start"
          onClick={() => {
            before.current = shown.length;
            setAll(true);
          }}
        >
          + {t('sp_more')}
        </Button>
      )}
    </fieldset>
  );
}

export function SportSelect({ value, onChange }: { value: Sport; onChange: (s: Sport) => void }) {
  const sports = useSports();
  return (
    <select name="sport" value={value} onChange={(e) => onChange(e.target.value as Sport)}>
      {sports.ids.map((x) => (
        <option key={x} value={x}>
          {sports.name(x)}
        </option>
      ))}
    </select>
  );
}

/** A table's details: sport, make and model (with suggestions), the equipment that goes with it, a note. */
export function TableInfoForm({
  table,
  catalog,
  locationId,
  onTypes,
  busy,
  onSave,
  onCancel,
}: {
  table: TableView;
  catalog?: TableTypesRes['catalog'];
  locationId: string;
  onTypes: (r: TableTypesRes) => void;
  busy: boolean;
  onSave: (info: { sport: Sport; model: string; equipment: EquipmentItem[]; note: string }) => unknown;
  onCancel: () => void;
}) {
  const t = useT();
  const [sport, setSport] = useState<Sport>(table.sport);
  const [model, setModel] = useState(table.model ?? '');
  const [items, setItems] = useState<EquipmentItem[]>(table.equipment ?? []);
  const [note, setNote] = useState(table.note ?? '');
  const setItem = (i: number, x: Partial<EquipmentItem>) => setItems(items.map((it, j) => (j === i ? { ...it, ...x } : it)));
  const [asking, setAsking] = useState(false);
  const labels = catalog?.[sport] ?? [];
  return (
    <form
      className="stack card-inset"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave({ sport, model, note, equipment: items.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), count: x.count })) });
      }}
    >
      <label>
        {t('tbl_sport')}
        <SportSelect
          value={sport}
          onChange={(x) => {
            setSport(x);
            // Another sport's make does not fit.
            if (x !== sport) setModel('');
          }}
        />
      </label>
      <label>
        {t('tbl_model')}
        <select name="model" value={model} onChange={(e) => setModel(e.target.value)}>
          <option value="">{t('tt_none_selected')}</option>
          {model && !labels.includes(model) && (
            <option value={model}>
              {model} {t('tt_not_listed')}
            </option>
          )}
          {labels.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      {!asking ? (
        <p className="muted small">
          {t('tt_request_hint')}{' '}
          <Button type="button" kind="link" onClick={() => setAsking(true)}>
            {t('tt_request')}
          </Button>
        </p>
      ) : (
        <TypeRequestForm
          sport={sport}
          locationId={locationId}
          onDone={(r) => {
            onTypes(r);
            setAsking(false);
          }}
          onCancel={() => setAsking(false)}
        />
      )}
      <fieldset className="stack">
        <legend>{t('tbl_equipment')}</legend>
        <p className="muted small">{t('tbl_equipment_hint')}</p>
        {items.map((it, i) => (
          <div key={i} className="equip-row">
            <label>
              {t('tbl_item_name')}
              <input autoComplete="off" value={it.name} maxLength={TABLE_INFO_LIMITS.itemName} placeholder={t('tbl_item_ph')} onChange={(e) => setItem(i, { name: e.target.value })} />
            </label>
            <label>
              {t('tbl_count')}
              <input autoComplete="off"
                type="number"
                min={1}
                max={TABLE_INFO_LIMITS.count}
                value={it.count}
                onChange={(e) => setItem(i, { count: Math.max(1, Math.min(TABLE_INFO_LIMITS.count, Math.floor(Number(e.target.value) || 1))) })}
              />
            </label>
            <Button type="button" kind="ghost" size="dense" onClick={() => setItems(items.filter((_, j) => j !== i))}>
              {t('admin_remove')}
            </Button>
          </div>
        ))}
        {items.length < TABLE_INFO_LIMITS.items && (
          <Button type="button" size="dense" className="self-start" onClick={() => setItems([...items, { name: '', count: 1 }])}>
            + {t('tbl_add_item')}
          </Button>
        )}
      </fieldset>
      <label>
        {t('tbl_note')}
        <textarea autoComplete="off" name="note" rows={2} maxLength={TABLE_INFO_LIMITS.note} placeholder={t('tbl_note_ph')} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <Button kind="primary" disabled={busy}>
          {t('save')}
        </Button>
        <Button type="button" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
