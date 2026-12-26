import { ANALYSIS_RATE, analyseSong, detectBpm, wavePeaks } from './bpm-analysis';
import { clock, crossGain, following, insertSongs, matchPitch, moveSong, readMemory, removeSong, eqCurve, shuffleSongs } from './bpm-mix';
import { BpmSampler, EFFECTS, renderEffect } from './bpm-sampler';
import { song } from './now-playing-harness.spec';

/** Kick on each beat, hat between beats and a snare on two and four, over some noise. */
function drums(bpm: number, seconds = 40): Float32Array {
  const samples = new Float32Array(seconds * ANALYSIS_RATE);
  let seed = 7;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const hit = (at: number, length: number, sound: (t: number) => number) => {
    const from = Math.round(at * ANALYSIS_RATE);
    for (let i = 0; i < length * ANALYSIS_RATE && from + i < samples.length; i++) samples[from + i] += sound(i / ANALYSIS_RATE) * Math.exp(-i / ANALYSIS_RATE * 18);
  };
  const beat = 60 / bpm;
  for (let i = 0; i * beat < seconds; i++) {
    hit(i * beat, 0.2, t => Math.sin(2 * Math.PI * 60 * t));
    hit((i + 0.5) * beat, 0.04, () => noise() * 0.25);
    if (i % 2) hit(i * beat, 0.12, () => noise() * 0.5);
  }
  return samples.map(value => value + noise() * 0.02);
}

describe('BPM of a song', () => {
  for (const bpm of [84, 95.5, 100, 118, 128, 140]) {
    it(`counts ${bpm} beats per minute`, () => expect(Math.abs(detectBpm(drums(bpm)) - bpm)).toBeLessThan(0.35));
  }

  it('may count the fastest songs at half time', () => expect([87, 174].some(bpm => Math.abs(detectBpm(drums(174)) - bpm) < 0.35)).toBeTrue());

  it('says nothing about silence, noise or a very short sound', () => {
    let seed = 3;
    expect(detectBpm(new Float32Array(20 * ANALYSIS_RATE))).toBe(0);
    expect(detectBpm(new Float32Array(20 * ANALYSIS_RATE).map(() => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1))).toBe(0);
    expect(detectBpm(drums(120, 3))).toBe(0);
  });

  it('draws the loudest point of each slice', () => {
    expect(wavePeaks(Float32Array.from([0.1, -0.5, 0.25, 0]), 2)).toEqual([1, 0.5]);
    expect(wavePeaks(new Float32Array(4), 2)).toEqual([0, 0]);
  });

  it('downloads and decodes the song, and fails on a bad answer', async () => {
    const wav = (samples: Float32Array) => {
      const bytes = new DataView(new ArrayBuffer(44 + samples.length * 2));
      const text = (at: number, value: string) => [...value].forEach((c, i) => bytes.setUint8(at + i, c.charCodeAt(0)));
      text(0, 'RIFF'); bytes.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt '); bytes.setUint32(16, 16, true);
      bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true); bytes.setUint32(24, ANALYSIS_RATE, true); bytes.setUint32(28, ANALYSIS_RATE * 2, true);
      bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true); text(36, 'data'); bytes.setUint32(40, samples.length * 2, true);
      samples.forEach((value, i) => bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
      return bytes.buffer;
    };
    const net = spyOn(window, 'fetch').and.resolveTo(new Response(wav(drums(120, 12))));
    const result = await analyseSong('song', new AbortController().signal, 50);
    expect(Math.abs(result.bpm - 120)).toBeLessThan(0.5);
    expect(result.peaks.length).toBe(50);
    net.and.resolveTo(new Response('', { status: 404 }));
    await expectAsync(analyseSong('song', new AbortController().signal)).toBeRejected();
  });
});

