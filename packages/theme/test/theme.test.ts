import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../theme.css');
const rows = [
  ...read('../../../docs/DESIGN.md').matchAll(/^\| `(--[\w-]+)` \| `(#\w+)` \| `(#\w+)` \|/gm),
].map((m) => [m[1], m[2], m[3]] as [string, string, string]);

/** Declarations of `--name: value` inside the block that follows `header`. */
function block(header: string): Map<string, string> {
  const start = css.indexOf(header);
  expect(start, header).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start), css.indexOf('}', start));
  return new Map(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [
      m[1] as string,
      (m[2] as string).trim(),
    ]),
  );
}

describe('theme.css matches the DESIGN.md color table', () => {
  const light = block(':root');
  const dark = block('html[data-scheme="auto"]');

  it('finds the whole table', () => {
    expect(rows).toHaveLength(10);
  });

  for (const [token, lightValue, darkValue] of rows) {
    it(token, () => {
      expect(light.get(token)).toBe(lightValue);
      expect(dark.get(token)).toBe(darkValue);
    });
  }
});
