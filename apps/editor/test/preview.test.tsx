import { type MascotDocument, readDocument } from '@mascotte/format';
import { Player } from '@mascotte/player';
import { gloopDocument, misoDocument, pipDocument } from '@mascotte/reference';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, bottomTab } from '../src/app.tsx';
import { newDocument } from '../src/files/documents.ts';
import { setDocumentField } from '../src/model/commands.ts';
import { previewPlayer } from '../src/panels/preview.tsx';
import { editor, openDocument, problem, state } from '../src/store.ts';

let host: HTMLDivElement | null = null;

afterEach(() => {
  if (host) {
    render(null, host);
    host.remove();
    host = null;
  }
  bottomTab.value = 'Timeline';
  problem.value = null;
  openDocument(newDocument('blob'), null);
  vi.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function mount(document: MascotDocument, file: string | null = null): Promise<void> {
  openDocument(document, file);
  bottomTab.value = 'Preview';
  host = window.document.createElement('div');
  host.style.cssText = 'width: 1200px; height: 800px';
  window.document.body.append(host);
  render(<App />, host);
  await settle();
}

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

async function press(text: string): Promise<void> {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.getAttribute('aria-label') === text || each.textContent === text,
  );
  if (!found) throw new Error(`no button ${text}`);
  found.click();
  await settle();
}

function player() {
  const made = previewPlayer.value;
  if (!made) throw new Error('no player');
  return made;
}

describe('preview', () => {
  it.each([
    ['Gloop', () => readDocument(gloopDocument)],
    ['Miso', () => readDocument(misoDocument)],
    ['Pip', () => readDocument(pipDocument())],
  ])('plays %s in a player', async (name, make) => {
    await mount(make());
    expect(player().document.meta.name).toBe(name);
    expect(player().playing).toBe(true);
    expect(document.querySelector('.preview-stage canvas')).not.toBeNull();
    await press('Pause');
    expect(player().playing).toBe(false);
    expect(control<HTMLButtonElement>('Play').textContent).toBe('▶');
  });

  // As the playground plays them (apps/playground/src/examples.ts), all turned while dragged.
  it.each([
    ['Pip', pipDocument(), { Hover: 'hover', Click: 'poke', Gaze: 'gaze' }, {}],
    ['Gloop', gloopDocument, { Click: 'poke' }, { palette: 'berry', params: { eyeSize: 24 } }],
    ['Miso', misoDocument, { Click: 'poke', Gaze: 'gaze' }, {}],
  ] as const)('plays %s as the playground does', async (_, raw, options, preview) => {
    await mount(readDocument(raw));
    // Paused first: each player made anew is paused at the start, as the one alone.
    await press('Pause');
    editor.value.setPreview(preview);
    await settle();
    for (const [label, value] of Object.entries(options)) await change(label, value);
    control('Turn').click();
    await settle();
    expect(document.querySelector('.preview .document-issues')).toBeNull();
    const made = player();
    expect(made.playing).toBe(false);
    const { Hover: hover, Click: click, Gaze: gaze } = options as Record<string, string>;
    const alone = new Player(window.document.createElement('canvas'), JSON.stringify(raw), {
      pointer: { ...(hover ? { hover } : {}), click: click ?? '' },
      gaze: gaze ?? null,
      turn: { settle: 0.5 },
      ...preview,
      autoplay: false,
    });
    expect(made.palette).toBe(alone.palette);
    const svg = async (of: Player) => (await of.exportFrame({ format: 'svg' })).text();
    expect(await svg(made)).toBe(await svg(alone));
    alone.destroy();
  });

  it('destroys the player when the tab closes', async () => {
    await mount(readDocument(gloopDocument));
    const made = player();
    bottomTab.value = 'Timeline';
    await settle();
    expect(previewPlayer.value).toBeNull();
    expect(() => made.play()).toThrow();
  });

  it('starts afresh with another document', async () => {
    await mount(readDocument(gloopDocument));
    await change('Click', 'poke');
    // A document with issues opened: nothing of Gloop's is its last valid one.
    openDocument({ ...readDocument(misoDocument), machines: 'none' } as never, null);
    await settle();
    expect(state.value.issues.length).toBeGreaterThan(0);
    expect(previewPlayer.value).toBeNull();
    expect(document.querySelector('.preview')?.textContent).toContain(
      'Waiting for a valid document.',
    );
    expect(control<HTMLSelectElement>('Click').value).toBe('');
    openDocument(readDocument(misoDocument), null);
    await settle();
    expect(player().document.meta.name).toBe('Miso');
    expect(control<HTMLSelectElement>('Click').value).toBe('');
  });

  it('says it shows an earlier version when a valid change does not load, and keeps a stale gaze', async () => {
    await mount(readDocument(misoDocument));
    await change('Gaze', 'gaze');
    const made = player();
    const renamed = (state.value.document.constraints ?? []).map((each) => ({
      ...each,
      name: 'look',
    }));
    editor.value.execute(setDocumentField(['constraints'], renamed as never));
    await settle();
    expect(state.value.issues).toEqual([]);
    expect(previewPlayer.value).toBe(made);
    expect(document.querySelector('.preview .document-issues')?.textContent).toMatch(
      /^The preview shows an earlier version: /,
    );
    const gaze = control<HTMLSelectElement>('Gaze');
    expect(gaze.value).toBe('gaze');
    expect([...gaze.options].map((option) => option.value)).toEqual(['', 'gaze', 'look']);
    await change('Gaze', '');
    expect(document.querySelector('.preview .document-issues')).toBeNull();
    expect(player().document.constraints?.[0]?.name).toBe('look');
  });

  it('loads each valid change into the same player, and keeps the last valid one', async () => {
    await mount(readDocument(gloopDocument));
    const made = player();
    expect(made.palette).toBe('mint');
    editor.value.setPreview({ palette: 'berry' });
    await settle();
    expect(previewPlayer.value).toBe(made);
    expect(made.palette).toBe('berry');
    editor.value.execute(setDocumentField(['meta', 'name'], 'Glop'));
    await settle();
    expect(previewPlayer.value).toBe(made);
    expect(made.document.meta.name).toBe('Glop');
    // A document with issues: the player keeps the last valid one.
    editor.value.execute(setDocumentField(['machines'], 'none' as never));
    await settle();
    expect(state.value.issues.length).toBeGreaterThan(0);
    expect(previewPlayer.value).toBe(made);
    expect(made.machines.length).toBe(1);
    expect(document.querySelector('.preview')?.textContent).toContain('last valid one');
  });

  it('makes the player anew when its pointer or gaze changes', async () => {
    await mount(readDocument(misoDocument));
    const first = player();
    await change('Click', 'poke');
    const second = player();
    expect(second).not.toBe(first);
    await change('Gaze', 'gaze');
    expect(player()).not.toBe(second);
    expect(document.querySelector('.preview .document-issues')).toBeNull();
  });

  it('exports a poke as frames in a ZIP', async () => {
    await mount(readDocument(gloopDocument));
    await press('Add input change');
    expect(control<HTMLSelectElement>('Change 1 input').value).toBe('poke');
    await change('Change 1 at (s)', '0.1');
    await change('Duration (s)', '1');
    await change('FPS', '12');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await press('Export frames');
    await expect.poll(() => click.mock.calls.length, { timeout: 10_000 }).toBe(1);
    expect(problem.value).toBeNull();
    const link = click.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('Gloop-frames.zip');
    const bytes = new Uint8Array(await (await fetch(link.href)).arrayBuffer());
    expect(String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0)).toBe('PK');
    // The end of the central directory, the last 22 bytes: its entry count at offset 10.
    const end = new DataView(bytes.buffer, bytes.length - 22);
    expect(end.getUint32(0, true)).toBe(0x06054b50);
    expect(end.getUint16(10, true)).toBe(12);
    expect(new TextDecoder().decode(bytes.subarray(30, 43))).toBe('frame-000.png');
    // Without the poke the frames are others: the change played.
    await press('Remove change 1');
    await press('Export frames');
    await expect.poll(() => click.mock.calls.length, { timeout: 10_000 }).toBe(2);
    const calm = (click.mock.contexts[1] as HTMLAnchorElement).href;
    const other = new Uint8Array(await (await fetch(calm)).arrayBuffer());
    expect(other.length).toBeGreaterThan(0);
    expect(other).not.toEqual(bytes);
  });

  it('exports bool and number input changes, under the file name without .json', async () => {
    const raw = structuredClone(pipDocument());
    (raw.machines?.[0]?.inputs as unknown[] | undefined)?.push({ name: 'level', type: 'number' });
    await mount(readDocument(raw), 'chick.json');
    await press('Add input change');
    await press('Add input change');
    await change('Change 1 input', 'hover');
    control('Change 1 value').click();
    await change('Change 1 at (s)', '0.1');
    await change('Change 2 input', 'level');
    await change('Change 2 value', '0.5');
    await change('Change 2 at (s)', '0.2');
    await change('Duration (s)', '0.5');
    await change('FPS', '10');
    await change('Sequence format', 'svg');
    const exported = vi.spyOn(player(), 'exportFrames');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await press('Export frames');
    await expect.poll(() => click.mock.calls.length, { timeout: 10_000 }).toBe(1);
    expect(problem.value).toBeNull();
    expect(exported.mock.calls[0]?.[0].inputs).toEqual([
      { at: 0.1, input: 'hover', value: true },
      { at: 0.2, input: 'level', value: 0.5 },
    ]);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('chick-frames.zip');
  });

  it('refuses a sequence of too many frames, and names exports mascot without a name', async () => {
    await mount(readDocument(gloopDocument));
    await change('Duration (s)', '200');
    await press('Export frames');
    expect(problem.value).toMatch(/at most 3600 frames, not 6000/);
    editor.value.execute(setDocumentField(['meta', 'name'], ''));
    await settle();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await press('SVG frame');
    await expect.poll(() => click.mock.calls.length, { timeout: 10_000 }).toBe(1);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('mascot.svg');
  });
});
