import { MusicService, PlayerState } from './music.service';
import { fromRoomTrack, RoomView } from './rooms.model';

const TOLERANCE = 0.8;
const FIRST_COOLDOWN = 3_000;
const MAX_COOLDOWN = 30_000;

export interface SyncReports {
  /** The browser refuses to play until the person touches the page. */
  blocked(): void;
  failed(itemId: string): void;
  length(itemId: string, seconds: number): void;
}

/** Keeps this device's player on the song and second of the room. */
export class RoomSync {
  /** The person silenced only their own device. */
  pausedHere = false;
  waitingForTouch = false;
  /** Server clock minus this device's clock. */
  clockOffset = 0;
  private itemId: string | null = null;
  private loadedAt = 0;
  private retried = false;
  private reportedFailure = false;
  private reportedLength = 0;
  private lastPlay = 0;
  private lastSeek = 0;
  private cooldown = FIRST_COOLDOWN;
  /** How late this device resumes after a jump; it aims that much ahead. */
  private seekDelay = 0;
  private judgeSeek = false;
  private startTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly music: MusicService, private readonly reports: SyncReports, private readonly clock: () => number = Date.now) {}

  /** Second of the song that should be sounding now; negative during the short wait before it starts. */
  target(view: RoomView): number {
    return view.paused ? view.position : (this.clock() + this.clockOffset - view.startedAt) / 1000;
  }

  update(view: RoomView): void {
    clearTimeout(this.startTimer);
    const player = this.music.mainPlayer;
    const item = view.current;
    if (!item) {
      if (this.itemId) { this.itemId = null; player.drive(() => player.prepare(null, null, 0)); }
      return;
    }
    if (item.id !== this.itemId) {
      this.itemId = item.id;
      this.retried = this.reportedFailure = this.judgeSeek = false;
      this.reportedLength = 0;
      this.cooldown = FIRST_COOLDOWN;
      this.lastSeek = 0;
      if (this.silent) { this.show(view); return; }
      this.load(view);
    }
    if (this.silent) return;

    const now = this.clock();
    const state = player.state;
    if (state.error) { this.recover(view, state.error, now); return; }

    const target = this.target(view);
    if (view.paused) {
      if (state.playing) player.drive(() => player.pause());
      if (!state.loading && state.duration > 0 && Math.abs(state.currentTime - target) > 0.5 && now - this.lastSeek > 1000) this.seek(target, now);
      return;
    }
    if (target < 0) {
      this.startTimer = setTimeout(() => this.play(this.clock()), -target * 1000);
      return;
    }
    if (state.duration > 0 && target >= state.duration - 0.3) return; // Ends here; the server is about to change it.
    if (!state.playing) {
      if (!state.loading && now - this.lastPlay > 2000) this.play(now);
      return;
    }
    this.reportLength(item.id, item.track.duration, state, now);
    this.correct(state, target, now);
  }

  /** Stops only here. */
  silence(): void {
    this.pausedHere = true;
    clearTimeout(this.startTimer);
    const player = this.music.mainPlayer;
    player.drive(() => player.pause());
  }

  /** After a pause or the first touch: back to the second where everybody is. */
  resume(view: RoomView): void {
    this.pausedHere = this.waitingForTouch = false;
    this.itemId = null;
    this.update(view);
  }

  stop(): void { clearTimeout(this.startTimer); this.itemId = null; }

  private get silent(): boolean { return this.pausedHere || this.waitingForTouch; }

  private load(view: RoomView): void {
    const { track } = view.current!;
    const player = this.music.mainPlayer;
    this.loadedAt = this.lastPlay = this.clock();
    player.drive(() => { void player.load(fromRoomTrack(track), track.nasPathId ?? 0); });
    if (!view.paused && this.target(view) >= 0) this.play(this.loadedAt);
  }

  private show(view: RoomView): void {
    const { track } = view.current!;
    const player = this.music.mainPlayer;
    player.drive(() => player.prepare(fromRoomTrack(track), track.nasPathId ?? 0, Math.max(0, this.target(view))));
  }

  private play(now: number): void {
    this.lastPlay = now;
    const player = this.music.mainPlayer;
    player.drive(() => player.play());
  }

  private seek(time: number, now: number): void {
    this.lastSeek = now;
    const player = this.music.mainPlayer;
    player.drive(() => player.seek(Math.max(0, time)));
  }

  private correct(state: PlayerState, target: number, now: number): void {
    if (state.loading || now - this.lastSeek < 1500) return;
    const drift = state.currentTime - target;
    if (this.judgeSeek) {
      this.judgeSeek = false;
      this.seekDelay = Math.min(3, Math.max(0, this.seekDelay - drift));
    }
    if (Math.abs(drift) <= TOLERANCE) {
      if (now - this.lastSeek > MAX_COOLDOWN) this.cooldown = FIRST_COOLDOWN;
      return;
    }
    if (now - this.lastSeek < this.cooldown) return;
    // A slow connection or an advert must not cause a jump every few seconds.
    if (this.lastSeek) this.cooldown = Math.min(MAX_COOLDOWN, this.cooldown * 2);
    this.judgeSeek = true;
    this.seek(target + this.seekDelay, now);
  }

  private recover(view: RoomView, error: string, now: number): void {
    if (/interact|notallowed|user gesture/i.test(error)) {
      this.waitingForTouch = true;
      this.show(view);
      this.reports.blocked();
    } else if (!this.retried) {
      if (now - this.loadedAt < 1500) return;
      this.retried = true;
      this.load(view);
    } else if (!this.reportedFailure && now - this.loadedAt > 1500) {
      this.reportedFailure = true;
      this.reports.failed(view.current!.id);
    }
  }

  private reportLength(itemId: string, known: number, state: PlayerState, now: number): void {
    // Right after a change YouTube still gives the length of the previous video.
    if (state.loading || now - this.loadedAt < 4000 || !Number.isFinite(state.duration) || state.duration < 5) return;
    if (Math.abs(state.duration - known) < 1.5 || Math.abs(state.duration - this.reportedLength) < 1.5) return;
    this.reportedLength = state.duration;
    this.reports.length(itemId, state.duration);
  }
}
