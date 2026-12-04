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

  it('fills in missing bounds from the default, and a fine step for a small range', () => {
    const document = {
      ...pipDocument(),
      params: { tilt: { default: 0.4 }, lean: { default: -3, max: 2 } },
    };
    expect(paramControls(document)).toEqual([
      { name: 'tilt', min: 0, max: 1, step: 0.01, value: 0.4, description: undefined },
      { name: 'lean', min: -3, max: 2, step: 0.05, value: -3, description: undefined },
    ]);
    expect(paramControls(pipDocument())).toEqual([]);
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
