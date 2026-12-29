import { Component, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { Subscription, from, of } from 'rxjs';
import { catchError, concatMap, finalize, tap } from 'rxjs/operators';
import { MusicService, MusicMetadataDto } from '../../../../services/music.service';
import { NasService } from '../../../../services/nas.service';
import { ModernStateService } from '../../modern-state.service';
import { AuthService } from '../../../../services/auth.service';
import { NotificationService } from '../../../../services/notification.service';
import { ModernNoticesService } from '../../notices/modern-notices.service';
import { TranslateService } from '@ngx-translate/core';
import { COVER_MAX, COVER_MIN, LibraryMode, readLibraryView, saveLibraryView } from './modern-library-view';

type SortCol = 'title' | 'artist' | 'album' | 'duration';

@Component({
  selector: 'app-modern-library',
  templateUrl: './modern-library.component.html',
  styleUrls: ['./modern-library.component.css']
})
export class ModernLibraryComponent implements OnInit, OnDestroy {
  tracks: MusicMetadataDto[] = [];
  playlists: any[] = [];
  playlistPickerTrack: MusicMetadataDto | null = null;
  loading = false;
  query = '';
  pathId: number | null = null;
  selectedPaths = new Set<string>();
  identifyingPaths = new Set<string>();
  metadataEditorOpen = false;
  metadataSaving = false;
  metadataProgress = '';
  metadataError = '';
  bulkFields = { title: false, artist: false, album: false };
  bulkValues = { title: '', artist: '', album: '' };

  view = readLibraryView();
  readonly coverMin = COVER_MIN;
  readonly coverMax = COVER_MAX;
  readonly views: { mode: LibraryMode; name: string; path: string }[] = [
    { mode: 'list', name: 'MUSIC.MODERN_VIEW_LIST', path: 'M4 5h4v4H4V5Zm6 1h10v2H10V6ZM4 11h4v4H4v-4Zm6 1h10v2H10v-2ZM4 17h4v4H4v-4Zm6 1h10v2H10v-2Z' },
    { mode: 'compact', name: 'MUSIC.MODERN_VIEW_COMPACT', path: 'M4 5h16v1.6H4V5Zm0 4.1h16v1.6H4V9.1Zm0 4.2h16v1.6H4v-1.6Zm0 4.1h16V19H4v-1.6Z' },
    { mode: 'grid', name: 'MUSIC.MODERN_VIEW_GRID', path: 'M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z' }
  ];

  sortCol: SortCol | null = null;
  sortDir: 'asc' | 'desc' = 'asc';

  private allTracks: MusicMetadataDto[] = [];
  private sub!: Subscription;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private librarySub?: Subscription;
  private indexPoll?: ReturnType<typeof setTimeout>;
  private viewportResize?: ResizeObserver;
  private viewportFrame?: number;

  @ViewChild(CdkVirtualScrollViewport)
  set libraryViewport(viewport: CdkVirtualScrollViewport | undefined) {
    this.viewportResize?.disconnect();
    if (this.viewportFrame != null) cancelAnimationFrame(this.viewportFrame);
    this.viewportFrame = undefined;
    if (!viewport) return;

    const element = viewport.elementRef.nativeElement;
    // Reused routes can be measured while detached, leaving only the buffer visible.
    this.viewportResize = new ResizeObserver(() => {
      if (this.viewportFrame != null) cancelAnimationFrame(this.viewportFrame);
      this.viewportFrame = requestAnimationFrame(() => {
        this.viewportFrame = undefined;
        if (element.isConnected && element.clientHeight > 0) viewport.checkViewportSize();
      });
    });
    this.viewportResize.observe(element);
  }

  constructor(public music: MusicService, private readonly state: ModernStateService, private readonly nas: NasService, private readonly auth: AuthService,
    private readonly notify: NotificationService, private readonly translate: TranslateService,
    private readonly notices: ModernNoticesService) {}

  get canEdit(): boolean { return this.auth.canManageNas(); }

  ngOnInit() {
    this.sub = this.state.pathId$.subscribe(pid => {
      this.pathId = pid;
      this.librarySub?.unsubscribe();
      if (this.indexPoll) clearTimeout(this.indexPoll);
      this.allTracks = [];
      this.tracks = [];
      this.sortCol = null;
      this.sortDir = 'asc';
      this.query = '';
      this.selectedPaths.clear();
      if (pid != null) {
        this.load(pid);
        this.loadPlaylists();
      }
    });
  }

  ngOnDestroy() {
    this.viewportResize?.disconnect();
    if (this.viewportFrame != null) cancelAnimationFrame(this.viewportFrame);
    this.sub?.unsubscribe();
    this.librarySub?.unsubscribe();
    if (this.indexPoll) clearTimeout(this.indexPoll);
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  private load(pathId: number, background = false) {
    this.loading = !background;
    this.librarySub?.unsubscribe();
    this.librarySub = this.state.getOverview(pathId).subscribe({
      next: ({ tracks, indexing }) => {
        this.allTracks = tracks;
        this.applyFilterSort();
        this.loading = false;
        if (this.indexPoll) clearTimeout(this.indexPoll);
        if (indexing) this.indexPoll = setTimeout(() => this.load(pathId, true), 6000);
      },
      error: () => { this.loading = false; }
    });
  }

  onSearch() {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilterSort(), 80);
  }

  setView(mode: LibraryMode) { this.view.mode = mode; saveLibraryView(this.view); }
  setCover(size: number) { this.view.cover = size; saveLibraryView(this.view); }

  isSelected(track: MusicMetadataDto): boolean { return this.selectedPaths.has(track.path); }

  toggleSelected(track: MusicMetadataDto, event: Event) {
    event.stopPropagation();
    if (this.selectedPaths.has(track.path)) this.selectedPaths.delete(track.path);
    else this.selectedPaths.add(track.path);
  }

  toggleVisibleSelection(event: Event) {
    const checked = (event.target as HTMLInputElement).checked;
    this.tracks.forEach(track => checked ? this.selectedPaths.add(track.path) : this.selectedPaths.delete(track.path));
  }

  get selectedTracks(): MusicMetadataDto[] {
    return this.allTracks.filter(track => this.selectedPaths.has(track.path));
  }

  get visibleSelectionComplete(): boolean {
    return this.tracks.length > 0 && this.tracks.every(track => this.selectedPaths.has(track.path));
  }

  openMetadataEditor() {
    if (!this.auth.canManageNas() || !this.selectedPaths.size || this.selectedPaths.size > 100) return;
    this.bulkFields = { title: false, artist: false, album: false };
    this.bulkValues = { title: '', artist: '', album: '' };
    this.metadataError = '';
    this.metadataProgress = '';
    this.metadataEditorOpen = true;
  }

  saveBulkMetadata() {
    if (!this.auth.canManageNas() || this.metadataSaving || !this.selectedPaths.size || this.selectedPaths.size > 100) return;
    const fields = (Object.keys(this.bulkFields) as Array<keyof typeof this.bulkFields>)
      .filter(field => this.bulkFields[field]);
    if (!fields.length || fields.some(field => !this.bulkValues[field].trim()) || this.pathId == null) return;

    const tracks = this.selectedTracks;
    // Another library may be opened while the songs are being saved one by one.
    const pathId = this.pathId;
    this.metadataSaving = true;
    let saved = 0;
    let failed = 0;
    from(tracks).pipe(
      concatMap(track => this.nas.updateMetadata(
        track.nasPathId ?? pathId,
        track.path,
        this.bulkFields.title ? this.bulkValues.title.trim() : (track.title || track.name),
        this.bulkFields.artist ? this.bulkValues.artist.trim() : (track.artist || ''),
        this.bulkFields.album ? this.bulkValues.album.trim() : (track.album || '')
      ).pipe(
        tap(() => saved++),
        catchError(() => { failed++; return of(null); }),
        tap(() => this.metadataProgress = `${saved + failed}/${tracks.length}`)
      )),
      finalize(() => {
        this.metadataSaving = false;
        this.metadataEditorOpen = false;
        this.metadataProgress = '';
        this.selectedPaths.clear();
        if (this.pathId != null) this.load(this.pathId);
        if (failed) this.metadataError = `Se actualizaron ${saved} pistas; ${failed} fallaron.`;
      })
    ).subscribe();
  }

  sortBy(col: SortCol) {
    if (this.sortCol === col) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortCol = col;
      this.sortDir = 'asc';
    }
    this.applyFilterSort();
  }

  private applyFilterSort() {
    let result = this.allTracks;
    const q = this.query.trim().toLowerCase();
    if (q) {
      result = result.filter(t =>
        (t.title || t.name || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
      );
    }
    if (this.sortCol) {
      const col = this.sortCol;
      const dir = this.sortDir === 'asc' ? 1 : -1;
      result = [...result].sort((a, b) => {
        let va: string | number, vb: string | number;
        switch (col) {
          case 'title':    va = (a.title || a.name || '').toLowerCase(); vb = (b.title || b.name || '').toLowerCase(); break;
          case 'artist':   va = (a.artist || '').toLowerCase();          vb = (b.artist || '').toLowerCase();          break;
          case 'album':    va = (a.album || '').toLowerCase();           vb = (b.album || '').toLowerCase();           break;
          case 'duration': va = a.duration || 0;                         vb = b.duration || 0;                         break;
        }
        return va! < vb! ? -dir : va! > vb! ? dir : 0;
      });
    }
    this.tracks = result;
  }

  play(index: number) {
    if (this.pathId == null) return;
    this.music.setQueue(this.pathId, this.tracks, index);
  }

  playAll() {
    if (this.pathId == null || !this.tracks.length) return;
    this.music.setQueue(this.pathId, this.tracks, 0);
  }

  shuffle() {
    if (this.pathId == null || !this.tracks.length) return;
    const shuffled = [...this.tracks].sort(() => Math.random() - 0.5);
    this.music.setQueue(this.pathId, shuffled, 0);
  }

  appendTrack(t: MusicMetadataDto) {
    if (this.pathId == null) return;
    this.notices.enqueue(t, this.pathId, 'last');
  }

  loadPlaylists() {
    this.music.getPlaylists().subscribe({ next: playlists => { this.playlists = playlists || []; } });
  }

  openPlaylistPicker(t: MusicMetadataDto, event: Event) {
    event.stopPropagation();
    this.playlistPickerTrack = t;
    this.loadPlaylists(); // The song may have been added somewhere else meanwhile.
  }

  closePlaylistPicker() {
    this.playlistPickerTrack = null;
  }

  addToPlaylist(pl: any) {
    if (!this.playlistPickerTrack || this.pathId == null || this.isTrackInPlaylist(pl, this.playlistPickerTrack)) return;
    const track = this.playlistPickerTrack;
    this.closePlaylistPicker();
    this.notices.addToPlaylist(pl, track, track.nasPathId ?? this.pathId);
  }

  isTrackInPlaylist(pl: any, track: MusicMetadataDto | null = this.playlistPickerTrack): boolean {
    if (!pl || !track) return false;
    const pid = track.nasPathId ?? this.pathId;
    return (pl.tracks ?? []).some((t: any) => t.trackPath === track.path && (pid == null || t.nasPathId === pid));
  }

  /** Identifies a track by its audio fingerprint; the server writes the tags and cover it finds. */
  identify(track: MusicMetadataDto, event: Event) {
    event.stopPropagation();
    const pathId = track.nasPathId ?? this.pathId;
    if (!this.canEdit || pathId == null || this.identifyingPaths.has(track.path)) return;
    this.identifyingPaths.add(track.path);
    const name = track.title || track.name;
    this.music.fingerprintTrack(pathId, track.path).pipe(
      finalize(() => this.identifyingPaths.delete(track.path))
    ).subscribe({
      next: result => {
        if (!result.found) {
          this.notify.showToast('warning', name, result.error || this.translate.instant('NAS.FINGERPRINT_NOT_FOUND'));
          return;
        }
        if (result.title) track.title = result.title;
        if (result.artist) track.artist = result.artist;
        if (result.album) track.album = result.album;
        if (result.coverEmbedded) {
          track.hasCover = true;
          this.music.coverOverrideMap.delete(track.path);
          this.music.invalidateTrackCover(pathId, track.path);
        }
        this.state.invalidateOverview(pathId);
        const changes = [
          result.tagsUpdated && this.translate.instant('NAS.FINGERPRINT_UPDATED'),
          result.coverEmbedded && this.translate.instant('NAS.FINGERPRINT_COVER_ADDED'),
        ].filter(Boolean);
        this.notify.showToast('success', track.title || name,
          changes.join(', ') || this.translate.instant('NAS.FINGERPRINT_IDENTIFIED'));
      },
      error: err => this.notify.showToast('error', name, err?.error?.error || this.translate.instant('CHAT.ERROR'))
    });
  }

  fmt(s: number): string {
    if (!s || !Number.isFinite(s)) return '';
    return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  }

  cover(t: MusicMetadataDto): string {
    return this.music.getCoverUrlWithCache(t.nasPathId ?? this.pathId ?? 0, t.path, t.source);
  }

  isPlaying(t: MusicMetadataDto): boolean {
    return this.music.mainPlayer.state.currentTrack?.path === t.path;
  }

  trackByPath(_: number, t: MusicMetadataDto): string { return t.path; }
}
