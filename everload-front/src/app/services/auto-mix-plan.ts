/** What the server heard in a song, in seconds; a tempo of 0 means no clear pulse. */
export interface MixPoints {
  startAt: number; endAt: number; bpm: number;
  headBpm: number; headBar: number; tailBpm: number; tailBar: number;
  /** Where the song gets going and where a strong part ends; 0 or nothing when they are not clear. */
  riseBpm?: number | null; riseAt?: number | null; fallBpm?: number | null; fallAt?: number | null;
  /** How loud it feels, in decibels. */
  level?: number | null;
}

/** One transition. Made by itself today; a person could write one by hand with the same fields. */
export interface MixPlan {
  /** `beat` keeps the drums of both together; `blend` only crosses them. */
  kind: 'beat' | 'blend';
  /** Second of the song that leaves in which the mix starts. */
  start: number;
  /** Second of the song that arrives which sounds at that moment. */
  enter: number;
  seconds: number;
  /** Speed of the song that arrives during the mix. */
  rate: number;
  /** Seconds between beats while both sound, 0 without a common pulse. */
  beat: number;
  /** The song that leaves goes away in an echo that repeats every this many seconds. */
  echo?: number;
  /** Volume for the song that arrives to sound as loud as the other. */
  gain?: number;
}

/** The song that arrives starts silently this much before, to fall exactly on the beat. */
export const LEAD = 3;
export const SHORTEST_LEAD = 1.2;
const LARGEST_CHANGE = 0.075;
const WANTED = 8;
/** Without the endings of the songs there is time for a longer one. */
const WANTED_CUT = 16;
const SHORTEST_SONG = 45;

/** Of several lengths, the nearest to the one wanted. */
const closest = (lengths: number[], wanted = WANTED) => lengths.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];

/** Speed that makes a tempo match another, also at half or double time. */
export function matchRate(bpm: number, wanted: number): number | null {
  if (!(bpm > 0) || !(wanted > 0)) return null;
  const rate = [1, 2, 0.5].map(times => wanted * times / bpm).sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0];
  return Math.abs(rate - 1) <= LARGEST_CHANGE ? rate : null;
}

/** From the end of a strong part of one song to where the next one gets going: both fall in the middle of the mix. */
function planCut(out: MixPoints | null, next: MixPoints | null, from: number): MixPlan | null {
  if (!out?.fallAt || !out.fallBpm || !next) return null;
  const { fallAt } = out;
  const beat = 60 / out.fallBpm;
  const rate = matchRate(next.riseBpm || next.headBpm, out.fallBpm);
  if (!rate) {
    const half = 3;
    if (fallAt - half < from + LEAD) return null;
    const enter = next.riseAt && next.riseAt > half ? next.riseAt - half : next.startAt;
    return { kind: 'blend', start: fallAt - half, enter, seconds: half * 2, rate: 1, beat: 0, echo: beat * 0.75 };
  }
  const bar = 240 / (next.riseBpm || next.headBpm);
  const pulse = Math.min(beat, bar / 4 / rate);
  const lengths = [4, 8, 16].map(bars => bars * beat * 4).filter(seconds => fallAt - seconds / 2 >= from + LEAD);
  if (!lengths.length) return null;
  const rises = lengths.filter(seconds => (next.riseAt || 0) - seconds / 2 * rate >= SHORTEST_LEAD * rate);
  const seconds = closest(rises.length ? rises : lengths, WANTED_CUT);
  const enter = rises.length ? next.riseAt! - seconds / 2 * rate : next.headBar + Math.max(0, Math.ceil((SHORTEST_LEAD * rate - next.headBar) / bar)) * bar;
  return { kind: 'beat', start: fallAt - seconds / 2, enter, seconds, rate, beat: pulse };
}

/** Seconds of silence of a mix: fewer when the song that arrives has not so many before that point. */
export function leadOf(plan: MixPlan): number { return plan.kind === 'beat' ? Math.min(LEAD, plan.enter / plan.rate) : 0; }

/** Volume that makes a song sound as loud as the one before it. */
export function matchLevel(out: MixPoints | null, next: MixPoints | null): number {
  if (out?.level == null || next?.level == null) return 1;
  return Math.max(0.45, Math.min(1.25, 10 ** ((out.level - next.level) / 20)));
}

/** How to go from one song to the next, or null when there is no room for it. [from] is the earliest moment to start.
 *  Unless they are heard [whole], songs are left and entered at their best moments. */
export function planMix(out: MixPoints | null, next: MixPoints | null, duration: number, nextDuration: number, from = 0, whole = true): MixPlan | null {
  if (duration < SHORTEST_SONG || (nextDuration > 0 && nextDuration < SHORTEST_SONG)) return null;
  const cut = whole ? null : planCut(out, next, from);
  if (cut) return cut;
  const end = Math.min(out?.endAt || duration, duration - 0.3);
  const rate = out && next ? matchRate(next.headBpm, out.tailBpm) : null;
  if (rate) {
    const beat = 60 / out!.tailBpm;
    const bar = beat * 4;
    const seconds = closest([2, 4, 8].map(bars => bars * bar));
    const start = out!.tailBar + Math.floor((end - seconds - out!.tailBar) / bar + 1e-6) * bar;
    const nextBar = 240 / next!.headBpm;
    const early = Math.max(0, Math.ceil((SHORTEST_LEAD * rate - next!.headBar) / nextBar));
    if (start >= from + LEAD) {
      return { kind: 'beat', start, enter: next!.headBar + early * nextBar, seconds, rate, beat: Math.min(beat, 60 / (next!.headBpm * rate)) };
    }
  }
  // Two different rhythms sound together as little as possible.
  const clash = !rate && !!out?.tailBpm && !!next?.headBpm;
  const wanted = !out || !next || clash ? 6 : WANTED;
  const start = Math.max(from, end - wanted);
  const seconds = Math.min(wanted, end - start);
  return seconds < 2 ? null : { kind: 'blend', start, enter: next?.startAt ?? 0, seconds, rate: 1, beat: 0 };
}

/** Whole beats aside, how far one song is ahead of the other. */
export function offBeat(difference: number, beat: number): number {
  return difference - Math.round(difference / beat) * beat;
}
