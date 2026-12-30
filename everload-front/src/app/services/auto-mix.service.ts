import { Injectable } from '@angular/core';
import { BehaviorSubject, EMPTY, Subscription, catchError, asapScheduler, concatMap, finalize, from, observeOn, tap } from 'rxjs';
import { keyName } from './auto-mix-harmony';
import { orderForMix } from './auto-mix-order';
import { MixPlan, MixPoints, leadOf, matchLevel, planMix } from './auto-mix-plan';
import { MusicMetadataDto, MusicService, PlayerState } from './music.service';

const LISTS_KEY = 'ev_auto_mix';
const WHOLE_KEY = 'ev_auto_mix_whole';
const SMART_KEY = 'ev_auto_mix_smart';
const DISLIKED_KEY = 'ev_auto_mix_disliked';
const LIKED_KEY = 'ev_auto_mix_liked';
const MOST_JUDGED = 1000;
/** A mix can be judged for this long after it. */
const REMEMBER_MS = 90_000;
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
  whole = this.readFlag(WHOLE_KEY);
  private plan: { key: string; mix: MixPlan | null } | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private lastTime = 0;
  private pairKey = '';
  private leaving: MusicMetadataDto | null = null;
  private tries = 0;
  /** Second in which the current song began to be heard. */
  private entered = 0;
  private enteredTrack: MusicMetadataDto | null = null;
  /** Queue put in the order that mixes best. */
  smart = this.readFlag(SMART_KEY);
  /** Songs still to be listened to before they can be put in order. */
  waiting = 0;
  private ordering?: Subscription;
  private orderingFor?: MusicMetadataDto[];
  private readonly heard = new WeakSet<MusicMetadataDto>();
  /** Ways of mixing two songs that were not liked. */
  private readonly disliked = this.readPairs<string[]>(DISLIKED_KEY, value => Array.isArray(value));
  /** The mixes that were liked, to do them always in the same way. */
  private readonly liked = this.readPairs<MixPlan>(LIKED_KEY, value => value?.start >= 0 && value.seconds > 0 && value.rate > 0 && value.enter >= 0);
  private last: { pair: Pair; mix: MixPlan; until: number; judged: 'liked' | 'disliked' | null } | null = null;
  private replaying: Pair | null = null;

  constructor(private readonly music: MusicService) {
    music.mixes = () => !!this.pair();
    music.exact = track => this.mixes(track) && !['wma', 'alac', 'aiff', 'aif', 'mp2', 'mid', 'midi'].includes(track.path.split('.').pop()!.toLowerCase());
    music.mainPlayer.state$.subscribe(state => this.watch(state));
    // A moment later: whoever has changed the queue has to finish with it first.
    music.queue$.pipe(observeOn(asapScheduler)).subscribe(() => this.arrangeNew());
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

  /** "Am", once the song has been listened to. */
  key(pathId: number | null | undefined, path: string): string { return keyName(this.points.get(`${pathId ?? 0}:${path}`)?.tonality); }

  /** Beats per minute, once the song has been listened to. */
  bpm(pathId: number | null | undefined, path: string): number { return Math.round(this.points.get(`${pathId ?? 0}:${path}`)?.bpm ?? 0); }

  /** Jumps to just before the next mix. */
  hear(): void {
    const mix = this.next?.mix;
    if (!mix) return;
    this.music.mainPlayer.seek(Math.max(0, mix.start - leadOf(mix) - BEFORE));
    if (!this.music.mainPlayer.state.playing) this.music.mainPlayer.play();
  }

  /** The mix that sounds or has just sounded: `fresh` until the person says whether it was liked. */
  get recent(): 'fresh' | 'liked' | 'disliked' | null {
    return !this.last || Date.now() > this.last.until ? null : this.last.judged ?? 'fresh';
  }

  /** Whether the mix that comes next is one that was liked. */
  get favourite(): boolean {
    const mix = this.next?.mix;
    return !!mix && this.liked.get(this.pairKey)?.id === mix.id;
  }

  /** Does the last mix always like this from now on, and keeps both songs together in the smart order. */
  like(): void {
    if (this.recent !== 'fresh') return;
    const { pair, mix } = this.last!;
    this.remember(this.liked, LIKED_KEY, pair.key, mix);
    const others = (this.disliked.get(pair.key) ?? []).filter(id => id !== mix.id);
    this.remember(this.disliked, DISLIKED_KEY, pair.key, others.length ? others : null);
    this.last!.judged = 'liked';
  }

  private remember<T>(pairs: Map<string, T>, name: string, key: string, value: T | null): void {
    pairs.delete(key);
    if (value) pairs.set(key, value);
    if (pairs.size > MOST_JUDGED) pairs.delete(pairs.keys().next().value!);
    this.save(name, JSON.stringify([...pairs]));
  }

  /** The way that was liked of mixing two songs, while there is still time for it. */
  private likedMix(key: string, state: PlayerState): MixPlan | null {
    const mix = this.liked.get(key);
    const fits = mix && (!this.whole || mix.id?.startsWith('end')) && mix.start - leadOf(mix) >= state.currentTime && mix.start + mix.seconds <= state.duration;
    return fits ? { ...mix } : null;
  }

  /** Does the last mix, or the one that comes next, in another way from now on. */
  dislike(): void {
    const pair = this.recent === 'fresh' ? this.last!.pair : this.pair();
    const id = this.recent === 'fresh' ? this.last!.mix.id : this.next?.mix?.id;
    if (!pair || !id) return;
    const before = this.disliked.get(pair.key) ?? [];
    this.remember(this.disliked, DISLIKED_KEY, pair.key, [...before.filter(other => other !== id), id]);
    this.remember(this.liked, LIKED_KEY, pair.key, null);
    if (this.recent === 'fresh') { this.last!.judged = 'disliked'; return; }
    this.music.mainPlayer.cancelMix();
    this.forget();
    this.watch(this.music.mainPlayer.state);
  }

  /** Goes back to the song before to hear the new way of leaving it. */
  replay(): void {
    const { tracks, pathId } = this.music.queueSnapshot;
    const index = this.last ? tracks.indexOf(this.last.pair.track) : -1;
    if (index < 0) return;
    this.replaying = this.last!.pair;
    this.last = null;
    this.music.setQueue(pathId, tracks, index);
  }

  setSmart(smart: boolean): void {
    this.smart = smart;
    this.save(SMART_KEY, String(smart));
    this.ordering?.unsubscribe();
    this.waiting = 0;
    if (smart) {
      if (this.music.shuffle) this.music.toggleShuffle();
      this.arrange();
      return;
    }
    const { tracks, pathId, index } = this.music.queueSnapshot;
    if (this.music.remote || !tracks.some(track => track.mixPlace != null)) return;
    const current = tracks[index];
    const back = [...tracks].sort((a, b) => (a.mixPlace ?? Infinity) - (b.mixPlace ?? Infinity) || 0);
    back.forEach(track => delete track.mixPlace);
    this.music.updateQueue(pathId, back, back.indexOf(current));
  }

  /** A playlist that has just been put to play. */
  private arrangeNew(): void {
    const { tracks } = this.music.queueSnapshot;
    const running = this.ordering && !this.ordering.closed && this.orderingFor === tracks;
    if (!running && this.canOrder() && !tracks.some(track => track.mixPlace != null)) this.arrange();
  }

  /** Puts the songs that are to come in the order that mixes best, once it has listened to all of them. */
  private arrange(): void {
    this.ordering?.unsubscribe();
    this.waiting = 0;
    if (!this.canOrder()) return;
    const { tracks } = this.music.queueSnapshot;
    this.orderingFor = tracks;
    const songs = tracks.map(track => ({ trackPath: track.path, nasPathId: this.pathOf(track), source: track.source, available: track.available, durationSeconds: track.duration }));
    this.ordering = this.listen(songs, left => this.waiting = left, () => this.order());
  }

  private canOrder(): boolean {
    const { music } = this;
    const { tracks } = music.queueSnapshot;
    return this.smart && !music.remote && !music.shuffle && tracks.length > 2 && this.isOn(mixListOf(tracks[0]));
  }

  private order(): void {
    const { music } = this;
    if (!this.canOrder()) return;
    // The song that is arriving has to stay the next one.
    if (music.mainPlayer.mixing$.value) { setTimeout(() => this.order(), 1000); return; }
    const { tracks, pathId, index } = music.queueSnapshot;
    const current = Math.max(0, index);
    tracks.forEach((track, place) => track.mixPlace ??= place);
    const before = tracks.filter((track, place) => place < current && this.heard.has(track));
    const coming = [tracks[current], ...tracks.filter((track, place) => place !== current && !before.includes(track))];
    const names = coming.map(track => `${this.pathOf(track)}:${track.path}`);
    const best = orderForMix(names.map(name => this.points.get(name)), (from, to) => this.liked.has(`${names[from]}>${names[to]}`));
    music.updateQueue(pathId, [...before, ...best.map(place => coming[place])], before.length);
  }

  private pathOf(track: MusicMetadataDto): number { return track.nasPathId ?? this.music.queueSnapshot.pathId; }

  /** Finds out the tempo of the songs of a playlist, one by one. */
  listen(tracks: { trackPath: string; nasPathId?: number | null; source?: string; available?: boolean; durationSeconds?: number | null }[],
    left?: (songs: number) => void, done?: () => void): Subscription {
    const missing = tracks.filter(track => (track.source || 'nas') === 'nas' && track.available !== false && (track.durationSeconds ?? 0) < 900
      && !this.points.get(`${track.nasPathId ?? 0}:${track.trackPath}`));
    let count = missing.length;
    left?.(count);
    return from(missing).pipe(concatMap(track => this.music.getMixPoints(track.nasPathId ?? 0, track.trackPath).pipe(
      tap(points => this.points.set(`${track.nasPathId ?? 0}:${track.trackPath}`, points)), catchError(() => EMPTY), finalize(() => left?.(--count)))))
      .subscribe({ complete: done });
  }

  toggle(list: unknown): void {
    const lists = new Set(this.listsSubject.value);
    if (!lists.delete(String(list))) { lists.add(String(list)); this.music.mainPlayer.readyMix(); }
    try { localStorage.setItem(LISTS_KEY, JSON.stringify([...lists])); } catch { /* It lasts until the page closes. */ }
    this.listsSubject.next(lists);
    this.arrangeNew();
    this.forget();
    this.watch(this.music.mainPlayer.state);
  }

  setWhole(whole: boolean): void {
    this.whole = whole;
    this.save(WHOLE_KEY, String(whole));
    if (this.pairKey) this.music.mainPlayer.cancelMix();
    this.forget();
    this.watch(this.music.mainPlayer.state);
  }

  private readFlag(key: string): boolean {
    try { return localStorage.getItem(key) === 'true'; } catch { return false; }
  }

  private readPairs<T>(key: string, valid: (value: any) => boolean): Map<string, T> {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      return new Map(Array.isArray(saved) ? saved.filter(item => Array.isArray(item) && typeof item[0] === 'string' && valid(item[1])) : []);
    } catch { return new Map(); }
  }

  private save(key: string, value: string): void {
    try { localStorage.setItem(key, value); } catch { /* It lasts until the page closes. */ }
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
    if (state.currentTrack !== this.enteredTrack) {
      this.enteredTrack = state.currentTrack;
      this.entered = state.currentTime;
      if (state.currentTrack) this.heard.add(state.currentTrack);
    }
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
      this.plan = { key, mix: this.likedMix(pair.key, state) ?? planMix(out, next, state.duration, pair.next.duration, state.currentTime, this.whole, this.entered, this.disliked.get(pair.key)) };
    }
    if (this.replaying?.track === pair.track && out && next) {
      const wanted = this.replaying.key === pair.key;
      this.replaying = null;
      if (wanted) { this.hear(); return; }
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
    this.music.mainPlayer.startMix(mix, () => {
      this.last = { pair, mix, until: Date.now() + REMEMBER_MS, judged: null };
      this.music.mixedInto(pair.next);
    });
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
