// A location's page for those who work it: beside its name the bar's buttons (open or close, the
// scanner, the stickers), on the tables' tab the requests and on each table's card its controls,
// balls out and QR code, and the bar's and the
// setup's tabs beside the visitors' ones, as far as the viewer may (bar users the bar, local admins
// and the admins all). Downloaded only by them.
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useT } from '../../../i18n';
import { type Tab, Tabs } from '../../components/Tabs';
import { DeletedEvents } from '../admin/DeletedEvents';
import { useAdminTabs } from '../admin/locationTabs';
import { useBarParts } from '../bar';
import { EventList } from '../event';
import type { TablesOfBar } from './Location';
import { Photos } from './Photos';

export { DeletedLocation } from '../admin/locationTabs';

/** The order of all the tabs; the visitors' ones are first in their own order too. */
const ORDER = ['intents', 'events', 'tables', 'reports', 'setup', 'photos', 'details', 'staff', 'hours', 'rules', 'features', 'usage', 'guests', 'log'];

/**
 * `head`: the location's name; `below`: what is under it (photos, the bar's state). `tabs`: the
 * visitors' ones; `tablesTab` makes the tables' one with the bar's parts. `canBar`: works the bar;
 * `canEdit`: may change the location. `onChange`: something was changed here (the page shows the location too).
 */
export function LocationStaffTabs({
  id,
  head,
  below,
  tabs,
  tablesTab,
  canBar,
  canEdit,
  onChange,
}: {
  id: string;
  head: ReactNode;
  below: ReactNode;
  tabs: Tab[];
  tablesTab: (bar?: TablesOfBar) => Tab;
  canBar: boolean;
  canEdit: boolean;
  onChange: () => void;
}) {
  const t = useT();
  // A link to the bar (an old one, ?tab=bar: no such tab) opens the tables, with the bar's controls.
  const [params] = useSearchParams();
  const first = params.get('tab') === 'bar' ? 'tables' : undefined;
  const bar = useBarParts(id, canBar, onChange);
  const admin = useAdminTabs(id, canEdit, onChange);
  const all: Record<string, Tab> = {};
  for (const x of tabs) all[x.id] = x;
  Object.assign(all, bar.tabs, admin.tabs);
  if (canBar) all.tables = tablesTab({ tables: bar.data?.location.tables.filter((x) => x.active), top: bar.top, count: bar.count, table: bar.table });
  // The organizers' list: a new event too, and for the local admin the deleted ones.
  all.events = {
    id: 'events',
    label: t('ev_title'),
    content: <EventList locationId={id} manage pastExtra={canEdit ? <DeletedEvents locationId={id} /> : undefined} />,
  };
  all.photos = { id: 'photos', label: t('photos_manage'), content: <Photos id={id} /> };
  const rank = (x: string) => (ORDER.includes(x) ? ORDER.indexOf(x) : ORDER.length);
  return (
    <>
      <div className="row between loc-head">
        {head}
        {bar.actions && <div className="row no-print">{bar.actions}</div>}
      </div>
      {below}
      {admin.top}
      <Tabs key={id} first={first} tabs={Object.values(all).sort((a, b) => rank(a.id) - rank(b.id))} />
      {bar.dialogs}
    </>
  );
}
