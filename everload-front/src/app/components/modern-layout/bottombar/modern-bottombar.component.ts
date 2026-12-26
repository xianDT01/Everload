import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { MusicService, PlayerState, MusicMetadataDto, YTMUSIC_PATH_ID } from '../../../services/music.service';
import { ModernStateService } from '../modern-state.service';
import { NotificationService } from '../../../services/notification.service';
import { NasService } from '../../../services/nas.service';
import { AuthService } from '../../../services/auth.service';
import { ModernAppearanceService } from '../modern-appearance.service';
import { ModernEqualizerService } from '../equalizer/modern-equalizer.service';

@Component({
  selector: 'app-modern-bottombar',
  templateUrl: './modern-bottombar.component.html',
  styleUrls: ['./modern-bottombar.component.css']
})
export class ModernBottombarComponent implements OnInit, OnDestroy {
  state: PlayerState | null = null;
  shuffle = false;
  repeat: 'none' | 'one' | 'all' = 'none';
  showQueue = false;
  showNowPlaying = false;

  // Favorites
  isFav = false;
  private favTrackPath = '';

  // Añadir a playlist
  showPlaylistMenu = false;
  playlists: any[] = [];
  playlistMenuLoading = false;
  private addingToPlaylist = false;

  // Metadata editor (solo pistas del NAS).
  showMetadataEditor = false;
  metadataSaving = false;
  metadataError = '';
  metadataForm = { title: '', artist: '', album: '', year: '' };
  coverFile: File | null = null;
  coverPreviewUrl = '';
  coverUploading = false;

  // EQ panel
  showEq = false;
  audioTab: 'curve' | 'effects' | 'playback' = 'curve';
  readonly audioTabs = ['curve', 'effects', 'playback'] as const;
  crossfade = 0;
  channelMode: 'stereo' | 'mono' | 'left' | 'right' | 'swap' = 'stereo';
  get reduceAnimations() { return this.appearance.value.reducedMotion; }
  normalize = false;
  private volumeScrollStep = 0.05;

  // Stream quality
  readonly qualityOptions = MusicService.QUALITY_OPTIONS;
  streamQuality = localStorage.getItem('streamQuality') || 'original';

  setStreamQuality(q: string) {
    this.music.setStreamQuality(q);
    this.streamQuality = q;
  }

  readonly channelModes: ('stereo' | 'mono' | 'left' | 'right' | 'swap')[] = ['stereo', 'mono', 'left', 'right', 'swap'];

  private readonly subs: Subscription[] = [];
  private prevVolume = 1;

  constructor(
    public music: MusicService,
    public modState: ModernStateService,
    private readonly router: Router,
    private readonly notify: NotificationService,
    private readonly nas: NasService,
    private readonly auth: AuthService,
    private readonly appearance: ModernAppearanceService,
    public eq: ModernEqualizerService
  ) {}

  ngOnInit() {
    this.crossfade = this.music.crossfadeDuration;
    this.normalize = localStorage.getItem('mpl_normalize') === 'true';
    this.music.setNormalize(this.normalize);
    const step = Number.parseFloat(localStorage.getItem('mpl_vol_scroll_step') ?? '5');
    this.volumeScrollStep = (Number.isFinite(step) && step >= 1 ? step : 5) / 100;
    this.eq.apply();
    const savedCh = localStorage.getItem('mpl_channel_mode') as any;
    if (savedCh) {
      this.channelMode = savedCh;
      this.music.mainPlayer.setChannelMode(this.channelMode);
    } else {
      this.channelMode = (this.music.mainPlayer.channelMode as any) || 'stereo';
    }
    const savedVol = Number.parseFloat(localStorage.getItem('mpl_volume') ?? '1');
    if (Number.isFinite(savedVol)) {
      this.music.mainPlayer.setVolume(Math.min(1, Math.max(0, savedVol)));
      this.prevVolume = savedVol > 0 ? savedVol : 1;
    }
    this.subs.push(this.music.favoriteChanges$.subscribe(change => {
      const track = this.track;
      if (change.trackPath === track?.path && change.nasPathId === this.favPathId(track)) this.isFav = change.isFavorite;
    }));
    this.subs.push(
      this.music.mainPlayer.state$.subscribe(s => {
        this.state = s;
        const path = s?.currentTrack?.path;
        if (path && path !== this.favTrackPath) {
          this.favTrackPath = path;
          queueMicrotask(() => this.clearLoop()); // The marked part belongs to the previous song.
          this.checkFav(s.currentTrack!);
        }
      }),
      this.music.shuffle$.subscribe(v => this.shuffle = v),
      this.music.repeat$.subscribe(v => this.repeat = v),
      this.modState.showQueue$.subscribe(v => this.showQueue = v),
      this.modState.showNowPlaying$.subscribe(v => this.showNowPlaying = v),
    );
  }

