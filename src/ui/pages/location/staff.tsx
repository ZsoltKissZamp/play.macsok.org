// A location's page for those who work it: beside its name the bar's buttons (open or close, the
// scanner, the stickers), on the tables' tab the requests, on each table's card its controls, balls
// out, QR code and setup, a new table under them; and the bar's and the
// setup's tabs beside the visitors' ones, as far as the viewer may (bar users the bar, local admins
// and the admins all). Downloaded only by them.
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TAB_FEATURES, tabShown, type Features } from '../../../../shared/location/features';
import { useT } from '../../../i18n';
import { type Tab, Tabs } from '../../components/Tabs';
import { DeletedEvents } from '../admin/DeletedEvents';
import { useAdminParts } from '../admin/locationTabs';
import { useBarParts } from '../bar';
import { EventList } from '../event';
import type { TablesOfStaff } from './Location';
import { Photos } from './Photos';

export { DeletedLocation } from '../admin/locationTabs';

/** The order of all the tabs; the visitors' ones are first in their own order too. */
const ORDER = ['intents', 'events', 'tables', 'reports', 'photos', 'details', 'staff', 'hours', 'rules', 'usage', 'guests', 'log', 'features'];

/**
 * `head`: the location's name; `below`: what is under it (photos, the bar's state). `tabs`: the
 * visitors' ones; `tablesTab` makes the tables' one with the bar's parts. `canBar`: works the bar;
 * `canEdit`: may change the location. `features`: what is on there, which tabs are shown. `onChange`: something was changed here (the page shows the location too).
 */
export function LocationStaffTabs({
  id,
  head,
  below,
  tabs,
  tablesTab,
  canBar,
  canEdit,
  features,
  onChange,
}: {
  id: string;
  head: ReactNode;
  below: ReactNode;
  tabs: Tab[];
  tablesTab: (bar?: TablesOfStaff) => Tab;
  canBar: boolean;
  canEdit: boolean;
  features: Features;
  onChange: () => void;
}) {
  const t = useT();
  // A link to the bar (an old one, ?tab=bar: no such tab) opens the tables, with the bar's controls.
  const [params] = useSearchParams();
  const first = params.get('tab') === 'bar' ? 'tables' : undefined;
  const bar = useBarParts(id, canBar, onChange);
  // A table changed in the setup: the bar's view of it too.
  const admin = useAdminParts(id, canEdit, () => {
    onChange();
    bar.reload();
  });
  const all: Record<string, Tab> = {};
  for (const x of tabs) all[x.id] = x;
  Object.assign(all, bar.tabs, admin.tabs);
  // The bar's view of the tables is the fresher one; the switched-off ones are in the setup's only.
  const fresh = new Map(bar.data?.location.tables.map((x) => [x.id, x]));
  const tables = admin.data ? admin.data.location.tables.map((x) => fresh.get(x.id) ?? x) : bar.data?.location.tables.filter((x) => x.active);
  const table = (tableId: string) => {
    const ofBar = bar.table(tableId);
    const setup = admin.table(tableId);
    return ofBar || setup ? { className: ofBar?.className ?? '', content: <>{ofBar?.content}{setup}</> } : null;
  };
  all.tables = tablesTab({ tables, top: bar.top, count: bar.count, table, end: admin.tablesEnd });
  // The organizers' list: a new event too, and for the local admin the deleted ones.
  all.events = {
    id: 'events',
    label: t('ev_title'),
    content: <EventList locationId={id} manage pastExtra={canEdit ? <DeletedEvents locationId={id} /> : undefined} />,
  };
  all.photos = { id: 'photos', label: t('photos_manage'), content: <Photos id={id} /> };
  // The local admin hides tabs on the features' one (the last), named there as here. Its own view
  // of them is the fresher one: a switch shows at once.
  const labels: Record<string, string> = {};
  for (const f of TAB_FEATURES) if (all[f]) labels[f] = all[f].label;
  const on = admin.data?.location.features ?? features;
  const shown = Object.values(all).filter((x) => tabShown(on, x.id));
  if (admin.features) shown.push(admin.features(labels));
  const rank = (x: string) => (ORDER.includes(x) ? ORDER.indexOf(x) : ORDER.length);
  return (
    <>
      <div className="row between loc-head">
        {head}
        {bar.actions && <div className="row no-print">{bar.actions}</div>}
      </div>
      {below}
      {admin.top}
      <Tabs key={id} first={first} tabs={shown.sort((a, b) => rank(a.id) - rank(b.id))} />
      {bar.dialogs}
    </>
  );
}
