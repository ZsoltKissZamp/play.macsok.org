// A location's page for those who work it: beside its name whether the bar is open (a switch), under
// it the scanner, on the tables' tab what is to be done and the tables. Beside the visitors' tabs, a
// bar user has the reports and the photos; the local admin and the admins one tab, the management,
// with those and the whole setup in it (Manage.tsx). Downloaded only by them.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { TAB_FEATURES, tabShown, type Features } from '../../../../shared/location/features';
import { useT } from '../../../i18n';
import { type Tab, Tabs } from '../../components/Tabs';
import { Button, Card, TableDetails } from '../../components';
import { DeletedEvents } from '../admin/DeletedEvents';
import { useAdminParts } from '../admin/locationTabs';
import { useBarParts } from '../bar';
import { EventList } from '../event';
import type { TablesOfStaff } from './Location';
import { Manage, MANAGE_PARTS } from './Manage';
import { Photos } from './Photos';
import { Icon } from '../../components/Icon';

export { DeletedLocation } from '../admin/locationTabs';

/** The order of the tabs. */
const ORDER = ['tables', 'intents', 'events', 'reports', 'photos', 'manage'];

/**
 * Players cannot open a hidden location's tables, whatever the bar does: said where it is opened and
 * where the stickers are printed. `canEdit`: may change that, and gets the way there.
 */
function HiddenWarning({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  return (
    <p className="alert alert-warn no-print">
      {t('loc_hidden_warn')}{' '}
      {canEdit ? (
        <Link className="link-line" to={{ search: '?tab=details' }}>
          {t('admin_visibility')}
        </Link>
      ) : (
        t('loc_hidden_ask')
      )}
    </p>
  );
}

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
  const bar = useBarParts(id, canBar, onChange);
  // A table changed in the setup: the bar's view of it too.
  const admin = useAdminParts(id, canEdit, () => {
    onChange();
    bar.reload();
  });
  const all: Record<string, Tab> = {};
  for (const x of tabs) all[x.id] = x;
  Object.assign(all, bar.tabs, admin.tabs);
  // Who may change it sees it in the setup's data first.
  const hidden = (admin.data ?? bar.data)?.location.public === false && <HiddenWarning canEdit={canEdit} />;
  const top = (
    <>
      {hidden}
      {bar.top}
    </>
  );
  all.tables = tablesTab(canBar ? { top, work: bar.work, count: bar.count } : undefined);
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
  if (admin.features) all.features = admin.features(labels);
  if (admin.data)
    all.setup = {
      id: 'setup',
      label: t('manage_tables'),
      content: (
        <>
          {hidden}
          <Button type="button" className="self-start" onClick={() => bar.print(bar.data?.location.tables.filter((x) => x.active) ?? [])}>
            <Icon name="print" /> {t('print')}: {t('tab_qr')}
          </Button>
          <div className="grid">
            {admin.data.location.tables.map((x) => (
              <Card key={x.id}>
                <h3>{x.name}</h3>
                <TableDetails table={x} />
                {admin.table(x.id)}
              </Card>
            ))}
          </div>
          {admin.tablesEnd}
        </>
      ),
    };
  const shown = Object.values(all).filter((x) => tabShown(on, x.id));
  const inManage = (x: Tab) => canEdit && MANAGE_PARTS.includes(x.id);
  const parts = Object.fromEntries(shown.filter(inManage).map((x) => [x.id, x]));
  const list = shown.filter((x) => !inManage(x));
  if (canEdit)
    list.push({
      id: 'manage',
      label: t('manage_title'),
      also: MANAGE_PARTS,
      count: parts.reports?.count,
      content: <Manage parts={parts} wait={admin.data ? undefined : admin.tabs.details.content} />,
    });
  return (
    <>
      <div className="row between loc-head">
        {head}
        {bar.openSwitch}
      </div>
      {bar.actions && <div className="row no-print bar-actions">{bar.actions}</div>}
      {below}
      {admin.top}
      <Tabs key={id} tabs={list.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))} />
      {bar.dialogs}
    </>
  );
}
