// Embedding the player in a page. See docs/PLAN.md, sections 5.9, 5.11, 7 and stage 4.

// The frame loop players run on and the error a bad document throws, so a page needs only
// this package.
export { Ticker } from '@mascotte/engine';
export { DocumentError } from '@mascotte/format';

export type { FrameOptions, FramesOptions, InputChange } from './export.ts';
export {
  bindTickerToPage,
  type IntersectionObserverFactory,
  type PageBindingOptions,
  type PageEnvironment,
  pauseWhenOffscreen,
} from './page.ts';
export {
  Player,
  type PlayerCanvas,
  type PlayerOptions,
  type PointerSpec,
} from './player.ts';
export { bindPointer, type PointerElement } from './pointer.ts';
