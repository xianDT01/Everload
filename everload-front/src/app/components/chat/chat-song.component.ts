import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { AuthService } from '../../services/auth.service';
import { ChatMessageDto } from '../../services/chat.service';
import { MusicMetadataDto, MusicService, YTMUSIC_PATH_ID } from '../../services/music.service';
import { fromRoomTrack } from '../../services/rooms.model';

/** A song sent in the chat, ready to be played. */
@Component({
  selector: 'app-chat-song', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule],
  template: `
    <img *ngIf="cover && !broken" class="glow" [src]="cover" alt="" aria-hidden="true">
    <span class="cover"><img *ngIf="cover && !broken; else note" [src]="cover" alt="" loading="lazy" (error)="broken = true"><ng-template #note><mat-icon>music_note</mat-icon></ng-template></span>
    <span class="copy"><strong>{{ track.title }}</strong><span *ngIf="track.artist">{{ track.artist }}</span><small>{{ length }}{{ (nas ? 'CHAT.SONG_LIBRARY' : track.source === 'youtube' ? 'CHAT.SONG_YOUTUBE' : 'CHAT.SONG_YTMUSIC') | translate }}</small></span>
    <button type="button" [disabled]="!allowed" (click)="toggle()" [title]="label | translate" [attr.aria-label]="(label | translate) + ': ' + track.title"><mat-icon>{{ playing ? 'pause' : 'play_arrow' }}</mat-icon></button>`,
  styles: [`
    :host { position: relative; isolation: isolate; display: flex; align-items: center; gap: 14px; width: 100%; min-width: 0; padding: 10px 14px 10px 10px; overflow: hidden; border-radius: 20px; background: #1d1e22; color: #f3f3f5; box-sizing: border-box; }
    .glow { position: absolute; z-index: -1; inset: -40% 30% -40% -20%; width: 90%; height: 180%; object-fit: cover; filter: blur(34px) saturate(1.2); opacity: .5; pointer-events: none; }
    .cover { display: grid; place-items: center; flex: none; width: 84px; height: 84px; border-radius: 13px; overflow: hidden; background: #2b2c31; color: #a3a5ab; } .cover img { width: 100%; height: 100%; object-fit: cover; }
    .copy { display: grid; gap: 2px; flex: 1; min-width: 0; text-shadow: 0 1px 6px #0008; } .copy > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    strong { font-size: 16px; } .copy span { color: #dcdde1; font-size: 14px; } small { color: #b9bbc2; font-size: 12.5px; }
    button { display: grid; place-items: center; flex: none; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: #f0f0f0; color: #111; cursor: pointer; box-shadow: none; } button:hover { background: #fff; } button:disabled { opacity: .4; cursor: not-allowed; }
    @media (max-width: 480px) { :host { gap: 11px; } .cover { width: 62px; height: 62px; } }
  `]
})
export class ChatSongComponent {
  track!: MusicMetadataDto;
  cover = '';
  broken = false;
  length = '';
  private pathId = 0;

  constructor(private readonly music: MusicService, private readonly auth: AuthService) {}

  @Input() set message(message: ChatMessageDto) {
    const source = message.videoId === 'ytmusic' || message.videoId === 'youtube' ? message.videoId : 'nas';
    const seconds = message.durationSeconds ?? 0;
    if (source === 'nas') this.pathId = Number(message.videoId);
    else this.pathId = source === 'ytmusic' ? YTMUSIC_PATH_ID : 0;
    this.track = fromRoomTrack({
      path: message.content, title: message.videoTitle || message.content, artist: message.channelTitle, duration: seconds, source,
      nasPathId: source === 'nas' ? this.pathId : null, coverUrl: message.thumbnailUrl
    });
    this.cover = this.music.getPlaybackCoverUrl(this.track, this.pathId);
    this.length = seconds > 0 ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')} · ` : '';
  }

  get nas(): boolean { return this.track.source === 'nas'; }
  get allowed(): boolean { return !this.nas || this.auth.hasNasAccess(); }
  private get loaded(): boolean {
    const state = this.music.mainPlayer.state;
    return state.currentTrack?.path === this.track.path && (!this.nas || (state.currentTrack.nasPathId ?? state.pathId) === this.pathId);
  }
  get playing(): boolean { return this.loaded && this.music.mainPlayer.state.playing; }
  get label(): string {
    if (!this.allowed) return 'CHAT.SONG_NO_ACCESS';
    return this.playing ? 'RADIO.PAUSE' : 'COMMON.PLAY';
  }

  toggle(): void {
    if (this.loaded) void this.music.mainPlayer.togglePlay();
    else this.music.setQueue(this.pathId, [this.track], 0);
  }
}
