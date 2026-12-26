import { Injectable, Pipe, PipeTransform } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Subscription, distinctUntilChanged, map } from 'rxjs';
import { AuthService } from '../../../../services/auth.service';
import { MusicMetadataDto, MusicService, YTMUSIC_PATH_ID, YtMusicDiscoverItemDto } from '../../../../services/music.service';

export type YtDetailKind = 'artist' | 'album' | 'playlist';
export interface YtDetailRef { kind: YtDetailKind; id: string; }

const KINDS: YtDetailKind[] = ['playlist', 'album', 'artist'];

/** The artist, album or playlist named by a page address, if any. */
export function detailFromParams(params: { get(name: string): string | null }): YtDetailRef | null {
  for (const kind of KINDS) {
    const id = params.get(kind);
    if (id) return { kind, id };
  }
  return null;
}

/** Query params that open (or, with null, close) a detail and leave the rest of the address alone. */
export function detailParams(ref: YtDetailRef | null): Record<string, string | null> {
  const params: Record<string, string | null> = { playlist: null, album: null, artist: null };
  if (ref) params[ref.kind] = ref.id;
  return params;
}

export function detailOfItem(item: YtMusicDiscoverItemDto): YtDetailRef | null {
  if (item.playlistId) return { kind: 'playlist', id: item.playlistId };
  if (item.browseId) return { kind: 'album', id: item.browseId };
  if (item.channelId) return { kind: 'artist', id: item.channelId };
  return null;
}

/** Playback and likes of public YouTube Music songs, shared by Discover and YouTube Music. */
@Injectable({ providedIn: 'root' })
export class YtCatalogService {
  readonly pathId = YTMUSIC_PATH_ID;
  private readonly liked = new Set<string>();
  private likesWanted = false;
  private likesSub?: Subscription;
  private readonly saving = new Set<string>();

  constructor(private readonly music: MusicService, auth: AuthService) {
    music.favoriteChanges$.subscribe(change => {
      if (change.nasPathId !== this.pathId) return;
      if (change.isFavorite) this.liked.add(change.trackPath); else this.liked.delete(change.trackPath);
    });
    // This service and its pages outlive a session: never show one account's likes to the next.
    auth.currentUser$.pipe(map(user => user?.username), distinctUntilChanged()).subscribe(username => {
      this.likesSub?.unsubscribe();
      this.liked.clear();
      if (username && this.likesWanted) this.fetchLikes();
    });
  }

  /** Reads the likes once; lists call it when they appear. */
  loadLikes(): void {
    if (this.likesWanted) return;
    this.likesWanted = true;
    this.fetchLikes();
  }

  private fetchLikes(): void {
    this.likesSub = this.music.getFavorites().subscribe({
      next: items => items.filter(i => i.nasPathId === this.pathId).forEach(i => this.liked.add(i.trackPath)),
      error: () => this.likesWanted = false
    });
  }

  isLiked(track: MusicMetadataDto): boolean { return this.liked.has(track.path); }

  toggleLike(track: MusicMetadataDto): void {
    if (this.saving.has(track.path)) return; // A second tap would undo the first.
    this.saving.add(track.path);
    const done = () => this.saving.delete(track.path);
    this.music.toggleFavorite(track.path, track.title || track.name, track.artist || '', track.album || '', this.pathId)
      .subscribe({ next: done, error: done });
  }

  play(tracks: MusicMetadataDto[], index = 0): void {
    if (tracks.length) this.music.setQueue(this.pathId, tracks, Math.min(Math.max(index, 0), tracks.length - 1));
  }

  /** Plays a song tile followed by the other songs of its shelf. */
  playItem(item: YtMusicDiscoverItemDto, items: YtMusicDiscoverItemDto[]): void {
    if (!item.track) return;
    const queue = this.music.toYtMusicQueue(items.filter(i => i.type === 'SONG' && i.track).map(i => i.track!));
    const index = queue.findIndex(t => t.path === item.track!.videoId);
    this.play(index < 0 ? this.music.toYtMusicQueue([item.track]) : queue, index);
  }
}

/** YouTube Music is always asked in English; this translates the fixed words it answers with. */
@Pipe({ name: 'ytLabel', standalone: true, pure: false })
export class YtLabelPipe implements PipeTransform {
  constructor(private readonly translate: TranslateService) {}

  transform(value: string | null | undefined): string {
    if (!value) return '';
    const whole = this.word(value);
    if (whole !== value) return whole;
    return value.split(' • ').map(part => {
      const views = /^([\d.,]+[KMB]?) (views|plays)$/.exec(part);
      return views ? this.translate.instant('YTLABEL.COUNT_VIEWS', { count: views[1] }) : this.word(part);
    }).join(' • ');
  }

  private word(value: string): string {
    const key = 'YTLABEL.' + value.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    const text = this.translate.instant(key);
    return typeof text === 'string' && text !== key ? text : value;
  }
}
