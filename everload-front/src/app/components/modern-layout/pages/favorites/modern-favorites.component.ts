import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicService, MusicMetadataDto, YTMUSIC_PATH_ID } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';

@Component({
  selector: 'app-modern-favorites',
  templateUrl: './modern-favorites.component.html',
  styleUrls: ['./modern-favorites.component.css']
})
export class ModernFavoritesComponent implements OnInit, OnDestroy {
  tracks: MusicMetadataDto[] = [];
  loading = false;
  private changes?: Subscription;

  constructor(public music: MusicService, private readonly state: ModernStateService) {}

  ngOnInit() {
    this.load();
    // The page stays alive in the background: refresh it when something is liked elsewhere.
    this.changes = this.music.favoriteChanges$.subscribe(() => this.load());
  }

  ngOnDestroy() { this.changes?.unsubscribe(); }

  load() {
    this.loading = !this.tracks.length;
    this.music.getFavorites().subscribe({
      next: (items: any[]) => {
        this.tracks = items.map(i => i.nasPathId === YTMUSIC_PATH_ID ? this.ytTrack(i) : ({
          name: i.title, path: i.trackPath, directory: false, size: 0,
          lastModified: '', title: i.title, artist: i.artist, album: i.album,
          duration: 0, format: '', hasCover: false, bpm: 0, source: 'nas' as const,
          nasPathId: i.nasPathId
        }));
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }

  /** Only the video id is saved; its cover has a fixed address. */
  private ytTrack(i: any): MusicMetadataDto {
    const track = this.music.toYtMusicTrack({
      videoId: i.trackPath, title: i.title, artist: i.artist || '', album: i.album || '',
      thumbnailUrl: `https://i.ytimg.com/vi/${encodeURIComponent(i.trackPath)}/mqdefault.jpg`
    });
    return { ...track, nasPathId: YTMUSIC_PATH_ID };
  }

  play(i: number) {
    const t = this.tracks[i];
    const pid = t.nasPathId ?? this.state.pathId ?? 0;
    this.music.setQueue(pid, this.tracks, i);
  }

  unfavorite(t: MusicMetadataDto) {
    const pid = t.nasPathId ?? this.state.pathId ?? 0;
    this.music.toggleFavorite(t.path, t.title, t.artist, t.album, pid).subscribe({ error: () => {} });
  }

  cover(t: MusicMetadataDto): string {
    if (t.source === 'ytmusic') return t.thumbnailUrl || '';
    return this.music.getCoverUrlWithCache(t.nasPathId ?? 0, t.path, t.source);
  }
}
