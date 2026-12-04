/// <reference types="vite/client" />
import { element, section, segmented } from './controls.ts';
import type { SceneExample } from './examples.ts';
import { diffPixels } from './measure.ts';
import { createDraw, type Host } from './view.ts';

/**
 * The frames the Zdog copy drew before its removal (#15), by file name: `<id>.png` at time 0 and
 * twice the frame size, `<id>-<time>.png` at the size of the frame. Zdog itself is gone, so
 * these are all there is to compare with.
 */
const zdogFrames = import.meta.glob<string>('../../../reference/snapshots/zdog/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** The times Zdog frames exist for. */
const TIMES = ['0', '0.4', '1.3', '2.9'] as const;

function zdogFrame(id: string, time: string): string | undefined {
  const name = time === '0' ? `${id}.png` : `${id}-${time}.png`;
  return Object.entries(zdogFrames).find(([path]) => path.endsWith(`/${name}`))?.[1];
}

/**
 * A reference scene next to Zdog's frame of it at one of the frozen times, with the same camera,
 * at the frame's own pixel size, and a picture of the pixels that differ. Canvas 2D draws
 * without partial occlusion here, as Zdog did; WebGL2 cuts shapes by depth, so its edges differ.
 */
export function mountCompare(example: SceneExample, host: Host): () => void {
  const figure = (title: string, child: HTMLElement) =>
    element('figure', { className: 'compare-frame' }, child, element('figcaption', {}, title));
  const zdog = element('img', { alt: `Zdog’s frame of ${example.title}` });
  const ours = element('canvas');
  const diff = element('canvas');
  for (const node of [zdog, ours, diff])
    node.style.aspectRatio = `${example.width} / ${example.height}`;
  const renderer = host.renderer === 'webgl' ? 'WebGL2' : 'Canvas 2D';
  host.stage.append(
    element(
      'div',
      { className: 'compare' },
      figure('Zdog, frozen frame', zdog),
      figure(`Mascotte, ${renderer}`, ours),
      figure('Difference', diff),
    ),
  );
  const draw = createDraw(ours, host.renderer, false);
  const result = element('p', { className: 'stat-line', textContent: '…' });
  const times = element('div');
  section(
    host.panel,
    'Time',
    times,
    element('p', {
      className: 'hint',
      textContent: 'Zdog frames exist at these times only; the camera stays the document’s.',
    }),
  );
  section(
    host.panel,
    'Difference',
    result,
    element('p', {
      className: 'hint',
      textContent:
        host.renderer === 'canvas'
          ? 'Canvas 2D without partial occlusion, as Zdog drew: only edge antialiasing should differ (Zdog’s frames were rasterized by @napi-rs/canvas).'
          : 'WebGL2 cuts shapes by depth where Zdog drew whole shapes: edges differ.',
    }),
  );

  let current = 0;
  const show = async (time: (typeof TIMES)[number]) => {
    const run = ++current;
    press(time);
    const url = zdogFrame(example.id, time);
    if (!url) throw new Error(`No Zdog frame of ${example.id} at ${time} s.`);
    zdog.src = url;
    await zdog.decode();
    if (run !== current) return;
    // Our frame at the pixel size of Zdog's, so pixels line up.
    const ratio = zdog.naturalWidth / example.width;
    const built = example.build();
    built.pose(Number(time));
    const { width, height, background } = example;
    draw(built.scene, built.camera, { width, height, background, pixelRatio: ratio });
    const size = { width: ours.width, height: ours.height };
    const read = (source: CanvasImageSource) => {
      const canvas = element('canvas', size);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D is not available in this browser.');
      ctx.drawImage(source, 0, 0, size.width, size.height);
      return ctx.getImageData(0, 0, size.width, size.height);
    };
    // Read our canvas at once: a WebGL2 drawing buffer is gone after the frame is shown.
    const a = read(ours);
    const b = read(zdog);
    Object.assign(diff, size);
    const picture = new ImageData(size.width, size.height);
    const differ = diffPixels(b.data, a.data, picture.data);
    diff.getContext('2d')?.putImageData(picture, 0, 0);
    const share = (differ / (size.width * size.height)) * 100;
    result.textContent = `${differ.toLocaleString('en')} of ${(size.width * size.height).toLocaleString('en')} pixels differ (${share.toFixed(2)}%)`;
    host.frame();
  };
  const press = segmented(
    times,
    TIMES.map((time) => ({ value: time, label: `${time} s` })),
    '0',
    (time) => void show(time).catch(host.error),
  );
  void show('0').catch(host.error);
  return () => {
    current++;
    draw.destroy();
  };
}
