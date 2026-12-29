// Entering the result of a game.
import { useState } from 'react';
import type { GameRes } from '../../../../../shared/api';
import { TOSS_DECIDES, type TossDecides } from '../../../../../shared/engine/types';
import { drawDyp, targetOf } from '../../../../../shared/games/games';
import type { Sport } from '../../../../../shared/types';
import { serverNow } from '../../../../api';
import { useT } from '../../../../i18n';
import { FRESH_TOSS_MS } from '../../tournament/MyMatchCard';
import { SIZE } from './choice';
import { Icon } from '../../../components/Icon';
import { Button } from '../../../components/controls';

export interface NewResult {
  sides: [string[], string[]];
  score: [number, number];
}

/** A new result: the two sides (DYP: drawn by the app), the coin toss before it if they want one, and the score. */
export function NewGame({
  g,
  sport,
  busy,
  onSave,
  onToss,
}: {
  g: GameRes;
  sport: Sport;
  busy: boolean;
  onSave: (result: NewResult) => void;
  onToss: (body: { sides: [string[], string[]]; decides: TossDecides }) => void;
}) {
  const t = useT();
  const size = SIZE[g.format];
  const empty = () => Array.from({ length: size }, () => '');
  // The sides of a toss (maybe on another phone) are the sides of the game.
  const [a, setA] = useState<string[]>(() => g.toss?.sides[0] ?? empty());
  const [b, setB] = useState<string[]>(() => g.toss?.sides[1] ?? empty());
  const [decides, setDecides] = useState<TossDecides>('choice');
  const [tossAt, setTossAt] = useState(g.toss?.at);
  if (g.toss && g.toss.at !== tossAt) {
    setTossAt(g.toss.at);
    setA(g.toss.sides[0]);
    setB(g.toss.sides[1]);
  }
  const [sa, setSa] = useState('');
  const [sb, setSb] = useState('');
  // The format changed: the sides start again.
  if (a.length !== size) {
    setA(empty());
    setB(empty());
  }
  if (g.players.length < size * 2) return <p className="muted small">{t('gm_need_players', { n: size * 2 })}</p>;
  const chosen = [...a, ...b].filter(Boolean);
  const sidesSet = chosen.length === size * 2 && new Set(chosen).size === chosen.length;
  const ready = sidesSet && sa !== '' && sb !== '';
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((k) => y.includes(k));
  // The toss is shown while its sides are the ones chosen.
  const toss = g.toss && same(g.toss.sides[0], a) && same(g.toss.sides[1], b) ? g.toss : undefined;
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
      className="gm-part"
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
          <Button type="button" size="dense" onClick={draw}>
            <Icon name="dice" /> {t('gm_draw')}
          </Button>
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
      {toss ? (
        <p className="toss" role="status">
          <span className={serverNow() - toss.at < FRESH_TOSS_MS ? 'coin coin-flip' : 'coin'} aria-hidden="true">
            <Icon name="coin" />
          </span>{' '}
          <b>{t(`tn_toss_won_${toss.decides}`, { name: toss.names[toss.winner] })}</b>
        </p>
      ) : (
        sidesSet && (
          <div className="form-row">
            <label>
              {t('tn_toss_decides')}
              <select name="tossDecides" value={decides} onChange={(e) => setDecides(e.target.value as TossDecides)}>
                {TOSS_DECIDES.map((x) => (
                  <option key={x} value={x}>
                    {t(`tn_toss_dec_${x}`)}
                  </option>
                ))}
              </select>
            </label>
            <Button type="button" disabled={busy || (!!g.toss && !g.isBooker)} onClick={() => onToss({ sides: [a, b], decides })}>
              <Icon name="coin" /> {t('tn_toss_btn')}
            </Button>
          </div>
        )
      )}
      <Button kind="primary" className="self-start" disabled={busy || !ready}>
        {t('gm_save')}
      </Button>
    </form>
  );
}
