import { ChangeDetectorRef, Directive, inject, Input, OnDestroy, OnInit } from '@angular/core';
import { merge, Subscription } from 'rxjs';
import { MusicMetadataDto, MusicService, PlayerState } from '../../services/music.service';
import { ModernNoticesService } from '../modern-layout/notices/modern-notices.service';
import { autoKey, compareText, DesktopLibrary, fold, songTitle } from './desktop-library';
import type { MenuEntry } from './player-menu.component';

/** What the players ask from the desktop. */
export interface PlayerDesk {
  isFullscreen: boolean; canManageNas: boolean; playerSkin: string; skinOptions: { id: any; name: string }[]; likedItems: any[];
  lyricsLines: { time: number; text: string }[]; lyricsPlain: string; lyricsLoading: boolean; currentLyricIndex: number;
  isLiked(song: MusicMetadataDto): boolean; toggleLike(event: Event, song: MusicMetadataDto): void; loadLyricsForTrack(): void;
  setSkin(skin: any): void; toggleFullscreen(): unknown; closePlayerWindow(): void; minimizeWindow(target: any): void; togglePlayerMaximize(): void;
  beginWindowDrag(event: MouseEvent, target: any): void; openExplorerWindow(): void; showSongFolder(song: MusicMetadataDto): void;
  openEqualizer(): void; openMusicManager(tab?: any): void; openWinampSkins(): void; openControlPanel(): void;
  toggleDesktopMute(): void; setDesktopVolume(value: number | string): void; nudgeDesktopVolume(delta: number): void; currentVolumePercent: number;
}

export type PlaceKind = 'now' | 'home' | 'skins' | 'songs' | 'artists' | 'artist' | 'albums' | 'album' | 'recent' | 'liked' | 'playlist' | 'auto' | 'queue';
export interface Place { kind: PlaceKind; id?: string; }
export type SortColumn = 'title' | 'artist' | 'album' | 'duration' | 'format';

/** Everything the players share: where they are, their list of songs and what can be done with them. */
@Directive()
export abstract class DesktopPlayer implements OnInit, OnDestroy {
  @Input() panel!: PlayerDesk;
  place: Place = { kind: 'songs' };
  rows: MusicMetadataDto[] = [];
  query = '';
  sort: SortColumn | null = null;
  /** Order of the whole library while no column is chosen. */
  protected usual: SortColumn | null = 'title';
  down = false;
  picked = -1;
  menu: { x: number; y: number; items: MenuEntry[]; name: string } | null = null;
  about = false;
  /** Name of the playlist being created. */
  newList: string | null = null;
  protected readonly subs = new Subscription();
  private readonly notices = inject(ModernNoticesService);
  private lastPath = '';
  /** What the open menu belongs to: pressing it again closes it. */
  private opener: EventTarget | null = null;

  constructor(public readonly music: MusicService, public readonly library: DesktopLibrary, protected readonly changes: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.subs.add(this.music.mainPlayer.state$.subscribe(state => {
      const path = state?.currentTrack?.path || '';
      if (path !== this.lastPath) { this.lastPath = path; this.songChanged(); }
      this.changes.markForCheck();
    }));
    this.subs.add(merge(this.library.changed, this.music.queue$).subscribe(() => { this.fill(); this.changes.markForCheck(); }));
    this.subs.add(this.music.favoriteChanges$.subscribe(() => { this.fill(); this.changes.markForCheck(); }));
    this.subs.add(this.notices.playlistChanged$.subscribe(() => this.library.loadPlaylists()));
    this.subs.add(merge(this.music.shuffle$, this.music.repeat$).subscribe(() => this.changes.markForCheck()));
    this.library.load();
  }
  ngOnDestroy(): void { this.subs.unsubscribe(); }
  /** Another song has started. */
  protected songChanged(): void {}

  get state(): PlayerState { return this.music.mainPlayer.state; }
  get song(): MusicMetadataDto | null { return this.state?.currentTrack ?? null; }
  get queue(): MusicMetadataDto[] { return this.music.queueSnapshot.tracks; }
  get at(): number { const { currentTime, duration } = this.state; return duration > 0 ? Math.min(100, currentTime / duration * 100) : 0; }
  get cover(): string { return this.song ? this.music.getPlaybackCoverUrl(this.song, this.state.pathId) : ''; }
  readonly title = songTitle;
  readonly autoKey = autoKey;
  readonly byRow = (index: number): number => index;
  readonly byKey = (_: number, item: { key: string }): string => item.key;

