// Entering a match's result: under the match on a wide screen, a sheet from the bottom on a phone.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { endsByTwo, evaluateSets, rulesAt, setByTwo } from '../../../shared/engine/result';
import type { Match, SetScore, Tournament } from '../../../shared/engine/types';
import { useT } from '../../i18n';
import { Dialog } from '../components/Dialog';
import { useMedia } from '../lib/hooks';
import { sideName } from './words';
import { Button } from '../components/controls';

interface EditorProps {
  tournament: Tournament;
  match: Match;
  /** `seen`: the result there was when the editor opened (none: empty), which this one replaces. */
  onSave(sets: SetScore[], seen: SetScore[]): void;
  onClear?(seen: SetScore[]): void;
  onCancel(): void;
}

/** Enter saves, wherever one is in it; on a button it does what the button does. */
function Editor({ name, onCancel, onEnter, children }: { name: string; onCancel(): void; onEnter?(): boolean; children: ReactNode }) {
  // As wide as the styles make it a sheet (tournament.css).
  const sheet = useMedia('(max-width: 720px)');
  const box = useRef<HTMLDivElement>(null);
  // The dialog looks after the focus itself; beside the match we do.
  useLayoutEffect(() => {
    const el = box.current;
    if (sheet || !el) return;
    const opener = document.activeElement as HTMLElement | null;
    el.focus();
    return () => {
      if (el.contains(document.activeElement)) opener?.focus({ preventScroll: true });
    };
  }, [sheet]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !sheet) return onCancel();
    if (e.key !== 'Enter' || e.repeat) return;
    const button = (e.target as HTMLElement).closest('button');
    // On the score picked already, Enter goes on to the saving.
    if (button && button.getAttribute('aria-pressed') !== 'true') return;
    if (onEnter?.()) e.preventDefault();
  };
  if (sheet)
    return (
      <Dialog className="editor" label={name} closeOutside onClose={onCancel}>
        <div onKeyDown={onKey}>{children}</div>
      </Dialog>
    );
  return (
    <div ref={box} className="editor" role="group" aria-label={name} tabIndex={-1} onKeyDown={onKey}>
      {children}
    </div>
  );
}

type Partial = { a: number | null; b: number | null };

/** The other side's score to go with the one picked, where a set is won two ahead. */
function byTwo(v: number, other: number | null, target: number): number | null {
  if (other !== null && endsByTwo({ a: v, b: other }, target)) return other;
  // Picked the loser's: the winner's follows. Just the target: the loser's is still to come.
  if (v <= target - 2) return target;
  if (v === target && (other === null || other < target)) return null;
  // Past the target: this side won it, unless the other one is ahead already.
  return v > target && (other === null || other < v) ? v - 2 : v + 2;
}

export function ResultEditor({ tournament: tn, match, onSave, onClear, onCancel }: EditorProps) {
  const t = useT();
  const settings = rulesAt(tn, match);
  const maxSets = settings.winningSets * 2 - 1;
  const [sets, setSets] = useState<Partial[]>(() => (match.sets.length ? match.sets.map((s) => ({ ...s })) : [{ a: null, b: null }]));
  // The match is followed live underneath: another organizer may enter a result meanwhile.
  const [seen] = useState(match.sets);
  const complete = sets.filter((s): s is SetScore => s.a !== null && s.b !== null);
  const check = useMemo(() => evaluateSets(complete, settings), [complete, settings]);

  /** Whether this row's set is won two ahead: with the rule for the deciding set, as the ones before it ended. */
  const twoAhead = (i: number) => setByTwo(settings, sets.slice(0, i).filter((s): s is SetScore => s.a !== null && s.b !== null));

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
        if (twoAhead(i)) {
          next[other] = byTwo(v, s[other], settings.goalsToWin);
          return next;
        }
        // Picking the loser's score fills in the winner's.
        if (next[other] === null && v < settings.goalsToWin) next[other] = settings.goalsToWin;
        return next;
      }),
    );
  const save = () => {
    if (check.ok) onSave(complete, seen);
    return check.ok;
  };
  const name = `${nameA} – ${nameB}, ${t('tn_enter_result')}`;
  const foot = (
    <>
      {onClear && match.status === 'done' && (
        <Button onClick={() => onClear(seen)}>
          {t('tn_clear_result')}
        </Button>
      )}
      <Button kind="ghost" onClick={onCancel}>
        {t('cancel')}
      </Button>
    </>
  );

  if (settings.scoring === 'quick')
    return (
      <Editor name={name} onCancel={onCancel}>
        <div className="row quick-btns center">
          <Button kind="primary" size="big" onClick={() => onSave([{ a: 1, b: 0 }], seen)}>
            {t('tn_won', { name: nameA })}
          </Button>
          {settings.allowDraw && (
            <Button size="big" onClick={() => onSave([{ a: 0, b: 0 }], seen)}>
              {t('tn_draw_btn')}
            </Button>
          )}
          <Button kind="primary" size="big" onClick={() => onSave([{ a: 0, b: 1 }], seen)}>
            {t('tn_won', { name: nameB })}
          </Button>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 'var(--sp-2)' }}>
          {foot}
        </div>
      </Editor>
    );

  // Two ahead: past the target as far as the set has gone, and one step on.
  const top = (s: Partial, i: number) => (twoAhead(i) ? Math.max(settings.goalsToWin, s.a ?? 0, s.b ?? 0) + 2 : settings.goalsToWin);
  const scores = (s: Partial, i: number) => Array.from({ length: top(s, i) + 1 }, (_, v) => v);
  return (
    <Editor name={name} onCancel={onCancel} onEnter={save}>
      <div className="who">
        <span>{nameA}</span>
        <span className="muted small">{t('tn_vs')}</span>
        <span className="b">{nameB}</span>
      </div>
      {sets.map((s, i) => (
        <div key={i} className="score-row">
          <div>
            <div className="score-name">{nameA}</div>
            <div className="score-btns" role="group" aria-label={nameA}>
              {scores(s, i).map((v) => (
                <button key={v} type="button" className={s.a === v ? 'on' : ''} aria-pressed={s.a === v} onClick={() => pick(i, 'a', v)}>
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
            <div className="score-btns b" role="group" aria-label={nameB}>
              {scores(s, i).map((v) => (
                <button key={v} type="button" className={s.b === v ? 'on' : ''} aria-pressed={s.b === v} onClick={() => pick(i, 'b', v)}>
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>
      ))}
      <div className="row" style={{ marginTop: 'var(--sp-2)' }}>
        <span className="err grow">{complete.length > 0 && !check.ok && check.error ? t(check.error.key, check.error.params) : ''}</span>
        {foot}
        <Button kind="primary" disabled={!check.ok} onClick={save}>
          {t('save')}
        </Button>
      </div>
    </Editor>
  );
}
