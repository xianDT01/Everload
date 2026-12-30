import { MixPlan, offBeat } from './auto-mix-plan';

const CUT_DB = -30;
const THIN_DB = -16;
const STEPS = 64;
/** A song made quieter or louder to match the other goes back to its own volume so slowly that it is not noticed. */
const OWN_LEVEL_SECONDS = 40;

/**
 * A control that moves along the time. It remembers its own path: not every browser says where a control is while it
 * moves, and some refuse to change it in the middle of a curve.
 */
export class Fader {
  private path: [number, number][] = [];

  constructor(private readonly ctx: BaseAudioContext, private readonly param: AudioParam, value: number) {
    param.value = value;
    this.path = [[0, value]];
  }

  get value(): number {
    const now = this.ctx.currentTime;
    const next = this.path.findIndex(([time]) => time > now);
    if (next < 0) return this.path[this.path.length - 1][1];
    if (next === 0) return this.path[0][1];
    const [[from, before], [to, after]] = [this.path[next - 1], this.path[next]];
    return before + (after - before) * (now - from) / (to - from);
  }

  /** Goes in straight lines through some moments and values, from [first] or from where it is now. */
  move(points: [number, number][], first = this.value): void {
    const now = this.ctx.currentTime;
    this.param.cancelScheduledValues(now);
    this.param.setValueAtTime(first, now);
    this.path = [[now, first], ...points.filter(([time]) => time > now)];
    for (const [time, value] of this.path.slice(1)) this.param.linearRampToValueAtTime(value, time);
  }

  follow(value: (x: number) => number, at: number, seconds: number): void {
    this.move(Array.from({ length: STEPS + 1 }, (_, i) => [at + seconds * i / STEPS, value(i / STEPS)]), value(0));
  }
}

/** From 0 to 1 between two moments of the mix. */
const between = (x: number, from: number, to: number) => Math.max(0, Math.min(1, (x - from) / (to - from)));
const rise = (x: number) => Math.sin(x * Math.PI / 2);
const decibels = (amount: number, floor: number) => Math.max(floor, 20 * Math.log10(Math.max(amount, 1e-4)));

/** How each side of a mix changes, from 0 to 1 along it. What one song loses, the other one gains at the same time. */
export function mixShape(plan: MixPlan) {
  if (plan.beat) {
    // The songs change places on the bar in the middle: first the voices, then the bass.
    const bar = plan.beat * 4 / plan.seconds;
    const bass = (x: number) => between(x, 0.5 - bar, 0.5);
    const voice = (x: number) => between(x, Math.max(0, 0.5 - 2 * bar), 0.5);
    return {
      arrive: { gain: (x: number) => rise(between(x, 0, 0.5)), bass: (x: number) => decibels(rise(bass(x)), CUT_DB), voice: (x: number) => decibels(rise(voice(x)), THIN_DB) },
      leave: { gain: (x: number) => rise(1 - between(x, 0.5, 1)), bass: (x: number) => decibels(rise(1 - bass(x)), CUT_DB), voice: (x: number) => decibels(rise(1 - voice(x)), THIN_DB) }
    };
  }
  const [from, to] = plan.echo ? [0.3, 0.55] : [0, 1];
  const pass = (x: number) => between(x, from, to);
  const bass = (x: number) => between(x, plan.echo ? 0.4 : 0.3, plan.echo ? 0.5 : 0.7);
  return {
    arrive: { gain: (x: number) => rise(pass(x)), bass: (x: number) => decibels(rise(bass(x)), CUT_DB), voice: () => 0 },
    leave: { gain: (x: number) => rise(1 - pass(x)), bass: (x: number) => decibels(rise(1 - bass(x)), CUT_DB), voice: () => 0 }
  };
}

/** One song of the player with its own bass, voice and volume, before the equaliser they share. */
export class MixChannel {
  private readonly bass: BiquadFilterNode;
  private readonly voice: BiquadFilterNode;
  private readonly gain: GainNode;
  private readonly send: GainNode;
  private readonly delay: DelayNode;
  private readonly faders: { gain: Fader; bass: Fader; voice: Fader; send: Fader };

  constructor(private readonly ctx: BaseAudioContext, readonly audio: HTMLMediaElement, source: AudioNode, output: AudioNode) {
    const filter = (type: BiquadFilterType, frequency: number) => {
      const node = ctx.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.gain.value = 0;
      return node;
    };
    const volume = (value: number) => {
      const node = ctx.createGain();
      node.gain.value = value;
      return node;
    };
    this.bass = filter('lowshelf', 180);
    this.voice = filter('peaking', 1000);
    this.voice.Q.value = 0.5;
    this.gain = volume(1);
    source.connect(this.bass);
    this.bass.connect(this.voice);
    this.voice.connect(this.gain);
    this.gain.connect(output);

    this.send = volume(0);
    this.delay = ctx.createDelay(2);
    const thin = filter('highpass', 350);
    const again = volume(0.55);
    this.voice.connect(this.send);
    this.send.connect(this.delay);
    this.delay.connect(thin);
    thin.connect(again);
    again.connect(this.delay);
    thin.connect(output);
    const fader = (param: AudioParam, value: number) => new Fader(ctx, param, value);
    this.faders = { gain: fader(this.gain.gain, 1), bass: fader(this.bass.gain, 0), voice: fader(this.voice.gain, 0), send: fader(this.send.gain, 0) };
  }

  /** Untouched sound. */
  reset(): void {
    const { gain, bass, voice, send } = this.faders;
    gain.move([], 1);
    for (const fader of [bass, voice, send]) fader.move([], 0);
  }

