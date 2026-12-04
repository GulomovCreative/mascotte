import { Scene, Ticker } from '@mascotte/engine';
import { pauseWhenOffscreen } from '@mascotte/player';
import { type Benchmark, buildBenchmark } from '@mascotte/reference';
import { element, section, slider } from './controls.ts';
import { FrameTimes } from './measure.ts';
import { createDraw, type Host } from './view.ts';

/** The frame the mascots' grid is fitted into. */
const FRAME = { width: 800, height: 560, background: '#e8f1f2' };
/** The frame budget at 60 fps. */
const BUDGET = 1000 / 60;

/** How many mascots, kept while the page stays open. */
let count = 20;

/**
 * Frame time with `count` mascots of 300 shapes each in one scene: the CPU time of a frame (pose,
 * sort, build and draw commands; for WebGL2 without the GPU's own work, for Canvas 2D with the
 * rasterization), over the last 120 drawn frames.
 *
 * упрощение: копии — меха-маскоты из `buildBenchmark`, а не документы (Pip и др.): узлы документа
 * имеют id, и N копий не встают в одну сцену; вернуться, если понадобится замер плеера на N
 * документах (например, префиксовать id при сборке).
 */
export function mountBenchmark(host: Host): () => void {
  const canvas = element('canvas', { className: 'scene' });
  const box = element('div', { className: 'frame' }, canvas);
  box.style.width = `${FRAME.width}px`;
  box.style.aspectRatio = `${FRAME.width} / ${FRAME.height}`;
  host.stage.append(element('figure', { className: 'shot' }, box));
  const draw = createDraw(canvas, host.renderer);
  const times = new FrameTimes();

  const value = (label: string) => {
    const number = element('strong', { textContent: '–' });
    return {
      number,
      node: element(
        'div',
        { className: 'stat' },
        number,
        element('span', { className: 'stat-label' }, label),
      ),
    };
  };
  const mean = value('ms mean');
  const p95 = value('ms p95');
  const fps = value('fps at the mean');
  const bar = element('div', { className: 'budget-fill' });
  const shapes = element('p', { className: 'stat-line' });
  section(
    host.panel,
    'Load',
    slider({
      label: 'Mascots',
      min: 1,
      max: 100,
      step: 1,
      value: count,
      format: (value) => String(value),
      onInput: (value) => {
        count = value;
        build();
      },
    }).node,
    shapes,
  );
  section(
    host.panel,
    'Frame time, CPU',
    element('div', { className: 'stats' }, mean.node, p95.node, fps.node),
    element('div', { className: 'budget', title: '60 fps budget: 16.7 ms' }, bar),
    element('p', {
      className: 'hint',
      textContent: 'The bar is the p95 against the 16.7 ms budget of 60 fps.',
    }),
  );
  section(
    host.panel,
    'Zdog',
    element('p', {
      className: 'hint',
      textContent:
        'Not measured: the Zdog copy was removed (#15) and only its frozen frames remain.',
    }),
  );

  let bench: Benchmark;
  let scene: Scene | undefined;
  function build() {
    scene?.destroy();
    bench = buildBenchmark({ count });
    scene = new Scene(bench.root);
    // The grid fitted into the frame.
    bench.camera.zoom = Math.min(FRAME.width / bench.width, FRAME.height / bench.height, 1);
    shapes.textContent = `${bench.drawables.toLocaleString('en')} shapes in the scene`;
    times.clear();
  }
  build();

  let time = 0;
  let shown = 0;
  const subscription = Ticker.shared.add((dt) => {
    try {
      if (host.animate) time += dt;
      const start = performance.now();
      bench.pose(time);
      // At rest WebGL2 draws nothing, so there is nothing to measure.
      if (scene && draw(scene, bench.camera, FRAME)) times.add(performance.now() - start);
      host.frame();
      const now = performance.now();
      if (now - shown < 250) return;
      shown = now;
      const summary = times.summary();
      if (!summary) return;
      mean.number.textContent = summary.mean.toFixed(1);
      p95.number.textContent = summary.p95.toFixed(1);
      fps.number.textContent = String(Math.floor(1000 / summary.mean));
      bar.style.width = `${Math.min(100, (summary.p95 / BUDGET) * 100)}%`;
      bar.classList.toggle('over', summary.p95 > BUDGET);
    } catch (error) {
      subscription.remove();
      host.error(error);
    }
  });
  const unobserve = pauseWhenOffscreen(subscription, canvas);
  return () => {
    unobserve();
    subscription.remove();
    scene?.destroy();
    draw.destroy();
  };
}
