type Attributes = Record<string, string>;

/** Small helper to build elements without a framework. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

/** A lettered group of controls in the left rail. */
export function railSection(letter: string, title: string, children: Node[]): HTMLElement {
  return el('section', { class: 'rail__section' }, [
    el('h2', { class: 'rail__title' }, [`${letter} / ${title}`]),
    ...children,
  ]);
}

export interface Choice<T extends string> {
  value: T;
  label: string;
}

/**
 * A row of buttons where exactly one is pressed. Returns the group and a
 * setter that changes the pressed one without firing `onChange`.
 */
export function segmented<T extends string>(
  label: string,
  choices: Choice<T>[],
  value: T,
  onChange: (value: T) => void,
): { element: HTMLElement; set: (value: T) => void } {
  const buttons = choices.map((choice) => {
    const button = el('button', { class: 'segmented__button', type: 'button' }, [choice.label]);
    button.addEventListener('click', () => {
      set(choice.value);
      onChange(choice.value);
    });
    return button;
  });
  const set = (next: T): void => {
    choices.forEach((choice, index) => buttons[index]?.setAttribute('aria-pressed', String(choice.value === next)));
  };
  set(value);
  const element = el('div', { class: 'segmented', role: 'group', 'aria-label': label }, buttons);
  element.style.setProperty('--segments', String(choices.length));
  return { element, set };
}

export interface RangeOptions {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (value: number) => string;
  onInput: (value: number) => void;
}

/** A labelled slider that shows its value next to the label. */
export function range(options: RangeOptions): { element: HTMLElement; set: (value: number) => void } {
  const output = el('output', { class: 'range__value' });
  const input = el('input', {
    class: 'range__input',
    type: 'range',
    min: String(options.min),
    max: String(options.max),
    step: String(options.step),
  });
  const set = (value: number): void => {
    input.value = String(value);
    output.textContent = options.format(value);
  };
  input.addEventListener('input', () => {
    const value = Number(input.value);
    output.textContent = options.format(value);
    options.onInput(value);
  });
  set(options.value);
  const element = el('label', { class: 'range' }, [
    el('span', { class: 'range__head' }, [el('span', {}, [options.label]), output]),
    input,
  ]);
  return { element, set };
}

/** Starts a download of `blob` under `filename`. */
export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