  /** Goes on alone from how it sounds now, without jumps. */
  settle(): void {
    const now = this.ctx.currentTime;
    const { gain, bass, voice, send } = this.faders;
    for (const fader of [bass, voice, send]) fader.move([[now + 0.3, 0]]);
    gain.move([[now + 0.3, Math.max(0.45, gain.value)], [now + OWN_LEVEL_SECONDS, 1]]);
  }

  arrive(at: number, plan: MixPlan): void {
    this.faders.send.move([], 0);
    this.follow(mixShape(plan).arrive, plan.gain ?? 1, at, plan.seconds);
  }

  leave(at: number, plan: MixPlan): void {
    const level = this.faders.gain.value;
    this.follow(mixShape(plan).leave, level, at, plan.seconds);
    this.faders.send.move([], 0);
    if (!plan.echo) return;
    this.delay.delayTime.value = plan.echo;
    this.faders.send.follow(x => 0.6 * level * (x < 0.55 ? between(x, 0.3, 0.45) : 1 - between(x, 0.55, 0.6)), at, plan.seconds);
  }

  private follow(shape: { gain: (x: number) => number; bass: (x: number) => number; voice: (x: number) => number }, level: number, at: number, seconds: number): void {
    this.faders.gain.follow(x => level * shape.gain(x), at, seconds);
    this.faders.bass.follow(shape.bass, at, seconds);
    this.faders.voice.follow(shape.voice, at, seconds);
  }
}

const CHECK_MS = 60;
const LOOKS = 8;
const SETTLE_SECONDS = 0.35;
const BACK_SECONDS = 16;

/** A transition while it sounds. [onSwap] is called halfway, when the song that arrives becomes the current one. */
export class MixRun {
  swapped = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private ticker?: ReturnType<typeof setInterval>;
  private startsAt = 0;
  private correctedAt = 0;
  /** How late the song that arrives has been in the last looks. */
  private late: number[] = [];

  constructor(private readonly ctx: BaseAudioContext, private readonly out: MixChannel, private readonly next: MixChannel,
    readonly plan: MixPlan, private readonly onSwap: () => void, private readonly onEnd: (completed: boolean) => void) {}

  /** To be called [lead] seconds before the mix. */
  start(): void {
    const { plan, ctx, out, next } = this;
    const wait = Math.max(0, plan.start - out.audio.currentTime);
    this.startsAt = ctx.currentTime + wait;
    next.arrive(this.startsAt, plan);
    out.leave(this.startsAt, plan);
    next.audio.playbackRate = plan.rate;
    const play = () => { void Promise.resolve(next.audio.play()).catch(() => this.stop()); };
    if (plan.beat) play(); else this.later(play, wait);
    this.later(() => this.swap(), wait + plan.seconds / 2);
    this.later(() => this.finish(), wait + plan.seconds);
    if (plan.beat) this.ticker = setInterval(() => this.follow(), CHECK_MS);
  }

  /**
   * Browsers never start a song at the exact moment, and some take a while to obey a change of speed. So it looks
   * several times before each correction, and waits for it to be over before looking again.
   */
  private follow(): void {
    const { plan, out, next, ctx } = this;
    if (ctx.currentTime < this.correctedAt || out.audio.paused || next.audio.paused || next.audio.seeking) return;
    const expected = plan.enter + (out.audio.currentTime - plan.start) * plan.rate;
    this.late.push((expected - next.audio.currentTime) / plan.rate);
    if (this.late.length < LOOKS) return;
    const average = this.late.reduce((sum, value) => sum + value, 0) / LOOKS;
    const left = this.startsAt - ctx.currentTime;
    const silent = left > 0.3;
    // Once it is heard, being a whole beat away would sound better than hurrying to the right one.
    const late = silent ? average : offBeat(average, plan.beat);
    this.late.shift();
    if (Math.abs(late) < (silent ? 0.012 : 0.025)) return;
    const seconds = silent ? Math.min(left, Math.max(0.25, Math.abs(late) / 0.4)) : Math.min(2, Math.abs(late) / 0.015);
    const change = silent ? Math.max(-0.5, Math.min(1, late / seconds)) : 0.015 * Math.sign(late);
    this.late = [];
    this.correctedAt = ctx.currentTime + seconds + SETTLE_SECONDS;
    next.audio.playbackRate = plan.rate * (1 + change);
    this.later(() => { next.audio.playbackRate = plan.rate; }, seconds);
  }

  swap(): void {
    if (this.swapped) return;
    this.swapped = true;
    this.onSwap();
  }

  private finish(): void {
    this.clear();
    this.next.settle();
    this.onEnd(true);
    if (this.plan.rate === 1) { this.next.audio.playbackRate = 1; return; }
    let step = 0;
    this.next.audio.playbackRate = this.plan.rate;
    // Back to its own speed so slowly that nobody notices.
    this.ticker = setInterval(() => {
      step = Math.min(1, step + 1 / BACK_SECONDS);
      this.next.audio.playbackRate = this.plan.rate + (1 - this.plan.rate) * step;
      if (step === 1) this.clear();
    }, 1000);
  }

  /** Leaves at once only the song that is the current one, at its normal speed. */
  stop(): void {
    const running = this.timers.length > 0;
    this.clear();
    const stays = this.swapped ? this.next : this.out;
    stays.settle();
    stays.audio.playbackRate = 1;
    if (running) this.onEnd(this.swapped);
  }

  private later(action: () => void, seconds: number): void { this.timers.push(setTimeout(action, seconds * 1000)); }
  private clear(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    clearInterval(this.ticker);
  }
}

