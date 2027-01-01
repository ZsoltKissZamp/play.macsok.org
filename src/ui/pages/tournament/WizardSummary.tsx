// The wizard's short way: what the tournament starts with, and a button to change it.
import { useT } from '../../../i18n';
import { Button, Card } from '../../components';
import { fmtDuration } from '../../lib/format';
import { settingsSummary } from '../../tournament';
import { formationLabel, modeDesc, modeLabel } from '../../tournament/labels';
import type { Choices } from './draft';
import type { Length, Plan, WizardTable } from './wizard';

export function WizardSummary({ plan, choices, tablesAll, length, onChange }: { plan: Plan; choices: Choices; tablesAll: WizardTable[]; length: Length | null; onChange: () => void }) {
  const t = useT();
  const { mode, tableIds, sport, toss } = choices;
  const { players, pairs, formation } = plan;
  return (
    <Card>
      <h3>{plan.input.name}</h3>
      <dl className="facts wizard-facts">
        <dt>{t('tn_step_players')}</dt>
        <dd>
          <b>{players.length}</b>
          <br />
          <span className="muted small">{(formation === 'fixed_pairs' && pairs.length ? pairs.map(plan.pairName) : players.map((p) => p.name)).join(', ')}</span>
        </dd>
        <dt>{t('tn_step_system')}</dt>
        <dd>
          <b>{modeLabel(t, mode)}</b> · {formationLabel(t, formation)}
          <br />
          <span className="muted small">{modeDesc(t, mode)}</span>
        </dd>
        <dt>{t('tn_wiz_tables')}</dt>
        <dd>{tablesAll.filter((x) => tableIds.includes(x.id)).map((x) => x.name).join(', ') || '–'}</dd>
        <dt>{t('tn_wiz_rules')}</dt>
        <dd>
          {settingsSummary(t, plan.input.settings, sport)}
          {toss.mode !== 'off' && ` · ${t('tn_toss_title')}`}
        </dd>
        {length && (
          <>
            <dt>{t('tn_est_title')}</dt>
            <dd>
              <b>{t('tn_est_about', { time: fmtDuration(t, length.total) })}</b>
              {length.endless && (
                <>
                  <br />
                  <span className="muted small">
                    {t('tn_est_rounds')}: {length.rounds}
                  </span>
                </>
              )}
            </dd>
          </>
        )}
      </dl>
      {length?.late && <div className="alert alert-warn">{t('tn_est_late', length.late)}</div>}
      <Button type="button" kind={plan.problem ? 'primary' : undefined} className="self-start" onClick={onChange}>
        {t('tn_change')}
      </Button>
    </Card>
  );
}
