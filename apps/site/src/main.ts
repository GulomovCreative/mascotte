import { bindTickerToPage, Player, type PlayerOptions, Ticker } from '@mascotte/player';
import { gloopDocument, misoDocument, pipDocument } from '@mascotte/reference';

// One frame loop for every mascot on the page: it stops while the tab is hidden and while the
// visitor asks for reduced motion, until they choose to play the mascots anyway. The notes say
// why the mascots stand still and offer that choice.
let unbind = bindTickerToPage(Ticker.shared);
let playAnyway = false;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motionNotes = document.querySelectorAll<HTMLElement>('.motion');
const syncMotionNotes = () => {
  for (const note of motionNotes) note.hidden = playAnyway || !reducedMotion.matches;
};
reducedMotion.addEventListener('change', syncMotionNotes);
for (const button of document.querySelectorAll('.motion button')) {
  button.addEventListener('click', () => {
    unbind();
    unbind = bindTickerToPage(Ticker.shared, { reducedMotion: 'ignore' });
    playAnyway = true;
    syncMotionNotes();
  });
}
syncMotionNotes();

/** The reference mascots, and the inputs the pointer drives on each. */
const mascots: Record<string, { document: () => unknown; options: PlayerOptions }> = {
  pip: {
    document: pipDocument,
    options: { pointer: { hover: 'hover', click: 'poke' }, gaze: 'gaze' },
  },
  gloop: { document: () => gloopDocument, options: { pointer: { click: 'poke' } } },
  miso: { document: () => misoDocument, options: { pointer: { click: 'poke' }, gaze: 'gaze' } },
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Plays a mascot on the figure's canvas. */
function start(figure: HTMLElement): Player {
  const canvas = figure.querySelector('canvas');
  const mascot = mascots[figure.dataset.mascot ?? ''];
  if (!canvas || !mascot) throw new Error(`No canvas or mascot for "${figure.dataset.mascot}".`);
  const player = new Player(canvas, mascot.document(), {
    ...mascot.options,
    turn: { settle: 0.5 },
  });
  // The player blocks every touch gesture; let a vertical swipe scroll the page, so a stack of
  // mascots on a phone does not trap it. A sideways drag still turns the mascot.
  canvas.style.touchAction = 'pan-y';
  return player;
}

/** Says in the figure why its mascot could not start, in place of its canvas. */
function showFailure(figure: HTMLElement, error: unknown): void {
  console.error(error);
  const text = document.createElement('p');
  text.className = 'failed';
  text.textContent = `This mascot could not start: ${message(error)}`;
  const canvas = figure.querySelector('canvas');
  if (canvas) canvas.replaceWith(text);
  else figure.prepend(text);
}

/** A round button per palette, filled with the palette's first color, that recolors the mascot. */
function swatches(figure: HTMLElement, player: Player): void {
  const list = figure.querySelector('.swatches');
  if (!list || player.palettes.length < 2) return;
  for (const name of player.palettes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.style.setProperty(
      '--swatch',
      Object.values(player.document.palettes?.[name] ?? {})[0] ?? 'transparent',
    );
    button.setAttribute('aria-pressed', String(name === player.palette));
    button.addEventListener('click', () => {
      player.setPalette(name);
      player.render(); // the new colors show while the loop is paused too
      for (const other of list.children) {
        other.setAttribute('aria-pressed', String(other === button));
      }
    });
    list.append(button);
  }
}

/** Saves a blob as a file. */
function download(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // Some browsers drop a download whose URL goes at once.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** The buttons of the live example: each calls the player as its code sample shows. */
function actions(figure: HTMLElement, player: Player): void {
  const status = figure.querySelector('.status');
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  for (const button of figure.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    button.addEventListener('click', () => {
      say('');
      switch (button.dataset.action) {
        case 'poke':
          player.inputs.fire('poke');
          break;
        case 'pause':
          if (player.playing) player.pause();
          else player.play();
          button.textContent = player.playing ? 'Pause' : 'Play';
          break;
        case 'png':
          player
            .exportFrame({ pixelRatio: 2 })
            .then((blob) => download(blob, `${figure.dataset.mascot}.png`))
            .catch((error: unknown) => {
              console.error(error);
              say(`Could not save the frame: ${message(error)}`);
            });
          break;
      }
    });
  }
}

// Each mascot on its own: one that fails does not stop the others.
for (const figure of document.querySelectorAll<HTMLElement>('[data-mascot]')) {
  try {
    const player = start(figure);
    swatches(figure, player);
    actions(figure, player);
  } catch (error) {
    showFailure(figure, error);
  }
}
