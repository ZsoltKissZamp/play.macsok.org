// The one window over the page (approving, scanning, a picture made large…): the browser's own
// <dialog>. It keeps the focus inside, Escape and the phone's Back close it, and the focus returns
// to the button that opened it.
import { useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';

export function Dialog({
  title,
  label,
  text,
  role,
  className = 'modal card',
  closeOutside = false,
  onClose,
  children,
}: {
  /** Its heading, and its name. */
  title?: ReactNode;
  /** Its name where it has no heading of this kind. */
  label?: string;
  /** What is said under its heading: read out with its name. */
  text?: string;
  role?: 'alertdialog';
  className?: string;
  /** A tap beside it closes it too: only where nothing half done is lost. */
  closeOutside?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const gone = useRef(false);
  useLayoutEffect(() => {
    const d = ref.current!;
    gone.current = false;
    // A browser too old for it still shows it (the styles place it over the page).
    if (!d.showModal) d.setAttribute('open', '');
    else if (!d.open) d.showModal();
    // By itself it starts on its first button; a form may ask for its field.
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    // Closed before it is taken away: only then does the browser give the focus back.
    return () => {
      gone.current = true;
      d.close?.();
    };
  }, []);
  const outside = (e: MouseEvent) => {
    if (e.target !== ref.current) return;
    const r = ref.current!.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
  };
  return (
    <dialog
      ref={ref}
      role={role}
      className={className}
      aria-label={title ? undefined : label}
      aria-labelledby={title ? id : undefined}
      aria-describedby={text ? `${id}-text` : undefined}
      // Escape, Back. React passes on the closing of a dialog inside this one too, and the event of our
      // own close() above comes late: neither is the user's.
      onClose={(e) => e.target === e.currentTarget && !gone.current && !e.currentTarget.open && onClose()}
      onClick={closeOutside ? outside : undefined}
    >
      {title && <h2 id={id}>{title}</h2>}
      {text && <p id={`${id}-text`}>{text}</p>}
      {children}
    </dialog>
  );
}
