import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { MusicService } from '../../services/music.service';

export type SleepTimerState = { mode: 'off' } | { mode: 'track' } | { mode: 'minutes'; minutes: number; endsAt: number };

const FADE_SECONDS = 5;

/** Pauses the music after some minutes or when the current song ends. */
@Injectable({ providedIn: 'root' })
export class SleepTimerService {
  private readonly subject = new BehaviorSubject<SleepTimerState>({ mode: 'off' });
  readonly state$ = this.subject.asObservable();
  /** Whole seconds left, or null while no countdown runs. */
  readonly remaining$ = new BehaviorSubject<number | null>(null);
  private ticker?: ReturnType<typeof setInterval>;
  private fading = false;

  constructor(private readonly music: MusicService) {}

  get state(): SleepTimerState { return this.subject.value; }

  startMinutes(minutes: number): void {
    this.clear();
    this.subject.next({ mode: 'minutes', minutes, endsAt: Date.now() + minutes * 60_000 });
    // Compare against the clock: browsers delay timers in background tabs.
    this.ticker = setInterval(() => this.tick(), 1000);
    this.tick();
  }

  stopAfterTrack(): void {
    this.clear();
    this.music.interceptTrackEnd = () => { this.cancel(); return true; };
    this.subject.next({ mode: 'track' });
  }

  cancel(): void {
    this.clear();
    this.subject.next({ mode: 'off' });
  }

  private tick(): void {
    const state = this.state;
    if (state.mode !== 'minutes') return;
    const left = (state.endsAt - Date.now()) / 1000;
    this.remaining$.next(Math.max(0, Math.ceil(left)));
    if (left <= 0) {
      this.music.pauseHere();
      this.cancel();
    } else if (left <= FADE_SECONDS && !this.fading) {
      this.fading = true;
      this.music.mainPlayer.scheduleFadeOut(left);
    }
  }

  private clear(): void {
    clearInterval(this.ticker);
    this.music.interceptTrackEnd = null;
    this.remaining$.next(null);
    if (this.fading) this.music.mainPlayer.resetMasterGain();
    this.fading = false;
  }
}
