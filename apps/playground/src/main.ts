import { Ticker } from '@mascotte/engine';
import { bindTickerToPage } from '@mascotte/player';
import { mountBenchmark } from './benchmark.ts';
import { mountCompare } from './compare.ts';
import { button, element, segmented } from './controls.ts';
import { type Example, examples } from './examples.ts';
import { type Host, mountPlayer, mountScene } from './view.ts';

// One frame loop per page: it pauses while the tab is hidden. The playground is a debugging
// tool, so `prefers-reduced-motion` does not stop the animation here.
bindTickerToPage(Ticker.shared, { reducedMotion: 'ignore' });

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`No element #${id}`);
  return node as T;
}

const nav = byId<HTMLElement>('examples');
const title = byId<HTMLHeadingElement>('title');
const note = byId<HTMLParagraphElement>('note');
const switches = byId<HTMLElement>('switches');
const stage = byId<HTMLElement>('stage');
const panel = byId<HTMLElement>('panel');

/** What the page shows, kept in the address: `#example=pip&mode=view&renderer=webgl`. */
interface State {
  example: string;
  mode: 'view' | 'compare';
  renderer: 'webgl' | 'canvas';
}

function readState(): State {
  const params = new URLSearchParams(location.hash.slice(1));
  return {
    example: params.get('example') ?? '',
    mode: params.get('mode') === 'compare' ? 'compare' : 'view',
    renderer: params.get('renderer') === 'canvas' ? 'canvas' : 'webgl',
  };
}

function go(change: Partial<State>): void {
  location.hash = new URLSearchParams({ ...readState(), ...change }).toString();
}

const groups = new Map<string, Example[]>();
for (const example of examples)
  groups.set(example.group, [...(groups.get(example.group) ?? []), example]);
for (const [group, items] of groups) {
  nav.append(element('h2', {}, group));
  for (const example of items) {
    const link = element('a', { href: `#example=${example.id}`, textContent: example.title });
    link.dataset.id = example.id;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      go({ example: example.id });
    });
    nav.append(link);
  }
}

let animate = true;
let frames = 0;
let fpsStart = performance.now();
const fps = element('span', { className: 'fps' });

/** Shows an error in place of the example and logs it. */
function showError(error: unknown): void {
  console.error(error);
  fps.textContent = 'error';
  stage.replaceChildren(
    element('pre', {
      className: 'error',
      textContent: error instanceof Error ? (error.stack ?? error.message) : String(error),
    }),
  );
}

const host: Host = {
  stage,
  panel,
  renderer: 'webgl',
  get animate() {
    return animate;
  },
  frame() {
    frames += 1;
    const now = performance.now();
    if (now - fpsStart >= 500) {
      fps.textContent = `${Math.round((frames * 1000) / (now - fpsStart))} fps`;
      frames = 0;
      fpsStart = now;
    }
  },
  error: showError,
};

function mount(example: Example, state: State): () => void {
  const at = { ...host, renderer: state.renderer };
  if (example.kind === 'benchmark') return mountBenchmark(at);
  if (example.kind === 'player') return mountPlayer(example, at);
  if (state.mode === 'compare' && example.zdog) return mountCompare(example, at);
  return mountScene(example, at);
}

let unmount: (() => void) | undefined;

function show(): void {
  unmount?.();
  unmount = undefined;
  stage.replaceChildren();
  panel.replaceChildren();
  switches.replaceChildren();
  fps.textContent = '';

  const state = readState();
  const example = examples.find((item) => item.id === state.example) ?? examples[0];
  if (!example) return;
  if (example.id !== state.example && state.example) {
    console.warn(`Example "${state.example}" not found, showing "${example.id}".`);
  }
  title.textContent = example.title;
  note.textContent = example.note;
  document.title = `${example.title} · Mascotte playground`;
  for (const link of nav.querySelectorAll('a')) {
    if (link.dataset.id === example.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const comparing = state.mode === 'compare' && example.kind === 'scene' && example.zdog;
  if (example.kind === 'scene' && example.zdog) {
    segmented(
      switches,
      [
        { value: 'view', label: 'Live' },
        { value: 'compare', label: 'Compare with Zdog' },
      ],
      state.mode,
      (mode) => go({ mode }),
    );
  }
  segmented(
    switches,
    [
      { value: 'webgl', label: 'WebGL2' },
      { value: 'canvas', label: 'Canvas 2D' },
    ],
    state.renderer,
    (renderer) => go({ renderer }),
  );
  if (!comparing) {
    const play = button(animate ? 'Pause' : 'Play', () => {
      animate = !animate;
      play.textContent = animate ? 'Pause' : 'Play';
      play.setAttribute('aria-pressed', String(!animate));
    });
    play.setAttribute('aria-pressed', String(!animate));
    switches.append(play, fps);
  }

  try {
    unmount = mount(example, state);
  } catch (error) {
    showError(error);
  }
}

window.addEventListener('hashchange', show);
show();
