// The wizard's step about how they play: the system, the teams, and what that system can be told.
import type { ModeDef } from '../../../../shared/engine/modes';
import type { ModeOptions } from '../../../../shared/engine/types';
import { useT } from '../../../i18n';
import { Button, Card, Chip } from '../../components';
import { Icon } from '../../components/Icon';
import { formationLabel, modeDesc, modeLabel } from '../../tournament/labels';
import type { Choices } from './draft';
import { NumberSelect } from './NumberSelect';
import { type Change, drawnPairs, fitOf, modesFor, type Plan, unitsFor } from './wizard';

interface StepProps {
  plan: Plan;
  choices: Choices;
  change: Change;
}
interface PairProps {
  /** The first of a pair, waiting for the second. */
  pickFirst: string | null;
  setPickFirst: (id: string | null) => void;
}

export function WizardSystem({ plan, choices, change, ...picking }: StepProps & PairProps) {
  const t = useT();
  return (
    <>
      <div className="mode-grid">
        {modesFor(choices.sport).map((m) => (
          <ModeCard key={m.id} mode={m} players={plan.players.length} choices={choices} onChoose={() => change({ mode: m.id })} />
        ))}
      </div>

      <div className="tn-cols">
        <Card>
          <h2>{t('tn_wiz_teams')}</h2>
          <div className="people" role="group" aria-label={t('tn_wiz_teams')}>
            {plan.def.formations.map((f) => (
              <Chip key={f} on={plan.formation === f} onClick={() => change({ formation: f })}>
                {formationLabel(t, f)}
              </Chip>
            ))}
          </div>
          {plan.formation === 'draw_pairs' && <p className="muted small">{t('tn_draw_pairs_hint')}</p>}
          {plan.formation === 'rotating' && <p className="muted small">{t('tn_rotating_hint')}</p>}
          {plan.formation === 'fixed_pairs' && <Pairs plan={plan} choices={choices} change={change} {...picking} />}
        </Card>
        <Card>
          <h2>{t('tn_mode_settings', { mode: modeLabel(t, choices.mode) })}</h2>
          <ModeSettings plan={plan} choices={choices} change={change} />
        </Card>
      </div>
    </>
  );
}

function ModeCard({ mode, players, choices, onChoose }: { mode: ModeDef; players: number; choices: Choices; onChoose: () => void }) {
  const t = useT();
  const { formation, units, fewest, tooFew, badSize } = fitOf(mode, players, choices.formation);
  const on = choices.mode === mode.id;
  return (
    <button className={`mode ${on ? 'on' : ''}`} aria-pressed={on} disabled={tooFew || badSize} onClick={onChoose}>
      <h3>{modeLabel(t, mode.id)}</h3>
      <p className="mode-desc">{modeDesc(t, mode.id)}</p>
      <p>
        {tooFew || badSize ? (
          <span className="badge badge-warn">{badSize ? t('tn_size_bad', { n: units }) : t('tn_min_needed', { n: fewest })}</span>
        ) : (
          <span className="badge badge-ok">{t(formation === 'single' || formation === 'rotating' ? 'tn_n_players' : 'tn_n_pairs', { n: units })}</span>
        )}{' '}
        <span className="badge">{mode.roundByRound ? t('tn_badge_per_round') : t('tn_badge_full')}</span>
      </p>
    </button>
  );
}

/** Two are clicked one after the other to be a pair; or the rest is drawn. */
function Pairs({ plan, choices, change, pickFirst, setPickFirst }: StepProps & PairProps) {
  const t = useT();
  const paired = new Set(plan.pairs.flat());
  const alone = plan.players.filter((p) => !paired.has(p.id));
  const add = (more: Choices['pairs']) => change((now) => ({ pairs: [...now.pairs, ...more] }));
  const click = (id: string) => {
    if (!pickFirst) return setPickFirst(id);
    if (pickFirst !== id) add([[pickFirst, id]]);
    setPickFirst(null);
  };
  return (
    <div className="stack">
      <p className="muted small">{t('tn_pairs_click_hint')}</p>
      <div className="people">
        {alone.map((p) => (
          <Chip key={p.id} on={pickFirst === p.id} onClick={() => click(p.id)}>
            {p.name}
          </Chip>
        ))}
      </div>
      <div className="row">
        <Button size="dense" onClick={() => add(drawnPairs(alone.map((p) => p.id)))} disabled={plan.players.length - paired.size < 2}>
          {t('tn_pairs_draw_rest')}
        </Button>
        <Button kind="ghost" size="dense" onClick={() => change({ pairs: [] })} disabled={!choices.pairs.length}>
          {t('tn_pairs_clear')}
        </Button>
      </div>
      <ul className="list">
        {plan.pairs.map((pair, i) => (
          <li key={i} className="row between">
            <span>{plan.pairName(pair)}</span>
            <Button type="button" kind="ghost" size="dense" aria-label={`${t('ev_remove')}: ${plan.pairName(pair)}`} onClick={() => change((now) => ({ pairs: now.pairs.filter((x) => x !== pair) }))}>
              <Icon name="close" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModeSettings({ plan, choices: { mode, options }, change }: StepProps) {
  const t = useT();
  const n = plan.players.length;
  const set = (patch: Partial<ModeOptions>) => change({ options: { ...options, ...patch } });
  const thirdPlace = mode === 'elimination' && unitsFor(n, plan.formation) >= 4;
  return (
    <>
      {mode === 'round_robin' && (
        <>
          <div className="row between">
            <span>{t('tn_groups_count')}</span>
            <NumberSelect name="groups" value={options.groups} max={4} onChange={(groups) => set({ groups })} />
          </div>
          <label className="check">
            <input name="doubleRound" type="checkbox" checked={options.doubleRound} onChange={(e) => set({ doubleRound: e.target.checked })} />
            {t('tn_double_round')}
          </label>
        </>
      )}
      {thirdPlace && (
        <label className="check">
          <input name="thirdPlace" type="checkbox" checked={options.thirdPlace} onChange={(e) => set({ thirdPlace: e.target.checked })} />
          {t('tn_third_place')}
        </label>
      )}
      {mode === 'fixed_positions' && (
        <div className="row between">
          <span>{t('tn_position_times')}</span>
          <NumberSelect name="positionTimes" value={options.positionTimes ?? 1} max={4} onChange={(positionTimes) => set({ positionTimes })} />
        </div>
      )}
      {mode === 'last_one_standing' && (
        <div className="row between">
          <span>{t('tn_lives_count')}</span>
          <NumberSelect name="lives" value={options.lives} max={10} onChange={(lives) => set({ lives })} />
        </div>
      )}
      {(['swiss', 'rounds', 'monster_dyp'].includes(mode) || (mode === 'elimination' && !thirdPlace)) && <p className="muted small">{t('tn_no_options')}</p>}
      {mode === 'double_elimination' && <p className="muted small">{t('tn_de_hint')}</p>}
      {mode === 'whist' && (
        <p className="muted small">
          {t('tn_whist_hint', { n: n % 4 === 1 ? n : n - 1 })} {n % 4 === 1 ? t('tn_whist_rest') : ''}
        </p>
      )}
    </>
  );
}
