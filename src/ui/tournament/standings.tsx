// The standings table, and the places of a knockout.
import { bracketPlaces, modeById } from '../../../shared/engine/modes';
import { computeStandings } from '../../../shared/engine/standings';
import { setsDecide, tournamentSport, unitOf } from '../../../shared/engine/sports';
import type { Tournament } from '../../../shared/engine/types';
import { useT } from '../../i18n';
import { Icon } from '../components/Icon';

/** Into how many pieces the standings can be cut (StandingsTable's `columns`): its groups, or without them its rows. */
export function standingsParts(tn: Tournament): number {
  const rows = computeStandings(tn);
  const groups = new Set(rows.map((r) => r.group ?? 0)).size;
  return groups > 1 ? groups : rows.length;
}

/** `columns`: on a TV, the groups (or the parts of one long table) beside each other. */
export function StandingsTable({ t: tn, columns = 1 }: { t: Tournament; columns?: number }) {
  const t = useT();
  const mode = modeById(tn.mode);
  if (mode.bracket) return <EliminationPlaces t={tn} />;
  const rows = computeStandings(tn);
  const showGoals = tn.settings.scoring === 'goals';
  const showSets = setsDecide(tn);
  const unit = unitOf(tournamentSport(tn));
  const signed = (n: number) => (n > 0 ? `+${n}` : n);
  const groups = [...new Set(rows.map((r) => r.group ?? 0))];
  const inOne = Math.ceil(rows.length / columns);
  const tables =
    groups.length > 1
      ? groups.map((g) => ({ g, rows: rows.filter((r) => (r.group ?? 0) === g) }))
      : Array.from({ length: columns }, (_, i) => ({ g: i, rows: rows.slice(i * inOne, (i + 1) * inOne) })).filter((x, i) => !i || x.rows.length);
  return (
    <div className={columns > 1 ? 'tn-beside' : 'stack'} style={columns > 1 ? { gridTemplateColumns: `repeat(${columns}, auto)` } : undefined}>
      {tables.map(({ g, rows }) => (
        <div key={g}>
          {groups.length > 1 && <h3>{t('tn_group_n', { g: String.fromCharCode(65 + g) })}</h3>}
          <table className="tn-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('tn_col_name')}</th>
                {tn.mode === 'last_one_standing' && <th className="num">{t('tn_col_lives')}</th>}
                <th className="num opt" title={t('tn_col_played_t')}>
                  {t('tn_col_played')}
                </th>
                <th className="num" title={t('tn_col_won_t')}>
                  {t('tn_col_won')}
                </th>
                {tn.settings.allowDraw && (
                  <th className="num" title={t('tn_col_drawn_t')}>
                    {t('tn_col_drawn')}
                  </th>
                )}
                <th className="num" title={t('tn_col_lost_t')}>
                  {t('tn_col_lost')}
                </th>
                {showSets && <th className="num">{t('tn_col_sets')}</th>}
                {showGoals && (
                  <th className={showSets ? 'num opt' : 'num'} title={t(unit === 'goals' ? 'tn_col_gd_t' : `tn_col_${unit}_t`)}>
                    {unit === 'goals' ? t('tn_col_gd') : '+/−'}
                  </th>
                )}
                {tn.mode === 'swiss' && (
                  <th className="num opt" title={t('tn_col_bh_t')}>
                    {t('tn_col_bh')}
                  </th>
                )}
                {mode.usesPoints && <th className="num">{t('tn_col_points')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.participantId} className={(r.lives === 0 ? 'tn-dim ' : '') + (r.rank === 1 ? 'tn-top' : '')}>
                  <td>{r.rank}.</td>
                  <td>{r.name}</td>
                  {tn.mode === 'last_one_standing' && <td className="num">{r.lives ? <span className="lives" role="img" aria-label={String(r.lives)}>{Array.from({ length: r.lives }, (_, i) => <Icon key={i} name="heart" />)}</span> : '–'}</td>}
                  <td className="num opt">{r.played}</td>
                  <td className="num">{r.won}</td>
                  {tn.settings.allowDraw && <td className="num">{r.drawn}</td>}
                  <td className="num">{r.lost}</td>
                  {showSets && <td className="num">{signed(r.sets)}</td>}
                  {showGoals && <td className={showSets ? 'num opt' : 'num'}>{signed(r.goalsFor - r.goalsAgainst)}</td>}
                  {tn.mode === 'swiss' && <td className="num opt">{r.buchholz}</td>}
                  {mode.usesPoints && (
                    <td className="num">
                      <b>{r.points}</b>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function EliminationPlaces({ t: tn }: { t: Tournament }) {
  const t = useT();
  const places = bracketPlaces(tn);
  const rows = tn.participants
    .map((p) => ({ p, place: places.get(p.id) }))
    .sort((a, b) => (a.place ?? 999) - (b.place ?? 999) || a.p.seed - b.p.seed);
  return (
    <table className="tn-table">
      <thead>
        <tr>
          <th>{t('tn_col_place')}</th>
          <th>{t('tn_col_name')}</th>
          <th className="num">{t('tn_col_seed')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ p, place }) => (
          <tr key={p.id} className={place === 1 ? 'tn-top' : place ? '' : 'tn-dim'}>
            <td>{place ? `${place}.` : t('tn_still_in')}</td>
            <td>{p.name}</td>
            <td className="num">{p.seed}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
