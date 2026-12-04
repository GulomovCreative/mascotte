import type { BehaviorSet, Clip, SpringOptions } from '@mascotte/engine';
import {
  type ConstraintDocument,
  type MachineDocument,
  type MascotDocument,
  readDocument,
} from '@mascotte/format';
import { euler, quat } from '@mascotte/math';
import { Player } from '@mascotte/player';
import { pipDocument } from '@mascotte/reference';
import { render } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App, bottomTab } from '../src/app.tsx';
import { newDocument } from '../src/files/documents.ts';
import { previewing } from '../src/panels/playing.tsx';
import { previewPlayer } from '../src/panels/preview.tsx';
import { autoKey } from '../src/panels/timeline.tsx';
import { offeredDraft, openDocument, problem, state } from '../src/store.ts';

/*
 * The editor's done criterion (docs/EDITOR.md, section 1): Pip's animation rebuilt in the editor
 * alone, from Pip's tree, through the panels as an author uses them, then undone and redone.
 */

let host: HTMLDivElement | null = null;

afterEach(() => {
  if (host) {
    render(null, host);
    host.remove();
    host = null;
  }
  recording = false;
  autoKey.value = false;
  previewing.value = null;
  bottomTab.value = 'Timeline';
  offeredDraft.value = null;
  problem.value = null;
  openDocument(newDocument('blob'), null);
});

/**
 * The document after each change the test makes, copied as it was then: undo and redo must give
 * back each one, step by step. Recorded only while `recording`.
 */
const steps: MascotDocument[] = [];
let recording = false;
let last: MascotDocument | null = null;

/** Lets Preact render what the last action did, and records the document if it changed. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  const current = state.value.document;
  if (recording && current !== last) {
    last = current;
    steps.push(structuredClone(current));
  }
}

async function mount(document: MascotDocument): Promise<void> {
  openDocument(document, null);
  steps.length = 0;
  last = null;
  recording = true;
  host = window.document.createElement('div');
  host.style.cssText = 'width: 1200px; height: 800px';
  window.document.body.append(host);
  render(<App />, host);
  await settle();
}

/** The control labelled `label`: by `aria-label`, or the text a label starts with. */
function control<T extends HTMLElement = HTMLInputElement>(label: string, within = 'body'): T {
  const scope = document.querySelector(within);
  const found =
    scope?.querySelector<T>(`[aria-label="${label}"]`) ??
    ([...(scope?.querySelectorAll('label') ?? [])]
      .find((each) => each.firstChild?.textContent?.trim() === label)
      ?.querySelector<T>('input, select') as T | undefined);
  if (!found) throw new Error(`no control ${label} in ${within}`);
  return found;
}

async function change(label: string, value: string, within?: string): Promise<void> {
  const field = control<HTMLInputElement | HTMLSelectElement>(label, within);
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
}

async function click(label: string, within?: string): Promise<void> {
  control(label, within).click();
  await settle();
}

/** The button labelled or reading `text`. */
function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.getAttribute('aria-label') === text || each.textContent === text,
  );
  if (!found) throw new Error(`no button ${text}`);
  return found;
}

async function press(text: string): Promise<void> {
  button(text).click();
  await settle();
}

/** Types a name into the row `label` and presses its button. */
async function addNamed(label: string, name: string): Promise<void> {
  const input = control(`${label} name`);
  input.value = name;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  await press(label);
}

/** Selects the node `id` with a click on its row in the scene tree. */
async function select(id: string): Promise<void> {
  const row = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) =>
      each.getAttribute('aria-disabled') !== 'true' &&
      each.querySelector('.tree-id')?.textContent === id,
  );
  if (!row) throw new Error(`no row ${id}`);
  row.click();
  await settle();
}

