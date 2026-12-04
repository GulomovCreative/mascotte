/// <reference types="vite/client" />
import { element, section, segmented } from './controls.ts';
import type { SceneExample } from './examples.ts';
import { diffPixels } from './measure.ts';
import { createDraw, guarded, type Host, messageOf } from './view.ts';
import { ZDOG_TIMES, type ZdogTime, zdogFrameName } from './zdog.ts';

/**
 * The frames the Zdog copy drew before its removal (#15), by path. Zdog itself is gone, so these
 * are all there is to compare with.
 */
const zdogFrames = import.meta.glob<string>('../../../reference/snapshots/zdog/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

function zdogFrame(name: string): string | undefined {
  return Object.entries(zdogFrames).find(([path]) => path.endsWith(`/${name}`))?.[1];
}

/**
 * A reference scene next to Zdog's frame of it at one of the frozen times, with the same camera,
 * at the frame's own pixel size, and a picture of the pixels that differ. Canvas 2D draws
 * without partial occlusion here, as Zdog did; WebGL2 cuts shapes by depth, so its edges differ.
 * A time that cannot be compared says why on the result line; a later time or leaving the page
 * makes an earlier one drop its result.
 */
export function mountCompare(example: SceneExample, host: Host): () => void {
  return guarded((defer) => {
    const figure = (title: string, child: HTMLElement) =>
      element('figure', { className: 'compare-frame' }, child, element('figcaption', {}, title));
    const zdog = element('img', { alt: `Zdog’s frame of ${example.title}` });
    const ours = element('canvas');
    const diff = element('canvas');
    for (const node of [zdog, ours, diff]) {
      node.style.aspectRatio = `${example.width} / ${example.height}`;
    }
    const renderer = host.renderer === 'webgl' ? 'WebGL2' : 'Canvas 2D';
    const frames = element(
      'div',
      { className: 'compare' },
      figure('Zdog, frozen frame', zdog),
      figure(`Mascotte, ${renderer}`, ours),
      figure('Difference', diff),
    );
    host.stage.append(frames);
    defer(() => frames.remove());
    const draw = createDraw(ours, host.renderer, false);
    defer(() => draw.destroy());
    const result = element('p', { className: 'stat-line', role: 'status', textContent: '…' });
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
    defer(() => {
      current++;
    });
    const compare = async (time: ZdogTime, run: number) => {
      const name = zdogFrameName(example.id, time);
      const url = zdogFrame(name);
      if (!url) throw new Error(`There is no Zdog frame ${name}.`);
      zdog.src = url;
      try {
        await zdog.decode();
      } catch (error) {
        // A later time changed the image while this one was decoding.
        if (run !== current) return;
        throw new Error(`The Zdog frame ${name} cannot be decoded.`, { cause: error });
      }
      if (run !== current) return;
      const size = { width: zdog.naturalWidth, height: zdog.naturalHeight };
      if (size.width * example.height !== size.height * example.width) {
        throw new Error(
          `The Zdog frame ${name} is ${size.width}×${size.height}, not in the scene's proportions.`,
        );
      }
      // Our frame at the pixel size of Zdog's, so pixels line up.
      const built = example.build();
      built.pose(Number(time));
      const { width, height, background } = example;
      const pixelRatio = size.width / width;
      if (!draw(built.scene, built.camera, { width, height, background, pixelRatio })) {
        throw new Error('The WebGL2 context is lost, so nothing was drawn to compare.');
      }
      if (ours.width !== size.width || ours.height !== size.height) {
        throw new Error(`Our frame is ${ours.width}×${ours.height}, Zdog's ${name} is not.`);
      }
      const read = (source: CanvasImageSource) => {
        const canvas = element('canvas', size);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D is not available to read the frames.');
        ctx.drawImage(source, 0, 0);
        return ctx.getImageData(0, 0, size.width, size.height);
      };
      // Read our canvas at once: a WebGL2 drawing buffer is gone after the frame is shown.
      const a = read(ours);
      const b = read(zdog);
      Object.assign(diff, size);
      const ctx = diff.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D is not available to show the difference.');
      const picture = new ImageData(size.width, size.height);
      const differ = diffPixels(b.data, a.data, picture.data);
      ctx.putImageData(picture, 0, 0);
      const total = size.width * size.height;
      const share = ((differ / total) * 100).toFixed(2);
      result.textContent = `${differ.toLocaleString('en')} of ${total.toLocaleString('en')} pixels differ (${share}%)`;
      host.frame();
    };
    const show = (time: ZdogTime) => {
      const run = ++current;
      press(time);
      result.textContent = '…';
      compare(time, run).catch((error: unknown) => {
        if (run !== current) return;
        console.error(error);
        result.textContent = `${time} s: ${messageOf(error)}`;
      });
    };
    const press = segmented(
      times,
      ZDOG_TIMES.map((time) => ({ value: time, label: `${time} s` })),
      '0',
      show,
    );
    show('0');
  });
}
