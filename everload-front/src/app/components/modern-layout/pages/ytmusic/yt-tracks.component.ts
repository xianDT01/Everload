import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { MusicMetadataDto, MusicService } from '../../../../services/music.service';
import { ModernNoticesService } from '../../notices/modern-notices.service';
import { YtCatalogService } from './yt-catalog.service';

/** Song list used by Discover, YouTube Music and the artist, album and playlist pages. */
@Component({ selector: 'app-yt-tracks', templateUrl: './yt-tracks.component.html', styleUrls: ['./yt-tracks.component.css'] })
export class YtTracksComponent implements OnInit {
  @Input() tracks: MusicMetadataDto[] = [];
  @Input() covers = true;
  /** The album column is only noise on an album's own page. */
  @Input() albums = true;
  /** Narrow columns: only number, cover and title. */
  @Input() compact = false;
  /** Songs shown; the whole list is still queued. 0 shows everything. */
  @Input() limit = 0;
  @Output() artist = new EventEmitter<string>();
  loadingRadio = '';
  radioError = false;

  constructor(public music: MusicService, public catalog: YtCatalogService, private readonly notices: ModernNoticesService) {}

  ngOnInit(): void { this.catalog.loadLikes(); }

  get shown(): MusicMetadataDto[] { return this.limit ? this.tracks.slice(0, this.limit) : this.tracks; }
  get hasAlbums(): boolean { return this.albums && !this.compact && this.tracks.some(t => !!t.album); }

  isCurrent(track: MusicMetadataDto): boolean {
    const current = this.music.mainPlayer.state.currentTrack;
    return current?.source === 'ytmusic' && current.path === track.path;
  }

  play(index: number): void {
    if (this.isCurrent(this.tracks[index])) this.music.mainPlayer.togglePlay();
    else this.catalog.play(this.tracks, index);
  }

  enqueue(track: MusicMetadataDto): void { this.notices.enqueue(track, this.catalog.pathId, 'last'); }

  radio(track: MusicMetadataDto): void {
    if (this.loadingRadio) return;
    this.loadingRadio = track.path;
    this.radioError = false;
    this.music.startYtMusicMix(track.path).subscribe({
      next: res => {
        this.loadingRadio = '';
        const queue = this.music.toYtMusicQueue(res.items || []);
        if (queue.length) this.catalog.play(queue); else this.radioError = true;
      },
      error: () => { this.loadingRadio = ''; this.radioError = true; }
    });
  }

  cover(track: MusicMetadataDto): string { return track.thumbnailUrl || this.music.getCoverUrlWithCache(this.catalog.pathId, track.path, track.source); }

  fmt(seconds: number | undefined): string {
    const s = Math.floor(Number(seconds) || 0);
    return s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
  }

  trackKey(index: number, track: MusicMetadataDto): string { return index + track.path; }
}
