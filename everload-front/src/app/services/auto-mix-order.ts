import { harmony, keyFit } from './auto-mix-harmony';
import { MixPoints, matchRate } from './auto-mix-plan';

const PATIENCE_MS = 250;
/** More than any other reason to separate two songs. */
const TOGETHER = 20;

/** How badly one song goes after another. */
export function clash(out: MixPoints, next: MixPoints): number {
  const fall = out.falls?.[0];
  const rise = next.rises?.[0];
  const rate = matchRate(rise?.bpm || next.headBpm, fall?.bpm || out.tailBpm);
  const tempo = rate ? 8 * Math.abs(rate - 1) : 3;
  const notes = fall && rise ? (harmony(fall.notes, rise.notes) + keyFit(out.tonality, next.tonality)) / 2 : keyFit(out.tonality, next.tonality);
  return tempo + 1 - notes + (fall ? 0 : 0.3);
}

/**
 * The order in which some songs go best one after another, as indexes. The first one stays where it is, and the ones
 * that could not be listened to go last. The pairs that go [together] are not split.
 */
export function orderForMix(songs: (MixPoints | null | undefined)[], together: (from: number, to: number) => boolean = () => false): number[] {
  const known = songs.map((_, index) => index).filter(index => index === 0 || songs[index]);
  const unknown = songs.map((_, index) => index).filter(index => index > 0 && !songs[index]);
  const price = (from: number, to: number) => {
    const [out, next] = [songs[from], songs[to]];
    return out && next ? clash(out, next) - (together(from, to) ? TOGETHER : 0) : 0;
  };
  const cost = known.map(from => known.map(to => price(from, to)));
  const path = known.length ? [0] : [];
  const left = new Set(known.map((_, place) => place).slice(1));
  while (left.size) {
    const last = path[path.length - 1];
    let best = -1;
    for (const place of left) if (best < 0 || cost[last][place] < cost[last][best]) best = place;
    path.push(best);
    left.delete(best);
  }
  improve(path, cost);
  return [...path.map(place => known[place]), ...unknown];
}

/** Where the run of [size] songs that starts [at] a place fits better than where it is, or -1. */
function betterPlace(path: number[], cost: number[][], at: number, size: number): number {
  const step = (from: number | undefined, to: number | undefined) => from === undefined || to === undefined ? 0 : cost[from][to];
  const saved = step(path[at - 1], path[at]) + step(path[at + size - 1], path[at + size]) - step(path[at - 1], path[at + size]);
  let gain = 1e-6;
  let place = -1;
  for (let to = 1; to <= path.length; to++) {
    if (to >= at && to <= at + size) continue;
    const spent = step(path[to - 1], path[at]) + step(path[at + size - 1], path[to]) - step(path[to - 1], path[to]);
    if (saved - spent > gain) { gain = saved - spent; place = to; }
  }
  return place;
}

/** Always taking the best next song leaves the odd ones for the end: moving short runs elsewhere finds them a better place. */
function improve(path: number[], cost: number[][]): void {
  const limit = performance.now() + PATIENCE_MS;
  for (let better = true; better && performance.now() < limit;) {
    better = false;
    for (let size = 1; size <= 3; size++) {
      for (let at = 1; at + size <= path.length; at++) {
        const place = betterPlace(path, cost, at, size);
        if (place < 0) continue;
        const run = path.splice(at, size);
        path.splice(place > at ? place - size : place, 0, ...run);
        better = true;
      }
    }
  }
}
