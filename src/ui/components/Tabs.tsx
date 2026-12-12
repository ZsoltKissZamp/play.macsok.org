// Tabs for the long pages. The open one is in the address (?tab=), so a reload, a shared link and
// "← Back" from a page opened on a tab keep it. A tab's content is made when it is first opened and
// stays after that: a half-filled form is still there when one looks at another tab meanwhile.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

export interface Tab {
  id: string;
  label: string;
  /** Something waits there: how many. */
  count?: number;
  content: ReactNode;
}

/** `first`: the tab to start on when the address names none (the first one otherwise). */
export function Tabs({ tabs: all, first }: { tabs: Array<Tab | false | null | undefined>; first?: string }) {
  const tabs = all.filter((x): x is Tab => !!x);
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  // Decided once: what happens meanwhile does not take the reader to another tab.
  const [start] = useState(first);
  const has = (id: string | null | undefined) => tabs.some((x) => x.id === id);
  const asked = params.get('tab');
  const open = has(asked) ? asked! : has(start) ? start! : tabs[0]?.id;
  const seen = useRef(new Set<string>());
  seen.current.add(open);
  const uid = useId();
  const bar = useRef<HTMLDivElement>(null);

  // On a phone the bar scrolls sideways: the open tab is in sight.
  useEffect(() => {
    const b = bar.current;
    const el = b?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (b && el) b.scrollLeft = el.offsetLeft - (b.clientWidth - el.offsetWidth) / 2;
  }, [open]);

  const go = (id: string) =>
    setParams(
      (p) => {
        p.set('tab', id);
        return p;
      },
      { replace: true, state },
    );
  const onKey = (e: KeyboardEvent) => {
    const i = tabs.findIndex((x) => x.id === open);
    const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(tabs[to].id);
    document.getElementById(`${uid}-${tabs[to].id}`)?.focus({ preventScroll: true });
  };

  // Nothing to choose from: no bar.
  if (tabs.length < 2) return <>{tabs[0]?.content}</>;
  return (
    <>
      <div className="tabs no-print" role="tablist" ref={bar} onKeyDown={onKey}>
        {tabs.map((x) => (
          <button
            key={x.id}
            id={`${uid}-${x.id}`}
            type="button"
            role="tab"
            aria-selected={x.id === open}
            aria-controls={`${uid}-${x.id}-panel`}
            tabIndex={x.id === open ? 0 : -1}
            onClick={() => go(x.id)}
          >
            {x.label}
            {!!x.count && <span className="tab-count">{x.count}</span>}
          </button>
        ))}
      </div>
      {tabs.map(
        (x) =>
          seen.current.has(x.id) && (
            <div key={x.id} id={`${uid}-${x.id}-panel`} className="stack tab-panel" role="tabpanel" aria-labelledby={`${uid}-${x.id}`} hidden={x.id !== open}>
              {x.content}
            </div>
          ),
      )}
    </>
  );
}
