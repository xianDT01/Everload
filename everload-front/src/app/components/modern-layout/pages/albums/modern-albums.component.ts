import { Component, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicService, MusicMetadataDto } from '../../../../services/music.service';
import { ModernStateService } from '../../modern-state.service';
import { NasService } from '../../../../services/nas.service';
import { AuthService } from '../../../../services/auth.service';
import { NotificationService } from '../../../../services/notification.service';
import { ModernNoticesService } from '../../notices/modern-notices.service';
import { TranslateService } from '@ngx-translate/core';

export interface AlbumGroup {
  album: string;
  artist: string;
  tracks: MusicMetadataDto[];
  cover: MusicMetadataDto;
  pathId: number;
  variousArtists?: boolean;
}

/** Fewer different songs than this is a loose download that only remembers the name of its album. */
const MIN_ALBUM_TRACKS = 3;

@Component({
  selector: 'app-modern-albums',
  templateUrl: './modern-albums.component.html',
  styleUrls: ['./modern-albums.component.css']
})
export class ModernAlbumsComponent implements OnInit, OnDestroy {
  albums: AlbumGroup[] = [];
  completeAlbums: AlbumGroup[] = [];
  showIncomplete = false;
  selected: AlbumGroup | null = null;
  playlists: any[] = [];
  playlistPickerTrack: MusicMetadataDto | null = null;
  loading = false;
  coverUploading = false;
  pathId: number | null = null;
  private sub!: Subscription;

  constructor(public music: MusicService, private readonly state: ModernStateService,
    private readonly nas: NasService, private readonly auth: AuthService,
    private readonly notify: NotificationService, private readonly translate: TranslateService,
    private readonly notices: ModernNoticesService) {}

  ngOnInit() {
    this.sub = this.state.pathId$.subscribe(pid => {
      this.pathId = pid;
      this.selected = null;
      this.showIncomplete = false;
      if (pid != null) {
        this.load(pid);
        this.loadPlaylists();
      }
    });
  }

  ngOnDestroy() { this.sub?.unsubscribe(); }

  private load(pathId: number) {
    this.loading = true;
    this.state.getOverview(pathId).subscribe({
      next: ({ tracks }) => {
        const map = new Map<string, AlbumGroup>();
        tracks.forEach(t => {
          const key = (t.album || '').trim();
          if (!key) return;
          if (!map.has(key)) {
            map.set(key, { album: t.album, artist: t.artist, tracks: [t], cover: t, pathId });
          } else {
            const g = map.get(key)!;
            g.tracks.push(t);
            if (!g.cover.hasCover && t.hasCover) g.cover = t;
          }
        });
        this.albums = Array.from(map.values()).sort((a, b) => a.album.localeCompare(b.album));
        this.albums.forEach(g => { g.variousArtists = this.hasVariousArtists(g); });
        this.completeAlbums = this.albums.filter(g => this.isComplete(g));
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }

  /** With nothing but loose songs, they are shown rather than an empty page. */
  get visibleAlbums(): AlbumGroup[] {
    return this.showIncomplete || !this.completeAlbums.length ? this.albums : this.completeAlbums;
  }

  get incompleteCount(): number {
    return this.completeAlbums.length ? this.albums.length - this.completeAlbums.length : 0;
  }

  /** Copies of the same song count once. */
  private isComplete(g: AlbumGroup): boolean {
    return new Set(g.tracks.map(t => (t.title || t.name).trim().toLowerCase())).size >= MIN_ALBUM_TRACKS;
  }

  /** True for compilations: no artist sings at least half of the songs. Guests do not count. */
  private hasVariousArtists(g: AlbumGroup): boolean {
    const songs = new Map<string, number>();
    g.tracks.forEach(t => {
      const main = (t.artist || '').split(/,|;|&|\bfeat\b|\bft\b/i)[0].trim().toLowerCase();
      songs.set(main, (songs.get(main) ?? 0) + 1);
    });
    return songs.size > 1 && Math.max(...songs.values()) < g.tracks.length / 2;
  }

  openDetail(g: AlbumGroup) {
    this.selected = g;
  }

  back() {
    this.selected = null;
  }

  play(g: AlbumGroup) {
    this.music.setQueue(g.pathId, g.tracks, 0);
  }

  playFrom(index: number) {
    if (!this.selected) return;
    this.music.setQueue(this.selected.pathId, this.selected.tracks, index);
  }

  appendTrack(t: MusicMetadataDto) {
    if (!this.selected) return;
    this.notices.enqueue(t, this.selected.pathId, 'last');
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
    if (!this.selected || !this.playlistPickerTrack || this.isTrackInPlaylist(pl, this.playlistPickerTrack)) return;
    const track = this.playlistPickerTrack;
    this.closePlaylistPicker();
    this.notices.addToPlaylist(pl, track, track.nasPathId ?? this.selected.pathId);
  }

  isTrackInPlaylist(pl: any, track: MusicMetadataDto | null = this.playlistPickerTrack): boolean {
    if (!this.selected || !pl || !track) return false;
    const pid = track.nasPathId ?? this.selected.pathId;
    return (pl.tracks ?? []).some((t: any) => t.trackPath === track.path && t.nasPathId === pid);
  }

  cover(g: AlbumGroup): string {
    const track = this.music.hasCoverToShow(g.cover) ? g.cover
      : g.tracks.find(t => this.music.hasCoverToShow(t)) ?? g.cover;
    return this.music.getCoverUrlWithCache(track.nasPathId ?? g.pathId, track.path, track.source);
  }

  /** Folder holding every track of the album; null when they are spread out or loose in the NAS root. */
  albumFolder(g: AlbumGroup): string | null {
    const folders = new Set(g.tracks.map(t =>
      `${t.nasPathId ?? g.pathId}|${t.path.replace(/\\/g, '/').split('/').slice(0, -1).join('/')}`));
    if (folders.size !== 1) return null;
    const [key] = folders;
    return key.slice(key.indexOf('|') + 1) || null;
  }

  canChangeCover(g: AlbumGroup): boolean {
    return this.auth.canManageNas() && !!this.albumFolder(g);
  }

  changeFolderCover(g: AlbumGroup, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const folder = this.albumFolder(g);
    if (!file || !folder || !this.canChangeCover(g) || this.coverUploading) return;
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      this.notify.showToast('error', g.album, this.translate.instant('WINDOWS.MANAGER_COVER_INVALID'));
      return;
    }
    const pathId = g.tracks[0].nasPathId ?? g.pathId;
    this.coverUploading = true;
    this.nas.uploadFolderCover(pathId, folder, file).subscribe({
      next: () => {
        this.coverUploading = false;
        g.tracks.forEach(t => this.music.invalidateTrackCover(pathId, t.path));
        this.notify.showToast('success', g.album, this.translate.instant('MUSIC.FOLDER_COVER_UPDATED'));
      },
      error: err => {
        this.coverUploading = false;
        this.notify.showToast('error', g.album, err?.error?.error || this.translate.instant('NAS.ERROR_UPLOAD'));
      }
    });
  }

  trackCover(t: MusicMetadataDto): string {
    if (!this.selected) return '';
    return this.music.getCoverUrlWithCache(t.nasPathId ?? this.selected.pathId, t.path, t.source);
  }

  fmt(seconds: number | undefined): string {
    const s = Number(seconds || 0);
    if (!s || !Number.isFinite(s)) return '';
    return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  }

  trackByPath(_: number, t: MusicMetadataDto): string { return t.path; }

  trackByAlbum(_: number, album: AlbumGroup): string {
    return `${album.pathId}:${album.album}:${album.artist}`;
  }
}
