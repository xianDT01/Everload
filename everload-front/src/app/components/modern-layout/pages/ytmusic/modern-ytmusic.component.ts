import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, catchError, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { MusicMetadataDto, MusicService, YtMusicArtistDto, YtMusicDiscoverItemDto, YtMusicDiscoverShelfDto } from '../../../../services/music.service';
import { YtCatalogService, YtDetailRef, detailFromParams, detailOfItem, detailParams } from './yt-catalog.service';

interface Mood { params: string; id: string; title: string; }

/** Search of the public catalogue. Charts and new releases live in Discover. */
@Component({ selector: 'app-modern-ytmusic', templateUrl: './modern-ytmusic.component.html', styleUrls: ['./modern-ytmusic.component.css'] })
export class ModernYtMusicComponent implements OnInit, OnDestroy {
  query = '';
  /** The search the page is showing, from its address. */
  searched = '';
  detail: YtDetailRef | null = null;
  mood: Mood | null = null;

  results: MusicMetadataDto[] = [];
  artist: YtMusicArtistDto | null = null;
  suggestions: string[] = [];
  showSuggestions = false;
  searching = false;
  searchError = false;

  genres: YtMusicDiscoverShelfDto[] = [];
  genresError = false;
  moodShelves: YtMusicDiscoverShelfDto[] = [];
  loadingMood = false;
  moodError = false;

  history: MusicMetadataDto[] = [];
  allHistory = false;
  allResults = false;
  artistMissing = false;

  private pushed = '';
  private readonly subs = new Subscription();
  private searchSub?: Subscription;
  private artistSub?: Subscription;
  private suggestionsSub?: Subscription;
  private moodSub?: Subscription;
  private resolveSub?: Subscription;
  private debounce?: ReturnType<typeof setTimeout>;
  private suggestionsDebounce?: ReturnType<typeof setTimeout>;

  constructor(private readonly music: MusicService, private readonly catalog: YtCatalogService, private readonly route: ActivatedRoute, private readonly router: Router) {}

  ngOnInit(): void {
    this.subs.add(this.route.queryParamMap.subscribe(params => {
      this.artistMissing = false;
      this.history = this.music.getYtMusicHistory();
      this.detail = detailFromParams(params);
      const query = params.get('q') || '', moodParams = params.get('mood');
      const mood = moodParams ? { params: moodParams, id: params.get('moodId') || '', title: params.get('title') || '' } : null;
      if (mood?.params !== this.mood?.params) { this.mood = mood; if (mood) this.loadMood(); }
      if (query !== this.searched) {
        this.searched = query;
        // Do not overwrite what is being typed with our own, slightly older, address.
        if (query !== this.pushed) this.query = query;
        this.pushed = query;
        this.search();
      }
      if (!this.genres.length && !this.detail) this.loadGenres();
    }));
    this.subs.add(this.music.mainPlayer.state$.pipe(map(s => s.currentTrack?.path), distinctUntilChanged())
      .subscribe(() => this.history = this.music.getYtMusicHistory()));
  }

  ngOnDestroy(): void {
    [this.subs, this.searchSub, this.artistSub, this.suggestionsSub, this.moodSub, this.resolveSub].forEach(s => s?.unsubscribe());
    clearTimeout(this.debounce);
    clearTimeout(this.suggestionsDebounce);
  }

  // ── Search ──────────────────────────────────────────────────────

  onSearchInput(): void {
    clearTimeout(this.debounce);
    clearTimeout(this.suggestionsDebounce);
    const q = this.query.trim();
    if (!q) { this.closeSuggestions(); this.pushQuery(''); return; }
    this.suggestionsDebounce = setTimeout(() => this.loadSuggestions(q), 150);
    this.debounce = setTimeout(() => this.pushQuery(q), 450);
  }

  submit(value = this.query): void {
    clearTimeout(this.debounce);
    clearTimeout(this.suggestionsDebounce);
    this.closeSuggestions();
    this.query = value;
    const q = value.trim();
    if (q === this.searched && this.searchError) this.search(); else this.pushQuery(q);
  }

  clear(): void { this.submit(''); }

  onSearchBlur(): void { setTimeout(() => this.showSuggestions = false, 120); }

  private pushQuery(q: string): void {
    if (q === this.searched) return;
    this.pushed = q;
    // One step back leaves the search, however many letters were typed.
    this.router.navigate([], { relativeTo: this.route, queryParams: { q: q || null }, replaceUrl: !!this.searched });
  }