describe('mix rules', () => {
  const songs = (...names: string[]) => names.map(name => ({ track: song(name), pathId: 1 }));
  const names = (list: { songs: { track: { path: string } }[] }) => list.songs.map(item => item.track.path).join('');

  it('keeps the loudness while crossing', () => {
    expect([crossGain('A', -1), crossGain('B', 1)]).toEqual([1, 1]);
    expect(crossGain('A', 1)).toBeCloseTo(0); expect(crossGain('B', -1)).toBeCloseTo(0);
    expect(crossGain('A', 0) ** 2 + crossGain('B', 0) ** 2).toBeCloseTo(1);
  });

  it('matches the tempo, also at half time, and gives up when it is too far', () => {
    expect(matchPitch(120, 126, 0.08)).toBeCloseTo(0.05);
    expect(matchPitch(70, 140, 0.08)).toBeCloseTo(0);
    expect(matchPitch(100, 130, 0.08)).toBeNull();
    expect(matchPitch(0, 130, 0.08)).toBeNull();
  });

  it('writes the time of the display', () => {
    expect([clock(0), clock(65.48), clock(-3), clock(NaN), clock(3600)]).toEqual(['00:00.0', '01:05.4', '00:00.0', '00:00.0', '60:00.0']);
  });

  it('follows its own list and then the other one', () => {
    const lists = { A: { songs: songs('a', 'b'), index: 0 }, B: { songs: songs('x'), index: -1 } };
    expect(following(lists, 'A')).toEqual({ list: 'A', index: 1 });
    lists.A.index = 1;
    expect(following(lists, 'A')).toEqual({ list: 'B', index: 0 });
    lists.B.index = 0;
    expect(following(lists, 'B')).toBeNull();
  });

  it('keeps the mark on the loaded song while the list changes', () => {
    let list = { songs: songs('a', 'b', 'c'), index: 1 };
    list = insertSongs(list, songs('x', 'y'), 0);
    expect([names(list), list.index]).toEqual(['xyabc', 3]);
    list = moveSong(list, 3, 0);
    expect([names(list), list.index]).toEqual(['bxyac', 0]);
    list = moveSong(list, 0, 5);
    expect([names(list), list.index]).toEqual(['xyacb', 4]);
    expect(moveSong(list, 9, 0)).toBe(list);
    list = removeSong(list, 0);
    expect([names(list), list.index]).toEqual(['yacb', 3]);
    list = removeSong(list, 3);
    expect([names(list), list.index]).toEqual(['yac', 2]);
  });

  it('ignores a damaged memory', () => {
    expect(readMemory('{oops')).toEqual({ lists: { A: [], B: [] }, fade: 6, auto: false, range: 0.08, mixer: true });
    const saved = { lists: { A: [...songs('a'), { track: {} }, null], B: 'no' }, fade: 12, auto: true, range: 0.16 };
    const read = readMemory(JSON.stringify(saved));
    expect([read.lists.A.length, read.lists.B.length, read.fade, read.auto, read.range]).toEqual([1, 0, 12, true, 0.16]);
  });
});

describe('BPM sampler and equaliser', () => {
  it('calculates every effect, audible, without clipping and ending in silence', () => {
    for (const effect of EFFECTS) {
      const samples = renderEffect(effect, 8000);
      const top = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      expect(top).withContext(effect).toBeGreaterThan(0.2);
      expect(top).withContext(effect).toBeLessThan(0.81);
      expect(Math.abs(samples[samples.length - 1])).withContext(effect).toBeLessThan(0.05);
      expect(samples.every(Number.isFinite)).withContext(effect).toBeTrue();
    }
  });

  it('is silent until a key is pressed and can close', () => {
    const sampler = new BpmSampler();
    sampler.setVolume(0); expect(sampler.data()).toBeNull();
    sampler.prepare(); sampler.prepare(); expect(sampler.data()).toBeNull();
    sampler.pitch = 0.2; sampler.play('CLAP'); sampler.play('CLAP');
    expect(sampler.data()!.length).toBeGreaterThan(0);
    sampler.stop(); sampler.close(); sampler.close();
    expect(sampler.data()).toBeNull();
  });

  it('draws the line of the equaliser', () => {
    const at = (path: string, x: number) => Number(new RegExp('[ML]' + x + ' ([\\d.]+)').exec(path)![1]);
    expect(at(eqCurve([0, 0, 0, 0, 0]), 50)).toBe(20);
    const low = eqCurve([12, 0, 0, 0, -12]);
    expect(at(low, 0)).toBeLessThan(10); expect(at(low, 100)).toBeGreaterThan(30);
  });

  it('shuffles only what is still to sound', () => {
    const list = { songs: ['a', 'b', 'c', 'd'].map(name => ({ track: song(name), pathId: 1 })), index: 1 };
    const mixed = shuffleSongs(list, () => 0);
    expect(mixed.songs.map(entry => entry.track.path)).toEqual(['a', 'b', 'd', 'c']);
    expect(mixed.index).toBe(1);
  });
});
