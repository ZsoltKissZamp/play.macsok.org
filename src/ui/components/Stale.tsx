// What is on the page may be old: the server does not answer (or no longer lets this be seen).
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { fmtDateTime, fmtTime, HERE, toDay } from '../lib/format';
import type { Trouble } from '../lib/hooks';
import { ErrorBox } from './basics';
import { Icon } from './Icon';

/** Where the header shows it (App.tsx): in sight however far the page is scrolled, and read out once. */
export const STALE_PLACE = 'stale-place';

/** For a page with data on it, from its usePoll. It goes by itself when the server answers. */
export function Stale({ trouble }: { trouble: Trouble | null }) {
  const t = useT();
  if (!trouble) return null;
  if ('error' in trouble) return <ErrorBox error={trouble.error} />;
  const place = document.getElementById(STALE_PLACE);
  if (!place) return null;
  const { since } = trouble;
  const time = (toDay(since, HERE) === toDay(Date.now(), HERE) ? fmtTime : fmtDateTime)(t, since, HERE);
  return createPortal(
    <p className="strip strip-stale">
      <Icon name="warn" /> {t('stale', { time })}
    </p>,
    place,
  );
}
