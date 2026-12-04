import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { zdogSnapshotDir } from '@mascotte/reference/snapshot';
import { describe, expect, it } from 'vitest';
import { examples } from '../src/examples.ts';
import { ZDOG_TIMES, zdogFrameName } from '../src/zdog.ts';

describe('Zdog frames for the comparison', () => {
  const compared = examples.filter((example) => example.kind === 'scene' && example.zdog);

  it('covers the reference scenes', () => {
    expect(compared.length).toBeGreaterThan(0);
  });

  for (const example of compared) {
    it(`${example.id} has a frame at every time`, () => {
      for (const time of ZDOG_TIMES) {
        const file = join(zdogSnapshotDir, zdogFrameName(example.id, time));
        expect(existsSync(file), file).toBe(true);
      }
    });
  }
});
