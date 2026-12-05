import { Scene, Ticker } from '@mascotte/engine';
import { pauseWhenOffscreen } from '@mascotte/player';
import { buildBenchmark } from '@mascotte/reference';
import { element, section, slider } from './controls.ts';
import { FrameTimes } from './measure.ts';
import { createDraw, guarded, type Host, messageOf } from './view.ts';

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
  return guarded((defer) => {
    const canvas = element('canvas', { className: 'scene' });
    const box = element('div', { className: 'frame' }, canvas);
    box.style.width = `${FRAME.width}px`;
    box.style.aspectRatio = `${FRAME.width} / ${FRAME.height}`;
    const figure = element('figure', { className: 'shot' }, box);
    host.stage.append(figure);
    defer(() => figure.remove());
    const draw = createDraw(canvas, host.renderer);
    defer(() => draw.destroy());
    const times = new FrameTimes();

    const value = (label: string) => {
      const number = element('strong', { textContent: '–' });
      const node = element(
        'div',
        { className: 'stat' },
        number,
        element('span', { className: 'stat-label' }, label),
      );
      return { number, node };
    };
    const mean = value('ms mean');
    const p95 = value('ms p95');
    const fps = value('fps at the mean');
    const bar = element('div', { className: 'budget-fill' });
    const shapes = element('p', { className: 'stat-line' });
    // A rebuild's error and a lost context each have a line, so one does not hide the other.
    const problem = element('p', { className: 'hint problem', role: 'status' });
    const lostLine = element('p', { className: 'hint problem', role: 'status' });
    const mascots = slider({
      label: 'Mascots',
      min: 1,
      max: 100,
      step: 1,
      value: count,
      format: (value) => String(value),
      onInput: (value) => rebuild(value),
    });
    section(host.panel, 'Load', mascots.node, shapes, problem, lostLine);
    section(
      host.panel,
      'Frame time, CPU',
      element('div', { className: 'stats' }, mean.node, p95.node, fps.node),
      element('div', { className: 'budget', title: '60 fps budget: 16.7 ms' }, bar),
      element('p', {
        className: 'hint',
        textContent: 'The bar is the p95; the mark in its middle is the 16.7 ms budget of 60 fps.',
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

    /** The mascots' grid fitted into the frame, in a scene of its own. */
    const build = (n: number) => {
      const bench = buildBenchmark({ count: n });
      bench.camera.zoom = Math.min(FRAME.width / bench.width, FRAME.height / bench.height, 1);
      return { bench, scene: new Scene(bench.root) };
    };
    let shown = build(count);
    defer(() => shown.scene.destroy());
    const describe = () => {
      shapes.textContent = `${shown.bench.drawables.toLocaleString('en')} shapes in the scene`;
    };
    describe();
    // A new load is built before the old one goes: if it fails, the old one keeps running.
    function rebuild(n: number) {
      let next: ReturnType<typeof build>;
      try {
        next = build(n);
      } catch (error) {
        mascots.set(count);
        problem.textContent = `${n} mascots: ${messageOf(error)}`;
        return;
      }
      shown.scene.destroy();
      shown = next;
      count = n;
      problem.textContent = '';
      describe();
      times.clear();
    }

    let time = 0;
    let updated = 0;
    const subscription = Ticker.shared.add((dt) => {
      try {
        if (host.animate) time += dt;
        const start = performance.now();
        shown.bench.pose(time);
        // At rest WebGL2 draws nothing, so there is nothing to measure.
        const drawn = draw(shown.scene, shown.bench.camera, FRAME);
        if (drawn) times.add(performance.now() - start);
        const lost = !drawn && draw.lost ? 'The WebGL2 context is lost: nothing is drawn.' : '';
        if (lostLine.textContent !== lost) lostLine.textContent = lost;
        host.frame();
        const now = performance.now();
        if (now - updated < 250) return;
        updated = now;
        const summary = times.summary();
        if (!summary) return;
        mean.number.textContent = summary.mean.toFixed(1);
        p95.number.textContent = summary.p95.toFixed(1);
        fps.number.textContent = String(Math.floor(1000 / summary.mean));
        // The bar runs to twice the budget and stops there, so an overrun up to 2× shows how far
        // it goes; the CSS budget mark at 50% depends on this factor of 2.
        bar.style.width = `${Math.min(100, (summary.p95 / (2 * BUDGET)) * 100)}%`;
      } catch (error) {
        subscription.remove();
        host.error(error);
      }
    });
    defer(() => subscription.remove());
    defer(pauseWhenOffscreen(subscription, canvas));
  });
}
