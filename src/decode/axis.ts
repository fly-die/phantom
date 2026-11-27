import { axisTicks, type FrequencyRange } from '../dsp/scale';
import { el } from '../ui/dom';

/** Fills `axis` with frequency labels for `range`, positioned from the bottom. */
export function renderFrequencyAxis(axis: HTMLElement, range: FrequencyRange): void {
  axis.replaceChildren(
    ...axisTicks(range).map((tick) => {
      const label = el('span', { class: 'axis__tick' }, [tick.label]);
      label.style.bottom = `${tick.position * 100}%`;
      return label;
    }),
  );
}

/** Labels for a time axis that ends now, `seconds` long. */
export function renderTimeAxis(axis: HTMLElement, seconds: number, steps = 4): void {
  const labels: string[] = [];
  for (let step = steps; step > 0; step--) {
    const value = (seconds * step) / steps;
    labels.push(`-${value >= 10 ? Math.round(value) : value.toFixed(1)} s`);
  }
  labels.push('now');
  axis.replaceChildren(...labels.map((label) => el('span', {}, [label])));
}
