/** Pro equaliser curve and sound effects for the main player. */
export const SIMPLE_FREQUENCIES = [60, 250, 1000, 4000, 16000];
/** 12 bands at equal musical distance (0.85 octaves) from 25 Hz to 16 kHz. */
export const PRO_FREQUENCIES = [25, 45, 80, 145, 260, 460, 830, 1500, 2700, 4800, 8700, 16000];
/** The Q whose bandwidth is that same distance, so each band ends where the next one starts. */
export const PRO_Q = 1.7;
export const EQ_LIMIT_DB = 12;

export const SOUND_EFFECTS = ['none', 'underwater', 'waves', 'lofi', 'telephone', 'echo', 'chorus', 'reverb'] as const;
export type SoundEffect = typeof SOUND_EFFECTS[number];

interface Band { type: 'lowshelf' | 'peaking' | 'highshelf'; frequency: number; q: number; gain: number; }

/** The filters each mode really uses, so that the drawn curve is the one that sounds. */
function bandsOf(gains: readonly number[]): Band[] {
  if (gains.length === PRO_FREQUENCIES.length) {
    return gains.map((gain, i) => ({ type: 'peaking', frequency: PRO_FREQUENCIES[i], q: PRO_Q, gain }));
  }
  return SIMPLE_FREQUENCIES.map((frequency, i) => ({
    type: i === 0 ? 'lowshelf' : i === SIMPLE_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking',
    frequency, q: 1, gain: gains[i] ?? 0,
  }));
}

/** Gain in dB of one filter at `frequency`, with the formulas of the Web Audio specification. */
function bandResponse(band: Band, frequency: number, sampleRate: number): number {
  if (!band.gain) return 0;
  const a = Math.pow(10, band.gain / 40);
  const w0 = 2 * Math.PI * Math.min(band.frequency / sampleRate, 0.5);
  const cos = Math.cos(w0), sin = Math.sin(w0);
  let b: number[], d: number[];
  if (band.type === 'peaking') {
    const alpha = sin / (2 * band.q);
    b = [1 + alpha * a, -2 * cos, 1 - alpha * a];
    d = [1 + alpha / a, -2 * cos, 1 - alpha / a];
  } else {
    const root = 2 * (sin / 2) * Math.SQRT2 * Math.sqrt(a); // shelf slope S = 1
    const s = band.type === 'lowshelf' ? 1 : -1;
    b = [a * ((a + 1) - s * (a - 1) * cos + root), s * 2 * a * ((a - 1) - s * (a + 1) * cos), a * ((a + 1) - s * (a - 1) * cos - root)];
    d = [(a + 1) + s * (a - 1) * cos + root, s * -2 * ((a - 1) + s * (a + 1) * cos), (a + 1) + s * (a - 1) * cos - root];
  }
  const w = 2 * Math.PI * frequency / sampleRate;
  const power = (c: number[]) =>
    Math.pow(c[0] + c[1] * Math.cos(w) + c[2] * Math.cos(2 * w), 2) + Math.pow(c[1] * Math.sin(w) + c[2] * Math.sin(2 * w), 2);
  return 10 * Math.log10(power(b) / power(d));
}

export function eqResponse(gains: readonly number[], frequency: number, sampleRate = 48000): number {
  return bandsOf(gains).reduce((sum, band) => sum + bandResponse(band, frequency, sampleRate), 0);
}

/** dB to take off before the filters so that the loudest point of the curve stays at 0 dB. */
export function autoPreamp(gains: readonly number[]): number {
  let peak = 0;
  for (let i = 0; i <= 160; i++) peak = Math.max(peak, eqResponse(gains, 20 * Math.pow(1000, i / 160)));
  return peak ? -peak : 0;
}

/** Web Audio takes the Q of low and high passes in dB. */
const qDb = (q: number) => 20 * Math.log10(q);

