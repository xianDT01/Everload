import { Location } from '@angular/common';
import { Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subscription, map } from 'rxjs';
import { MusicMetadataDto, MusicService, YtMusicAlbumDto, YtMusicDiscoverItemDto } from '../../../../services/music.service';
import { YtCatalogService, YtDetailRef, detailOfItem, detailParams } from './yt-catalog.service';

interface DetailView {
  title: string; image: string; description: string; artist: string; year: string;
  tracks: MusicMetadataDto[]; albums: YtMusicDiscoverItemDto[]; singles: YtMusicDiscoverItemDto[];
}

/**
 * Artist, album or playlist. It opens inside the page that shows it (Discover or YouTube Music) and
 * lives in that page's address, so going back returns to the same list and position.
 */
@Component({ selector: 'app-yt-detail', templateUrl: './yt-detail.component.html', styleUrls: ['./yt-detail.component.css'] })
export class YtDetailComponent implements OnChanges, OnDestroy {
  @Input() kind: YtDetailRef['kind'] = 'artist';
  @Input() id = '';
  view?: DetailView;
  loading = false;
  error = false;
  artistMissing = false;
  fullText = false;
  private readonly cache = new Map<string, { view: DetailView; top: number }>();
  private shownKey = '';
  private readonly scroller = document.querySelector<HTMLElement>('.ml-main');
  /** Read before the list behind is hidden, which would reset it. */
  private readonly listTop = this.scroller?.scrollTop || 0;
  private sub?: Subscription;
  private artistSub?: Subscription;

  constructor(private readonly music: MusicService, private readonly catalog: YtCatalogService, private readonly router: Router,
              private readonly route: ActivatedRoute, private readonly location: Location) {}

  ngOnChanges(): void {
    const previous = this.cache.get(this.shownKey);
    if (previous) previous.top = this.scroller?.scrollTop || 0;
    this.load();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.artistSub?.unsubscribe();
    this.scrollTo(this.listTop);
  }

  load(): void {
    const key = this.shownKey = this.kind + ':' + this.id;
    this.sub?.unsubscribe();
    this.artistSub?.unsubscribe();
    this.error = this.artistMissing = this.fullText = false;
    const cached = this.cache.get(key);
    this.view = cached?.view;
    this.loading = !cached;
    this.scrollTo(cached?.top || 0);
    if (cached) return;
    this.sub = this.fetch().subscribe({
      next: view => { this.view = view; this.loading = false; this.cache.set(key, { view, top: 0 }); },
      error: () => { this.error = true; this.loading = false; }
    });
  }

  back(): void {
    // On a page opened directly (a link, a reload) there is no earlier step of ours to return to.
    if ((history.state?.navigationId || 0) > 1) this.location.back();
    else this.router.navigate([], { relativeTo: this.route, queryParams: detailParams(null), queryParamsHandling: 'merge', replaceUrl: true });
  }

  open(item: YtMusicDiscoverItemDto): void {
    const ref = detailOfItem(item);
    if (ref) this.go(ref);
  }

  openArtist(name: string): void {
    this.artistMissing = false;
    this.artistSub?.unsubscribe();
    this.artistSub = this.music.resolveYtMusicArtist(name).subscribe({
      next: res => { if (res.channelId) this.go({ kind: 'artist', id: res.channelId }); else this.artistMissing = true; },
      error: () => { this.artistMissing = true; }
    });
  }

  play(): void { this.catalog.play(this.view?.tracks || []); }

  shuffle(): void {
    const tracks = [...(this.view?.tracks || [])];
    for (let i = tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tracks[i], tracks[j]] = [tracks[j], tracks[i]];
    }
    this.catalog.play(tracks);
  }

  get minutes(): number { return Math.round((this.view?.tracks || []).reduce((sum, t) => sum + (t.duration || 0), 0) / 60); }

  private go(ref: YtDetailRef): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: detailParams(ref), queryParamsHandling: 'merge' });
  }

  private scrollTo(top: number): void {
    const scroller = this.scroller;
    if (scroller) requestAnimationFrame(() => scroller.scrollTop = top);
  }

  private fetch(): Observable<DetailView> {
    const base = { description: '', artist: '', year: '', albums: [], singles: [] };
    if (this.kind === 'album') return this.music.getYtMusicAlbum(this.id).pipe(map(a => ({
      ...base, title: a.title, image: a.thumbnailUrl || '', artist: a.artist || '', year: a.year || '', tracks: this.music.toYtMusicQueue(a.tracks)
    })));
    if (this.kind === 'playlist') return this.music.getYtMusicPlaylist(this.id).pipe(map(p => ({
      ...base, title: p.title, image: p.thumbnailUrl || '', tracks: this.music.toYtMusicQueue(p.tracks)
    })));
    return this.music.getYtMusicArtist(this.id).pipe(map(a => ({
      ...base, title: a.name, image: a.thumbnailUrl || '', description: a.description || '', tracks: this.music.toYtMusicQueue(a.topSongs),
      albums: this.albums(a.albums), singles: this.albums(a.singles)
    })));
  }

  private albums(list: YtMusicAlbumDto[] | undefined): YtMusicDiscoverItemDto[] {
    return (list || []).map(a => ({ type: 'ALBUM', title: a.title, subtitle: a.year || a.artist, thumbnailUrl: a.thumbnailUrl, browseId: a.browseId }));
  }
}
