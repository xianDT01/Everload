import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { TranslateModule } from '@ngx-translate/core';
import { MusicService } from '../../services/music.service';
import { autoKey, DesktopLibrary } from './desktop-library';
import { DesktopPlayer, PlaceKind } from './desktop-player';
import { MenuEntry, PlayerMenuComponent } from './player-menu.component';
import { PlayerVisualComponent, VISUAL_MODES, VisualMode } from './player-visual.component';

interface Branch { level: number; label: string; plain?: boolean; count?: number; kind?: PlaceKind; id?: string; opens?: string; detail?: string | null; icon: string; }
type Stage = VisualMode | 'art' | 'lyrics';
const STAGE_KEY = 'everload.windows.wmpStage';

/** The player that came with Windows XP: features on the left, the show in the middle and its list on the right. */
@Component({
  selector: 'app-xp-media-player', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ScrollingModule, TranslateModule, PlayerMenuComponent, PlayerVisualComponent],
  templateUrl: './xp-media-player.component.html', styleUrls: ['./xp-media-player.component.css'],
  host: { '[class.whole]': 'panel?.isFullscreen' }
})
export class XpMediaPlayerComponent extends DesktopPlayer {
  @ViewChild('list') list?: CdkVirtualScrollViewport;
  stage: Stage = 'bars';
  listShown = true;
  skin = 'wmp';
  branches: Branch[] = [];
  private readonly openBranches = new Set(['music', 'lists']);
  readonly features: { kind: PlaceKind; label: string }[] = [{ kind: 'now', label: 'XPM.NOW' }, { kind: 'home', label: 'XPM.GUIDE' }, { kind: 'songs', label: 'XPM.LIBRARY' }, { kind: 'skins', label: 'XPM.SKINS' }];
  readonly stages: Stage[] = [...VISUAL_MODES, 'art', 'lyrics'];
  readonly menus = ['FILE', 'VIEW', 'PLAY_MENU', 'TOOLS', 'HELP'];

  constructor(music: MusicService, library: DesktopLibrary, changes: ChangeDetectorRef) {
    super(music, library, changes);
    this.place = { kind: 'now' };
    try { const saved = localStorage.getItem(STAGE_KEY) as Stage; if (this.stages.includes(saved)) this.stage = saved; } catch { /* The first one is fine. */ }
  }
  override ngOnInit(): void { super.ngOnInit(); this.skin = this.panel.playerSkin; this.readWords(); }

  get visual(): VisualMode | null { return VISUAL_MODES.includes(this.stage as VisualMode) ? this.stage as VisualMode : null; }
  /** Which feature on the left the current place belongs to. */
  get feature(): PlaceKind { return ['now', 'home', 'skins'].includes(this.place.kind) ? this.place.kind : 'songs'; }
  get status(): string {
    const { state } = this;
    if (state.error) return 'XPM.ERROR';
    if (state.loading) return 'XPM.OPENING';
    if (state.playing) return 'XPM.PLAYING';
    if (!this.song) return 'XPM.READY';
    return state.currentTime > 0 ? 'XPM.PAUSED' : 'XPM.STOPPED';
  }

  show(stage: Stage): void { this.stage = stage; try { localStorage.setItem(STAGE_KEY, stage); } catch { /* Not remembered. */ } this.readWords(); this.changes.markForCheck(); }
  turn(by: number): void { this.show(this.stages[(this.stages.indexOf(this.stage) + by + this.stages.length) % this.stages.length]); }
  protected override songChanged(): void { this.readWords(); }
  private readWords(): void { if (this.stage === 'lyrics' && this.panel) this.panel.loadLyricsForTrack(); }

