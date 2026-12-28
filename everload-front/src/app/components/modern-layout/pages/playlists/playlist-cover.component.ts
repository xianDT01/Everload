import { Component, Input, OnChanges } from '@angular/core';
import { MusicService } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';

const SHOWN = 3;
const CANDIDATES = 12;

/** Artwork of a playlist: sleeves of different records over their own light, or its initials when there are none. */
@Component({
  selector: 'app-playlist-cover',
  template: `
    <ng-container *ngIf="shown.length; else plain">
      <img class="light" [src]="main" alt="" />
      <img *ngFor="let url of shown; let i = index; trackBy: byUrl" class="sleeve" [class.left]="i === 1" [class.right]="i === 2"
           [src]="url" alt="" loading="lazy" (error)="failed(url)" />
    </ng-container>
    <ng-template #plain><span class="initials" aria-hidden="true">{{ initials }}</span></ng-template>`,
  styleUrls: ['./playlist-cover.component.css'],
  host: { '[style.--hue]': 'hue' }
})
export class PlaylistCoverComponent implements OnChanges {
  @Input() tracks: any[] | null | undefined = [];
  @Input() name = '';
  shown: string[] = [];
  initials = '♪';
  hue = 0;
  private candidates: string[] = [];

  constructor(private readonly music: MusicService, private readonly state: ModernStateService) {}

  get main(): string { return this.shown[0] ?? ''; }

  ngOnChanges(): void {
    const name = this.name ?? '';
    this.initials = name.match(/[\p{L}\p{N}]+/gu)?.slice(0, 2).map(word => [...word][0].toUpperCase()).join('') || '♪';
    this.hue = [...name].reduce((hash, letter) => (hash * 31 + (letter.codePointAt(0) ?? 0)) % 360, 7);
    // One song per record, or the same artwork would be repeated.
    const records = new Map<string, any>();
    for (const track of this.tracks ?? []) {
      const key = track.album?.trim().toLowerCase() || track.trackPath;
      if (!records.has(key)) records.set(key, track);
      if (records.size === CANDIDATES) break;
    }
    this.candidates = [...new Set([...records.values()].map(track =>
      this.music.getCoverUrlWithCache(track.nasPathId ?? this.state.pathId ?? 0, track.trackPath, track.source || 'nas')))];
    this.shown = this.candidates.slice(0, SHOWN);
  }

  /** The next record takes the place of the one without artwork. */
  failed(url: string): void {
    this.candidates = this.candidates.filter(candidate => candidate !== url);
    this.shown = this.candidates.slice(0, SHOWN);
  }

  byUrl(_: number, url: string): string { return url; }
}
