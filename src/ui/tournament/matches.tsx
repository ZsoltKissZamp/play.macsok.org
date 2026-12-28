// Matches, by round.
import type { ReactNode } from 'react';
import { formatScore } from '../../../shared/engine/result';
import { canEditMatch } from '../../../shared/engine/tournament';
import type { Match, SetScore, Tournament } from '../../../shared/engine/types';
import { useT } from '../../i18n';
import { ResultEditor } from './ResultEditor';
import { sideName } from './words';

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
  onSave(matchId: string, sets: SetScore[]): void;
  /** Organizers only: take a result back. */
  onClear?(matchId: string): void;
}

export const isMine = (tn: Tournament, m: Match, userId?: string) =>
  !!userId && m.sides.some((s) => s.participantIds.some((id) => tn.participants.find((p) => p.id === id)?.playerIds.includes(userId)));

/** After what a match's button shows (who plays, where it stands), said aloud only: what it does. */
export function OpensResult() {
  return <span className="sr-only">{useT()('tn_enter_result')}</span>;
}

export function MatchRow({ t: tn, m, tableName, editable: canEditThis, note, mineId, editingId, setEditing, onSave, onClear }: MatchProps & { m: Match }) {
  const t = useT();
  if (m.bye) {
    const side = m.sides[0].participantIds.length ? m.sides[0] : m.sides[1];
    return <div className="bye-row">{t('tn_bye_for', { name: sideName(tn, side) })}</div>;
  }
  const editable = canEditThis(m) && canEditMatch(tn, m);
  const cls = (i: 0 | 1) => (m.status === 'done' && m.winner !== 'draw' ? (m.winner === i ? 'winner' : 'loser') : '');
  const playing = m.status === 'pending' && !!m.tableId;
  const place = m.status === 'done' ? t('tn_m_done') : m.tableId ? tableName(m.tableId) : t('tn_m_waiting');
  const score = m.status === 'done' ? formatScore(m, tn.settings, { bye: t('tn_bye'), draw: t('tn_draw') }) : undefined;
  const cells = (
    <>
      <span className={`table-name ${playing ? 'on' : ''}`}>{place}</span>
      <span className={`side-a ${cls(0)}`}>{sideName(tn, m.sides[0])}</span>
      <span className="score">{score ?? (editable ? '– : –' : '–')}</span>
      <span className={`side-b ${cls(1)}`}>{sideName(tn, m.sides[1])}</span>
    </>
  );
  const look = `match ${playing ? 'playing' : ''} ${isMine(tn, m, mineId) ? 'mine' : ''}`;
  return (
    <>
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
      {note?.(m)}
      {editingId === m.id && (
        <ResultEditor
          tournament={tn}
          match={m}
          onSave={(sets) => onSave(m.id, sets)}
          onClear={onClear && (() => onClear(m.id))}
          onCancel={() => setEditing(null)}
        />
      )}
    </>
  );
}

/** Matches grouped by round; the latest round of a round-by-round mode comes first and open. */
export function RoundList(props: MatchProps & { latestFirst: boolean }) {
  const { t: tn, latestFirst } = props;
  const t = useT();
  const rounds = [...new Set(tn.matches.map((m) => m.round))].sort((a, b) => (latestFirst ? b - a : a - b));
  const order = (m: Match) => (m.bye ? 3 : m.status === 'done' ? 2 : m.tableId ? 0 : 1);
  const openRound = latestFirst ? tn.round : rounds.find((r) => tn.matches.some((m) => m.round === r && m.status === 'pending'));
  return (
    <div className="stack">
      {rounds.map((r) => {
        const ms = tn.matches.filter((m) => m.round === r).sort((a, b) => order(a) - order(b));
        const done = ms.filter((m) => m.status === 'done' && !m.bye).length;
        const total = ms.filter((m) => !m.bye).length;
        return (
          <details key={r} className="round" open={r === openRound || ms.some((m) => m.id === props.editingId)}>
            <summary>
              <b>{t('tn_round_n', { n: r })}</b>
              <span className="badge">{t('tn_round_progress', { done, total })}</span>
            </summary>
            <div style={{ marginTop: 6 }}>
              {ms.map((m) => (
                <MatchRow key={m.id} {...props} m={m} />
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}
