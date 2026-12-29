// The match settings: how a match is won, and the points.
import { useState } from 'react';
import type { MatchSettings } from '../../../shared/engine/types';
import { settingsFor, unitOf } from '../../../shared/engine/sports';
import type { Sport } from '../../../shared/types';
import { useT } from '../../i18n';
import { Segmented } from '../components/controls';

const nums = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export function SettingsForm({
  value,
  sport,
  onChange,
  usesPoints = true,
  allowsDraw = true,
}: {
  value: MatchSettings;
  sport: Sport;
  onChange(v: MatchSettings): void;
  usesPoints?: boolean;
  allowsDraw?: boolean;
}) {
  const t = useT();
  const unit = unitOf(sport);
  const set = <K extends keyof MatchSettings>(k: K, v: MatchSettings[K]) => onChange({ ...value, [k]: v });
  /** A number with what it is before it, which is its name for a screen reader too. */
  const number = (k: 'goalsToWin' | 'winningSets' | 'pointsWin' | 'pointsDraw', label: string, from: number, to: number) => (
    <div className="row between">
      <span aria-hidden="true">{label}</span>
      <select name={k} aria-label={label} value={value[k]} onChange={(e) => set(k, Number(e.target.value))}>
        {nums(from, to).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
  const canByTwo = value.scoring === 'goals' && unit !== 'games' && unit !== 'legs';
  const byTwo = value.winBy !== 2 ? 'no' : value.winByIn === 'last' && value.winningSets > 1 ? 'last' : 'all';
  // Rarely changed: folded, unless one of them is not as usual already.
  const [open] = useState(() => {
    const usual = settingsFor(sport);
    return (['pointsWin', 'pointsDraw', 'rateByes'] as const).some((k) => value[k] !== usual[k]);
  });
  return (
    <div className="stack">
      <div className="row between">
        <span>{t('tn_set_scoring')}</span>
        <Segmented
          label={t('tn_set_scoring')}
          value={value.scoring}
          onChange={(x) => set('scoring', x)}
          options={[
            ['goals', t(unit === 'goals' ? 'tn_set_goals' : 'tn_set_score')],
            ['quick', t('tn_set_quick')],
          ]}
        />
      </div>
      {value.scoring === 'goals' && number('goalsToWin', t(`tn_set_${unit}_to_win`), 1, 21)}
      {value.scoring === 'goals' && number('winningSets', t('tn_set_win_sets'), 1, 5)}
      {allowsDraw && (value.scoring === 'quick' || (value.winningSets === 1 && value.winBy !== 2)) && (
        <label className="check">
          <input name="allowDraw" type="checkbox" checked={value.allowDraw} onChange={(e) => set('allowDraw', e.target.checked)} />
          {t('tn_set_allow_draw')}
        </label>
      )}
      {canByTwo && (
        <div className="row between">
          <span aria-hidden="true">{t('tn_set_by_two')}</span>
          <select
            name="winBy"
            aria-label={t('tn_set_by_two')}
            value={byTwo}
            onChange={(e) => {
              const v = e.target.value;
              onChange({ ...value, winBy: v === 'no' ? 1 : 2, winByIn: v === 'last' ? 'last' : undefined, ...(v === 'no' ? {} : { allowDraw: false }) });
            }}
          >
            <option value="no">{t('tn_by_two_no')}</option>
            <option value="all">{t('tn_by_two_all')}</option>
            {/* A single set is the deciding one itself. */}
            {value.winningSets > 1 && <option value="last">{t('tn_by_two_last')}</option>}
          </select>
        </div>
      )}
      {usesPoints && (
        <details className="more-rules" open={open}>
          <summary>{t('tn_more_rules')}</summary>
          <div className="stack">
            {number('pointsWin', t('tn_set_pts_win'), 1, 5)}
            {allowsDraw && value.allowDraw && number('pointsDraw', t('tn_set_pts_draw'), 0, 3)}
            <label className="check">
              <input name="rateByes" type="checkbox" checked={value.rateByes} onChange={(e) => set('rateByes', e.target.checked)} />
              {t('tn_set_rate_byes')}
            </label>
          </div>
        </details>
      )}
    </div>
  );
}
