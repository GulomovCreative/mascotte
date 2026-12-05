# Mascotte development plan

This document records the goals, architecture and stages of work on the engine. Update it as decisions are made or revised.

## 1. Goal

An engine for animated mascots in a "2D pseudo-3D" style: round flat forms built from simple primitives that rotate in space, react to the user and live on their own (breathe, blink, follow the cursor).

Mascots are created in a future visual editor. The engine plays back what was assembled there. So the center of everything is the **mascot document format**, not an API for building a scene by hand.

The main requirement: one engine must produce **different mascots**. Different in shape (blob, biped, quadruped, bird), in style and in behavior. And without new code for each one.

## 2. Settled decisions

| Decision | What it means |
|---|---|
| Zdog API compatibility is not needed | The core is written from scratch. Ideas and geometry are taken from Zdog, not the code structure |
| WebGL2 is the main backend, Canvas 2D is the fallback | Per-pixel depth gives real, continuous occlusions and intersections in the flat Zdog style. Canvas 2D draws whole shapes one after another, so occlusion in it is discrete; it remains the fallback for devices without WebGL2 and for export to PNG and SVG. Decision revised on 2026-11-04 (#51); Canvas 2D used to be the main backend |
| Mascots are assembled in the editor | The scene, animations and behavior are described as data (JSON). Code is needed only to embed the player in a page |

## 3. Principles

1. **Data over code.** Everything that can be configured in the editor must be saved to the document and loaded back without loss.
2. **Determinism.** The frame state is fully determined by the document, the time and the inputs. The editor needs seeking to any point, and tests need repeatable results. Randomness only through a seeded generator. Springs are the exception: they depend on the frames played, so the editor seeks with them off or replays them from rest (see 5.9).
3. **Zero work at rest.** If nothing has changed, the frame is not recomputed. The animation loop does no allocations.
4. **Rendering is separate from the scene.** The scene produces a display list, and the backend draws it. The core knows nothing about the DOM and runs in Node and in a worker.
5. **Small player.** The player (runtime) is separate from the editor code. Size target: up to 40 KB gzip.

## 4. What we take from Zdog

A copy of the Zdog core lived in `src/core/` as a reference and the ground truth for images, not as a code base. After parity it was removed (#15); what remains are frozen references: frame snapshots of the reference scenes in `reference/snapshots/zdog/` and numbers for unit tests in `packages/*/test/fixtures/zdog/`. They cannot be regenerated and are compared with the new core as is.

We take:
- the style: thick rounded strokes, a point as a sphere, fill together with stroke;
- the path commands `move / line / bezier / arc` and the Bezier approximation of arcs (coefficient 9/16);
- the geometry of composite primitives: hemisphere (dome via an outline along the normal), cylinder, cone (tangents to the base), box;
- back faces: hide or substitute the color.

We do not take:
- re-transforming vertices at every level of the hierarchy;
- rotations through Euler angles only;
- renderers inside shapes and `isCanvas / isSvg` branches;
- rebuilding the flat scene list and recreating SVG elements every frame;
- the option system via `defaults / optionKeys`;
- `Illustration`, which mixes the DOM, resizing, mouse rotation and rendering.

Bugs found in the copy (for reference, the copy is removed): `optionKeys` deduplication in `anchor.js` does not work; `Vector.rotate*` do not return `this`; there is no `destroy()`, so event listeners are never removed.

The NOTICE mention stays: the project contains borrowed geometry and references drawn by Zdog.

## 5. Architecture

### 5.1. Repository structure

A pnpm workspaces monorepo, TypeScript in strict mode, ES modules.

```
packages/
  math/        vectors, matrices, quaternions, color, easing curves
  engine/      scene, primitives, sorting, rendering, animation, rig
  format/      document schema, validation, versions and migrations
  library/     archetypes and the slot-based motion library
  player/      embedding: document loading, loop, input, resize
  theme/       design tokens, fonts and base CSS shared by the apps (docs/DESIGN.md)
apps/
  playground/  examples, debugging, benchmarks
  editor/      editor (separate plan, stage 6)
reference/     reference scenes and frame snapshots
docs/
```

The playground (#49) lists the reference mascots (played by the player from their documents), the Zdog reference scenes, the engine-only scenes and a benchmark, each drawn with WebGL2 or Canvas 2D. Beside the frame, controls generated from what is shown: the camera (orbit, pan, zoom, reset, through the engine's `orbitFrom`/`applyOrbit`), the machines' inputs, the palettes and the shape parameters of a document, and the debug view the editor draws too (`drawOverlay`: axes of the shape under the pointer, draw order at the sort points, bones and slots, decal anchors). A Zdog reference scene can be compared with Zdog: its frame next to the frozen Zdog frame at the same time and camera (0, 0.4, 1.3 or 2.9 s), at the same pixel size, with a picture of the pixels that differ. Zdog itself is gone, so nothing of it runs or is timed.

Tools: Vite for the playground and builds, Vitest for tests, `@napi-rs/canvas` for rendering in Node and frame snapshot tests, Vitest browser mode with Playwright and Chromium on SwiftShader for WebGL snapshots, Biome as linter and formatter, CI on GitHub Actions.

### 5.2. Frame pipeline

```
inputs (time, pointer, parameters)
  → state machine          selects and blends clips
  → clips                  keyframes → property values
  → procedural behaviors   blinking, breathing, noise
  → rig constraints        aim, lookAt, IK, copy, limits
  → secondary motion       springs, wobble
  → world matrices         only for nodes flagged dirty
  → geometry               projecting vertices to the screen
  → depth sorting
  → display list
  → backend (WebGL2 or Canvas 2D)
```

Each step is skipped if its inputs have not changed. The scene keeps a shared change counter `changeVersion`: it grows on any node change (structure, transforms, visibility, opacity, style, shape geometry and parameters, sort mode, layer, `zBias`). If neither it, nor the camera, nor the frame size has changed, WebGL2 does not rebuild or draw the frame, and the previous one stays on the canvas.

Allocations in the frame loop are checked by tests with the V8 heap profiler (in Node and in Chrome). At rest there are none. While animating the benchmark (20 mascots with 300 drawable nodes each) there are a few kilobytes per frame: world matrix recomputation and the browser's own WebGL calls. The frame builder's working buffers are typed arrays with their own counters, frame lists are written by index without resetting their length, and floating-point numbers are not passed through non-inlined calls (V8 would box each one into an object).

The benchmark is the "Many mascots" example in the playground (WebGL2 and Canvas 2D): N mascots (20 by default, up to 100) with the CPU frame time's mean and 95th percentile over the last 120 frames. It shows CPU time: for WebGL2 without the GPU's own work, for Canvas 2D with the rasterization. Measured with the GPU's work on the development machine, a WebGL2 frame of 20 mascots took about 7 ms and a Canvas 2D frame about 36 ms: 60 fps at this load requires WebGL2. It has not yet been checked on the average laptop from the stage criterion.

### 5.3. Math (`packages/math`)

- `Vec2`, `Vec3`, `Mat3x4` (affine matrix), `Quat`.
- Allocation-free operations: writing into an output argument, pools of temporary objects.
- Rotations are stored as quaternions. In the editor and the document they can be given as Euler angles with a chosen axis order.
- The order `'XYZ'` means the matrix `Rx · Ry · Rz`. The Zdog rotation `rotate: {x, y, z}` equals the angles `{x, -y, z}` in this order: Zdog has the opposite sign for rotation around Y.
- Color is stored in sRGB with non-premultiplied alpha and blended in OKLab with premultiplied alpha, like CSS `color-mix`. CSS string parsing: hex, `rgb()`, `hsl()`, `oklab()`, `oklch()` (the legacy comma syntax and the modern space syntax with `none`) and `transparent`. There are no other named colors: the editor writes hex.
- Easing: the standard set (in/out/inOut for quad, cubic, quart, quint, sine, expo, circ, back, elastic, bounce), CSS curves, arbitrary `cubic-bezier`, `steps()` with the same modes as in CSS. In the document a curve is described by `EasingSpec` (a name from `easing.named` or the parameters `cubicBezier` and `steps`), and `easing.resolve` turns the description into a function at load time.

### 5.4. Scene

- `Node` stores the local transform (position, quaternion, scale, pivot), visibility, opacity, sort mode and a stable `id`.
- The world matrix is recomputed lazily through a dirty flag that propagates to the subtree.
- Camera: orthographic by default, with weak perspective as an option. The camera is also a node, so it can orbit the mascot or be attached to the rig. The coordinate system is the same as in Zdog: x right, y down, z toward the viewer; the camera looks along −z. The camera node is the picture plane and the center of rotation; in perspective the eye sits `distance` behind it. Scale is taken from the depth of the shape's reference point so that circles stay circles. Camera space is built only from position and rotation: the scale of the node and its ancestors does not affect the frame, and magnification is set by `zoom`.
- The flat list of drawable elements is cached and rebuilt only when the tree structure changes.
- Explicit lifecycle: `destroy()` releases everything, including subscriptions.

### 5.5. Primitives

Parametric shapes. Their parameters are reactive: change a property, and the geometry is recomputed on the next frame. So any parameter can be animated.

- Basic: path, point, line, ellipse and arc, rectangle, rounded rectangle, polygon.
- Solid: sphere, hemisphere, cylinder, cone, box, capsule (mascot bodies and limbs).
- Geometry is cached in local coordinates and projected with one matrix per vertex. The path is assembled into reused buffers (`move`, `line`, cubic curves; arcs are replaced with curves with 9/16 handles, as in Zdog), so animating parameters creates no objects.
- Changing shape parameters increments `geometryVersion`, changing style increments `appearanceVersion`, movement increments `worldVersion`: render caches use these counters to decide what to recompute.
- `Shape` is one path and one style. The style is stored as a single `style` object (stroke, fill, color, back side) so that materials can later replace color in one place. Numeric primitive parameters are described by a static `params` schema: constructors use it to validate input, and the property registry and the document format use it to learn what can be animated and saved.
- Shapes, surfaces and composite shapes inherit a common base `Styled`: style and numeric parameters from the schema, whose names are checked by the compiler.
- Solid primitives are composite nodes (`Solid`) that own child shapes and pass them style, size and position: a box is six `Rect` faces, a cylinder is two `Ellipse` bases and a side, a cone and a hemisphere are a base and a side part. The parts have `owner` set to the shape itself and `id` set to `<shape id>/<key>` (their own `id`s cannot contain `/`). Only the shape itself will be saved to the document, and hit-testing will return the owner.
- Perspective for all parts of a composite shape is computed from the depth of the shape's own origin (`perspectiveReference`); otherwise the parts drift apart in perspective.
- Parts that cannot be described by a 3D path are screen surfaces (`Surface`): sphere, capsule, hemisphere dome, cylinder side, cone surface. They build an outline (`ScreenPath` in pixels relative to the frame center, plus brush parameters) from the camera every frame without creating objects. The formulas follow Zdog; unlike Zdog, the stroke scales with the node.
- Rendering relies on two kinds of elements: shapes with a 3D path (`Shape`) and screen surfaces (`Surface`). Sorting of composite shape parts among themselves is defined by #11.
- The stroke scales with the node (this mode can be turned off).

### 5.6. Draw order

Average depth over points, as in Zdog, causes flicker on faces. So a node has a sort mode:

| Mode | Behavior |
|---|---|
| `auto` | by centroid depth |
| `group` | the subtree is sorted as a single unit, with its own order inside |
| `attached` | a decal on the parent's surface (eye, mouth, spot): drawn right after the parent, visible only when facing the camera |
| `layer` | a fixed layer above or below everything else (shadow, effects) |

On top of this there is a depth offset `zBias` and stable sorting, so that elements with equal depth do not swap places.

How it works (`DepthSorter`):
- A node's depth is the depth of its sort point in camera space plus `zBias`. For a shape with a path it is the average of the command endpoints, as in Zdog; for a hemisphere and a cone it is the centroid, as in Zdog; for everything else it is the origin.
- A non-drawing node in `auto` mode is transparent: its children are sorted together with their siblings. Sorted as a group are a node in `group` mode, a composite shape (always), and a non-drawing node in `layer` or `attached` mode; the mode of such a node only sets the group's position. A group is drawn as a whole at the depth of its sort point.
- A decal is drawn right after its nearest drawable ancestor or composite shape, and only when facing the camera; a hidden or back-facing decal also hides its own decals. Without an anchor a decal is sorted as a regular node. A layer sets the order within its own list (the scene's or the group's).
- In composite shapes the dome, the cylinder side and the cone surface have `zBias = -Infinity` and are drawn first, as in Zdog; cylinder bases and box faces are sorted by depth.
- The structure is rebuilt only when the tree, modes or layers change. `zBias` and visibility are applied every frame and need no rebuild, so animating them and blinking by hiding create no objects. Lists are re-sorted with insertion sort, since the order barely changes between frames.

**Partial occlusion.** A single depth per shape does not let part of an ear go behind the head while another part stays visible. So a stroke that passes behind a solid occluder and covers it on screen is split into the part behind it (drawn before the occluder) and the part in front of it (drawn after). A stroke that lies entirely on the wrong side in the draw order is moved.
- A sphere (`Sphere` and a path point with a thick stroke, the Zdog-style head) cuts with its front surface: a point is hidden if on screen it is inside the silhouette and deeper than the front surface. This is also exact for shapes that enter the sphere, such as an ear growing out of the head. The seam is found along the stroke axis, so the sphere is inflated by half the stroke width: the visible part starts where the edge of the stroke touches the surface.
- Decals on a sphere (eyes, mouth: nodes in `attached` mode and everything inside them) are not cut by the sphere but clipped to its silhouette: when the head turns, the eye slides smoothly past the edge instead of sticking out beyond it or disappearing abruptly. A regular child lying inside the sphere is hidden by it, so details on the head surface should be made as decals.
- A capsule cuts with a plane perpendicular to the view through the middle of its axis; when the capsule tilts toward the view this is an approximation. A capsule is itself cut by larger occluders; a cut capsule occludes nothing.
- Strokes without fill are cut: paths and capsules. Segments and Bezier curves are cut at the roots of the cutting surface equation. Each stroke is cut by at most one occluder: the first in draw order that it intersects on screen.
- **Spheres in spheres** (#74). A sphere that reaches into a sphere drawn before it (a belly sunk in a body, an eye half in a head) is drawn only outside it, matching WebGL's depth where the spheres overlap (elsewhere the draw order decides, as for any shapes in Canvas 2D). The part inside is a cap bounded by the circle where the spheres meet; from the front it is the region between that circle's front arc and the silhouette, the inside of the whole circle, all but it, or all or nothing; it is clipped out of the sphere's disk (even-odd rule), or the sphere is clipped to the circle's inside, or not drawn when nothing of its front shows. Its outline keeps where WebGL's ring shows: over the other sphere only where that sphere's surface lies deeper than a pixel behind its front. A decal clipped to a sphere takes its anchor's cuts. Only spheres that overlap on screen are paired, swept by their left edges sorted in a typed array (no allocation): on the 6000-shape benchmark the Canvas 2D build takes about 15 ms more than without cuts, with some 10 000 real cuts a frame. The SVG export clips the same way. Pip's belly in Canvas 2D matches its WebGL snapshots from the front, the side and the back, and so does the `engine-sphere-cuts` scene (tests keep them under half a percent of differing pixels; Pip was nearly five from the front before).
- Not done yet: cutting filled shapes (except decals), boxes and cylinders as occluders, clipping decals to the silhouette of non-spherical anchors, a cut cache keyed by `worldVersion` (cuts are currently computed every frame).
- Cutting and decal clipping can be turned off (`partialOcclusion: false`), for example to compare a frame with Zdog.

### 5.7. Rendering

**WebGL2 (main, #51).** A stroke with rounded caps is a tube of capsules along the path, a point and a sphere are drawn as spheres, a fill is a flat polygon in its own plane, and the hemisphere and the cylinder and cone sides are their own surfaces. Spheres, capsules and surfaces are drawn as impostor rectangles: shape and depth are computed per pixel. Edges are antialiased with alpha-to-coverage and MSAA, intersection lines with supersampling (2×2 by default, lower on large canvases). Sort layers (`layer`) are drawn one after another, and depth is tested only within a layer. Decals are drawn in order only over the visible pixels of their opaque anchor (stencil); with a translucent anchor they are drawn as regular translucent shapes. Translucent shapes are drawn after the opaque ones of their layer, in sort order, and each shape is blended into a pixel once. Without a background the frame is transparent, and alpha reflects coverage exactly.

**Canvas 2D (fallback).** Described below: draw order, cuts by occluders.


- The scene produces a **display list**: screen paths, stroke and fill style, opacity, clip.
- Cameras are part of `Scene.nodes` as regular nodes; they are skipped when building the display list.
- `DisplayList` assembles the frame: depth sorting, projection of shape paths (perspective from `perspectiveReference`), surface outlines, back sides (hide or recolor), opacity including ancestors. A point is drawn as a circle from the stroke, as in Zdog. Elements and buffers are reused between frames.
- `CanvasRenderer` draws the list: the frame center is the camera origin, `devicePixelRatio` is set per frame, and context state is switched only when it changes. Canvas commands match Zdog as long as nodes are not scaled (unlike Zdog, the stroke width here is multiplied by the node scale). The reference scenes have no node scale, so they produce the same frame as Zdog: this is checked with snapshots and at several points of the animation. What Zdog does not have (perspective, stroke scaling, surfaces, layers, opacity, decals) is checked with the new core's own snapshots. The frame is always cleared, even when a background is set.
- Canvas 2D backend: handling `devicePixelRatio` and its changes, minimal context state switches, running in `OffscreenCanvas` and a worker.
- Export: SVG and PNG of a still frame, a frame sequence for video.
- The backend interface is designed so that the WebGL backend can be added without changes to the scene.

### 5.8. Materials and shading

Without shading mascots look flat; with shading they gain volume. Shading stays stylized:

- Material: base color, shadow color, highlight color, back face color.
- A global light direction. The face tone is picked from a palette by the normal (toon with 2–3 steps).
- For spheres and capsules: an offset clipped fill for shadow and highlight.
- An outline around the silhouette as a style option.
- A simple shadow under the mascot (blob shadow) as a separate layer.

**Toon shading** (#32):
- **Material.** A shape's style is its material: `color`, `shadowColor`, `highlightColor` and `backfaceColor`. Shadow and highlight are `null` by default, and such a shape is drawn flat, as before; in a document they take palette roles like any color (`"style.shadowColor": { "color": "shade" }`).
- **Light.** The camera's `light` is the direction toward the light in camera space (x right, y down, z toward the viewer), normalized, from the upper left in front by default. It stays with the view, so a mascot that turns shows its shadow side; it is a camera property, saved in the document and animatable.
- **Tones.** A point takes one of three colors by n·l, the cosine between its normal and the light (`render/tone.ts`): the shadow where n·l < 0, the highlight where n·l > 0.9 (a spot about 26° in radius), the base between. Both backends use these thresholds.
- **WebGL** shades spheres, points, capsules and lone strokes (tubes) per pixel, from the exact normal; each step is smoothed over about two pixels. The tones' own alpha is not used: the base color's applies to all three.
- **Canvas 2D** outlines the tones: on a sphere exactly (the terminator is a great circle seen as an ellipse, the highlight a small circle seen as one); on a capsule, and a lone stroke of one segment, as bands along the axis, a band reaching a side drawn as the whole capsule shifted across the axis and clipped to it. Approximations: the tilt of a capsule's axis toward the viewer and light along the axis are ignored, strokes along several segments or curves are not shaded, the highlight on a sphere assumes light in front, and on a translucent shape the tones, drawn in layers, show through each other.
- **Flat faces** (a filled path, box faces, caps) take one tone by their normal, their edge stroke too; a face seen from the back keeps its back color. Spheres, points and strokes are shaded from either side (a back color changes only their base).
- **Light changes** bump the camera's `projectionVersion`, so a renderer redraws even when the camera stands outside the scene; an animated light that passes through zero (keys on opposite sides) keeps its last direction for that frame.
- **Not shaded yet:** the hemisphere dome and the cylinder and cone sides.
- **The reference mascots** have shadow colors from a `shade` role (Gloop, Miso) or their own (Pip's body, belly and wings), and the `engine-toon` scene checks the tones in both backends.

**Outline and blob shadow** (#33):
- **Outline.** A style option: `outline` (a width in scene units like the stroke, 0 by default) and `outlineColor`. It edges the shape's silhouette from just behind it, so it also edges the shape where it lies over others (an eye on a head). Spheres, points, capsules and paths (strokes, filled faces, box faces and caps) have it; hemisphere domes and cylinder and cone sides do not yet.
  - **Canvas 2D** strokes the item's path wider in the outline's color just before the item.
  - **WebGL** draws a ring primitive: the band around the shape's segment (a point for a sphere) on screen. Around a sphere or a capsule it stands a pixel behind the shape's front, around a tube a pixel behind its axis (its segments overlap at the joints), around a face behind the whole band, so the face covers whatever part of it lies inside. A shape drawn after the ring's own (in sort order) covers it, as the draw order does in Canvas 2D (#101): before the frame the opaque shapes and opaque decals are drawn once more as their numbers in sort order, whole pixels, and a ring leaves out the pixels whose shape comes later. So a drop on a body covers the body's outline, and of two overlapping shapes only the later one's outline shows where they overlap. A frame without outlines skips that pass.
  - Differences: Canvas 2D outlines every face of a box, so its inner edges show, WebGL only its silhouette; Canvas 2D strokes the whole band under the shape, so it shows through a translucent shape, and a stroke cut by an occluder gets a round end at the cut.
- **Blob shadow.** `BlobShadow`: a flat ellipse `width` across and `width × squash` high (a third by default), always facing the camera, since seen nearly level a shadow on the ground plane would be a line. It lies in layer −1, below the rest, black at opacity 0.2 unless told otherwise (`BLOB_SHADOW_DEFAULTS`, which the registry reports as its defaults). Of its style only the color is used. A document makes it a sibling of the mascot's root, in a stage node, so it stays on the ground while the mascot hops or turns: the player turns the rig's `root` slot. Hit testing passes through it.
- **The reference mascots** stand on blob shadows; Gloop and Miso have outlines in their `ink` role. The `engine-outline` scene checks outlines and the shadow in both backends.

**Frame export** (#34):
- **SVG.** `SvgRenderer` (in the engine, works without a browser) lets the Canvas 2D renderer draw into a target that writes SVG: every fill and stroke a `<path>`, arcs and ellipses as SVG arcs, a clip a `<clipPath>` with a group. So the SVG is the Canvas 2D frame as vectors, tones, outlines, decal clips and shadows included; drawn on a canvas it matches the Canvas 2D frame (rasterized with @napi-rs/canvas, compared with pixelmatch: no pixel differs on the engine scenes and the reference mascots, a few antialiased arc edges at most with light along the view or from the side).
- **PNG.** `player.exportFrame({ format, pixelRatio })` draws the frame as it stands with the player's own renderer kind on a canvas of the document's frame size times `pixelRatio`, so the PNG is the document's frame as the page draws it (the same renderer and pose, without the margins a canvas of another shape adds); in the browser it matches a direct render of the same pose, with WebGL and Canvas 2D. Every frame is drawn anew, and a lost WebGL context or a buffer the browser cannot make that large is an error, not a blank PNG. PNG needs a browser canvas; SVG does not.
- **A frame sequence.** `player.exportFrames({ duration, fps, format })` plays a copy of the running document from its start (with the player's parameters and palette) at a fixed step and exports each frame, for a video; the page's mascot does not change. Inputs stay at their defaults unless `inputs` changes them at given times (`{ at, input, value }`: a trigger fires, a bool or number is set), for a reaction such as a poke (#97): a change is made between two frames, before the step from the last frame at or before its time, as the page's player makes one; a change at or after the last frame is refused, as no frame can show it, and one on the frame before the last shows only what it changes at once (a transition it starts does not).
- The playground has PNG and SVG buttons beside each mascot.

### 5.9. Animation

**Properties.** Each node type publishes a registry of animatable properties with a type (`number`, `vec3`, `quat`, `color`, `bool`, `enum`), a range and a default value. The editor builds its inspector from the same registry. `propertiesOf(node or class)` lists inherited properties first; `findProperty` looks one up by name (`position`, `style.color`, `width`). Numeric shape parameters come from the schema the node actually uses (its class's `params`) and style fields from `ShapeStyle.params`, with defaults taken from the class (`defaultStyle`, `defaultClosed`). Values are read and written without allocations (vectors and quaternions are read into an `out` object), and writes go through the node's own setters, so they are validated and mark the scene as changed. Structural settings (`sortMode`, `layer`, camera `projection`) are listed but not animatable. Custom node types add theirs with `registerProperties`; a subclass registering an inherited name replaces it in place. Enum values come from `SORT_MODES` and `PROJECTIONS`, and the setters reject unknown values. Per-face settings of a box (`setFace`) are not in the registry yet.

**Clips.** A clip contains a duration, a loop mode and tracks. A track specifies a target (a node or a rig slot), a property and keys `{ time, value, easing }`. The clip value at time `t` is computed by a pure function, so seeking in the editor is exact. A clip is plain data (`Clip`, `Track`, `Key`); loop modes are `once`, `loop` and `pingpong`. The easing of a key applies from it to the next one. Numbers and vectors interpolate linearly, quaternions with slerp, colors in OKLab, booleans and enums step; before the first key and after the last one the end value is held. `bindClip(clip, scene)` resolves nodes and registry properties once, validates the keys (sorted, inside the clip, values that fit the property type) and prepares flat arrays; `apply(t)` writes the values without per-frame allocations other than boxed numbers at polymorphic calls and color strings. Keys must lie in the property range; interpolated numbers are clamped into it and rounded for integer properties, so easings that overshoot never produce invalid values. A node destroyed after binding is skipped. A track targets a node by id or a rig slot (`{ slot: 'head' }`, see 5.10); `bindClip(clip, scene, { rig })` resolves slots through the rig.

**Layers and blending.** Layers are override or additive, and each has a weight and a subtree mask. A crossfade runs between states. Example: the base layer plays idle in a loop, an additive layer adds blinking, a layer masked to the head drives the gaze. `Animator(scene, { rig })` (the rig is optional, see 5.10) holds the layers in blend order (`addLayer({ name, mode, weight, mask })`). Every property its clips animate becomes a channel in a shared flat buffer; its value when such a clip is first played is the rest pose, and it is not updated later. Each frame starts from rest: an override layer moves the pose towards its clips by its weight, an additive layer adds the difference of its clips from their first frame scaled by the weight (rotations compose; booleans, enums and `null` colors are not additive), and a mask (a node id or a rig slot) limits a layer to that node and its descendants (the mask is resolved when it is set and whenever its layer plays a motion; membership is taken from the hierarchy then and when clips add channels, not tracked live, and a destroyed masked node lets the layer affect nothing). `layer.play(clip, { fade })` fades the clip in over what the layer showed before, also in the middle of another fade or of a fading `layer.stop({ fade })`: the layer keeps its clips in order, each one moves the layer output towards itself by its fade progress where it animates a channel and towards the pose below where it does not, and once a clip has fully faded in the older ones are dropped. Booleans and enums switch when the blend factor reaches 0.5. The blended pose is written to the nodes once per frame, so the animator owns those properties, and channels no layer animates at the moment return to rest. `update(dt)` advances the layers; `evaluate()` writes the pose for the current layer times, so outside fades setting `layer.time` and evaluating gives the same frame as playback.

**Procedural behaviors** (configured in the editor, without code):
- blinking at random intervals;
- breathing (periodic scaling and offset);
- wobble noise;
- following the pointer (an `aim` or `lookAt` constraint, 5.10).

A behavior is data: it moves one property of one node between two values, `from` (the neutral one) and `to`, by a curve of time. `oscillate` goes there and back once per `period` (with a `phase`); `blink` goes to `to` and back for `duration` seconds at random moments from `minInterval` to `maxInterval` apart; `noise` wanders smoothly between the values around their middle (gradient noise that passes the middle `frequency` times a second and turns about 1.5 times as often). Values mix like clip keys, so booleans switch half way and a blink can swap an open eye for a closed one. Randomness comes from a 32-bit `seed` through `random.hash` and `random.noise` in `@mascotte/math`, which are pure functions, so a behavior's value depends only on time and seeking is exact. Behaviors play on animation layers in sets (`{ behaviors: [...] }`) exactly like clips: with weights, masks, fades and the additive mode, whose reference is the value at time 0 (the neutral one unless an `oscillate` has a phase). Two behaviors of one set on the same property do not combine; the later one wins. Following the pointer is an `aim` constraint (5.10) on the animator whose point the page sets. The first example mascot (`animatedMascot` in `@mascotte/reference`, among the playground's engine scenes) waves with a clip, breathes and sways with an additive behavior layer and blinks on a layer masked to the head; another additive layer tilts its head now and then with a `blink` on its rotation.

**Secondary motion.** Springs on nodes make ears, tails and antennae sway and give overshoot when motion stops. `animator.addSpring({ target, tip, frequency, damping, maxAngle })` hangs a spring on a node (one per node; defaults 2 oscillations per second, damping 0.3, no angle limit): a particle in world space is pulled to where the pose after the layers and constraints puts the node's `tip` point, and the node is turned about its pivot (in its parent's space, by `quat.rotationTo`) so that the tip points at the particle, at most `maxAngle` away from the pose. So the tip lags behind any motion of the node or its ancestors and swings past the pose when the motion stops; `frequency` is in oscillations per second and `damping` is a ratio (0 swings forever, 1 settles without overshoot). Springs keep state, so they run at a fixed step (`SPRING_STEP`, 1/120 s) after the layers and constraints in `update(dt)`, parents before children (ordered by the current hierarchy every frame; a spring whose node was destroyed moves to the node that replaced it under the same id): the pulling point moves linearly across a frame and the shown particle is moved on by its velocity for the time not yet simulated, so the motion hardly depends on the frame rate, and from rest the same `dt` steps over the same poses give the same motion. A frame longer than `SPRING_MAX_DT` settles them at the pose. The animator owns the rotation of a spring's node, so the turn does not build up. `evaluate()` shows springs in their current state; for seeking in the editor they can be disabled (`springsEnabled = false`, the plain pose) or re-simulated from the start (`resetSprings()` and the same `update` steps). `animatedMascot`'s ears swing on springs when it tilts its head.

**Ticker.** One shared loop per page (`Ticker.shared`): subscriptions receive `dt` in seconds and their own time, large jumps are capped (`maxDelta`, 0.1 s by default), and after a pause the paused time does not go into `dt`. Pauses are set by reasons so that sources do not interfere with each other: the ticker has `'hidden'` (tab hidden) and `'reduced-motion'` (`prefers-reduced-motion`), a subscription has `'offscreen'` (its canvas is outside the viewport, `IntersectionObserver`). While there are no active subscriptions or the ticker is paused, no frames are requested. The core knows nothing about the DOM: frames are requested by a pluggable scheduler (`requestAnimationFrame` by default), and `@mascotte/player` connects it to the page (`bindTickerToPage`, `pauseWhenOffscreen`).

### 5.10. Rig

- Bones are regular nodes marked as bones (`node.bone`, a structural registry property that is not animatable). `Rig(root, slots)` lists the bones of its subtree depth-first (`rig.bones`).
- **Slots** are named rig points (`head`, `eye.L`, `eye.R`, `mouth`, `arm.L`, …): words of letters, digits and `_` joined by dots, bound to node ids (`rig.setSlot`, `rig.removeSlot`). A slot resolves only to a node of the rig's subtree. Animations and behaviors refer to slots, not to specific nodes: wherever a node is targeted (clip tracks, behaviors, layer masks, constraints, springs) a target is a node id or `{ slot }`, and the animator resolves slots through its rig (`new Animator(scene, { rig })`). Slots are resolved at the moments ids are looked up, and only while the rig's root is in the animator's scene: when a motion is played (it is compiled then), a mask is set or its layer plays a motion, or a spring or a constraint is added. So after the rig's slots change (`rig.version`), a layer's motion and its mask move to the new nodes together on the next `play` (the previously bound nodes return to rest), and a target that no longer resolves fails that `play` with an error naming the target and the reason, leaving the layer as it was. A spring or a working constraint stays on its node when its slot is rebound; when its node is destroyed (or a constraint's nodes no longer hold together) it looks for the node its target resolves to after each change of the tree or the slots, and does nothing until it finds one. `rig.slots` is a copy: slots change only through the rig, so its version is always right. Error messages tell a missing slot (listing the known ones), an id with no node, a node outside the rig and a root outside the scene apart. `animatedMascot` marks its skeleton as bones and addresses only slots.
- Constraints: `lookAt` and `aim` with angle limits, two-bone IK, copy transform, rotation limits. A constraint is made from data (`{ kind, target, … }`, the plain data the document will save; targets by id or slot; a missing option and `null` mean the default; unknown options and values of the wrong type are rejected with an error naming the constraint) by `animator.addConstraint(spec)`, which resolves its nodes and returns a runtime object (`kind` tells the kinds apart). `weight` (0 the pose, 1 the constraint), `enabled` and, where they apply, `point` and `maxAngle` change at run time and stay out of the spec: `toSpec()` gives the spec the constraint was made from, and an edited spec takes effect with `animator.replaceConstraint(old, spec)`, at the same place in the order.
  - `aim` turns a node by the smallest rotation that points its `axis` (z by default) at a goal, keeping the roll of the pose; `lookAt` points the axis and keeps an `up` axis as close to `worldUp` as it can, so the node does not roll. Both turn at most `maxAngle` from the rotation the node has when they run, and `weight` is the fraction of that turn.
  - `twoBoneIK` bends `target` → `mid` so that the point `tip` of `mid` reaches the goal; the distance to the goal is kept within what the bones span (from the difference of their lengths to their sum). It bends towards a `pole` node or, without one, the way the joint sticks out of the line from the root to the tip in the pose (a straight limb bends in the plane of the limb and the goal); the bones keep their lengths and the twist of the pose. The chain is solved in the space of the target's parent, so any scale above the chain is fine.
  - `copyTransform` copies the local position, rotation and scale of another node (each can be turned off); `limitRotation` keeps the local rotation, as Euler angles in an order, within per-axis ranges (the middle axis of the order spans [−π/2, π/2]). Both Euler forms of a rotation are clamped and the result nearer the pose is kept, and an angle out of its range goes to the nearer bound around the circle, so poses do not jump near ±π/2 or ±π.
  - A goal is a node (`at`, its pivot) or a world point (`point`, in the spec or set later, e.g. from the pointer), not both, and neither the target nor under it (it would turn with it); without one the constraint leaves the pose alone. `Camera.unproject` turns a frame point and a depth into a world point, for following the pointer.
  - Constraints run every frame after the layers and before springs and keep no state, so seeking stays exact; they use shared scratch vectors, and writing their properties only boxes a few numbers, which the allocation test bounds. The animator owns the properties they write, so they start from the pose every frame. While one of a constraint's nodes is destroyed or out of the scene, or its nodes no longer hold together (a chain's second bone has left the first one's subtree, a goal or pole node has moved under the target), it does nothing and says why in `problem`; after the tree or the rig's slots change it resolves its targets again and moves to the nodes they name now, like a spring.
- The constraint evaluation order is set explicitly (`addConstraint(spec, index)`, `moveConstraint`, the list `animator.constraints`): a later constraint sees what earlier ones did. The document will save constraints as that ordered list. `animatedMascot`'s head can follow the pointer with an `aim` that eases in and out (a page sets its point).

### 5.11. Interactivity

- Hit-testing (`HitTester`): which shape is visible at a point of the frame. Shapes are broken down into the same primitives as for WebGL2, and at the point the intersection of the view ray with each one is computed; the visibility rules are the same as when drawing (layers, the nearest shape, decals on a visible anchor). The result is the drawable node and the composite shape it belongs to. The check works per pixel rather than by display list order: in WebGL2 occlusion is decided by per-pixel depth, and the check repeats that so that a hit matches the picture.
- Pointer events (hover, press, drag) become state machine inputs. The engine knows nothing about the DOM: a page forwards pointer events in frame units (`PointerHandler`: `down`, `move`, `up`, `leave`), and `bindPointer(canvas, frame, ...handlers)` in `@mascotte/player` does it for a canvas: only the main button presses, one pointer at a time (a second finger is ignored while a press is held), a press captures the pointer, so a drag goes on outside the canvas, losing the capture ends it like a leave, and `touch-action: none` keeps a touch drag from scrolling the page. `new PointerInputs(animator, { camera, viewport, target, hover, press, drag, click })` hit-tests the frame and drives the inputs it names (each optional, at least one; declared on `animator.inputs` at once, all or none): `hover` (a bool: the pointer is over the target, a node or rig slot whose subtree counts, any shape by default; it must resolve when the object is made), `press` (a bool: a press that started on the target is held), `drag` (a bool: that press moved more than `CLICK_DISTANCE`) and `click` (a trigger: it was released on the target without dragging). Hover and press are separate: a press stays held when the pointer moves off the target. A press and a release are tested at once; hover is tested in `update()`, once per frame before `animator.update`, so a shape that moves away from a still pointer stops being hovered.
- Mouse rotation (like `dragRotate` in Zdog) is one of the standard behaviors rather than part of the core: `new DragRotate(node, { speed, maxPitch, settle })` is another pointer handler. A drag anywhere over the frame turns the node about its parent's y axis (yaw) and x axis (pitch, within `maxPitch`, at most π) on top of the rotation it had when the behavior was made, so the side facing the viewer moves with the pointer; with `settle` it turns back to rest after the drag (`update(dt)`), the short way round, however many turns the drag made. The node's rotation must not be animated (the mascot's root, or a node above it). `animatedMascot` smiles wider with its `mood` input and hops and gasps on a `poke`; in the playground both are set from its input controls.

### 5.12. State machine

- **Inputs:** `bool`, `number`, `trigger`. They are set by pointer events or by page code (`animator.inputs.set('happy', true)`; the player will forward its own `setInput`). An animator has one set of inputs (`animator.inputs`: `define`, `set`, `fire`, `get`) that all its machines and blends read, so one input drives the body and the face at once. Each machine declares every input its conditions and blends read, so its spec stands on its own; declaring an existing input with the same type keeps its current value, and another type or another explicit starting value is an error. A trigger is fired, not set: it holds for the next `update` only, so every machine sees it in that frame, and it is cleared afterwards whether a transition used it or not.
- **States:** a motion (a clip or a behavior set), a blend of motions by a number input (blend 1D), or nothing (the layer stops). A blend (`{ input, blend: [{ at, motion }] }`, with points in increasing order of `at` and no nesting) is a kind of motion, so any layer can play one: between two points the neighbors mix linearly (like crossfades: slerp, OKLab, stepped values half way), outside the points the end motion holds, all motions play at the layer time with their own loop modes, and a motion that does not animate a channel the blend animates gives it its rest value, so the blend changes continuously as the input moves.
- **Transitions:** from a state or from any state (`'*'`) to another, when all their conditions on inputs hold (a trigger fired; a bool `==` or `!=` a value; a number compared with `== != < <= > >=`), fading the new motion in over `duration` seconds. `exitTime` waits until the time in the leaving state (the layer's time, so seeking the layer moves it) reaches that many clip durations: a clip played once can leave at that point or any time after; a looping one only in the update that passes the point again in some cycle (a ping-pong one every two durations), and the new state starts as far into its motion as the time went past the point in that update. A transition needs a condition or an exit time, and a transition into its own state a trigger or an exit time (otherwise it would restart the state every update). Transitions from any state are checked first and never fire into the current state; at most one transition fires per update. A trigger that no transition of the current state uses, or whose transition waits for an exit time, is lost.
- Several machines can run in parallel on different layers (body, face), one per layer. A machine is made from data (`{ name, layer, inputs, states, initial, transitions }`, the plain data the document will save; unknown options and values of the wrong type are rejected with an error naming the machine and the part, and a failed add declares no inputs) by `animator.addStateMachine(spec)`, which declares its inputs, compiles the motions of all its states (so a target that does not resolve fails there) and enters the initial state at once. The machine owns its layer: other code should not play motions on it. When a transition's motion can no longer be played (its targets no longer resolve after the tree or the slots changed), the machine enters the state with the layer stopped and says why in `problem`, instead of throwing from `update`. Machines step in `update` after the layers advance and before constraints and springs. They keep state, so they are not seekable, like springs: `reset()` starts one again, and `setState(name, { fade })` jumps to a state whatever the conditions; both throw after `removeStateMachine`. `toSpec()` gives a copy of the spec it was made from, taken when it was made.
- `animatedMascot` has two machines: the body waves and hops on a `poke`, going back to waving once the hop has landed (an exit time); the face (a machine on the layer `mood`, masked to the head) smiles wider with `mood` (a blend; the playground sets it from the input controls) and gasps on the same `poke`.
- The showcase mascot Pip (`pip` in `@mascotte/reference`, the playground's first example; `animatedMascot` stays in the playground and in the rig, gaze and seeking tests) is a round chick rigged with bird slots (`body`, `head`, `eye.L`, `eyes.happy`, `beak.lower`, `wing.L`, `crest.M`, …). Its emotions are one machine on the layer `emotion`: calm, happy while `hover` holds (wings flap, eyes turn to arcs, beak open) and, on a `poke` from any state, surprised for a moment (crest up, round eyes), then happy or calm by the hover. Every emotion sets the same slots and properties, so a transition fades each of them from one emotion to the next. Additive layers breathe and sway, tilt its head now and then and chirp (the beak opens), a layer masked to the head blinks, its head turns to the pointer with an `aim`, and its three crest feathers swing on springs.

## 6. How different mascots are made

This is the main requirement, and the architecture is built around it.

1. **Archetypes.** Standard slot sets: "blob", "biped", "quadruped", "bird", "object with a face". A mascot declares an archetype and binds its own nodes to the slots.
2. **A library of animations and behaviors by slot.** A "wave a hand" clip or a "look at the cursor" constraint is written for the archetype's slots. So it fits any mascot of that archetype without changes. Differences in proportions are handled by normalizing by bone lengths.
3. **Part prefabs.** Eye (white, pupil, eyelid, highlight), mouth (a set of shapes for emotions), ear, paw. They can be inserted into any mascot with overridden parameters.
4. **Shape parameters.** A mascot publishes parameters (head roundness, ear length, eye size) that drive the geometry. One document yields a whole family of variations.
5. **Skins and palettes.** The palette is stored separately from the shape and changes on the fly: color themes, light and dark mode, branding.
6. **Emotions as data.** An emotion is a named set of poses and face parameters that the state machine blends with the current animation.

**Archetypes and the motion library** live in `@mascotte/library`; the package holds data only.
- **Archetypes.** `ARCHETYPES` holds five of them: `blob`, `biped`, `quadruped`, `bird` and `face`. Each lists:
  - the slots every mascot of that kind binds; `root` (at the feet), `body`, `eyes` and `lids` are common to all;
  - the slots it may bind;
  - two slots whose distance at rest is the mascot's size.
- **Motions.** `MOTIONS` holds motions written for slots:
  - shared, on the slots every archetype binds: `breathe`, `blink`, `hop`, `bob`;
  - on `head`, which every archetype but `blob` and `face` binds (those may): `sway`, `tilt`;
  - for one archetype: `wave` (biped), `flap` and `chirp` (bird), `wag` (quadruped).
- **Layers.** Each motion is written for an additive or an override layer. Validation and building refuse it on the other kind, where it would fail silently: a blink does nothing on an additive layer, and a hop on an override layer moves the root to the origin.
- **Sizes.** Positions in library motions are written in sizes of the mascot. A document that uses one declares its `archetype`, and the motion's positions are multiplied by the size when it is set up (`scaleMotion`). The size is measured at rest, in the space of the root's parent, where the offsets move the root. So a hop is a fifth of the size high for a small mascot and for a big one.
- **In a document.** It refers to a library motion as `{ "library": "hop" }`, in `motions` or anywhere a motion goes. Validation checks:
  - the archetype is known, and the rig binds its slots;
  - every library motion's slots are bound, and it plays on its kind of layer;
  - a motion that moves positions has an archetype to measure the size by.
- **The reference mascots**, one per archetype of three, all from documents and sharing library motions (`@mascotte/reference`):
  - **Pip** is a `bird`. Its tree is built in code and written as a document (`pipDocument`); its emotions are its own clips, its `blink` and `chirp` the library's (the blink with the library's seed).
  - **Gloop** is a `blob`, a slime written as JSON by hand (`gloopDocument`): the library's `eye` and `mouth` prefabs, an `eyeSize` parameter, `mint` and `berry` palettes; it breathes, bobs, blinks and hops on a `poke`.
  - **Miso** is a `quadruped`, a cat written as JSON by hand (`misoDocument`): its own `catEar` prefab with an `earLength` parameter, the library's `eye`, `mouth` and `paw`, `ginger` and `smoke` palettes; it breathes, sways, tilts its head, wags, blinks, hops on a `poke` and has a `gaze`.
  - A test reads all three, checks their archetypes differ and that they share the library's `blink`, and plays each: it blinks, answers a poke (a hop, or Pip's startle) and switches its palettes; Gloop's eyes and Miso's ears follow their parameters.
- **Still missing.** The library does not cover constraints and springs yet; they are short and already written for slots in documents.

**Shape parameters and prefabs** (`@mascotte/format`, with the standard prefabs in `@mascotte/library`):
- **Parameters.** A document declares numeric parameters (`params: { earLength: { default: 12, min: 6, max: 24 } }`).
  - Any value in the tree can be computed from one: `{ "param": "earLength", "times": 0.5, "plus": 2 }`.
  - For a vector, `times` and `plus` are vectors, and `plus` may itself be a reference, so a vector can depend on several parameters.
  - A reference is always a whole value, never one coordinate inside `{x, y, z}`, and validation refuses one there. `{x, y, z}` objects built alike share a V8 hidden class; one holding something other than a number in a coordinate generalizes that class, and every store into those vectors in the engine then allocates (the allocation tests caught this).
  - Building overrides the parameters (`buildDocument(document, { params })`, the player's `params` option and `load(document, { params })`), so one document yields a family of mascots.
- **Prefabs.** A prefab is a subtree with its own parameters.
  - A node `{ prefab, id, params, props, children }` becomes that subtree. Its root gets the instance's `id` and `name`, with the instance's `props` over its own; the other ids are prefixed with the instance id (`eye-left` + `pupil` gives `eye-left-pupil`); the instance's children come before the prefab's.
  - The library has `eye` (white, pupil, highlight), `mouth` (a curve with a width and a depth), `ear` and `paw`. A document may add its own under `prefabs` (checked once, used or not); one with a library name replaces it.
  - A prefab cannot hold prefabs yet.
- **Validation and reading.** Validation checks the tree as it will be built, with the parameters set and the prefabs in place, and reports parameter, range and reference problems with paths. `readDocument` keeps the document as written, so the editor (stage 6) can save prefabs and references rather than their expansion; `writeNode` writes a built, expanded tree.

**Palettes** (`@mascotte/format`, the player):
- **In a document.** It declares `palettes`: CSS colors by role (`body`, `belly`, `trim`). The first palette is the base and holds every role; palette names cannot be numbers, which JavaScript would move first. The others (`dark`, a brand) may name only some roles; the rest come from the base.
- **References.** A color in the tree refers to a role as `{ "color": "body" }`: a node's color property, or a box face's color. Validation checks that the role exists and that the reference stands where a color goes.
- **Switching.** Building takes the palette to start with (`buildDocument(document, { palette })`). The built mascot recolors itself on the fly (`palette(name)`) without rebuilding, so the animation goes on.
- **The player.** It has a `palette` option, `setPalette(name)` and `palette` (the running one). `load` keeps the palette where the new document has it and falls back to its first where it does not; a palette given to `load` must exist.
- **Light and dark, skins.** A theme or a brand skin is a palette; a page switches light and dark by `prefers-color-scheme` with `setPalette`.
- **Animated colors.** An animator writes the rest values of the properties its clips animate every frame, so a recolor also takes the new color as the rest value (`Animator.refreshRest`; the player passes its animator to `palette(name, animator)`). While a clip plays a color, the clip's value wins.

Requirement check: by the end of stage 4 at least three mascots of different archetypes must work. All three are assembled only from documents and use the shared animation library.

## 7. Document format

- JSON with an explicit schema version and migrations between versions.
- Schema validation with clear error messages (done as a validator driven by the engine's property registry rather than a JSON Schema file).
- Contents: metadata, palettes, a node tree with stable `id`s, rig and slots, prefabs, parameters, clips, behaviors, state machines, inputs.
- Assets are embedded in the document or linked.
- The player and the editor read the format the same way. The editor stores nothing that cannot be reproduced in the player.

**The format package** (`@mascotte/format`) implements it:

- **The document** (`MascotDocument`) has these fields:
  - `format: "mascotte"`, `version` and `meta { name, description }`;
  - `view { width, height, background }` (the frame) and `camera { props }`;
  - the node tree `root`, and `rig { slots }` (slot → node id);
  - named `motions`, which layers, states and blend points refer to by name or hold inline;
  - `layers` in blend order, each with the motion it plays;
  - `machines`, the state machine specs, with their inputs;
  - `constraints` in evaluation order, a `name` marking the ones the page drives (a gaze);
  - `springs`.

  The animation entries are the engine's own plain-data specs. Prefabs, parameters, palettes and archetypes come with their own issues (#28–#30).
- **A node** is `{ type, id, name, props, path, faces, children }`:
  - `type` is one of the engine's node types (`Node`, the flat shapes, `Sphere`, `Capsule`, the solids).
  - `props` holds properties by their registry name (`position`, `rotation` as a quaternion, `style.color`, `diameter`). A property left out keeps its default.
  - `path` belongs to a `PathShape`, and `faces` to a `Box`.
  - Parts that a solid makes itself are not stored.
- **Writing.** `writeNode(node)` writes a subtree, keeping only the properties that differ from their defaults. `writeProps` does the same for a camera.
  - It refuses what a document could not read back: NaN and ±Infinity (JSON has neither), colors the reader cannot parse, rotations that are not unit quaternions, and nodes added under a solid's own parts.
- **Reading.** `readDocument(json)` parses the JSON, migrates it and validates it. If anything is wrong it throws a `DocumentError` that lists every issue as `{ path, message }`, for example `root.children[2].props.diameter: expected a number at least 0, got -1.`
  - Validation checks node properties against the property registry: types, ranges, integers, enum values, CSS colors and unit quaternions.
  - Unknown fields are reported on the document, nodes, path commands, faces and layers.
  - It checks references: duplicate ids, slots bound to missing ids, missing motions, blends nested in blends (the engine refuses them, so no chain of names can nest deeply or loop) and machines on missing layers.
  - It refuses a tree nested deeper than `MAX_DEPTH` (64) levels, and `writeNode` refuses to write one. Lookups by name ignore the object prototype.
- **Building.** `buildDocument` validates a document and turns it into engine objects. `animateDocument` sets up the animation on an animator. It declares every machine's inputs first, so a layer's or a state's blend can read any of them.
  - The engine itself checks the clips, behaviors, machines, constraints and springs.
  - Its errors come back as a `DocumentError` at the path of the entry, for example `layers[0].play: …`.
- **Migrations.**
  - A document carries the version it was written in. Migrations work on a copy, and a failing one is reported with the versions it was upgrading between.
  - `MIGRATIONS[i]` upgrades version `i + 1` to `i + 2`, and the current version (`VERSION`) is one past the last migration.
  - A document written by a newer version is refused.
- **Pip** is defined as document data: `pipDocument()` in `@mascotte/reference` writes its tree and adds its animation. A test reads the JSON back and checks that it gives the same frames as Pip built in code.

**The player** (`Player` in `@mascotte/player`) plays a document on a canvas: `new Player(canvas, json, options)`.
- It reads and builds the document, then draws with WebGL2. With `renderer: 'auto'`, the default, it falls back to Canvas 2D where WebGL2 cannot start; `player.renderer` tells which one it took.
- **Fitting.** The document's frame (`view`) is fitted into the canvas's CSS size, whole and centered, at the device pixel ratio. The canvas is checked every frame it plays, so a resize or a move to another screen needs no observer; a paused player picks a new size up on `render()`.
- **Loop.** It runs on a ticker (`Ticker.shared` by default) and pauses while the canvas is off screen. `pause()` and `play()` stop and resume time. An error in a frame or a pointer event pauses the player and goes to `onError`; `play()` starts it again.
- **Inputs.** `player.inputs` is the inputs API of the document's machines: `inputs.set('happy', true)`, `inputs.fire('poke')`. `machines` and the named `constraints` are exposed as well.
- **Camera.** `player.camera` is the running document's camera. A page may move it (orbit, zoom): a playing player shows it on its next frame, a paused one after `render()`; `load` replaces it with the new document's camera.
- **Pointer**, all options and off by default:
  - `pointer` names the hover, press, drag and click inputs over the mascot (or over a `target` node); each must be an input the document's machines read;
  - `gaze` names an `aim` or `lookAt` constraint aimed at a point, which follows the pointer, easing in and out;
  - `turn`: a drag anywhere on the canvas turns the mascot's root (`DragRotate`).

  A click while paused does not fire.
- **Hot swap.** `load(json)` swaps the document in place: the canvas, renderer, loop and pointer stay, and so does whether it plays. A bad document, one that does not fit the options, or one that fails to draw throws, and the running one stays with its parameters, palette and inputs; if it cannot be drawn again either, the player pauses and reports that through `onError`. `inputs`, `machines` and `constraints` belong to the running document, so the page reads them again after a swap.
- **Cleanup.** `destroy()` removes its loop subscription, unbinds the pointer and frees the renderer; the canvas stays the page's. A constructor that fails leaves nothing bound.
- The playground shows the three reference mascots through the player, from their JSON documents, with controls for their inputs, palettes and shape parameters.

## 8. Editor requirements for the engine

So that the editor does not need hacks, the engine provides:

- introspection: node types, their properties and ranges (the property registry: `propertiesOf`, `findProperty`) — done;
- seeking and stepping through clips (`layer.time`, `Animator.evaluate`; fades, springs and machine states are not seekable) — done;
- hit-testing (`HitTester`) and world matrices for gizmos — done; node bounds — to do, when the editor frames the selection (the gizmos work without them);
- data for a debug view: axes, pivots, bones, sort order and sort points, decal anchors — done (the editor's overlay uses `DepthSorter`, `Node.getSortPoint`, `decalAnchor` and `Rig.bones`);
- hot swapping of the document without recreating the player (`Player.load`) — done;
- a map from built nodes to the document paths they came from — done in the editor (the format keeps the tree's order; `expandDocument` is exported for the ids prefab instances make).

Changes through commands, so that undo and redo work, are the editor's own (EDITOR.md, section 3.1): the engine and the format stay plain data and objects.

## 9. Stages

Each stage ends in a working state: tests pass, the playground shows the result.

### How to track progress

- Each stage corresponds to a milestone on GitHub, and each item to an issue in that milestone.
- The PR that completes an item has `Closes #N` in its description and ticks the checkbox `[x]` here in the same PR.
- An item is done when its PR is merged into `main`. A stage is done when all its items are done and its "Done when" criterion is met.
- Stage status: **not started**, **in progress**, **done**. It is changed in the same PR that starts or finishes the stage.
- New tasks are first filed as issues in the right milestone, then added to the list below.
- Changes to the decisions in section 2 are recorded as a document in `docs/decisions/`.
- All repository text (code comments, tests, messages, docs, issues, PRs) is written in English.

### Stage 0. Scaffolding

Status: **done** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/1)

- [x] Monorepo: pnpm workspaces, TypeScript strict ([#1](https://github.com/GulomovCreative/mascotte/issues/1))
- [x] Linter, formatter and CI ([#2](https://github.com/GulomovCreative/mascotte/issues/2))
- [x] Playground on Vite ([#3](https://github.com/GulomovCreative/mascotte/issues/3))
- [x] Frame snapshot tests and reference scenes ([#4](https://github.com/GulomovCreative/mascotte/issues/4))

**Done when** CI builds the project and checks frame snapshots.

### Stage 1. Rendering core

Status: **done**, except the 60 fps check on an average laptop · [milestone](https://github.com/GulomovCreative/mascotte/milestone/2)

- [x] math: Vec2, Vec3, Mat3x4, Quat ([#5](https://github.com/GulomovCreative/mascotte/issues/5))
- [x] math: color and easing functions ([#6](https://github.com/GulomovCreative/mascotte/issues/6))
- [x] Scene: Node, lazy world matrices, destroy ([#7](https://github.com/GulomovCreative/mascotte/issues/7))
- [x] Camera: orthographic and weak perspective ([#8](https://github.com/GulomovCreative/mascotte/issues/8))
- [x] Path and basic primitives ([#9](https://github.com/GulomovCreative/mascotte/issues/9))
- [x] Solid primitives ([#10](https://github.com/GulomovCreative/mascotte/issues/10))
- [x] Depth sort modes ([#11](https://github.com/GulomovCreative/mascotte/issues/11))
- [x] Partial occlusion: cutting shapes by occluder depth ([#41](https://github.com/GulomovCreative/mascotte/issues/41))
- [x] Display list and Canvas 2D backend ([#12](https://github.com/GulomovCreative/mascotte/issues/12))
- [x] WebGL2 backend with per-pixel depth ([#51](https://github.com/GulomovCreative/mascotte/issues/51))
- [x] WebGL frame snapshots in tests ([#53](https://github.com/GulomovCreative/mascotte/issues/53))
- [x] Hit-testing ([#13](https://github.com/GulomovCreative/mascotte/issues/13))
- [x] Benchmark and allocation checks ([#14](https://github.com/GulomovCreative/mascotte/issues/14))
- [x] Remove the Zdog copy from src/core ([#15](https://github.com/GulomovCreative/mascotte/issues/15))

**Done when** the reference scenes visually match Zdog, there are no allocations at rest, and the benchmark runs 20 mascots with 300 primitives each at 60 fps on an average laptop.

### Stage 2. Animation

Status: **done** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/3)

- [x] Ticker ([#16](https://github.com/GulomovCreative/mascotte/issues/16))
- [x] Animatable property registry ([#17](https://github.com/GulomovCreative/mascotte/issues/17))
- [x] Clips, tracks and keys ([#18](https://github.com/GulomovCreative/mascotte/issues/18))
- [x] Layers, masks, weights and transitions ([#19](https://github.com/GulomovCreative/mascotte/issues/19))
- [x] Procedural behaviors ([#20](https://github.com/GulomovCreative/mascotte/issues/20))
- [x] Springs and secondary motion ([#21](https://github.com/GulomovCreative/mascotte/issues/21))

**Done when** the example mascot breathes, blinks and waves, and seeking a clip gives the same frame as playback.

### Stage 3. Rig and interactivity

Status: **done** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/4)

- [x] Bones and rig slots ([#22](https://github.com/GulomovCreative/mascotte/issues/22))
- [x] Rig constraints ([#23](https://github.com/GulomovCreative/mascotte/issues/23))
- [x] State machine and inputs ([#24](https://github.com/GulomovCreative/mascotte/issues/24))
- [x] Pointer events and mouse rotation ([#25](https://github.com/GulomovCreative/mascotte/issues/25))
- [x] Showcase mascot Pip ([#69](https://github.com/GulomovCreative/mascotte/issues/69))

**Done when** the mascot follows the cursor, reacts to hover and click, and switches emotions.

### Stage 4. Format and player

Status: **done** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/5)

- [x] Document schema, validation, versions and migrations ([#26](https://github.com/GulomovCreative/mascotte/issues/26))
- [x] Player package ([#27](https://github.com/GulomovCreative/mascotte/issues/27))
- [x] Archetypes and slot-based animation library ([#28](https://github.com/GulomovCreative/mascotte/issues/28))
- [x] Part prefabs and shape parameters ([#29](https://github.com/GulomovCreative/mascotte/issues/29))
- [x] Palettes and skins ([#30](https://github.com/GulomovCreative/mascotte/issues/30))
- [x] Three reference mascots ([#31](https://github.com/GulomovCreative/mascotte/issues/31))

**Done when** three mascots of different archetypes run in the playground from JSON and use shared animations.

### Stage 5. Visual style

Status: **done** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/6)

- [x] Materials and toon shading ([#32](https://github.com/GulomovCreative/mascotte/issues/32))
- [x] Outline and shadow under the mascot ([#33](https://github.com/GulomovCreative/mascotte/issues/33))
- [x] Frame export ([#34](https://github.com/GulomovCreative/mascotte/issues/34))
- [x] Canvas 2D: clip a sphere by the spheres it intersects ([#74](https://github.com/GulomovCreative/mascotte/issues/74))
- [x] WebGL: a shape drawn later covers an outline ([#101](https://github.com/GulomovCreative/mascotte/issues/101))

**Done when** the reference mascots look three-dimensional and the export matches the in-browser render.

### Stage 6. Editor

Status: **done** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/7)

- [x] Editor plan ([#35](https://github.com/GulomovCreative/mascotte/issues/35))

**Done when** a separate editor plan is approved and broken down into tasks.

The plan: [EDITOR.md](EDITOR.md): a web app in `apps/editor`, whose first version has the scene tree and inspector, the viewport with gizmos, the timeline and the state machine editor, with palettes, parameters, prefabs, saving and loading, and a preview in the player.

### Stage 7. Editor

Status: **in progress** · [milestone](https://github.com/GulomovCreative/mascotte/milestone/8)

- [x] Editor app and layout ([#85](https://github.com/GulomovCreative/mascotte/issues/85))
- [x] Editor document model ([#86](https://github.com/GulomovCreative/mascotte/issues/86))
- [x] Editor files ([#87](https://github.com/GulomovCreative/mascotte/issues/87))
- [x] Editor viewport, picking and debug view ([#88](https://github.com/GulomovCreative/mascotte/issues/88))
- [x] Editor gizmos ([#89](https://github.com/GulomovCreative/mascotte/issues/89))
- [x] Editor scene tree and document panel ([#90](https://github.com/GulomovCreative/mascotte/issues/90))
- [x] Editor inspector and bindings ([#91](https://github.com/GulomovCreative/mascotte/issues/91))
- [x] Editor palettes, parameters, prefabs and rig ([#92](https://github.com/GulomovCreative/mascotte/issues/92))
- [x] Editor timeline ([#93](https://github.com/GulomovCreative/mascotte/issues/93))
- [x] Editor behaviors, blends and library motions ([#94](https://github.com/GulomovCreative/mascotte/issues/94))
- [x] Editor state machine editor ([#95](https://github.com/GulomovCreative/mascotte/issues/95))
- [x] Editor constraints and springs ([#96](https://github.com/GulomovCreative/mascotte/issues/96))
- [x] Editor preview and export ([#97](https://github.com/GulomovCreative/mascotte/issues/97))

**Done when** the reference mascots can be rebuilt in the editor and play in the player as the originals do (EDITOR.md, section 1). The editor is published with the project site (#48).

The editor half is met and kept by acceptance tests that drive the panels as an author does: `apps/editor/test/rebuild.test.tsx` rebuilds Gloop and Miso from a new document, `rebuild-pip.test.tsx` rebuilds Pip's animation on its tree, and `save-plays.test.tsx` opens, changes and saves each reference mascot; each checks every undo and redo step. What is left is publishing the editor with the site (#48).

## 10. Open questions

- Is perspective needed as the main mode, or is orthographic with weak perspective enough?
- Framework wrappers (React, Vue, Web Component): which ones are needed and when?
- Import and export to third-party formats (Lottie, Rive): are they needed, and in which direction?
- Publishing: npm package name, license for the archetype and animation library.
