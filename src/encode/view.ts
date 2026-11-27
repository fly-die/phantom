import './view.css';
import { renderFrequencyAxis } from '../decode/axis';
import type { Layout, Picture } from '../dsp/picture';
import { formatHz, type AxisScale, type FrequencyRange } from '../dsp/scale';
import { encodeWav } from '../dsp/wav';
import { download, el, railSection, range, segmented } from '../ui/dom';
import { Drawing, type Tool } from './draw';
import { paintPicture } from './paint';
import { drawQrCode, drawSketch } from './presets';
import { Player } from './player';
import { DEFAULT_PREPROCESS, preprocess, type Preprocess } from './preprocess';
import { clearToPaper, drawImage, drawText, pictureFromCanvas, SOURCE_HEIGHT, SOURCE_WIDTH, sourceCanvas } from './source';
import { Superseded, Synth } from './synth';
import type { Method, SynthResult } from './synth-types';

type Source = 'text' | 'image' | 'draw';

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
  const player = new Player();
  const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>';
  const stopIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" fill="currentColor"/></svg>';
  const play = el('button', { class: 'play', type: 'button', 'aria-label': 'Play', disabled: '' });
  play.innerHTML = playIcon;
  const elapsed = el('span', {}, ['00.0']);
  const total = el('span', { class: 'timecode__total' }, ['/08.0']);
  const fill = el('div', { class: 'progress__fill' });
  const playhead = el('div', { class: 'playhead', hidden: '' });
  const exportWav = el('button', { class: 'button button--signal', type: 'button', disabled: '' }, ['Export WAV']);
  const exportMeta = el('span', { class: 'meta' }, ['16-bit, 44.1 kHz']);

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
  let image: CanvasImageSource & { width: number; height: number } | null = null;
  const drawing = new Drawing();
  const undo = el('button', { class: 'button button--secondary', type: 'button' }, ['Undo']);
  const clear = el('button', { class: 'button button--secondary', type: 'button' }, ['Clear']);
  const toolControl = segmented<Tool>(
    'Tool',
    [
      { value: 'brush', label: 'Brush' },
      { value: 'eraser', label: 'Eraser' },
    ],
    drawing.tool,
    (value) => {
      drawing.tool = value;
    },
  );
  const brushSize = range({
    label: 'Size',
    min: 2,
    max: 48,
    step: 1,
    value: drawing.size,
    format: (value) => `${value} px`,
    onInput: (value) => {
      drawing.size = value;
    },
  });
  const drawFields = el('div', { class: 'rail__section' }, [
    toolControl.element,
    brushSize.element,
    el('div', { class: 'button-row' }, [undo, clear]),
    el('p', { class: 'meta' }, ['Draw on the source picture']),
  ]);
  const sourceControl = segmented<Source>(
    'Source',
    [
      { value: 'image', label: 'Image' },
      { value: 'text', label: 'Text' },
      { value: 'draw', label: 'Draw' },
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

  // C / Mapping
  const duration = range({
    label: 'Duration',
    min: 2,
    max: 30,
    step: 0.5,
    value: state.duration,
    format: (value) => `${value.toFixed(1)} s`,
    onInput: (value) => {
      state.duration = value;
      scheduleSynth();
    },
  });
  const frequencyField = (id: string, value: number): HTMLInputElement => {
    const input = el('input', { class: 'field__input', id, type: 'number', min: '20', max: '22000', step: '10', inputmode: 'numeric' });
    input.value = String(value);
    return input;
  };
  const low = frequencyField('encode-low', state.range.min);
  const high = frequencyField('encode-high', state.range.max);
  const rangeNote = el('p', { class: 'meta' });
  const scaleControl = segmented<AxisScale>(
    'Frequency axis',
    [
      { value: 'log', label: 'Log' },
      { value: 'linear', label: 'Linear' },
    ],
    state.range.scale,
    (value) => {
      state.range.scale = value;
      refreshMapping();
    },
  );
  const readRange = (): void => {
    const min = Math.round(Number(low.value));
    const max = Math.round(Number(high.value));
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 20 || max > 22_000 || max - min < 200) {
      rangeNote.textContent = 'Use 20 Hz to 22 kHz, at least 200 Hz apart.';
      return;
    }
    state.range.min = min;
    state.range.max = max;
    refreshMapping();
  };
  low.addEventListener('change', readRange);
  high.addEventListener('change', readRange);
  const phonePreset = el('button', { class: 'button button--secondary', type: 'button' }, ['Phone speaker']);
  phonePreset.title = 'Fits what a phone speaker can play: 1 to 12 kHz, pure black and white, 8 s';
  phonePreset.addEventListener('click', () => applyPhonePreset());

  // D / Synthesis
  const iterations = range({
    label: 'Iterations',
    min: 10,
    max: 100,
    step: 5,
    value: state.iterations,
    format: (value) => String(value),
    onInput: (value) => {
      state.iterations = value;
      scheduleSynth();
    },
  });
  const methodChoice = (value: Method, title: string, detail: string): HTMLElement => {
    const radio = el('input', { type: 'radio', name: 'encode-method', value });
    radio.checked = state.method === value;
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.method = value;
      iterations.element.hidden = value !== 'griffin-lim';
      scheduleSynth();
    });
    return el('label', { class: 'choice' }, [radio, el('span', {}, [title, el('span', { class: 'choice__detail' }, [detail])])]);
  };
  iterations.element.hidden = state.method !== 'griffin-lim';

  const preset = (numeral: string, title: string, detail: string, apply: () => void): HTMLButtonElement => {
    const button = el('button', { class: 'preset', type: 'button' }, [
      el('span', { class: 'preset__numeral', 'aria-hidden': 'true' }, [numeral]),
      el('span', { class: 'preset__title' }, [title]),
      el('span', { class: 'preset__detail' }, [detail]),
    ]);
    button.addEventListener('click', apply);
    return button;
  };
  const presetRow = el('div', { class: 'presets' }, [
    preset('01', 'Text: FLYNN', 'The demo. Reads through a phone speaker.', () => {
      state.text = 'FLYNN';
      textInput.value = 'FLYNN';
      setSource('text');
      applyPhonePreset();
    }),
    preset('02', 'QR code', 'Scans from the decoded picture.', () => {
      const canvas = sourceCanvas();
      drawQrCode(canvas, 'https://phantom.flynndiener.ch');
      image = canvas;
      imageName.textContent = 'QR code for phantom.flynndiener.ch';
      imageName.classList.add('meta--plain');
      // Square modules need a linear axis; a log axis squeezes the bottom rows.
      setMapping({ min: 1000, max: 15_000, scale: 'linear' }, 10);
      setThreshold(0.5);
      setSource('image');
    }),
    preset('03', 'Line drawing', 'An original sketch you can draw over.', () => {
      drawing.clear();
      drawSketch(drawing.canvas);
      setThreshold(0.5);
      setSource('draw');
    }),
    preset('04', 'Your photo', 'Any image, softened to a few greys.', () => {
      setSource('image');
      setThreshold(null);
      imageInput.click();
    }),
  ]);

  const rail = el('div', { class: 'rail' }, [
    railSection('A', 'Source', [sourceControl.element, textFields, imageFields, drawFields]),
    railSection('B', 'Preprocess', [
      contrast.element,
      gamma.element,
      el('label', { class: 'field field--inline' }, [thresholdOn, 'Pure black and white']),
      threshold.element,
      el('label', { class: 'field field--inline' }, [invert, 'Invert']),
    ]),
    railSection('C', 'Mapping', [
      duration.element,
      el('div', { class: 'field-row' }, [
        el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['Low, Hz']), low]),
        el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['High, Hz']), high]),
      ]),
      rangeNote,
      scaleControl.element,
      phonePreset,
    ]),
    railSection('D', 'Synthesis', [
      el('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Synthesis' }, [
        methodChoice('additive', 'Additive sine bank', 'Clean and crisp. One sine per row.'),
        methodChoice('griffin-lim', 'Griffin-Lim', 'More natural sound, a little noisier.'),
      ]),
      iterations.element,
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
        el('div', { class: 'plot' }, [axis, el('div', { class: 'plot__frame' }, [resultView, playhead])]),
      ]),
    ]),
    el('div', { class: 'transport' }, [
      play,
      el('div', { class: 'timecode', 'aria-label': 'Playback position' }, [elapsed, total]),
      el('div', { class: 'progress', 'aria-hidden': 'true' }, [fill]),
      el('div', { class: 'export' }, [exportWav, exportMeta]),
    ]),
    status,
    el('section', { class: 'rail__section', 'aria-label': 'Presets' }, [el('h2', { class: 'rail__title' }, ['Presets']), presetRow]),
  ]);
  host.append(el('div', { class: 'workbench' }, [rail, stage]));

  const showSourceFields = (): void => {
    textFields.hidden = state.source !== 'text';
    imageFields.hidden = state.source !== 'image';
    drawFields.hidden = state.source !== 'draw';
    sourceView.classList.toggle('picture--drawable', state.source === 'draw');
    undo.disabled = !drawing.canUndo;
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
      stopPlayback();
      play.disabled = false;
      exportWav.disabled = false;
      total.textContent = `/${seconds(state.duration)}`;
      exportMeta.textContent = `16-bit, 44.1 kHz, ${(result.samples.length * 2 / 1_000_000).toFixed(1)} MB`;
      const how = state.method === 'griffin-lim' ? `Griffin-Lim, ${state.iterations} iterations` : 'additive';
      status.textContent = `${state.duration.toFixed(1)} s of sound, ${how}, made in ${result.seconds.toFixed(1)} s`;
    } catch (error) {
      if (error instanceof Superseded) return;
      status.textContent = `Could not encode: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const seconds = (value: number): string => value.toFixed(1).padStart(4, '0');

  let frame = 0;
  const showPosition = (): void => {
    const position = player.position;
    const fraction = position === null ? 0 : position / state.duration;
    elapsed.textContent = seconds(position ?? 0);
    fill.style.width = `${fraction * 100}%`;
    playhead.hidden = position === null;
    playhead.style.left = `${fraction * 100}%`;
    frame = position === null ? 0 : requestAnimationFrame(showPosition);
  };

  const stopPlayback = (): void => {
    player.stop();
    play.innerHTML = playIcon;
    play.setAttribute('aria-label', 'Play');
    cancelAnimationFrame(frame);
    showPosition();
  };

  play.addEventListener('click', async () => {
    if (player.playing) {
      stopPlayback();
      return;
    }
    if (!result) return;
    await player.play(result.samples, SAMPLE_RATE, stopPlayback);
    play.innerHTML = stopIcon;
    play.setAttribute('aria-label', 'Stop');
    showPosition();
  });

  exportWav.addEventListener('click', () => {
    if (!result) return;
    const name = (state.source === 'text' ? state.text.trim() : 'image') || 'phantom';
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'phantom';
    download(new Blob([encodeWav(result.samples, SAMPLE_RATE)], { type: 'audio/wav' }), `phantom-${slug}.wav`);
  });

  const refreshProcessed = (): void => {
    if (!raw) return;
    processed = { ...raw, amplitudes: preprocess(raw.amplitudes, state.preprocess) };
    paintPicture(sourceView, processed);
    scheduleSynth();
  };

  const refreshSource = async (): Promise<void> => {
    showSourceFields();
    if (state.source === 'text') await drawText(source, state.text);
    else if (state.source === 'draw') clearToPaper(source).drawImage(drawing.canvas, 0, 0);
    else if (image) drawImage(source, image);
    else await drawText(source, '');
    raw = pictureFromCanvas(source);
    refreshProcessed();
  };

  let inkFrame = 0;
  drawing.attach(
    sourceView,
    () => state.source === 'draw',
    () => {
      if (inkFrame) return;
      inkFrame = requestAnimationFrame(() => {
        inkFrame = 0;
        void refreshSource();
      });
    },
  );
  undo.addEventListener('click', () => {
    drawing.undo();
    void refreshSource();
  });
  clear.addEventListener('click', () => {
    drawing.clear();
    void refreshSource();
  });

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

  const refreshMapping = (): void => {
    low.value = String(state.range.min);
    high.value = String(state.range.max);
    rangeNote.textContent = `${formatHz(state.range.min)} to ${formatHz(state.range.max)}, top row highest`;
    renderFrequencyAxis(axis, state.range);
    scheduleSynth();
  };

  /**
   * Phone speakers play almost nothing below about 500 Hz and roll off above
   * 12 to 14 kHz, and grey tones drown in room noise. Pure black and white in
   * the band they can play is what survives the trip through the air.
   */
  const applyPhonePreset = (): void => {
    setMapping({ min: 1000, max: 12_000, scale: 'log' }, 8);
    setThreshold(0.5);
    refreshProcessed();
  };

  function setMapping(next: FrequencyRange, seconds: number): void {
    state.range = { ...next };
    scaleControl.set(next.scale);
    state.duration = seconds;
    duration.set(seconds);
    refreshMapping();
  }

  function setThreshold(level: number | null): void {
    thresholdOn.checked = level !== null;
    thresholdSlider.disabled = level === null;
    if (level !== null) {
      thresholdLevel = level;
      threshold.set(level);
    }
    state.preprocess.threshold = level;
  }

  function setSource(next: Source): void {
    state.source = next;
    sourceControl.set(next);
    void refreshSource();
  }

  refreshMapping();
  new MutationObserver(() => {
    if (processed) paintPicture(sourceView, processed);
    if (result) paintPicture(resultView, result.preview);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  void refreshSource();
}
