import { describe, expect, it } from 'vitest';
import { computeScaledDimensions, formatByteSize } from './image-compress';

describe('client image compression helpers', () => {
  it('downscales landscape and portrait photos without upscaling smaller ones', () => {
    expect(computeScaledDimensions(4032, 3024, 1280)).toEqual({ width: 1280, height: 960 });
    expect(computeScaledDimensions(3024, 4032, 1280)).toEqual({ width: 960, height: 1280 });
    expect(computeScaledDimensions(1000, 1000, 1280)).toEqual({ width: 1000, height: 1000 });
    expect(computeScaledDimensions(640, 480, 1280)).toEqual({ width: 640, height: 480 });
  });

  it('formats byte sizes cleanly', () => {
    expect(formatByteSize(800)).toBe('800 B');
    expect(formatByteSize(124_000)).toBe('121 KB');
    expect(formatByteSize(2_621_440)).toBe('2.5 MB');
  });
});
