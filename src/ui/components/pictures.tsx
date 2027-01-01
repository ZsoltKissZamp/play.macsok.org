// Pictures: profile pictures, galleries, the large view, choosing one to send.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { imgUrl, smallImgUrl } from '../lib/images';
import { Dialog } from './Dialog';
import { Button } from './controls';
import { Icon } from './Icon';

/** A whole character: an emoji is more than one code unit, or even a few characters joined. */
const firstLetter = (w: string) =>
  'Segmenter' in Intl ? [...new Intl.Segmenter().segment(w)][0].segment : [...w][0];

/** A profile picture, or the initials in a circle. */
export function Avatar({ id, name, size = 40 }: { id?: string; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (id && !broken)
    return <img className="avatar" src={imgUrl(id)} alt={name} style={style} loading="lazy" onError={() => setBroken(true)} />;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => firstLetter(w).toUpperCase())
    .join('');
  return (
    <span className="avatar avatar-none" style={style} aria-hidden>
      {initials || '?'}
    </span>
  );
}

/** The photos made large, and which of them is shown. */
interface Shown {
  ids: string[];
  at: number;
  alt: string;
}

const ShowLarge = createContext<(photos: Shown) => void>(() => undefined);

/**
 * The large photo belongs to the page, not to its thumbnails: those may be drawn anew under it, when the
 * bar's part of a location's page arrives.
 */
export function LargePhotos({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  return (
    <ShowLarge.Provider value={setShown}>
      {children}
      {shown && <Lightbox {...shown} onMove={(at) => setShown({ ...shown, at })} onClose={() => setShown(null)} />}
    </ShowLarge.Provider>
  );
}

/**
 * Thumbnails; a tap shows the picture large (arrows and swipes step through them). `noSmall`: for
 * pictures that are only stored in full (feedback, fault reports).
 */
export function Gallery({ ids, alt, small = false, noSmall = false }: { ids: string[]; alt: string; small?: boolean; noSmall?: boolean }) {
  const showLarge = useContext(ShowLarge);
  if (!ids.length) return null;
  return (
    <div className={`gallery ${small ? 'gallery-small' : ''}`}>
      {ids.map((id, i) => (
        <button key={id} type="button" className="gallery-item" onClick={() => showLarge({ ids, at: i, alt })}>
          <img src={noSmall ? imgUrl(id) : smallImgUrl(id)} alt={alt} loading="lazy" />
        </button>
      ))}
    </div>
  );
}

function Lightbox(p: Shown & { onMove: (i: number) => void; onClose: () => void }) {
  const t = useT();
  const n = p.ids.length;
  const step = (d: number) => p.onMove((p.at + d + n) % n);
  const touch = useRef<number | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <Dialog className="lightbox" label={p.alt} onClose={p.onClose}>
      <div
        className="lightbox-in"
        onClick={p.onClose}
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - (touch.current ?? e.changedTouches[0].clientX);
          if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
          touch.current = null;
        }}
      >
        <img src={imgUrl(p.ids[p.at])} alt={p.alt} onClick={(e) => (e.stopPropagation(), n > 1 && step(1))} />
        {n > 1 && (
          <>
            <button type="button" className="lightbox-prev" aria-label={t('photo_prev')} onClick={(e) => (e.stopPropagation(), step(-1))}>
              <Icon name="left" />
            </button>
            <button type="button" className="lightbox-next" aria-label={t('photo_next')} onClick={(e) => (e.stopPropagation(), step(1))}>
              <Icon name="right" />
            </button>
            <span className="lightbox-count">
              {p.at + 1}/{n}
            </span>
          </>
        )}
        <button type="button" className="lightbox-close" onClick={p.onClose}>
          {t('close')}
        </button>
      </div>
    </Dialog>
  );
}

/** A button that picks a picture (on phones: the camera or the gallery). */
export function PhotoButton({ label, busy, onFile, className }: { label: string; busy?: boolean; onFile: (f: File) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" size="dense" className={className} disabled={busy} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        name="photo"
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </>
  );
}
