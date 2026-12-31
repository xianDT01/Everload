import { harmony, keyFit } from './auto-mix-harmony';

/** A bar where a song changes, by how many decibels, and how much of each note there is around it. */
export interface MixMoment { bpm: number; at: number; strength: number; notes: string; }

/** What the server heard in a song, in seconds; a tempo of 0 means no clear pulse. */
export interface MixPoints {
  startAt: number; endAt: number; bpm: number;
  headBpm: number; headBar: number; tailBpm: number; tailBar: number;
  /** Where the song gets going and where a strong part ends, the clearest first. */
  rises?: MixMoment[] | null; falls?: MixMoment[] | null;
  /** From 0, C major, to 23, B minor; -1 when it is not clear. */
  tonality?: number | null;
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
  /** Tells apart the ways of going from one song to another. */
  id?: string;
  /** How good it is expected to sound, next to the other ways. */
  score?: number;
}

/** The song that arrives starts silently this much before, to fall exactly on the beat. */
export const LEAD = 3;
export const SHORTEST_LEAD = 1.2;
const LARGEST_CHANGE = 0.075;
const WANTED = 8;
/** Without the endings of the songs there is time for a longer one. */
const WANTED_CUT = 16;
const SHORTEST_SONG = 45;
/** What is heard of a song before leaving it, if possible. */
const SHORTEST_PART = 60;
/** What a length that is not the most suitable loses. */
const OTHER_LENGTH = 0.6;

/** Of several lengths, the nearest to the one wanted. */
function closest(lengths: number[], wanted = WANTED): number {
  lengths.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
  return lengths[0];
}

/** Speed that makes a tempo match another, also at half or double time. */
export function matchRate(bpm: number, wanted: number): number | null {
  if (!(bpm > 0) || !(wanted > 0)) return null;
  const rate = [1, 2, 0.5].map(times => wanted * times / bpm).sort((a, b) => Math.abs(a - 1) - Math.abs(b - 1))[0];
  return Math.abs(rate - 1) <= LARGEST_CHANGE ? rate : null;
}

/** Seconds that two songs can sound together: the worse their notes agree, the fewer. */
function wantedCut(fit: number): number {
  if (fit >= 0.3) return WANTED_CUT;
  return fit >= 0 ? 8 : 4;
}

/** From the end of a strong part of one song to where the next one gets going: both fall in the middle of the mix. */
function beatCut(fall: MixMoment, rise: MixMoment | null, next: MixPoints, from: number, fit: number): MixPlan[] {
  const bpm = rise?.bpm || next.headBpm;
  const rate = matchRate(bpm, fall.bpm);
  if (!rate) return [];
  const beat = 60 / fall.bpm;
  const bar = 240 / bpm;
  const lengths = [2, 4, 8, 16].map(bars => bars * beat * 4)
    .filter(seconds => fall.at - seconds / 2 >= from + LEAD && (!rise || rise.at - seconds / 2 * rate >= SHORTEST_LEAD * rate));
  const first = next.headBar + Math.max(0, Math.ceil((SHORTEST_LEAD * rate - next.headBar) / bar)) * bar;
  // The most suitable length goes first; the others are for whom likes them.
  closest(lengths, wantedCut(fit));
  return lengths.map(seconds => ({ kind: 'beat', start: fall.at - seconds / 2, enter: rise ? rise.at - seconds / 2 * rate : first, seconds, rate,
    beat: Math.min(beat, bar / 4 / rate) }));
}

/** The song that leaves goes away in an echo just when the next one gets going. */
function echoCut(fall: MixMoment, rise: MixMoment | null, next: MixPoints, from: number): MixPlan | null {
  const half = 3;
  if (fall.at - half < from + LEAD) return null;
  const enter = rise && rise.at > half ? rise.at - half : next.startAt;
  return { kind: 'blend', start: fall.at - half, enter, seconds: half * 2, rate: 1, beat: 0, echo: 45 / fall.bpm };
}

/** Every way of going from one song to the next without hearing them whole, the best first. [entered] is the second in
 *  which the song that leaves began to be heard. */
function planCuts(out: MixPoints | null, next: MixPoints | null, from: number, entered: number): MixPlan[] {
  if (!out?.falls?.length || !next) return [];
  const plans: MixPlan[] = [];
  const rises = next.rises?.length ? next.rises : [null];
  const clearest = (moments: (MixMoment | null)[]) => Math.max(1, ...moments.map(moment => moment?.strength ?? 0));
  for (const fall of out.falls) {
    for (const rise of rises) {
      const fit = (harmony(fall.notes, rise?.notes) + keyFit(out.tonality, next.tonality)) / 2;
      const clear = 0.7 * fall.strength / clearest(out.falls) + 0.7 * (rise?.strength ?? 0) / clearest(rises)
        - 2 * Math.max(0, 1 - (fall.at - entered) / SHORTEST_PART);
      const id = `${Math.round(fall.at)}>${Math.round(rise?.at ?? 0)}`;
      beatCut(fall, rise, next, from, fit).forEach((beat, place) => {
        const tooShort = beat.seconds < wantedCut(fit) * 0.6 ? 0.3 : 0;
        plans.push({ ...beat, id: place ? `${id}x${Math.round(beat.seconds / beat.beat / 4)}` : id,
          score: clear + fit - 0.4 * Math.abs(beat.rate - 1) / LARGEST_CHANGE - (place ? OTHER_LENGTH * place : tooShort) });
      });
      const echo = echoCut(fall, rise, next, from);
      if (echo) plans.push({ ...echo, id: id + 'e', score: clear - 1.5 });
    }
  }
  return plans.sort((a, b) => b.score! - a.score!);
}