/** preamp → 12 bands → effect. Transparent until something is switched on. */
export class StudioChain {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly bands: BiquadFilterNode[];
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private wanted: SoundEffect = 'none';
  private stopEffect?: () => void;
  private swapTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.bands = PRO_FREQUENCIES.map(frequency => this.filter('peaking', frequency, PRO_Q));
    this.input.connect(this.bands[0]);
    this.bands.forEach((band, i) => { if (this.bands[i + 1]) band.connect(this.bands[i + 1]); });
    this.tail.connect(this.dry).connect(this.output);
    this.wet.connect(this.output);
  }

  get effect(): SoundEffect { return this.wanted; }
  private get tail(): AudioNode { return this.bands[this.bands.length - 1]; }

  setCurve(gains: readonly number[], preampDb: number): void {
    const now = this.ctx.currentTime;
    this.bands.forEach((band, i) => band.gain.setTargetAtTime(gains[i] ?? 0, now, 0.02));
    this.input.gain.setTargetAtTime(Math.pow(10, preampDb / 20), now, 0.02);
  }

  /** Fades the old effect out before building the new one, so changing it never clicks. */
  setEffect(effect: SoundEffect): void {
    if (effect === this.wanted) return;
    this.wanted = effect;
    clearTimeout(this.swapTimer);
    this.mix(0);
    const swap = () => {
      this.stopEffect?.();
      this.stopEffect = undefined;
      if (this.wanted === 'none') return;
      this.stopEffect = this.build(this.wanted);
      this.mix(1);
    };
    if (this.stopEffect) this.swapTimer = setTimeout(swap, 90);
    else swap();
  }

  private mix(amount: number): void {
    const now = this.ctx.currentTime;
    this.wet.gain.setTargetAtTime(amount, now, 0.02);
    this.dry.gain.setTargetAtTime(1 - amount, now, 0.02);
  }

  private build(effect: SoundEffect): () => void {
    const nodes: AudioNode[] = [];
    const oscillators: OscillatorNode[] = [];
    const add = <T extends AudioNode>(node: T): T => { nodes.push(node); return node; };
    const gain = (value: number) => { const node = add(this.ctx.createGain()); node.gain.value = value; return node; };
    const delay = (seconds: number) => { const node = add(this.ctx.createDelay(1)); node.delayTime.value = seconds; return node; };
    const pass = (type: 'lowpass' | 'highpass', frequency: number, q: number) => add(this.filter(type, frequency, qDb(q)));
    const curve = (shape: (x: number) => number) => {
      const node = add(this.ctx.createWaveShaper());
      node.curve = Float32Array.from({ length: 4097 }, (_, i) => shape(i / 2048 - 1));
      return node;
    };
    const lfo = (frequency: number, depth: number, targets: AudioParam[]) => {
      const oscillator = add(this.ctx.createOscillator());
      const amount = gain(depth);
      oscillator.frequency.value = frequency;
      oscillator.connect(amount);
      targets.forEach(target => amount.connect(target));
      oscillator.start();
      oscillators.push(oscillator);
    };
    const source = gain(1);
    this.tail.connect(source);
    const chain = (...steps: AudioNode[]) =>
      steps.reduce((from, to) => from.connect(to), source as AudioNode).connect(this.wet);

    switch (effect) {
      case 'underwater': {
        const drift = delay(0.008);
        lfo(0.2, 0.0015, [drift.delayTime]);
        chain(pass('lowpass', 650, 0.7), drift, pass('lowpass', 650, 0.7));
        break;
      }
      case 'waves': {
        const tide = pass('lowpass', 900, 0.7), swell = gain(0.8);
        lfo(0.12, 1000, [tide.detune]); // cents: the cut-off moves between 500 and 1600 Hz
        lfo(0.12, 0.2, [swell.gain]);
        chain(tide, swell);
        break;
      }
      case 'lofi': { // a worn tape: narrow, slightly saturated and with unsteady speed
        const wow = delay(0.005);
        lfo(0.8, 0.0006, [wow.delayTime]);
        chain(pass('highpass', 120, 0.7), curve(x => Math.atan(x * 2) / 1.6), wow, pass('lowpass', 4200, 0.7));
        break;
      }
      case 'telephone':
        chain(pass('highpass', 400, 0.7), pass('highpass', 400, 0.7), curve(x => 1.6 * x / (1 + Math.abs(x))), pass('lowpass', 2800, 0.9));
        break;
      case 'echo': { // every repeat comes back quieter and darker
        const line = delay(0.35), tone = pass('lowpass', 2600, 0.7), feedback = gain(0.4);
        line.connect(tone).connect(feedback).connect(line);
        chain(gain(0.9));
        chain(line, gain(0.45));
        break;
      }
      case 'chorus':
        chain(gain(0.65));
        [[0.018, 0.31], [0.026, 0.43]].forEach(([time, speed]) => {
          const voice = delay(time);
          lfo(speed, 0.002, [voice.delayTime]);
          chain(voice, gain(0.4));
        });
        break;
      case 'reverb': {
        const room = add(this.ctx.createConvolver());
        room.buffer = this.room(1.8);
        chain(gain(0.8));
        chain(delay(0.02), room, gain(0.6));
        break;
      }
    }
    return () => {
      this.tail.disconnect(source);
      oscillators.forEach(oscillator => oscillator.stop());
      nodes.forEach(node => node.disconnect());
    };
  }

  /** The answer of a made-up room: noise that dies away, different on each side and always the same. */
  private room(seconds: number): AudioBuffer {
    const rate = this.ctx.sampleRate, length = Math.round(rate * seconds);
    const buffer = this.ctx.createBuffer(2, length, rate);
    let seed = 20261225;
    for (let side = 0; side < 2; side++) {
      const samples = buffer.getChannelData(side);
      for (let i = 0; i < length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        samples[i] = seed / 2147483648 * Math.exp(-6.9 * i / length);
      }
    }
    return buffer;
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.gain.value = 0;
    return node;
  }
}
