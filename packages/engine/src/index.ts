// Scene, primitives, sorting, rendering, animation, rig and interaction. See docs/PLAN.md, sections 5.4–5.12.

export {
  type AnimationLayer,
  Animator,
  type AnimatorOptions,
  BLEND_MODES,
  type BlendMode,
  type LayerOptions,
  type Motion,
  type PlayOptions,
} from './animation/animator.ts';
export {
  BEHAVIOR_KINDS,
  type Behavior,
  type BehaviorKind,
  type BehaviorSet,
  type Blink,
  type Noise,
  type Oscillate,
} from './animation/behaviors.ts';
export type {
  Blend1D,
  BlendPoint,
} from './animation/blend.ts';
export {
  type BindOptions,
  bindClip,
  type Clip,
  type ClipBinding,
  clipTime,
  type Key,
  LOOP_MODES,
  type LoopMode,
  segmentAt,
  type Track,
} from './animation/clip.ts';
export {
  INPUT_NAME_PATTERN,
  INPUT_TYPES,
  type InputSpec,
  Inputs,
  type InputType,
} from './animation/inputs.ts';
export {
  type BoolProperty,
  type ColorProperty,
  type EnumProperty,
  findProperty,
  type NumberProperty,
  type Property,
  type PropertyType,
  propertiesOf,
  type QuatProperty,
  registerProperties,
  type Vec3Property,
} from './animation/properties.ts';
export {
  SPRING_MAX_DT,
  SPRING_MAX_FREQUENCY,
  SPRING_STEP,
  type Spring,
  type SpringOptions,
} from './animation/springs.ts';
export {
  ANY_STATE,
  CONDITION_OPS,
  type ConditionOp,
  type ConditionSpec,
  type StateMachine,
  type StateMachineSpec,
  type StateSpec,
  type TransitionSpec,
} from './animation/state-machine.ts';
export {
  defaultScheduler,
  type FrameScheduler,
  type TickCallback,
  Ticker,
  type TickerOptions,
  type TickSubscription,
} from './animation/ticker.ts';
export { DragRotate, type DragRotateOptions } from './interaction/drag-rotate.ts';
export {
  applyOrbit,
  ORBIT_MAX_ZOOM,
  ORBIT_MIN_ZOOM,
  type Orbit,
  orbitFrom,
  panOrbit,
  turnOrbit,
  zoomOrbit,
} from './interaction/orbit.ts';
export {
  CLICK_DISTANCE,
  type PointerHandler,
  PointerInputs,
  type PointerInputsSpec,
} from './interaction/pointer.ts';
export { CanvasRenderer, type CanvasTarget, type Viewport } from './render/canvas.ts';
export { DepthSorter, type Drawable, isDrawable } from './render/depth-sort.ts';
export { DisplayItem, DisplayList, type DisplayListOptions } from './render/display-list.ts';
export { IndexBuffer } from './render/gl/buffer.ts';
export {
  Bucket,
  decalAnchor,
  GLCollector,
  type GLFrame,
  type GLLayer,
  MAX_ANCHORS,
  PRIMITIVE_KINDS,
  type PrimitiveKind,
  STRIDE,
} from './render/gl/collect.ts';
export { triangulate } from './render/gl/triangulate.ts';
export {
  PIXEL_BUDGET,
  supersampleFor,
  WebGLRenderer,
  type WebGLRendererOptions,
} from './render/gl/webgl.ts';
export { type Hit, HitTester, type HitViewport } from './render/hit-test.ts';
export { type Cutter, cutValue, type SplitTarget, splitPath } from './render/occlusion.ts';
export { type DebugView, drawOverlay, type OverlayScene } from './render/overlay.ts';
export { ScreenOp, ScreenPath } from './render/screen-path.ts';
export { SvgRenderer } from './render/svg.ts';
export { faceColor, HIGHLIGHT_ABOVE, SHADOW_BELOW } from './render/tone.ts';
export {
  type AimConstraint,
  type AimSpec,
  CONSTRAINT_KINDS,
  type Constraint,
  type ConstraintKind,
  type ConstraintOf,
  type ConstraintSpec,
  type CopyTransformConstraint,
  type CopyTransformSpec,
  type LimitRotationConstraint,
  type LimitRotationSpec,
  type LookAtConstraint,
  type LookAtSpec,
  type TwoBoneIKConstraint,
  type TwoBoneIKSpec,
} from './rig/constraints.ts';
export { Rig, SLOT_NAME_PATTERN, type SlotRef, type Target } from './rig/rig.ts';
export {
  Camera,
  type CameraOptions,
  createProjectedPoint,
  DEFAULT_LIGHT,
  PROJECTIONS,
  type ProjectedPoint,
  type Projection,
} from './scene/camera.ts';
export {
  AUTO_ID_PREFIX,
  getSortSettingsVersion,
  Node,
  type NodeOptions,
  OWNER_SEPARATOR,
  SORT_MODES,
  type SortMode,
} from './scene/node.ts';
export { ObservedQuat, ObservedVec3 } from './scene/observed.ts';
export { Scene } from './scene/scene.ts';
export type { ParamSchema, ParamSpec, StyleParamSpec } from './shapes/params.ts';
export {
  ARC_HANDLE,
  PathBuilder,
  type PathCommand,
  type PathGeometry,
  PathOp,
  type PathPoint,
} from './shapes/path.ts';
export {
  Ellipse,
  type EllipseOptions,
  Polygon,
  type PolygonOptions,
  Rect,
  type RectOptions,
  RoundedRect,
  type RoundedRectOptions,
} from './shapes/primitives.ts';
export { BLOB_SHADOW_DEFAULTS, BlobShadow, type BlobShadowOptions } from './shapes/shadow.ts';
export { PathShape, type PathShapeOptions, Shape, type ShapeOptions } from './shapes/shape.ts';
export {
  BOX_FACES,
  Box,
  type BoxFace,
  type BoxFaceSettings,
  type BoxOptions,
  Capsule,
  type CapsuleOptions,
  Cone,
  type ConeOptions,
  ConeSurface,
  Cylinder,
  CylinderBody,
  type CylinderOptions,
  Hemisphere,
  HemisphereDome,
  type HemisphereOptions,
  Solid,
  type SolidOptions,
  Sphere,
  type SphereOptions,
} from './shapes/solids.ts';
export { ShapeStyle, type ShapeStyleValues } from './shapes/style.ts';
export { Styled, type StyledOptions } from './shapes/styled.ts';
export { Surface, type SurfaceOptions, SurfaceOutline } from './shapes/surface.ts';
