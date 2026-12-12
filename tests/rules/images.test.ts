import { describe, expect, it } from 'vitest';
import { Fail } from '../../shared/errors';
import { cleanJpeg } from '../../shared/images';
import { makeJpeg } from '../helpers/jpeg';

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
});
