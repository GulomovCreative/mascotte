import type { SpringOptions } from '@mascotte/engine';
import { type ConstraintDocument, type MascotDocument, readDocument } from '@mascotte/format';
import { misoDocument, pipDocument } from '@mascotte/reference';
import { render } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App, bottomTab } from '../src/app.tsx';
import { newDocument } from '../src/files/documents.ts';
import { previewing } from '../src/panels/playing.tsx';
import { editor, frame, openDocument, problem, state } from '../src/store.ts';
import { viewportPointer } from '../src/viewport/viewport.tsx';

let host: HTMLDivElement | null = null;

afterEach(() => {
  if (host) {
    render(null, host);
    host.remove();
    host = null;
  }
  previewing.value = null;
  bottomTab.value = 'Timeline';
  problem.value = null;
  openDocument(newDocument('blob'), null);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function mount(document: MascotDocument): Promise<void> {
  openDocument(document, null);
  bottomTab.value = 'Constraints';
  host = window.document.createElement('div');
  host.style.cssText = 'width: 1200px; height: 800px';
  window.document.body.append(host);
  render(<App />, host);
  await settle();
}

/** The control labelled `label`: by `aria-label`, or the text a label starts with. */
function control<T extends HTMLElement = HTMLInputElement>(label: string): T {
  const found =
    document.querySelector<T>(`[aria-label="${label}"]`) ??
    ([...document.querySelectorAll('label')]
      .find((each) => each.firstChild?.textContent?.trim() === label)
      ?.querySelector<T>('input, select') as T | undefined);
  if (!found) throw new Error(`no control ${label}`);
  return found;
}

async function change(label: string, value: string): Promise<void> {
  const field = control<HTMLInputElement | HTMLSelectElement>(label);
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
}

async function press(text: string): Promise<void> {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.getAttribute('aria-label') === text || each.textContent === text,
  );
  if (!found) throw new Error(`no button ${text}`);
  found.click();
  await settle();
}

/** The target's value in a target select. */
const targetOf = (target: unknown) =>
  typeof target === 'string' ? `id:${target}` : `slot:${(target as { slot: string }).slot}`;

/** Makes a gaze like `original` (an `aim` with a name, target, weight and angle limit). */
async function makeGaze(original: ConstraintDocument): Promise<void> {
  await press('Add constraint');
  const n = state.value.document.constraints?.length ?? 0;
  const label = `Constraint ${n}`;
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

/** A document without its constraints and springs: what the test makes again. */
function without(document: MascotDocument): MascotDocument {
  const { constraints: _, springs: __, ...rest } = document;
  return rest;
}

/** Moves the pointer over the viewport's canvas, off its center by `dx`, `dy`. */
function point(dx: number, dy: number): void {
  const canvas = document.querySelector('canvas.viewport') as HTMLCanvasElement;
  const box = canvas.getBoundingClientRect();
  canvas.dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: box.left + box.width / 2 + dx,
      clientY: box.top + box.height / 2 + dy,
      pointerId: 1,
      bubbles: true,
    }),
  );
}

