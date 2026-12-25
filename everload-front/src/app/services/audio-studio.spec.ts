import { autoPreamp, eqResponse, PRO_FREQUENCIES, PRO_Q, SIMPLE_FREQUENCIES, SOUND_EFFECTS, StudioChain } from './audio-studio';

describe('audio studio', () => {
  const rate = 48000;

  /** Renders a tone through the chain and returns the level of its last half. */
  async function level(frequency: number, setup: (chain: StudioChain) => void): Promise<number> {
    const ctx = new OfflineAudioContext(1, rate, rate);
    const chain = new StudioChain(ctx);
    const tone = new OscillatorNode(ctx, { frequency });
    const volume = new GainNode(ctx, { gain: 0.1 });
    tone.connect(volume).connect(chain.input);
    chain.output.connect(ctx.destination);
    setup(chain);
    tone.start();
    const samples = (await ctx.startRendering()).getChannelData(0).slice(rate / 2);
    return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) / (0.1 / Math.SQRT2);
  }

  it('draws the same curve that the browser filters apply', () => {
    const ctx = new OfflineAudioContext(1, 1, rate);
    const frequencies = Float32Array.from([25, 60, 200, 700, 1000, 3000, 9000, 16000, 19000]);
    const measured = (gains: number[], make: (i: number) => Partial<BiquadFilterOptions>) => {
      const total = Array.from(frequencies, () => 0);
      gains.forEach((gain, i) => {
        const mag = new Float32Array(frequencies.length);
        new BiquadFilterNode(ctx, { ...make(i), gain }).getFrequencyResponse(frequencies, mag, new Float32Array(frequencies.length));
        mag.forEach((value, at) => total[at] += 20 * Math.log10(value));
      });
      return total;
    };
    const simple = [6, -4, 3, 5, -7];
    measured(simple, i => ({ type: i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking', frequency: SIMPLE_FREQUENCIES[i], Q: 1 }))
      .forEach((dB, at) => expect(eqResponse(simple, frequencies[at], rate)).toBeCloseTo(dB, 1));
    const pro = [1, 2, -3, 4, 5, -6, 7, 0, 2, -1, 3, 4];
    measured(pro, i => ({ type: 'peaking', frequency: PRO_FREQUENCIES[i], Q: PRO_Q }))
      .forEach((dB, at) => expect(eqResponse(pro, frequencies[at], rate)).toBeCloseTo(dB, 1));
  });

  it('takes off the combined peak of neighbouring bands and nothing from cuts', () => {
    expect(autoPreamp([0, 0, 0, 0, 0])).toBe(0);
    expect(autoPreamp([-6, -6, 0, 0, 0])).toBeCloseTo(0, 1);
    expect(autoPreamp([0, 0, 0, 0, 6, 6, 6, 0, 0, 0, 0, 0])).toBeLessThan(-7);
  });

  it('is transparent by default and applies curve and preamp', async () => {
    expect(await level(1000, () => {})).toBeCloseTo(1, 2);
    const gains = PRO_FREQUENCIES.map(frequency => frequency === 1500 ? 6 : 0);
    expect(await level(1500, chain => chain.setCurve(gains, 0))).toBeCloseTo(2, 1);
    expect(await level(1500, chain => chain.setCurve(gains, -6))).toBeCloseTo(1, 1);
  });

  it('colours the sound with every effect without silencing it or running away', async () => {
    for (const effect of SOUND_EFFECTS) {
      const result = await level(400, chain => chain.setEffect(effect));
      expect(result).withContext(effect).toBeGreaterThan(0.25);
      expect(result).withContext(effect).toBeLessThan(2.2);
    }
    expect(await level(5000, chain => chain.setEffect('underwater'))).toBeLessThan(0.05);
    expect(await level(60, chain => chain.setEffect('telephone'))).toBeLessThan(0.1);
  });
});
