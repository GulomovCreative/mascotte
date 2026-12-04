import {
  type ConstraintDocument,
  isColorRef,
  type MachineDocument,
  type MascotDocument,
  type NodeDocument,
  type ParamRef,
  readDocument,
} from '@mascotte/format';
import { euler, type Quat, quat } from '@mascotte/math';
import { Player } from '@mascotte/player';
import { gloopDocument, misoDocument } from '@mascotte/reference';
import { render } from 'preact';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { App, bottomTab } from '../src/app.tsx';
import { documentText, newDocument } from '../src/files/documents.ts';
import { type DocPath, nodeAt, pathString } from '../src/model/paths.ts';
import { toggled } from '../src/panels/scene-tree.tsx';
import { offeredDraft, openDocument, prefabMode, problem, state } from '../src/store.ts';

/*
 * The editor's done criterion (docs/EDITOR.md, 1): Gloop and Miso rebuilt from an empty document
 * through the panels, as an author does, then undone to the empty document and redone.
 */

let host: HTMLDivElement | null = null;

beforeAll(async () => {
  // Rows are dragged by where the pointer is on them: the editor is laid out as on a desktop.
  await page.viewport(1280, 800);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/apps/editor/src/style.css';
  const loaded = new Promise((resolve, reject) => {
    link.onload = resolve;
    link.onerror = reject;
  });
  document.head.append(link);
  await loaded;
});

afterEach(() => {
  if (host) {
    render(null, host);
    host.remove();
    host = null;
  }
  toggled.value = new Set();
  bottomTab.value = 'Timeline';
  offeredDraft.value = null;
  problem.value = null;
  openDocument(newDocument('blob'), null);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The inspector's form of the selected node. */
const FORM = 'form[aria-label="Node"]';

/** The control labelled `label` (by `aria-label`, or a label's text) inside `within`. */
function control<T extends HTMLElement = HTMLInputElement>(label: string, within = 'body'): T {
  const scope = document.querySelector(within);
  const found =
    scope?.querySelector<T>(`[aria-label="${label}"]`) ??
    ([...(scope?.querySelectorAll('label') ?? [])]
      .find((each) => each.firstChild?.textContent?.trim() === label)
      ?.querySelector<T>('input, select, textarea') as T | undefined);
  if (!found) throw new Error(`no control ${label} in ${within}`);
  return found;
}

async function change(label: string, value: string, within?: string): Promise<void> {
  const field = control<HTMLInputElement | HTMLSelectElement>(label, within);
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
}

function button(text: string, within = 'body'): HTMLButtonElement {
  const found = [
    ...(document.querySelector(within)?.querySelectorAll<HTMLButtonElement>('button') ?? []),
  ].find((each) => each.getAttribute('aria-label') === text || each.textContent === text);
  if (!found) throw new Error(`no button ${text} in ${within}`);
  return found;
}

async function press(text: string, within?: string): Promise<void> {
  button(text, within).click();
  await settle();
}

/** Types a name into the add row `label` and presses its button. */
async function addNamed(label: string, name: string): Promise<void> {
  const input = control(`${label} name`);
  input.value = name;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
  await press(label);
}

/** The tree row of the document's node `id` (not a made one), or of the node at a path. */
function row(at: string | DocPath): HTMLElement {
  const found =
    typeof at === 'string'
      ? [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
          (each) =>
            each.getAttribute('aria-disabled') !== 'true' &&
            each.querySelector('.tree-id')?.textContent === at,
        )
      : document.querySelector<HTMLElement>(`[data-key="${pathString(at)}"]`);
  if (!found) throw new Error(`no row ${at}`);
  return found;
}

/** Focuses and clicks a row, as a real click does. */
async function select(at: string | DocPath): Promise<void> {
  row(at).focus();
  row(at).click();
  await settle();
}

async function key(at: string | DocPath, name: string, options: KeyboardEventInit = {}) {
  row(at).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...options }));
  await settle();
}

/** Selects nothing (Escape in the tree): the inspector shows the document. */
const deselect = () => key([], 'Escape');

/** Adds a shape (`type:Sphere`) or a prefab instance (`prefab:mouth`) under the selection. */
async function add(value: string): Promise<void> {
  await change('Add', value);
}

/** Renames a node in place: F2, the new id, Enter. */
async function rename(at: string | DocPath, to: string): Promise<void> {
  await key(at, 'F2');
  const field = document.querySelector<HTMLInputElement>('.tree-rename');
  if (!field) throw new Error('no rename input');
  field.value = to;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
}

