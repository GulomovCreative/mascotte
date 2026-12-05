import { describe, expect, it } from 'vitest';
import { diffPixels, FrameTimes } from '../src/measure.ts';

describe('frame times', () => {
  it('has no summary before a frame', () => {
    expect(new FrameTimes().summary()).toBeNull();
  });

  it('gives the mean and the 95th percentile by nearest rank', () => {
    const times = new FrameTimes();
    for (let ms = 1; ms <= 100; ms++) times.add(ms);
    expect(times.summary()).toEqual({ count: 100, mean: 50.5, p95: 95 });
    times.add(1000);
    // 101 frames, all within the window of 120: the 96th smallest is the 95th percentile.
    expect(times.summary()).toMatchObject({ count: 101, p95: 96 });
  });

  it('keeps only the last frames of its window, and starts over on clear', () => {
    const times = new FrameTimes(3);
    for (const ms of [100, 1, 2, 3]) times.add(ms);
    expect(times.summary()).toEqual({ count: 3, mean: 2, p95: 3 });
    times.clear();
    expect(times.summary()).toBeNull();
  });
});

describe('pixel difference', () => {
  it('counts pixels with a channel past the threshold and marks them red', () => {
    const a = new Uint8ClampedArray([0, 0, 0, 255, 90, 90, 90, 255, 10, 10, 10, 255]);
    const b = new Uint8ClampedArray([0, 0, 0, 255, 90, 90, 200, 255, 30, 10, 10, 255]);
    const out = new Uint8ClampedArray(a.length);
    expect(diffPixels(a, b, out)).toBe(1);
    expect([...out.slice(4, 8)]).toEqual([229, 72, 77, 255]);
    expect([...out.slice(0, 4)]).toEqual([0, 0, 0, 48]);
  });

  it('refuses images of different sizes', () => {
    const a = new Uint8ClampedArray(8);
    expect(() => diffPixels(a, new Uint8ClampedArray(4), a)).toThrow(RangeError);
  });
});
