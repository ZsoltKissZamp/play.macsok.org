// Sports, and a table's details.
import type { TableView } from '../../../shared/api';
import type { Sport } from '../../../shared/types';
import { onlyBall } from '../../../shared/location/tableInfo';
import { useT } from '../../i18n';

export const SPORT_ICONS: Record<Sport, string> = {
  foosball: '⚽',
  table_tennis: '🏓',
  teqball: '🥅',
  billiards: '🎱',
  darts: '🎯',
  air_hockey: '🏒',
  other: '🎲',
};

/** The texts about what the bar hands out that come in two: the ball, or the equipment (…_gear). */
type BallKey =
  | 't_show_bar' | 't_ball_out' | 't_ball_back' | 't_ending_soon' | 't_pending_text' | 'gm_wait_ball'
  | 'bar_ball_back' | 'bar_ball_lost_confirm' | 'bar_balls' | 'bar_no_balls' | 'bar_approve';

/** The one for this table's sport, or for all of a location's. */
export const gearKey = (key: BallKey, ...sports: Sport[]): BallKey | `${BallKey}_gear` => (sports.every(onlyBall) ? key : `${key}_gear`);

/** A sport with its icon: "🏓 Ping-pong". */
export function SportLabel({ sport }: { sport: Sport }) {
  const t = useT();
  return (
    <span className="sport">
      <span aria-hidden>{SPORT_ICONS[sport]}</span> {t(`sport_${sport}`)}
    </span>
  );
}

/** A location's tables by sport, on its card: only when it has more than foosball tables. */
export function SportCounts({ sports }: { sports: Array<{ sport: Sport; count: number }> }) {
  const t = useT();
  if (!sports.some((x) => x.sport !== 'foosball')) return null;
  return (
    <p className="muted small">
      {sports.map((x, i) => (
        <span key={x.sport}>
          {i > 0 && ' · '}
          <span aria-hidden>{SPORT_ICONS[x.sport]}</span> {x.count}× {t(`sport_${x.sport}`)}
        </span>
      ))}
    </p>
  );
}

/** A table's details for players: sport and make, the equipment the bar hands out, the note. */
export function TableDetails({ table }: { table: Pick<TableView, 'sport' | 'model' | 'equipment' | 'note'> }) {
  const t = useT();
  return (
    <div className="table-details small">
      <p>
        <SportLabel sport={table.sport} />
        {table.model && <b> · {table.model}</b>}
      </p>
      {table.equipment && (
        <p className="muted">
          {t('tbl_equipment')}: {table.equipment.map((x) => `${x.count}× ${x.name}`).join(', ')}
        </p>
      )}
      {table.note && <p className="muted pre">{table.note}</p>}
    </div>
  );
}
