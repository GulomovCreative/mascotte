import type { InputType } from '@mascotte/engine';
import { type FrameOptions, type InputChange, Player, type PlayerOptions } from '@mascotte/player';
import { signal } from '@preact/signals';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { download } from '../files/io.ts';
import { zip } from '../files/zip.ts';
import { previewOf } from '../model/editor-document.ts';
import { attempt, fileName, state } from '../store.ts';
import { isGaze } from './constraints.tsx';
import { InputControls, inputNamesOf } from './machines.tsx';
import { NumberField } from './motions.tsx';

/**
 * The player of the Preview tab, or `null` while there is none (no valid document yet, the player
 * could not be made, the tab closed).
 */
export const previewPlayer = signal<Player | null>(null);

/** The options a player is made with: the pointer's inputs, a gaze, a drag turn. */
interface Options {
  readonly hover: string;
  readonly press: string;
  readonly drag: string;
  readonly click: string;
  readonly gaze: string;
  readonly turn: boolean;
}

const NO_OPTIONS: Options = { hover: '', press: '', drag: '', click: '', gaze: '', turn: false };

/** The most frames a sequence is exported with. */
const MAX_FRAMES = 3600;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function playerOptions(options: Options): PlayerOptions {
  const { hover, press, drag, click } = options;
  const pointer = {
    ...(hover ? { hover } : {}),
    ...(press ? { press } : {}),
    ...(drag ? { drag } : {}),
    ...(click ? { click } : {}),
  };
  return {
    pointer: Object.keys(pointer).length > 0 ? pointer : null,
    gaze: options.gaze || null,
    turn: options.turn ? { settle: 0.5 } : null,
  };
}

/** The name exports are saved under: the open file's without `.json`, the mascot's, or `mascot`. */
function baseName(): string {
  const file = fileName.value;
  if (file) return file.replace(/\.json$/i, '');
  const named = state.value.document.meta?.name;
  return typeof named === 'string' && named ? named : 'mascot';
}

