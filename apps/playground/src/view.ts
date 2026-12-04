import {
  applyOrbit,
  type Camera,
  CanvasRenderer,
  CLICK_DISTANCE,
  type DebugView,
  drawOverlay,
  HitTester,
  type Inputs,
  type Node,
  ORBIT_MAX_ZOOM,
  ORBIT_MIN_ZOOM,
  type Orbit,
  orbitFrom,
  panOrbit,
  type Rig,
  type Scene,
  Ticker,
  turnOrbit,
  WebGLRenderer,
  zoomOrbit,
} from '@mascotte/engine';
import { readDocument } from '@mascotte/format';
import { Player, pauseWhenOffscreen } from '@mascotte/player';
import {
  button,
  element,
  inputControls,
  paletteSwatches,
  paramControls,
  section,
  slider,
  toggle,
} from './controls.ts';
import type { PlayerExample, SceneExample } from './examples.ts';

/** What an example is mounted into, and what it reports back. */
export interface Host {
  readonly stage: HTMLElement;
  readonly panel: HTMLElement;
  readonly renderer: 'webgl' | 'canvas';
  /** Whether time runs; read every frame, as the switch changes it. */
  readonly animate: boolean;
  /** Counts a frame of the example's loop, for the fps counter. */
  frame(): void;
  /**
   * Shows a fatal error in place of the example. The example calls it once, after stopping its
   * own loop; errors it can recover from (a control, an export) it shows itself.
   */
  error(error: unknown): void;
}

/** An error's message, for a line on the page. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs `setup`, which hands what it makes to `defer`; returns a function that undoes all of it,
 * last first. If `setup` throws, what it made so far is undone before the error goes on.
 */
export function guarded(setup: (defer: (cleanup: () => void) => void) => void): () => void {
  const cleanups: (() => void)[] = [];
  const undo = () => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  };
  try {
    setup((cleanup) => cleanups.push(cleanup));
  } catch (error) {
    undo();
    throw error;
  }
  return undo;
}

/** A frame to draw: its size in CSS pixels and, unless it fills the canvas, its pixel ratio. */
export interface Frame {
  readonly width: number;
  readonly height: number;
  readonly background?: string;
  readonly pixelRatio?: number;
}

export interface Draw {
  /**
   * Draws a frame, sizing the canvas to it; false if nothing changed since the last, or if the
   * WebGL2 context is lost (`lost`).
   */
  (scene: Scene, camera: Camera, frame: Frame): boolean;
  readonly lost: boolean;
  destroy(): void;
}

/**
 * A renderer of `kind` on `canvas`. A frame without a pixel ratio fills the canvas's CSS width at
 * the device pixel ratio (the canvas keeps the frame's aspect ratio). Canvas 2D can leave partial
 * occlusion off, as Zdog drew.
 */
