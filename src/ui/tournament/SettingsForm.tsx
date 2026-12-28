// The match settings: how a match is won, and the points.
import { useState } from 'react';
import type { MatchSettings } from '../../../shared/engine/types';
import { settingsFor, unitOf } from '../../../shared/engine/sports';
import type { Sport } from '../../../shared/types';
import { useT } from '../../i18n';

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
  const byTwo = value.scoring === 'goals' && unit !== 'games' && unit !== 'legs';
  // Rarely changed: folded, unless one of them is not as usual already.
  const [open] = useState(() => {
    const usual = settingsFor(sport);
    return (['winBy', 'pointsWin', 'pointsDraw', 'rateByes'] as const).some((k) => value[k] !== usual[k]);
  });
  return (
    <div className="stack">
      <div className="row between">
        <span>{t('tn_set_scoring')}</span>
        <div className="seg" role="group" aria-label={t('tn_set_scoring')}>
          <button type="button" aria-pressed={value.scoring === 'goals'} className={value.scoring === 'goals' ? 'on' : ''} onClick={() => set('scoring', 'goals')}>
            {t(unit === 'goals' ? 'tn_set_goals' : 'tn_set_score')}
          </button>
          <button type="button" aria-pressed={value.scoring === 'quick'} className={value.scoring === 'quick' ? 'on' : ''} onClick={() => set('scoring', 'quick')}>
            {t('tn_set_quick')}
          </button>
        </div>
      </div>
      {value.scoring === 'goals' && number('goalsToWin', t(`tn_set_${unit}_to_win`), 1, 21)}
      {value.scoring === 'goals' && number('winningSets', t('tn_set_win_sets'), 1, 5)}
      {allowsDraw && (value.scoring === 'quick' || (value.winningSets === 1 && value.winBy !== 2)) && (
        <label className="check">
          <input name="allowDraw" type="checkbox" checked={value.allowDraw} onChange={(e) => set('allowDraw', e.target.checked)} />
          {t('tn_set_allow_draw')}
        </label>
      )}
      {(byTwo || usesPoints) && (
        <details className="more-rules" open={open}>
          <summary>{t('tn_more_rules')}</summary>
          <div className="stack">
            {byTwo && (
              <label className="check">
                <input
                  name="winBy"
                  type="checkbox"
                  checked={value.winBy === 2}
                  onChange={(e) => onChange({ ...value, winBy: e.target.checked ? 2 : 1, ...(e.target.checked ? { allowDraw: false } : {}) })}
                />
                {t('tn_set_by_two')}
              </label>
            )}
            {usesPoints && (
              <>
                {number('pointsWin', t('tn_set_pts_win'), 1, 5)}
                {allowsDraw && value.allowDraw && number('pointsDraw', t('tn_set_pts_draw'), 0, 3)}
                <label className="check">
                  <input name="rateByes" type="checkbox" checked={value.rateByes} onChange={(e) => set('rateByes', e.target.checked)} />
                  {t('tn_set_rate_byes')}
                </label>
              </>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
