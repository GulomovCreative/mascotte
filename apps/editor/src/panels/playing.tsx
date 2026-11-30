import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { BuiltScene, EditorDocument } from '../model/editor-document.ts';
import { attempt, editor, frame, problem, state } from '../store.ts';

/**
 * The editor whose document the preview plays (its animator stepped every frame), or `null`.
 * Another editor shown (another document, a prefab's mode) stops it.
 */
export const previewing = signal<EditorDocument | null>(null);

/**
 * Stops the preview, and builds the scene it played again at rest (the animator stepped it into a
 * pose), in the editor it played in. A failure to build is said in the menu bar.
 */
export function stopPreview(): void {
  const played = previewing.peek();
  if (!played) return;
  previewing.value = null;
  attempt('Could not stop it', () => played.rest());
}

/** The scene the preview plays in the editor shown, or `undefined` when it plays none. */
export function playingScene(): BuiltScene | undefined {
  const { scene, stale } = state.value;
  return previewing.value === editor.value && scene && !stale ? scene : undefined;
}

/**
 * Play and Stop: the document's animator stepped every frame (its layers, machines, constraints
 * and springs), `beforeStep` called first with the scene and the step in seconds. It stops, and
 * the scene is built again at rest, on Stop, when the panel holding it closes, and when the
 * document has issues.
 */
export function PlayButton(props: {
  beforeStep?: ((scene: BuiltScene, dt: number) => void) | undefined;
}) {
  const { scene, stale, preview } = state.value;
  const played = previewing.value;
  const on = played === editor.value;
  // The latest panel's step, without restarting the loop when it renders again.
  const beforeStep = useRef(props.beforeStep);
  beforeStep.current = props.beforeStep;
  useEffect(() => {
    if (!played) return;
    let last = performance.now();
    let id = requestAnimationFrame(function step(now) {
      if (previewing.peek() !== played) return;
      // Another document, or a prefab's mode: what it played goes back to rest.
      if (editor.peek() !== played) {
        stopPreview();
        return;
      }
      // Each frame steps the animator of the scene shown: a new one after an edit starts over.
      const shown = played.state;
      // Stopped first: what went wrong stays shown over a failure to rest.
      if (!shown.scene || shown.stale) {
        stopPreview();
        problem.value = 'The document has issues: fix them to play it.';
        return;
      }
      try {
        // A frame after a stall or a hidden tab steps at most 0.1 s, and never back.
        const dt = Math.min(Math.max(0, (now - last) / 1000), 0.1);
        beforeStep.current?.(shown.scene, dt);
        shown.scene.animator.update(dt);
      } catch (error) {
        console.error(error);
        stopPreview();
        problem.value = `Could not play it: ${error instanceof Error ? error.message : String(error)}`;
        return;
      }
      last = now;
      frame.value += 1;
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [played]);
  // Closed while playing (another tab), the preview it started stops: the scene goes back to rest.
  // Another panel's preview is not this one's to stop (a panel's cleanup may come late).
  const started = useRef<EditorDocument | null>(null);
  useEffect(
    () => () => {
      if (started.current !== null && previewing.peek() === started.current) stopPreview();
    },
    [],
  );
  return (
    <button
      type="button"
      aria-label={on ? 'Stop' : 'Play'}
      disabled={!scene || stale}
      onClick={() => {
        if (on) {
          stopPreview();
          return;
        }
        // The preview plays the document as it is: a clip open solo closes first.
        const { solo: _, ...rest } = preview;
        attempt('Could not play it', () => {
          const current = editor.value;
          if (preview.solo) current.setPreview(rest);
          started.current = current;
          previewing.value = current;
        });
      }}
    >
      {on ? '■ Stop' : '▶ Play'}
    </button>
  );
}
