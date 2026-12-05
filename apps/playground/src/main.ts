import { Ticker } from '@mascotte/engine';
import { bindTickerToPage } from '@mascotte/player';
import { mountBenchmark } from './benchmark.ts';
import { mountCompare } from './compare.ts';
import { button, element, segmented } from './controls.ts';
import { type Example, examples } from './examples.ts';
import { readState, type State, writeState } from './state.ts';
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
const picker = byId<HTMLSelectElement>('picker');
const title = byId<HTMLHeadingElement>('title');
const note = byId<HTMLParagraphElement>('note');
const switches = byId<HTMLElement>('switches');
const stage = byId<HTMLElement>('stage');
const panel = byId<HTMLElement>('panel');

const choices = examples.map((example) => ({
  id: example.id,
  compare: example.kind === 'scene' && example.zdog,
}));

function go(change: Partial<State>): void {
  location.hash = writeState({ ...readState(location.hash, choices), ...change });
}

const groups = new Map<string, Example[]>();
for (const example of examples)
  groups.set(example.group, [...(groups.get(example.group) ?? []), example]);
// The list, and the same list as a select for narrow screens.
for (const [group, items] of groups) {
  nav.append(element('h2', {}, group));
  picker.append(
    element(
      'optgroup',
      { label: group },
      ...items.map((example) =>
        element('option', { value: example.id, textContent: example.title }),
      ),
    ),
  );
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
picker.addEventListener('change', () => go({ example: picker.value }));

let animate = true;
let frames = 0;
let fpsStart = performance.now();
const fps = element('span', { className: 'fps' });

/**
 * Shows an error in place of the example and logs it; where WebGL2 failed, offers Canvas 2D.
 */
function showError(error: unknown): void {
  console.error(error);
  fps.textContent = 'error';
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  stage.replaceChildren(element('pre', { className: 'error', textContent: text }));
  if (readState(location.hash, choices).renderer === 'webgl' && /WebGL/.test(text)) {
    stage.append(
      element(
        'p',
        { className: 'buttons' },
        'WebGL2 could not draw here.',
        button('Use Canvas 2D', () => go({ renderer: 'canvas' })),
      ),
    );
  }
}

function countFrame(): void {
  frames += 1;
  const now = performance.now();
  if (now - fpsStart >= 500) {
    fps.textContent = `${Math.round((frames * 1000) / (now - fpsStart))} fps`;
    frames = 0;
    fpsStart = now;
  }
}

function mount(example: Example, state: State): () => void {
  const at: Host = {
    stage,
    panel,
    renderer: state.renderer,
    // A getter, read every frame: the switch changes it while the example runs.
    get animate() {
      return animate;
    },
    frame: countFrame,
    error: showError,
  };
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

  const state = readState(location.hash, choices);
  const example = examples.find((item) => item.id === state.example);
  if (!example) return;
  // An unknown example or mode is replaced in the address too, without a history entry.
  const hash = writeState(state);
  if (location.hash !== hash) history.replaceState(null, '', hash);
  title.textContent = example.title;
  note.textContent = example.note;
  document.title = `${example.title}, Mascotte playground`;
  picker.value = example.id;
  for (const link of nav.querySelectorAll('a')) {
    if (link.dataset.id === example.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const comparing = state.mode === 'compare';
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
    // The example undid what it had made; its half-built controls go too.
    panel.replaceChildren();
    showError(error);
  }
}

window.addEventListener('hashchange', show);
show();
