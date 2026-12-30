import { Injectable } from '@angular/core';
import { BehaviorSubject, EMPTY, Subscription, catchError, concatMap, from, tap } from 'rxjs';
import { MixPlan, MixPoints, leadOf, matchLevel, planMix } from './auto-mix-plan';
import { MusicMetadataDto, MusicService, PlayerState } from './music.service';

const LISTS_KEY = 'ev_auto_mix';
const WHOLE_KEY = 'ev_auto_mix_whole';
/** The next song starts to download this many seconds before the mix. */
const PREPARE = 25;
const TRIES = 3;
/** Seconds of the song that leaves which are heard before a mix asked for by hand. */
const BEFORE = 7;

/** Playlist a song is playing from; queues made before Auto-Mix only know the ones the person can edit. */
export const mixListOf = (track: MusicMetadataDto | null | undefined): string | undefined =>
  track?.mixList ?? (track?.playlist ? String(track.playlist.id) : undefined);

interface Pair { track: MusicMetadataDto; pathId: number; next: MusicMetadataDto; nextPathId: number; key: string; }

/** Mixes the songs of the playlists that have it switched on, choosing where and how by itself. */
@Injectable({ providedIn: 'root' })
export class AutoMixService {
  private readonly listsSubject = new BehaviorSubject<ReadonlySet<string>>(this.read());
  readonly lists$ = this.listsSubject.asObservable();
  /** Songs already asked for; null while the answer comes or when there is none. */
  private readonly points = new Map<string, MixPoints | null>();
  /** Songs heard to their end instead of only their best part. */
  whole = this.readWhole();
  private plan: { key: string; mix: MixPlan | null } | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private lastTime = 0;
  private pairKey = '';
  private leaving: MusicMetadataDto | null = null;
  private tries = 0;

  constructor(private readonly music: MusicService) {
    music.mixes = () => !!this.pair();
    music.exact = track => this.mixes(track) && !['wma', 'alac', 'aiff', 'aif', 'mp2', 'mid', 'midi'].includes(track.path.split('.').pop()!.toLowerCase());
    music.mainPlayer.state$.subscribe(state => this.watch(state));
    // Browsers only allow the second channel after the person has pressed something.
    document.addEventListener('click', () => { if (this.listsSubject.value.size) music.mainPlayer.readyMix(); }, true);
  }

  isOn(list: unknown): boolean { return list != null && this.listsSubject.value.has(String(list)); }

  /** Whether the song is mixed with the ones that follow it. */
  mixes(track: MusicMetadataDto | null): boolean { return this.isOn(mixListOf(track)); }

  /** What comes after the current song; without a mix while it is being worked out. */
  get next(): { track: MusicMetadataDto; mix: MixPlan | null } | null {
    const pair = this.pair();
    return pair && { track: pair.next, mix: this.plan?.key.startsWith(pair.key) ? this.plan.mix : null };
  }

  /** Beats per minute, once the song has been listened to. */
  bpm(pathId: number | null | undefined, path: string): number { return Math.round(this.points.get(`${pathId ?? 0}:${path}`)?.bpm ?? 0); }

  /** Jumps to just before the next mix. */
  hear(): void {
    const mix = this.next?.mix;
    if (!mix) return;
    this.music.mainPlayer.seek(Math.max(0, mix.start - leadOf(mix) - BEFORE));
    if (!this.music.mainPlayer.state.playing) this.music.mainPlayer.play();
  }

  /** Finds out the tempo of the songs of a playlist, one by one. */
  listen(tracks: { trackPath: string; nasPathId?: number | null; source?: string; available?: boolean; durationSeconds?: number | null }[]): Subscription {
    const missing = tracks.filter(track => (track.source || 'nas') === 'nas' && track.available !== false && (track.durationSeconds ?? 0) < 900
      && !this.points.get(`${track.nasPathId ?? 0}:${track.trackPath}`));
    return from(missing).pipe(concatMap(track => this.music.getMixPoints(track.nasPathId ?? 0, track.trackPath).pipe(
      tap(points => this.points.set(`${track.nasPathId ?? 0}:${track.trackPath}`, points)), catchError(() => EMPTY)))).subscribe();
  }

