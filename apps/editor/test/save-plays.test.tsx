import type { MascotDocument, NodeDocument } from '@mascotte/format';
import { euler, quat } from '@mascotte/math';
import { Player } from '@mascotte/player';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, bottomTab } from '../src/app.tsx';
import { newDocument, REFERENCE_DOCUMENTS, readDocumentText } from '../src/files/documents.ts';
import { previewPlayer } from '../src/panels/preview.tsx';
import { offeredDraft, openDocument, problem, state } from '../src/store.ts';

/*
 * The editor's done criterion (docs/EDITOR.md, section 1): each reference mascot opened, changed
 * and saved, its changes undone and redone, and the saved document plays in a player as the
 * editor's preview shows it.
 */

let host: HTMLDivElement | null = null;

afterEach(() => {
  if (host) {
    render(null, host);
    host.remove();
    host = null;
  }
  recording = false;
  steps.length = 0;
  last = null;
  bottomTab.value = 'Timeline';
  offeredDraft.value = null;
  problem.value = null;
  openDocument(newDocument('blob'), null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * The document after each change the test makes, copied as it was then: undo and redo must give
 * back each one, step by step. Recorded only while `recording`.
 */
const steps: MascotDocument[] = [];
let recording = false;
let last: MascotDocument | null = null;

/** Lets Preact render what the last action did, and records the document if it changed. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  const current = state.value.document;
  if (recording && current !== last) {
    last = current;
    steps.push(structuredClone(current));
  }
}

/** The control labelled `label`: by `aria-label`, or the text a label starts with. */
function control<T extends HTMLElement = HTMLInputElement>(label: string, within = 'body'): T {
  const scope = document.querySelector(within);
  const found =
    scope?.querySelector<T>(`[aria-label="${label}"]`) ??
    ([...(scope?.querySelectorAll('label') ?? [])]
      .find((each) => each.firstChild?.textContent?.trim() === label)
      ?.querySelector<T>('input, select') as T | undefined);
  if (!found) throw new Error(`no control ${label} in ${within}`);
  return found;
}

async function change(label: string, value: string, within = 'body'): Promise<void> {
  const field = control<HTMLInputElement | HTMLSelectElement>(label, within);
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
}

/** The button labelled or reading `text`. */
function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.getAttribute('aria-label') === text || each.textContent === text,
  );
  if (!found) throw new Error(`no button ${text}`);
  return found;
}

async function press(text: string): Promise<void> {
  button(text).click();
  await settle();
}

/** Selects the node `id` with a click on its row in the scene tree. */
async function select(id: string): Promise<void> {
  const row = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) =>
      each.getAttribute('aria-disabled') !== 'true' &&
      each.querySelector('.tree-id')?.textContent === id,
  );
  if (!row) throw new Error(`no row ${id}`);
  row.click();
  await settle();
}

const svg = async (player: Player) => (await player.exportFrame({ format: 'svg' })).text();

/**
 * A second of a paused player's mascot as SVG frames, stepped as its loop steps it (its animator
 * a tenth of a second at a time), poked at 0.3 s.
 */
async function poked(player: Player): Promise<string[]> {
  const frames = [await svg(player)];
  for (let i = 1; i < 10; i++) {
    if (i === 3) player.inputs.fire('poke');
    player.animator.update(0.1);
    frames.push(await svg(player));
  }
  return frames;
}

/** A paused player of `document` (a saved file's text, or a document), as a page makes one. */
const playerOf = (document: unknown) =>
  new Player(window.document.createElement('canvas'), document, { autoplay: false });

// Each mascot's own node (under the stage that holds it and its shadow), and the transition its
// poke takes.
const MASCOTS = [
  ['Pip', 'pip', '* → surprised'],
  ['Gloop', 'gloop', 'rest → hop'],
  ['Miso', 'miso', 'rest → hop'],
] as const;

