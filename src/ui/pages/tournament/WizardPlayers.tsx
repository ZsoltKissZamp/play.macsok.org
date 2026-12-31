// The wizard's first step: which sport, who plays, and in what order they are seeded.
import type { PlayEventParticipantView } from '../../../../shared/api';
import type { Player } from '../../../../shared/engine/types';
import type { Sport } from '../../../../shared/types';
import { useT } from '../../../i18n';
import { Button, Card, Chip, Segmented, SportLabel } from '../../components';
import { Icon } from '../../components/Icon';
import type { Choices } from './draft';
import { type Change, moved } from './wizard';

export function WizardPlayers({ people, players, isCup, sports, choices, change, onSport }: {
  /** Who may be chosen. */
  people: PlayEventParticipantView[];
  /** Who is, in their order. */
  players: Player[];
  isCup: boolean;
  sports: Sport[];
  choices: Choices;
  change: Change;
  onSport: (x: Sport) => void;
}) {
  const t = useT();
  const { selected, sport } = choices;
  const here = people.filter((p) => p.checkedIn);
  const toggle = (id: string) => change((now) => ({ selected: now.selected.includes(id) ? now.selected.filter((x) => x !== id) : [...now.selected, id] }));
  return (
    <>
      {sports.length > 1 && (
        <Card>
          <h2>{t('tbl_sport')}</h2>
          <div className="people" role="group" aria-label={t('tbl_sport')}>
            {sports.map((x) => (
              <Chip key={x} on={sport === x} onClick={() => onSport(x)}>
                <SportLabel sport={x} />
              </Chip>
            ))}
          </div>
          <p className="muted small">{t('tn_wiz_sport_hint')}</p>
        </Card>
      )}
      <div className="tn-cols">
        <Card>
          <div className="row between">
            <h2>
              {t('tn_wiz_who_plays')} <span className="badge badge-ok">{players.length}</span>
            </h2>
            <Button kind="ghost" size="dense" onClick={() => change({ selected: here.map((p) => p.userId) })}>
              {t('tn_wiz_here')}
            </Button>
          </div>
          {here.length === 0 && <div className="alert alert-warn">{t('tn_wiz_nobody_here')}</div>}
          <div className="people">
            {people.map((p) => (
              <Chip key={p.userId} on={selected.includes(p.userId)} onClick={() => toggle(p.userId)}>
                {selected.includes(p.userId) && <Icon name="check" />}
                {p.name}
                {!p.checkedIn && <span className="tag">{t('tn_wiz_not_here')}</span>}
              </Chip>
            ))}
          </div>
          <p className="muted small">{t(isCup ? 'cup_players_hint' : 'tn_wiz_add_hint')}</p>
        </Card>
        <Seeding players={players} choices={choices} change={change} />
      </div>
    </>
  );
}

function Seeding({ players, choices: { options }, change }: { players: Player[]; choices: Choices; change: Change }) {
  const t = useT();
  const move = (i: number, by: -1 | 1) => change((now) => ({ selected: moved(now.selected, i, by) }));
  return (
    <details className="card">
      <summary>
        {t('tn_wiz_order')} <span className="muted fold-now">{t(options.seeding === 'order' ? 'tn_order_strength' : 'tn_order_random')}</span>
      </summary>
      <Segmented
        className="self-start"
        label={t('tn_wiz_order')}
        value={options.seeding}
        onChange={(seeding) => change({ options: { ...options, seeding } })}
        options={[
          ['random', t('tn_order_random')],
          ['order', t('tn_order_strength')],
        ]}
      />
      {options.seeding === 'order' ? (
        <table className="tn-table">
          <tbody>
            {players.map((p, i) => (
              <tr key={p.id}>
                <td>{i + 1}.</td>
                <td>{p.name}</td>
                <td className="num">
                  <Button type="button" kind="ghost" size="dense" aria-label={t('tn_move_up', { name: p.name })} onClick={() => move(i, -1)} disabled={i === 0}>
                    <Icon name="up" />
                  </Button>
                  <Button type="button" kind="ghost" size="dense" aria-label={t('tn_move_down', { name: p.name })} onClick={() => move(i, 1)} disabled={i === players.length - 1}>
                    <Icon name="down" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted small">{t('tn_wiz_order_hint')}</p>
      )}
    </details>
  );
}
