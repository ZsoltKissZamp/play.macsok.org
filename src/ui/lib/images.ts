// Pictures leave the phone small: turned upright, at most `maxSide` pixels, re-encoded as JPEG
// (which also drops the camera's metadata, the GPS position included).
import { MAX_IMAGE_BYTES, MAX_SMALL_IMAGE_BYTES, SMALL_IMAGE_SIDE } from '../../../shared/types';

export const imgUrl = (id: string) => `/api/img/${encodeURIComponent(id)}`;

/** A location's or a table's photo for a list (the full one, if it has no small version). */
export const smallImgUrl = (id: string) => `${imgUrl(id)}?size=small`;

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // Older browsers (and some formats): through an <img>, which also applies the orientation.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * The file as a base64 JPEG for the upload. `square`: cut to the middle square (profile
 * pictures). Throws 'err_bad_image' when it is not a picture the browser can read.
 */
export async function toJpeg(file: Blob, maxSide: number, square = false, maxBytes = MAX_IMAGE_BYTES): Promise<string> {
  let src: ImageBitmap | HTMLImageElement;
  try {
    src = await decode(file);
  } catch {
    throw new Error('err_bad_image');
  }
  const w0 = src.width;
  const h0 = src.height;
  const side = Math.min(w0, h0);
  const [sx, sy, sw, sh] = square ? [(w0 - side) / 2, (h0 - side) / 2, side, side] : [0, 0, w0, h0];
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('err_bad_image');
  ctx.fillStyle = '#fff'; // transparent PNGs: white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  if ('close' in src) src.close();
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', quality));
    if (blob && blob.size <= maxBytes * 0.95) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    }
  }
  throw new Error('err_bad_image');
}

/** The small version of a photo, for the lists. */
export const toSmallJpeg = (file: Blob) => toJpeg(file, SMALL_IMAGE_SIDE, false, MAX_SMALL_IMAGE_BYTES);
