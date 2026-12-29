import { useState } from 'react';
import { RULES_VERSION } from '../../../../shared/types';
import { api } from '../../../api';
import { useT, type Key } from '../../../i18n';
import { Button, BackLink, Card, ErrorBox } from '../../components';
import { useAction, useMe, usePageTitle } from '../../lib/hooks';

const RULES: Key[] = ['rules_1', 'rules_2', 'rules_3', 'rules_4', 'rules_5', 'rules_6', 'rules_7', 'rules_8'];
const ICONS = ['🦾', '🦵', '🍺', '🔧', '🔁', '🔍', '📍', '📝'];

export function RulesPage() {
  const t = useT();
  usePageTitle(t('rules_title'));
  const me = useMe();
  const user = me?.user;
  const accepted = !!user && user.rulesVersion >= RULES_VERSION;
  const [checked, setChecked] = useState<boolean[]>(() => RULES.map(() => accepted));
  const act = useAction();
  const all = checked.every(Boolean);
  return (
    <div className="stack narrow">
      {/* As the gate (not accepted yet) there is nowhere to go back to. */}
      {(!user || accepted) && <BackLink />}
      <Card>
        <h1>{t('rules_title')}</h1>
        {user && user.rulesVersion > 0 && !accepted && <div className="alert alert-warn">{t('rules_new_version')}</div>}
        <p>{t('rules_intro')}</p>
        <ul className="rules">
          {RULES.map((k, i) => (
            <li key={k}>
              <label className="rule">
                <input
                  name={k}
                  type="checkbox"
                  checked={checked[i]}
                  disabled={accepted}
                  onChange={(e) => setChecked((c) => c.map((x, j) => (j === i ? e.target.checked : x)))}
                />
                <span className="rule-icon" aria-hidden>
                  {ICONS[i]}
                </span>
                <span>{t(k)}</span>
              </label>
            </li>
          ))}
        </ul>
        {user && !accepted && (
          <>
            {!all && <p className="muted small">{t('rules_check_all')}</p>}
            <ErrorBox error={act.error} />
            <Button
              kind="primary"
              size="big"
              disabled={!all || act.busy}
              onClick={() => act.run(() => api('POST', '/rules/accept', { version: RULES_VERSION }))}
            >
              {t('rules_accept')}
            </Button>
          </>
        )}
      </Card>
    </div>
  );
}
