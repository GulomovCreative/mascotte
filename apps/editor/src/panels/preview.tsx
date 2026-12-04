import type { InputType } from '@mascotte/engine';
import { type InputChange, Player, type PlayerOptions } from '@mascotte/player';
import { signal } from '@preact/signals';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { download } from '../files/io.ts';
import { zip } from '../files/zip.ts';
import { previewOf } from '../model/editor-document.ts';
import { attempt, fileName, state } from '../store.ts';
import { isGaze } from './constraints.tsx';
import { InputControls, inputNamesOf } from './machines.tsx';
import { NumberField } from './motions.tsx';

/** The player of the Preview tab, or `null` while there is none (no valid document yet, closed). */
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

/** An input change of a sequence as edited: a value of the other kind is fitted on export. */
interface Change {
  readonly at: number;
  readonly input: string;
  readonly value?: boolean | number;
}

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

/** A select of `names`, with "none" (an empty value) first. */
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
  const [format, setFormat] = useState<'png' | 'svg'>('png');
  const [duration, setDuration] = useState(2);
  const [fps, setFps] = useState(30);
  const [changes, setChanges] = useState<readonly Change[]>([]);
  const edit = (index: number, change: Partial<Change>) =>
    setChanges(changes.map((each, i) => (i === index ? { ...each, ...change } : each)));
  const frame = (kind: 'png' | 'svg') =>
    attempt('Could not export the frame', async () => {
      download(await player.exportFrame({ format: kind, pixelRatio }), `${baseName()}.${kind}`);
    });
  const frames = () =>
    attempt('Could not export the frames', async () => {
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
          onValue={(next) => (next !== undefined && next > 0 ? setPixelRatio(next) : false)}
        />
        <button type="button" onClick={() => frame('png')}>
          PNG frame
        </button>
        <button type="button" onClick={() => frame('svg')}>
          SVG frame
        </button>
      </div>
      <div class="field-row">
        <label>
          Sequence format
          <select
            value={format}
            onChange={(event) =>
              setFormat((event.currentTarget as HTMLSelectElement).value as 'png' | 'svg')
            }
          >
            <option value="png">PNG</option>
            <option value="svg">SVG</option>
          </select>
        </label>
        <NumberField
          label="Duration (s)"
          value={duration}
          onValue={(next) => (next !== undefined && next > 0 ? setDuration(next) : false)}
        />
        <NumberField
          label="FPS"
          value={fps}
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
        <button type="button" onClick={frames}>
          Export frames
        </button>
      </div>
    </fieldset>
  );
}

/**
 * The preview (docs/EDITOR.md, Preview): the document in a `Player`, as a page embeds it, loaded
 * again after each valid change with the editor's palette and parameters; while the document has
 * issues it plays the last valid one. Its pointer, gaze and turn options make it anew (they are
 * fixed when it is made). Its inputs are driven here, and its frames exported.
 */
export function Preview() {
  const { document, issues, preview } = state.value;
  const valid = issues.length === 0;
  const { palette, params } = previewOf(document, preview);
  const paramsKey = JSON.stringify(params ?? {});
  const [options, setOptions] = useState(NO_OPTIONS);
  const [error, setError] = useState<string | null>(null);
  // Bumped when the player loads or plays: its inputs are a new object, its state another.
  const [, redraw] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  // The options the player was made with, and the last valid document with its palette and params.
  const made = useRef<Options | null>(null);
  const last = useRef<{
    document: unknown;
    palette: string | undefined;
    params: Record<string, number>;
  } | null>(null);
  useLayoutEffect(() => {
    if (valid) last.current = { document, palette, params: params ?? {} };
    const source = last.current;
    const host = stage.current;
    if (!source || !host) return;
    const now = previewPlayer.peek();
    try {
      if (now && made.current === options) {
        if (!valid) return;
        now.load(source.document, { palette: source.palette, params: source.params });
      } else {
        now?.destroy();
        previewPlayer.value = null;
        // A destroyed WebGL renderer loses its canvas's context: each player has a canvas of its own.
        const canvas = window.document.createElement('canvas');
        host.replaceChildren(canvas);
        made.current = options;
        previewPlayer.value = new Player(canvas, source.document, {
          ...playerOptions(options),
          ...(source.palette === undefined ? {} : { palette: source.palette }),
          params: source.params,
          onError: (thrown) => {
            console.error(thrown);
            setError(messageOf(thrown));
          },
        });
      }
      setError(null);
    } catch (thrown) {
      setError(messageOf(thrown));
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
        {valid ? null : (
          <p class="empty">
            {player
              ? 'The document has issues: this is the last valid one until they are fixed.'
              : 'Waiting for a valid document.'}
          </p>
        )}
        {error === null ? null : <p class="document-issues">{error}</p>}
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
              title="A drag turns the mascot: the root slot's rotation must not be animated."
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
                  onClick={() => {
                    if (player.playing) player.pause();
                    else player.play();
                    redraw((n) => n + 1);
                  }}
                >
                  {player.playing ? '❚❚ Pause' : '▶ Play'}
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
