import { harmony, keyFit, keyName } from './auto-mix-harmony';
import { orderForMix } from './auto-mix-order';
import { MixPoints } from './auto-mix-plan';

describe('Order of an automatic mix', () => {
  const song = (bpm: number, tonality: number): MixPoints =>
    ({ startAt: 0, endAt: 200, bpm, headBpm: bpm, headBar: 0, tailBpm: bpm, tailBar: 150, tonality });

  it('knows which keys go together', () => {
    expect([keyFit(0, 21), keyFit(0, 7), keyFit(0, 6)]).toEqual([1, 0.5, -0.8]);
    expect([keyFit(-1, 3), keyFit(null, 3)]).toEqual([0, 0]);
    expect([keyName(21), keyName(6), keyName(-1), keyName(undefined)]).toEqual(['Am', 'F♯', '', '']);
    expect(harmony('900050070000', '900050070000')).toBeCloseTo(1, 5);
    expect(harmony('900050070000', '099909909999')).toBeLessThan(-0.5);
    expect(harmony('900050070000', undefined)).toBe(0);
  });

  it('puts together the songs with a similar tempo and key, from the one that sounds', () => {
    const order = orderForMix([song(120, 0), song(90, 2), song(124, 7), null, song(92, 2), song(121, 21), song(126, 7)]);
    expect(order).toEqual([0, 5, 2, 6, 1, 4, 3]);
    const kept = orderForMix([song(120, 0), song(90, 2), song(124, 7), null, song(92, 2), song(121, 21), song(126, 7)], (from, to) => from === 2 && to === 1);
    expect(kept.indexOf(1)).toBe(kept.indexOf(2) + 1);
    expect(orderForMix([])).toEqual([]);
    expect(orderForMix([null, song(120, 0)])).toEqual([0, 1]);
  });

  it('finds a place for each of many songs', () => {
    const songs = Array.from({ length: 60 }, (_, i) => song(90 + i * 37 % 60, i * 7 % 24));
    const order = orderForMix(songs);
    expect([...order].sort((a, b) => a - b)).toEqual(songs.map((_, i) => i));
    const jumps = (path: number[]) => path.slice(1).filter((place, i) => Math.abs(songs[place].bpm / songs[path[i]].bpm - 1) > 0.075).length;
    expect(jumps(order)).toBeLessThan(6);
  });
});
