import {
  Animator,
  type Camera,
  CanvasRenderer,
  type Inputs,
  Scene,
  SvgRenderer,
  WebGLRenderer,
} from '@mascotte/engine';
import { buildDocument, type MascotDocument } from '@mascotte/format';

/** How to export a frame. */
export interface FrameOptions {
  /** `png` (the default) or `svg`. */
  readonly format?: 'png' | 'svg';
  /** Canvas pixels per CSS pixel of the document's frame; 1 by default. */
  readonly pixelRatio?: number;
}

/** How to export a sequence of frames, for a video. */
export interface FramesOptions extends FrameOptions {
  /** How long the sequence plays, in seconds, from the document's start (one frame at least). */
  readonly duration: number;
  /** Frames per second; 30 by default. */
  readonly fps?: number;
  /** Changes of the document's inputs while it plays, in any order; none by default. */
  readonly inputs?: readonly InputChange[];
}

/** An input of the document's machines changed while a sequence plays. */
export interface InputChange {
  /**
   * When, in seconds from the start. The change is made between two frames, before the step from
   * the last frame at or before this time, as the page's player makes one: the next frame is the
   * first that can show it, and a machine transition it starts shows a frame later (machines step
   * after their layers). A change at or after the last frame is refused, as no frame can show it;
   * one on the frame before the last shows only what it changes at once (a transition it starts
   * does not).
   */
  readonly at: number;
  /** The input's name, one the document's machines declare. */
  readonly input: string;
  /** The value of a bool or number input; a trigger fires, and takes none. */
  readonly value?: boolean | number;
}

/** What draws an exported frame. */
export type ExportRenderer = 'webgl' | 'canvas';

/** The frame's size and background, from the document. */
function viewport(document: MascotDocument, pixelRatio: number) {
  const { width, height, background } = document.view;
  return background === undefined
    ? { width, height, pixelRatio }
    : { width, height, pixelRatio, background };
}

function check(name: string, value: number): number {
  if (!(value > 0 && Number.isFinite(value))) {
    throw new RangeError(`${name} must be a positive finite number, got ${value}.`);
  }
  return value;
}

/** The last frame at or before `at`, `fps` frames a second (a time on a frame is that frame). */
const frameAt = (at: number, fps: number) => Math.floor(at * fps + 1e-6);

/** A time in seconds for a message, to the millisecond. */
const seconds = (time: number) => Number(time.toFixed(3));

/**
 * `changes` checked against `inputs` and a sequence of `count` frames, in order of time (equal
 * times keep their order), each with the last frame at or before it: the change is made before
 * the step from that frame, so the next frame is the first that can show it. Throws a RangeError
 * for a change of an unknown input, with a value its input does not take, before the start, or at
 * or after the last frame, as no frame can show it (one on the frame before the last shows only
 * what it changes at once: a transition it starts does not).
 */
function scheduleOf(inputs: Inputs, changes: readonly InputChange[], count: number, fps: number) {
  for (const { at, input, value } of changes) {
    const type = inputs.typeOf(input);
    if (type === undefined) {
      const known = inputs.names.join(', ') || 'none';
      throw new RangeError(`Input change: no input "${input}" (inputs: ${known}).`);
    }
    if (!(at >= 0 && frameAt(at, fps) < count - 1)) {
      const last = seconds((count - 1) / fps);
      throw new RangeError(
        count === 1
          ? `Input change "${input}": a sequence of one frame shows no change, got one at ${at}.`
          : `Input change "${input}": at must be a time from 0 to before the last frame at ${last} s (a later change does not show), got ${at}.`,
      );
    }
    const fits =
      type === 'trigger'
        ? value === undefined
        : type === 'bool'
          ? typeof value === 'boolean'
          : typeof value === 'number' && Number.isFinite(value);
    if (!fits) {
      const wanted = { trigger: 'no value', bool: 'a boolean', number: 'a finite number' }[type];
      throw new RangeError(
        `Input change "${input}" at ${at}: a ${type} takes ${wanted}, got ${String(value)}.`,
      );
    }
  }
  return [...changes]
    .sort((a, b) => a.at - b.at)
    .map((change) => ({ ...change, frame: frameAt(change.at, fps) }));
}

/** A canvas element of `width` × `height` pixels (a browser's: PNG export needs one). */
function canvasOf(width: number, height: number): HTMLCanvasElement {
  if (typeof globalThis.document === 'undefined') {
    throw new Error('Frame export: PNG needs a browser canvas; use the "svg" format elsewhere.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else {
        reject(
          new Error(
            `Frame export: the ${canvas.width}×${canvas.height} frame could not be encoded as PNG.`,
          ),
        );
      }
    }, 'image/png');
  });
}

