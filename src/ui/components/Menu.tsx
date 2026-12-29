// The three dots: what is done rarely, behind one button, so it is not hit by mistake. The arrows walk in it,
// Escape and a tap elsewhere close it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Icon, type IconName } from './Icon';

export interface MenuItem {
  label: string;
  icon?: IconName;
  danger?: boolean;
  disabled?: boolean;
  onPick: () => void;
}

/** `name`: whose menu it is ("More actions: Table 1"). Without items there is no button. */
export function Menu({ name, items: all }: { name: string; items: Array<MenuItem | false | null | undefined> }) {
  const items = all.filter((x): x is MenuItem => !!x);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const entries = () => [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
  // No room under the button: above it.
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    const b = button.current?.getBoundingClientRect();
    const h = root.current?.querySelector<HTMLElement>('.menu-list')?.offsetHeight ?? 0;
    // On a phone the navigation is at the bottom.
    const nav = document.querySelector('.nav-bar')?.getBoundingClientRect().top ?? 0;
    const end = nav > window.innerHeight / 2 ? nav : window.innerHeight;
    if (open && b) setUp(b.bottom + h > end && b.top - h > 60);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus();
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  if (!items.length) return null;
  /** The focus back on the button first: a window the item opens gives it back there. */
  const close = () => {
    button.current?.focus();
    setOpen(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Tab') return setOpen(false);
    if (e.key === 'Escape') {
      e.preventDefault();
      return close();
    }
    const list = entries();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    list[to]?.focus();
  };
  return (
    <div className="menu no-print" ref={root}>
      <button ref={button} type="button" className="menu-btn" aria-label={name} title={name} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <Icon name="more" />
      </button>
      {open && (
        <div id={id} role="menu" aria-label={name} className={`menu-list ${up ? 'up' : ''}`} onKeyDown={onKey}>
          {items.map((x) => (
            <button
              key={x.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={x.danger ? 'danger' : undefined}
              disabled={x.disabled}
              onClick={() => {
                close();
                x.onPick();
              }}
            >
              {x.icon && <Icon name={x.icon} />}
              {x.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
