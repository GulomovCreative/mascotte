import { describe, expect, it } from 'vitest';
import { readState, writeState } from '../src/state.ts';

const examples = [
  { id: 'pip', compare: false },
  { id: 'mascot', compare: true },
];

describe('page state in the address', () => {
  it('reads a valid hash as it is, and writes it back', () => {
    const state = readState('#example=mascot&mode=compare&renderer=canvas', examples);
    expect(state).toEqual({ example: 'mascot', mode: 'compare', renderer: 'canvas' });
    expect(readState(writeState(state), examples)).toEqual(state);
  });

  it('shows the first example for an unknown or missing one, live, with WebGL2', () => {
    expect(readState('#example=nope&renderer=svg', examples)).toEqual({
      example: 'pip',
      mode: 'view',
      renderer: 'webgl',
    });
    expect(readState('', examples).example).toBe('pip');
  });

  it('compares only an example that can be compared', () => {
    expect(readState('#example=pip&mode=compare', examples).mode).toBe('view');
  });
});
