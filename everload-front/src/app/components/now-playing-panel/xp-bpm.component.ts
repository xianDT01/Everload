import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, NgZone, OnDestroy, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, Subscription, catchError, map, of, switchMap, timer } from 'rxjs';
import { DeckPlayer, MusicMetadataDto, MusicService, PlayerState } from '../../services/music.service';
import { NasPath, NasService } from '../../services/nas.service';
import { loopRange, tapTempo } from '../nas-music/deck-mode/dj-performance';
import { analyseSong } from './bpm-analysis';
import { BpmList, BpmSong, EQ_BANDS, Side, clock, crossGain, eqCurve, following, insertSongs, matchPitch, moveSong, other, readMemory, removeSong, shuffleSongs } from './bpm-mix';
import { BpmSampler, EFFECTS, Effect } from './bpm-sampler';

/** Songs over this size are not downloaded a second time just to count beats. */
const MAX_ANALYSED = 70 * 1024 * 1024;
const FOLDER_PAGE = 200;
/** Slices of the waveform that is drawn while listening. */
const HEARD = 400;

type Channel = Side | 'S' | 'M';

interface Deck {
  side: Side; player: DeckPlayer; state: PlayerState; song: BpmSong | null;
  bpm: number; peaks: number[]; analysing: boolean; taps: number[]; cue: number;
  pitch: number; bend: number; eq: number[]; loop: number; remain: boolean;
  /** When the last position arrived, to draw the time in between. */
  stamp: number;
  /** How far the hand has taken the strip, in pixels. */
  push: number;
  /** Loudness heard so far, for songs too long to analyse. */
  heard: number[]; analysis?: AbortController;
}

