import { Component, HostListener } from '@angular/core';
import { MusicService } from '../../../services/music.service';

@Component({
  selector: 'app-modern-mini-player',
  templateUrl: './modern-mini-player.component.html',
  styleUrls: ['./modern-mini-player.component.css']
})
export class ModernMiniPlayerComponent {
  readonly state$ = this.music.mainPlayer.state$;
  private failed = '';

  constructor(public music: MusicService) {}

  cover(): string {
    const { currentTrack, pathId } = this.music.mainPlayer.state;
    const url = currentTrack ? this.music.getPlaybackCoverUrl(currentTrack, pathId) : '';
    return url === this.failed ? '' : url;
  }
  coverFailed(url: string): void { this.failed = url; }

  seek(value: string): void { this.music.mainPlayer.seek(+value / 1000 * this.music.mainPlayer.state.duration); }

  @HostListener('keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (event.code !== 'Space' || (event.target as HTMLElement).tagName === 'BUTTON') return;
    event.preventDefault();
    this.music.mainPlayer.togglePlay();
  }
}
