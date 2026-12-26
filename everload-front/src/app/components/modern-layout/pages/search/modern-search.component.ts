import { Component, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicService, MusicMetadataDto } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';

@Component({
  selector: 'app-modern-search',
  templateUrl: './modern-search.component.html',
  styleUrls: ['./modern-search.component.css']
})
export class ModernSearchComponent implements OnInit, OnDestroy {
  query = '';
  results: MusicMetadataDto[] = [];
  loading = false;
  pathId: number | null = null;
  private sub!: Subscription;
  private searchSub?: Subscription;
  private debounce: any;

  constructor(public music: MusicService, private readonly state: ModernStateService) {}

  ngOnInit() {
    this.sub = this.state.pathId$.subscribe(pid => { this.pathId = pid; });
  }

  ngOnDestroy() {
    this.sub?.unsubscribe();
    this.searchSub?.unsubscribe();
    clearTimeout(this.debounce);
  }

  onInput() {
    clearTimeout(this.debounce);
    if (!this.query.trim()) { this.searchSub?.unsubscribe(); this.results = []; this.loading = false; return; }
    this.debounce = setTimeout(() => this.doSearch(), 200);
  }

  doSearch() {
    if (!this.query.trim() || this.pathId == null) return;
    this.searchSub?.unsubscribe();
    this.loading = true;
    this.searchSub = this.music.search(this.pathId, undefined, this.query, 100).subscribe({
      next: r => { this.results = r; this.loading = false; },
      error: () => { this.loading = false; }
    });
  }

  play(i: number) {
    if (this.pathId == null) return;
    this.music.setQueue(this.pathId, this.results, i);
  }

  fmt(s: number): string {
    if (!s || !Number.isFinite(s)) return '';
    return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  }

  /** Alto del viewport de scroll virtual: crece con la lista hasta un tope. */
  vListHeight(count: number): number {
    return Math.min(count * 64 + 8, 680);
  }

  cover(t: MusicMetadataDto): string {
    return this.music.getCoverUrlWithCache(this.pathId ?? 0, t.path, t.source);
  }
}
