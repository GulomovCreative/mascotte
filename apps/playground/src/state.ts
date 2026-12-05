/** What the page shows, kept in the address: `#example=pip&mode=view&renderer=webgl`. */
export interface State {
  readonly example: string;
  readonly mode: 'view' | 'compare';
  readonly renderer: 'webgl' | 'canvas';
}

/**
 * The state an address hash asks for, made valid: an unknown example becomes the first, and
 * `compare` only stays for an example that can be compared.
 */
export function readState(
  hash: string,
  examples: readonly { readonly id: string; readonly compare: boolean }[],
): State {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const example = examples.find((item) => item.id === params.get('example')) ?? examples[0];
  return {
    example: example?.id ?? '',
    mode: params.get('mode') === 'compare' && example?.compare ? 'compare' : 'view',
    renderer: params.get('renderer') === 'canvas' ? 'canvas' : 'webgl',
  };
}

/** The address hash of a state. */
export function writeState(state: State): string {
  return `#${new URLSearchParams({ ...state }).toString()}`;
}
