import { Animator, Scene } from '@mascotte/engine';
import { buildDocument, type MascotDocument, readDocument } from '@mascotte/format';
import { gloopDocument, pipDocument } from '@mascotte/reference';
import { describe, expect, it } from 'vitest';
import { inputControls, paletteSwatches, paramControls } from '../src/controls.ts';

/** The inputs a document's machines declare, as the player builds them. */
function inputsOf(document: MascotDocument) {
  const built = buildDocument(document);
  const animator = new Animator(new Scene(built.root), { rig: built.rig });
  built.animate(animator);
  return animator.inputs;
}

describe('controls generated from a document', () => {
  it('gives a control per input its machines declare, once each', () => {
    expect(inputControls(inputsOf(pipDocument()))).toEqual([
      { name: 'hover', type: 'bool' },
      { name: 'poke', type: 'trigger' },
    ]);
    expect(inputControls(inputsOf(readDocument(gloopDocument)))).toEqual([
      { name: 'poke', type: 'trigger' },
    ]);
  });

  it('gives a slider per shape parameter within its bounds, whole steps for whole numbers', () => {
    expect(paramControls(readDocument(gloopDocument))).toEqual([
      { name: 'eyeSize', min: 10, max: 28, step: 1, value: 18, description: "The eyes' diameter." },
    ]);
  });

  it('fills in missing bounds from the default, keeping a positive size above 0', () => {
    const document = {
      ...pipDocument(),
      params: {
        tilt: { default: 0.4 },
        lean: { default: -3, max: 2 },
        length: { default: 14 },
        width: { default: 12, min: 4 },
        dip: { default: -5, max: -5 },
        bend: { default: 0.3, max: 0.5 },
      },
    };
    expect(paramControls(document)).toEqual([
      { name: 'tilt', min: 0.01, max: 1, step: 0.01, value: 0.4, description: undefined },
      { name: 'lean', min: -3, max: 2, step: 1, value: -3, description: undefined },
      { name: 'length', min: 1, max: 28, step: 1, value: 14, description: undefined },
      { name: 'width', min: 4, max: 24, step: 1, value: 12, description: undefined },
      { name: 'dip', min: -6, max: -5, step: 0.01, value: -5, description: undefined },
      { name: 'bend', min: 0.005, max: 0.5, step: 0.005, value: 0.3, description: undefined },
    ]);
    expect(paramControls(pipDocument())).toEqual([]);
  });

  it('steps whole numbers by 1 over small ranges, and fixes a slider with equal bounds', () => {
    const document = {
      ...pipDocument(),
      params: {
        eyes: { default: 2, min: 1, max: 3 },
        blend: { default: 1, min: 0, max: 1 },
        fixed: { default: 5, min: 5, max: 5 },
      },
    };
    expect(paramControls(document)).toEqual([
      { name: 'eyes', min: 1, max: 3, step: 1, value: 2, description: undefined },
      { name: 'blend', min: 0, max: 1, step: 0.01, value: 1, description: undefined },
      { name: 'fixed', min: 5, max: 5, step: 1, value: 5, description: undefined },
    ]);
  });

  it('shows each palette with the base colors it does not name', () => {
    const document = {
      ...pipDocument(),
      palettes: { base: { body: '#fff', eyes: '#000' }, dark: { body: '#333' } },
    };
    expect(paletteSwatches(document)).toEqual([
      { name: 'base', colors: ['#fff', '#000'] },
      { name: 'dark', colors: ['#333', '#000'] },
    ]);
  });
});
