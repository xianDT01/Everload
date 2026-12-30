import { MixPlan, offBeat } from './auto-mix-plan';

const CUT_DB = -26;
const THIN_DB = -14;
const STEPS = 48;

const curve = (value: (x: number) => number) => Float32Array.from({ length: STEPS + 1 }, (_, i) => value(i / STEPS));
/** From 0 to 1 between two moments of the mix. */
const between = (x: number, from: number, to: number) => Math.max(0, Math.min(1, (x - from) / (to - from)));

/** One song of the player with its own bass and volume, before the equaliser they share. */
export class MixChannel {
  private readonly bass: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly gain: GainNode;

  constructor(private readonly ctx: BaseAudioContext, readonly audio: HTMLMediaElement, source: AudioNode, output: AudioNode) {
    const shelf = (frequency: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowshelf';
      filter.frequency.value = frequency;
      filter.gain.value = 0;
      return filter;
    };
    this.bass = shelf(180);
    this.body = shelf(700);
    this.gain = ctx.createGain();
    source.connect(this.bass);
    this.bass.connect(this.body);
    this.body.connect(this.gain);
    this.gain.connect(output);
  }

  /** Untouched sound, or silence. */
  reset(volume = 1): void { this.set([this.gain.gain, volume], [this.bass.gain, 0], [this.body.gain, 0]); }

  /** Equal power, with only one bass at a time: it changes hands halfway. */
  arrive(at: number, seconds: number, swap: number): void {
    this.set([this.gain.gain, 0], [this.bass.gain, CUT_DB]);
    this.gain.gain.setValueCurveAtTime(curve(x => Math.sin(x * Math.PI / 2)), at, seconds);
    this.bass.gain.setValueCurveAtTime(curve(x => CUT_DB * (1 - between(x, 0.5 - swap, 0.5 + swap))), at, seconds);
  }

  leave(at: number, seconds: number, swap: number): void {
    this.gain.gain.setValueCurveAtTime(curve(x => Math.cos(x * Math.PI / 2)), at, seconds);
    this.bass.gain.setValueCurveAtTime(curve(x => CUT_DB * between(x, 0.5 - swap, 0.5 + swap)), at, seconds);
    this.body.gain.setValueCurveAtTime(curve(x => THIN_DB * between(x, 0.55, 1)), at, seconds);
  }

  private set(...values: [AudioParam, number][]): void {
    for (const [param, value] of values) {
      param.cancelScheduledValues(this.ctx.currentTime);
      param.setValueAtTime(value, this.ctx.currentTime);
    }
  }
}

const CHECK_MS = 100;
const BACK_SECONDS = 8;

/** A transition while it sounds. [onSwap] is called halfway, when the song that arrives becomes the current one. */
export class MixRun {
  swapped = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private ticker?: ReturnType<typeof setInterval>;
  private startsAt = 0;

  constructor(private readonly ctx: BaseAudioContext, private readonly out: MixChannel, private readonly next: MixChannel,
    readonly plan: MixPlan, private readonly onSwap: () => void, private readonly onEnd: (completed: boolean) => void) {}

  /** To be called [lead] seconds before the mix. */
  start(): void {
    const { plan, ctx, out, next } = this;
    const wait = Math.max(0, plan.start - out.audio.currentTime);
    this.startsAt = ctx.currentTime + wait;
    const swap = plan.beat ? Math.min(0.12, plan.beat / plan.seconds) : 0.15;
    next.reset(0);
    out.reset();
    next.arrive(this.startsAt, plan.seconds, swap);
    out.leave(this.startsAt, plan.seconds, swap);
    next.audio.playbackRate = plan.rate;
    const play = () => { void Promise.resolve(next.audio.play()).catch(() => this.stop()); };
    if (plan.beat) play(); else this.later(play, wait);
    this.later(() => this.swap(), wait + plan.seconds / 2);
    this.later(() => this.finish(), wait + plan.seconds);
    if (plan.beat) this.ticker = setInterval(() => this.follow(), CHECK_MS);
  }

  /** Small changes of speed keep the drums together: browsers never start a song at the exact moment. */
  private follow(): void {
    const { plan, out, next } = this;
    if (out.audio.paused || next.audio.paused || next.audio.seeking) return;
    const expected = plan.enter + (out.audio.currentTime - plan.start) * plan.rate;
    const late = offBeat((expected - next.audio.currentTime) / plan.rate, plan.beat);
    // While it is still silent it can hurry.
    const [hurry, most] = this.ctx.currentTime < this.startsAt ? [6, 0.25] : [1.5, 0.03];
    const change = Math.abs(late) < 0.006 ? 0 : Math.max(-most, Math.min(most, late * hurry));
    next.audio.playbackRate = plan.rate * (1 + change);
  }

  swap(): void {
    if (this.swapped) return;
    this.swapped = true;
    this.onSwap();
  }

  private finish(): void {
    this.clear();
    this.next.reset();
    this.onEnd(true);
    if (this.plan.rate === 1) { this.next.audio.playbackRate = 1; return; }
    let step = 0;
    this.next.audio.playbackRate = this.plan.rate;
    // Back to its own speed so slowly that nobody notices.
    this.ticker = setInterval(() => {
      step = Math.min(1, step + 0.25 / BACK_SECONDS);
      this.next.audio.playbackRate = this.plan.rate + (1 - this.plan.rate) * step;
      if (step === 1) this.clear();
    }, 250);
  }

  /** Leaves at once only the song that is the current one, at its normal speed. */
  stop(): void {
    const running = this.timers.length > 0;
    this.clear();
    const stays = this.swapped ? this.next : this.out;
    stays.reset();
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

