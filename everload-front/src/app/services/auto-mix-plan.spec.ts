import { MixMoment, MixPoints, SHORTEST_LEAD, leadOf, matchLevel, matchRate, offBeat, planMix } from './auto-mix-plan';

describe('Automatic mix plan', () => {
  const song = (bpm: number, extra: Partial<MixPoints> = {}): MixPoints =>
    ({ startAt: 0.5, endAt: 195, bpm, headBpm: bpm, headBar: 0.6, tailBpm: bpm, tailBar: 150.2, ...extra });

  const at = (bpm: number, second: number, strength = 10, notes = '900050070000'): MixMoment => ({ bpm, at: second, strength, notes });

  it('matches tempos that are close, also at half or double time', () => {
    expect(matchRate(120, 124)).toBeCloseTo(1.0333, 3);
    expect(matchRate(70, 140)).toBe(1);
    expect(matchRate(100, 120)).toBeNull();
    expect(matchRate(0, 120)).toBeNull();
  });

  it('starts on a bar of both songs and lasts whole bars', () => {
    const plan = planMix(song(120), song(124), 200, 210)!;
    expect([plan.kind, plan.seconds]).toEqual(['beat', 8]);
    expect(plan.rate).toBeCloseTo(120 / 124, 4);
    expect((plan.start - 150.2) / 2).toBeCloseTo(Math.round((plan.start - 150.2) / 2), 5);
    expect(plan.start + plan.seconds).toBeLessThanOrEqual(195);
    expect(plan.start + plan.seconds).toBeGreaterThan(192.9);
    const bars = (plan.enter - 0.6) / (240 / 124);
    expect(bars).toBeCloseTo(Math.round(bars), 5);
    expect(plan.enter).toBeGreaterThanOrEqual(SHORTEST_LEAD * plan.rate);
    expect(leadOf(plan)).toBeCloseTo(Math.min(3, plan.enter / plan.rate), 5);
    for (const bpm of [66, 85, 100, 128, 150, 188]) {
      const { seconds } = planMix(song(bpm), song(bpm), 200, 200)!;
      expect(seconds).toBeGreaterThan(5);
      expect(seconds).toBeLessThan(12);
    }
  });

  it('crosses songs that do not match without leaving gaps', () => {
    expect(planMix(song(90), song(130), 200, 200)).toEqual(jasmine.objectContaining({ kind: 'blend', start: 189, enter: 0.5, seconds: 6, rate: 1, beat: 0 }));
    expect(planMix(song(0), song(130), 200, 200)!.seconds).toBe(8);
    expect(planMix(null, null, 200, 0)).toEqual(jasmine.objectContaining({ kind: 'blend', start: 193.7, enter: 0, seconds: 6, rate: 1, beat: 0 }));
  });

  it('goes from a strong part to where the next song gets going', () => {
    const out = song(120, { falls: [at(120, 110)] });
    const plan = planMix(out, song(124, { rises: [at(124, 40)] }), 200, 200, 0, false)!;
    expect([plan.kind, plan.start, plan.seconds]).toEqual(['beat', 102, 16]);
    expect(plan.enter + 8 * plan.rate).toBeCloseTo(40, 5);
    expect(planMix(out, song(124, { rises: [at(124, 40)] }), 200, 200, 0)!.start).toBeGreaterThan(180);
    expect(planMix(out, song(90, { rises: [at(90, 40)] }), 200, 200, 0, false)).toEqual(jasmine.objectContaining({ kind: 'blend', start: 107, enter: 37, seconds: 6, rate: 1, beat: 0, echo: 0.375 }));
    expect(planMix(out, song(120, { rises: [at(120, 6)] }), 200, 200, 0, false)).toEqual(jasmine.objectContaining({ seconds: 8, enter: 2 }));
    expect(planMix(out, song(90), 200, 200, 0, false)!.enter).toBe(0.5);
    const early = planMix(out, song(120), 200, 200, 0, false)!;
    expect((early.enter - 0.6) / 2).toBeCloseTo(1, 5);
    // Past that moment, or without one, it waits for the end.
    expect(planMix(out, song(124), 200, 200, 108, false)!.start).toBeGreaterThan(180);
    expect(planMix(song(120), song(124), 200, 200, 0, false)!.start).toBeGreaterThan(180);
  });

  it('keeps songs that clash together as little as possible', () => {
    const cut = (notes: string, key: number) => planMix(song(120, { falls: [at(120, 110)], tonality: 0 }), song(120, { rises: [at(120, 40, 10, notes)], tonality: key }), 200, 200, 0, false)!.seconds;
    expect([cut('900050070000', 0), cut('555550000000', 2), cut('090000900009', 6)]).toEqual([16, 8, 4]);
    const whole = (key: number) => planMix(song(120, { tonality: 0 }), song(120, { tonality: key }), 200, 200)!.seconds;
    expect([whole(9 + 12), whole(1)]).toEqual([8, 4]);
  });

  it('compares several moments and does not repeat the ways that were not liked', () => {
    const out = song(120, { falls: [at(120, 100, 10, '090000900009'), at(120, 130, 9)] });
    const next = song(120, { rises: [at(120, 40, 10), at(120, 60, 6)] });
    const ways: string[] = [];
    for (let i = 0; i < 5; i++) ways.push(planMix(out, next, 200, 200, 0, false, 0, ways)!.id!);
    expect(ways.slice(0, 2)).toEqual(['130>40', '130>60']);
    expect(new Set(ways).size).toBe(5);
    // With nothing else left, the first one again.
    const all = Array.from({ length: 40 }).reduce<string[]>(tried => [...tried, planMix(out, next, 200, 200, 0, false, 0, tried)!.id!], []);
    expect(all[39]).toBe('130>40');
    // A song that has just begun to be heard is not left at once.
    expect(planMix(out, next, 200, 200, 0, false, 90)!.start).toBeGreaterThan(120);
  });

  it('matches how loud two songs are, up to a point', () => {
    expect(matchLevel(song(1, { level: -16 }), song(1, { level: -10 }))).toBeCloseTo(0.5, 2);
    expect(matchLevel(song(1, { level: -8 }), song(1, { level: -20 }))).toBe(1.25);
    expect(matchLevel(song(1), null)).toBe(1);
  });

  it('uses what is left of the song, or nothing when it is too little or the song is short', () => {
    expect(planMix(song(120), song(120), 200, 200, 190)).toEqual(jasmine.objectContaining({ kind: 'blend', start: 190, seconds: 5 }));
    expect(planMix(song(120), song(120), 200, 200, 194)).toBeNull();
    expect(planMix(null, null, 30, 200)).toBeNull();
    expect(planMix(null, null, 200, 30)).toBeNull();
  });

  it('measures how far apart two rhythms are', () => {
    expect(offBeat(0.52, 0.5)).toBeCloseTo(0.02, 5);
    expect(offBeat(-0.48, 0.5)).toBeCloseTo(0.02, 5);
  });
});
