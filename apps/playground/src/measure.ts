/** The last `size` frame times (ms), with their mean and 95th percentile. */
export class FrameTimes {
  readonly #samples: number[] = [];
  #next = 0;
  readonly size: number;

  constructor(size = 120) {
    this.size = size;
  }

  add(ms: number): void {
    this.#samples[this.#next] = ms;
    this.#next = (this.#next + 1) % this.size;
  }

  clear(): void {
    this.#samples.length = 0;
    this.#next = 0;
  }

  /** `null` before the first frame; the 95th percentile is by nearest rank. */
  summary(): { count: number; mean: number; p95: number } | null {
    const count = this.#samples.length;
    if (count === 0) return null;
    const sorted = [...this.#samples].sort((a, b) => a - b);
    const mean = sorted.reduce((sum, ms) => sum + ms, 0) / count;
    const p95 = sorted[Math.ceil(count * 0.95) - 1] as number;
    return { count, mean, p95 };
  }
}

/**
 * Compares two RGBA images of one size pixel by pixel: a pixel differs when a channel differs by
 * more than `threshold`. Writes a picture of the difference into `out` (differing pixels red,
 * the rest `a` faded) and returns how many differ.
 */
export function diffPixels(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  out: Uint8ClampedArray,
  threshold = 24,
): number {
  if (a.length !== b.length || a.length !== out.length) {
    throw new RangeError('The images differ in size.');
  }
  let differ = 0;
  for (let i = 0; i < a.length; i += 4) {
    let delta = 0;
    for (let c = 0; c < 4; c++) {
      delta = Math.max(delta, Math.abs((a[i + c] ?? 0) - (b[i + c] ?? 0)));
    }
    if (delta > threshold) {
      differ++;
      out.set([229, 72, 77, 255], i);
    } else {
      const gray = ((a[i] ?? 0) + (a[i + 1] ?? 0) + (a[i + 2] ?? 0)) / 3;
      out.set([gray, gray, gray, 48], i);
    }
  }
  return differ;
}
