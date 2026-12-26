import { CommonModule } from '@angular/common';
import { Component, HostListener, Input, OnChanges } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MusicService, PlaylistTrackDto, YTMUSIC_PATH_ID } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { fromRoomTrack, RoomPlayed, RoomSummary, RoomTrack } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { RoomAvatarComponent } from './room-avatar.component';

interface Highlight { label: string; song: RoomPlayed; detail: string; }

/** What the evening in the room has been like. */
@Component({
  selector: 'app-room-summary', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule, RoomAvatarComponent],
  templateUrl: './room-summary.component.html', styleUrls: ['./room-summary.component.css']
})
export class RoomSummaryComponent implements OnChanges {
  @Input({ required: true }) summary!: RoomSummary;
  highlights: Highlight[] = [];
  ranking: { name: string; points: number }[] = [];
  minutes = 0;
  saving = false;
  saved = false;

  constructor(public rooms: RoomsService, private readonly music: MusicService, private readonly notify: NotificationService, private readonly translate: TranslateService) {}

  ngOnChanges(): void {
    const { songs, points, since, until } = this.summary;
    this.saved = false;
    this.minutes = Math.max(1, Math.round((until - since) / 60_000));
    this.ranking = Object.entries(points).map(([name, value]) => ({ name, points: value })).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    const best = (score: (song: RoomPlayed) => number) => songs.reduce<RoomPlayed | null>((top, song) => score(song) > (top ? score(top) : 0) ? song : top, null);
    const voted = best(song => song.votes), hot = best(song => song.reactions), skipped = songs.find(song => song.skipped);
    const added = new Map<string, number>();
    songs.forEach(song => song.addedBy && added.set(song.addedBy, (added.get(song.addedBy) ?? 0) + 1));
    this.highlights = [
      voted && { label: 'ROOMS.SUM_VOTED', song: voted, detail: this.text('ROOMS.SUM_VOTES', { count: voted.votes }) },
      hot && { label: 'ROOMS.SUM_HOT', song: hot, detail: this.text('ROOMS.SUM_REACTIONS', { count: hot.reactions }) },
      skipped && { label: 'ROOMS.SUM_SKIPPED', song: skipped, detail: this.by(skipped) },
    ].filter((item): item is Highlight => !!item);
  }

  cover(track: RoomTrack): string { return this.music.getPlaybackCoverUrl(fromRoomTrack(track), track.nasPathId ?? 0); }
  by(song: RoomPlayed): string { return song.addedBy ? this.text('ROOMS.ADDED_BY', { name: song.addedBy }) : this.text('ROOMS.CHOSEN_BY_ROOM'); }

  @HostListener('document:keydown.escape') close(): void { this.rooms.summary$.next(null); }

  save(): void {
    if (this.saving || this.saved) return;
    this.saving = true;
    const date = new Date(this.summary.since).toLocaleDateString(this.translate.currentLang || undefined, { day: 'numeric', month: 'long' });
    const tracks: PlaylistTrackDto[] = this.summary.songs.map(({ track }) => ({
      trackPath: track.path, title: track.title, artist: track.artist, album: track.album, source: track.source,
      nasPathId: track.source === 'nas' ? track.nasPathId! : YTMUSIC_PATH_ID, durationSeconds: Math.round(track.duration) || null,
    }));
    this.music.savePlaylist(`${this.summary.emoji} ${this.summary.name} · ${date}`, tracks).subscribe({
      next: () => { this.saving = false; this.saved = true; },
      error: () => { this.saving = false; this.notify.showToast('error', this.text('ROOMS.TITLE'), this.text('ROOMS.FAILED')); },
    });
  }

  private text(key: string, params?: object): string { return this.translate.instant(key, params); }
}
