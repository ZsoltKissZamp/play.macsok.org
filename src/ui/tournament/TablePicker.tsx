// The tables of a tournament, to switch on and off: those held for its event first, then the
// location's others, which players can still book.
import { useT } from '../../i18n';
import { Icon } from '../components/Icon';

interface PickerTable {
  id: string;
  name: string;
  /** The event holds it. */
  held: boolean;
}

export function TablePicker({ tables, value, disabled, onChange }: { tables: PickerTable[]; value: string[]; disabled?: boolean; onChange: (ids: string[]) => void }) {
  const t = useT();
  const held = tables.filter((x) => x.held);
  const others = tables.filter((x) => !x.held);
  const chips = (list: PickerTable[]) => (
    <div className="people">
      {list.map((x) => {
        const on = value.includes(x.id);
        return (
          <button
            key={x.id}
            type="button"
            className={`chip ${on ? 'on' : ''}`}
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(on ? value.filter((y) => y !== x.id) : [...value, x.id])}
          >
            {x.name}
          </button>
        );
      })}
    </div>
  );
  return (
    <>
      {held.length > 0 && (
        <div className="table-group" role="group" aria-label={t('tn_tables_held')}>
          <h3>{t('tn_tables_held')}</h3>
          {chips(held)}
        </div>
      )}
      {others.length > 0 && (
        <div className="table-group" role="group" aria-label={t(held.length ? 'tn_tables_others' : 'tn_wiz_tables')}>
          {held.length > 0 && <h3>{t('tn_tables_others')}</h3>}
          {chips(others)}
          <p className="muted small"><Icon name="warn" /> {t('tn_tables_not_held')}</p>
        </div>
      )}
    </>
  );
}