describe('constraints and springs', () => {
  for (const [title, read] of [
    ['Pip', () => readDocument(pipDocument())],
    ['Miso', () => readDocument(misoDocument)],
  ] as const) {
    it(`makes ${title}'s gaze and springs, and turns the gaze to the pointer`, async () => {
      const original = read();
      await mount(without(original));
      for (const each of original.constraints ?? []) await makeGaze(each);
      for (const each of original.springs ?? []) await makeSpring(each);
      expect(state.value.document.constraints).toEqual(original.constraints);
      expect(state.value.document.springs).toEqual(original.springs);
      expect(state.value.issues).toEqual([]);
      expect(problem.value).toBeNull();
      // Tried: the gaze eases in while the pointer is over the viewport, and out when it leaves.
      await press('Play');
      const gaze = () => state.value.scene?.animator.constraints[0];
      expect(gaze()?.weight).toBe(0);
      point(200, -100);
      await expect.poll(() => gaze()?.weight, { timeout: 3000 }).toBeGreaterThan(0.9);
      // It looks up and to the right of its head, where the pointer is (y goes down).
      const aimed = gaze();
      const looked = aimed?.kind === 'aim' ? aimed.point : null;
      const head = aimed?.node.localToWorld({ x: 0, y: 0, z: 0 }, aimed.node.pivot);
      expect(looked?.x).toBeGreaterThan(head?.x ?? Number.POSITIVE_INFINITY);
      expect(looked?.y).toBeLessThan(head?.y ?? Number.NEGATIVE_INFINITY);
      document
        .querySelector('canvas.viewport')
        ?.dispatchEvent(new PointerEvent('pointerleave', { pointerId: 1 }));
      await expect.poll(() => gaze()?.weight, { timeout: 3000 }).toBeLessThan(0.1);
      await press('Stop');
      expect(previewing.value).toBeNull();
    });
  }

  it("keeps a constraint's name, target and weight when its kind changes, and sets each kind's options", async () => {
    await mount(without(readDocument(pipDocument())));
    await press('Add constraint');
    await change('Constraint 1 name', 'reach');
    await change('Constraint 1 weight', '0.5');
    await change('Constraint 1 kind', 'twoBoneIK');
    const first = () => state.value.document.constraints?.[0] as unknown;
    expect(first()).toEqual({
      kind: 'twoBoneIK',
      name: 'reach',
      target: { slot: 'head' },
      weight: 0.5,
      mid: { slot: 'head' },
      tip: { x: 0, y: 10, z: 0 },
    });
    await change('Constraint 1 kind', 'limitRotation');
    await change('Constraint 1 min x', '-0.5');
    await change('Constraint 1 order', 'ZYX');
    expect(first()).toEqual({
      kind: 'limitRotation',
      name: 'reach',
      target: { slot: 'head' },
      weight: 0.5,
      min: { x: -0.5 },
      order: 'ZYX',
    });
    // Emptied, a bound goes, and a weight is the default again.
    await change('Constraint 1 min x', '');
    await change('Constraint 1 weight', '');
    expect(first()).toEqual({
      kind: 'limitRotation',
      name: 'reach',
      target: { slot: 'head' },
      order: 'ZYX',
    });
    await change('Constraint 1 kind', 'copyTransform');
    await change('Constraint 1 from', 'slot:body');
    control('Constraint 1 scale').click();
    await settle();
    control('Constraint 1 enabled').click();
    await settle();
    expect(first()).toEqual({
      kind: 'copyTransform',
      name: 'reach',
      target: { slot: 'head' },
      from: { slot: 'body' },
      scale: false,
      enabled: false,
    });
    expect(state.value.issues).toEqual([]);
    await press('Remove Constraint 1');
    expect(state.value.document.constraints).toBeUndefined();
  });

  it('tries the gaze chosen, found by name, and leaves the others alone', async () => {
    const pip = readDocument(pipDocument());
    await mount({
      ...pip,
      constraints: [
        { kind: 'limitRotation', target: { slot: 'body' } },
        { name: 'eyes', kind: 'aim', target: { slot: 'eye.L' }, weight: 0.5 },
        { name: 'look', kind: 'lookAt', target: { slot: 'head' } },
        { name: 'off', kind: 'aim', target: { slot: 'head' }, enabled: false },
      ],
    } as MascotDocument);
    const gazes = [...control<HTMLSelectElement>('Gaze').options].map((each) => each.value);
    expect(gazes).toEqual(['eyes', 'look']);
    await change('Gaze', 'look');
    await press('Play');
    const constraints = () => state.value.scene?.animator.constraints ?? [];
    // Stored at full weight, the gaze starts at 0, as the player's does, until the pointer comes.
    const start = frame.value;
    await expect.poll(() => frame.value, { timeout: 3000 }).toBeGreaterThan(start + 2);
    expect(constraints()[2]?.weight).toBe(0);
    point(-200, 100);
    await expect.poll(() => constraints()[2]?.weight, { timeout: 3000 }).toBeGreaterThan(0.9);
    const look = constraints()[2];
    const looked = look?.kind === 'lookAt' ? look.point : null;
    const head = look?.node.localToWorld({ x: 0, y: 0, z: 0 }, look.node.pivot);
    expect(looked?.x).toBeLessThan(head?.x ?? Number.NEGATIVE_INFINITY);
    expect(looked?.y).toBeGreaterThan(head?.y ?? Number.POSITIVE_INFINITY);
    expect(constraints()[1]?.weight).toBe(0.5);
    // Another gaze chosen while playing: the one before eases back to the pose.
    await change('Gaze', 'eyes');
    await expect.poll(() => constraints()[2]?.weight, { timeout: 3000 }).toBeLessThan(0.1);
    await expect.poll(() => constraints()[1]?.weight, { timeout: 3000 }).toBeGreaterThan(0.9);
    await press('Stop');
    // A goal node makes it no gaze, and replaces a goal point.
    await change('Constraint 2 at', 'id:body');
    await change('Constraint 3 kind', 'aim');
    await change('Constraint 3 at', 'id:body');
    expect(state.value.document.constraints?.[2]).toEqual({
      name: 'look',
      kind: 'aim',
      target: { slot: 'head' },
      at: 'body',
    });
    expect(control<HTMLSelectElement>('Gaze').disabled).toBe(true);
  });

  it('starts a vector at its default, refuses emptying a tip, and undoes each edit', async () => {
    const pip = readDocument(pipDocument());
    await mount(without(pip));
    await press('Add constraint');
    await change('Constraint 1 kind', 'lookAt');
    await change('Constraint 1 up y', '1');
    const first = () => state.value.document.constraints?.[0] as unknown as Record<string, unknown>;
    expect(first().up).toEqual({ x: 0, y: 1, z: 0 });
    await change('Constraint 1 max angle', '0.5');
    // An aim takes the axis and the angle limit of a lookAt; not its up.
    await change('Constraint 1 kind', 'aim');
    expect(first()).toEqual({ kind: 'aim', target: { slot: 'head' }, maxAngle: 0.5 });
    await change('Constraint 1 axis x', '1');
    expect(first().axis).toEqual({ x: 1, y: 0, z: 1 });
    await change('Constraint 1 axis x', '');
    expect(first().axis).toBeUndefined();
    await press('Add spring');
    const tip = state.value.document.springs?.[0]?.tip;
    await change('Spring 1 tip x', '');
    expect(state.value.document.springs?.[0]?.tip).toEqual(tip);
    expect(control('Spring 1 tip x').value).toBe(String(tip?.x));
    expect(state.value.issues).toEqual([]);
    // Each edit is a step.
    editor.value.undo();
    await settle();
    expect(state.value.document.springs).toBeUndefined();
    editor.value.undo();
    expect(first().axis).toEqual({ x: 1, y: 0, z: 1 });
    editor.value.redo();
    expect(first().axis).toBeUndefined();
  });

  it('forgets the pointer when the viewport goes', async () => {
    await mount(readDocument(pipDocument()));
    point(10, 10);
    expect(viewportPointer.value).not.toBeNull();
    if (host) render(null, host);
    await expect.poll(() => viewportPointer.value).toBeNull();
  });

  it('shows malformed lists and entries without breaking, each removable', async () => {
    const pip = readDocument(pipDocument());
    await mount({
      ...pip,
      constraints: 'soon',
      springs: [7, ...(pip.springs ?? [])],
    } as unknown as MascotDocument);
    expect(document.body.textContent).toMatch(/The constraints are malformed/);
    expect(document.body.textContent).toMatch(/Spring 1 is malformed/);
    await press('Remove the constraints');
    expect(state.value.document.constraints).toBeUndefined();
    await press('Remove Spring 1');
    expect(state.value.document.springs).toEqual(pip.springs);
  });
});
