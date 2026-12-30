// The strip under the header, on every page: the most urgent of what is going on with the user
// (status.ts), the rest behind a button. Not on the page it would lead to.
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { type T, useT } from '../i18n';
import { gearKey } from '../ui/components';
import { fmtLeft, fmtTime } from '../ui/lib/format';
import { useMe, useNow } from '../ui/lib/hooks';
import { type StatusItem, statusItems } from './status';
import { Icon } from '../ui/components/Icon';

/** The words of an item: the main ones, and what comes after them (no countdown: it is read out). */
function words(t: T, x: StatusItem): [string, string] {
  switch (x.kind) {
    case 'offer':
      return [t('strip_offered'), x.tableName];
    case 'ball':
      return [t(gearKey('ball_due', x.sport)), x.locationName];
    case 'match':
      return [x.tableName ?? x.name, t('ev_my_match_vs', { name: x.opponent })];
    case 'pending':
      return [x.tableName, t('home_pending')];
    case 'queue':
      return [t('t_queue_pos', { n: x.position }), x.tableName];
    case 'tournament':
      return [x.name, x.locationName];
    case 'ending':
    case 'running':
      return [x.tableName, x.locationName];
  }
}

export function StatusStrip() {
  const t = useT();
  const me = useMe();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const busy = !!me?.activity?.queue || !!me?.myNow.length;
  const now = useNow(busy ? 1000 : 60_000);
  const all = statusItems(me, now);
  const items = all.filter((x) => pathname !== x.to);
  return (
    <>
      {/* Read out when it changes, whichever page is open. */}
      <p className="sr-only" role="status">
        {all[0] && words(t, all[0]).join(' · ')}
      </p>
      {(open ? items : items.slice(0, 1)).map((x, i) => (
        <div key={x.key} className={`strip strip-${x.kind}`}>
          <Item x={x} now={now} />
          {i === 0 && items.length > 1 && (
            <button type="button" className="strip-more" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? t('close') : t('strip_more', { n: items.length - 1 })}
            </button>
          )}
        </div>
      ))}
    </>
  );
}

function Item({ x, now }: { x: StatusItem; now: number }) {
  const t = useT();
  const [main, rest] = words(t, x);
  const time =
    x.kind === 'offer' && x.until !== undefined
      ? fmtLeft(x.until - now)
      : x.kind === 'ending'
        ? t('remaining', { time: fmtLeft(x.endsAt - now) })
        : x.kind === 'running'
          ? t('until', { time: fmtTime(t, x.endsAt, x.tz) })
          : null;
  const inside = (
    <>
      <span className="strip-text">
        <b>{main}</b>
        {main.endsWith('!') ? ' ' : ' · '}
        {rest}
      </span>
      {time && <span className="strip-time">{time}</span>}
      {x.kind === 'offer' ? <span className="strip-go">{t('strip_book')}</span> : x.to && <Icon name="right" />}
    </>
  );
  return x.to ? (
    <Link to={x.to} className="strip-item">
      {inside}
    </Link>
  ) : (
    <div className="strip-item">{inside}</div>
  );
}
