import './view.css';
import type { Layout, Picture } from '../dsp/picture';
import { formatHz, type AxisScale, type FrequencyRange } from '../dsp/scale';
import { encodeWav } from '../dsp/wav';
import { download, el, range, segmented } from '../ui/dom';
import { Drawing, type Tool } from './draw';
import { paintPicture } from './paint';
import { drawQrCode, drawSketch } from './presets';
import { Player } from './player';
import { DEFAULT_PREPROCESS, preprocess, type Preprocess } from './preprocess';
import { clearToPaper, drawImage, drawText, pictureFromCanvas, SOURCE_HEIGHT, SOURCE_WIDTH, sourceCanvas } from './source';
import { Superseded, Synth } from './synth';
import type { Method, SynthResult } from './synth-types';
import { paintTune } from '../tune/paint';
import { renderTune, tuneFromPicture, type Mood } from '../tune/tune';

type Source = 'text' | 'image' | 'draw';
/** How the picture is turned into sound: hidden in it, or played as a little loop. */
type SoundStyle = 'hidden' | 'lofi';
// A lofi tune plays the picture through twice.
const TUNE_LOOPS = 2;

const SAMPLE_RATE = 44_100;

interface EncodeState {
  source: Source;
  text: string;
  preprocess: Preprocess;
  range: FrequencyRange;
  duration: number;
  method: Method;
  iterations: number;
  style: SoundStyle;
  tune: { bpm: number; mood: Mood; beat: boolean; crackle: boolean };
}

