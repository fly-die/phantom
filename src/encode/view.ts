import './view.css';
import { renderFrequencyAxis } from '../decode/axis';
import type { Layout, Picture } from '../dsp/picture';
import type { FrequencyRange } from '../dsp/scale';
import { el, railSection, range, segmented } from '../ui/dom';
import { paintPicture } from './paint';
import { DEFAULT_PREPROCESS, preprocess, type Preprocess } from './preprocess';
import { drawImage, drawText, pictureFromCanvas, SOURCE_HEIGHT, SOURCE_WIDTH, sourceCanvas } from './source';
import { Superseded, Synth } from './synth';
import type { Method, SynthResult } from './synth-types';

type Source = 'text' | 'image';

const SAMPLE_RATE = 44_100;

interface EncodeState {
  source: Source;
  text: string;
  preprocess: Preprocess;
  range: FrequencyRange;
  duration: number;
  method: Method;
  iterations: number;
}

/** Encode view: a picture in, a sound whose spectrogram shows the picture out. */
export function mountEncode(host: HTMLElement): void {
  const state: EncodeState = {
    source: 'text',
    text: 'FLYNN',
    preprocess: { ...DEFAULT_PREPROCESS },
    range: { min: 200, max: 16_000, scale: 'log' },
    duration: 8,
    method: 'additive',
    iterations: 50,
  };

  const source = sourceCanvas();
  let raw: Picture | null = null;
  let processed: Picture | null = null;
  let result: SynthResult | null = null;
  const synth = new Synth();

  const sourceView = el('canvas', { class: 'picture', role: 'img', 'aria-label': 'Source picture after preprocessing' });
  const resultView = el('canvas', { class: 'picture', role: 'img', 'aria-label': 'Spectrogram of the encoded sound' });
  sourceView.width = resultView.width = SOURCE_WIDTH;
  sourceView.height = resultView.height = SOURCE_HEIGHT;
  const axis = el('div', { class: 'axis axis--frequency', 'aria-hidden': 'true' });
  const status = el('p', { class: 'encode-status', role: 'status' });

  // A / Source
  const textInput = el('input', { class: 'field__input', id: 'encode-text', value: state.text, maxlength: '40', autocomplete: 'off' });
  const textFields = el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['Text']), textInput]);
  const imageInput = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'encode-image' });
  const imageName = el('p', { class: 'meta' }, ['PNG, JPEG or WebP']);
  const imageFields = el('div', { class: 'rail__section' }, [
    imageInput,
    el('label', { class: 'button button--secondary file-button', for: 'encode-image' }, ['Choose image']),
    imageName,
  ]);
  let image: ImageBitmap | null = null;
  const sourceControl = segmented<Source>(
    'Source',
    [
      { value: 'image', label: 'Image' },
      { value: 'text', label: 'Text' },
    ],
    state.source,
    (value) => {
      state.source = value;
      void refreshSource();
    },
  );

  // B / Preprocess
  const contrast = range({
    label: 'Contrast',
    min: 0.5,
    max: 3,
    step: 0.05,
    value: state.preprocess.contrast,
    format: (value) => value.toFixed(2),
    onInput: (value) => {
      state.preprocess.contrast = value;
      refreshProcessed();
    },
  });
  const gamma = range({
    label: 'Gamma',
    min: 0.3,
    max: 3,
    step: 0.05,
    value: state.preprocess.gamma,
    format: (value) => value.toFixed(2),
    onInput: (value) => {
      state.preprocess.gamma = value;
      refreshProcessed();
    },
  });
  let thresholdLevel = 0.5;
  const threshold = range({
    label: 'Threshold',
    min: 0.05,
    max: 0.95,
    step: 0.01,
    value: thresholdLevel,
    format: (value) => value.toFixed(2),
    onInput: (value) => {
      thresholdLevel = value;
      if (state.preprocess.threshold !== null) state.preprocess.threshold = value;
      refreshProcessed();
    },
  });
  const thresholdOn = el('input', { type: 'checkbox' });
  const invert = el('input', { type: 'checkbox' });
  const thresholdSlider = threshold.element.querySelector('input')!;
  thresholdSlider.disabled = true;
  thresholdOn.addEventListener('change', () => {
    state.preprocess.threshold = thresholdOn.checked ? thresholdLevel : null;
    thresholdSlider.disabled = !thresholdOn.checked;
    refreshProcessed();
  });
  invert.addEventListener('change', () => {
    state.preprocess.invert = invert.checked;
    refreshProcessed();
  });

  const rail = el('div', { class: 'rail' }, [
    railSection('A', 'Source', [sourceControl.element, textFields, imageFields]),
    railSection('B', 'Preprocess', [
      contrast.element,
      gamma.element,
      el('label', { class: 'field field--inline' }, [thresholdOn, 'Pure black and white']),
      threshold.element,
      el('label', { class: 'field field--inline' }, [invert, 'Invert']),
    ]),
  ]);

  const stage = el('div', { class: 'stage' }, [
    el('div', { class: 'compare' }, [
      el('figure', { class: 'panel' }, [
        el('figcaption', { class: 'panel__head' }, [
          el('h2', { class: 'panel__title' }, [el('span', { class: 'panel__numeral' }, ['01']), 'Source']),
          el('span', { class: 'meta' }, [`${SOURCE_WIDTH} × ${SOURCE_HEIGHT} px`]),
        ]),
        el('div', { class: 'plot' }, [el('div', { class: 'plot__frame' }, [sourceView])]),
      ]),
      el('figure', { class: 'panel' }, [
        el('figcaption', { class: 'panel__head' }, [
          el('h2', { class: 'panel__title' }, [el('span', { class: 'panel__numeral' }, ['02']), 'Spectrogram']),
          el('span', { class: 'meta' }, ['FFT 2048, Hann, 75% overlap']),
        ]),
        el('div', { class: 'plot' }, [axis, el('div', { class: 'plot__frame' }, [resultView])]),
      ]),
    ]),
    status,
  ]);
  host.append(el('div', { class: 'workbench' }, [rail, stage]));

  const showSourceFields = (): void => {
    textFields.hidden = state.source !== 'text';
    imageFields.hidden = state.source !== 'image';
  };

  let synthTimer = 0;
  const scheduleSynth = (): void => {
    clearTimeout(synthTimer);
    synthTimer = window.setTimeout(() => void runSynth(), 250);
  };

  const runSynth = async (): Promise<void> => {
    if (!processed) return;
    const layout: Layout = { range: { ...state.range }, duration: state.duration, sampleRate: SAMPLE_RATE };
    const picture: Picture = { ...processed, amplitudes: processed.amplitudes.slice() };
    status.textContent = 'Encoding';
    try {
      result = await synth.run(
        {
          method: state.method,
          picture,
          layout,
          iterations: state.iterations,
          previewWidth: SOURCE_WIDTH,
          previewHeight: SOURCE_HEIGHT,
        },
        (value) => {
          status.textContent = `Encoding ${Math.round(value * 100)}%`;
        },
      );
      paintPicture(resultView, result.preview);
      status.textContent = `${state.duration.toFixed(1)} s of sound, made in ${result.seconds.toFixed(1)} s`;
    } catch (error) {
      if (error instanceof Superseded) return;
      status.textContent = `Could not encode: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const refreshProcessed = (): void => {
    if (!raw) return;
    processed = { ...raw, amplitudes: preprocess(raw.amplitudes, state.preprocess) };
    paintPicture(sourceView, processed);
    scheduleSynth();
  };

  const refreshSource = async (): Promise<void> => {
    showSourceFields();
    if (state.source === 'text') await drawText(source, state.text);
    else if (image) drawImage(source, image);
    else await drawText(source, '');
    raw = pictureFromCanvas(source);
    refreshProcessed();
  };

  textInput.addEventListener('input', () => {
    state.text = textInput.value;
    void refreshSource();
  });
  imageInput.addEventListener('change', async () => {
    const file = imageInput.files?.[0];
    if (!file) return;
    try {
      image = await createImageBitmap(file);
      imageName.textContent = file.name;
      imageName.classList.add('meta--plain');
    } catch {
      imageName.textContent = 'That file is not an image this browser can read.';
    }
    void refreshSource();
  });

  renderFrequencyAxis(axis, state.range);
  new MutationObserver(() => {
    if (processed) paintPicture(sourceView, processed);
    if (result) paintPicture(resultView, result.preview);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  void refreshSource();
}
