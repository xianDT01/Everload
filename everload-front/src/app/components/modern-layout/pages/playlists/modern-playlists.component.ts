import { Component, ElementRef, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { Router, NavigationEnd, ActivatedRoute } from '@angular/router';
import { smartShuffle } from '../../../../services/smart-shuffle';
import { TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { MusicService, MusicMetadataDto } from '../../../../services/music.service';
import { ModernNoticesService } from '../../notices/modern-notices.service';
import { ModernStateService } from '../../modern-state.service';
import { AuthService } from '../../../../services/auth.service';
import { AutoMixService, mixListOf } from '../../../../services/auto-mix.service';
import { autoPlaylistView, playlistQueue } from './playlist-queue';

const UNDO_MS = 8000;

@Component({
  selector: 'app-modern-playlists',
  templateUrl: './modern-playlists.component.html',
  styleUrls: ['./modern-playlists.component.css']
})
export class ModernPlaylistsComponent implements OnInit, OnDestroy {
  private shownAtTop?: unknown;
  /** Opens a playlist at the top. Angular also calls this when songs come or go: then the page must not move. */
  @ViewChild('detailStart') set detailStart(element: ElementRef<HTMLElement> | undefined) {
    const shown = element && this.selectedPlaylist?.id;
    if (element && shown === this.shownAtTop) return;
    this.shownAtTop = shown;
    const scroller = element?.nativeElement.closest<HTMLElement>('.ml-main');
    if (scroller) scroller.scrollTop = 0;
  }
  playlists: any[] = [];
  publicPlaylists: any[] = [];
  sharedPlaylists: any[] = [];
  loading = false;
  loadingPublic = false;
  loadingShared = false;
  /** Playlist taken away that can still come back; it is deleted for good when the notice goes. */
  deleted: any = null;
  private readonly times = new WeakMap<object, string>();
  newName = '';
  creating = false;
  importUrl = '';
  importName = '';
  importing = false;
  actionBusy = false;
  actionError = '';
  importResult: { count: number; skipped: number; spotify: boolean } | null = null;
  shareLink = '';
  /** New name of the open playlist while it is being written. */
  renaming: string | null = null;
  linkCopied = false;
  private linkSub?: Subscription;
  private tempoSub?: Subscription;
  private removedSub?: Subscription;
  private changedSub?: Subscription;
  private actionSub?: Subscription;
  private importSub?: Subscription;

  tab: 'mine' | 'auto' | 'community' | 'shared' = 'mine';
  /** Lists that make themselves; they have no owner and cannot be edited. */
  autoPlaylists: any[] = [];
  loadingAuto = false;
  saving = false;
  view: 'list' | 'detail' = 'list';
  selectedPlaylist: any = null;

  searchQuery = '';
  searchResults: MusicMetadataDto[] = [];
  searching = false;
  private searchDebounce: any;
  private searchSub?: Subscription;

  // Share dialog
  showShareDialog = false;
  shareUsername = '';
  sharingBusy = false;
  shareError = '';
  userSuggestions: string[] = [];
  private userSearchDebounce: any;
  private userSearchSub?: Subscription;
  private routerSub?: Subscription;

  constructor(public music: MusicService, public state: ModernStateService, private readonly auth: AuthService, private readonly router: Router, private readonly route: ActivatedRoute,
    private readonly translate: TranslateService, private readonly notices: ModernNoticesService, public readonly mix: AutoMixService) {}

  ngOnInit() {
    this.load();
    // Songs can also be deleted from the queue.
    this.removedSub = this.music.playlistTrackRemoved$.subscribe(id => this.forgetTrack(id));
    // Pages stay alive in the background, and this one refreshes when it comes back.
    this.changedSub = this.notices.playlistChanged$.subscribe(() => { if (this.router.url.includes('/playlists')) this.reloadCurrentTab(); });
    this.linkSub = this.route.queryParamMap.subscribe(params => {
      const auto = params.get('auto');
      if (auto) { this.showTab('auto', auto); return; }
      const id = Number(params.get('playlist') || sessionStorage.getItem('everload_playlist_link'));
      sessionStorage.removeItem('everload_playlist_link');
      if (!Number.isSafeInteger(id) || id <= 0) return;
      this.actionSub?.unsubscribe();
      this.actionSub = this.music.getPlaylist(id).subscribe({
        next: playlist => this.openPlaylist(playlist),
        error: () => { this.actionError = 'PLAYLISTS.UNAVAILABLE'; }
      });
    });
    // El layout moderno mantiene esta página viva entre pestañas (RouteReuseStrategy),
    // así que ngOnInit solo corre una vez. Recargamos al volver a entrar para que las
    // playlists no queden vacías/obsoletas si la primera carga falló o llegó vacía.
    this.routerSub = this.router.events
      .pipe(filter(e => e instanceof NavigationEnd))
      .subscribe(() => {
        if (this.router.url.includes('/playlists')) this.refreshActive();
      });
  }

  ngOnDestroy() {
    this.finishDelete();
    this.linkSub?.unsubscribe();
    this.tempoSub?.unsubscribe();
    this.removedSub?.unsubscribe();
    this.changedSub?.unsubscribe();
    this.actionSub?.unsubscribe();
    this.importSub?.unsubscribe();
    this.cancelTrackSearch();
    this.userSearchSub?.unsubscribe();
    this.routerSub?.unsubscribe();
    clearTimeout(this.userSearchDebounce);
  }

  /** Recarga los datos de la pestaña activa (al re-entrar en la vista). */
  private refreshActive() {
    this.load();
    if (this.tab === 'community') this.loadPublic();
    if (this.tab === 'shared') this.loadShared();
    if (this.tab === 'auto') this.loadAuto();
  }

  load() {
    this.loading = true;
    this.music.getPlaylists().subscribe({
      next: p => {
        this.playlists = p.filter((pl: any) => pl.id !== this.deleted?.id);
        this.loading = false;
        if (this.selectedPlaylist) {
          const all = [...this.playlists, ...this.sharedPlaylists, ...this.publicPlaylists];
          const updated = all.find((pl: any) => pl.id === this.selectedPlaylist.id);
          if (updated) this.selectedPlaylist = updated;
        }
      },
      error: () => { this.loading = false; }
    });
  }

  loadPublic() {
    this.loadingPublic = true;
    this.music.getPublicPlaylists().subscribe({
      next: p => { this.publicPlaylists = p; this.loadingPublic = false; },
      error: () => { this.loadingPublic = false; }
    });
  }

  loadAuto(open?: string) {
    this.loadingAuto = !this.autoPlaylists.length;
    this.music.getAutoPlaylists().subscribe({
      next: lists => {
        this.loadingAuto = false;
        this.autoPlaylists = lists.map(list => autoPlaylistView(list, this.translate));
        const wanted = open && this.autoPlaylists.find(list => list.id === open);
        if (wanted) this.openPlaylist(wanted);
      },
      error: () => { this.loadingAuto = false; }
    });
  }

  /** Keeps today's version among the person's own playlists. */
  saveAuto() {
    const list = this.selectedPlaylist;
    if (!list?.auto || list.saved || this.saving) return;
    this.saving = true;
    this.actionError = '';
    this.music.savePlaylist(list.name, list.tracks).subscribe({
      next: () => { this.saving = false; list.saved = true; this.load(); },
      error: () => { this.saving = false; this.actionError = 'PLAYLISTS.ACTION_ERROR'; }
    });
  }

  loadShared() {
    this.loadingShared = true;
    this.music.getSharedPlaylists().subscribe({
      next: p => { this.sharedPlaylists = p; this.loadingShared = false; },
      error: () => { this.loadingShared = false; }
    });
  }

  switchTab(t: 'mine' | 'auto' | 'community' | 'shared') {
    // Otherwise the same link would do nothing the next time.
    if (this.tab === 'auto') this.clearLink();
    this.showTab(t);
  }

  private showTab(t: 'mine' | 'auto' | 'community' | 'shared', open?: string) {
    this.tab = t;
    this.view = 'list';
    this.selectedPlaylist = null;
    if (t === 'community' && !this.publicPlaylists.length) this.loadPublic();
    if (t === 'shared' && !this.sharedPlaylists.length) this.loadShared();
    if (t === 'auto') this.loadAuto(open);
  }

  create() {
    if (!this.newName.trim()) return;
    this.creating = true;
    this.music.createPlaylist(this.newName.trim()).subscribe({
      next: () => { this.newName = ''; this.creating = false; this.load(); },
      error: () => { this.creating = false; }
    });
  }

  delete(id: number) {
    this.finishDelete();
    this.deleted = this.playlists.find(pl => pl.id === id) ?? null;
    if (!this.deleted) return;
    this.playlists = this.playlists.filter(pl => pl.id !== id);
    this.notices.show({ kind: 'removed', title: 'PLAYLISTS.DELETED', params: { name: this.deleted.name }, undo: () => this.undoDelete(),
      done: () => { if (this.deleted?.id === id) this.finishDelete(); } }, UNDO_MS);
  }

  undoDelete() {
    this.deleted = null;
    this.load();
  }

  private finishDelete() {
    const list = this.deleted;
    if (!list) return;
    // Another list may have been deleted before the answer.
    const forget = () => { if (this.deleted === list) this.deleted = null; };
    this.music.deletePlaylist(list.id).subscribe({ next: forget, error: () => { this.actionError = 'PLAYLISTS.ACTION_ERROR'; forget(); this.load(); } });
  }

  /** "5 h 33 min", or nothing when the songs do not say how long they are. */
  totalTime(pl: any): string {
    if (!pl.tracks?.length) return '';
    let time = this.times.get(pl.tracks);
    if (time === undefined) {
      const minutes = Math.round(pl.tracks.reduce((sum: number, track: any) => sum + (track.durationSeconds || 0), 0) / 60);
      const hours = Math.floor(minutes / 60);
      time = (hours ? `${hours} h ` : '') + (minutes % 60 ? `${minutes % 60} min` : '');
      this.times.set(pl.tracks, time.trim());
    }
    return time.trim();
  }

  openPlaylist(pl: any) {
    this.cancelTrackSearch();
    this.shareLink = '';
    this.linkCopied = false;
    this.selectedPlaylist = pl;
    this.renaming = null;
    this.showTempos();
    this.view = 'detail';
    this.searchQuery = '';
    this.searchResults = [];
  }

  toggleMix() {
    this.mix.toggle(this.selectedPlaylist.id);
    this.showTempos();
  }

  private showTempos() {
    this.tempoSub?.unsubscribe();
    if (this.mix.isOn(this.selectedPlaylist?.id)) this.tempoSub = this.mix.listen(this.selectedPlaylist.tracks ?? []);
  }

  back() {
    this.tempoSub?.unsubscribe();
    this.cancelTrackSearch();
    this.view = 'list';
    this.selectedPlaylist = null;
    this.clearLink();
  }

  private clearLink() {
    this.router.navigate([], { relativeTo: this.route, queryParams: { playlist: null, auto: null }, queryParamsHandling: 'merge' });
  }

  importPlaylist() {
    if (this.importing || !this.importUrl.trim() || !this.importName.trim()) return;
    this.importing = true;
    this.actionError = '';
    this.importResult = null;
    this.importSub = this.music.importPlaylist(this.importUrl.trim(), this.importName.trim()).subscribe({
      next: result => {
        this.importing = false;
        this.importResult = { count: result.playlist.tracks.length, skipped: result.skipped, spotify: result.spotifySource };
        this.importUrl = '';
        this.importName = '';
        this.playlists = [result.playlist, ...this.playlists];
        this.openPlaylist(result.playlist);
      },
      error: () => { this.importing = false; this.actionError = 'PLAYLISTS.IMPORT_ERROR'; }
    });
  }

  @ViewChild('nameInput') set nameInput(input: ElementRef<HTMLInputElement> | undefined) { input?.nativeElement.focus(); input?.nativeElement.select(); }

  rename() {
    const list = this.selectedPlaylist;
    const name = this.renaming?.trim();
    if (!list || !name || this.actionBusy) return;
    if (name === list.name) { this.renaming = null; return; }
    this.actionBusy = true;
    this.actionError = '';
    this.actionSub = this.music.renamePlaylist(list.id, name).subscribe({
      next: () => {
        this.actionBusy = false;
        this.renaming = null;
        for (const pl of [list, ...this.playlists]) if (pl.id === list.id) pl.name = name;
      },
      error: () => { this.actionBusy = false; this.actionError = 'PLAYLISTS.ACTION_ERROR'; }
    });
  }

  duplicate() {
    if (!this.selectedPlaylist || this.actionBusy) return;
    this.actionBusy = true;
    this.actionError = '';
    this.actionSub = this.music.duplicatePlaylist(this.selectedPlaylist.id).subscribe({
      next: playlist => {
        this.actionBusy = false;
        this.playlists = [playlist, ...this.playlists];
        this.tab = 'mine';
        this.openPlaylist(playlist);
      },
      error: () => { this.actionBusy = false; this.actionError = 'PLAYLISTS.ACTION_ERROR'; }
    });
  }

  async copyLink() {
    if (!this.selectedPlaylist) return;
    const tree = this.router.createUrlTree(['/modern/playlists'], { queryParams: { playlist: this.selectedPlaylist.id } });
    this.shareLink = new URL(this.router.serializeUrl(tree), location.origin).href;
    try {
      await navigator.clipboard.writeText(this.shareLink);
      this.linkCopied = true;
    } catch { this.linkCopied = false; }
  }

  playSmart() {
    if (!this.selectedPlaylist?.tracks?.length) return;
    if (this.music.shuffle) this.music.toggleShuffle();
    this.playFromPlaylist({ ...this.selectedPlaylist, tracks: smartShuffle(this.selectedPlaylist.tracks) }, 0);
  }

  isOwned(pl: any): boolean {
    return pl != null && this.playlists.some(p => p.id === pl.id);
  }

  get currentUsername(): string | null {
    return this.auth.getCurrentUser()?.username ?? null;
  }

  isCollaborator(pl: any): boolean {
    return pl != null && (pl.collaboratorUsernames ?? []).includes(this.currentUsername);
  }

  canEditTracks(pl: any): boolean {
    return this.isOwned(pl) || this.isCollaborator(pl);
  }

  toggleVisibility(pl: any, event: Event) {
    event.stopPropagation();
    this.music.setPlaylistVisibility(pl.id, !pl.isPublic).subscribe(() => {
      this.load();
      if (this.publicPlaylists.length) this.loadPublic();
    });
  }

  // ── Colaboradores ─────────────────────────────────────────────────────────

  openShareDialog() {
    this.shareUsername = '';
    this.shareError = '';
    this.userSuggestions = [];
    this.showShareDialog = true;
  }

  closeShareDialog() {
    this.showShareDialog = false;
    this.userSuggestions = [];
  }

  onShareUsernameInput() {
    clearTimeout(this.userSearchDebounce);
    const q = this.shareUsername.trim();
    if (!q) { this.userSuggestions = []; return; }
    this.userSearchDebounce = setTimeout(() => {
      this.userSearchSub?.unsubscribe();
      this.userSearchSub = this.music.searchUsers(q).subscribe({
        next: users => {
          const existing = this.selectedPlaylist?.collaboratorUsernames ?? [];
          this.userSuggestions = users.filter(u => !existing.includes(u));
        },
        error: () => { this.userSuggestions = []; }
      });
    }, 250);
  }

  selectUserSuggestion(username: string) {
    this.shareUsername = username;
    this.userSuggestions = [];
  }

  addCollaborator() {
    if (!this.selectedPlaylist || !this.shareUsername.trim()) return;
    this.sharingBusy = true;
    this.shareError = '';
    this.userSuggestions = [];
    this.music.addPlaylistCollaborator(this.selectedPlaylist.id, this.shareUsername.trim()).subscribe({
      next: (usernames: string[]) => {
        this.selectedPlaylist.collaboratorUsernames = usernames;
        this.shareUsername = '';
        this.sharingBusy = false;
      },
      error: (err) => {
        this.shareError = err?.error?.error || 'No se pudo añadir al colaborador';
        this.sharingBusy = false;
      }
    });
  }

  removeCollaborator(username: string) {
    if (!this.selectedPlaylist) return;
    this.music.removePlaylistCollaborator(this.selectedPlaylist.id, username).subscribe(() => {
      this.selectedPlaylist.collaboratorUsernames = (this.selectedPlaylist.collaboratorUsernames ?? [])
        .filter((u: string) => u !== username);
    });
  }

  leavePlaylist(pl: any, event: Event) {
    event.stopPropagation();
    if (!confirm('¿Abandonar esta playlist colaborativa?')) return;
    this.music.leavePlaylist(pl.id).subscribe(() => {
      this.sharedPlaylists = this.sharedPlaylists.filter(p => p.id !== pl.id);
      if (this.selectedPlaylist?.id === pl.id) this.back();
    });
  }

  play(pl: any) {
    this.playFromPlaylist(pl, 0);
  }

  /** Reproduce la playlist abierta empezando por la pista [index] (al pulsar una canción). */
  playFrom(index: number) {
    if (this.selectedPlaylist?.tracks?.[index]?.available === false) return;
    this.playFromPlaylist(this.selectedPlaylist, index);
  }

  private playFromPlaylist(pl: any, index: number) {
    const queue = playlistQueue(pl, index, this.state.pathId, this.canEditTracks(pl));
    if (queue) this.music.setQueue(queue.pathId, queue.tracks, queue.index);
  }

  /** The song that sounds is mixed with this one; once chosen, it lets it be heard without waiting. */
  mixWith(index: number, event: Event) {
    event.stopPropagation();
    const track = this.selectedPlaylist.tracks[index];
    if (this.mix.choice(track.nasPathId, track.trackPath) === 'next') { this.mix.hear(); return; }
    const queue = playlistQueue(this.selectedPlaylist, index, this.state.pathId, this.canEditTracks(this.selectedPlaylist));
    if (queue) this.mix.mixWith(queue.tracks[queue.index], queue.pathId);
  }

  /** What the button to mix a song of the open playlist does. */
  mixChoice(track: any): 'pick' | 'next' | null {
    if ((track.source || 'nas') !== 'nas' || track.available === false || mixListOf(this.music.mainPlayer.state.currentTrack) !== String(this.selectedPlaylist.id)) return null;
    return this.mix.choice(track.nasPathId, track.trackPath);
  }

  /** YouTube songs sound inside its own player, so they cannot overlap. */
  canMix(pl: any): boolean { return (pl?.tracks?.filter((t: any) => (t.source || 'nas') === 'nas').length ?? 0) > 1; }

  removeTrack(trackId: number) {
    const list = this.selectedPlaylist;
    const track = list?.tracks?.find((t: any) => t.id === trackId);
    if (!track) return;
    const order = list.tracks.map((t: any) => t.id);
    // Taken off at once: reloading after each one could bring back songs removed meanwhile.
    this.forgetTrack(trackId);
    this.notices.removeFromPlaylist(list, track, order);
  }

  private forgetTrack(trackId: number) {
    for (const pl of [this.selectedPlaylist, ...this.playlists, ...this.sharedPlaylists]) {
      if (pl?.tracks?.some((t: any) => t.id === trackId)) pl.tracks = pl.tracks.filter((t: any) => t.id !== trackId);
    }
  }

  /** Reloads whichever playlist list is backing the current tab and refreshes the open detail view. */
  private reloadCurrentTab() {
    if (this.tab === 'shared') {
      this.music.getSharedPlaylists().subscribe(p => {
        this.sharedPlaylists = p;
        if (this.selectedPlaylist) {
          const updated = p.find((pl: any) => pl.id === this.selectedPlaylist.id);
          if (updated) this.selectedPlaylist = updated;
        }
      });
    } else {
      this.load();
    }
  }

  private cancelTrackSearch() {
    clearTimeout(this.searchDebounce);
    this.searchSub?.unsubscribe();
    this.searching = false;
  }

  onSearchInput() {
    this.cancelTrackSearch();
    this.searchResults = [];
    if (!this.searchQuery.trim()) return;
    this.searching = true;
    this.searchDebounce = setTimeout(() => this.doSearch(), 250);
  }

  doSearch() {
    const pid = this.state.pathId;
    const query = this.searchQuery.trim();
    this.searchSub?.unsubscribe();
    if (!query || pid == null) { this.searching = false; this.searchResults = []; return; }
    this.searching = true;
    this.searchSub = this.music.search(pid, undefined, query, 50).subscribe({
      next: r => { this.searchResults = r; this.searching = false; },
      error: () => { this.searchResults = []; this.searching = false; }
    });
  }

  addTrack(track: MusicMetadataDto) {
    const pid = this.state.pathId;
    if (!this.selectedPlaylist || pid == null) return;
    this.notices.addToPlaylist(this.selectedPlaylist, track, track.nasPathId ?? pid, false);
  }

  trackCoverUrl(t: any): string {
    return this.music.getCoverUrlWithCache(t.nasPathId ?? this.state.pathId ?? 0, t.trackPath, t.source || 'nas');
  }

  searchCoverUrl(t: MusicMetadataDto): string {
    return this.music.getCoverUrlWithCache(t.nasPathId ?? this.state.pathId ?? 0, t.path, t.source);
  }

  isInPlaylist(track: MusicMetadataDto): boolean {
    return (this.selectedPlaylist?.tracks ?? []).some((t: any) => t.trackPath === track.path);
  }

  fmtDur(s: number): string {
    if (!s || !Number.isFinite(s)) return '';
    return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
  }
}
