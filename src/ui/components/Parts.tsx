// A list of parts, each with a line on what it is for: a location's management (location/Manage.tsx),
// the admins' page. A part is opened by its own address (?tab=hours…), as when they were all tabs.
// On a wide screen the list stays beside the open part.
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { type Key, useT } from '../../i18n';
import type { Tab } from './Tabs';
import { useMedia } from '../lib/hooks';
import { Icon } from './Icon';
import { Button } from './controls';

export type PartGroups = Array<{ title: Key; parts: Array<[id: string, text: Key]> }>;

/**
 * `title`: the list's name, `home`: its own address (?tab=; '' when it is the page itself). `parts`: the
 * ones there are here, by id. `wait`: shown in place of a part while they are being asked for.
 */
export function Parts({ title, home, groups, parts, wait }: { title: string; home: string; groups: PartGroups; parts: Record<string, Tab>; wait?: ReactNode }) {
  const t = useT();
  const { pathname, state } = useLocation();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const ids = groups.flatMap((g) => g.parts.map(([id]) => id));
  const asked = params.get('tab') ?? '';
  const named = ids.includes(asked);
  const open = named && parts[asked] ? asked : null;
  const waiting = !open && !!wait && named;
  const narrow = useMedia('(max-width: 900px)');
  // As with the tabs: a part once opened stays, a half-filled form is still there after a look at another.
  const seen = useRef(new Set<string>());
  if (open) seen.current.add(open);
  const root = useRef<HTMLDivElement>(null);
  const last = useRef(asked);
  useEffect(() => {
    const before = last.current;
    last.current = asked;
    const el = root.current;
    if (before === asked || !el?.offsetParent) return;
    // Back on the list: at the part one was in. A part just opened: from its top.
    if (asked === home) el.querySelector<HTMLElement>(`[data-part="${before}"]`)?.focus();
    else if (named) {
      el.querySelector<HTMLElement>('.manage-part:not([hidden])')?.focus({ preventScroll: true });
      if (narrow || el.getBoundingClientRect().top < 0) el.scrollIntoView();
    }
  }, [asked, named, home, narrow]);
  const to = (id: string) => ({ pathname, search: id && `?tab=${id}` });

  return (
    <div className={`manage ${open || waiting ? 'manage-open' : ''}`} ref={root}>
      <nav className="manage-nav" aria-label={title}>
        {groups.map((g) => {
          const here = g.parts.filter(([id]) => parts[id]);
          return (
            here.length > 0 && (
              <section key={g.title} className="card">
                <h2>{t(g.title)}</h2>
                <ul>
                  {here.map(([id, text]) => (
                    <li key={id}>
                      {/* From one part to another beside it: Back leads to where the list was opened. */}
                      <Link to={to(id)} state={{ ...state, fromList: true }} replace={!!open} data-part={id} aria-current={id === open ? 'page' : undefined}>
                        <span className="manage-name">
                          {parts[id].label}
                          {!!parts[id].count && <span className="tab-count">{parts[id].count}</span>}
                        </span>
                        <span className="muted small manage-text">{t(text)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
      </nav>
      {waiting && wait}
      {ids.filter((id) => seen.current.has(id) && parts[id]).map((id) => (
        <div key={id} className="stack manage-part" role="region" aria-label={parts[id].label} tabIndex={-1} hidden={id !== open}>
          <Button
            kind="ghost"
            size="dense"
            className="self-start manage-back"
            to={to(home)}
            state={state}
            replace
            onClick={(e: MouseEvent) => {
              // Opened from the list: the same as the phone's Back.
              if (!state?.fromList) return;
              e.preventDefault();
              nav(-1);
            }}
          >
            <Icon name="back" /> {title}
          </Button>
          {parts[id].content}
        </div>
      ))}
    </div>
  );
}