/** A select of `names`, with "none" (an empty value) first, and the value too if it is not one. */
function NameSelect(props: {
  label: string;
  value: string;
  names: readonly string[];
  title?: string;
  onValue(next: string): void;
}) {
  return (
    <label title={props.title}>
      {props.label}
      <select
        value={props.value}
        onChange={(event) => props.onValue((event.currentTarget as HTMLSelectElement).value)}
      >
        <option value="">none</option>
        {props.value && !props.names.includes(props.value) ? (
          <option value={props.value}>{props.value}</option>
        ) : null}
        {props.names.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Exports of the player's frame and of a sequence of frames, with changes of its inputs. */
function Export(props: { player: Player; names: readonly string[] }) {
  const { player, names } = props;
  const [pixelRatio, setPixelRatio] = useState(1);
  const [format, setFormat] = useState<NonNullable<FrameOptions['format']>>('png');
  const [duration, setDuration] = useState(2);
  const [fps, setFps] = useState(30);
  // As edited: a value its input does not take (its input changed) is fitted on export, `false`
  // for a bool, `0` for a number and none for a trigger.
  const [changes, setChanges] = useState<readonly InputChange[]>([]);
  const [busy, setBusy] = useState(false);
  const edit = (index: number, change: Partial<InputChange>) =>
    setChanges((all) => all.map((each, i) => (i === index ? { ...each, ...change } : each)));
  const run = async (what: string, task: () => Promise<void>) => {
    setBusy(true);
    await attempt(what, task);
    setBusy(false);
  };
  const frame = (kind: NonNullable<FrameOptions['format']>) =>
    run('Could not export the frame', async () => {
      download(await player.exportFrame({ format: kind, pixelRatio }), `${baseName()}.${kind}`);
    });
  const frames = () =>
    run('Could not export the frames', async () => {
      const count = Math.max(1, Math.round(duration * fps));
      if (count > MAX_FRAMES) {
        throw new RangeError(
          `a sequence has at most ${MAX_FRAMES} frames, not ${count}: shorten it or lower its FPS.`,
        );
      }
      const inputs = changes.map(({ at, input, value }): InputChange => {
        const type = player.inputs.typeOf(input);
        if (type === 'bool') return { at, input, value: value === true };
        if (type === 'number') return { at, input, value: typeof value === 'number' ? value : 0 };
        return { at, input };
      });
      const blobs = await player.exportFrames({ format, pixelRatio, duration, fps, inputs });
      const digits = Math.max(3, String(blobs.length - 1).length);
      const files = blobs.map((blob, i) => ({
        name: `frame-${String(i).padStart(digits, '0')}.${format}`,
        blob,
      }));
      download(await zip(files), `${baseName()}-frames.zip`);
    });
  return (
    <fieldset class="group" aria-label="Export">
      <legend>Export</legend>
      <div class="field-row">
        <NumberField
          label="Pixel ratio"
          value={pixelRatio}
          min={0}
          title="Canvas pixels per CSS pixel, above 0."
          onValue={(next) => (next !== undefined && next > 0 ? setPixelRatio(next) : false)}
        />
        <button type="button" disabled={busy} onClick={() => frame('png')}>
          PNG frame
        </button>
        <button type="button" disabled={busy} onClick={() => frame('svg')}>
          SVG frame
        </button>
      </div>
      <div class="field-row">
        <label>
          Sequence format
          <select
            value={format}
            onChange={(event) =>
              setFormat(
                (event.currentTarget as HTMLSelectElement).value as NonNullable<
                  FrameOptions['format']
                >,
              )
            }
          >
            <option value="png">PNG</option>
            <option value="svg">SVG</option>
          </select>
        </label>
        <NumberField
          label="Duration (s)"
          value={duration}
          min={0}
          title={`Seconds, above 0; at most ${MAX_FRAMES} frames at the frame rate.`}
          onValue={(next) => (next !== undefined && next > 0 ? setDuration(next) : false)}
        />
        <NumberField
          label="FPS"
          value={fps}
          min={0}
          title={`Frames per second, above 0; at most ${MAX_FRAMES} frames in all.`}
          onValue={(next) => (next !== undefined && next > 0 ? setFps(next) : false)}
        />
      </div>
      {changes.map((change, i) => {
        const type = player.inputs.typeOf(change.input);
        return (
          <div key={i} class="field-row">
            <label>
              {`Change ${i + 1} input`}
              <select
                value={change.input}
                onChange={(event) =>
                  edit(i, { input: (event.currentTarget as HTMLSelectElement).value })
                }
              >
                {names.includes(change.input) ? null : (
                  <option value={change.input}>{change.input}</option>
                )}
                {names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <NumberField
              label={`Change ${i + 1} at (s)`}
              value={change.at}
              min={0}
              title="Seconds from the start, from 0 to before the last frame."
              onValue={(next) => (next !== undefined && next >= 0 ? edit(i, { at: next }) : false)}
            />
            {type === 'bool' ? (
              <label class="check">
                <input
                  type="checkbox"
                  aria-label={`Change ${i + 1} value`}
                  checked={change.value === true}
                  onChange={(event) =>
                    edit(i, { value: (event.currentTarget as HTMLInputElement).checked })
                  }
                />
                on
              </label>
            ) : type === 'number' ? (
              <NumberField
                label={`Change ${i + 1} value`}
                value={typeof change.value === 'number' ? change.value : 0}
                onValue={(next) => (next === undefined ? false : edit(i, { value: next }))}
              />
            ) : null}
            <button
              type="button"
              aria-label={`Remove change ${i + 1}`}
              onClick={() => setChanges(changes.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
        );
      })}
      <div class="field-row">
        <button
          type="button"
          disabled={names.length === 0}
          onClick={() => setChanges([...changes, { at: 0, input: names[0] ?? '' }])}
        >
          Add input change
        </button>
        <button type="button" disabled={busy} onClick={frames}>
          Export frames
        </button>
        <span role="status">{busy ? 'Exporting…' : ''}</span>
      </div>
    </fieldset>
  );
}

/**
 * The preview (docs/EDITOR.md, 3.8): the document in a `Player`, as a page embeds it, loaded
 * again after each valid change with the editor's palette and parameters; while the document has
 * issues, or a valid one fails to load, it plays the last that loaded and says so. Its pointer,
 * gaze and turn options make it anew (they are fixed when it is made), paused if it was. Its
 * inputs are driven here, and its frames exported. It is made per editor: one opened anew, or a
 * prefab's mode, starts it afresh.
 */
export function Preview() {
  const { document, issues, preview } = state.value;
  const valid = issues.length === 0;
  const { palette, params } = previewOf(document, preview);
  const paramsKey = JSON.stringify(params ?? {});
  const [options, setOptions] = useState(NO_OPTIONS);
  // Why the player could not be made or loaded.
  const [error, setError] = useState<string | null>(null);
  // What the player threw while playing, which paused it: shown until it plays again.
  const [paused, setPaused] = useState<string | null>(null);
  // Bumped after each try to make or load the player (its inputs are a new object) and when Play
  // or Pause is pressed (whether it plays changes), so what shows them renders again.
  const [, redraw] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  // The options the player was made with, and the last valid document that was made or loaded,
  // with its palette and params.
  const made = useRef<Options | null>(null);
  const last = useRef<{
    document: unknown;
    palette: string | undefined;
    params: Record<string, number>;
  } | null>(null);
  // Whether the player played when it was last made anew: kept while none could be made.
  const playing = useRef(true);
  // Whether the player paused during this try: a failed load could not draw the earlier version.
  const failed = useRef(false);
  useLayoutEffect(() => {
    const source = valid ? { document, palette, params: params ?? {} } : last.current;
    const host = stage.current;
    if (!source || !host) return;
    const now = previewPlayer.peek();
    const reload = now !== null && made.current === options;
    failed.current = false;
    try {
      if (reload) {
        if (!valid) return;
        now.load(source.document, { palette: source.palette, params: source.params });
      } else {
        if (now) playing.current = now.playing;
        now?.destroy();
        previewPlayer.value = null;
        made.current = options;
        const make = (from: typeof source) => {
          // A destroyed WebGL renderer loses its canvas's context, as does a player that fails
          // once its renderer is made: each try has a canvas of its own.
          const canvas = window.document.createElement('canvas');
          host.replaceChildren(canvas);
          return new Player(canvas, from.document, {
            ...playerOptions(options),
            ...(from.palette === undefined ? {} : { palette: from.palette }),
            params: from.params,
            autoplay: playing.current,
            onError: (thrown) => {
              console.error(thrown);
              failed.current = true;
              setPaused(`Preview paused: ${messageOf(thrown)}`);
            },
          });
        };
        if (playing.current) setPaused(null);
        try {
          previewPlayer.value = make(source);
        } catch (thrown) {
          // The options may still fit the document that loaded last: play it rather than none.
          const loaded = last.current;
          if (loaded && loaded.document !== source.document) {
            try {
              previewPlayer.value = make(loaded);
            } catch (again) {
              // The current document's reason is the one to show.
              console.error(again);
            }
          }
          throw thrown;
        }
      }
      last.current = source;
      setError(null);
    } catch (thrown) {
      console.error(thrown);
      // A player left is the one before: it was not loaded, or made again from the last that loaded.
      // If it paused, it could not draw that version either, as the paused line says.
      setError(
        previewPlayer.peek() && !failed.current
          ? `The preview shows an earlier version: ${messageOf(thrown)}`
          : messageOf(thrown),
      );
    }
    redraw((n) => n + 1);
  }, [document, valid, palette, paramsKey, options]);
  useLayoutEffect(
    () => () => {
      previewPlayer.peek()?.destroy();
      previewPlayer.value = null;
    },
    [],
  );
  const player = previewPlayer.value;
  const machines = Array.isArray(document.machines) ? document.machines : [];
  const names = inputNamesOf(machines);
  // As the machines declare them: a player that could not be made has no inputs to tell.
  const ofType = (type: InputType) => inputNamesOf(machines, type);
  const constraints: readonly unknown[] = Array.isArray(document.constraints)
    ? document.constraints
    : [];
  const gazes = [...new Set(constraints.filter(isGaze).map((entry) => entry.name))];
  const set = (change: Partial<Options>) => setOptions({ ...options, ...change });
  return (
    <div class="preview form-panel">
      <div class="preview-stage" ref={stage} />
      <div class="preview-controls">
        {valid || (!player && error !== null) ? null : (
          <p class="empty">
            {player
              ? 'The document has issues: this is the last valid one until they are fixed.'
              : 'Waiting for a valid document.'}
          </p>
        )}
        {error === null ? null : <p class="document-issues">{error}</p>}
        {paused === null ? null : <p class="document-issues">{paused}</p>}
        <fieldset class="group" aria-label="Options">
          <legend>Options</legend>
          <div class="field-row">
            <NameSelect
              label="Hover"
              value={options.hover}
              names={ofType('bool')}
              onValue={(hover) => set({ hover })}
            />
            <NameSelect
              label="Press"
              value={options.press}
              names={ofType('bool')}
              onValue={(press) => set({ press })}
            />
            <NameSelect
              label="Drag"
              value={options.drag}
              names={ofType('bool')}
              onValue={(drag) => set({ drag })}
            />
            <NameSelect
              label="Click"
              value={options.click}
              names={ofType('trigger')}
              onValue={(click) => set({ click })}
            />
          </div>
          <div class="field-row">
            <NameSelect
              label="Gaze"
              value={options.gaze}
              names={gazes}
              onValue={(gaze) => set({ gaze })}
            />
            <label
              class="check"
              title="A drag turns the mascot: the node of the root slot, else the tree's root, whose rotation must not be animated."
            >
              <input
                type="checkbox"
                aria-label="Turn"
                checked={options.turn}
                onChange={(event) =>
                  set({ turn: (event.currentTarget as HTMLInputElement).checked })
                }
              />
              Turn
            </label>
          </div>
        </fieldset>
        {player ? (
          <>
            <fieldset class="group" aria-label="Inputs">
              <legend>Inputs</legend>
              <div class="field-row">
                <button
                  type="button"
                  aria-label={player.playing ? 'Pause' : 'Play'}
                  onClick={() => {
                    if (player.playing) player.pause();
                    else {
                      player.play();
                      setPaused(null);
                    }
                    redraw((n) => n + 1);
                  }}
                >
                  {player.playing ? '❚❚' : '▶'}
                </button>
              </div>
              <InputControls inputs={player.inputs} names={names} canFire={player.playing} />
            </fieldset>
            <Export player={player} names={names} />
          </>
        ) : null}
      </div>
    </div>
  );
}
