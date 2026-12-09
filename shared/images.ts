// Uploaded pictures: the app sends JPEGs it made itself (smaller, turned upright). The server
// takes nothing else, and drops what a photo may carry besides the picture (EXIF with the GPS
// position and the camera, XMP, IPTC, comments).
import { fail } from './errors';

/** Image sides above this are refused (the app sends at most 1600 px). */
export const MAX_IMAGE_SIDE = 4096;

/** Segments kept before the image data: JFIF (APP0), the colour profile (APP2), Adobe (APP14) and everything that is not metadata. */
const DROPPED = new Set([0xe1, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xef, 0xfe]);

/**
 * Checks that `buf` is a baseline or progressive JPEG of a sane size and returns it without its
 * metadata segments. Throws err_bad_image otherwise.
 */
export function cleanJpeg(buf: Uint8Array): { data: Uint8Array; width: number; height: number } {
  const bad = () => fail('err_bad_image');
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return bad();
  const parts: Uint8Array[] = [buf.subarray(0, 2)];
  let i = 2;
  let width = 0;
  let height = 0;
  for (;;) {
    if (i + 4 > buf.length || buf[i] !== 0xff) return bad();
    let marker = buf[i + 1];
    // Fill bytes before a marker.
    while (marker === 0xff && i + 2 < buf.length) marker = buf[++i + 1];
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) return bad();
    const len = (buf[i + 2] << 8) | buf[i + 3];
    if (len < 2 || i + 2 + len > buf.length) return bad();
    const seg = buf.subarray(i, i + 2 + len);
    // Start of frame (not the huffman / arithmetic tables that share the range).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (len < 7) return bad();
      height = (buf[i + 5] << 8) | buf[i + 6];
      width = (buf[i + 7] << 8) | buf[i + 8];
    }
    if (marker === 0xda) {
      // Start of scan: the picture itself, to the end.
      if (!width || !height || width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) return bad();
      let end = buf.length;
      while (end > i && !(buf[end - 2] === 0xff && buf[end - 1] === 0xd9)) end--;
      if (end <= i + 2 + len) return bad();
      parts.push(buf.subarray(i, end));
      break;
    }
    if (!DROPPED.has(marker)) parts.push(seg);
    i += 2 + len;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return { data: out, width, height };
}
