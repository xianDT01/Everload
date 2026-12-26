import { Component, HostListener, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicService } from '../../services/music.service';
import { ModernStateService } from './modern-state.service';
import { RoomsService } from '../../services/rooms.service';
import { ModernAppearanceService } from './modern-appearance.service';

export { THEMES } from './modern-themes';

@Component({
  selector: 'app-modern-layout',
  templateUrl: './modern-layout.component.html',
  styleUrls: ['./modern-layout.component.css', './modern-motion.css']
})
export class ModernLayoutComponent implements OnInit, OnDestroy {
  currentTheme = 'gruvbox-classic';
  showQueue = false;
  showNowPlaying = false;
  showFullscreen = false;
  /** The quick search of Ctrl+K. */
  finding = false;
  private readonly subs: Subscription[] = [];

  get colorScheme(): 'dark' | 'light' {
    return this.appearance.themes.find(theme => theme.id === this.currentTheme)?.dark === false ? 'light' : 'dark';
  }

  /** A room already shows its song and its queue; the side column would repeat them. */
  get showSide(): boolean {
    return (this.showQueue || this.showNowPlaying) && !(this.rooms.view && window.location.pathname.includes('/modern/rooms'));
  }

  constructor(private readonly music: MusicService, public modState: ModernStateService,
    public appearance: ModernAppearanceService, private readonly rooms: RoomsService) {}

  ngOnInit() {
    this.rooms.resume();
    let previousSkin = '';
    this.subs.push(
      this.appearance.changes$.subscribe(prefs => {
        if (prefs.skin === 'ambient' && previousSkin !== 'ambient' && !this.modState.showQueue
          && window.matchMedia('(min-width: 1101px)').matches) this.modState.toggleQueue();
        previousSkin = prefs.skin;
      }),
      this.appearance.theme$.subscribe(id => this.currentTheme = id),
      this.modState.showQueue$.subscribe(v => this.showQueue = v),
      this.modState.showNowPlaying$.subscribe(v => this.showNowPlaying = v),
      this.modState.showFullscreen$.subscribe(v => this.showFullscreen = v),
      this.music.playerOpenRequested$.subscribe(() => {
        if (!this.modState.showFullscreen) this.modState.toggleFullscreen();
      }),
    );
  }

  ngOnDestroy() { this.subs.forEach(s => s.unsubscribe()); }

  get ambientArtwork(): string | null {
    const player = this.music.mainPlayer?.state;
    const track = player?.currentTrack;
    if (!track) return null;
    const cover = this.music.getPlaybackCoverUrl(track, player.pathId);
    return cover ? `url(${JSON.stringify(cover)})` : null;
  }

  setTheme(id: string) {
    if (this.appearance.themes.some(theme => theme.id === id)) this.appearance.setTheme(id);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); this.finding = !this.finding; return; }
    if (this.finding) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); this.music.mainPlayer.togglePlay(); }
    if (e.code === 'Escape') { this.modState.closeFullscreen(); }
    if (e.code === 'ArrowRight' && e.altKey) { e.preventDefault(); this.music.playNextMain(); }
    if (e.code === 'ArrowLeft' && e.altKey) { e.preventDefault(); this.music.playPrevMain(); }
  }
}
