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
  const tokens = rows.map(([token]) => token).sort();
  /**
   * Every token of a block but the type, shape and depth ones named here: what is left must be the
   * table's colors, so an undocumented color fails whatever its notation.
   */
  const NOT_COLORS = /^--(font|text|lettering|code|leading|radius|outline|shadow|focus)-/;
  const colors = (declarations: Map<string, string>) =>
    [...declarations.keys()].filter((token) => !NOT_COLORS.test(token));

  it('declares exactly the table’s colors, in light and in dark', () => {
    expect(tokens.length).toBeGreaterThan(0);
    expect(colors(light).sort()).toEqual(tokens);
    expect([...dark.keys()].sort()).toEqual(tokens);
  });

  it('keeps the dark colors inside the dark color scheme query', () => {
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*html\[data-scheme="auto"\] \{/);
  });

  for (const [token, lightValue, darkValue] of rows) {
    it(token, () => {
      expect(light.get(token)).toBe(lightValue);
      expect(dark.get(token)).toBe(darkValue);
    });
  }
});
