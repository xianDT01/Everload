import { Component, ElementRef, EventEmitter, Input, NgZone, OnChanges, OnDestroy, AfterViewInit, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { TranslateModule } from '@ngx-translate/core';
import { MusicMetadataDto, MusicService } from '../../../../services/music.service';
import { ModernTrackMenuDirective } from '../../track-menu/modern-track-menu.directive';

const GAP = 16, TEXT = 48;

/** The library as covers. Only the rows on screen exist, so it copes with thousands of songs. */
@Component({
  selector: 'app-modern-library-grid', standalone: true, imports: [CommonModule, ScrollingModule, TranslateModule, ModernTrackMenuDirective],
  templateUrl: './modern-library-grid.component.html', styleUrls: ['./modern-library-grid.component.css']
})
export class ModernLibraryGridComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() tracks: MusicMetadataDto[] = [];
  @Input() pathId: number | null = null;
  /** Smallest width of a cover. They grow to fill the row. */
  @Input() cover = 170;
  @Output() playAt = new EventEmitter<number>();
  @Output() queued = new EventEmitter<MusicMetadataDto>();
  @Output() playlist = new EventEmitter<{track: MusicMetadataDto; event: Event}>();
  @ViewChild(CdkVirtualScrollViewport) viewport!: CdkVirtualScrollViewport;
  columns = 4;
  rowHeight = 170 + TEXT + GAP;
  rows: MusicMetadataDto[][] = [];
  private width = 0;
  private frame = 0;
  private observer?: ResizeObserver;

  constructor(private readonly music: MusicService, private readonly host: ElementRef<HTMLElement>, private readonly zone: NgZone) {}

  ngOnChanges(): void { this.layout(); }
  ngAfterViewInit(): void {
    this.observer = new ResizeObserver(() => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        const {clientWidth, clientHeight, isConnected} = this.host.nativeElement;
        // A kept page is measured at zero while another one is on screen.
        if (!isConnected || !clientHeight) return;
        if (clientWidth !== this.width) this.zone.run(() => { this.width = clientWidth; this.layout(); });
        this.viewport.checkViewportSize();
      });
    });
    this.observer.observe(this.host.nativeElement);
  }
  ngOnDestroy(): void { cancelAnimationFrame(this.frame); this.observer?.disconnect(); }

  /** Keeps the first visible song in place when the covers change size. */
  private layout(): void {
    // The scrollbar takes part of the width.
    const width = Math.max(0, (this.width || 800) - 14);
    const first = this.viewport ? Math.floor(this.viewport.measureScrollOffset() / this.rowHeight) * this.columns : 0;
    const columns = Math.max(2, Math.floor((width + GAP) / (this.cover + GAP)));
    const height = Math.round((width - GAP * (columns - 1)) / columns) + TEXT + GAP;
    const moved = columns !== this.columns || height !== this.rowHeight;
    this.columns = columns; this.rowHeight = height;
    this.rows = [];
    for (let index = 0; index < this.tracks.length; index += columns) this.rows.push(this.tracks.slice(index, index + columns));
    if (moved && first) setTimeout(() => this.viewport?.scrollToIndex(Math.floor(first / columns)));
  }

  image(track: MusicMetadataDto): string { return this.music.getCoverUrlWithCache(track.nasPathId ?? this.pathId ?? 0, track.path, track.source); }
  isPlaying(track: MusicMetadataDto): boolean { return this.music.mainPlayer.state.currentTrack?.path === track.path; }
  byIndex(index: number): number { return index; }
  byPath(_: number, track: MusicMetadataDto): string { return track.path; }
}
