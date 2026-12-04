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
  bottomTab.value = 'Timeline';
  offeredDraft.value = null;
  problem.value = null;
  openDocument(newDocument('blob'), null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The control labelled `label`: by `aria-label`, or the text a label starts with. */
function control<T extends HTMLElement = HTMLInputElement>(label: string): T {
  const found =
    document.querySelector<T>(`[aria-label="${label}"]`) ??
    ([...document.querySelectorAll('label')]
      .find((each) => each.firstChild?.textContent?.trim() === label)
      ?.querySelector<T>('input, select') as T | undefined);
  if (!found) throw new Error(`no control ${label}`);
  return found;
}

async function change(label: string, value: string): Promise<void> {
  const field = control<HTMLInputElement | HTMLSelectElement>(label);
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

/** A second of the player's document as SVG frames, poked at 0.3 s. */
async function poked(player: Player): Promise<string[]> {
  const blobs = await player.exportFrames({
    format: 'svg',
    duration: 1,
    fps: 10,
    inputs: [{ at: 0.3, input: 'poke' }],
  });
  return Promise.all(blobs.map((blob) => blob.text()));
}

// The mascot's own node, under the stage that holds it and its shadow.
const MASCOTS = [
  ['Pip', 'pip'],
  ['Gloop', 'gloop'],
  ['Miso', 'miso'],
] as const;

describe('a reference mascot changed and saved', () => {
  it.each(MASCOTS)(
    'saves %s changed, and the saved file plays as the preview shows',
    async (name, node) => {
      host = window.document.createElement('div');
      host.style.cssText = 'width: 1200px; height: 800px';
      window.document.body.append(host);
      render(<App />, host);
      await settle();
      await change('Reference', name);
      await expect.poll(() => state.value.document.meta.name).toBe(name);
      const original = state.value.document;

      // Changed: its frame's background in the document panel, and the mascot tilted in the inspector.
      await change('Background', '#ffe0f0');
      await select(node);
      await change('rotation z', '15');
      expect(problem.value).toBeNull();
      expect(state.value.issues).toEqual([]);
      const changed = state.value.document;
      expect(changed.view.background).toBe('#ffe0f0');
      expect(changed).not.toEqual(original);

      // Undone and redone, step by step.
      await press('Undo');
      expect(state.value.document.view.background).toBe('#ffe0f0');
      await press('Undo');
      expect(button('Undo').disabled).toBe(true);
      expect(state.value.document).toEqual(original);
      await press('Redo');
      await press('Redo');
      expect(button('Redo').disabled).toBe(true);
      expect(state.value.document).toEqual(changed);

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
      expect(readDocumentText(text)).toEqual(changed);

      // The preview, paused and made anew (a drag turn), shows the frame it starts at.
      await press('Preview');
      await press('Pause');
      control('Turn').click();
      await settle();
      const shown = previewPlayer.value;
      if (!shown) throw new Error('no player');
      expect(shown.playing).toBe(false);
      const saved = new Player(window.document.createElement('canvas'), text, {
        turn: { settle: 0.5 },
        autoplay: false,
      });
      const before = new Player(
        window.document.createElement('canvas'),
        REFERENCE_DOCUMENTS.get(name)?.(),
        { autoplay: false },
      );
      expect(await svg(saved)).toBe(await svg(shown));
      // The change shows: the mascot as opened draws another frame.
      expect(await svg(before)).not.toBe(await svg(shown));
      // And they play alike, through a poke.
      expect(await poked(saved)).toEqual(await poked(shown));
      saved.destroy();
      before.destroy();
    },
  );
});