  time(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const whole = Math.floor(seconds), hours = Math.floor(whole / 3600), rest = `${Math.floor(whole % 3600 / 60)}`, end = `${whole % 60}`.padStart(2, '0');
    return hours ? `${hours}:${rest.padStart(2, '0')}:${end}` : `${rest}:${end}`;
  }
  total(songs: MusicMetadataDto[]): string { return this.time(songs.reduce((sum, song) => sum + (song.duration || 0), 0)); }
  coverOf(song?: MusicMetadataDto): string { return song ? this.music.getCoverUrlWithCache(song.nasPathId ?? 0, song.path, song.source) : ''; }
  noCover(event: Event): void { (event.target as HTMLElement).style.visibility = 'hidden'; }
  sounds(song: MusicMetadataDto): boolean {
    return !!this.song && song.path === this.song.path && (song.nasPathId ?? this.state.pathId) === (this.song.nasPathId ?? this.state.pathId);
  }

  // ── Controls ──
  toggle(): void {
    if (this.song) void this.music.mainPlayer.resumeAudioContext().then(() => this.music.mainPlayer.togglePlay());
    else if (this.rows.length) this.play(Math.max(0, this.picked));
  }
  stop(): void { this.music.mainPlayer.pause(); this.music.mainPlayer.seek(0); }
  jump(seconds: number): void { this.music.mainPlayer.seek(Math.max(0, Math.min(this.state.duration || 0, this.state.currentTime + seconds))); }
  seek(event: Event): void { this.music.mainPlayer.seek(Number((event.target as HTMLInputElement).value) / 1000 * (this.state.duration || 0)); }
  volume(event: Event): void { this.panel.setDesktopVolume((event.target as HTMLInputElement).value); }

  // ── Places and lists ──
  go(kind: PlaceKind, id?: string): void { this.place = { kind, id }; this.query = ''; this.sort = null; this.down = false; this.picked = -1; this.fill(); this.changes.markForCheck(); }
  isAt(kind: PlaceKind, id?: string): boolean { return this.place.kind === kind && this.place.id === id; }
  protected songsHere(): MusicMetadataDto[] {
    const { kind, id } = this.place, { library } = this;
    switch (kind) {
      case 'artist': return library.artists.find(artist => artist.key === id)?.songs ?? [];
      case 'album': return [...library.albums.find(album => album.key === id)?.songs ?? []].sort((a, b) => compareText(a.path, b.path));
      case 'recent': return library.recent;
      case 'liked': return library.resolve(this.panel.likedItems);
      case 'playlist': return library.resolve(library.playlists.find(list => String(list.id) === id)?.tracks);
      case 'auto': return library.resolve(library.autos.find(auto => autoKey(auto) === id)?.tracks);
      case 'queue': return this.queue;
      default: return library.songs;
    }
  }
  fill(): void {
    const words = fold(this.query.trim()).split(/\s+/).filter(Boolean);
    let songs = this.songsHere();
    if (words.length) songs = songs.filter(song => { const text = fold(`${songTitle(song)} ${song.artist || ''} ${song.album || ''}`); return words.every(word => text.includes(word)); });
    const column = this.sort ?? (this.place.kind === 'songs' ? this.usual : null);
    if (column) {
      const text = (song: MusicMetadataDto) => column === 'title' ? songTitle(song) : String(song[column] || '');
      const way = this.down ? -1 : 1;
      // Collating thousands of names is slow: prepare each text once.
      const marked = songs.map(song => ({ song, text: column === 'duration' ? '' : text(song) }));
      marked.sort((a, b) => {
        if (column === 'duration') return way * ((a.song.duration || 0) - (b.song.duration || 0));
        // The ones without a text go last both ways.
        if (Boolean(a.text) !== Boolean(b.text)) return a.text ? -1 : 1;
        return way * compareText(a.text, b.text);
      });
      songs = marked.map(({ song }) => song);
    }
    const marked = this.rows[this.picked];
    this.rows = songs;
    this.picked = marked ? songs.findIndex(song => song.path === marked.path && song.nasPathId === marked.nasPathId) : -1;
  }
  order(column: SortColumn): void { this.down = this.sort === column && !this.down; this.sort = column; this.fill(); }
  arrow(column: SortColumn): string {
    if (this.sort !== column) return '';
    return this.down ? '▼' : '▲';
  }
  find(text: string): void { this.query = text; this.fill(); }

  /** Plays a list from one of its songs, leaving out what is no longer there. */
  play(index: number, songs = this.rows): void {
    const chosen = songs[index];
    if (!chosen || chosen.available === false) return;
    const list = songs.filter(song => song.available !== false), from = list.indexOf(chosen);
    if (songs === this.queue && this.place.kind === 'queue') { this.music.playQueueIndex(index); return; }
    this.music.setQueue(chosen.nasPathId ?? this.state.pathId ?? 0, list, from);
  }
  playAll(songs: MusicMetadataDto[], mixed = false): void {
    if (!songs.length) return;
    if (this.music.shuffle !== mixed) this.music.toggleShuffle();
    this.play(mixed ? Math.floor(Math.random() * songs.length) : 0, songs);
  }
  createList(): void {
    const name = this.newList?.trim(); this.newList = null;
    if (name) this.music.createPlaylist(name).subscribe({ next: () => this.library.loadPlaylists(), error: () => {} });
  }