  ngOnDestroy() { this.clearLoop(); this.eq.leave(); this.clearCoverPreview(); this.subs.forEach(s => s.unsubscribe()); }

  get track(): MusicMetadataDto | null { return this.state?.currentTrack ?? null; }
  get playing(): boolean { return this.state?.playing ?? false; }
  get currentTime(): number { return this.state?.currentTime ?? 0; }
  get duration(): number { return this.state?.duration ?? 0; }
  get volume(): number { return this.state?.volume ?? 1; }

  get coverUrl(): string {
    const t = this.track;
    if (!t) return '';
    return this.music.getPlaybackCoverUrl(t, this.state?.pathId);
  }

  get progress(): number {
    return this.duration > 0 ? (this.currentTime / this.duration) * 100 : 0;
  }

  fmt(s: number): string {
    if (!s || !Number.isFinite(s)) return '0:00';
    return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  }

  onSeek(e: Event) {
    const v = +(e.target as HTMLInputElement).value;
    this.music.mainPlayer.seek((v / 100) * this.duration);
  }

  onVolume(e: Event) {
    const v = +(e.target as HTMLInputElement).value / 100;
    if (v > 0) this.prevVolume = v;
    this.music.mainPlayer.setVolume(v);
    localStorage.setItem('mpl_volume', String(v));
  }

  onMuteToggle() {
    if (this.volume > 0) {
      this.prevVolume = this.volume;
      this.music.mainPlayer.setVolume(0);
      localStorage.setItem('mpl_volume', '0');
    } else {
      const restore = this.prevVolume || 1;
      this.music.mainPlayer.setVolume(restore);
      localStorage.setItem('mpl_volume', String(restore));
    }
  }

  toggle() { this.music.mainPlayer.togglePlay(); }
  prev() { this.music.playPrevMain(); }
  next() { this.music.playNextMain(); }
  toggleShuffle() { this.music.toggleShuffle(); }
  toggleRepeat() { this.music.toggleRepeat(); }

  // ── A-B repeat ───────────────────────────────────────────────────────────

  /** Second where the part to repeat starts, once marked and until its end is marked too. */
  loopFrom: number | null = null;
  get looping(): boolean { return !!this.state?.loopActive; }

  /** One button: mark A, mark B, and back to normal. */
  markLoop() {
    if (this.looping || !this.track || !this.duration) return this.clearLoop();
    if (this.loopFrom === null) { this.loopFrom = this.currentTime; return; }
    const [start, end] = [this.loopFrom, this.currentTime].sort((a, b) => a - b);
    if (end - start < 1) return; // Too close to be a part of a song: keep waiting for B.
    this.loopFrom = null;
    // The last instant is never reached before the song ends, so leave it a margin.
    this.music.mainPlayer.setLoop(start, Math.min(end, this.duration - 0.6), true);
  }

  private clearLoop() {
    this.loopFrom = null;
    if (this.looping) this.music.mainPlayer.disableLoop();
  }

  get loopLabelKey(): string {
    return this.looping ? 'MUSIC.LOOP_AB_OFF' : this.loopFrom === null ? 'MUSIC.LOOP_AB_START' : 'MUSIC.LOOP_AB_END';
  }
  percent(seconds: number): number { return this.duration > 0 ? Math.min(100, seconds / this.duration * 100) : 0; }

  // ── Favorites ────────────────────────────────────────────────────────────

  private favPathId(track: MusicMetadataDto): number {
    return track.source === 'ytmusic' ? YTMUSIC_PATH_ID : this.state?.pathId ?? track.nasPathId ?? 0;
  }

  private checkFav(track: MusicMetadataDto) {
    this.isFav = false; // Never keep the heart of the previous song.
    const pathId = this.favPathId(track);
    if (!track.path || (pathId < 0 && pathId !== YTMUSIC_PATH_ID)) return;
    this.music.checkFavorite(track.path, pathId).subscribe({
      next: (res: any) => { if (this.favTrackPath === track.path) this.isFav = !!res?.isFavorite; },
      error: () => {}
    });
  }