/** Drags the node `from` onto `to`: its top edge, middle or bottom edge. */
async function drag(from: string, to: string, zone: 'before' | 'inside' | 'after'): Promise<void> {
  const source = row(from);
  const target = row(to);
  const transfer = new DataTransfer();
  source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
  const box = target.getBoundingClientRect();
  const y = box.top + box.height * { before: 0.1, inside: 0.5, after: 0.9 }[zone];
  const at = { bubbles: true, cancelable: true, clientY: y, dataTransfer: transfer };
  target.dispatchEvent(new DragEvent('dragover', at));
  target.dispatchEvent(new DragEvent('drop', at));
  source.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
  await settle();
}

/** The selected node's id. */
const selectedId = () => nodeAt(state.value.document, state.value.selection ?? [])?.id as string;

/** Duplicates the node `id` (Ctrl+D), and renames the copy `to` and its children `children`. */
async function duplicate(id: string, to: string, children: readonly (string | null)[] = []) {
  await select(id);
  await key(id, 'd', { ctrlKey: true });
  const copy = state.value.selection as DocPath;
  await rename(copy, to);
  for (const [i, child] of children.entries()) if (child) await rename([...copy, i], child);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isRef = (value: unknown): value is ParamRef => isObject(value) && 'param' in value;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Types a vector into the inspector's three fields `label x`, `label y` and `label z`. */
async function axes(label: string, value: Record<string, unknown>): Promise<void> {
  for (const axis of ['x', 'y', 'z']) await change(`${label} ${axis}`, String(value[axis]), FORM);
}

/**
 * Enters `value` in the inspector's field `label` as an author does: a number, text or a vector
 * typed in, a box ticked, a rotation typed as Euler angles in degrees, a color bound to a palette
 * role, a number or a vector bound to a parameter (`times` and `plus` typed in). `stored` reads
 * what the document holds there now.
 */
async function enter(label: string, value: unknown, stored: () => unknown): Promise<void> {
  if (same(value, stored())) return;
  if (typeof value === 'number' || typeof value === 'string') {
    await change(label, String(value), FORM);
  } else if (typeof value === 'boolean') {
    // A box that shows the value as its default is ticked twice, so the document holds it.
    if (control(label, FORM).checked === value) {
      control(label, FORM).click();
      await settle();
    }
    control(label, FORM).click();
    await settle();
  } else if (isColorRef(value)) {
    if (!isColorRef(stored())) await change(`${label} source`, 'palette', FORM);
    await change(`${label} role`, value.color, FORM);
  } else if (isRef(value)) {
    if (!isRef(stored())) await change(`${label} source`, 'param', FORM);
    await change(`${label} parameter`, value.param, FORM);
    const { times, plus } = value as { times?: unknown; plus?: unknown };
    if (typeof times === 'number') await change(`${label} times`, String(times), FORM);
    else if (isObject(times)) await axes(`${label} times`, times);
    if (typeof plus === 'number') await change(`${label} plus`, String(plus), FORM);
    else if (isObject(plus) && !isRef(plus)) await axes(`${label} plus`, plus);
    else if (plus !== undefined) {
      throw new Error(`${label}: no test for a plus ${JSON.stringify(plus)}`);
    }
  } else if (isObject(value) && 'w' in value) {
    const turn = quat.normalize(quat.create(), value as unknown as Quat);
    const angles = quat.toEuler(euler.create(), turn, 'XYZ');
    const degrees = Object.fromEntries(
      (['x', 'y', 'z'] as const).map((axis) => [axis, (angles[axis] * 180) / Math.PI]),
    );
    await axes(label, degrees);
  } else if (isObject(value)) {
    await axes(label, value);
  } else {
    throw new Error(`${label}: no test for ${JSON.stringify(value)}`);
  }
}

/**
 * Makes the node at `path`, and its subtree, like `want` in the inspector: its props (those it
 * should not have reset), an instance's parameters, a path's commands; then its children, which
 * the tree already has.
 */
async function shape(path: DocPath, want: NodeDocument): Promise<void> {
  await select(path);
  const now = () => nodeAt(state.value.document, path) as NodeDocument;
  const props = want.props ?? {};
  for (const name of Object.keys(now().props ?? {})) {
    if (!Object.hasOwn(props, name)) await press(`Reset ${name}`, FORM);
  }
  for (const [name, value] of Object.entries(props)) {
    await enter(name, value, () => now().props?.[name]);
  }
  for (const [name, value] of Object.entries(want.params ?? {})) {
    await enter(`param ${name}`, value, () => now().params?.[name]);
  }
  const commands = want.path ?? [];
  for (const [i, command] of commands.entries()) {
    const label = `Path ${i + 1}`;
    if (i >= (now().path?.length ?? 0)) await press('Add point', FORM);
    if (now().path?.[i]?.type !== command.type) await change(`${label} type`, command.type, FORM);
    for (const [name, point] of Object.entries(command)) {
      if (name === 'type') continue;
      await enter(
        `${label} ${name}`,
        point,
        () => (now().path?.[i] as Record<string, unknown> | undefined)?.[name],
      );
    }
  }
  while ((now().path?.length ?? 0) > commands.length) {
    await press(`Remove Path ${now().path?.length}`, FORM);
  }
  for (const [i, child] of (want.children ?? []).entries()) await shape([...path, i], child);
}

/** Sets the document's name, description, frame, camera, parameters and palettes. */
async function documentFields(want: MascotDocument): Promise<void> {
  await deselect();
  await change('Name', want.meta.name);
  await change('Description', want.meta.description as string);
  await change('Background', want.view.background as string);
  await change('Zoom', String(want.camera?.props?.zoom));
  for (const [name, spec] of Object.entries(want.params ?? {})) {
    await addNamed('Add parameter', name);
    for (const field of ['default', 'min', 'max'] as const) {
      if (spec[field] !== undefined) await change(`${name} ${field}`, String(spec[field]));
    }
    if (spec.description !== undefined) {
      await change('Description', spec.description, `[aria-label="Parameter ${name}"]`);
    }
  }
  // The base gets every role, then each palette its colors.
  const palettes = want.palettes ?? {};
  for (const name of Object.keys(palettes)) await addNamed('Add palette', name);
  for (const role of Object.keys(Object.values(palettes)[0] ?? {}))
    await addNamed('Add role', role);
  for (const [name, colors] of Object.entries(palettes)) {
    for (const [role, color] of Object.entries(colors)) {
      await change(role, color, `[aria-label="Palette ${name}"]`);
    }
  }
}

/** Binds the rig's slots as `want` does. */
async function slots(want: MascotDocument): Promise<void> {
  await deselect();
  for (const [slot, id] of Object.entries(want.rig?.slots ?? {})) {
    if (state.value.document.rig?.slots?.[slot] !== id) await change(`Slot ${slot}`, id);
  }
}

/** Makes the library motions and the layers in the timeline. */
async function motions(want: MascotDocument): Promise<void> {
  await press('Timeline');
  await change('New motion kind', 'library');
  for (const [name, motion] of Object.entries(want.motions ?? {})) {
    await addNamed('New library motion', name);
    await change('Library motion', (motion as { library: string }).library);
  }
  for (const layer of want.layers ?? []) {
    await addNamed('Add layer', layer.name);
    if (layer.mode !== undefined) await change(`${layer.name} mode`, layer.mode);
    if (typeof layer.play === 'string') await change(`${layer.name} plays`, `motion:${layer.play}`);
  }
}

/** Makes a machine in the state machine editor (bool and trigger conditions). */
async function machine(want: MachineDocument): Promise<void> {
  await press('State machines');
  await addNamed('New machine', want.name as string);
  await change('Layer', want.layer);
  for (const input of want.inputs ?? []) {
    await addNamed('Add input', input.name);
    await change(`${input.name} type`, input.type);
  }
  // The new machine's first state is renamed, the others added.
  const [first, ...others] = want.states;
  await change('State 1 name', first?.name as string);
  for (const each of others) await addNamed('Add state', each.name);
  for (const each of want.states) {
    if (typeof each.motion === 'string') await change(`${each.name} plays`, each.motion);
  }
  for (const transition of want.transitions ?? []) {
    await press('Add transition');
    await change('From', transition.from);
    await change('To', transition.to);
    if (transition.duration != null) await change('Duration', String(transition.duration));
    if (transition.exitTime != null) await change('Exit time', String(transition.exitTime));
    // A new transition starts with a condition on the first input.
    const conditions = transition.conditions ?? [];
    if (conditions.length === 0) await press('Remove Condition 1');
    for (const [c, condition] of conditions.entries()) {
      if (c > 0) await press('Add condition');
      await change(`Condition ${c + 1} input`, condition.input);
    }
  }
}

/** Makes a gaze: an `aim` with a name, a slot for its target, an angle limit and a weight. */
async function gaze(want: ConstraintDocument): Promise<void> {
  await press('Constraints');
  await press('Add constraint');
  const label = `Constraint ${state.value.document.constraints?.length ?? 0}`;
  await change(`${label} name`, want.name as string);
  await change(`${label} target`, `slot:${(want.target as { slot: string }).slot}`);
  if (want.kind === 'aim' && want.maxAngle !== undefined) {
    await change(`${label} max angle`, String(want.maxAngle));
  }
  if (want.weight !== undefined) await change(`${label} weight`, String(want.weight));
}

/**
 * `built` as saved and read again, set beside `want`: what the editor does by design and a
 * reader cannot tell apart is left out. Nodes the editor made have ids (docs/EDITOR.md, 3.1),
 * dropped where `want`'s have none; empty props are none; and a rotation's numbers within 1e-5 of
 * `want`'s are `want`'s (rotations are typed as Euler angles, the reference stores 6 decimals).
 */
function asSaved(built: MascotDocument, want: MascotDocument): MascotDocument {
  const close = (value: unknown, other: unknown): unknown =>
    isObject(value) && isObject(other)
      ? Object.fromEntries(
          Object.entries(value).map(([axis, each]) => {
            const there = other[axis];
            const near = typeof each === 'number' && typeof there === 'number';
            return [axis, near && Math.abs(each - there) < 1e-5 ? there : each];
          }),
        )
      : value;
  const node = (value: NodeDocument, other: NodeDocument | undefined): NodeDocument => {
    const { id, props, children, ...rest } = value;
    const kept =
      props?.rotation === undefined
        ? props
        : { ...props, rotation: close(props.rotation, other?.props?.rotation) };
    return {
      ...rest,
      ...(id === undefined || other?.id === undefined ? {} : { id }),
      ...(kept && Object.keys(kept).length > 0 ? { props: kept as NodeDocument['props'] } : {}),
      ...(children === undefined
        ? {}
        : { children: children.map((child, i) => node(child, other?.children?.[i])) }),
    } as NodeDocument;
  };
  const saved = readDocument(documentText(built));
  const prefabs = Object.entries(saved.prefabs ?? {}).map(([name, prefab]) => [
    name,
    { ...prefab, root: node(prefab.root, want.prefabs?.[name]?.root) },
  ]);
  return {
    ...saved,
    root: node(saved.root, want.root),
    ...(saved.prefabs === undefined ? {} : { prefabs: Object.fromEntries(prefabs) }),
  };
}

/** `document` without empty props, as `asSaved` leaves the rebuilt one. */
function withoutEmptyProps(document: MascotDocument): unknown {
  return JSON.parse(JSON.stringify(document), (name, value) =>
    name === 'props' && isObject(value) && Object.keys(value).length === 0 ? undefined : value,
  );
}

/** The SVG frames a player of `document` exports over 1.5 s, poked at 0.3 s (or not). */
async function frames(document: unknown, poke = true): Promise<string[]> {
  const player = new Player(window.document.createElement('canvas'), JSON.stringify(document), {
    autoplay: false,
  });
  try {
    const inputs = poke ? [{ at: 0.3, input: 'poke' }] : [];
    const blobs = await player.exportFrames({ format: 'svg', duration: 1.5, fps: 10, inputs });
    return await Promise.all(blobs.map((blob) => blob.text()));
  } finally {
    player.destroy();
  }
}

const NUMBER = /(-?\d+(?:\.\d+)?)/;

/**
 * Checks two sequences of SVG frames draw the same: the same text, the numbers equal to their
 * last digit (3 decimals). A rotation typed as angles is not the reference's to the last bit, and
 * that can round a coordinate the other way.
 */
function expectSameFrames(played: readonly string[], want: readonly string[]): void {
  expect(played.length).toBe(want.length);
  for (const [i, frame] of played.entries()) {
    const parts = frame.split(NUMBER);
    const others = (want[i] as string).split(NUMBER);
    const text = (list: string[]) => list.filter((_, j) => j % 2 === 0);
    expect(text(parts), `frame ${i}`).toEqual(text(others));
    const off = parts.filter(
      (each, j) => j % 2 === 1 && Math.abs(Number(each) - Number(others[j])) > 0.0011,
    );
    expect(off, `frame ${i}`).toEqual([]);
  }
}

/** Checks the open document is `want` rebuilt, valid, and plays as `want` does. */
async function expectRebuilt(want: MascotDocument): Promise<void> {
  expect(state.value.issues).toEqual([]);
  expect(problem.value).toBeNull();
  const built = state.value.document;
  expect(asSaved(built, want)).toEqual(withoutEmptyProps(want));
  const played = await frames(built);
  expectSameFrames(played, await frames(want));
  // The poke made it hop: the frames after it differ from those of a mascot left alone.
  expect(played).not.toEqual(await frames(built, false));
}

/**
 * The documents the editor showed, each new one cloned as it came: the document's, and those of
 * a prefab's mode apart. Undo and redo bring back documents seen before, which are not taken again.
 */
interface Recording {
  readonly outer: MascotDocument[];
  readonly inner: MascotDocument[];
  stop(): void;
}

function record(): Recording {
  const seen = new WeakSet<MascotDocument>();
  const outer: MascotDocument[] = [];
  const inner: MascotDocument[] = [];
  const stop = state.subscribe(({ document }) => {
    if (seen.has(document)) return;
    seen.add(document);
    (prefabMode.peek() ? inner : outer).push(structuredClone(document));
  });
  return { outer, inner, stop };
}

/** Presses Undo, or Redo, in the menu bar, which must be enabled. */
async function step(label: 'Undo' | 'Redo', to: string): Promise<void> {
  expect(button(label).disabled, `${label} ${to}`).toBe(false);
  await press(label);
}

/**
 * Undoes the document back to the empty one a step at a time, each step the document it was
 * before, then redoes it the same way: one step for each change recorded.
 */
async function undoAndRedo(recording: Recording, archetype: string): Promise<void> {
  recording.stop();
  const { outer } = recording;
  for (let i = outer.length - 2; i >= 0; i--) {
    await step('Undo', `to change ${i}`);
    expect(state.value.document, `undone to change ${i}`).toEqual(outer[i]);
  }
  expect(button('Undo').disabled).toBe(true);
  expect(state.value.document).toEqual(newDocument(archetype));
  for (let i = 1; i < outer.length; i++) {
    await step('Redo', `to change ${i}`);
    expect(state.value.document, `redone to change ${i}`).toEqual(outer[i]);
  }
  expect(button('Redo').disabled).toBe(true);
  expect(state.value.issues).toEqual([]);
  expect(problem.value).toBeNull();
}

/** Starts from File > New, an empty document of `archetype`. */
async function start(archetype: string): Promise<void> {
  host = document.createElement('div');
  host.style.cssText = 'width: 1280px; height: 800px';
  document.body.append(host);
  render(<App />, host);
  await settle();
  offeredDraft.value = null;
  await change('New', archetype);
  expect(state.value.document).toEqual(newDocument(archetype));
  expect(state.value.canUndo).toBe(false);
}

describe('rebuilding the reference mascots', () => {
  it('rebuilds Gloop from an empty document, and undoes and redoes it', {
    timeout: 300_000,
  }, async () => {
    const gloop = readDocument(gloopDocument);
    await start('blob');
    const recording = record();
    await documentFields(gloop);

    // The tree: the new document's body sphere becomes the blob, under a body of its own.
    await select('root');
    await rename('root', 'stage');
    await add('type:BlobShadow');
    await rename('blobshadow', 'shadow');
    await drag('shadow', 'body', 'before');
    await select('stage');
    await add('type:Node');
    await rename('node', 'gloop');
    await select('body');
    await rename('body', 'blob');
    await select('gloop');
    await add('type:Node');
    await rename('node', 'body');
    for (const id of ['blob', 'eyes', 'lids']) await drag(id, 'body', 'inside');
    for (const id of ['drop', 'shine']) {
      await select('body');
      await add('type:Sphere');
      await rename('sphere', id);
      await drag(id, 'eyes', 'before');
    }
    await select('body');
    await add('type:Node');
    await rename('node', 'cheeks');
    await drag('cheeks', 'eyes', 'before');
    await select('cheeks');
    await add('type:Sphere');
    await key('sphere', 'd', { ctrlKey: true });
    await select('body');
    await add('prefab:mouth');

    // Every node's props, parameters and path, in the inspector.
    await shape([], gloop.root);
    await slots(gloop);
    await motions(gloop);
    await machine(gloop.machines?.[0] as MachineDocument);

    await expectRebuilt(gloop);
    await undoAndRedo(recording, 'blob');
  });

  it('rebuilds Miso from an empty document, and undoes and redoes it', {
    timeout: 600_000,
  }, async () => {
    const miso = readDocument(misoDocument);
    await start('quadruped');
    const recording = record();
    await documentFields(miso);

    // The tree: the new document's body sphere becomes the chest, its head sphere the skull, each
    // under a node of its own.
    await select('root');
    await rename('root', 'stage');
    await add('type:BlobShadow');
    await rename('blobshadow', 'shadow');
    await drag('shadow', 'body', 'before');
    await select('stage');
    await add('type:Node');
    await rename('node', 'miso');
    await select('body');
    await rename('body', 'chest');
    await select('head');
    await rename('head', 'skull');
    await select('miso');
    await add('type:Node');
    await rename('node', 'body');
    await drag('chest', 'body', 'inside');
    await drag('tail', 'chest', 'after');
    await select('body');
    await add('type:Node');
    await rename('node', 'head');
    await drag('skull', 'head', 'inside');
    await drag('eyes', 'head', 'inside');
    await drag('lids', 'head', 'inside');
    await select('body');
    await add('type:PathShape');
    await rename('pathshape', 'torso');
    await drag('torso', 'chest', 'before');
    for (const type of ['PathShape', 'Sphere']) {
      await select('tail');
      await add(`type:${type}`);
    }

    // An ear on the head, made the prefab catEar, and its definition in the prefab's own mode.
    await select('head');
    await add('type:PathShape');
    const name = control('Prefab name');
    name.value = 'catEar';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await press('Make prefab');
    await rename(selectedId(), 'ear-left');
    await drag('ear-left', 'eyes', 'before');
    const catEar = miso.prefabs?.catEar;
    if (!catEar) throw new Error('no catEar');
    await deselect();
    await press('Edit prefab catEar');
    await change('Description', catEar.description as string);
    await addNamed('Add parameter', 'length');
    await change('length default', String(catEar.params?.length?.default));
    await change('length min', String(catEar.params?.length?.min));
    await select([]);
    await add('type:PathShape');
    await rename(selectedId(), 'inner');
    await shape([], catEar.root);
    expect(state.value.issues).toEqual([]);
    // Inside the mode, its own steps undo and redo before Done makes them one.
    const { inner } = recording;
    await step('Undo', 'in the prefab');
    expect(state.value.document).toEqual(inner.at(-2));
    expect(prefabMode.value?.name).toBe('catEar');
    await step('Redo', 'in the prefab');
    expect(state.value.document).toEqual(inner.at(-1));
    await press('Done');
    // Done made the mode's edits the prefab, as one step of the document.
    const edited = inner.at(-1) as MascotDocument;
    expect(state.value.document.prefabs?.catEar).toEqual({
      description: edited.meta.description,
      params: edited.params,
      root: edited.root,
    });
    expect(state.value.undoLabel).toBe('Set prefabs.catEar');
    await duplicate('ear-left', 'ear-right');
    await select('head');
    await add('type:Sphere');
    await rename(selectedId(), 'nose');
    await select('head');
    await add('prefab:mouth');

    // A leg made once, then copied for the others.
    await select('miso');
    await add('type:Node');
    await rename('node', 'leg-fl');
    await drag('leg-fl', 'body', 'before');
    await select('leg-fl');
    await add('type:PathShape');
    await select('leg-fl');
    await add('prefab:paw');
    await rename('paw', 'leg-fl-paw');
    const legs = miso.root.children?.[1]?.children ?? [];
    await shape([1, 0], legs[0] as NodeDocument);
    await duplicate('leg-fl', 'leg-fr', [null, 'leg-fr-paw']);
    await duplicate('leg-fr', 'leg-bl', [null, 'leg-bl-paw']);
    await duplicate('leg-bl', 'leg-br', [null, 'leg-br-paw']);

    await shape([], miso.root);
    await slots(miso);
    await motions(miso);
    await machine(miso.machines?.[0] as MachineDocument);
    await gaze(miso.constraints?.[0] as ConstraintDocument);

    await expectRebuilt(miso);
    await undoAndRedo(recording, 'quadruped');
  });
});
