import {
  Animator,
  bindClip,
  Camera,
  type Inputs,
  type Rig,
  Scene,
  SPRING_MAX_DT,
} from '@mascotte/engine';
import type { PlayerOptions } from '@mascotte/player';
import {
  type AnimatedScene,
  animatedMascot,
  type EngineScene,
  engineScenes,
  gloopDocument,
  lookAroundClip,
  misoDocument,
  pipDocument,
  type ReferenceScene,
  referenceScenes,
} from '@mascotte/reference';

/** A scene built for the page to pose and draw, with its own camera. */
export interface Built {
  readonly scene: Scene;
  readonly camera: Camera;
  readonly rig: Rig | null;
  /** The inputs its machines read, for the controls; `null` without machines. */
  readonly inputs: Inputs | null;
  /** Poses it at `time` (seconds). */
  pose(time: number): void;
}

interface Base {
  readonly id: string;
  readonly title: string;
  readonly group: string;
  /** One line under the title: what to look at. */
  readonly note: string;
}

/** A scene the page poses and draws itself; `zdog` ones have frozen Zdog frames to compare. */
export interface SceneExample extends Base {
  readonly kind: 'scene';
  readonly width: number;
  readonly height: number;
  readonly background: string;
  readonly zdog: boolean;
  build(): Built;
}

/** A mascot played from its JSON document in a `Player`, as a page embeds one. */
export interface PlayerExample extends Base {
  readonly kind: 'player';
  readonly document: unknown;
  readonly input: Pick<PlayerOptions, 'pointer' | 'gaze'>;
}

/** Frame time with many mascots. */
export interface BenchmarkExample extends Base {
  readonly kind: 'benchmark';
}

export type Example = SceneExample | PlayerExample | BenchmarkExample;

function fromReference(scene: ReferenceScene): SceneExample {
  return {
    kind: 'scene',
    id: scene.id,
    title: scene.title,
    group: 'Zdog reference',
    note: 'A Zdog scene drawn by the engine: compare it with the frames Zdog drew.',
    width: scene.width,
    height: scene.height,
    background: scene.background,
    zdog: true,
    build() {
      const world = new Scene(scene.engine.build());
      return {
        scene: world,
        camera: new Camera({ zoom: scene.zoom }),
        rig: null,
        inputs: null,
        pose: (time) => scene.engine.pose(world.root, time),
      };
    },
  };
}

function fromEngine(
  scene: EngineScene,
  note = 'What Zdog lacks, checked by snapshots of its own.',
): SceneExample {
  return {
    kind: 'scene',
    id: scene.id,
    title: scene.title,
    group: 'Engine scenes',
    note,
    width: scene.width,
    height: scene.height,
    background: scene.background,
    zdog: false,
    build() {
      const { root, camera } = scene.build();
      return {
        scene: new Scene(root),
        camera,
        rig: null,
        inputs: null,
        pose: (time) => scene.pose(root, camera, time),
      };
    },
  };
}

/** The 3D mascot played by a clip instead of its scripted pose. */
function clipExample(): SceneExample {
  const scene = engineScenes.find((item) => item.id === 'engine-mascot-3d');
  if (!scene) throw new Error('No engine-mascot-3d scene.');
  return {
    ...fromEngine(scene, 'The 3D mascot played by a clip: its head looks around.'),
    id: 'engine-clip',
    title: 'Clip: mascot looks around',
    build() {
      const { root, camera } = scene.build();
      const world = new Scene(root);
      const clip = bindClip(lookAroundClip, world);
      return { scene: world, camera, rig: null, inputs: null, pose: (time) => clip.apply(time) };
    },
  };
}

/**
 * A mascot on animation layers and machines, driven by its inputs from the controls. Each frame
 * steps the animator by the time since the last; the first frame, or a step back or longer than
 * `SPRING_MAX_DT`, seeks instead: machines start again, springs rest.
 */
function animatedExample(scene: AnimatedScene): SceneExample {
  return {
    kind: 'scene',
    id: scene.id,
    title: 'Mascot on layers and machines',
    group: 'Engine scenes',
    note: 'Waves, blinks and swings its ears; set its mood and poke it from the inputs.',
    width: scene.width,
    height: scene.height,
    background: scene.background,
    zdog: false,
    build() {
      const { root, camera, rig } = scene.build();
      const world = new Scene(root);
      const animator = new Animator(world, { rig });
      scene.animate(animator);
      let last = Number.NaN;
      return {
        scene: world,
        camera,
        rig,
        inputs: animator.inputs,
        pose(time) {
          const dt = time - last;
          last = time;
          if (dt >= 0 && dt <= SPRING_MAX_DT) {
            animator.update(dt);
            return;
          }
          for (const machine of animator.stateMachines) machine.reset();
          for (const layer of animator.layers) layer.time = time;
          animator.resetSprings();
          animator.evaluate();
        },
      };
    },
  };
}

/** The reference mascots, each of another archetype, sharing the library's motions. */
const mascots: readonly PlayerExample[] = [
  {
    kind: 'player',
    id: 'pip',
    title: 'Pip',
    group: 'Mascots',
    note: 'A chick (bird): cheers up on hover, startles on a click, follows the pointer.',
    document: pipDocument(),
    input: { pointer: { hover: 'hover', click: 'poke' }, gaze: 'gaze' },
  },
  {
    kind: 'player',
    id: 'gloop',
    title: 'Gloop',
    group: 'Mascots',
    note: 'A slime (blob): breathes, bobs and hops on a click.',
    document: gloopDocument,
    input: { pointer: { click: 'poke' } },
  },
  {
    kind: 'player',
    id: 'miso',
    title: 'Miso',
    group: 'Mascots',
    note: 'A cat (quadruped): follows the pointer and hops on a click.',
    document: misoDocument,
    input: { pointer: { click: 'poke' }, gaze: 'gaze' },
  },
];

/** Pip, the showcase, at the top: the page opens on it. */
export const examples: readonly Example[] = [
  ...mascots,
  ...referenceScenes.map(fromReference),
  ...engineScenes.map((scene) => fromEngine(scene)),
  clipExample(),
  animatedExample(animatedMascot),
  {
    kind: 'benchmark',
    id: 'benchmark',
    title: 'Many mascots',
    group: 'Benchmark',
    note: 'Frame time with N mascots of 300 shapes each: pose, sort and draw on the CPU.',
  },
];