  keys(event: KeyboardEvent, show?: (index: number) => void): void {
    if ((event.target as HTMLElement).closest('input, select')) return;
    const last = this.rows.length - 1, steps: Record<string, number> = { ArrowDown: this.picked + 1, ArrowUp: this.picked - 1, PageDown: this.picked + 12, PageUp: this.picked - 12, Home: 0, End: last };
    if (event.key === 'Enter') this.play(this.picked);
    else if (event.key in steps && last >= 0) { this.picked = Math.max(0, Math.min(last, steps[event.key])); show?.(this.picked); }
    else return;
    event.preventDefault(); event.stopPropagation();
  }

  // ── Menus ──
  openMenu(event: MouseEvent, items: MenuEntry[], name = ''): void {
    event.preventDefault(); event.stopPropagation();
    const opener = event.currentTarget;
    if (this.menu && opener === this.opener && event.type === 'click') { this.menu = null; return; }
    this.opener = opener;
    const box = name ? (event.currentTarget as HTMLElement).getBoundingClientRect() : null;
    this.menu = null; this.changes.detectChanges(); // A new menu measures itself again.
    this.menu = { x: box ? box.left : event.clientX, y: box ? box.bottom : event.clientY, items, name };
    this.changes.markForCheck(); // Drawing it empty used up the mark of the click.
  }
  songMenu(event: MouseEvent, song: MusicMetadataDto, index: number, songs = this.rows): void {
    if (songs === this.rows) this.picked = index;
    const off = song.available === false, pathId = song.nasPathId ?? this.state.pathId ?? 0, library = this.library.playlists;
    this.openMenu(event, [
      { label: 'XPM.PLAY', strong: true, off, run: () => this.play(index, songs) },
      { label: 'XPM.PLAY_NEXT', off, run: () => this.notices.enqueue(song, pathId, 'next') },
      { label: 'XPM.QUEUE_ADD', off, run: () => this.notices.enqueue(song, pathId, 'last') },
      { label: 'XPM.LIST_ADD', off: off || !library.length, items: library.length ? library.map(list => ({ label: list.name, plain: true, run: () => this.notices.addToPlaylist(list, song, pathId, false) })) : undefined },
      {}, { label: this.panel.isLiked(song) ? 'XPM.UNLIKE' : 'XPM.LIKE', run: () => { this.panel.toggleLike(new Event('click'), song); this.fill(); } },
      { label: 'XPM.FOLDER', off: off || !(pathId > 0), run: () => this.panel.showSongFolder(song) }
    ]);
  }
  /** The entries of every "Play" menu. */
  protected playMenu(): MenuEntry[] {
    const { music, panel } = this, off = !this.song;
    return [
      { label: this.state.playing ? 'XPM.PAUSE' : 'XPM.PLAY', run: () => this.toggle() }, { label: 'XPM.STOP', off, run: () => this.stop() }, {},
      { label: 'XPM.PREVIOUS', off, run: () => music.playPrevMain() }, { label: 'XPM.NEXT', off, run: () => music.playNextMain() }, {},
      { label: 'XPM.SHUFFLE', checked: music.shuffle, run: () => music.toggleShuffle() }, { label: 'XPM.REPEAT', checked: music.repeat !== 'none', run: () => music.toggleRepeat() },
      { label: 'XPM.SPEED', off, items: [['XPM.SLOW', .75], ['XPM.NORMAL', 1], ['XPM.FAST', 1.4]].map(([label, rate]) => ({ label: label as string, checked: this.state.playbackRate === rate, run: () => music.mainPlayer.setPlaybackRate(rate as number) })) },
      { label: 'XPM.VOLUME', items: [{ label: 'XPM.UP', run: () => panel.nudgeDesktopVolume(10) }, { label: 'XPM.DOWN', run: () => panel.nudgeDesktopVolume(-10) }, { label: 'XPM.MUTE', checked: panel.currentVolumePercent === 0, run: () => panel.toggleDesktopMute() }] }
    ];
  }
  protected skinMenu(): MenuEntry[] {
    return [...this.panel.skinOptions.map(skin => ({ label: skin.name, plain: true, checked: this.panel.playerSkin === skin.id, run: () => this.panel.setSkin(skin.id) })), {}, { label: 'WINAMP.SKINS', run: () => this.panel.openWinampSkins() }];
  }
}