describe('a reference mascot changed and saved', () => {
  it.each(MASCOTS)(
    'saves %s changed, and the saved file plays as the preview shows',
    async (name, node, poke) => {
      host = window.document.createElement('div');
      host.style.cssText = 'width: 1200px; height: 800px';
      window.document.body.append(host);
      render(<App />, host);
      await settle();
      await change('Reference', name);
      await expect.poll(() => state.value.document.meta.name).toBe(name);
      recording = true;
      await settle();

      // Changed: its frame's background in the document panel, the mascot tilted in the
      // inspector, and the transition its poke takes slowed in the machine editor.
      await change('Background', '#ffe0f0');
      await select(node);
      await change('rotation z', '15');
      await press('State machines');
      await press(poke);
      await change('Duration', '0.4', '.transition-form');
      expect(problem.value).toBeNull();
      expect(state.value.issues).toEqual([]);
      recording = false;
      // A step each, the documents kept as they were.
      expect(steps).toHaveLength(4);
      const changed = state.value.document;

      // Undone and redone, a step at a time.
      for (let i = 2; i >= 0; i--) {
        await press('Undo');
        expect(state.value.document, `undone to step ${i}`).toEqual(steps[i]);
      }
      expect(button('Undo').disabled).toBe(true);
      expect(state.value.document).toEqual(REFERENCE_DOCUMENTS.get(name)?.());
      for (let i = 1; i <= 3; i++) {
        await press('Redo');
        expect(state.value.document, `redone to step ${i}`).toEqual(steps[i]);
      }
      expect(button('Redo').disabled).toBe(true);

      // Saved, as a download where the browser has no file pickers.
      vi.stubGlobal('showSaveFilePicker', undefined);
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const blobs: Blob[] = [];
      const createObjectURL = URL.createObjectURL.bind(URL);
      vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
        blobs.push(blob as Blob);
        return createObjectURL(blob);
      });
      await press('Save');
      await expect.poll(() => blobs.length).toBe(1);
      const text = await blobs[0]?.text();
      if (text === undefined) throw new Error('nothing saved');
      const read = readDocumentText(text);
      expect(read).toEqual(changed);
      // It holds what was typed: the background, the tilt (15° about z) and the duration.
      expect(read.view.background).toBe('#ffe0f0');
      const find = (each: NodeDocument): NodeDocument | undefined =>
        each.id === node ? each : (each.children ?? []).map(find).find(Boolean);
      const turn = find(read.root)?.props?.rotation as Parameters<typeof quat.toEuler>[1];
      expect((quat.toEuler(euler.create(), turn, 'XYZ').z * 180) / Math.PI).toBeCloseTo(15, 6);
      const [from, to] = poke.split(' → ');
      const transition = read.machines?.[0]?.transitions?.find(
        (each) => each.from === from && each.to === to,
      );
      expect(transition?.duration).toBe(0.4);

      // The preview, paused and made anew at its start (the drag turn on and off again, so its
      // options are a page's defaults), shows the frame the saved file starts at.
      await press('Preview');
      await press('Pause');
      for (let i = 0; i < 2; i++) {
        control('Turn').click();
        await settle();
      }
      const shown = previewPlayer.value;
      if (!shown) throw new Error('no player');
      expect(shown.playing).toBe(false);
      const saved = playerOf(text);
      // Without the background, the tilt, or the slower transition: each change shows on its own.
      const opened = playerOf(steps[0]);
      const untilted = playerOf(steps[1]);
      const unslowed = playerOf(steps[2]);
      expect(await svg(saved)).toBe(await svg(shown));
      expect(await svg(opened)).not.toBe(await svg(untilted));
      expect(await svg(untilted)).not.toBe(await svg(shown));
      // Stepped alike through a poke, the preview plays as the saved file does, the slower
      // transition with it.
      const played = await poked(shown);
      expect(await poked(saved)).toEqual(played);
      expect(await poked(unslowed)).not.toEqual(played);
      for (const each of [saved, opened, untilted, unslowed]) each.destroy();
    },
  );
});
