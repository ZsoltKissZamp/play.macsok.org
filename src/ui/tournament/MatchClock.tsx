// How long a match has been played, or took.
import { playedMs } from '../../../shared/engine/result';
import type { Match } from '../../../shared/engine/types';
import { useT } from '../../i18n';
import { fmtLeft } from '../lib/format';
import { useNow } from '../lib/hooks';

/** The running clock only: minutes and seconds since the start. */
export function Ticking({ since }: { since: number }) {
  return <>{fmtLeft(useNow() - since)}</>;
}

/** The same in words. */
export function Running({ since }: { since: number }) {
  return <>{useT()('tn_started', { time: fmtLeft(useNow() - since) })}</>;
}

/** Nothing for a match nobody started. */
export function MatchClock({ m }: { m: Match }) {
  const t = useT();
  const took = playedMs(m);
  if (took !== null) return <>{t('tn_took', { time: fmtLeft(took) })}</>;
  return m.startedAt ? <Running since={m.startedAt} /> : null;
}