  toggleFav() {
    const t = this.track;
    if (!t) return;
    this.music.toggleFavorite(t.path, t.title || t.name, t.artist || '', t.album || '', this.favPathId(t))
      .subscribe({ error: () => {} }); // favoriteChanges$ paints the heart.
  }

  // ── Añadir a playlist ──────────────────────────────────────────────────────

  togglePlaylistMenu() {
    this.showPlaylistMenu = !this.showPlaylistMenu;
    // Recarga siempre al abrir para que el indicador "ya añadida" sea fiable.
    if (this.showPlaylistMenu) {
      this.playlistMenuLoading = !this.playlists.length;
      this.music.getPlaylists().subscribe({
        next: (p) => { this.playlists = p || []; this.playlistMenuLoading = false; },
        error: () => { this.playlistMenuLoading = false; }
      });
    }
  }

  closePlaylistMenu() { this.showPlaylistMenu = false; }

  /** True si la canción que suena ya está en esa playlist. */
  trackInPlaylist(pl: any): boolean {
    const t = this.track;
    return !!t && (pl?.tracks ?? []).some((x: any) => x.trackPath === t.path);
  }

  addCurrentToPlaylist(pl: any) {
    const t = this.track;
    if (!t || this.addingToPlaylist) return;

    // Ya está: avísale en vez de añadir en silencio (el backend no duplica).
    if (this.trackInPlaylist(pl)) {
      this.notify.showToast('info', 'Ya en la lista', `"${t.title || t.name}" ya está en ${pl.name}`);
      return;
    }

    this.addingToPlaylist = true;
    const pathId = this.state?.pathId ?? t.nasPathId ?? 0;
    this.music.addTrackToPlaylist(pl.id, t, pathId).subscribe({
      next: () => {
        this.addingToPlaylist = false;
        // Marca localmente para que el indicador se actualice al instante.
        pl.tracks = [...(pl.tracks || []), { trackPath: t.path }];
        this.showPlaylistMenu = false;
        this.notify.showToast('success', 'Añadida', `"${t.title || t.name}" → ${pl.name}`);
      },
      error: (err) => {
        this.addingToPlaylist = false;
        this.notify.showToast('error', 'Error', err?.error?.error || 'No se pudo añadir a la playlist');
      }
    });
  }

  openCurrentArtist() {
    const artist = (this.track?.artist || '').trim();
    if (!artist) return;
    this.modState.selectArtist(artist);
    this.router.navigate(['/modern/artists']);
  }
  get sourceLabelKey(): string {
    switch (this.track?.source) {
      case 'ytmusic': return 'MUSIC.SOURCE_YTMUSIC';
      case 'youtube': return 'MUSIC.SOURCE_YOUTUBE';
      case 'local': return 'MUSIC.SOURCE_LOCAL';
      default: return 'MUSIC.SOURCE_NAS';
    }
  }

  get isNasTrack(): boolean {
    const source = this.track?.source;
    const pathId = this.track?.nasPathId ?? this.state?.pathId ?? 0;
    return !!this.track && pathId > 0 && (!source || source === 'nas');
  }

  get canEditMetadata(): boolean {
    return this.auth.canManageNas() && this.isNasTrack;
  }

  /** Song of the open editor: another one may start playing before the person saves. */
  private editing: { track: MusicMetadataDto; pathId: number } | null = null;

  /** What the editor changes, or null when the person may not change it. */
  get editTarget(): { track: MusicMetadataDto; pathId: number } | null {
    if (this.editing) return this.auth.canManageNas() ? this.editing : null;
    const track = this.track;
    return track && this.canEditMetadata ? { track, pathId: track.nasPathId ?? this.state?.pathId ?? 0 } : null;
  }

  get editCoverUrl(): string {
    const target = this.editTarget;
    return target ? this.music.getPlaybackCoverUrl(target.track, target.pathId) : '';
  }

  openMetadataEditor() {
    this.editing = null;
    const target = this.editTarget;
    if (!target) return;
    this.editing = target;
    const t = target.track;
    this.clearCoverPreview();
    this.metadataForm = {
      title: t.title || t.name || '',
      artist: t.artist || '',
      album: t.album || '',
      year: (t as any).year || ''
    };
    this.metadataError = '';
    this.showMetadataEditor = true;
  }

  closeMetadataEditor() {
    if (!this.metadataSaving && !this.coverUploading) {
      this.showMetadataEditor = false;
      this.editing = null;
      this.clearCoverPreview();
    }
  }

