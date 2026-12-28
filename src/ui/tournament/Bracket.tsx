// The bracket of the knockout modes.
import { canEditMatch } from '../../../shared/engine/tournament';
import type { Match, Tournament } from '../../../shared/engine/types';
import { type T, useT } from '../../i18n';
import { ResultEditor } from './ResultEditor';
import { modeLabel } from './labels';
import { isMine, type MatchProps, OpensResult } from './matches';
import { sideName } from './words';

interface Column {
  title: string;
  matches: Match[];
}

interface Section {
  title: string;
  cols: Column[];
}

/** Column title by how many rounds are left after this one. */
const roundTitle = (t: T, left: number, r: number) =>
  left === 0 ? t('tn_br_final') : left === 1 ? t('tn_br_semi') : left === 2 ? t('tn_br_quarter') : t('tn_round_n', { n: r });

const upperTitle = (t: T, left: number, r: number) =>
  left === 0 ? t('tn_br_upper_final') : left === 1 ? t('tn_br_upper_semi') : t('tn_round_n', { n: r });

/** Bracket columns: one section for single elimination, upper/lower/final for double. */
function bracketSections(tn: Tournament, t: T): Section[] {
  const bySlot = (a: Match, b: Match) => a.bracket!.slot - b.bracket!.slot;
  const columns = (stage: string, title: (r: number, max: number) => string, hide: (m: Match) => boolean = () => false) => {
    const ms = tn.matches.filter((m) => m.bracket?.stage === stage);
    const r = (m: Match) => m.bracket!.round ?? m.round;
    const max = Math.max(0, ...ms.map(r));
    return Array.from({ length: max }, (_, i) => i + 1)
      .map((round) => ({ title: title(round, max), matches: ms.filter((m) => r(m) === round && !hide(m)).sort(bySlot) }))
      .filter((c) => c.matches.length);
  };
  if (tn.mode !== 'double_elimination') {
    const third = tn.matches.find((m) => m.bracket?.stage === 'third');
    return [
      {
        title: '',
        cols: [...columns('main', (r, max) => roundTitle(t, max - r, r)), ...(third ? [{ title: t('tn_br_third'), matches: [third] }] : [])],
      },
    ];
  }
  const void_ = (m: Match) => m.bye && m.sides.every((s) => !s.participantIds.length);
  const final = tn.matches.find((m) => m.bracket?.stage === 'final')!;
  const reset = tn.matches.find((m) => m.bracket?.stage === 'reset')!;
  return [
    { title: t('tn_br_upper'), cols: columns('winners', (r, max) => upperTitle(t, max - r, r)) },
    // Lower-bracket byes are only bookkeeping; hide them.
    {
      title: t('tn_br_lower'),
      cols: columns('losers', (r, max) => (r === max ? t('tn_br_lower_final') : t('tn_round_n', { n: r })), (m) => m.bye),
    },
    {
      title: t('tn_br_final'),
      cols: [{ title: t('tn_br_grand_final'), matches: [final] }, ...(void_(reset) ? [] : [{ title: t('tn_br_reset'), matches: [reset] }])],
    },
  ];
}

export function Bracket(props: MatchProps) {
  const { t: tn, tableName, editingId, setEditing, editable: canEditThis, note, mineId } = props;
  const t = useT();
  const editing = tn.matches.find((m) => m.id === editingId);
  const box = (m: Match) => {
    const editable = canEditThis(m) && canEditMatch(tn, m);
    const line = (i: 0 | 1) => {
      const ids = m.sides[i].participantIds;
      const win = m.status === 'done' && m.winner === i;
      const score = m.status === 'done' && !m.bye && tn.settings.scoring === 'goals' ? m.sets.map((s) => (i === 0 ? s.a : s.b)).join(' ') : '';
      return (
        <span className={`line ${win ? 'win' : ''}`}>
          {ids.length ? <span>{sideName(tn, m.sides[i])}</span> : <span className="tbd">{m.bye ? t('tn_bye') : '–'}</span>}
          <span>{score}</span>
        </span>
      );
    };
    const place = m.status === 'done' ? t('tn_m_done') : m.tableId ? tableName(m.tableId) : canEditMatch(tn, m) ? t('tn_m_waiting') : t('tn_m_not_ready');
    const lines = (
      <>
        {line(0)}
        {line(1)}
        {!m.bye && <span className="meta">{place}</span>}
      </>
    );
    return (
      <div key={m.id} className={`bm ${editable ? '' : 'locked'} ${isMine(tn, m, mineId) ? 'mine' : ''}`}>
        {editable ? (
          <button
            type="button"
            className="bm-open"
            aria-expanded={editingId === m.id}
            onClick={() => setEditing(editingId === m.id ? null : m.id)}
          >
            {lines}
            <OpensResult />
          </button>
        ) : (
          lines
        )}
        {note?.(m)}
      </div>
    );
  };
  return (
    <div className="stack">
      {bracketSections(tn, t).map((sec) => (
        <div key={sec.title}>
          {sec.title && <h3 className="bracket-title">{sec.title}</h3>}
          {/* Reachable with the keyboard too: the arrows scroll it. */}
          <div className="bracket" tabIndex={0} role="group" aria-label={sec.title || modeLabel(t, tn.mode)}>
            {sec.cols.map((col, i) => (
              <div key={i} className="col">
                <h3>{col.title}</h3>
                {col.matches.map(box)}
              </div>
            ))}
          </div>
        </div>
      ))}
      {editing && (
        <ResultEditor
          tournament={tn}
          match={editing}
          onSave={(sets) => props.onSave(editing.id, sets)}
          onClear={props.onClear && (() => props.onClear!(editing.id))}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}