export function createDraw(
  canvas: HTMLCanvasElement,
  kind: 'webgl' | 'canvas',
  partialOcclusion = true,
): Draw {
  const fit = (frame: Frame) => {
    const pixelRatio =
      frame.pixelRatio ??
      ((canvas.clientWidth || frame.width) / frame.width) * (window.devicePixelRatio || 1);
    const width = Math.round(frame.width * pixelRatio);
    const height = Math.round(frame.height * pixelRatio);
    // Setting the size clears the canvas, so only when it changes.
    const resized = canvas.width !== width || canvas.height !== height;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    return { frame: { ...frame, pixelRatio }, resized };
  };
  if (kind === 'webgl') {
    let gl: WebGLRenderer;
    try {
      gl = new WebGLRenderer(canvas);
    } catch (error) {
      throw new Error(`WebGL2 cannot start here: ${messageOf(error)} Canvas 2D may work.`, {
        cause: error,
      });
    }
    const draw = (scene: Scene, camera: Camera, frame: Frame) => {
      const fitted = fit(frame);
      // A resized canvas is cleared, while the renderer sees the same inputs: draw anew.
      if (fitted.resized) gl.invalidate();
      return gl.render(scene, camera, fitted.frame);
    };
    return Object.defineProperties(Object.assign(draw, { destroy: () => gl.destroy() }), {
      lost: { get: () => gl.contextLost },
    }) as Draw;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  const renderer = new CanvasRenderer({ partialOcclusion });
  const draw = (scene: Scene, camera: Camera, frame: Frame) => {
    renderer.render(ctx, scene, camera, fit(frame).frame);
    return true;
  };
  return Object.assign(draw, { lost: false, destroy: () => {} });
}

/** The scene on screen, as the debug view and the hit test read it. */
interface Shown {
  readonly scene: Scene;
  readonly camera: Camera;
  readonly rig: Rig | null;
}

/** The frame on the stage: the canvas, the debug overlay over it and a caption under it. */
function frameOf(stage: HTMLElement, width: number, height: number) {
  const canvas = element('canvas', { className: 'scene' });
  const overlay = element('canvas', { className: 'overlay' });
  const caption = element('p', { className: 'caption', textContent: 'Hover over a shape.' });
  const box = element('div', { className: 'frame' }, canvas, overlay);
  box.style.width = `${width * 2}px`;
  box.style.aspectRatio = `${width} / ${height}`;
  const figure = element('figure', { className: 'shot' }, box, caption);
  stage.append(figure);
  return { canvas, overlay, caption, figure };
}

const DEBUG_TOGGLES: readonly { key: keyof DebugView; label: string; title: string }[] = [
  { key: 'axes', label: 'Axes', title: 'The axes and pivot of the shape under the pointer' },
  {
    key: 'sort',
    label: 'Draw order',
    title: 'Each shape’s place in sort order, at its sort point',
  },
  { key: 'bones', label: 'Bones and slots', title: 'The rig’s bones and slot names' },
  { key: 'anchors', label: 'Decal anchors', title: 'A line from each decal to its anchor' },
];

/** Debug toggles, shared by every view while the page stays open. */
const debugView: { -readonly [K in keyof DebugView]: boolean } = {
  axes: false,
  sort: false,
  bones: false,
  anchors: false,
  frame: false,
};

/**
 * The debug view and the hit caption over a frame of `width × height`: pointer movement only
 * stores the point, and `update`, after each drawn frame, tests it against that frame and draws
 * the overlay (axes of the shape under the pointer, else of the root).
 */
function debugLayer(
  panel: HTMLElement,
  parts: ReturnType<typeof frameOf>,
  width: number,
  height: number,
  hasRig: boolean,
) {
  const { canvas, overlay, caption } = parts;
  const ctx = overlay.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
  const toggles = DEBUG_TOGGLES.filter((item) => item.key !== 'bones' || hasRig).map((item) => {
    const control = toggle(item.label, debugView[item.key], (on) => {
      debugView[item.key] = on;
    });
    control.node.title = item.title;
    return control.node;
  });
  section(panel, 'Debug view', ...toggles);
  const tester = new HitTester();
  let pointer: { x: number; y: number } | null = null;
  const move = (event: PointerEvent) => {
    const scale = width / canvas.clientWidth;
    pointer = { x: event.offsetX * scale, y: event.offsetY * scale };
  };
  const leave = () => {
    pointer = null;
    caption.textContent = 'Hover over a shape.';
  };
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerleave', leave);
  const label = (node: Node) =>
    node.id.startsWith('~') ? node.typeName : `${node.typeName} “${node.id}”`;
  return {
    update(shown: Shown) {
      let hovered: Node | null = null;
      if (pointer) {
        const hit = tester.hitTest(
          shown.scene,
          shown.camera,
          { width, height },
          pointer.x,
          pointer.y,
        );
        hovered = hit?.node ?? null;
        const text = !hit
          ? 'Nothing under the pointer.'
          : hit.node === hit.drawable
            ? `Under the pointer: ${label(hit.node)}`
            : `Under the pointer: ${label(hit.drawable)}, part of ${label(hit.node)}`;
        if (caption.textContent !== text) caption.textContent = text;
      }
      const ratio = window.devicePixelRatio || 1;
      const cssWidth = canvas.clientWidth;
      const cssHeight = canvas.clientHeight;
      if (overlay.width !== Math.round(cssWidth * ratio))
        overlay.width = Math.round(cssWidth * ratio);
      if (overlay.height !== Math.round(cssHeight * ratio)) {
        overlay.height = Math.round(cssHeight * ratio);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      if (!debugView.axes && !debugView.sort && !debugView.bones && !debugView.anchors) return;
      ctx.setTransform(ratio, 0, 0, ratio, (cssWidth / 2) * ratio, (cssHeight / 2) * ratio);
      drawOverlay(
        ctx,
        {
          scene: shown.scene,
          camera: shown.camera,
          rig: shown.rig,
          selected: hovered ?? shown.scene.root,
          scale: cssWidth / width,
          view: null,
        },
        debugView,
      );
    },
    dispose() {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
    },
  };
}

const degrees = (radians: number) => `${Math.round((radians * 180) / Math.PI)}°`;

/**
 * Camera controls: a drag on the canvas orbits the camera about where it looks (a shift-drag or
 * the middle button pans), the wheel zooms, the sliders do the same and Reset puts the camera
 * back. A change writes the orbit into the camera at once; `apply` writes it again, for a loop
 * whose pose moves the camera itself (call it after the pose). `rehome` moves the orbit onto a
 * new camera (a document loaded again) and keeps it; Reset then puts the new camera back.
 */
function cameraControls(
  panel: HTMLElement,
  canvas: HTMLCanvasElement,
  target: () => Camera,
  changed: () => void,
) {
  let camera = target();
  let home = orbitFrom(camera);
  let restore = remember(camera);
  let orbit: Orbit | null = null;
  const set = (next: Orbit) => {
    orbit = next;
    yaw.set(next.yaw);
    pitch.set(next.pitch);
    zoom.set(Math.log(next.zoom));
    apply();
    changed();
  };
  const current = () => orbit ?? home;
  const yaw = slider({
    label: 'Yaw',
    min: -Math.PI,
    max: Math.PI,
    step: 0.01,
    value: 0,
    format: degrees,
    onInput: (value) => set({ ...current(), yaw: value }),
  });
  const pitch = slider({
    label: 'Pitch',
    min: -1.55,
    max: 1.55,
    step: 0.01,
    value: 0,
    format: degrees,
    onInput: (value) => set({ ...current(), pitch: value }),
  });
  // On a log scale over the orbit's whole range, so the wheel and the slider agree.
  const zoom = slider({
    label: 'Zoom',
    min: Math.log(ORBIT_MIN_ZOOM),
    max: Math.log(ORBIT_MAX_ZOOM),
    step: 0.01,
    value: Math.log(home.zoom),
    format: (value) => `${Math.exp(value).toFixed(2)}×`,
    onInput: (value) => set({ ...current(), zoom: Math.exp(value) }),
  });
  const reset = () => {
    orbit = null;
    restore();
    yaw.set(0);
    pitch.set(0);
    zoom.set(Math.log(home.zoom));
    changed();
  };
  section(
    panel,
    'Camera',
    yaw.node,
    pitch.node,
    zoom.node,
    element('p', {
      className: 'hint',
      textContent: 'Drag to orbit, shift-drag or middle-drag to pan, wheel to zoom.',
    }),
    element('div', { className: 'buttons' }, button('Reset', reset)),
  );
  let press: { id: number; x: number; y: number; pan: boolean; moved: boolean } | null = null;
  const down = (event: PointerEvent) => {
    if (event.button !== 0 && event.button !== 1) return;
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pan: event.shiftKey || event.button === 1,
      moved: false,
    };
  };
  const move = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.moved && Math.hypot(dx, dy) < CLICK_DISTANCE) return;
    if (!press.moved) canvas.setPointerCapture(event.pointerId);
    press.moved = true;
    press.x = event.clientX;
    press.y = event.clientY;
    set(press.pan ? panOrbit(current(), camera, dx, dy) : turnOrbit(current(), dx, dy));
  };
  const up = (event: PointerEvent) => {
    if (press?.id === event.pointerId) press = null;
  };
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
    set(zoomOrbit(current(), Math.exp(-delta * 0.001)));
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  function apply() {
    if (orbit) applyOrbit(camera, orbit, camera);
  }
  return {
    apply,
    rehome() {
      camera = target();
      home = orbitFrom(camera);
      restore = remember(camera);
      apply();
    },
    dispose() {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
    },
  };
}

