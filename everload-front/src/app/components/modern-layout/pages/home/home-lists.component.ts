import { Component, HostBinding, Input, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { MusicService, YTMUSIC_PATH_ID } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';
import { autoPlaylistView, playlistQueue } from '../playlists/playlist-queue';

const MAX_LISTS = 9;
const MAX_MIXES = 6;
/** Mixes change once a day and are costly to work out. */
const MIXES_FRESH_MS = 30 * 60 * 1000;
const FIRST_MIXES = ['most', 'again', 'new'];
const HUES: Record<string, number> = { most: 14, again: 184, new: 264, mornings: 38, nights: 226, liked: 340, unheard: 150, artist: 300 };

/** The person's playlists, or the ones made for them, in the home page. */
@Component({
  selector: 'app-home-lists',
  templateUrl: './home-lists.component.html',
  styleUrls: ['./home-lists.component.css']
})
export class HomeListsComponent implements OnInit, OnDestroy {
  @Input() kind: 'mine' | 'auto' = 'mine';
  lists: any[] = [];
  favorites: any = null;
  private loadedAt = 0;
  private readonly subs = new Subscription();
  private loading?: Subscription;

  constructor(private readonly music: MusicService, private readonly state: ModernStateService, private readonly router: Router,
    private readonly translate: TranslateService) {}

  @HostBinding('hidden') get empty(): boolean { return !this.lists.length && !this.favorites; }

  ngOnInit(): void {
    this.load();
    // The page stays alive in the background: catch up when coming back to it.
    this.subs.add(this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd && /^\/modern\/?(\?|$)/.test(event.urlAfterRedirects)) this.load();
    }));
  }

  ngOnDestroy(): void { this.subs.unsubscribe(); this.loading?.unsubscribe(); }

  open(list: any): void {
    if (list === this.favorites) this.router.navigate(['/modern/favorites']);
    else this.router.navigate(['/modern/playlists'], { queryParams: list.auto ? { auto: list.id } : { playlist: list.id } });
  }

  openAll(): void {
    this.router.navigate(['/modern/playlists'], { queryParams: this.kind === 'auto' ? { auto: 'all' } : {} });
  }

  play(list: any, event: Event): void {
    event.stopPropagation();
    const queue = playlistQueue(list, 0, this.state.pathId, this.kind === 'mine' && list !== this.favorites);
    if (queue) this.music.setQueue(queue.pathId, queue.tracks, queue.index);
  }

  cover(list: any): string {
    const track = list.tracks[0];
    return this.music.getCoverUrlWithCache(track.nasPathId ?? this.state.pathId ?? 0, track.trackPath, track.source || 'nas');
  }

  hue(list: any): number { return HUES[list.kind] ?? 0; }

  byId(_: number, list: any): unknown { return list.id; }

  // What is already on screen stays there if the server does not answer.
  private load(): void {
    if (this.kind === 'auto' && Date.now() - this.loadedAt < MIXES_FRESH_MS) return;
    this.loading?.unsubscribe();
    this.loading = new Subscription();
    if (this.kind === 'auto') {
      this.loading.add(this.music.getAutoPlaylists().subscribe({
        next: lists => {
          this.loadedAt = Date.now();
          const rank = (list: any) => (FIRST_MIXES.indexOf(list.kind) + 1) || 99;
          this.lists = lists.map(list => autoPlaylistView(list, this.translate)).sort((a, b) => rank(a) - rank(b)).slice(0, MAX_MIXES);
        }, error: () => {}
      }));
      return;
    }
    this.loading.add(this.music.getPlaylists().subscribe({ next: lists => this.lists = lists.slice(0, MAX_LISTS), error: () => {} }));
    this.loading.add(this.music.getFavorites().subscribe({
      next: songs => this.favorites = songs.length ? {
        id: 'favorites',
        tracks: songs.map(({ trackPath, title, artist, album, nasPathId }: any) =>
          ({ trackPath, title, artist, album, nasPathId, source: nasPathId === YTMUSIC_PATH_ID ? 'ytmusic' : 'nas' }))
      } : null, error: () => {}
    }));
  }
}
