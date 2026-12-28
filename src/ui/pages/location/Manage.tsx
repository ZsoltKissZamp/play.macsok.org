// A location's management, for its local admin and the admins: one tab with a list of its parts.
import type { ReactNode } from 'react';
import { useT } from '../../../i18n';
import { type PartGroups, Parts } from '../../components/Parts';
import type { Tab } from '../../components/Tabs';

const GROUPS: PartGroups = [
  {
    title: 'manage_daily',
    parts: [
      ['reports', 'md_reports'],
      ['log', 'md_log'],
      ['guests', 'md_guests'],
      ['usage', 'md_usage'],
    ],
  },
  {
    title: 'manage_setup',
    parts: [
      ['details', 'md_details'],
      ['hours', 'md_hours'],
      ['rules', 'md_rules'],
      ['setup', 'md_setup'],
      ['photos', 'md_photos'],
      ['staff', 'md_staff'],
      ['features', 'md_features'],
    ],
  },
];

/** The addresses (?tab=) that open a part of it. */
export const MANAGE_PARTS = GROUPS.flatMap((g) => g.parts.map(([id]) => id));

/** `parts`: the ones there are here, by id. `wait`: shown in place of a part while they are being asked for. */
export function Manage({ parts, wait }: { parts: Record<string, Tab>; wait?: ReactNode }) {
  const t = useT();
  return <Parts title={t('manage_title')} home="manage" groups={GROUPS} parts={parts} wait={wait} />;
}