  onCoverFileSelected(event: Event) {
    if (!this.editTarget) return;
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      this.clearCoverPreview();
      this.metadataError = 'WINDOWS.MANAGER_COVER_INVALID';
      input.value = '';
      return;
    }
    this.clearCoverPreview();
    this.coverFile = file;
    this.coverPreviewUrl = URL.createObjectURL(file);
    input.value = '';
    this.metadataError = '';
  }

  uploadTrackCover() {
    const target = this.editTarget;
    if (!target || !this.coverFile || this.coverUploading) return;
    const { track: t, pathId } = target;
    this.coverUploading = true;
    this.metadataError = '';
    this.nas.uploadTrackCover(pathId, t.path, this.coverFile).subscribe({
      next: () => {
        t.hasCover = true;
        this.music.coverOverrideMap.delete(t.path);
        this.music.invalidateTrackCover(pathId, t.path);
        this.coverUploading = false;
        this.clearCoverPreview();
        this.notify.showToast('success', 'Carátula actualizada', 'La portada se ha guardado en el archivo de música.');
      },
      error: (err) => {
        this.coverUploading = false;
        this.metadataError = err?.error?.error || 'WINDOWS.MANAGER_COVER_ERROR';
      }
    });
  }

  private clearCoverPreview() {
    if (this.coverPreviewUrl) URL.revokeObjectURL(this.coverPreviewUrl);
    this.coverPreviewUrl = '';
    this.coverFile = null;
  }

  setMetadataField(field: 'title' | 'artist' | 'album' | 'year', value: string) {
    this.metadataForm = { ...this.metadataForm, [field]: value };
  }

  saveMetadata() {
    const target = this.editTarget;
    if (!target || this.metadataSaving || this.coverUploading) return;
    const { track: t, pathId } = target;

    this.metadataSaving = true;
    this.metadataError = '';
    this.nas.updateMetadata(pathId, t.path, this.metadataForm.title.trim(), this.metadataForm.artist.trim(), this.metadataForm.album.trim(), this.metadataForm.year.trim())
      .subscribe({
        next: () => {
          t.title = this.metadataForm.title.trim() || t.name;
          t.artist = this.metadataForm.artist.trim();
          t.album = this.metadataForm.album.trim();
          (t as any).year = this.metadataForm.year.trim();
          this.modState.invalidateOverview(pathId);
          this.metadataSaving = false;
          this.showMetadataEditor = false;
          this.editing = null;
          this.notify.showToast('success', 'Metadatos actualizados', 'Los cambios ya se han guardado en el NAS.');
        },
        error: (err) => {
          this.metadataSaving = false;
          this.metadataError = err?.error?.error || 'No se pudieron actualizar los metadatos.';
        }
      });
  }

  // ── EQ ───────────────────────────────────────────────────────────────────

  toggleEq() { this.showEq = !this.showEq; }

  onVolumeWheel(e: WheelEvent) {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const newVol = Math.min(1, Math.max(0, this.volume + dir * this.volumeScrollStep));
    if (newVol > 0) this.prevVolume = newVol;
    this.music.mainPlayer.setVolume(newVol);
    localStorage.setItem('mpl_volume', String(newVol));
  }

  onCrossfade(e: Event) {
    const v = +(e.target as HTMLInputElement).value;
    this.crossfade = v;
    this.music.crossfadeDuration = v;
    localStorage.setItem('mpl_crossfade_seconds', String(v));
  }

  onChannelMode(mode: 'stereo' | 'mono' | 'left' | 'right' | 'swap') {
    this.channelMode = mode;
    this.music.mainPlayer.setChannelMode(mode);
    localStorage.setItem('mpl_channel_mode', mode);
  }

  channelModeLabelKey(mode: 'stereo' | 'mono' | 'left' | 'right' | 'swap'): string {
    return `MUSIC.MODERN_CHANNEL_${mode.toUpperCase()}`;
  }

  toggleReduceAnimations() {
    this.appearance.update({ reducedMotion: !this.reduceAnimations });
  }

  toggleNormalize() {
    this.normalize = !this.normalize;
    localStorage.setItem('mpl_normalize', String(this.normalize));
    this.music.setNormalize(this.normalize);
  }


  // ── Queue / Fullscreen ────────────────────────────────────────────────────

  openFullscreen() { this.modState.toggleFullscreen(); }
  toggleQueuePanel() { this.modState.toggleQueue(); }
}
