// A tournament's rules and names in words.
import type { MatchSettings, Side, Tournament } from '../../../shared/engine/types';
import { tournamentSport, unitOf } from '../../../shared/engine/sports';
import type { Sport } from '../../../shared/types';
import type { T } from '../../i18n';
import { formationLabel, modeLabel } from './labels';

export function settingsSummary(t: T, s: MatchSettings, sport: Sport): string {
  const parts = [
    s.scoring === 'quick' ? t('tn_sum_quick') : t(`tn_sum_${unitOf(sport)}`, { n: s.goalsToWin }),
    s.scoring === 'goals' && s.winBy === 2 ? t(s.winByIn === 'last' && s.winningSets > 1 ? 'tn_sum_by_two_last' : 'tn_sum_by_two') : null,
    s.scoring === 'goals' && s.winningSets > 1 ? t('tn_sum_sets', { n: s.winningSets }) : null,
    s.allowDraw ? t('tn_sum_draw') : null,
  ];
  const main = parts.filter(Boolean).join(', ');
  return s.lower ? `${main}; ${t('tn_sum_lower', { rules: settingsSummary(t, { ...s, ...s.lower, lower: undefined }, sport) })}` : main;
}

export const tournamentSummary = (t: T, x: Tournament) =>
  `${modeLabel(t, x.mode)} · ${formationLabel(t, x.formation)} · ${settingsSummary(t, x.settings, tournamentSport(x))}`;

export const sideName = (t: Tournament, side: Side): string =>
  side.participantIds.map((id) => t.participants.find((p) => p.id === id)?.name ?? '?').join(' & ');
