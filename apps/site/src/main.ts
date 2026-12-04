import { Ticker } from '@mascotte/engine';
import { bindTickerToPage, Player, type PlayerOptions } from '@mascotte/player';
import { gloopDocument, misoDocument, pipDocument } from '@mascotte/reference';

// One frame loop for every mascot on the page: it stops while the tab is hidden and while the
// visitor asks for reduced motion.
bindTickerToPage(Ticker.shared);

/** The reference mascots, and the inputs the pointer drives on each. */
const mascots: Record<string, { document: () => unknown; options: PlayerOptions }> = {
  pip: {
    document: pipDocument,
    options: { pointer: { hover: 'hover', click: 'poke' }, gaze: 'gaze' },
  },
  gloop: { document: () => gloopDocument, options: { pointer: { click: 'poke' } } },
  miso: { document: () => misoDocument, options: { pointer: { click: 'poke' }, gaze: 'gaze' } },
};

/** Plays a mascot on the figure's canvas; one that cannot start says why in its place. */
function start(figure: HTMLElement): Player | null {
  const canvas = figure.querySelector('canvas');
  const mascot = mascots[figure.dataset.mascot ?? ''];
  if (!canvas || !mascot) throw new Error(`No canvas or mascot for ${figure.dataset.mascot}.`);
  try {
    return new Player(canvas, mascot.document(), { ...mascot.options, turn: { settle: 0.5 } });
  } catch (error) {
    console.error(error);
    const message = document.createElement('p');
    message.className = 'failed';
    message.textContent = `This mascot could not start: ${error instanceof Error ? error.message : error}`;
    canvas.replaceWith(message);
    return null;
  }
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
  for (const button of figure.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    button.addEventListener('click', () => {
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
            .then((blob) => download(blob, `${figure.dataset.mascot}.png`), console.error);
          break;
      }
    });
  }
}

for (const figure of document.querySelectorAll<HTMLElement>('[data-mascot]')) {
  const player = start(figure);
  if (!player) continue;
  swatches(figure, player);
  actions(figure, player);
}
