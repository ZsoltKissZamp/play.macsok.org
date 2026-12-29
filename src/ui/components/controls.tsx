// What is tapped, the same on every page: a button, a choice of a few, a chip, a switch.
import type { ComponentProps, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

interface Look {
  /**
   * `primary`: what is to be done here, one in a card. `danger`: something is lost by it.
   * `destroy`: the same, where it is already being asked about. `ghost`: cancel, close, a detail;
   * never what cannot be taken back. `link`: in the middle of a text. Without it: anything else.
   */
  kind?: 'primary' | 'ghost' | 'danger' | 'destroy' | 'link';
  /** `dense`: in a list's rows; as high as the others on a touch screen. */
  size?: 'big' | 'dense';
}
type AsButton = ComponentProps<'button'> & { to?: undefined; href?: undefined };
type AsPage = LinkProps & { href?: undefined };
type AsAddress = ComponentProps<'a'> & { href: string; to?: undefined };

/** A button; with `to` a link to one of the app's pages, with `href` to anything else, that looks the same. */
export function Button({ kind, size, className, ...rest }: Look & (AsButton | AsPage | AsAddress)) {
  const look = kind === 'link' ? 'btn-link' : ['btn', size && `btn-${size}`, kind && `btn-${kind}`].filter(Boolean).join(' ');
  const cls = className ? `${look} ${className}` : look;
  if (rest.to !== undefined) return <Link {...rest} className={cls} />;
  if (rest.href !== undefined) return <a {...rest} className={cls} />;
  return <button {...rest} className={cls} />;
}

/** One of a few, all in sight: `label` says of what. The choice is made at the tap. */
export function Segmented<V extends string | number>({
  label,
  options,
  value,
  disabled,
  className = '',
  onChange,
}: {
  label: string;
  options: ReadonlyArray<readonly [V, ReactNode]>;
  value: V;
  disabled?: boolean;
  className?: string;
  onChange: (v: V) => void;
}) {
  return (
    <div className={`seg ${className}`} role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" className={v === value ? 'on' : ''} aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** One of many, or any number of them: in a row that goes on in the next line. */
export function Chip({ on, ...rest }: { on: boolean } & Omit<ComponentProps<'button'>, 'className' | 'type'>) {
  return <button {...rest} type="button" className={on ? 'chip on' : 'chip'} aria-pressed={on} />;
}

/** On or off, and saved at the tap. (What a form's button saves, or what is accepted, is a checkbox.) */
export function Switch({
  name,
  on,
  disabled,
  className = '',
  children,
  onChange,
}: {
  name?: string;
  on: boolean;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className={`switch ${className}`}>
      <input name={name} type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
