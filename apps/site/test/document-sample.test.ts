import { readFileSync } from 'node:fs';
import { Animator, Scene } from '@mascotte/engine';
import { buildDocument, readDocument } from '@mascotte/format';
import { expect, test } from 'vitest';

// The site shows a cut-down Gloop as the format's example and says it plays as it stands.
test('the document sample on the site reads, builds and animates', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sample = html.match(/<pre><code>(\{\n {2}"format"[\s\S]*?)<\/code><\/pre>/)?.[1];
  expect(sample).toBeDefined();
  const built = buildDocument(readDocument(sample));
  const animator = new Animator(new Scene(built.root), { rig: built.rig });
  const { machines } = built.animate(animator);
  expect(machines.map((machine) => machine.state)).toEqual(['rest']);
  animator.inputs.fire('poke');
  animator.update(0.1);
  expect(machines.map((machine) => machine.state)).toEqual(['hop']);
});