  toggle(list: unknown): void {
    const lists = new Set(this.listsSubject.value);
    if (!lists.delete(String(list))) { lists.add(String(list)); this.music.mainPlayer.readyMix(); }
    try { localStorage.setItem(LISTS_KEY, JSON.stringify([...lists])); } catch { /* It lasts until the page closes. */ }
    this.listsSubject.next(lists);
    this.forget();
    this.watch(this.music.mainPlayer.state);
  }

  setWhole(whole: boolean): void {
    this.whole = whole;
    try { localStorage.setItem(WHOLE_KEY, String(whole)); } catch { /* It lasts until the page closes. */ }
    if (this.pairKey) this.music.mainPlayer.cancelMix();
    this.forget();
    this.watch(this.music.mainPlayer.state);
  }

  private readWhole(): boolean {
    try { return localStorage.getItem(WHOLE_KEY) === 'true'; } catch { return false; }
  }

  private read(): Set<string> {
    try {
      const saved = JSON.parse(localStorage.getItem(LISTS_KEY) || '[]');
      return new Set(Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : []);
    } catch { return new Set(); }
  }

  /** The current song and the next one, when both can be mixed. */
  private pair(): Pair | null {
    const { music } = this;
    const { currentTrack: track, pathId } = music.mainPlayer.state;
    if (!track || !this.isOn(mixListOf(track)) || music.remote || music.interceptTrackEnd || music.repeat === 'one' || !music.mainPlayer.canMix) return null;
    const following = music.peekNextTrack();
    const next = following?.track;
    if (!next || !this.isOn(mixListOf(next)) || next.path === track.path || next.available === false
      || (next.source && next.source !== 'nas') || music.shouldUseHls(next)) return null;
    const from = track.nasPathId ?? pathId ?? 0;
    return { track, pathId: from, next, nextPathId: following.pathId, key: `${from}:${track.path}>${following.pathId}:${next.path}` };
  }

  private watch(state: PlayerState): void {
    const player = this.music.mainPlayer;
    if (player.mixing$.value) { this.forget(); return; }
    const pair = this.pair();
    if (pair?.key !== this.pairKey) {
      // The song that has just arrived in a mix still has its own way back to its speed.
      if (this.pairKey && this.leaving === state.currentTrack) player.cancelMix();
      this.forget();
      this.pairKey = pair?.key ?? '';
      this.leaving = pair?.track ?? null;
      this.tries = 0;
    }
    if (!pair || !(state.duration > 0)) return;
    // Moving inside the song changes how much room is left.
    if (Math.abs(state.currentTime - this.lastTime) > 2) this.forget();
    this.lastTime = state.currentTime;

    const out = this.ask(pair.pathId, pair.track);
    const next = this.ask(pair.nextPathId, pair.next);
    const key = `${pair.key}|${!!out}|${!!next}|${state.duration}`;
    if (this.plan?.key !== key) {
      this.forget();
      this.plan = { key, mix: planMix(out, next, state.duration, pair.next.duration, state.currentTime, this.whole) };
    }
    const mix = this.plan.mix;
    if (!mix) return;
    mix.gain = matchLevel(out, next);
    const lead = leadOf(mix);
    const left = mix.start - lead - state.currentTime;
    if (left > PREPARE) return;
    player.prepareMix(pair.next, pair.nextPathId, mix.enter - lead * mix.rate);
    if (!state.playing) { clearTimeout(this.timer); this.timer = undefined; return; }
    if (left > 0.6 || this.timer || this.tries >= TRIES) return;
    this.timer = setTimeout(() => this.go(pair, mix), Math.max(0, left) * 1000);
  }

  private go(pair: Pair, mix: MixPlan): void {
    this.timer = undefined;
    if (this.pair()?.key !== pair.key) return;
    this.tries++;
    // If it is not ready yet, the next look finds a shorter mix with what is left of the song.
    this.forget();
    this.music.mainPlayer.startMix(mix, () => this.music.mixedInto(pair.next));
  }

  private forget(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.plan = null;
  }

  private ask(pathId: number, track: MusicMetadataDto): MixPoints | null {
    const key = `${pathId}:${track.path}`;
    const known = this.points.get(key);
    if (known !== undefined) return known;
    if (this.points.size > 3000) this.points.clear();
    this.points.set(key, null);
    this.music.getMixPoints(pathId, track.path).subscribe({ next: points => this.points.set(key, points), error: () => { /* It is mixed without them. */ } });
    return null;
  }
}
