import { Component, HostListener, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { MusicService } from '../../services/music.service';
import { ModernStateService } from './modern-state.service';
import { ModernAppearanceService } from './modern-appearance.service';

import { THEMES } from './modern-themes';
export { THEMES } from './modern-themes';

const DEFAULT_MODERN_THEME = 'gruvbox-classic';

@Component({
  selector: 'app-modern-layout',
  templateUrl: './modern-layout.component.html',
  styleUrls: ['./modern-layout.component.css', './modern-motion.css']
})
export class ModernLayoutComponent implements OnInit, OnDestroy {
  currentTheme = DEFAULT_MODERN_THEME;
  showQueue = false;
  showFullscreen = false;
  private subs: Subscription[] = [];

  get colorScheme(): 'dark' | 'light' {
    return THEMES.find(theme => theme.id === this.currentTheme)?.dark === false ? 'light' : 'dark';
  }

  constructor(private music: MusicService, public modState: ModernStateService,
    public appearance: ModernAppearanceService) {}

  ngOnInit() {
    let previousSkin = '';
    this.subs.push(
      this.appearance.changes$.subscribe(prefs => {
        if (prefs.skin === 'ambient' && previousSkin !== 'ambient' && !this.modState.showQueue
          && window.matchMedia('(min-width: 1101px)').matches) this.modState.toggleQueue();
        previousSkin = prefs.skin;
      }),
      this.appearance.theme$.subscribe(id => this.currentTheme =
        THEMES.some(theme => theme.id === id) ? id : DEFAULT_MODERN_THEME),
      this.modState.showQueue$.subscribe(v => this.showQueue = v),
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
    if (THEMES.some(theme => theme.id === id)) this.appearance.setTheme(id);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent) {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); this.music.mainPlayer.togglePlay(); }
    if (e.code === 'Escape') { this.modState.closeFullscreen(); }
    if (e.code === 'ArrowRight' && e.altKey) { e.preventDefault(); this.music.playNextMain(); }
    if (e.code === 'ArrowLeft' && e.altKey) { e.preventDefault(); this.music.playPrevMain(); }
  }
}
