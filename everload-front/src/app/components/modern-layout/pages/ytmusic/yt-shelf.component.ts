import { AfterViewInit, Component, ElementRef, EventEmitter, Input, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';
import { YtMusicDiscoverItemDto } from '../../../../services/music.service';
import { detailOfItem } from './yt-catalog.service';

const GAP = 16;

/** Titled block of covers that fills whole rows and opens to show the rest. */
@Component({ selector: 'app-yt-shelf', templateUrl: './yt-shelf.component.html', styleUrls: ['./yt-shelf.component.css'] })
export class YtShelfComponent implements AfterViewInit, OnDestroy {
  @Input() heading = '';
  @Input() items: YtMusicDiscoverItemDto[] = [];
  @Input() rows = 1;
  @Input() minWidth = 150;
  @Output() open = new EventEmitter<YtMusicDiscoverItemDto>();
  @ViewChild('grid') grid?: ElementRef<HTMLElement>;
  columns = 5;
  expanded = false;
  private observer?: ResizeObserver;

  constructor(private readonly zone: NgZone) {}

  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined' || !this.grid) return;
    this.observer = new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      if (!width) return; // Hidden behind an open detail.
      const columns = this.columnsFor(width);
      if (columns !== this.columns) this.zone.run(() => this.columns = columns);
    });
    this.observer.observe(this.grid.nativeElement);
  }

  ngOnDestroy(): void { this.observer?.disconnect(); }

  columnsFor(width: number): number { return Math.max(2, Math.floor((width + GAP) / (this.minWidth + GAP))); }

  get visible(): YtMusicDiscoverItemDto[] {
    // With two columns a single row is too little to choose from.
    return this.expanded ? this.items : this.items.slice(0, this.columns * (this.columns === 2 ? Math.max(2, this.rows) : this.rows));
  }

  image(item: YtMusicDiscoverItemDto): string { return item.thumbnailUrl || item.track?.thumbnailUrl || ''; }
  playable(item: YtMusicDiscoverItemDto): boolean { return !!item.track || !!detailOfItem(item); }
  key(index: number, item: YtMusicDiscoverItemDto): string { return item.playlistId || item.browseId || item.channelId || item.track?.videoId || index + item.title; }
}
