import './view.css';
import { readRgb } from '../tokens/read';
import { el, railSection } from '../ui/dom';
import { renderFrequencyAxis, renderTimeAxis } from './axis';
import { DecodeEngine } from './engine';
import { MAX_BINS, poolBins, Waterfall, type WaterfallLook } from './waterfall';

const DEFAULT_FFT = 4096;

function palette(): Pick<WaterfallLook, 'paper' | 'ink' | 'slate'> {
  return { paper: readRgb('--color-paper'), ink: readRgb('--color-ink'), slate: readRgb('--color-slate') };
}

/** Decode view: microphone in, live waterfall out. */
export function mountDecode(host: HTMLElement): { setVisible: (visible: boolean) => void } {
  const look: WaterfallLook = { floor: -96, ceiling: -12, scale: 'log', colormap: 'ink', ...palette() };

  const canvas = el('canvas', { class: 'waterfall__canvas', role: 'img', 'aria-label': 'Live spectrogram' });
  const message = el('p', { class: 'waterfall__message' }, ['Start listening, then play something that was encoded here.']);
  const frequencyAxis = el('div', { class: 'axis axis--frequency', 'aria-hidden': 'true' });
  const timeAxis = el('div', { class: 'axis axis--time', 'aria-hidden': 'true' });
  const dot = el('span', { class: 'status__dot', 'aria-hidden': 'true' });
  const label = el('span', { class: 'status__label' }, ['Idle']);
  const stats = el('span', { class: 'status__stats' });
  const toggle = el('button', { class: 'button button--signal', type: 'button' }, ['Start listening']);

  const rail = el('div', { class: 'rail' }, [
    railSection('A', 'Input', [
      el('p', { class: 'note' }, ['Echo cancellation, noise suppression and automatic gain are off. They would erase the image.']),
    ]),
  ]);
  const stage = el('div', { class: 'stage' }, [
    el('div', { class: 'status' }, [
      el('div', { class: 'status__state', role: 'status' }, [dot, label, stats]),
      el('div', { class: 'button-row' }, [toggle]),
    ]),
    el('div', { class: 'waterfall' }, [frequencyAxis, el('div', { class: 'waterfall__frame' }, [canvas, message]), timeAxis]),
  ]);
  host.append(el('div', { class: 'workbench' }, [rail, stage]));

  let waterfall: Waterfall | null = null;
  try {
    waterfall = new Waterfall(canvas);
  } catch (error) {
    message.textContent = error instanceof Error ? error.message : 'WebGL2 is not available.';
    toggle.disabled = true;
  }

  const engine = new DecodeEngine(DEFAULT_FFT, (frame) => waterfall?.push(poolBins(frame)));

  const configure = (): void => {
    if (!waterfall) return;
    waterfall.configure(Math.min(engine.fftSize / 2, MAX_BINS), engine.sampleRate, engine.hop);
    renderFrequencyAxis(frequencyAxis, waterfall.range(look.scale));
    renderTimeAxis(timeAxis, waterfall.columns * waterfall.secondsPerColumn);
  };
  configure();

  let visible = false;
  let frameRequest = 0;
  let fpsFrames = 0;
  let fpsSince = performance.now();
  let fps = 0;

  const render = (now: number): void => {
    frameRequest = 0;
    if (!waterfall) return;
    if (engine.running) engine.poll();
    waterfall.resize();
    waterfall.draw(look);
    fpsFrames++;
    if (now - fpsSince >= 1000) {
      fps = Math.round((fpsFrames * 1000) / (now - fpsSince));
      fpsFrames = 0;
      fpsSince = now;
      stats.textContent = engine.running ? `${fps} fps · FFT ${engine.fftSize}` : '';
    }
    if (visible && engine.running) frameRequest = requestAnimationFrame(render);
  };
  const schedule = (): void => {
    if (!frameRequest) frameRequest = requestAnimationFrame(render);
  };

  const setLive = (live: boolean, text: string): void => {
    dot.dataset.live = String(live);
    label.textContent = text;
    toggle.textContent = live ? 'Stop' : 'Start listening';
    toggle.classList.toggle('button--signal', !live);
    message.hidden = live;
    if (!live) stats.textContent = '';
  };

  toggle.addEventListener('click', async () => {
    if (engine.running) {
      engine.stop();
      setLive(false, 'Stopped');
      return;
    }
    try {
      toggle.disabled = true;
      await engine.useMicrophone();
      configure();
      setLive(true, 'Live');
      schedule();
    } catch (error) {
      setLive(false, 'No microphone');
      message.hidden = false;
      message.textContent =
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in the address bar and try again.'
          : 'Could not open a microphone.';
    } finally {
      toggle.disabled = false;
    }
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
