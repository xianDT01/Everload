/** Sound effects for the keypad of the mixer. They are calculated, so there are no files to load. */
export const EFFECTS = ['HORN', 'SIREN', 'LASER', 'SCRATCH', 'CLAP', 'ROLL', 'BOOM', 'WHISTLE', 'RISE'] as const;
export type Effect = typeof EFFECTS[number];

const LENGTH: Record<Effect, number> = { HORN: 1.3, SIREN: 2, LASER: 0.45, SCRATCH: 0.5, CLAP: 0.35, ROLL: 1.6, BOOM: 1.4, WHISTLE: 0.9, RISE: 2.4 };

export function renderEffect(effect: Effect, rate: number): Float32Array {
  const length = LENGTH[effect];
  const out = new Float32Array(Math.round(length * rate));
  let seed = 11;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 1073741823.5 - 1;
  };
  const phases = [0, 0, 0];
  /** A wave of changing pitch: `voice` keeps its own phase. */
  const turn = (voice: number, frequency: number) => phases[voice] = (phases[voice] + frequency / rate) % 1;
  const saw = (voice: number, frequency: number) => turn(voice, frequency) * 2 - 1;
  const sine = (voice: number, frequency: number) => Math.sin(2 * Math.PI * turn(voice, frequency));
  let dull = 0;
  const sound: Record<Effect, (t: number) => number> = {
    HORN: t => { // Three short blasts and a long one.
      const on = t < 0.12 || (t > 0.17 && t < 0.29) || (t > 0.34 && t < 0.46) || t > 0.51;
      const value = (saw(0, 466) + saw(1, 587) + saw(2, 470)) / 3;
      return on ? value * Math.min(1, (length - t) * 5) : 0;
    },
    SIREN: t => sine(0, 850 + 350 * Math.sin(2 * Math.PI * 1.5 * t)) * 0.7,
    LASER: t => saw(0, 180 + 2600 * Math.exp(-t * 9)) * Math.exp(-t * 5),
    SCRATCH: t => (noise() * 0.5 + saw(0, 220 + 700 * Math.abs(Math.sin(2 * Math.PI * 4 * t)))) * Math.abs(Math.sin(2 * Math.PI * 4 * t)) * 0.7,
    CLAP: t => noise() * (t < 0.03 ? Math.exp(-(t % 0.01) * 180) : Math.exp(-(t - 0.03) * 20)),
    ROLL: t => { const hit = t % (t < 0.8 ? 0.1 : 0.05); return (noise() * 0.7 + sine(0, 190) * 0.3) * Math.exp(-hit * 28) * (0.35 + 0.65 * t / length); },
    BOOM: t => (sine(0, 38 + 120 * Math.exp(-t * 14)) + noise() * 0.25 * Math.exp(-t * 25)) * Math.exp(-t * 3),
    WHISTLE: t => sine(0, 2300 + 130 * Math.sign(Math.sin(2 * Math.PI * 22 * t))) * 0.55 * Math.min(1, t * 40),
    RISE: t => { const way = t / length; dull += (noise() - dull) * (0.02 + 0.7 * way * way); return (dull * 0.8 + sine(0, 200 * 2 ** (way * 3)) * 0.3) * way; }
  };
  const fade = 0.012;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    out[i] = Math.max(-1, Math.min(1, sound[effect](t))) * Math.min(1, t / 0.002, (length - t) / fade) * 0.8;
  }
  return out;
}

export class BpmSampler {
  pitch = 0;
  private context?: AudioContext;
  private gain?: GainNode;
  private analyser?: AnalyserNode;
  private readonly buffers = new Map<Effect, AudioBuffer>();
  private readonly running = new Set<AudioBufferSourceNode>();
  private volume = 1;

  /** Turns the sound on beforehand: doing it on the first key makes that key late. */
  prepare(): void {
    if (this.context) return;
    const context = this.context = new AudioContext();
    this.gain = context.createGain();
    this.gain.gain.value = this.volume;
    this.analyser = context.createAnalyser();
    this.gain.connect(this.analyser).connect(context.destination);
    for (const effect of EFFECTS) {
      const samples = renderEffect(effect, context.sampleRate);
      const buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.getChannelData(0).set(samples);
      this.buffers.set(effect, buffer);
    }
  }

  /** Each key can sound again over itself, as on a real keypad. */
  play(effect: Effect, ended: () => void = () => {}): void {
    this.prepare();
    const context = this.context!;
    context.resume().catch(() => {}); // Closed before it could start.
    const source = context.createBufferSource();
    source.buffer = this.buffers.get(effect)!;
    source.playbackRate.value = 1 + this.pitch;
    source.onended = () => { this.running.delete(source); ended(); };
    source.connect(this.gain!);
    this.running.add(source);
    source.start();
  }
  setVolume(volume: number): void { this.volume = volume; if (this.gain) this.gain.gain.value = volume; }
  stop(): void { for (const source of this.running) source.stop(); }
  data(): Uint8Array | null {
    if (!this.analyser || !this.running.size) return null;
    const data = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(data);
    return data;
  }
  close(): void { this.context?.close().catch(() => {}); this.context = undefined; this.gain = this.analyser = undefined; this.running.clear(); this.buffers.clear(); }
}
