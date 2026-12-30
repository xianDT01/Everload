/** Pro equaliser curve for the main player. */
export const SIMPLE_FREQUENCIES = [60, 250, 1000, 4000, 16000];
/** 12 bands at equal musical distance (0.85 octaves) from 25 Hz to 16 kHz. */
export const PRO_FREQUENCIES = [25, 45, 80, 145, 260, 460, 830, 1500, 2700, 4800, 8700, 16000];
/** The Q whose bandwidth is that same distance, so each band ends where the next one starts. */
export const PRO_Q = 1.7;
export const EQ_LIMIT_DB = 12;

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

/** preamp → 12 bands. Transparent until something is switched on. */
export class StudioChain {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly bands: BiquadFilterNode[];

  constructor(private readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bands = PRO_FREQUENCIES.map(frequency => {
      const band = ctx.createBiquadFilter();
      band.type = 'peaking';
      band.frequency.value = frequency;
      band.Q.value = PRO_Q;
      band.gain.value = 0;
      return band;
    });
    this.bands.reduce((from: AudioNode, to) => from.connect(to), this.input).connect(this.output);
  }

  setCurve(gains: readonly number[], preampDb: number): void {
    const now = this.ctx.currentTime;
    this.bands.forEach((band, i) => band.gain.setTargetAtTime(gains[i] ?? 0, now, 0.02));
    this.input.gain.setTargetAtTime(Math.pow(10, preampDb / 20), now, 0.02);
  }
}
