import './view.css';
import { readRgb } from '../tokens/read';
import { formatHz } from '../dsp/scale';
import { download, el, railSection, range, segmented } from '../ui/dom';
import { renderFrequencyAxis, renderTimeAxis } from './axis';
import { DecodeEngine } from './engine';
import { MAX_BINS, poolBins, Waterfall, type WaterfallLook } from './waterfall';

const DEFAULT_FFT = 4096;

function palette(): Pick<WaterfallLook, 'paper' | 'ink' | 'slate'> {
  return { paper: readRgb('--color-screen'), ink: readRgb('--color-screen-ink'), slate: readRgb('--color-slate') };
}

/** Decode view: microphone in, live waterfall out. */
export function mountDecode(host: HTMLElement): { setVisible: (visible: boolean) => void } {
  const look: WaterfallLook = { floor: -96, ceiling: -12, scale: 'log', colormap: 'ink', ...palette() };

  const canvas = el('canvas', { class: 'waterfall__canvas', role: 'img', 'aria-label': 'Live spectrogram' });
  const message = el('p', { class: 'waterfall__message' }, ['Press Listen, then play a phantom sound nearby.']);
  const frequencyAxis = el('div', { class: 'axis axis--frequency', 'aria-hidden': 'true' });
  const timeAxis = el('div', { class: 'axis axis--time', 'aria-hidden': 'true' });
  const dot = el('span', { class: 'status__dot', 'aria-hidden': 'true' });
  const label = el('span', { class: 'status__label' }, ['Ready']);
  const stats = el('span', { class: 'status__stats' });
  const toggle = el('button', { class: 'button button--signal', type: 'button' }, ['Listen']);
  const freeze = el('button', { class: 'button button--secondary', type: 'button', 'aria-pressed': 'false' }, ['Pause']);
  const exportPng = el('button', { class: 'button button--secondary', type: 'button' }, ['Save picture']);
  const cursor = el('div', { class: 'cursor', hidden: '' }, [el('span', { class: 'cursor__label' })]);

  const fileInput = el('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.m4a,.flac,.ogg', class: 'visually-hidden', id: 'decode-file' });
  const fileButton = el('label', { class: 'button button--secondary file-button', for: 'decode-file' }, ['Choose a sound file']);
  const fileName = el('p', { class: 'meta' }, ['WAV, MP3, M4A, FLAC or OGG']);
  const microphoneFields = el('div', { class: 'rail__section' });
  const fileFields = el('div', { class: 'rail__section' }, [fileInput, fileButton, fileName]);
  let input: 'microphone' | 'file' = 'microphone';
  let file: File | null = null;
  const inputControl = segmented(
    'Input',
    [
      { value: 'microphone', label: 'Microphone' },
      { value: 'file', label: 'Sound file' },
    ],
    input,
    (value) => {
      input = value;
      microphoneFields.hidden = value !== 'microphone';
      fileFields.hidden = value !== 'file';
      if (engine.running) {
        engine.stop();
        setLive(false, 'Stopped');
      }
      updateToggle();
    },
  );
  fileFields.hidden = true;
  const devices = el('select', { class: 'field__input', id: 'decode-device' }, [el('option', { value: '' }, ['Default microphone'])]);
  // Bigger pieces of sound show finer pitch, smaller ones keep up with fast pictures.
  const DETAIL_NAMES = ['Fast', 'Even', 'Fine', 'Finest'];
  const fftChoices = [1024, 2048, 4096, 8192].map((size, index) => ({ value: String(size), label: DETAIL_NAMES[index]! }));
  const fftControl = segmented('Detail', fftChoices, String(DEFAULT_FFT), (value) => {
    void engine.setFftSize(Number(value)).then(() => {
      configure();
      schedule();
    });
  });
  const floorControl = range({
    label: 'Quietest shown',
    min: -140,
    max: -40,
    step: 1,
    value: look.floor,
    format: (value) => `${value} dB`,
    onInput: (value) => {
      look.floor = Math.min(value, look.ceiling - 6);
      schedule();
    },
  });
  const ceilingControl = range({
    label: 'Loudest shown',
    min: -60,
    max: 0,
    step: 1,
    value: look.ceiling,
    format: (value) => `${value} dB`,
    onInput: (value) => {
      look.ceiling = Math.max(value, look.floor + 6);
      schedule();
    },
  });
  const scaleControl = segmented(
    'Pitch spacing',
    [
      { value: 'log', label: 'Musical' },
      { value: 'linear', label: 'Even' },
    ],
    look.scale,
    (value) => {
      look.scale = value;
      if (waterfall) renderFrequencyAxis(frequencyAxis, waterfall.range(look.scale));
      schedule();
    },
  );
  const colormapControl = segmented(
    'Colours',
    [
      { value: 'ink', label: 'Plain' },
      { value: 'slate', label: 'Green' },
    ],
    look.colormap,
    (value) => {
      look.colormap = value;
      schedule();
    },
  );

  microphoneFields.append(
    el('label', { class: 'field' }, [el('span', { class: 'field__label' }, ['Microphone']), devices]),
    el('p', { class: 'note' }, ['The noise filters of your browser are off here. They would wipe out the picture.']),
  );

  const rail = el('div', { class: 'rail' }, [
    railSection('Listen to', [inputControl.element, microphoneFields, fileFields]),
    railSection('Detail', [fftControl.element]),
    railSection('Picture', [floorControl.element, ceilingControl.element, scaleControl.element, colormapControl.element]),
  ]);
  const stage = el('div', { class: 'stage' }, [
    el('div', { class: 'status' }, [
      el('div', { class: 'status__state', role: 'status' }, [dot, label, stats]),
      el('div', { class: 'button-row' }, [toggle, freeze, exportPng]),
    ]),
    el('div', { class: 'waterfall' }, [frequencyAxis, el('div', { class: 'waterfall__frame' }, [canvas, cursor, message]), timeAxis]),
  ]);
  host.append(el('div', { class: 'workbench' }, [rail, stage]));

  let waterfall: Waterfall | null = null;
  try {
    waterfall = new Waterfall(canvas);
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : 'WebGL2 is not available.';
    toggle.disabled = true;
  }

  let frozen = false;
  const engine = new DecodeEngine(DEFAULT_FFT, (frame) => {
    if (!frozen) waterfall?.push(poolBins(frame));
  });

  const configure = (): void => {
    if (!waterfall) return;
    waterfall.configure(Math.min(engine.fftSize / 2, MAX_BINS), engine.sampleRate, engine.hop);
    renderFrequencyAxis(frequencyAxis, waterfall.range(look.scale));
    renderTimeAxis(timeAxis, waterfall.columns * waterfall.secondsPerColumn);
  };

  const listDevices = async (): Promise<void> => {
    const found = await DecodeEngine.microphones();
    const chosen = devices.value;
    devices.replaceChildren(
      el('option', { value: '' }, ['Default microphone']),
      ...found
        .filter((device) => device.deviceId && device.deviceId !== 'default')
        .map((device, index) => el('option', { value: device.deviceId }, [device.label || `Microphone ${index + 1}`])),
    );
    devices.value = [...devices.options].some((option) => option.value === chosen) ? chosen : '';
  };
  devices.addEventListener('change', () => {
    if (engine.running) void start();
  });
  configure();

  let visible = false;
  let frameRequest = 0;
  let clockSince = performance.now();
  let startedAt = 0;
  let pointer: { x: number; y: number } | null = null;

  const clock = (seconds: number): string => {
    const minutes = Math.floor(seconds / 60);
    return `${String(minutes).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  };


  const updateCursor = (): void => {
    if (!waterfall || !pointer) {
      cursor.hidden = true;
      return;
    }
    const value = waterfall.valueAt(pointer.x, pointer.y, look.scale);
    cursor.hidden = false;
    cursor.style.bottom = `${pointer.y * 100}%`;
    cursor.firstElementChild!.textContent = `${formatHz(value.hz)} · ${value.db < -200 ? '–' : Math.round(value.db)} dB`;
  };

  const render = (now: number): void => {
    frameRequest = 0;
    if (!waterfall) return;
    if (engine.running) engine.poll();
    waterfall.resize();
    waterfall.draw(look);
    if (now - clockSince >= 1000) {
      clockSince = now;
      if (engine.running) stats.textContent = clock((now - startedAt) / 1000);
    }
    updateCursor();
    if (visible && engine.running) frameRequest = requestAnimationFrame(render);
  };
  const schedule = (): void => {
    if (!frameRequest) frameRequest = requestAnimationFrame(render);
  };

  const updateToggle = (): void => {
    const live = engine.running;
    toggle.textContent = live ? 'Stop' : input === 'microphone' ? 'Listen' : 'Play file';
    toggle.classList.toggle('button--signal', !live);
    toggle.disabled = !live && input === 'file' && !file;
  };

  const setLive = (live: boolean, text: string): void => {
    dot.dataset.live = String(live);
    label.textContent = text;
    message.hidden = live;
    if (!live) stats.textContent = '';
    if (live) startedAt = performance.now();
    updateToggle();
  };

  const playFile = async (): Promise<void> => {
    if (!file) return;
    try {
      toggle.disabled = true;
      await engine.useFile(file, () => setLive(false, 'Done'));
      configure();
      setLive(true, 'Playing');
      schedule();
    } catch {
      setLive(false, 'Unreadable');
      message.hidden = false;
      message.textContent = 'This file could not be decoded. Try a WAV or MP3.';
    }
  };

  fileInput.addEventListener('change', () => {
    file = fileInput.files?.[0] ?? null;
    fileName.textContent = file ? file.name : 'WAV, MP3, M4A, FLAC or OGG';
    fileName.classList.toggle('meta--plain', Boolean(file));
    if (engine.running) engine.stop();
    setLive(false, file ? 'Ready' : 'Idle');
    if (file) void playFile();
  });

  const start = async (): Promise<void> => {
    if (input === 'file') {
      await playFile();
      return;
    }
    try {
      toggle.disabled = true;
      await engine.useMicrophone(devices.value || undefined);
      configure();
      setLive(true, 'Live');
      schedule();
      await listDevices();
    } catch (error) {
      setLive(false, 'No microphone');
      message.hidden = false;
      message.textContent =
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in the address bar and try again.'
          : 'Could not open a microphone.';
    } finally {
      updateToggle();
    }
  };

  toggle.addEventListener('click', () => {
    if (engine.running) {
      engine.stop();
      setLive(false, 'Stopped');
      return;
    }
    void start();
  });
  fftControl.set(String(engine.fftSize));

  freeze.addEventListener('click', () => {
    frozen = !frozen;
    freeze.setAttribute('aria-pressed', String(frozen));
    freeze.textContent = frozen ? 'Resume' : 'Pause';
    schedule();
  });

  exportPng.addEventListener('click', () => {
    if (!waterfall) return;
    const image = waterfall.toImageData(look);
    const sheet = document.createElement('canvas');
    sheet.width = image.width;
    sheet.height = image.height;
    sheet.getContext('2d')?.putImageData(image, 0, 0);
    sheet.toBlob((blob) => {
      if (blob) download(blob, `phantom-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.png`);
    }, 'image/png');
  });

  canvas.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    pointer = { x: (event.clientX - box.left) / box.width, y: 1 - (event.clientY - box.top) / box.height };
    schedule();
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    schedule();
  });

  window.addEventListener('resize', schedule);
  new MutationObserver(() => {
    Object.assign(look, palette());
    schedule();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  return {
    setVisible: (next) => {
      visible = next;
      if (visible) schedule();
    },
  };
}
