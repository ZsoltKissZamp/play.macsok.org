// Entering the result of a game.
import { useState } from 'react';
import type { GameRes } from '../../../../../shared/api';
import { drawDyp, targetOf } from '../../../../../shared/games/games';
import type { GameFormat, Sport } from '../../../../../shared/types';
import { useT } from '../../../../i18n';

const SIZE: Record<GameFormat, number> = { singles: 1, doubles: 2, dyp: 2 };

/** A new result: the two sides (DYP: drawn by the app), and the score. */
export function NewGame({ g, sport, busy, onSave }: { g: GameRes; sport: Sport; busy: boolean; onSave: (body: { sides: [string[], string[]]; score: [number, number] }) => void }) {
  const t = useT();
  const size = SIZE[g.format];
  const empty = () => Array.from({ length: size }, () => '');
  const [a, setA] = useState<string[]>(empty);
  const [b, setB] = useState<string[]>(empty);
  const [sa, setSa] = useState('');
  const [sb, setSb] = useState('');
  // The format changed: the sides start again.
  if (a.length !== size) {
    setA(empty());
    setB(empty());
  }
  if (g.players.length < size * 2) return <p className="muted small">{t('gm_need_players', { n: size * 2 })}</p>;
  const chosen = [...a, ...b].filter(Boolean);
  const ready = chosen.length === size * 2 && new Set(chosen).size === chosen.length && sa !== '' && sb !== '';
  const pick = (side: string, list: string[], set: (x: string[]) => void, i: number) => (
    <select key={i} aria-label={size > 1 ? `${side} ${i + 1}` : side} value={list[i]} onChange={(e) => set(list.map((x, j) => (j === i ? e.target.value : x)))}>
      <option value="">{t('gm_choose')}</option>
      {g.players.map((p) => (
        <option key={p.key} value={p.key} disabled={chosen.includes(p.key) && list[i] !== p.key}>
          {p.name || t('gm_local_player')}
          {p.local ? ` (${t('gm_local')})` : ''}
        </option>
      ))}
    </select>
  );
  const draw = () => {
    const [x, y] = drawDyp(
      g.players,
      g.games.map((x) => ({ sides: [x.sides[0], x.sides[1]] as never })),
    );
    setA(x);
    setB(y);
  };
  const score = (side: string, v: string, set: (s: string) => void) => (
    <input autoComplete="off" aria-label={`${side}: ${t('tn_col_points')}`} type="number" inputMode="numeric" min={0} max={99} value={v} placeholder={String(targetOf(sport))} onChange={(e) => set(e.target.value)} />
  );
  return (
    <form
      className="stack card-inset"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ sides: [a, b], score: [Number(sa), Number(sb)] });
        setSa('');
        setSb('');
        if (g.format === 'dyp') {
          setA(empty());
          setB(empty());
        }
      }}
    >
      <div className="row between">
        <h3>{t('gm_new')}</h3>
        {g.format === 'dyp' && g.players.length >= 4 && (
          <button type="button" className="btn btn-sm" onClick={draw}>
            🎲 {t('gm_draw')}
          </button>
        )}
      </div>
      <div className="gm-sides">
        <fieldset className="stack">
          <legend>{t('gm_side_a')}</legend>
          {a.map((_, i) => pick(t('gm_side_a'), a, setA, i))}
          {score(t('gm_side_a'), sa, setSa)}
        </fieldset>
        <fieldset className="stack">
          <legend>{t('gm_side_b')}</legend>
          {b.map((_, i) => pick(t('gm_side_b'), b, setB, i))}
          {score(t('gm_side_b'), sb, setSb)}
        </fieldset>
      </div>
      <button className="btn btn-primary self-start" disabled={busy || !ready}>
        {t('gm_save')}
      </button>
    </form>
  );
}