/** Encode view: a picture in, a sound whose spectrogram shows the picture out. */
export function mountEncode(host: HTMLElement): void {
  const state: EncodeState = {
    source: 'text',
    text: 'TEST',
    preprocess: { ...DEFAULT_PREPROCESS },
    range: { min: 200, max: 16_000, scale: 'log' },
    duration: 8,
    method: 'additive',
    iterations: 50,
    style: 'hidden',
    tune: { bpm: 84, mood: 'sunny', beat: true, crackle: true },
  };

  const source = sourceCanvas();
  let raw: Picture | null = null;
  let processed: Picture | null = null;
  let result: SynthResult | null = null;
  const synth = new Synth();
  let tuneCells: Uint8Array | null = null;
  let soundSeconds = state.duration;

  const sourceView = el('canvas', { class: 'picture', role: 'img', 'aria-label': 'Your picture' });
  const resultView = el('canvas', { class: 'picture', role: 'img', 'aria-label': 'The picture as the sound carries it' });
  sourceView.width = resultView.width = SOURCE_WIDTH;
  sourceView.height = resultView.height = SOURCE_HEIGHT;
  const status = el('p', { class: 'encode-status', role: 'status' });
  const player = new Player();
  const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>';
  const stopIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" fill="currentColor"/></svg>';
  const play = el('button', { class: 'play', type: 'button', 'aria-label': 'Play', disabled: '' });
  play.innerHTML = playIcon;
  const elapsed = el('span', {}, ['0:00']);
  const total = el('span', { class: 'timecode__total' }, [' / 0:08']);
  const fill = el('div', { class: 'progress__fill' });
  const playhead = el('div', { class: 'playhead', hidden: '' });
  const exportWav = el('button', { class: 'button button--signal', type: 'button', disabled: '' }, ['Save sound']);
  const exportMeta = el('p', { class: 'meta' }, ['']);

  // A / Source
  const textInput = el('input', { class: 'field__input', id: 'encode-text', value: state.text, maxlength: '40', autocomplete: 'off' });
  const textFields = el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['What should it say?']), textInput]);
  const imageInput = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'encode-image' });
  const imageName = el('p', { class: 'meta' }, ['PNG, JPEG or WebP']);
  const imageFields = el('div', { class: 'rail__section' }, [
    imageInput,
    el('label', { class: 'button button--secondary file-button', for: 'encode-image' }, ['Choose a photo']),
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
    el('p', { class: 'meta' }, ['Draw right on the picture.']),
  ]);
  const sourceControl = segmented<Source>(
    'Kind of picture',
    [
      { value: 'image', label: 'Photo' },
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
    label: 'Brightness',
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
    label: 'Cut-off',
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
    label: 'Length',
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
    'Pitch spacing',
    [
      { value: 'log', label: 'Musical' },
      { value: 'linear', label: 'Even' },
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
  const phonePreset = el('button', { class: 'button button--secondary', type: 'button' }, ['Fit a phone speaker']);
  phonePreset.title = 'Fits what a phone speaker can play: 1 to 12 kHz, pure black and white, 8 s';
  phonePreset.addEventListener('click', () => applyPhonePreset());

  // D / Synthesis
  const iterations = range({
    label: 'Passes',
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

  const preset = (title: string, detail: string, apply: () => void): HTMLButtonElement => {
    const button = el('button', { class: 'preset', type: 'button', title: detail }, [title]);
    button.addEventListener('click', apply);
    return button;
  };
  const starters = el('div', { class: 'starters' }, [
    el('span', { class: 'meta' }, ['Try']),
    preset('TEST', 'The demo. It survives a phone speaker.', () => {
      state.text = 'TEST';
      textInput.value = 'TEST';
      setSource('text');
      applyPhonePreset();
    }),
    preset('QR code', 'Scans from the revealed picture.', () => {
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
    preset('Sketch', 'A drawing you can draw over.', () => {
      drawing.clear();
      drawSketch(drawing.canvas);
      setThreshold(0.5);
      setSource('draw');
    }),
    preset('Your photo', 'Any photo, softened to a few greys.', () => {
      setSource('image');
      setThreshold(null);
      imageInput.click();
    }),
  ]);

  const styleNote = el('p', { class: 'meta' });
  const styleControl = segmented<SoundStyle>(
    'How it sounds',
    [
      { value: 'hidden', label: 'Hidden picture' },
      { value: 'lofi', label: 'Lofi tune' },
    ],
    state.style,
    (value) => {
      state.style = value;
      showStyleFields();
      void runSynth();
    },
  );
  const speed = range({
    label: 'Speed',
    min: 60,
    max: 116,
    step: 2,
    value: state.tune.bpm,
    format: (value) => `${value} bpm`,
    onInput: (value) => {
      state.tune.bpm = value;
      scheduleSynth();
    },
  });
  const moodControl = segmented<Mood>(
    'Mood',
    [
      { value: 'sunny', label: 'Sunny' },
      { value: 'dusk', label: 'Dusk' },
      { value: 'dreamy', label: 'Dreamy' },
    ],
    state.tune.mood,
    (value) => {
      state.tune.mood = value;
      scheduleSynth();
    },
  );
  const tuneSwitch = (label: string, key: 'beat' | 'crackle'): HTMLElement => {
    const input = el('input', { type: 'checkbox' });
    input.checked = state.tune[key];
    input.addEventListener('change', () => {
      state.tune[key] = input.checked;
      scheduleSynth();
    });
    return el('label', { class: 'field field--inline' }, [input, label]);
  };
  const pane = (step: string, title: string, children: Node[]): HTMLElement => {
    const head = el('div', { class: 'pane__head' }, [
      el('h2', { class: 'pane__title' }, [el('span', { class: 'pane__step', 'aria-hidden': 'true' }, [step]), title]),
    ]);
    return el('section', { class: 'pane', 'aria-label': title }, [head, ...children]);
  };
  const group = (title: string, children: Node[]): HTMLElement =>
    el('div', { class: 'finetune__group' }, [el('h3', { class: 'finetune__title' }, [title]), ...children]);
  const picturePane = pane('1', 'Picture', [
    sourceControl.element,
    el('div', { class: 'screen' }, [sourceView]),
    textFields,
    imageFields,
    drawFields,
  ]);
  const soundPane = pane('2', 'Sound', [
    styleControl.element,
    el('div', { class: 'screen' }, [resultView, playhead]),
    el('div', { class: 'transport' }, [
      play,
      el('div', { class: 'timecode', 'aria-label': 'Playback position' }, [elapsed, total]),
      el('div', { class: 'progress', 'aria-hidden': 'true' }, [fill]),
      exportWav,
    ]),
    status,
    styleNote,
    exportMeta,
  ]);
  const hiddenGroup = group('Sound', [
    duration.element,
    el('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Sound' }, [
      methodChoice('additive', 'Clean', 'Crisp and exact.'),
      methodChoice('griffin-lim', 'Natural', 'Softer and a little noisier. Takes longer.'),
    ]),
    iterations.element,
  ]);
  const pitchGroup = group('Pitch', [
    phonePreset,
    el('div', { class: 'field-row' }, [
      el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['Lowest, Hz']), low]),
      el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['Highest, Hz']), high]),
    ]),
    rangeNote,
    scaleControl.element,
  ]);
  const tuneGroup = group('Tune', [
    speed.element,
    moodControl.element,
    tuneSwitch('Soft beat', 'beat'),
    tuneSwitch('Vinyl crackle', 'crackle'),
  ]);
  // Everything a first visit does not need, folded away.
  const finetune = el('details', { class: 'finetune' }, [
    el('summary', {}, ['Fine-tune']),
    el('div', { class: 'finetune__body' }, [
      group('Picture', [
        contrast.element,
        gamma.element,
        el('label', { class: 'field field--inline' }, [thresholdOn, 'Only black and white']),
        threshold.element,
        el('label', { class: 'field field--inline' }, [invert, 'Invert']),
      ]),
      hiddenGroup,
      pitchGroup,
      tuneGroup,
    ]),
  ]);
  host.append(el('div', { class: 'converter' }, [picturePane, soundPane]), starters, finetune);
  // Each way of sounding has its own knobs; the other ones stay out of the way.
  const showStyleFields = (): void => {
    const lofi = state.style === 'lofi';
    hiddenGroup.hidden = pitchGroup.hidden = lofi;
    tuneGroup.hidden = !lofi;
    resultView.setAttribute('aria-label', lofi ? 'The picture as squares, one colour per instrument' : 'The picture as the sound carries it');
    styleNote.textContent = lofi
      ? 'Left to right is time. The top rows ring as bells, the bottom rows hum as bass.'
      : 'Play it into Sound to picture, on this or another device, and the picture comes back.';
  };
  showStyleFields();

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
    if (state.style === 'lofi') {
      tuneCells = tuneFromPicture(processed);
      result = {
        samples: renderTune(tuneCells, { ...state.tune, loops: TUNE_LOOPS, sampleRate: SAMPLE_RATE }),
        preview: processed,
        seconds: 0,
      };
      paintTune(resultView, tuneCells);
      showResult(result.samples.length / SAMPLE_RATE);
      return;
    }
    const layout: Layout = { range: { ...state.range }, duration: state.duration, sampleRate: SAMPLE_RATE };
    const picture: Picture = { ...processed, amplitudes: processed.amplitudes.slice() };
    status.textContent = 'Making the sound';
    try {
      const made = await synth.run(
        {
          method: state.method,
          picture,
          layout,
          iterations: state.iterations,
          previewWidth: SOURCE_WIDTH,
          previewHeight: SOURCE_HEIGHT,
        },
        (value) => {
          status.textContent = `Making the sound, ${Math.round(value * 100)}%`;
        },
      );
      // The style may have changed while this was being made.
      if (state.style !== 'hidden') return;
      result = made;
      paintPicture(resultView, result.preview);
      showResult(state.duration);
    } catch (error) {
      if (error instanceof Superseded) return;
      status.textContent = `That did not work: ${error instanceof Error ? error.message : String(error)}`;
    }
  };

  const showResult = (seconds: number): void => {
    if (!result) return;
    soundSeconds = seconds;
    stopPlayback();
    play.disabled = false;
    exportWav.disabled = false;
    total.textContent = ` / ${clock(seconds)}`;
    exportMeta.textContent = `Saves as a WAV file, ${(result.samples.length * 2 / 1_000_000).toFixed(1)} MB.`;
    status.textContent = 'Ready to play.';
  };
  const clock = (value: number): string => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;

  let frame = 0;
  const showPosition = (): void => {
    const position = player.position;
    const fraction = position === null ? 0 : position / soundSeconds;
    elapsed.textContent = clock(position ?? 0);
    fill.style.width = `${fraction * 100}%`;
    playhead.hidden = position === null;
    playhead.style.left = `${fraction * 100}%`;
    frame = position === null ? 0 : requestAnimationFrame(showPosition);
  };

  const stopPlayback = (): void => {
    player.stop();
    if (status.textContent === 'Playing.') status.textContent = 'Ready to play.';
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
    status.textContent = 'Playing.';
    showPosition();
  });

  exportWav.addEventListener('click', () => {
    if (!result) return;
    const name = (state.source === 'text' ? state.text.trim() : 'image') || 'phantom';
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'phantom';
    download(new Blob([encodeWav(result.samples, SAMPLE_RATE)], { type: 'audio/wav' }), `phantom-${slug}${state.style === 'lofi' ? '-lofi' : ''}.wav`);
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
    rangeNote.textContent = `${formatHz(state.range.min)} to ${formatHz(state.range.max)}. The top of the picture is the highest.`;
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
    if (state.style === 'lofi' && tuneCells) paintTune(resultView, tuneCells);
    else if (result) paintPicture(resultView, result.preview);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  void refreshSource();
}
