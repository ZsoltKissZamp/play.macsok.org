// A tiny JPEG for the tests: the segment structure is real, the picture data is not decoded.
const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const text = (s: string) => [...s].map((ch) => ch.charCodeAt(0));

export function makeJpeg({ width = 4, height = 3, exif = true }: { width?: number; height?: number; exif?: boolean } = {}) {
  return new Uint8Array([
    0xff,
    0xd8,
    ...seg(0xe0, [...text('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...(exif ? seg(0xe1, [...text('Exif'), 0, 0, ...text('GPS 46.54N 24.56E')]) : []),
    ...seg(0xfe, text('made by a camera')),
    ...seg(0xdb, [0, ...new Array(64).fill(1)]),
    ...seg(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]),
    ...seg(0xc4, [0, ...new Array(16).fill(0)]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
    0x12,
    0x34,
    0xff,
    0x00,
    0x56,
    0xff,
    0xd9,
  ]);
}

export const toBase64 = (b: Uint8Array) => Buffer.from(b).toString('base64');