/** Seconds of silence of a mix: fewer when the song that arrives has not so many before that point. */
export function leadOf(plan: MixPlan): number { return plan.kind === 'beat' ? Math.min(LEAD, plan.enter / plan.rate) : 0; }

/** Volume that makes a song sound as loud as the one before it. */
export function matchLevel(out: MixPoints | null, next: MixPoints | null): number {
  if (out?.level == null || next?.level == null) return 1;
  return Math.max(0.45, Math.min(1.25, 10 ** ((out.level - next.level) / 20)));
}

/**
 * How to go from one song to the next, or null when there is no room for it. [from] is the earliest moment to start.
 * Unless they are heard [whole], songs are left and entered at their best moments. The ways in [disliked] are left for
 * when there is no other, and [lean] says how much the person usually likes the ones of each kind.
 */
export function planMix(out: MixPoints | null, next: MixPoints | null, duration: number, nextDuration: number, from = 0, whole = true,
  entered = 0, disliked: string[] = [], lean: (plan: MixPlan) => number = () => 0): MixPlan | null {
  if (duration < SHORTEST_SONG || (nextDuration > 0 && nextDuration < SHORTEST_SONG)) return null;
  const all = [...(whole ? [] : planCuts(out, next, from, entered)), ...planEnds(out, next, duration, from)];
  const fresh = all.filter(plan => !disliked.includes(plan.id!));
  // A way that shares a moment with one that was not liked may well have the same problem.
  const moments = (id: string) => /^(\d+)>(\d+)/.exec(id)?.slice(1) ?? [];
  const refused = disliked.map(moments);
  const doubts = ([leaves, enters]: string[]) => 0.4 * refused.filter(([left]) => left && left === leaves).length + 0.4 * refused.filter(([, entered]) => entered && entered === enters).length;
  const value = new Map(fresh.map(plan => [plan, plan.score! + lean(plan) - doubts(moments(plan.id!))]));
  const best = (plans: MixPlan[]) => [...plans].sort((a, b) => value.get(b)! - value.get(a)!)[0];
  return best(fresh) ?? all.find(plan => plan.id === disliked[0]) ?? all[0] ?? null;
}

/** From the end of a song to the beginning of the next one. */
function planEnds(out: MixPoints | null, next: MixPoints | null, duration: number, from: number): MixPlan[] {
  const end = Math.min(out?.endAt || duration, duration - 0.3);
  const rate = out && next ? matchRate(next.headBpm, out.tailBpm) : null;
  const plans: MixPlan[] = [];
  if (rate) {
    const beat = 60 / out!.tailBpm;
    const bar = beat * 4;
    const nextBar = 240 / next!.headBpm;
    const early = Math.max(0, Math.ceil((SHORTEST_LEAD * rate - next!.headBar) / nextBar));
    const clash = keyFit(out!.tonality, next!.tonality) < 0;
    for (const wanted of clash ? [4, WANTED] : [WANTED, 4]) {
      const seconds = closest([2, 4, 8].map(bars => bars * bar), wanted);
      const start = out!.tailBar + Math.floor((end - seconds - out!.tailBar) / bar + 1e-6) * bar;
      if (start < from + LEAD || plans.some(plan => plan.seconds === seconds)) continue;
      plans.push({ kind: 'beat', start, enter: next!.headBar + early * nextBar, seconds, rate, beat: Math.min(beat, 60 / (next!.headBpm * rate)),
        id: 'end' + Math.round(seconds / bar), score: -2 - plans.length / 10 });
    }
  }
  // Two different rhythms sound together as little as possible.
  const clash = !rate && !!out?.tailBpm && !!next?.headBpm;
  const wanted = !out || !next || clash ? 6 : WANTED;
  const start = Math.max(from, end - wanted);
  const seconds = Math.min(wanted, end - start);
  if (seconds >= 2) plans.push({ kind: 'blend', start, enter: next?.startAt ?? 0, seconds, rate: 1, beat: 0, id: 'end', score: -3 });
  return plans;
}

/** Whole beats aside, how far one song is ahead of the other. */
export function offBeat(difference: number, beat: number): number {
  return difference - Math.round(difference / beat) * beat;
}
