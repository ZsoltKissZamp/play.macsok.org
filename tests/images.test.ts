import { describe, expect, it } from 'vitest';
import { Fail } from '../shared/errors';
import { cleanJpeg } from '../shared/images';
import { makeJpeg } from './helpers/jpeg';

const str = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const err = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof Fail ? e.key : 'other';
  }
  return null;
};

describe('cleanJpeg', () => {
  it('drops the metadata and keeps the picture', () => {
    const src = makeJpeg();
    expect(str(src)).toContain('GPS');
    const { data, width, height } = cleanJpeg(src);
    expect([width, height]).toEqual([4, 3]);
    expect(str(data)).not.toContain('GPS');
    expect(str(data)).not.toContain('camera');
    expect(str(data)).toContain('JFIF');
    expect([...data.slice(0, 2)]).toEqual([0xff, 0xd8]);
    expect([...data.slice(-2)]).toEqual([0xff, 0xd9]);
    // Already clean: stays as it is.
    expect(cleanJpeg(cleanJpeg(makeJpeg({ exif: false })).data).data).toEqual(cleanJpeg(makeJpeg()).data);
  });

  it('refuses what is not a sane JPEG', () => {
    expect(err(() => cleanJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])))).toBe('err_bad_image');
    expect(err(() => cleanJpeg(makeJpeg().slice(0, 40)))).toBe('err_bad_image');
    expect(err(() => cleanJpeg(makeJpeg({ width: 5000 })))).toBe('err_bad_image');
    const noEnd = makeJpeg().slice(0, -2);
    expect(err(() => cleanJpeg(noEnd))).toBe('err_bad_image');
  });

  it('filled up between two parts, and parts that cannot be there', () => {
    const good = makeJpeg();
    const at = (i: number, ...x: number[]) => new Uint8Array([...good.slice(0, i), ...x, ...good.slice(i)]);
    expect(cleanJpeg(at(2, 0xff, 0xff)).width).toBe(4);
    for (const marker of [0xd8, 0xd9, 0xd0, 0x01]) expect(err(() => cleanJpeg(at(2, 0xff, marker, 0, 2)))).toBe('err_bad_image');
    expect(err(() => cleanJpeg(at(2, 0x00)))).toBe('err_bad_image');
    expect(err(() => cleanJpeg(at(2, 0xff, 0xc0, 0, 4, 8, 0)))).toBe('err_bad_image'); // a frame with no size in it
    expect(err(() => cleanJpeg(at(2, 0xff, 0xe0, 0, 1)))).toBe('err_bad_image');
  });
});
