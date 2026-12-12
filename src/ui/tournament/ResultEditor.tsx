// Entering a match's result.
import { useEffect, useMemo, useState } from 'react';
import { evaluateSets } from '../../../shared/engine/result';
import type { Match, SetScore, Tournament } from '../../../shared/engine/types';
import { useT } from '../../i18n';
import { sideName } from './words';

interface EditorProps {
  tournament: Tournament;
  match: Match;
  onSave(sets: SetScore[]): void;
  onClear?(): void;
  onCancel(): void;
}

type Partial = { a: number | null; b: number | null };

export function ResultEditor({ tournament: tn, match, onSave, onClear, onCancel }: EditorProps) {
  const t = useT();
  const { settings } = tn;
  const maxSets = settings.winningSets * 2 - 1;
  const [sets, setSets] = useState<Partial[]>(() => (match.sets.length ? match.sets.map((s) => ({ ...s })) : [{ a: null, b: null }]));
  const complete = sets.filter((s): s is SetScore => s.a !== null && s.b !== null);
  const check = useMemo(() => evaluateSets(complete, settings), [complete, settings]);

  // Show the next set row once the previous one is filled and the match is still open.
  useEffect(() => {
    const last = sets[sets.length - 1];
    if (last.a !== null && last.b !== null && !check.ok && sets.length < maxSets) setSets((s) => [...s, { a: null, b: null }]);
  }, [sets, check.ok, maxSets]);

  const nameA = sideName(tn, match.sides[0]);
  const nameB = sideName(tn, match.sides[1]);
  const pick = (i: number, side: 'a' | 'b', v: number) =>
    setSets((all) =>
      all.slice(0, i + 1).map((s, k) => {
        if (k !== i) return s;
        const other = side === 'a' ? 'b' : 'a';
        const next = { ...s, [side]: v };
        // Picking the loser's score fills in the winner's.
        if (next[other] === null && v < settings.goalsToWin) next[other] = settings.goalsToWin;
        return next;
      }),
    );
  const save = () => check.ok && onSave(complete);
  const foot = (
    <>
      {onClear && match.status === 'done' && (
        <button className="btn btn-ghost" onClick={onClear}>
          {t('tn_clear_result')}
        </button>
      )}
      <button className="btn btn-ghost" onClick={onCancel}>
        {t('cancel')}
      </button>
    </>
  );

  if (settings.scoring === 'quick')
    return (
      <>
        <div className="sheet-backdrop" onClick={onCancel} />
        <div className="editor">
          <div className="row quick-btns center">
            <button className="btn btn-big btn-primary" onClick={() => onSave([{ a: 1, b: 0 }])}>
              {t('tn_won', { name: nameA })}
            </button>
            {settings.allowDraw && (
              <button className="btn btn-big" onClick={() => onSave([{ a: 0, b: 0 }])}>
                {t('tn_draw_btn')}
              </button>
            )}
            <button className="btn btn-big btn-primary" onClick={() => onSave([{ a: 0, b: 1 }])}>
              {t('tn_won', { name: nameB })}
            </button>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            {foot}
          </div>
        </div>
      </>
    );

  const scores = Array.from({ length: settings.goalsToWin + 1 }, (_, i) => i);
  return (
    <>
      <div className="sheet-backdrop" onClick={onCancel} />
      <div className="editor" onKeyDown={(e) => e.key === 'Enter' && save()} tabIndex={-1}>
        <div className="who">
          <span>{nameA}</span>
          <span className="muted small">{t('tn_vs')}</span>
          <span className="b">{nameB}</span>
        </div>
        {sets.map((s, i) => (
          <div key={i} className="score-row">
            <div>
              <div className="score-name">{nameA}</div>
              <div className="score-btns">
                {scores.map((v) => (
                  <button key={v} className={s.a === v ? 'on' : ''} onClick={() => pick(i, 'a', v)}>
                    {v}
                  </button>
                ))}
              </div>
            </div>
            <div className="mid">
              {s.a ?? '–'}:{s.b ?? '–'}
              {maxSets > 1 && <div className="muted small">{t('tn_set_n', { n: i + 1 })}</div>}
            </div>
            <div>
              <div className="score-name">{nameB}</div>
              <div className="score-btns b">
                {scores.map((v) => (
                  <button key={v} className={s.b === v ? 'on' : ''} onClick={() => pick(i, 'b', v)}>
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
        <div className="row" style={{ marginTop: 10 }}>
          <span className="err grow">{complete.length > 0 && !check.ok && check.error ? t(check.error.key, check.error.params) : ''}</span>
          {foot}
          <button className="btn btn-primary" disabled={!check.ok} onClick={save}>
            {t('save')}
          </button>
        </div>
      </div>
    </>
  );
}