/**
 * Draws frames for export with one renderer of the player's kind: PNG through a canvas of its
 * own (WebGL's frame is copied to a 2D canvas right after it is drawn, as its buffer is not kept),
 * SVG through `SvgRenderer`, which draws what Canvas 2D does. `dispose` frees the renderer.
 */
function frameMaker(document: MascotDocument, kind: ExportRenderer, options: FrameOptions) {
  const format = options.format ?? 'png';
  const view = viewport(document, check('pixelRatio', options.pixelRatio ?? 1));
  const width = view.width * view.pixelRatio;
  const height = view.height * view.pixelRatio;
  if (format === 'svg') {
    const svg = new SvgRenderer();
    return {
      make: async (scene: Scene, camera: Camera) =>
        new Blob([svg.render(scene, camera, view)], { type: 'image/svg+xml' }),
      dispose: () => {},
    };
  }
  const out = canvasOf(width, height);
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error(`Frame export: no 2D context for a ${out.width}×${out.height} PNG.`);
  if (kind === 'canvas') {
    const renderer = new CanvasRenderer();
    return {
      make: (scene: Scene, camera: Camera) => {
        renderer.render(ctx, scene, camera, view);
        return png(out);
      },
      dispose: () => {},
    };
  }
  const gl = canvasOf(width, height);
  const renderer = new WebGLRenderer(gl);
  const buffer = renderer.gl;
  if (buffer.drawingBufferWidth !== gl.width || buffer.drawingBufferHeight !== gl.height) {
    renderer.destroy();
    throw new Error(
      `Frame export: WebGL draws at most ${buffer.drawingBufferWidth}×${buffer.drawingBufferHeight} here, not ${gl.width}×${gl.height}; use a smaller pixelRatio.`,
    );
  }
  return {
    make: (scene: Scene, camera: Camera) => {
      // A frame like the last is skipped by the renderer, but the buffer is not kept between
      // frames: draw every one. A lost context draws nothing.
      renderer.invalidate();
      if (!renderer.render(scene, camera, view)) {
        throw new Error('Frame export: the WebGL context is lost, the frame was not drawn.');
      }
      ctx.clearRect(0, 0, out.width, out.height);
      ctx.drawImage(gl, 0, 0);
      return png(out);
    },
    dispose: () => renderer.destroy(),
  };
}

/** One frame of `scene` as it stands, as PNG or SVG. */
export async function exportFrame(
  document: MascotDocument,
  scene: Scene,
  camera: Camera,
  kind: ExportRenderer,
  options: FrameOptions = {},
): Promise<Blob> {
  const maker = frameMaker(document, kind, options);
  try {
    return await maker.make(scene, camera);
  } finally {
    maker.dispose();
  }
}

/**
 * A sequence of frames of `document` from its start, `fps` a second for `duration` seconds, on a
 * mascot built apart (with `params` and `palette`), so nothing the page shows changes. Inputs
 * start at their defaults and change as `inputs` says. A change is made between two frames,
 * before the step from the last frame at or before its time, as the page's player makes one: the
 * next frame is the first that can show it, and a machine transition it starts shows a frame
 * later (machines step after their layers). A change at or after the last frame is refused, as no
 * frame can show it; one on the frame before the last shows only what it changes at once (a
 * transition it starts does not). Every change is checked before a frame is drawn. A frame that fails to be made (a lost WebGL context,
 * a PNG not encoded) is an error that names it.
 */
export async function exportFrames(
  document: MascotDocument,
  build: { readonly params: Readonly<Record<string, number>>; readonly palette?: string },
  kind: ExportRenderer,
  options: FramesOptions,
): Promise<Blob[]> {
  const fps = check('fps', options.fps ?? 30);
  const duration = check('duration', options.duration);
  const count = Math.max(1, Math.round(duration * fps));
  const built = buildDocument(document, build);
  const scene = new Scene(built.root);
  const animator = new Animator(scene, { rig: built.rig });
  built.animate(animator);
  const { inputs } = animator;
  const changes = scheduleOf(inputs, options.inputs ?? [], count, fps);
  animator.evaluate();
  const maker = frameMaker(document, kind, options);
  const frames: Blob[] = [];
  let next = 0;
  try {
    for (let i = 0; i < count; i++) {
      if (i > 0) {
        for (let change = changes[next]; change && change.frame < i; change = changes[++next]) {
          if (change.value === undefined) inputs.fire(change.input);
          else inputs.set(change.input, change.value);
        }
        animator.update(1 / fps);
      }
      try {
        frames.push(await maker.make(scene, built.camera));
      } catch (error) {
        const why = (error instanceof Error ? error.message : String(error)).replace(
          /^Frame export: /,
          '',
        );
        throw new Error(`Frame export: frame ${i} at ${seconds(i / fps)} s failed: ${why}`, {
          cause: error,
        });
      }
    }
  } finally {
    maker.dispose();
  }
  return frames;
}
