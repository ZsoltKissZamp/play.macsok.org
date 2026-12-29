// Choosing what is played: singles, doubles, DYP.
import { useState } from 'react';
import { GAME_FORMATS, type GameFormat } from '../../../../../shared/types';
import { type Key, useT } from '../../../../i18n';
import { Button } from '../../../components/controls';

export const FORMAT_KEYS: Record<GameFormat, Key> = { singles: 'gm_singles', doubles: 'gm_doubles', dyp: 'gm_dyp' };

/** Players on a side. */
export const SIZE: Record<GameFormat, number> = { singles: 1, doubles: 2, dyp: 2 };

export function FormatSelect({ value, onChange, disabled }: { value: GameFormat; onChange: (f: GameFormat) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <select name="format" aria-label={t('gm_format')} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as GameFormat)}>
      {GAME_FORMATS.map((f) => (
        <option key={f} value={f}>
          {t(FORMAT_KEYS[f])}
        </option>
      ))}
    </select>
  );
}

/** At booking: a game for the stats, and its format. */
export function GameChoice({ format, onChange }: { format: GameFormat | null; onChange: (f: GameFormat | null) => void }) {
  const t = useT();
  return (
    <div className="stack">
      <label className="check">
        <input type="checkbox" checked={format !== null} onChange={(e) => onChange(e.target.checked ? 'singles' : null)} />
        {t('gm_toggle')}
      </label>
      {format !== null && (
        <label>
          {t('gm_format')}
          <FormatSelect value={format} onChange={onChange} />
        </label>
      )}
    </div>
  );
}

/** The booker's running booking without a game: a line, and in it they can still start one. */
export function GameStarter({ onStart, busy }: { onStart: (f: GameFormat) => void; busy: boolean }) {
  const t = useT();
  const [format, setFormat] = useState<GameFormat>('singles');
  return (
    <details className="card">
      <summary>{t('gm_title')}</summary>
      <div className="form-row">
        <label>
          {t('gm_format')}
          <FormatSelect value={format} onChange={setFormat} />
        </label>
        <Button kind="primary" disabled={busy} onClick={() => onStart(format)}>
          {t('gm_start')}
        </Button>
      </div>
    </details>
  );
}
