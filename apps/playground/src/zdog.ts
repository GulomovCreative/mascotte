/** The times the frozen Zdog frames were drawn at, in seconds. */
export const ZDOG_TIMES = ['0', '0.4', '1.3', '2.9'] as const;

export type ZdogTime = (typeof ZDOG_TIMES)[number];

/**
 * The file of a Zdog frame in `reference/snapshots/zdog/`: `<id>.png` at time 0 (twice the frame
 * size), `<id>-<time>.png` otherwise (the frame size).
 */
export function zdogFrameName(id: string, time: ZdogTime): string {
  return time === '0' ? `${id}.png` : `${id}-${time}.png`;
}