  override fill(): void { super.fill(); this.grow(); }
  grow(): void {
    const { library } = this, open = (id: string) => this.openBranches.has(id), all: Branch[] = [{ level: 0, label: 'XPM.ALL_MUSIC', count: library.songs.length, kind: 'songs', opens: 'music', icon: 'note' }];
    if (open('music')) {
      all.push({ level: 1, label: 'XPM.ARTIST', count: library.artists.length, opens: 'artists', icon: 'person' });
      if (open('artists')) all.push(...library.artists.map(item => ({ level: 2, label: item.name, plain: true, count: item.songs.length, kind: 'artist' as const, id: item.key, icon: 'person' })));
      all.push({ level: 1, label: 'XPM.ALBUM', count: library.albums.length, opens: 'albums', icon: 'disc' });
      if (open('albums')) all.push(...library.albums.map(item => ({ level: 2, label: item.name, plain: true, count: item.songs.length, kind: 'album' as const, id: item.key, icon: 'disc' })));
      all.push({ level: 1, label: 'XPM.RECENT', kind: 'recent', icon: 'note' }, { level: 1, label: 'XPM.LIKED', kind: 'liked', icon: 'star' });
    }
    all.push({ level: 0, label: 'XPM.MY_LISTS', count: library.playlists.length, opens: 'lists', icon: 'list' });
    if (open('lists')) all.push(...library.playlists.map(list => ({ level: 1, label: list.name, plain: true, count: list.tracks?.length ?? 0, kind: 'playlist' as const, id: String(list.id), icon: 'list' })));
    all.push({ level: 0, label: 'XPM.AUTO_LISTS', count: library.autos.length, opens: 'autos', icon: 'list' });
    if (open('autos')) all.push(...library.autos.map(auto => ({ level: 1, label: 'AUTO.' + auto.id.toUpperCase(), detail: auto.detail, count: auto.tracks.length, kind: 'auto' as const, id: autoKey(auto), icon: 'list' })));
    this.branches = all;
  }
  isOpen(branch: Branch): boolean { return this.openBranches.has(branch.opens!); }
  fold(branch: Branch, event?: Event): void {
    event?.stopPropagation();
    if (!this.openBranches.delete(branch.opens!)) this.openBranches.add(branch.opens!);
    this.grow();
  }
  enter(branch: Branch): void { if (branch.kind) this.go(branch.kind, branch.id); else this.fold(branch); }
  reveal = (index: number): void => {
    const view = this.list;
    if (!view) return;
    const { start, end } = { start: view.measureScrollOffset() / 18, end: (view.measureScrollOffset() + view.getViewportSize()) / 18 };
    if (index < start + 1) view.scrollToIndex(index); else if (index > end - 2) view.scrollToOffset((index + 2) * 18 - view.getViewportSize());
  };

  get skinName(): string { return this.panel.skinOptions.find(option => option.id === this.skin)?.name ?? ''; }
  apply(): void { if (this.skin !== 'wmp') this.panel.setSkin(this.skin); else this.go('now'); }

  bar(name: string, event: MouseEvent): void { this.openMenu(event, this.entries(name), name); }
  over(name: string, event: MouseEvent): void { if (this.menu?.name && this.menu.name !== name) this.bar(name, event); }
  private entries(name: string): MenuEntry[] {
    const { panel } = this;
    switch (name) {
      case 'FILE': return [{ label: 'XPM.OPEN', run: () => panel.openExplorerWindow() }, { label: 'XPM.REFRESH', run: () => this.library.load(true) }, {}, { label: 'XPM.CLOSE', run: () => panel.closePlayerWindow() }];
      case 'VIEW': return [
        ...this.features.map(({ kind, label }) => ({ label, checked: this.feature === kind, run: () => this.go(kind) })), {},
        { label: 'XPM.VISUALS', items: this.stages.map(stage => ({ label: 'XPM.STAGE_' + stage.toUpperCase(), checked: this.stage === stage, run: () => { this.go('now'); this.show(stage); } })) },
        { label: 'XPM.LIST_PANE', checked: this.listShown, run: () => { this.listShown = !this.listShown; this.changes.markForCheck(); } }, {},
        { label: 'XPM.WHOLE_SCREEN', checked: panel.isFullscreen, run: () => panel.toggleFullscreen() }];
      case 'PLAY_MENU': return this.playMenu();
      case 'TOOLS': return [{ label: 'WINDOWS.EQUALIZER', run: () => panel.openEqualizer() }, { label: 'WINDOWS.MANAGER_TITLE', off: !panel.canManageNas, run: () => panel.openMusicManager() }, { label: 'XPM.SKIN', items: this.skinMenu() }, {}, { label: 'XP_SETTINGS.TITLE', run: () => panel.openControlPanel() }];
      default: return [{ label: 'XPM.ABOUT', run: () => { this.about = true; this.changes.markForCheck(); } }];
    }
  }
}
