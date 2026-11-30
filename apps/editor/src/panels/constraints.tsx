import {
  CONSTRAINT_KINDS,
  type Constraint,
  type ConstraintKind,
  type ConstraintSpec,
  type SpringOptions,
  type Target,
} from '@mascotte/engine';
import type { ConstraintDocument, MascotDocument } from '@mascotte/format';
import { euler, type Vec3 } from '@mascotte/math';
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { boundSlots } from '../model/clips.ts';
import { setDocumentField } from '../model/commands.ts';
import type { BuiltScene } from '../model/editor-document.ts';
import { expandedIds } from '../model/ids.ts';
import { attempt, editor, state } from '../store.ts';
import { viewportPointer } from '../viewport/viewport.tsx';
import { NumberField } from './motions.tsx';
import { PlayButton } from './playing.tsx';

type Entry = Readonly<Record<string, unknown>>;
type Field = 'constraints' | 'springs';
/** The props of a constraint's or a spring's fields. */
interface FieldsProps {
  index: number;
  entry: Entry;
  set(next: Entry): void;
  remove(): void;
}

function isObject(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `entry` with `key` set to `value`, or without it for `undefined`. */
function withKey(entry: Entry, key: string, value: unknown): Entry {
  const { [key]: _, ...rest } = entry;
  return value === undefined ? rest : { ...rest, [key]: value };
}

/**
 * The document's constraints or springs (each entry as stored: one that is no object is the
 * format's to report), or `null` when they are not a list.
 */
function listOf(document: MascotDocument, field: Field): readonly unknown[] | null {
  const stored: unknown = document[field];
  if (stored === undefined) return [];
  return Array.isArray(stored) ? stored : null;
}

/** Stores the document's constraints or springs as `make` gives them, as a step. */
function store(field: Field, make: () => readonly unknown[]): void {
  attempt(`Could not change the ${field}`, () => {
    const current = editor.value;
    const next = make();
    const value = next.length === 0 ? undefined : next;
    current.execute(
      field === 'constraints'
        ? setDocumentField(['constraints'], value as readonly ConstraintDocument[] | undefined)
        : setDocumentField(['springs'], value as readonly SpringOptions[] | undefined),
    );
    current.commit();
  });
}

/** The value of a target in a select: `slot:` or `id:` and its name. */
function targetValue(target: unknown): string {
  if (typeof target === 'string') return `id:${target}`;
  return isObject(target) && typeof target.slot === 'string' ? `slot:${target.slot}` : '';
}

/** The target to start with: the `head` slot, another slot, or the root's id. */
function firstTarget(document: MascotDocument): Target {
  const slots = Object.keys(boundSlots(document));
  const slot = slots.includes('head') ? 'head' : slots[0];
  return slot === undefined ? String(document.root.id ?? '') : { slot };
}

/**
 * A node a constraint or spring names: a rig slot or an id of the expanded tree, or none for an
 * `optional` one. One it does not list (an unbound slot, an id no node has) stays as an option.
 */
function TargetField(props: {
  label: string;
  value: unknown;
  optional?: boolean;
  set(next: Target | undefined): void;
}) {
  const { document } = state.value;
  const slots = Object.keys(boundSlots(document));
  const ids = [...expandedIds(document)].sort();
  const value = props.value === undefined || props.value === null ? '' : targetValue(props.value);
  const options = [...slots.map((slot) => `slot:${slot}`), ...ids.map((id) => `id:${id}`)];
  const listed = options.includes(value) || (value === '' && props.optional);
  return (
    <label>
      {props.label}
      <select
        value={value}
        onChange={(event) => {
          const next = (event.currentTarget as HTMLSelectElement).value;
          if (next === '') props.set(undefined);
          else props.set(next.startsWith('slot:') ? { slot: next.slice(5) } : next.slice(3));
        }}
      >
        {props.optional ? <option value="">none</option> : null}
        {listed ? null : <option value={value}>{value.replace(':', ' ') || 'not a node'}</option>}
        {options.map((each) => (
          <option key={each} value={each}>
            {each.startsWith('slot:') ? `slot ${each.slice(5)}` : each.slice(3)}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * A vector: its x, y and z. Stored whole (an axis, a tip), a changed one starts from `fallback`,
 * and emptying one removes an `optional` vector (it goes back to its default). A `partial` one
 * (rotation bounds) keeps the numbers given, and goes when none is left.
 */
function VectorField(props: {
  label: string;
  value: unknown;
  fallback?: Readonly<Vec3>;
  optional?: boolean;
  partial?: boolean;
  set(next: Partial<Vec3> | undefined): void;
}) {
  const value = isObject(props.value) ? props.value : undefined;
  return (
    <div class="field-row">
      {(['x', 'y', 'z'] as const).map((axis) => (
        <NumberField
          key={axis}
          label={`${props.label} ${axis}`}
          value={value?.[axis]}
          placeholder={props.fallback ? String(props.fallback[axis]) : ''}
          optional={Boolean(props.optional || props.partial)}
          onValue={(next) => {
            if (props.partial) {
              const kept = withKey(value ?? {}, axis, next);
              props.set(Object.keys(kept).length === 0 ? undefined : kept);
            } else if (next === undefined) {
              props.set(undefined);
            } else {
              props.set({ ...(value ?? props.fallback), [axis]: next });
            }
            return true;
          }}
        />
      ))}
    </div>
  );
}

/** A check box for a boolean that is true when left out: unchecked stores `false`. */
function FlagField(props: { label: string; value: unknown; set(next: false | undefined): void }) {
  return (
    <label class="check">
      <input
        type="checkbox"
        aria-label={props.label}
        checked={props.value !== false}
        onChange={(event) =>
          props.set((event.currentTarget as HTMLInputElement).checked ? undefined : false)
        }
      />
      {props.label}
    </label>
  );
}

const Z = { x: 0, y: 0, z: 1 };
const UP = { x: 0, y: -1, z: 0 };
const ORIGIN = { x: 0, y: 0, z: 0 };

function isKind(kind: unknown): kind is ConstraintKind {
  return (CONSTRAINT_KINDS as readonly unknown[]).includes(kind);
}

/** The options each kind takes besides its kind, target, weight and switch (as the engine has them). */
const KIND_OPTIONS = {
  aim: ['at', 'point', 'axis', 'maxAngle'],
  lookAt: ['at', 'point', 'axis', 'up', 'worldUp', 'maxAngle'],
  twoBoneIK: ['at', 'point', 'mid', 'tip', 'pole'],
  copyTransform: ['from', 'position', 'rotation', 'scale'],
  limitRotation: ['min', 'max', 'order'],
} as const satisfies {
  readonly [K in ConstraintKind]: readonly Exclude<
    keyof Extract<ConstraintSpec, { kind: K }>,
    'kind' | 'target' | 'weight' | 'enabled'
  >[];
};

/**
 * The options of a constraint of `kind` made from `entry`: its name, target, weight, whether it
 * runs and the options both kinds take stay; the nodes a chain or a copy needs start at its
 * target, a chain's tip 10 below.
 */
function changedKind(entry: Entry, kind: ConstraintKind): Entry {
  const keys: readonly string[] = ['name', 'target', 'weight', 'enabled', ...KIND_OPTIONS[kind]];
  const kept: Record<string, unknown> = Object.fromEntries(
    keys.filter((key) => key in entry).map((key) => [key, entry[key]]),
  );
  const target = entry.target;
  if (kind === 'twoBoneIK') {
    if (!('mid' in kept) && target !== undefined) kept.mid = target;
    kept.tip ??= { x: 0, y: 10, z: 0 };
  }
  if (kind === 'copyTransform' && !('from' in kept) && target !== undefined) kept.from = target;
  return { ...kept, kind };
}

/** The fields a constraint of its kind takes besides its kind, name, target, weight and switch. */
function KindFields(props: { label: string; entry: Entry; set(next: Entry): void }) {
  const { label, entry, set } = props;
  const field = (key: string) => (next: unknown) => set(withKey(entry, key, next));
  // A goal node replaces a goal point: a constraint takes one or the other.
  const at = (
    <TargetField
      label={`${label} at`}
      value={entry.at}
      optional
      set={(next) => set(withKey(withKey(entry, 'point', undefined), 'at', next))}
    />
  );
  const maxAngle = (
    <NumberField
      label={`${label} max angle`}
      value={entry.maxAngle}
      placeholder={String(Math.PI)}
      optional
      onValue={field('maxAngle')}
    />
  );
  switch (entry.kind) {
    case 'aim':
      return (
        <>
          <div class="field-row">
            {at}
            {maxAngle}
          </div>
          <VectorField
            label={`${label} axis`}
            value={entry.axis}
            fallback={Z}
            optional
            set={field('axis')}
          />
        </>
      );
    case 'lookAt':
      return (
        <>
          <div class="field-row">
            {at}
            {maxAngle}
          </div>
          <VectorField
            label={`${label} axis`}
            value={entry.axis}
            fallback={Z}
            optional
            set={field('axis')}
          />
          <VectorField
            label={`${label} up`}
            value={entry.up}
            fallback={UP}
            optional
            set={field('up')}
          />
          <VectorField
            label={`${label} world up`}
            value={entry.worldUp}
            fallback={UP}
            optional
            set={field('worldUp')}
          />
        </>
      );
    case 'twoBoneIK':
      return (
        <>
          <div class="field-row">
            {at}
            <TargetField label={`${label} mid`} value={entry.mid} set={field('mid')} />
            <TargetField label={`${label} pole`} value={entry.pole} optional set={field('pole')} />
          </div>
          <VectorField
            label={`${label} tip`}
            value={entry.tip}
            fallback={ORIGIN}
            set={field('tip')}
          />
        </>
      );
    case 'copyTransform':
      return (
        <div class="field-row">
          <TargetField label={`${label} from`} value={entry.from} set={field('from')} />
          {(['position', 'rotation', 'scale'] as const).map((key) => (
            <FlagField key={key} label={`${label} ${key}`} value={entry[key]} set={field(key)} />
          ))}
        </div>
      );
    case 'limitRotation':
      return (
        <>
          <VectorField label={`${label} min`} value={entry.min} partial set={field('min')} />
          <VectorField label={`${label} max`} value={entry.max} partial set={field('max')} />
          <label>
            {`${label} order`}
            <select
              value={entry.order === undefined ? 'XYZ' : String(entry.order)}
              onChange={(event) => {
                const next = (event.currentTarget as HTMLSelectElement).value;
                field('order')(next === 'XYZ' ? undefined : next);
              }}
            >
              {/* An order the engine does not have stays listed (the engine reports it). */}
              {entry.order === undefined ||
              (euler.EULER_ORDERS as readonly unknown[]).includes(entry.order) ? null : (
                <option value={String(entry.order)}>{String(entry.order)}</option>
              )}
              {euler.EULER_ORDERS.map((order) => (
                <option key={order} value={order}>
                  {order}
                </option>
              ))}
            </select>
          </label>
        </>
      );
    default:
      return null;
  }
}

/** One constraint: its kind, name, target, weight, whether it runs, and its kind's options. */
function ConstraintFields(props: FieldsProps) {
  const { index, entry, set } = props;
  const label = `Constraint ${index + 1}`;
  const kind = entry.kind;
  return (
    <fieldset class="group" aria-label={label}>
      <div class="field-row">
        <select
          aria-label={`${label} kind`}
          value={String(kind)}
          onChange={(event) => {
            const next = (event.currentTarget as HTMLSelectElement).value;
            if (isKind(next)) set(changedKind(entry, next));
          }}
        >
          {/* A kind the engine does not have stays listed (the engine reports it). */}
          {isKind(kind) ? null : <option value={String(kind)}>{String(kind)}</option>}
          {CONSTRAINT_KINDS.map((each) => (
            <option key={each} value={each}>
              {each}
            </option>
          ))}
        </select>
        <input
          type="text"
          aria-label={`${label} name`}
          placeholder="name (a gaze, say)"
          value={typeof entry.name === 'string' ? entry.name : ''}
          onChange={(event) => {
            const next = (event.currentTarget as HTMLInputElement).value.trim();
            set(withKey(entry, 'name', next === '' ? undefined : next));
          }}
        />
        <TargetField
          label={`${label} target`}
          value={entry.target}
          set={(next) => set(withKey(entry, 'target', next))}
        />
        <button type="button" aria-label={`Remove ${label}`} onClick={props.remove}>
          ×
        </button>
      </div>
      <div class="field-row">
        <NumberField
          label={`${label} weight`}
          value={entry.weight}
          placeholder="1"
          optional
          onValue={(next) => set(withKey(entry, 'weight', next))}
        />
        <FlagField
          label={`${label} enabled`}
          value={entry.enabled}
          set={(next) => set(withKey(entry, 'enabled', next))}
        />
      </div>
      <KindFields label={label} entry={entry} set={set} />
    </fieldset>
  );
}

/** One spring: its target, tip, frequency, damping and angle limit. */
function SpringFields(props: FieldsProps) {
  const { index, entry, set } = props;
  const label = `Spring ${index + 1}`;
  const number = (key: string, title: string, placeholder: string) => (
    <NumberField
      label={`${label} ${title}`}
      value={entry[key]}
      placeholder={placeholder}
      optional
      onValue={(next) => set(withKey(entry, key, next))}
    />
  );
  return (
    <fieldset class="group" aria-label={label}>
      <div class="field-row">
        <TargetField
          label={`${label} target`}
          value={entry.target}
          set={(next) => set(withKey(entry, 'target', next))}
        />
        <button type="button" aria-label={`Remove ${label}`} onClick={props.remove}>
          ×
        </button>
      </div>
      <VectorField
        label={`${label} tip`}
        value={entry.tip}
        fallback={ORIGIN}
        set={(next) => set(withKey(entry, 'tip', next))}
      />
      <div class="field-row">
        {number('frequency', 'frequency', '2')}
        {number('damping', 'damping', '0.3')}
        {number('maxAngle', 'max angle', String(Math.PI))}
      </div>
    </fieldset>
  );
}

/** A list of constraints or springs: each edited in place, added and removed. */
function List(props: {
  field: Field;
  title: string;
  list: readonly unknown[] | null;
  make(): unknown;
  Fields: (props: FieldsProps) => JSX.Element;
}) {
  const { field, title, list, Fields } = props;
  const noun = field === 'constraints' ? 'Constraint' : 'Spring';
  if (list === null) {
    return (
      <fieldset class="group" aria-label={title}>
        <legend>{title}</legend>
        <p class="empty">{`The ${field} are malformed (see the issues).`}</p>
        <button type="button" onClick={() => store(field, () => [])}>
          {`Remove the ${field}`}
        </button>
      </fieldset>
    );
  }
  const change = (index: number, next: unknown) =>
    store(field, () => list.map((each, i) => (i === index ? next : each)));
  const remove = (index: number) => store(field, () => list.filter((_, i) => i !== index));
  return (
    <fieldset class="group" aria-label={title}>
      <legend>{title}</legend>
      {list.map((entry, i) =>
        isObject(entry) ? (
          <Fields
            key={i}
            index={i}
            entry={entry}
            set={(next) => change(i, next)}
            remove={() => remove(i)}
          />
        ) : (
          <div key={i} class="field-row">
            <span class="empty">{`${noun} ${i + 1} is malformed (see the issues).`}</span>
            <button type="button" aria-label={`Remove ${noun} ${i + 1}`} onClick={() => remove(i)}>
              ×
            </button>
          </div>
        ),
      )}
      <button type="button" onClick={() => store(field, () => [...list, props.make()])}>
        {`Add ${noun.toLowerCase()}`}
      </button>
    </fieldset>
  );
}

/**
 * Whether a stored constraint can be a gaze: a named `aim` or `lookAt` that runs, with no goal
 * node (the gaze sets its point).
 */
function isGaze(entry: unknown): entry is Entry & { name: string } {
  return (
    isObject(entry) &&
    typeof entry.name === 'string' &&
    (entry.kind === 'aim' || entry.kind === 'lookAt') &&
    (entry.at === undefined || entry.at === null) &&
    entry.enabled !== false
  );
}

// Scratch for the gaze's step.
const pivot = { x: 0, y: 0, z: 0 };
const view = { x: 0, y: 0, z: 0 };
const target = { x: 0, y: 0, z: 0 };
/** Where each gaze looks, eased towards the pointer; one not yet aimed is not here. */
const looked = new WeakMap<Constraint, Vec3>();

/**
 * Turns the gaze named `name` towards the pointer over the viewport, as the player does: its
 * weight starts at 0, eases to 1 while the pointer is there and back to 0 when it leaves (time
 * constant 1/6 s), and its point, under the pointer 120 units in front of its node, eases after
 * the pointer (it jumps there the first time); one chosen before eases back to 0. Each scene
 * built anew starts again.
 */
function aimGaze(scene: BuiltScene, name: string, dt: number, started: WeakSet<Constraint>): void {
  const ease = 1 - Math.exp(-dt * 6);
  // A gaze chosen before (another picked while playing) eases back to the pose.
  for (const [other, each] of scene.constraints) {
    if (other !== name && started.has(each)) each.weight -= each.weight * ease;
  }
  const gaze = scene.constraints.get(name);
  if ((gaze?.kind !== 'aim' && gaze?.kind !== 'lookAt') || gaze.at !== null) return;
  if (!started.has(gaze)) {
    started.add(gaze);
    gaze.weight = 0;
  }
  const pointer = viewportPointer.peek();
  gaze.weight = Math.min(1, Math.max(0, gaze.weight + ((pointer ? 1 : 0) - gaze.weight) * ease));
  if (!pointer) return;
  const node = gaze.node;
  pointer.camera.toView(view, node.localToWorld(pivot, node.pivot));
  if (!pointer.camera.unproject(target, pointer.x, pointer.y, view.z + 120)) return;
  const point = looked.get(gaze);
  if (point) {
    point.x += (target.x - point.x) * ease;
    point.y += (target.y - point.y) * ease;
    point.z += (target.z - point.z) * ease;
  } else {
    looked.set(gaze, { ...target });
  }
  gaze.point = looked.get(gaze) as Vec3;
}

/** Play, and the gaze the pointer over the viewport drives while it plays. */
function Preview(props: { constraints: readonly unknown[] }) {
  const names = [...new Set(props.constraints.filter(isGaze).map((entry) => entry.name))];
  const [chosen, choose] = useState<string | null>(null);
  const gaze = chosen !== null && names.includes(chosen) ? chosen : (names[0] ?? null);
  // The gazes this panel has started: each starts at weight 0, as the player's does.
  const [started] = useState(() => new WeakSet<Constraint>());
  return (
    <fieldset class="group machine-preview" aria-label="Preview">
      <legend>Try it</legend>
      <div class="field-row">
        <PlayButton
          beforeStep={gaze === null ? undefined : (scene, dt) => aimGaze(scene, gaze, dt, started)}
        />
        <label>
          Gaze
          <select
            value={gaze ?? ''}
            disabled={names.length === 0}
            onChange={(event) => choose((event.currentTarget as HTMLSelectElement).value)}
          >
            {names.length === 0 ? (
              <option value="">no named aim or lookAt without a goal node</option>
            ) : null}
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {gaze === null ? null : <span class="empty">Move the pointer over the viewport.</span>}
      </div>
    </fieldset>
  );
}

/**
 * Constraints and springs (docs/EDITOR.md, Constraints and springs): their forms, in the
 * constraints' order of evaluation, and a preview that plays the document, a gaze following the
 * pointer over the viewport.
 */
export function Constraints() {
  const { document } = state.value;
  const constraints = listOf(document, 'constraints');
  return (
    <div class="constraints">
      <List
        field="constraints"
        title="Constraints"
        list={constraints}
        make={(): ConstraintSpec => ({ kind: 'aim', target: firstTarget(document) })}
        Fields={ConstraintFields}
      />
      <List
        field="springs"
        title="Springs"
        list={listOf(document, 'springs')}
        make={(): SpringOptions => ({ target: firstTarget(document), tip: { x: 0, y: -10, z: 0 } })}
        Fields={SpringFields}
      />
      <Preview constraints={constraints ?? []} />
    </div>
  );
}
