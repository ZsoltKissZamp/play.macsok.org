// The wizard's last step: the tables, the rules, the coin toss, how long it takes, and the name.
import type { PlayEventView } from '../../../../shared/api';
import { TOSS_DECIDES, TOSS_MODES, type TossRule } from '../../../../shared/engine/types';
import { useT } from '../../../i18n';
import { Card } from '../../components';
import { fmtDuration } from '../../lib/format';
import { SettingsForm, settingsSummary, TablePicker } from '../../tournament';
import { formationLabel, modeLabel } from '../../tournament/labels';
import type { Choices } from './draft';
import { NumberSelect } from './NumberSelect';
import { type Change, hasLowerBracket, type Length, matchesPerRound, type Plan, type WizardTable } from './wizard';

export function WizardRules({ ev, plan, choices, tablesAll, length, change }: {
  ev: Pick<PlayEventView, 'cup' | 'tables'>;
  plan: Plan;
  choices: Choices;
  tablesAll: WizardTable[];
  length: Length | null;
  change: Change;
}) {
  const t = useT();
  const { mode, sport, tableIds, settings, toss, name } = choices;
  const { def, formation, players } = plan;
  const perRound = matchesPerRound(players.length, formation);
  const waiting = Math.max(0, perRound - tableIds.length);
  return (
    <>
      <div className="tn-cols">
        {!ev.cup && (
          <Card>
            <h2>{t('tn_wiz_tables')}</h2>
            <TablePicker
              tables={tablesAll.filter((x) => x.sport === sport).map((x) => ({ ...x, held: ev.tables.some((y) => y.id === x.id) }))}
              value={tableIds}
              onChange={(ids) => change({ tableIds: ids })}
            />
            <p className="muted small">
              {t('tn_tables_hint', { matches: perRound, tables: tableIds.length })}
              {waiting > 0 ? ` ${t('tn_tables_wait', { n: waiting })}` : ''}
              {tableIds.length > perRound && perRound > 0 ? ` ${t('tn_tables_idle', { n: tableIds.length - perRound })}` : ''}
            </p>
          </Card>
        )}
        <Card>
          <h2>{t('tn_wiz_rules')}</h2>
          <SettingsForm sport={sport} value={settings} onChange={(x) => change({ settings: x })} usesPoints={def.usesPoints} allowsDraw={def.allowsDraw} lowerBracket={hasLowerBracket(mode)} />
        </Card>
        <Toss toss={toss} sidesGiven={mode === 'fixed_positions'} onChange={(x) => change({ toss: x })} />
      </div>

      {length && <LengthCard length={length} tables={tableIds.length} change={change} />}

      <Card>
        <label>
          {t('tn_wiz_name')}
          <input autoComplete="off" name="name" placeholder={plan.input.name} value={name} maxLength={100} onChange={(e) => change({ name: e.target.value })} />
        </label>
        <p className="muted small">
          {modeLabel(t, mode)} · {formationLabel(t, formation)} · {settingsSummary(t, plan.input.settings, sport)} · {players.length}
        </p>
      </Card>
    </>
  );
}

/** `sidesGiven`: the system says who plays on which side, so the toss is for the kick-off. */
function Toss({ toss, sidesGiven, onChange }: { toss: TossRule; sidesGiven: boolean; onChange: (x: TossRule) => void }) {
  const t = useT();
  return (
    <details className="card">
      <summary>
        {t('tn_toss_title')} <span className="muted fold-now">{t(`tn_toss_mode_${toss.mode}`)}</span>
      </summary>
      <div className="form-row">
        <label>
          {t('tn_toss_mode')}
          <select name="tossMode" value={toss.mode} onChange={(e) => onChange({ ...toss, mode: e.target.value as TossRule['mode'] })}>
            {TOSS_MODES.map((x) => (
              <option key={x} value={x}>
                {t(`tn_toss_mode_${x}`)}
              </option>
            ))}
          </select>
        </label>
        {toss.mode !== 'off' && !sidesGiven && (
          <label>
            {t('tn_toss_decides')}
            <select name="tossDecides" value={toss.decides} onChange={(e) => onChange({ ...toss, decides: e.target.value as TossRule['decides'] })}>
              {TOSS_DECIDES.map((x) => (
                <option key={x} value={x}>
                  {t(`tn_toss_dec_${x}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="muted small">{t(`tn_toss_about_${toss.mode}`)}</p>
    </details>
  );
}

function LengthCard({ length, tables, change }: { length: Length; tables: number; change: Change }) {
  const t = useT();
  return (
    <Card>
      <h2>{t('tn_est_title')}</h2>
      <p className="big-text" role="status">
        <b>{t('tn_est_about', { time: fmtDuration(t, length.total) })}</b>
      </p>
      <p className="muted small">{t('tn_est_sum', { matches: length.matches, tables })}</p>
      {length.late && (
        <div className="alert alert-warn" role="status">
          {t('tn_est_late', length.late)}
        </div>
      )}
      <div className="form-row">
        {length.endless && (
          <label>
            {t('tn_est_rounds')}
            <NumberSelect name="estRounds" value={length.rounds} max={15} onChange={(rounds) => change({ rounds })} />
          </label>
        )}
        <label>
          {t('tn_est_match')}
          <NumberSelect name="estMatch" value={length.perMatch} max={60} onChange={(perMatch) => change({ perMatch })} />
        </label>
      </div>
      <p className="muted small">{t('tn_est_hint')}</p>
    </Card>
  );
}