/** Puts the camera back where it stands now. */
function remember(camera: Camera): () => void {
  const { x, y, z } = camera.position;
  const { x: qx, y: qy, z: qz, w: qw } = camera.rotation;
  const zoom = camera.zoom;
  return () => {
    camera.position.set(x, y, z);
    camera.rotation.set(qx, qy, qz, qw);
    camera.zoom = zoom;
  };
}

/**
 * The machines' inputs as controls: a switch for a bool, a number field, a button for a trigger.
 * An input that refuses a value says why under them. `sync` shows the values the pointer or the
 * machines set, except in a field being edited.
 */
function inputsSection(panel: HTMLElement, inputs: () => Inputs) {
  const problem = element('p', { className: 'hint problem', role: 'status' });
  const attempt = (name: string, action: () => void) => {
    try {
      action();
      problem.textContent = '';
    } catch (error) {
      problem.textContent = `${name}: ${messageOf(error)}`;
    }
  };
  const fields: { name: string; input: HTMLInputElement }[] = [];
  const rows = inputControls(inputs()).map(({ name, type }) => {
    if (type === 'trigger') {
      return element(
        'div',
        { className: 'row' },
        element('span', {}, name),
        button('Fire', () => attempt(name, () => inputs().fire(name))),
      );
    }
    const input =
      type === 'bool'
        ? element('input', { type: 'checkbox' })
        : element('input', { type: 'number', step: '0.1', className: 'number' });
    input.addEventListener('input', () =>
      attempt(name, () => {
        if (type === 'bool') inputs().set(name, input.checked);
        else if (Number.isFinite(input.valueAsNumber)) inputs().set(name, input.valueAsNumber);
      }),
    );
    fields.push({ name, input });
    return element('label', { className: 'row' }, element('span', {}, name), input);
  });
  if (rows.length > 0) section(panel, 'Inputs', ...rows, problem);
  return () => {
    for (const { name, input } of fields) {
      if (input === document.activeElement) continue;
      const value = inputs().get(name);
      if (typeof value === 'boolean') input.checked = value;
      else if (input.valueAsNumber !== value) input.value = String(Math.round(value * 1000) / 1000);
    }
  };
}

