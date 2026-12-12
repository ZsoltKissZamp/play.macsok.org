// A tournament's rules and names in words.
import type { MatchSettings, Side, Tournament } from '../../../shared/engine/types';
import type { T } from '../../i18n';
import { formationLabel, modeLabel } from '../tnWords';

export function settingsSummary(t: T, s: MatchSettings): string {
  const parts = [
    s.scoring === 'quick' ? t('tn_sum_quick') : t('tn_sum_goals', { n: s.goalsToWin }),
    s.scoring === 'goals' && s.winningSets > 1 ? t('tn_sum_sets', { n: s.winningSets }) : null,
    s.allowDraw ? t('tn_sum_draw') : null,
  ];
  return parts.filter(Boolean).join(', ');
}

export const tournamentSummary = (t: T, x: Tournament) =>
  `${modeLabel(t, x.mode)} · ${formationLabel(t, x.formation)} · ${settingsSummary(t, x.settings)}`;

export const sideName = (t: Tournament, side: Side): string =>
  side.participantIds.map((id) => t.participants.find((p) => p.id === id)?.name ?? '?').join(' & ');