/** Two players, a keypad of effects, a mixer and an archive, in the manner of the DJ programs of the Windows XP days. */
@Component({
  selector: 'app-xp-bpm', standalone: true, imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: './xp-bpm.component.html', styleUrls: ['./xp-bpm.component.css']
})
export class XpBpmComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() owner = '';
  @Input() visible = true;
  @Output() readonly playingChange = new EventEmitter<boolean>();

  readonly sides: Side[] = ['A', 'B'];
  readonly loops = [1, 2, 4, 8, 16];
  readonly effects = EFFECTS;
  readonly eqBands = EQ_BANDS;
  readonly channels: { id: Channel; volume: number; muted: boolean }[] = (['A', 'B', 'S', 'M'] as const).map(id => ({ id, volume: 1, muted: false }));
  readonly sampler = new BpmSampler();
  /** Player whose equaliser is on screen. */
  eqSide: Side = 'A';
  mixerOpen = true;
  lastEffect: Effect | null = null;
  decks!: Record<Side, Deck>;
  lists: Record<Side, BpmList> = { A: { songs: [], index: -1 }, B: { songs: [], index: -1 } };
  cross = 0;
  range = 0.08;
  fade = 6;
  auto = false;
  /** Player that is coming in while a fade runs. */
  fadingTo: Side | null = null;

  paths: NasPath[] = [];
  pathId: number | null = null;
  folder = '';
  items: MusicMetadataDto[] = [];
  folders: MusicMetadataDto[] = [];
  total = 0;
  query = '';
  loading = false;
  failed = false;
  dropSide: Side | null = null;

  private readonly browse$ = new Subject<{ append: boolean; wait: number }>();
  private readonly subs = new Subscription();
  private fadeTimer?: ReturnType<typeof setInterval>;
  private frame = 0;
  private playing = false;
  /** Beats counted so far, on this computer. */
  private beats: Record<string, number> = {};
  private dragged: { from: Side | null; index: number; song: BpmSong } | null = null;
  private jogTimer?: ReturnType<typeof setTimeout>;
  private jog: { side: Side; x: number; from: number; reach: number } | null = null;
  private loopTimer?: ReturnType<typeof setInterval>;
  private seekTimer?: ReturnType<typeof setInterval>;
  private readonly peaks: Partial<Record<Channel, number>> = {};

  constructor(private readonly music: MusicService, private readonly nas: NasService, private readonly zone: NgZone, private readonly host: ElementRef<HTMLElement>) {}

  // ── Start and end ─────────────────────────────────────────────────────────

  ngOnInit(): void {
    this.beats = this.knownBpm();
    const memory = readMemory(this.read(this.memoryKey));
    this.lists = { A: { songs: memory.lists.A, index: -1 }, B: { songs: memory.lists.B, index: -1 } };
    this.fade = memory.fade; this.auto = memory.auto; this.range = memory.range; this.mixerOpen = memory.mixer;
    this.decks = { A: this.newDeck('A', this.music.deckAPlayer), B: this.newDeck('B', this.music.deckBPlayer) };
    for (const side of this.sides) {
      const deck = this.decks[side];
      deck.player.pause();
      deck.player.disableLoop();
      deck.player.setPlaybackRate(1);
      this.eqBands.forEach((_, band) => deck.player.setEqBand(band, 0));
      deck.player.onTrackEnded = () => this.zone.run(() => this.onEnded(side));
      this.subs.add(deck.player.state$.subscribe(state => this.onState(deck, state)));
    }
    this.applyVolumes();
    this.subs.add(this.browse$.pipe(
      switchMap(request => timer(request.wait).pipe(map(() => request))),
      switchMap(({ append }) => {
        const query = this.query.trim();
        const pathId = this.pathId!;
        const page = append ? Math.ceil(this.items.length / FOLDER_PAGE) : 0;
        this.loading = true; this.failed = false;
        const source = query
          ? this.music.search(pathId, undefined, query, FOLDER_PAGE).pipe(map(items => ({ items, totalTracks: 0 })))
          : this.music.browse(pathId, this.folder || undefined, page, FOLDER_PAGE);
        return source.pipe(map(result => ({ ...result, append })), catchError(() => of(null)));
      })
    ).subscribe(result => {
      this.loading = false;
      if (!result) { this.failed = true; return; }
      const songs = result.items.filter(item => !item.directory);
      this.items = result.append ? [...this.items, ...songs] : songs;
      if (!result.append && !this.query.trim()) this.folders = result.items.filter(item => item.directory);
      this.total = result.totalTracks;
    }));
    this.subs.add(this.nas.getPaths().subscribe({
      next: paths => { this.paths = paths; if (paths.length) this.openPath(paths[0].id); },
      error: () => { this.failed = true; }
    }));
  }

  ngAfterViewInit(): void {
    this.sampler.prepare();
    this.zone.runOutsideAngular(() => {
      let last = 0;
      const loop = (now: number) => {
        this.frame = requestAnimationFrame(loop); // First: a failed drawing must not freeze the rest.
        if (this.visible && !document.hidden && now - last >= (this.playing ? 33 : 250)) { last = now; this.paint(now); }
      };
      this.frame = requestAnimationFrame(loop);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.frame);
    this.stopFade();
    clearTimeout(this.jogTimer);
    clearInterval(this.seekTimer);
    clearInterval(this.loopTimer);
    this.sampler.close();
    this.subs.unsubscribe();
    for (const side of this.sides) {
      const deck = this.decks[side];
      deck.analysis?.abort();
      deck.player.onTrackEnded = undefined;
      deck.player.pause();
      // The DJ mode of the library shares these players.
      deck.player.disableLoop();
      deck.player.setPlaybackRate(1);
      this.eqBands.forEach((_, band) => deck.player.setEqBand(band, 0));
    }
  }

  private newDeck(side: Side, player: DeckPlayer): Deck {
    return { side, player, state: player.state, song: null, bpm: 0, peaks: [], analysing: false, taps: [], cue: 0,
      pitch: 0, bend: 0, eq: this.eqBands.map(() => 0), loop: 0, remain: false, stamp: 0, push: 0, heard: [] };
  }

  // ── Players ───────────────────────────────────────────────────────────────

  private onState(deck: Deck, state: PlayerState): void {
    const before = deck.state;
    deck.state = state;
    if (state.currentTime !== before.currentTime || state.playing !== before.playing) deck.stamp = performance.now();
    // Loading a song puts the speed back to normal.
    if (state.duration > 0 && !before.duration) this.applyPitch(deck, true);
    if (!state.loopActive) deck.loop = 0;
    this.watchLoops();
    const playing = this.decks ? this.sides.some(side => this.decks[side].state.playing) : false;
    if (playing !== this.playing) { this.playing = playing; this.playingChange.emit(playing); }
    if (this.auto && state.playing && !this.fadingTo && state.duration > 0) {
      const left = (state.duration - state.currentTime) / this.rate(deck);
      if (left <= this.fade && state.duration > this.fade * 2) void this.mixNext(deck.side);
    }
  }

  /** The browser announces the position four times a second, too few to repeat on the beat. */
  private watchLoops(): void {
    const needed = this.sides.some(side => this.decks?.[side].state.loopActive && this.decks[side].state.playing);
    if (needed === !!this.loopTimer) return;
    clearInterval(this.loopTimer);
    this.loopTimer = needed ? this.zone.runOutsideAngular(() => setInterval(() => this.sides.forEach(side => this.decks[side].player.followLoop()), 5)) : undefined;
  }

  private onEnded(side: Side): void {
    if (this.fadingTo === other(side)) return;
    if (this.auto) { void this.mixNext(side); return; }
    // Without the automatic mix each player goes on with its own list.
    const next = this.lists[side].index + 1;
    if (next < this.lists[side].songs.length) void this.loadFrom(side, side, next, true);
  }

  async loadFrom(side: Side, list: Side, index: number, play = false): Promise<void> {
    const song = this.lists[list].songs[index];
    if (!song) return;
    this.lists[list].index = index;
    await this.load(side, song, play);
  }

  async load(side: Side, song: BpmSong, play = false): Promise<void> {
    this.stopFade();
    await this.put(side, song);
    if (play && this.decks[side].song === song) this.play(side);
  }

  private async put(side: Side, song: BpmSong): Promise<void> {
    const deck = this.decks[side];
    deck.analysis?.abort();
    Object.assign(deck, { song, bpm: song.track.bpm || 0, peaks: [], heard: [], taps: [], cue: 0, analysing: false });
    deck.player.disableLoop();
    this.analyse(deck, song);
    await deck.player.load(song.track, song.pathId);
    if (deck.song === song) this.applyPitch(deck, true);
  }

  play(side: Side): void {
    const deck = this.decks[side];
    if (!deck.song) {
      const next = following(this.lists, side);
      if (next) void this.loadFrom(side, next.list, next.index, true);
      return;
    }
    // Only one source at a time: the normal player goes quiet, without stopping a shared room.
    if (this.music.mainPlayer.state.playing) { if (this.music.remote) this.music.remote.pauseHere(); else this.music.mainPlayer.pause(); }
    deck.player.play();
    this.applyPitch(deck, true);
    // The filters do not exist until the player sounds for the first time.
    deck.eq.forEach((gain, band) => deck.player.setEqBand(band, gain));
  }

  toggle(side: Side): void {
    const deck = this.decks[side];
    if (deck.state.playing) deck.player.pause(); else this.play(side);
  }

  /** Paused, it stores the point; playing, it goes back to it and waits. */
  cue(side: Side): void {
    const deck = this.decks[side];
    if (!deck.song) return;
    if (deck.state.playing) { deck.player.pause(); deck.player.seek(deck.cue); } else deck.cue = deck.state.currentTime;
  }

  /** Goes to the point and plays from it at once. */
  cup(side: Side): void {
    const deck = this.decks[side];
    if (!deck.song) return;
    deck.player.seek(deck.cue);
    if (!deck.state.playing) this.play(side);
  }

  stop(side: Side): void {
    const deck = this.decks[side];
    this.stopFade();
    deck.player.pause();
    if (deck.song) deck.player.seek(0);
  }

  skip(side: Side, way: 1 | -1): void {
    const list = this.lists[side];
    const deck = this.decks[side];
    if (way < 0 && deck.song && deck.state.currentTime > 3) { deck.player.seek(0); return; }
    const index = list.index + way;
    if (index >= 0 && index < list.songs.length) void this.loadFrom(side, side, index, deck.state.playing);
  }

  /** Moves through the song for as long as the button is down. */
  search(side: Side, way: 1 | -1): void {
    const { player } = this.decks[side];
    clearInterval(this.seekTimer);
    const step = () => { const { currentTime, duration } = player.state; if (duration > 0) player.seek(Math.max(0, Math.min(duration - 1, currentTime + way * 2))); };
    step();
    this.seekTimer = setInterval(step, 150);
  }

  seekWave(side: Side, event: MouseEvent): void {
    const deck = this.decks[side];
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (deck.state.duration > 0 && box.width) deck.player.seek((event.clientX - box.left) / box.width * deck.state.duration);
  }

  // ── Tempo ─────────────────────────────────────────────────────────────────

  rate(deck: Deck): number { return Math.max(0.5, 1 + deck.pitch + deck.bend); }
  tempo(deck: Deck): number { return deck.bpm * (1 + deck.pitch); }

  /** Both sound at different speeds: the beats will drift apart. */
  clash(): boolean {
    const { A, B } = this.decks;
    return A.state.playing && B.state.playing && A.bpm > 0 && B.bpm > 0 && Math.abs(this.tempo(A) - this.tempo(B)) > 0.15;
  }

  setPitch(side: Side, value: number): void {
    const deck = this.decks[side];
    deck.pitch = Math.abs(value) < 0.0005 ? 0 : Math.max(-this.range, Math.min(this.range, value));
    this.applyPitch(deck);
  }

  /** Pushes or holds back the song while the button is down, to line up the beats. */
  setBend(side: Side, value: number): void {
    const deck = this.decks[side];
    if (deck.bend === value) return;
    deck.bend = value;
    this.applyPitch(deck);
  }

  @HostListener('window:pointerup')
  @HostListener('window:blur')
  release(): void {
    this.jog = null;
    clearInterval(this.seekTimer);
    for (const side of this.sides) { this.decks[side].push = 0; this.setBend(side, 0); }
  }

  private applyPitch(deck: Deck, always = false): void {
    if (always || deck.state.playbackRate !== this.rate(deck)) deck.player.setPlaybackRate(this.rate(deck));
  }

  toggleRange(): void {
    this.range = this.range === 0.08 ? 0.16 : 0.08;
    for (const side of this.sides) this.setPitch(side, this.decks[side].pitch);
    this.save();
  }

  canSync(side: Side): boolean { return matchPitch(this.decks[side].bpm, this.tempo(this.decks[other(side)]), this.range) !== null; }
  sync(side: Side): void {
    const pitch = matchPitch(this.decks[side].bpm, this.tempo(this.decks[other(side)]), this.range);
    if (pitch !== null) this.setPitch(side, pitch);
  }

  tap(side: Side, now = performance.now()): void {
    const deck = this.decks[side];
    if (!deck.song) return;
    const { taps, bpm } = tapTempo(deck.taps, now);
    deck.taps = taps;
    if (bpm) this.setBpm(deck, bpm / (1 + deck.pitch));
  }
  /** Fast songs are easily counted at half time, and slow ones at double. */
  scaleBpm(side: Side, times: number): void {
    const deck = this.decks[side];
    const bpm = deck.bpm * times;
    if (bpm >= 40 && bpm <= 240) this.setBpm(deck, bpm);
  }
  private setBpm(deck: Deck, bpm: number): void {
    deck.bpm = Math.round(bpm * 10) / 10;
    this.remember(deck.song!, deck.bpm);
  }

  toggleLoop(side: Side, beats: number): void {
    const deck = this.decks[side];
    if (deck.loop === beats) { deck.player.disableLoop(); deck.loop = 0; return; }
    const range = loopRange(deck.state.loopActive ? deck.state.loopStart : deck.state.currentTime, beats, deck.bpm, deck.state.duration);
    if (!range) return;
    deck.player.setLoop(range[0], range[1], true);
    deck.loop = beats;
  }

  // ── Jog strip ─────────────────────────────────────────────────────────────

  jogStart(side: Side, event: PointerEvent): void {
    if (!this.decks[side].song) return;
    event.preventDefault();
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.jog = { side, x: event.clientX, from: event.clientX, reach: Math.max(0, box.width / 2 - 14) };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }
  /** Playing it bends the speed; stopped it looks for the exact point. */
  jogMove(event: PointerEvent): void {
    if (!this.jog) return;
    const deck = this.decks[this.jog.side];
    const moved = event.clientX - this.jog.x;
    this.jog.x = event.clientX;
    deck.push = Math.max(-this.jog.reach, Math.min(this.jog.reach, event.clientX - this.jog.from));
    if (deck.state.playing) {
      this.setBend(this.jog.side, Math.max(-0.12, Math.min(0.12, moved / 60)));
      clearTimeout(this.jogTimer); // A still hand no longer pushes.
      this.jogTimer = setTimeout(() => this.setBend(deck.side, 0), 150);
    } else deck.player.seek(Math.max(0, deck.state.currentTime + moved / 100));
  }

  // ── Mixer ─────────────────────────────────────────────────────────────────

  private gain(id: Channel): number { const channel = this.channels.find(item => item.id === id)!; return channel.muted ? 0 : channel.volume; }
  applyVolumes(): void {
    for (const side of this.sides) this.decks[side].player.setVolume(this.gain(side) * this.gain('M') * crossGain(side, this.cross));
    this.sampler.setVolume(this.gain('S') * this.gain('M'));
  }
  setVolume(id: Channel, value: number): void { this.channels.find(item => item.id === id)!.volume = value; this.applyVolumes(); }
  toggleMute(id: Channel): void { const channel = this.channels.find(item => item.id === id)!; channel.muted = !channel.muted; this.applyVolumes(); }
  setCross(value: number): void { this.stopFade(); this.cross = Math.abs(value) < 0.03 ? 0 : value; this.applyVolumes(); }
  setEq(side: Side, band: number, value: number): void {
    const deck = this.decks[side];
    deck.eq[band] = Math.abs(value) < 0.6 ? 0 : value;
    deck.player.setEqBand(band, deck.eq[band]);
  }
  flatEq(side: Side): void { this.eqBands.forEach((_, band) => this.setEq(side, band, 0)); }
  curve(): string { return eqCurve(this.decks[this.eqSide].eq); }

  /** The last key stays lit while it sounds. */
  playEffect(effect: Effect): void {
    this.lastEffect = effect;
    this.sampler.play(effect, () => this.zone.run(() => { if (this.lastEffect === effect) this.lastEffect = null; }));
  }
  toggleMixer(): void { this.mixerOpen = !this.mixerOpen; this.save(); }

  /** Fades to the other player, starting it if it was waiting. */
  fadeTo(side: Side): void {
    if (!this.decks[side].song) return;
    this.stopFade();
    if (!this.decks[side].state.playing) this.play(side);
    this.fadingTo = side;
    const from = this.cross;
    const target = side === 'A' ? -1 : 1;
    const start = performance.now();
    const length = Math.max(1, this.fade * 1000 * Math.abs(target - from) / 2);
    this.fadeTimer = setInterval(() => {
      const way = Math.min(1, (performance.now() - start) / length);
      this.cross = from + (target - from) * way;
      this.applyVolumes();
      if (way < 1) return;
      this.stopFade();
      this.decks[other(side)].player.pause();
    }, 50);
  }
  private stopFade(): void { clearInterval(this.fadeTimer); this.fadingTo = null; }

  /** Loads the next song on the free player and fades to it. */
  async mixNext(from: Side): Promise<void> {
    const side = other(from);
    const next = following(this.lists, side);
    if (!next) return;
    this.fadingTo = side; // Taken at once: positions keep arriving while it loads.
    const song = this.lists[next.list].songs[next.index];
    this.lists[next.list].index = next.index;
    await this.put(side, song);
    // Another song or a stop in the meantime cancels it.
    if (this.fadingTo === side && this.decks[side].song === song) this.fadeTo(side);
  }

  toggleAuto(): void {
    this.auto = !this.auto;
    if (this.auto && !this.playing) {
      const next = following(this.lists, 'A');
      if (next) { this.cross = -1; this.applyVolumes(); void this.loadFrom('A', next.list, next.index, true); }
    }
    this.save();
  }
  setFade(value: number): void { this.fade = value; this.save(); }

  // ── Lists ─────────────────────────────────────────────────────────────────

  add(side: Side, song: BpmSong, at?: number): void { this.lists[side] = insertSongs(this.lists[side], [song], at); this.save(); }
  remove(side: Side, index: number): void { this.lists[side] = removeSong(this.lists[side], index); this.save(); }
  clear(side: Side): void { this.lists[side] = { songs: [], index: -1 }; this.save(); }
  shuffle(side: Side): void { this.lists[side] = shuffleSongs(this.lists[side]); this.save(); }
  addFolder(side: Side): void {
    const songs = this.items.map(item => this.toSong(item));
    this.lists[side] = insertSongs(this.lists[side], songs);
    this.save();
  }
  length(side: Side): string {
    const seconds = this.lists[side].songs.reduce((sum, song) => sum + (song.track.duration || 0), 0);
    return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`;
  }

  dragStart(event: DragEvent, song: BpmSong, from: Side | null = null, index = -1): void {
    this.dragged = { from, index, song };
    event.dataTransfer?.setData('text/plain', this.title(song.track));
  }
  dragOver(event: DragEvent, side: Side): void {
    if (!this.dragged) return;
    event.preventDefault(); event.stopPropagation();
    this.dropSide = side;
  }
  drop(event: DragEvent, side: Side, at = this.lists[side].songs.length): void {
    const dragged = this.dragged;
    this.dragEnd();
    if (!dragged) return;
    event.preventDefault(); event.stopPropagation();
    if (dragged.from === side) { this.lists[side] = moveSong(this.lists[side], dragged.index, at); this.save(); return; }
    this.add(side, dragged.song, at);
    if (dragged.from) this.remove(dragged.from, dragged.index);
  }
  dropOnDeck(event: DragEvent, side: Side): void {
    const dragged = this.dragged;
    this.dragEnd();
    if (!dragged) return;
    event.preventDefault(); event.stopPropagation();
    if (dragged.from) void this.loadFrom(side, dragged.from, dragged.index); else void this.load(side, dragged.song);
  }
  dragEnd(): void { this.dragged = null; this.dropSide = null; }

  // ── Archive ───────────────────────────────────────────────────────────────

  openPath(id: number): void { this.pathId = id; this.openFolder(''); }
  openFolder(path: string): void { this.folder = path; this.query = ''; this.items = []; this.folders = []; this.total = 0; this.refresh(); }
  up(): void { this.openFolder(this.folder.split('/').slice(0, -1).join('/')); }
  onQuery(): void { this.refresh(false, 300); }
  refresh(append = false, wait = 0): void { if (this.pathId !== null) this.browse$.next({ append, wait }); }
  get hasMore(): boolean { return !this.query.trim() && this.items.length < this.total; }

  toSong(track: MusicMetadataDto): BpmSong { return { track, pathId: track.nasPathId ?? this.pathId ?? 0 }; }
  /** A double click fills the player that is not sounding. */
  openItem(item: MusicMetadataDto): void {
    if (item.directory) this.openFolder(item.path);
    else void this.load(this.decks.A.state.playing && !this.decks.B.state.playing ? 'B' : !this.decks.A.song || !this.decks.A.state.playing ? 'A' : 'B', this.toSong(item));
  }

  /** Its place in the list of this player, as the display shows it. */
  place(side: Side): string {
    const { songs, index } = this.lists[side];
    return songs[index] && songs[index] === this.decks[side].song ? String(index + 1).padStart(2, '0') : '--';
  }
  title(track?: MusicMetadataDto | null): string { return track ? track.title || track.name.replace(/\.[^.]{2,4}$/, '') : ''; }
  time(seconds: number): string { return seconds > 0 ? clock(seconds).slice(0, 5) : ''; }
  bpmOf(song: BpmSong): number { return this.beats[this.bpmKey(song)] || song.track.bpm || 0; }
  byIndex = (index: number) => index;
  byPath = (_: number, item: MusicMetadataDto) => item.path;

  // ── Beats and waveform ────────────────────────────────────────────────────

  private analyse(deck: Deck, song: BpmSong): void {
    const { track, pathId } = song;
    const known = this.knownBpm()[this.bpmKey(song)];
    if (known > 0) deck.bpm = known;
    if ((track.source && track.source !== 'nas') || track.size > MAX_ANALYSED || this.music.shouldUseHls(track)) return;
    const control = deck.analysis = new AbortController();
    deck.analysing = true;
    analyseSong(this.music.getStreamUrl(pathId, track.path, track), control.signal).then(result => {
      if (control.signal.aborted) return;
      deck.peaks = result.peaks;
      if (!deck.bpm && result.bpm) { deck.bpm = result.bpm; this.remember(song, result.bpm); }
      deck.analysing = false;
    }).catch(() => { if (!control.signal.aborted) deck.analysing = false; }); // It can still be tapped by hand.
  }

  private paint(now: number): void {
    for (const side of this.sides) {
      const deck = this.decks[side];
      const root = this.host.nativeElement.querySelector<HTMLElement>(`[data-deck="${side}"]`);
      if (!root) continue;
      const { state } = deck;
      const elapsed = Math.min(state.duration || Infinity, state.currentTime + (state.playing && !state.loading ? Math.min(1, (now - deck.stamp) / 1000) * this.rate(deck) : 0));
      const text = clock(deck.remain && state.duration ? (state.duration - elapsed) / this.rate(deck) : elapsed);
      const display = root.querySelector('.bs-time')!;
      if (display.textContent !== text) display.textContent = text;
      root.style.setProperty('--turn', `${(elapsed * 100 % 14).toFixed(1)}px`);
      if (state.playing && !deck.peaks.length && state.duration > 0) {
        const at = Math.floor(elapsed / state.duration * HEARD);
        deck.heard[at] = Math.max(deck.heard[at] ?? 0, this.level(deck.player.getTimeDomainData()) ** 2);
      }
      this.paintWave(root.querySelector('canvas')!, deck, elapsed);
      root.querySelector('.bs-lcd')!.classList.toggle('ending', state.playing && state.duration > 0 && state.duration - elapsed < 20);
    }
    const levels: Record<Channel, number> = { A: 0, B: 0, S: this.level(this.sampler.data()), M: 0 };
    for (const side of this.sides) levels[side] = this.decks[side].state.playing ? this.level(this.decks[side].player.getTimeDomainData()) : 0;
    // The faders have already acted on what is measured.
    levels.M = Math.max(levels.A, levels.B, levels.S);
    for (const id of ['A', 'B', 'S', 'M'] as const) {
      const meter = this.host.nativeElement.querySelector<HTMLElement>(`[data-meter="${id}"]`);
      if (!meter) continue;
      const peak = this.peaks[id] = Math.max(levels[id], (this.peaks[id] ?? 0) - 0.015);
      meter.style.setProperty('--level', levels[id].toFixed(3));
      meter.style.setProperty('--peak', peak.toFixed(3));
    }
  }

  private level(data: Uint8Array | null): number {
    if (!data) return 0;
    let sum = 0;
    for (const value of data) sum += ((value - 128) / 128) ** 2;
    // Loudness in decibels, from -36 dB up, as the lamps of a mixer show it.
    return sum ? Math.min(1, Math.max(0, 1 + 20 * Math.log10(Math.sqrt(sum / data.length)) / 36)) : 0;
  }

  private paintWave(canvas: HTMLCanvasElement, deck: Deck, elapsed: number): void {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const pen = canvas.getContext('2d');
    if (!pen) return;
    const { duration, loopActive, loopStart, loopEnd } = deck.state;
    const at = (seconds: number) => duration > 0 ? seconds / duration * width : 0;
    pen.clearRect(0, 0, width, height);
    if (loopActive) { pen.fillStyle = '#ffb02e55'; pen.fillRect(at(loopStart), 0, Math.max(2, at(loopEnd) - at(loopStart)), height); }
    for (let x = 0; x < width; x += 3) {
      const peak = deck.peaks.length ? deck.peaks[Math.floor(x / width * deck.peaks.length)] : deck.heard[Math.floor(x / width * HEARD)] ?? 0;
      const tall = Math.max(1, peak * (height - 2));
      pen.fillStyle = x < at(elapsed) ? '#4a5aa8' : '#c9d6ff';
      pen.fillRect(x, (height - tall) / 2, 2, tall);
    }
    if (deck.song) {
      pen.fillStyle = '#ffb02e'; pen.fillRect(at(deck.cue), 0, 1, height);
      pen.fillStyle = '#ff4b3a'; pen.fillRect(at(elapsed), 0, 2, height);
    }
  }

  // ── Memory ────────────────────────────────────────────────────────────────

  private get memoryKey(): string { return `everload.windows.bpm.${this.owner}`; }
  private bpmKey(song: BpmSong): string { return `${song.pathId}:${song.track.path}`; }
  private read(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
  private write(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* Full or blocked: it lasts while the window is open. */ } }
  private knownBpm(): Record<string, number> {
    try { return JSON.parse(this.read('everload.bpm') || '{}') || {}; } catch { return {}; }
  }
  private remember(song: BpmSong, bpm: number): void {
    const { [this.bpmKey(song)]: _, ...rest } = this.knownBpm();
    this.beats = Object.fromEntries([...Object.entries(rest).slice(-2999), [this.bpmKey(song), bpm]]);
    this.write('everload.bpm', JSON.stringify(this.beats));
  }
  private save(): void {
    this.write(this.memoryKey, JSON.stringify({ lists: { A: this.lists.A.songs, B: this.lists.B.songs }, fade: this.fade, auto: this.auto, range: this.range, mixer: this.mixerOpen }));
  }
}