/** A section's line for an error the example recovers from. */
function problemLine(): HTMLParagraphElement {
  return element('p', { className: 'hint problem', role: 'status' });
}

const LOST = 'The WebGL2 context is lost; waiting for it to come back.';

/**
 * A scene the page poses and draws: time runs while animation is on; offscreen, no frames. A lost
 * WebGL2 context is said under the frame until it comes back.
 */
export function mountScene(example: SceneExample, host: Host): () => void {
  return guarded((defer) => {
    const built = example.build();
    const { width, height } = example;
    const parts = frameOf(host.stage, width, height);
    defer(() => parts.figure.remove());
    const draw = createDraw(parts.canvas, host.renderer);
    defer(() => draw.destroy());
    const camera = cameraControls(
      host.panel,
      parts.canvas,
      () => built.camera,
      () => {},
    );
    defer(() => camera.dispose());
    const inputs = built.inputs;
    const sync = inputs ? inputsSection(host.panel, () => inputs) : () => {};
    const debug = debugLayer(host.panel, parts, width, height, built.rig !== null);
    defer(() => debug.dispose());
    let time = 0;
    const subscription = Ticker.shared.add((dt) => {
      try {
        if (host.animate) time += dt;
        built.pose(time);
        camera.apply();
        if (!draw(built.scene, built.camera, example) && draw.lost) {
          parts.caption.textContent = LOST;
          return;
        }
        // The context came back: the hover caption takes the line again.
        if (parts.caption.textContent === LOST) parts.caption.textContent = 'Hover over a shape.';
        debug.update(built);
        sync();
        host.frame();
      } catch (error) {
        subscription.remove();
        host.error(error);
      }
    });
    defer(() => subscription.remove());
    defer(pauseWhenOffscreen(subscription, parts.canvas));
  });
}

/**
 * A mascot played from its document, as a page embeds one: the player draws it and drives its
 * pointer inputs and gaze; the controls set its inputs, palette and shape parameters, orbit its
 * camera and export the frame. Only an error of the player itself (`onError`) stops it; a
 * parameter the document refuses or a failed export is said beside its control.
 */
