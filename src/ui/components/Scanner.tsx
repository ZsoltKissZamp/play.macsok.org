// The QR scanner (the bar's, and the players', from every page): the back camera, read with the browser's own BarcodeDetector where
// there is one (Chrome on Android), otherwise with jsQR (loaded only when needed, e.g. Safari).
import { useEffect, useRef, useState } from 'react';
import { errorText, useT } from '../../i18n';
import { Dialog } from './Dialog';
import { Button } from './controls';

interface Detector {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}
type DetectorCtor = (new (o: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> };

async function makeReader(): Promise<(video: HTMLVideoElement, canvas: HTMLCanvasElement) => Promise<string | null>> {
  const BD = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (BD && (await BD.getSupportedFormats?.())?.includes('qr_code')) {
    const d = new BD({ formats: ['qr_code'] });
    return async (video) => (await d.detect(video))[0]?.rawValue ?? null;
  }
  const jsQR = (await import('jsqr')).default;
  return async (video, canvas) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    // A smaller frame is plenty for a phone held up to the camera, and much faster.
    const scale = Math.min(1, 640 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
  };
}

/** The reader's code could not be downloaded: tried again so often (ms). */
const READER_RETRY = 2_000;

/** Full-screen camera; calls onText with the first QR code it reads. */
export function Scanner({
  onText,
  onClose,
  error,
  title,
  noCameraText,
}: {
  onText: (text: string) => void;
  onClose: () => void;
  error?: string | null;
  /** What to hold up to the camera (default: the bar's text). */
  title?: string;
  /** What to do without a camera (default: the bar's way, with the player's code). */
  noCameraText?: string;
}) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [noCamera, setNoCamera] = useState(false);
  const [noReader, setNoReader] = useState(false);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    let last = '';
    const startReading = async () => {
      let read: Awaited<ReturnType<typeof makeReader>>;
      try {
        read = await makeReader();
      } catch {
        // The picture shows, but nothing would be read from it.
        if (stopped) return;
        setNoReader(true);
        timer = window.setTimeout(() => void startReading(), READER_RETRY);
        return;
      }
      setNoReader(false);
      const tick = async () => {
        if (stopped) return;
        try {
          const text = await read(video.current!, canvas.current!);
          // The same code again only after it left the picture: no double submits.
          if (text && text !== last) onTextRef.current(text);
          last = text ?? '';
        } catch {
          /* a frame that could not be read */
        }
        timer = window.setTimeout(tick, 200);
      };
      void tick();
    };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch {
        setNoCamera(true);
        return;
      }
      if (stopped) return stream.getTracks().forEach((tr) => tr.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      await startReading();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const problem = noReader ? 'err_network' : error;
  return (
    <Dialog title={title ?? t('bar_scan_title')} className="modal card scanner" onClose={onClose}>
      {noCamera ? (
        <div className="alert alert-warn">{noCameraText ?? t('bar_scan_no_camera')}</div>
      ) : (
        <div className="scanner-view">
          <video ref={video} playsInline muted />
          <div className="scanner-frame" aria-hidden />
        </div>
      )}
      <canvas ref={canvas} hidden />
      {problem && <div className="alert alert-danger">{errorText(t, problem)}</div>}
      <Button onClick={onClose}>
        {t('close')}
      </Button>
    </Dialog>
  );
}
