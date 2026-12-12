// The match settings: how a match is won, and the points.
import type { MatchSettings } from '../../../shared/engine/types';
import { unitOf } from '../../../shared/engine/sports';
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
  const select = (k: 'goalsToWin' | 'winningSets' | 'pointsWin' | 'pointsDraw', from: number, to: number) => (
    <select name={k} value={value[k]} onChange={(e) => set(k, Number(e.target.value))}>
      {nums(from, to).map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
    </select>
  );
  return (
    <div className="stack">
      <div className="row between">
        <span>{t('tn_set_scoring')}</span>
        <div className="seg">
          <button type="button" className={value.scoring === 'goals' ? 'on' : ''} onClick={() => set('scoring', 'goals')}>
            {t(unit === 'goals' ? 'tn_set_goals' : 'tn_set_score')}
          </button>
          <button type="button" className={value.scoring === 'quick' ? 'on' : ''} onClick={() => set('scoring', 'quick')}>
            {t('tn_set_quick')}
          </button>
        </div>
      </div>
      {value.scoring === 'goals' && (
        <div className="row between">
          <span>{t(`tn_set_${unit}_to_win`)}</span>
          {select('goalsToWin', 1, 21)}
        </div>
      )}
      {value.scoring === 'goals' && (
        <div className="row between">
          <span>{t('tn_set_win_sets')}</span>
          {select('winningSets', 1, 5)}
        </div>
      )}
      {value.scoring === 'goals' && unit !== 'games' && unit !== 'legs' && (
        <label className="check">
          <input name="winBy" type="checkbox" checked={value.winBy === 2} onChange={(e) => onChange({ ...value, winBy: e.target.checked ? 2 : 1, ...(e.target.checked ? { allowDraw: false } : {}) })} />
          {t('tn_set_by_two')}
        </label>
      )}
      {allowsDraw && (value.scoring === 'quick' || (value.winningSets === 1 && value.winBy !== 2)) && (
        <label className="check">
          <input name="allowDraw" type="checkbox" checked={value.allowDraw} onChange={(e) => set('allowDraw', e.target.checked)} />
          {t('tn_set_allow_draw')}
        </label>
      )}
      {usesPoints && (
        <>
          <div className="row between">
            <span>{t('tn_set_pts_win')}</span>
            {select('pointsWin', 1, 5)}
          </div>
          {allowsDraw && value.allowDraw && (
            <div className="row between">
              <span>{t('tn_set_pts_draw')}</span>
              {select('pointsDraw', 0, 3)}
            </div>
          )}
          <label className="check">
            <input name="rateByes" type="checkbox" checked={value.rateByes} onChange={(e) => set('rateByes', e.target.checked)} />
            {t('tn_set_rate_byes')}
          </label>
        </>
      )}
    </div>
  );
}
