// Matches: now, to come, played.
import { Fragment, type ReactNode, useState } from 'react';
import { formatScore } from '../../../shared/engine/result';
import { tableNameOf } from '../../../shared/events/tableChoice';
import { canEditMatch } from '../../../shared/engine/tournament';
import type { Match, SetScore, Tournament } from '../../../shared/engine/types';
import { useT } from '../../i18n';
import { ResultEditor } from './ResultEditor';
import { sideName } from './words';
import { Button } from '../components/controls';

export interface MatchProps {
  t: Tournament;
  tableName(id: string | null): string;
  /** Who may enter this match's result: organizers any, players their own. */
  editable(m: Match): boolean;
  /** A line under the match (who entered it, confirmed, disputed). */
  note?(m: Match): ReactNode;
  /** The viewer's own matches are marked. */
  mineId?: string;
  editingId: string | null;
  setEditing(id: string | null): void;
  onSave(matchId: string, sets: SetScore[], seen: SetScore[]): void;
  /** Organizers only: take a result back. */
  onClear?(matchId: string, seen: SetScore[]): void;
}

export const isMine = (tn: Tournament, m: Match, userId?: string) =>
  !!userId && m.sides.some((s) => s.participantIds.some((id) => tn.participants.find((p) => p.id === id)?.playerIds.includes(userId)));

/** After what a match's button shows (who plays, where it stands), said aloud only: what it does. */
export function OpensResult() {
  return <span className="sr-only">{useT()('tn_enter_result')}</span>;
}

/** Where a match stands in the event's queue, and who is missing from it. */
export interface MatchPlace {
  position?: number;
  away?: ReactNode;
  /** What an organizer can do about its turn. */
  menu?: ReactNode;
}

export function MatchRow({
  t: tn,
  m,
  tableName,
  editable: canEditThis,
  note,
  mineId,
  editingId,
  setEditing,
  onSave,
  onClear,
  place: at,
}: MatchProps & { m: Match; place?: MatchPlace }) {
  const t = useT();
  if (m.bye) {
    const side = m.sides[0].participantIds.length ? m.sides[0] : m.sides[1];
    return <div className="bye-row">{t('tn_bye_for', { name: sideName(tn, side) })}</div>;
  }
  const editable = canEditThis(m) && canEditMatch(tn, m);
  const cls = (i: 0 | 1) => (m.status === 'done' && m.winner !== 'draw' ? (m.winner === i ? 'winner' : 'loser') : '');
  const playing = m.status === 'pending' && !!m.tableId;
  const place = m.status === 'done' ? t('tn_m_done') : tableNameOf(m, tableName) ?? (at?.position ? `${at.position}.` : t('tn_m_waiting'));
  const score = m.status === 'done' ? formatScore(m, tn.settings, { bye: t('tn_bye'), draw: t('tn_draw') }) : undefined;
  const cells = (
    <>
      <span className={`table-name ${playing ? 'on' : ''}`}>{place}</span>
      <span className={`side-a ${cls(0)}`}>{sideName(tn, m.sides[0])}</span>
      <span className="score">{score ?? (editable ? '– : –' : '–')}</span>
      <span className={`side-b ${cls(1)}`}>{sideName(tn, m.sides[1])}</span>
    </>
  );
  // A turn or "done", not a table's name: on a phone it fits before the names.
  const look = `match ${playing ? 'playing' : 'brief'} ${isMine(tn, m, mineId) ? 'mine' : ''}`;
  return (
    <div className="match-item">
      <div className="match-line">
        {editable ? (
          <button
            type="button"
            className={`${look} clickable`}
            aria-expanded={editingId === m.id}
            onClick={() => setEditing(editingId === m.id ? null : m.id)}
          >
            {cells}
            <OpensResult />
          </button>
        ) : (
          <div className={look}>{cells}</div>
        )}
        {at?.menu}
      </div>
      {at?.away}
      {note?.(m)}
      {editingId === m.id && (
        <ResultEditor
          tournament={tn}
          match={m}
          onSave={(sets, seen) => onSave(m.id, sets, seen)}
          onClear={onClear && ((seen) => onClear(m.id, seen))}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** So many of those to come are shown at first. */
const NEXT_SHOWN = 6;

/**
 * The matches in three groups: played now, to come (in the order of the queue), played already
 * (folded while there are others). `roundByRound`: the next round is drawn when this one is over.
 */
export function MatchGroups({ placeOf, roundByRound, ...props }: MatchProps & { placeOf(m: Match): MatchPlace | undefined; roundByRound: boolean }) {
  const { t: tn, editingId, mineId } = props;
  const t = useT();
  const [all, setAll] = useState(false);
  const running = tn.status === 'running';
  // In a knockout those whose players are not known yet, and the byes, are on the bracket only.
  const known = tn.matches.filter((m) => !m.bye && m.sides.every((s) => s.participantIds.length));
  const byes = tn.matches.filter((m) => m.bye && !m.bracket);
  const now = known.filter((m) => m.status === 'pending' && m.tableId);
  const turn = (m: Match) => placeOf(m)?.position ?? Infinity;
  const next = known.filter((m) => m.status === 'pending' && !m.tableId).sort((a, b) => (turn(a) === turn(b) ? a.round - b.round : turn(a) - turn(b)));
  const done = known.filter((m) => m.status === 'done');
  // One's own, and the one being entered, are never among the hidden ones.
  const shown = next.filter((m, i) => all || next.length <= NEXT_SHOWN + 1 || i < NEXT_SHOWN || m.id === editingId || m.id === next.find((x) => isMine(tn, x, mineId))?.id);
  const row = (m: Match) => <MatchRow key={m.id} {...props} m={m} place={placeOf(m)} />;
  const rounds = [...new Set([...done, ...byes].map((m) => m.round))].sort((a, b) => b - a);
  const inRound = known.filter((m) => m.round === tn.round);
  return (
    // One list with headings, not a box for each group: a match that gets its table while its result
    // is being entered moves up, and what was typed stays.
    <div className="match-list">
      {running && roundByRound && (
        <p key="round" className="row">
          <b>{t('tn_round_n', { n: tn.round })}</b>
          <span className="badge">{t('tn_round_progress', { done: inRound.filter((m) => m.status === 'done').length, total: inRound.length })}</span>
        </p>
      )}
      {now.length > 0 && <h3 key="now">{t('pq_now')}</h3>}
      {now.map(row)}
      {next.length > 0 && <h3 key="next">{t('pq_next')}</h3>}
      {shown.map(row)}
      {shown.length < next.length && (
        <Button key="more" type="button" size="dense" className="self-start" onClick={() => setAll(true)}>
          {t('tn_more_matches', { n: next.length - shown.length })}
        </Button>
      )}
      {running && !now.length && !next.length && <p key="none" className="muted small">{t('pq_none')}</p>}
      {running && byes.filter((m) => m.round === tn.round).map((m) => <MatchRow key={m.id} {...props} m={m} />)}
      {done.length > 0 && (
        <details key="done" className="round" open={!running || done.some((m) => m.id === editingId)}>
          <summary>
            <b>{t('tn_played')}</b>
            <span className="badge">{done.length}</span>
          </summary>
          <div className="match-list">
            {rounds.map((r) => (
              <Fragment key={r}>
                {rounds.length > 1 && <h4>{t('tn_round_n', { n: r })}</h4>}
                {done.filter((m) => m.round === r).map(row)}
                {byes.filter((m) => m.round === r && !(running && r === tn.round)).map((m) => <MatchRow key={m.id} {...props} m={m} />)}
              </Fragment>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