/** Moves the playhead to `time` by dragging the timeline's range. */
async function seek(time: number): Promise<void> {
  const range = control('Playhead');
  range.value = String(time);
  range.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

/** Expects `actual` to be `expected`, numbers to 4 places. */
function expectClose(actual: unknown, expected: unknown, at = 'value'): void {
  if (typeof expected === 'number') {
    expect(actual, at).toBeCloseTo(expected, 4);
  } else if (typeof expected === 'object' && expected !== null) {
    expect(typeof actual, at).toBe('object');
    const keys = Object.keys(expected);
    expect(Object.keys(actual as object).sort(), at).toEqual(keys.sort());
    for (const key of keys) {
      expectClose(
        (actual as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
        `${at}.${key}`,
      );
    }
  } else expect(actual, at).toEqual(expected);
}

/** A rotation as the inspector's Euler angles: degrees, XYZ. */
function degrees(value: unknown): Record<'x' | 'y' | 'z', number> {
  const angles = quat.toEuler(
    euler.create(),
    value as { x: number; y: number; z: number; w: number },
    'XYZ',
  );
  const of = (radians: number) => (radians * 180) / Math.PI;
  return { x: of(angles.x), y: of(angles.y), z: of(angles.z) };
}

/** Enters `value` of `property` in the fields labelled `label` (the inspector's, a behavior's). */
async function enter(label: string, property: string, value: unknown): Promise<void> {
  const v = property === 'rotation' ? degrees(value) : (value as Record<'x' | 'y' | 'z', number>);
  for (const axis of ['x', 'y', 'z'] as const) await change(`${label} ${axis}`, String(v[axis]));
}

/** Makes the key `value` of `property` at the playhead through the inspector, with auto-key on. */
async function keyThrough(property: string, value: unknown): Promise<void> {
  if (property === 'visible') {
    // A click keys the opposite of what it shows: twice when it shows the value wanted.
    if (control('visible').checked === value) await click('visible');
    await click('visible');
  } else await enter(property, property, value);
}

/** Makes the clip `name` like `original` on the timeline: its tracks keyed through the inspector. */
async function makeClip(name: string, original: Clip, slots: Record<string, string>) {
  await change('New motion kind', 'clip');
  await addNamed('New clip', name);
  await change('Duration', String(original.duration), '.clip-editor');
  await change('Loop', original.loop);
  await click('Auto-key');
  for (const track of original.tracks) {
    const slot = (track.target as { slot: string }).slot;
    await select(slots[slot] as string);
    for (const key of track.keys) {
      await seek(key.time);
      await keyThrough(track.property, key.value);
      if (key.easing !== undefined) {
        await click(`Key ${key.time} s`, `[aria-label="slot ${slot} ${track.property}"]`);
        await change('Key easing', key.easing as string);
      }
    }
  }
  await click('Auto-key');
}

/** Makes the behavior set `name` like `original` in its form. */
async function makeBehaviors(name: string, original: BehaviorSet): Promise<void> {
  await change('New motion kind', 'behaviors');
  await addNamed('New behaviors', name);
  for (const [i, behavior] of original.behaviors.entries()) {
    const label = `Behavior ${i + 1}`;
    await press('Add behavior');
    await change(`${label} kind`, behavior.kind);
    await change(
      `${label} target`,
      typeof behavior.target === 'string'
        ? `id:${behavior.target}`
        : `slot:${behavior.target.slot}`,
    );
    // The ends start at the node's rest value.
    await change(`${label} property`, behavior.property);
    await enter(`${label} from`, behavior.property, behavior.from);
    await enter(`${label} to`, behavior.property, behavior.to);
    const numbers = behavior as unknown as Record<string, unknown>;
    for (const field of [
      'period',
      'phase',
      'duration',
      'minInterval',
      'maxInterval',
      'frequency',
      'seed',
    ]) {
      if (typeof numbers[field] === 'number') {
        await change(`${label} ${field}`, String(numbers[field]));
      }
    }
  }
}

/**
 * Makes `original` in the machine editor: its name, layer, inputs, states and transitions (bool
 * and trigger conditions).
 */
async function makeMachine(original: MachineDocument): Promise<void> {
  await addNamed('New machine', original.name as string);
  await change('Layer', original.layer);
  for (const input of original.inputs ?? []) {
    await addNamed('Add input', input.name);
    await change(`${input.name} type`, input.type);
  }
  // The new machine's first state is renamed, the others added.
  const [first, ...others] = original.states;
  await change('State 1 name', first?.name as string);
  for (const each of others) await addNamed('Add state', each.name);
  for (const each of original.states) {
    if (typeof each.motion === 'string') await change(`${each.name} plays`, each.motion);
  }
  for (const transition of original.transitions ?? []) {
    await press('Add transition');
    await change('From', transition.from);
    await change('To', transition.to);
    if (transition.duration != null) {
      await change('Duration', String(transition.duration), '.transition-form');
    }
    if (transition.exitTime != null) await change('Exit time', String(transition.exitTime));
    // A new transition starts with a condition on the first input.
    const conditions = transition.conditions ?? [];
    if (conditions.length === 0) await press('Remove Condition 1');
    for (const [c, condition] of conditions.entries()) {
      if (c > 0) await press('Add condition');
      await change(`Condition ${c + 1} input`, condition.input);
      if (condition.value === false) await click(`Condition ${c + 1} value`);
    }
  }
}

/** The target's value in a target select. */
const targetOf = (target: unknown) =>
  typeof target === 'string' ? `id:${target}` : `slot:${(target as { slot: string }).slot}`;

/** Makes a gaze like `original` (an `aim` with a name, target, weight and angle limit). */
async function makeGaze(original: ConstraintDocument): Promise<void> {
  await press('Add constraint');
  const label = `Constraint ${state.value.document.constraints?.length ?? 0}`;
  await change(`${label} name`, original.name as string);
  await change(`${label} target`, targetOf(original.target));
  if (original.kind === 'aim' && original.maxAngle !== undefined) {
    await change(`${label} max angle`, String(original.maxAngle));
  }
  if (original.weight !== undefined) await change(`${label} weight`, String(original.weight));
}

/** Makes a spring like `original`. */
async function makeSpring(original: SpringOptions): Promise<void> {
  await press('Add spring');
  const label = `Spring ${state.value.document.springs?.length ?? 0}`;
  await change(`${label} target`, targetOf(original.target));
  for (const axis of ['x', 'y', 'z'] as const) {
    await change(`${label} tip ${axis}`, String(original.tip[axis]));
  }
  for (const [key, title] of [
    ['frequency', 'frequency'],
    ['damping', 'damping'],
    ['maxAngle', 'max angle'],
  ] as const) {
    const value = original[key];
    if (value !== undefined) await change(`${label} ${title}`, String(value));
  }
}

/** Pip's tree, its rig and the rest without its animation: what an author starts from. */
function pipTree(): MascotDocument {
  const {
    motions: _,
    layers: __,
    machines: ___,
    constraints: ____,
    springs: _____,
    ...tree
  } = readDocument(pipDocument());
  return tree;
}

/**
 * Two seconds of a player's frames as SVG: hovered at 0.3 s, poked at 0.9 s, left at 1.5 s, so
 * calm, happy and surprised show, with the transitions into them. Not every part of the animation
 * shows in them: the gaze (weight 0, no point to look at) draws nothing, and surprised's exit into
 * happy is not taken; those are checked by the documents' machines and constraints being Pip's.
 */
async function frames(player: Player): Promise<string[]> {
  const blobs = await player.exportFrames({
    format: 'svg',
    duration: 2,
    fps: 10,
    inputs: [
      { at: 0.3, input: 'hover', value: true },
      { at: 0.9, input: 'poke' },
      { at: 1.5, input: 'hover', value: false },
    ],
  });
  return Promise.all(blobs.map((blob) => blob.text()));
}

/** Expects the preview's player to play the frames Pip's own document does. */
async function expectPlaysAsPip(): Promise<void> {
  await press('Preview');
  const shown = previewPlayer.value;
  if (!shown) throw new Error('no player');
  const alone = new Player(window.document.createElement('canvas'), pipDocument(), {
    autoplay: false,
  });
  const expected = await frames(alone);
  alone.destroy();
  const actual = await frames(shown);
  expect(actual).toHaveLength(expected.length);
  for (const [i, frame] of actual.entries()) expect(frame, `frame ${i}`).toBe(expected[i]);
  await press('Timeline');
}

describe("Pip's animation rebuilt in the editor", () => {
  it('makes its clips, behaviors, layers, machine, gaze and springs, plays as Pip, and undoes and redoes them', async () => {
    const pip = readDocument(pipDocument());
    await mount(pipTree());
    expect(state.value.issues).toEqual([]);
    const motions = pip.motions ?? {};
    const slots = pip.rig?.slots ?? {};

    // The timeline: the emotions' clips, the behaviors and the library motions, then the layers.
    for (const name of ['calm', 'happy', 'surprised']) {
      await makeClip(name, motions[name] as Clip, slots);
    }
    for (const name of ['idle', 'tilt']) await makeBehaviors(name, motions[name] as BehaviorSet);
    for (const name of ['chirp', 'blink']) {
      await change('New motion kind', 'library');
      await addNamed('New library motion', name);
      await change('Library motion', (motions[name] as { library: string }).library);
    }
    for (const layer of pip.layers ?? []) {
      await addNamed('Add layer', layer.name);
      if (layer.mode !== undefined) await change(`${layer.name} mode`, layer.mode);
      if (layer.mask !== undefined) await change(`${layer.name} mask`, targetOf(layer.mask));
      if (typeof layer.play === 'string') {
        await change(`${layer.name} plays`, `motion:${layer.play}`);
      }
    }
    expect(problem.value).toBeNull();
    expectClose(state.value.document.motions, pip.motions, 'motions');
    expect(state.value.document.layers).toEqual(pip.layers);

    // The emotion machine and its inputs.
    await press('State machines');
    for (const machine of pip.machines ?? []) await makeMachine(machine);
    expect(state.value.document.machines).toEqual(pip.machines);

    // The gaze and the crest springs.
    await press('Constraints');
    for (const each of pip.constraints ?? []) await makeGaze(each);
    for (const each of pip.springs ?? []) await makeSpring(each);
    expect(state.value.document.constraints).toEqual(pip.constraints);
    expect(state.value.document.springs).toEqual(pip.springs);

    // The whole document is Pip's (the rest pose untouched by auto-key), and plays as Pip.
    expect(problem.value).toBeNull();
    expect(state.value.issues).toEqual([]);
    expectClose(state.value.document, pip, 'document');
    await expectPlaysAsPip();

    // Every change undone, one step each, back through each document the test saw to the tree;
    // and redone to the end the same way.
    recording = false;
    expect(steps.length).toBeGreaterThan(100);
    for (let i = steps.length - 2; i >= 0; i--) {
      expect(button('Undo').disabled, `undo to step ${i}`).toBe(false);
      await press('Undo');
      expect(state.value.document, `undone to step ${i}`).toEqual(steps[i]);
    }
    expect(button('Undo').disabled).toBe(true);
    expect(state.value.document).toEqual(pipTree());
    for (let i = 1; i < steps.length; i++) {
      expect(button('Redo').disabled, `redo to step ${i}`).toBe(false);
      await press('Redo');
      expect(state.value.document, `redone to step ${i}`).toEqual(steps[i]);
    }
    expect(button('Redo').disabled).toBe(true);
    expect(state.value.issues).toEqual([]);
    expectClose(state.value.document, pip, 'document redone');
    await expectPlaysAsPip();
  }, 120_000);
});
