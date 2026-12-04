import type { Inputs, InputType } from '@mascotte/engine';
import type { MascotDocument } from '@mascotte/format';

/** A slider for one of the document's shape parameters. */
export interface ParamControl {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly description: string | undefined;
}

/**
 * The document's shape parameters as sliders. A missing bound is made from the default: the
 * lower one is the least of 0, the default and one below the upper bound; the upper one the
 * greatest of one above the lower bound and twice the default's size. A positive default
 * without a lower bound counts from 0 but never reaches it (a size of 0 is seldom valid): it
 * stops a step above, whatever the upper bound.
 * Whole numbers over a range of 2 or more step by 1, others by a hundredth of the range; equal
 * bounds give a fixed slider.
 */
export function paramControls(document: MascotDocument): ParamControl[] {
  return Object.entries(document.params ?? {}).map(([name, param]) => {
    const value = param.default;
    const positive = param.min === undefined && value > 0;
    let min =
      param.min ?? (positive ? 0 : Math.min(0, value, (param.max ?? Number.POSITIVE_INFINITY) - 1));
    const max = param.max ?? Math.max(min + 1, Math.abs(value) * 2);
    const whole = [min, max, value].every(Number.isInteger) && max - min >= 2;
    const step = max > min ? (whole ? 1 : (max - min) / 100) : 1;
    if (positive) min = Math.min(step, value);
    return { name, min, max, step, value, description: param.description };
  });
}

/** The inputs its machines declared, in their order: a switch, a number or a button each. */
export function inputControls(
  inputs: Pick<Inputs, 'names' | 'typeOf'>,
): { name: string; type: InputType }[] {
  return inputs.names.map((name) => ({ name, type: inputs.typeOf(name) as InputType }));
}

/** Each palette with the colors of its roles over the base, for a swatch. */
export function paletteSwatches(document: MascotDocument): { name: string; colors: string[] }[] {
  const palettes = Object.entries(document.palettes ?? {});
  const base = palettes[0]?.[1] ?? {};
  return palettes.map(([name, colors]) => ({
    name,
    colors: Object.values({ ...base, ...colors }),
  }));
}

/* DOM helpers for the panel. */

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A titled section of the panel. */
export function section(panel: HTMLElement, title: string, ...children: Node[]): HTMLElement {
  const node = element('section', { className: 'section' }, element('h3', {}, title), ...children);
  panel.append(node);
  return node;
}

export function button(
  label: string,
  onClick: () => void,
  className = 'button',
): HTMLButtonElement {
  const node = element('button', { type: 'button', className, textContent: label });
  node.addEventListener('click', onClick);
  return node;
}

/** A labelled range with its value shown; `set` moves it without calling `onInput`. */
export function slider(options: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format?: (value: number) => string;
  title?: string;
  disabled?: boolean;
  onInput: (value: number) => void;
}): { node: HTMLElement; set(value: number): void } {
  const format = options.format ?? ((value: number) => String(Math.round(value * 100) / 100));
  const input = element('input', {
    type: 'range',
    min: String(options.min),
    max: String(options.max),
    step: String(options.step),
    value: String(options.value),
    disabled: options.disabled ?? false,
  });
  const output = element('output', { textContent: format(options.value) });
  input.addEventListener('input', () => {
    output.textContent = format(input.valueAsNumber);
    options.onInput(input.valueAsNumber);
  });
  const node = element(
    'label',
    { className: 'row', title: options.title ?? '' },
    element('span', {}, options.label),
    input,
    output,
  );
  return {
    node,
    set(value) {
      input.value = String(value);
      output.textContent = format(value);
    },
  };
}

/** A labelled checkbox. */
export function toggle(
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
): { node: HTMLElement; input: HTMLInputElement } {
  const input = element('input', { type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return {
    node: element('label', { className: 'row check' }, input, element('span', {}, label)),
    input,
  };
}

/** A row of buttons of which one is pressed; returns a function that presses another. */
export function segmented<T extends string>(
  parent: HTMLElement,
  options: readonly { value: T; label: string; disabled?: boolean; title?: string }[],
  value: T,
  onChange: (value: T) => void,
): (value: T) => void {
  const group = element('div', { className: 'segmented', role: 'group' });
  const press = (next: T) => {
    for (const child of group.children) {
      child.setAttribute('aria-pressed', String((child as HTMLElement).dataset.value === next));
    }
  };
  for (const option of options) {
    const node = button(option.label, () => onChange(option.value), '');
    node.dataset.value = option.value;
    node.disabled = option.disabled ?? false;
    node.title = option.title ?? '';
    group.append(node);
  }
  press(value);
  parent.append(group);
  return press;
}
