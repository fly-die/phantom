/** Plays the encoded sound and reports where it is. */
export class Player {
  private context: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private length = 0;

  get playing(): boolean {
    return this.source !== null;
  }

  /** Seconds into the sound, or null when stopped. */
  get position(): number | null {
    if (!this.source || !this.context) return null;
    return Math.min(this.length, this.context.currentTime - this.startedAt);
  }

  async play(samples: Float32Array, sampleRate: number, onEnded: () => void): Promise<void> {
    this.stop();
    this.context ??= new AudioContext();
    if (this.context.state === 'suspended') await this.context.resume();
    const buffer = this.context.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      onEnded();
    };
    this.source = source;
    this.length = buffer.duration;
    this.startedAt = this.context.currentTime;
    source.start();
  }

  stop(): void {
    const source = this.source;
    this.source = null;
    if (!source) return;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }
}
