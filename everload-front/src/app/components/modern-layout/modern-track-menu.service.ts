import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { MusicMetadataDto, MusicService } from '../../services/music.service';
import { NotificationService } from '../../services/notification.service';

export interface TrackMenu { track: MusicMetadataDto; pathId: number; x: number; y: number; }

@Injectable({ providedIn: 'root' })
export class ModernTrackMenuService {
  readonly menu$ = new BehaviorSubject<TrackMenu | null>(null);

  constructor(private readonly music: MusicService, private readonly notify: NotificationService, private readonly translate: TranslateService) {}

  /** Accepts library, playlist and YouTube Music rows. Returns whether a menu was opened. */
  open(row: any, pathId: number | null | undefined, x: number, y: number): boolean {
    const track = this.toTrack(row);
    if (!track) return false;
    this.menu$.next({ track, pathId: pathId ?? 0, x, y });
    return true;
  }

  close(): void { if (this.menu$.value) this.menu$.next(null); }

  enqueue(where: 'next' | 'last'): void {
    const menu = this.menu$.value;
    if (!menu) return;
    this.close();
    this.music.enqueue(menu.track, menu.pathId, where);
    this.notify.showToast('success', this.translate.instant(where === 'next' ? 'MUSIC.QUEUE_PLAYS_NEXT' : 'MUSIC.QUEUE_ADDED'),
      menu.track.title || menu.track.name);
  }

  private toTrack(row: any): MusicMetadataDto | null {
    if (!row || row.available === false) return null;
    if (row.path) return row;
    if (row.videoId) return this.music.toYtMusicTrack(row);
    if (!row.trackPath) return null;
    return {
      name: row.title, path: row.trackPath, directory: false, size: 0, lastModified: '', title: row.title,
      artist: row.artist, album: row.album, duration: row.durationSeconds ?? 0, format: '', hasCover: false,
      bpm: 0, source: row.source || 'nas', nasPathId: row.nasPathId,
    } as MusicMetadataDto;
  }
}
