import processorUrl from './fft-processor.ts?worker&url';
import type { FftProcessorOptions } from './fft-processor';
import { FrameRing } from './ring';

const RING_CAPACITY = 256;

/** How spectrum frames reach the page. */
export type Transport = 'shared' | 'port';

export interface Poll {
  frames: number;
  dropped: number;
}

/** Hop between frames: a quarter of the FFT, kept between 512 and 2048 samples. */
export function hopFor(fftSize: number): number {
  return Math.min(2048, Math.max(512, fftSize / 4));
}

/**
 * Owns the audio context, the worklet that runs the FFT and the current input:
 * the microphone or a decoded file. Frames come out of `poll`, which the page
 * calls once per animation frame.
 */
export class DecodeEngine {
  readonly transport: Transport = typeof SharedArrayBuffer === 'function' && crossOriginIsolated ? 'shared' : 'port';
  fftSize: number;
  private context: AudioContext | null = null;
  private loaded: Promise<void> | null = null;
  private node: AudioWorkletNode | null = null;
  private ring: FrameRing | null = null;
  private position = 0;
  private queue: Float32Array[] = [];
  private input: AudioNode | null = null;
  private stream: MediaStream | null = null;
  private playback: AudioBufferSourceNode | null = null;
  private onFrame: (frame: Float32Array) => void;

  constructor(fftSize: number, onFrame: (frame: Float32Array) => void) {
    this.fftSize = fftSize;
    this.onFrame = onFrame;
  }

  get sampleRate(): number {
    return this.context?.sampleRate ?? 48_000;
  }

  get hop(): number {
    return hopFor(this.fftSize);
  }

  get running(): boolean {
    return this.input !== null;
  }

  private async ready(): Promise<AudioContext> {
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.loaded = this.context.audioWorklet.addModule(processorUrl);
    }
    await this.loaded;
    if (this.context.state === 'suspended') await this.context.resume();
    return this.context;
  }

  /** Builds a fresh worklet for the current FFT size and wires the input into it. */
  private rebuild(context: AudioContext): void {
    this.node?.disconnect();
    const bins = this.fftSize / 2;
    const buffer = this.transport === 'shared' ? new SharedArrayBuffer(FrameRing.byteLength(bins, RING_CAPACITY)) : null;
    this.ring = buffer ? new FrameRing(buffer, bins, RING_CAPACITY) : null;
    this.position = 0;
    this.queue = [];
    const options: FftProcessorOptions = { fftSize: this.fftSize, hop: this.hop, capacity: RING_CAPACITY, buffer };
    const node = new AudioWorkletNode(context, 'phantom-fft', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      processorOptions: options,
    });
    node.port.onmessage = (event: MessageEvent<Float32Array>) => this.queue.push(event.data);
    // A silent path to the output keeps the node in the render graph in every browser.
    const mute = context.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(context.destination);
    this.node = node;
    this.input?.connect(node);
  }

  async setFftSize(fftSize: number): Promise<void> {
    this.fftSize = fftSize;
    if (this.context && this.input) this.rebuild(this.context);
  }

  /**
   * Listens to a microphone with every voice processing step turned off: echo
   * cancellation, noise suppression and automatic gain all treat a spectrogram
   * image as noise and wipe it out.
   */
  async useMicrophone(deviceId?: string): Promise<void> {
    this.stop();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
    const context = await this.ready();
    this.stream = stream;
    this.input = context.createMediaStreamSource(stream);
    this.rebuild(context);
  }

  /** Plays a decoded file out loud and through the FFT. Resolves once it is playing. */
  async useFile(file: Blob, onEnded: () => void): Promise<number> {
    this.stop();
    const context = await this.ready();
    const audio = await context.decodeAudioData(await file.arrayBuffer());
    const source = context.createBufferSource();
    source.buffer = audio;
    source.connect(context.destination);
    source.onended = () => {
      if (this.playback !== source) return;
      this.stop();
      onEnded();
    };
    this.playback = source;
    this.input = source;
    this.rebuild(context);
    source.start();
    return audio.duration;
  }

  stop(): void {
    if (this.playback) {
      const playback = this.playback;
      this.playback = null;
      playback.onended = null;
      try {
        playback.stop();
      } catch {
        // Already stopped.
      }
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.input?.disconnect();
    this.input = null;
    this.node?.disconnect();
    this.node = null;
  }

  /** Hands every new frame to `onFrame`. */
  poll(): Poll {
    if (this.ring) {
      let frames = 0;
      const { next, dropped } = this.ring.read(this.position, (frame) => {
        frames++;
        this.onFrame(frame);
      });
      this.position = next;
      return { frames, dropped };
    }
    const queued = this.queue;
    this.queue = [];
    for (const frame of queued) this.onFrame(frame);
    return { frames: queued.length, dropped: 0 };
  }

  /** Microphones, with names once the visitor has allowed access. */
  static async microphones(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((device) => device.kind === 'audioinput');
  }
}