  private closeSuggestions(): void {
    this.suggestionsSub?.unsubscribe();
    this.suggestions = [];
    this.showSuggestions = false;
  }

  search(): void {
    this.searchSub?.unsubscribe();
    this.artistSub?.unsubscribe();
    this.results = [];
    this.allResults = false;
    this.artist = null;
    this.searchError = this.searching = false;
    const q = this.searched;
    if (!q) return;
    this.searching = true;
    this.searchSub = this.music.searchYtMusic(q).subscribe({
      next: res => { this.results = this.music.toYtMusicQueue(res.items || []); this.searching = false; },
      error: () => { this.searchError = true; this.searching = false; }
    });
    this.artistSub = this.music.resolveYtMusicArtist(q).pipe(
      switchMap(res => res.channelId ? this.music.getYtMusicArtist(res.channelId) : of(null)),
      catchError(() => of(null)) // The songs are enough on their own.
    ).subscribe(artist => this.artist = artist && this.matches(artist.name, q) ? artist : null);
  }

  /** The provider always proposes someone; keep only who was actually typed. */
  private matches(name: string, query: string): boolean {
    const plain = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const a = plain(name || ''), b = plain(query);
    return !!a && (a.includes(b) || b.includes(a));
  }

  get artistAlbums(): YtMusicDiscoverItemDto[] {
    if (this.albumsOf !== this.artist) {
      this.albumsOf = this.artist;
      this.albumItems = (this.artist?.albums || []).map(a => ({ type: 'ALBUM', title: a.title, subtitle: a.year || a.artist, thumbnailUrl: a.thumbnailUrl, browseId: a.browseId }));
    }
    return this.albumItems;
  }
  private albumsOf: YtMusicArtistDto | null = null;
  private albumItems: YtMusicDiscoverItemDto[] = [];

  private loadSuggestions(q: string): void {
    this.suggestionsSub?.unsubscribe();
    this.suggestionsSub = this.music.suggestYtMusic(q).subscribe({
      next: res => {
        if (this.query.trim() !== q) return;
        this.suggestions = (res.items || []).filter(s => !!s && s !== q).slice(0, 8);
        this.showSuggestions = this.suggestions.length > 0;
      },
      error: () => this.closeSuggestions()
    });
  }

  // ── Moods and genres ────────────────────────────────────────────

  loadGenres(): void {
    this.genresError = false;
    this.subs.add(this.music.discoverYtMusicMoods().subscribe({
      next: res => this.genres = (res.shelves || []).filter(s => s.items?.length),
      error: () => this.genresError = true
    }));
  }

  openMood(item: YtMusicDiscoverItemDto): void {
    if (!item.moodParams) return;
    this.router.navigate([], { relativeTo: this.route, queryParams: { mood: item.moodParams, moodId: item.moodBrowseId || null, title: item.title } });
  }

  loadMood(): void {
    this.moodSub?.unsubscribe();
    this.moodShelves = [];
    this.moodError = false;
    this.loadingMood = true;
    this.moodSub = this.music.getYtMusicMoodCategory(this.mood!.params, this.mood!.id || undefined).subscribe({
      next: res => { this.moodShelves = (res.shelves || []).filter(s => s.items?.length); this.loadingMood = false; },
      error: () => { this.moodError = true; this.loadingMood = false; }
    });
  }

  closeMood(): void { this.router.navigate([], { relativeTo: this.route, queryParams: {} }); }

  // ── Opening and playing ─────────────────────────────────────────

  open(item: YtMusicDiscoverItemDto, items: YtMusicDiscoverItemDto[]): void {
    if (item.type === 'SONG') { this.catalog.playItem(item, items); return; }
    const ref = detailOfItem(item);
    if (ref) this.go(ref);
  }

  openArtistName(name: string): void {
    this.artistMissing = false;
    this.resolveSub?.unsubscribe();
    this.resolveSub = this.music.resolveYtMusicArtist(name).subscribe({
      next: res => { if (res.channelId) this.go({ kind: 'artist', id: res.channelId }); else this.artistMissing = true; },
      error: () => this.artistMissing = true
    });
  }

  go(ref: YtDetailRef): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: detailParams(ref), queryParamsHandling: 'merge' });
  }

  playResults(): void { this.catalog.play(this.results); }

  clearHistory(): void {
    this.music.clearYtMusicHistory();
    this.history = [];
  }
}