export function mountPlayer(example: PlayerExample, host: Host): () => void {
  return guarded((defer) => {
    // Read first: a bad document is a `DocumentError` before anything is made.
    const document = readDocument(example.document);
    const { width, height } = document.view;
    const parts = frameOf(host.stage, width, height);
    defer(() => parts.figure.remove());
    let stopped = false;
    const player = new Player(parts.canvas, document, {
      renderer: host.renderer,
      ...example.input,
      autoplay: host.animate,
      onError: (error) => {
        stopped = true;
        host.error(error);
      },
    });
    defer(() => player.destroy());
    const attempt = (action: () => void) => {
      if (stopped) return;
      try {
        action();
      } catch (error) {
        stopped = true;
        player.pause();
        host.error(error);
      }
    };
    const camera = cameraControls(
      host.panel,
      parts.canvas,
      () => player.camera,
      () => {
        if (!player.playing) attempt(() => player.render());
      },
    );
    defer(() => camera.dispose());
    const sync = inputsSection(host.panel, () => player.inputs);

    const swatches = paletteSwatches(player.document);
    if (swatches.length > 1) {
      const buttons = swatches.map(({ name, colors }) => {
        const node = button(
          '',
          () =>
            attempt(() => {
              player.setPalette(name);
              for (const other of buttons) {
                other.setAttribute('aria-pressed', String(other === node));
              }
            }),
          'swatch',
        );
        const dots = colors.map((color) => {
          const dot = element('i');
          dot.style.background = color;
          return dot;
        });
        node.append(element('span', { className: 'dots' }, ...dots), name);
        node.setAttribute('aria-pressed', String(name === player.palette));
        return node;
      });
      section(host.panel, 'Palette', element('div', { className: 'swatches' }, ...buttons));
    }

    // A parameter the document refuses leaves the running mascot as it was (`load` keeps it):
    // the slider goes back and the reason shows under the sliders.
    const params: Record<string, number> = {};
    const refused = problemLine();
    const sliders = paramControls(player.document).map((param) => {
      const control = slider({
        label: param.name,
        min: param.min,
        max: param.max,
        step: param.step,
        value: param.value,
        disabled: param.min === param.max,
        ...(param.description === undefined ? {} : { title: param.description }),
        onInput: (value) => {
          if (stopped) return;
          const next = { ...params, [param.name]: value };
          try {
            player.load(player.document, { params: next });
          } catch (error) {
            control.set(params[param.name] ?? param.value);
            refused.textContent = `${param.name} ${value}: ${messageOf(error)}`;
            return;
          }
          params[param.name] = value;
          refused.textContent = '';
          camera.rehome();
          if (!player.playing) attempt(() => player.render());
        },
      });
      return control.node;
    });
    if (sliders.length > 0) section(host.panel, 'Shape parameters', ...sliders, refused);

    const debug = debugLayer(host.panel, parts, width, height, true);
    defer(() => debug.dispose());

    const exportProblem = problemLine();
    const download = (format: 'png' | 'svg') => {
      exportProblem.textContent = '';
      player
        .exportFrame({ format, pixelRatio: 2 })
        .then((blob) => {
          const link = element('a', {
            href: URL.createObjectURL(blob),
            download: `${example.id}.${format}`,
          });
          link.click();
          // Some browsers drop a download whose URL goes at once.
          setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
        })
        .catch((error: unknown) => {
          exportProblem.textContent = `${format.toUpperCase()}: ${messageOf(error)}`;
        });
    };
    section(
      host.panel,
      'Export frame',
      element(
        'div',
        { className: 'buttons' },
        button('PNG', () => download('png')),
        button('SVG', () => download('svg')),
      ),
      exportProblem,
    );

    // After the player's own frame: follow the animation switch, draw the overlay, show the inputs.
    const subscription = Ticker.shared.add(() => {
      attempt(() => {
        if (host.animate !== player.playing) {
          if (host.animate) player.play();
          else player.pause();
        }
        debug.update({ scene: player.scene, camera: player.camera, rig: player.animator.rig });
        sync();
        host.frame();
      });
    });
    defer(() => subscription.remove());
    defer(pauseWhenOffscreen(subscription, parts.canvas));
  });
}
