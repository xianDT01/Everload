import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicMetadataDto, MusicService, PlayerState } from '../../../services/music.service';
import { ModernStateService } from '../modern-state.service';
import { ModernMiniPlayerService } from '../mini-player/modern-mini-player.service';

@Component({
  selector: 'app-modern-now-playing',
  templateUrl: './modern-now-playing.component.html',
  styleUrls: ['./modern-now-playing.component.css']
})
export class ModernNowPlayingComponent implements OnInit, OnDestroy {
  state: PlayerState | null = null;
  showVisualizer = localStorage.getItem('modern_now_playing_viz') !== 'false';
  readonly bars = Array.from({ length: 12 });
  private failedCover = '';
  private sub?: Subscription;

  constructor(private readonly music: MusicService, public modState: ModernStateService,
    public mini: ModernMiniPlayerService) {}

  ngOnInit() {
    this.sub = this.music.mainPlayer.state$.subscribe(state => this.state = state);
  }

  ngOnDestroy() { this.sub?.unsubscribe(); }

  get track(): MusicMetadataDto | null { return this.state?.currentTrack ?? null; }

  get coverUrl(): string {
    if (!this.track) return '';
    const url = this.music.getPlaybackCoverUrl(this.track, this.state?.pathId);
    return url === this.failedCover ? '' : url;
  }

  get sourceLabelKey(): string {
    switch (this.track?.source) {
      case 'ytmusic': return 'MUSIC.SOURCE_YTMUSIC';
      case 'youtube': return 'MUSIC.SOURCE_YOUTUBE';
      case 'local': return 'MUSIC.SOURCE_LOCAL';
      default: return 'MUSIC.SOURCE_NAS';
    }
  }

  coverFailed(url: string) { this.failedCover = url; }

  toggleVisualizer() {
    this.showVisualizer = !this.showVisualizer;
    localStorage.setItem('modern_now_playing_viz', String(this.showVisualizer));
  }
}
