import { ChangeDetectorRef, Component, OnInit, OnDestroy, AfterViewInit, HostListener, ViewChild, ElementRef } from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { catchError, forkJoin, of, Subscription } from 'rxjs';
import { NasPath, NasService } from '../../../services/nas.service';
import { ArtistProfileDto, MusicMetadataDto, MusicService, PagedMusicResult, PlayerState } from '../../../services/music.service';
import { AuthService } from '../../../services/auth.service';
import { TranslateService } from '@ngx-translate/core';
import { LibraryHomeAlbum } from '../library-home/library-home.component';
import { homeArtistNames, homeArtistKey, homePersonalization, rankHomeArtists } from '../../../services/home-artist-ranking';

interface NasBanner {
  id: number;
  title: string;
  subtitle: string;
  gradient: string;
  view?: 'home' | 'liked' | 'history';
  pathIndex?: number;
  subPath?: string;
  track?: MusicMetadataDto;
  pathId?: number;
}

interface NavEntry {
  view: 'home' | 'liked' | 'history' | 'folder' | 'playlist';
  pathId: number | null;
  subPath: string;
  dashboard?: boolean;
}

type PlayerSkin = 'xp' | 'neon' | 'sunset' | 'spotify' | 'aqua' | 'midnight' | 'aurora' | 'ruby' | 'mono' | 'vista';
type LayoutDensity = 'comfortable' | 'cozy' | 'compact';
type RightbarSize = 'wide' | 'normal' | 'narrow';
type RightPanelMode = 'mini' | 'cards' | 'studio' | 'focus';
type StudioVariant = 'vinyl' | 'orb' | 'glass';
type StudioVizMode = 'bars' | 'wave' | 'spectrum';
type RightbarCardId = 'actions' | 'skins' | 'stats';

interface LibraryUiPrefs {
  density: LayoutDensity;
  rightbarSize: RightbarSize;
  rightPanelMode: RightPanelMode;
  studioVariant: StudioVariant;
  showRightbar: boolean;
  mobilePlayerOnly: boolean;
  rememberContextLayout: boolean;
  spaciousMode: boolean;
  showBanners: boolean;
  showActionsCard: boolean;
  showSkinsCard: boolean;
  showStatsCard: boolean;
  cardOrder: RightbarCardId[];
}

interface LibraryCustomPreset {
  id: string;
  name: string;
  uiPrefs: LibraryUiPrefs;
  playerSkin: PlayerSkin;
  createdAt: number;
}

@Component({
  selector: 'app-library-mode',
  templateUrl: './library-mode.component.html',
  styleUrls: ['./library-mode.component.css', './everwave-shell.css']
})
export class LibraryModeComponent implements OnInit, AfterViewInit, OnDestroy {
  private static readonly PLAYER_SKIN_KEY = 'nas_library_player_skin_v1';
  private static readonly UI_PREFS_KEY = 'nas_library_ui_prefs_v1';
  private static readonly CONTEXT_UI_PREFS_KEY = 'nas_library_context_ui_prefs_v1';
  private static readonly CUSTOM_PRESETS_KEY = 'nas_library_custom_presets_v1';
  private static readonly DEFAULT_PRESET_KEY = 'nas_library_default_preset_v1';
  private static readonly SIDEBAR_PREFS_KEY = 'nas_library_sidebar_prefs_v1';
  private static readonly MODULE_DEFAULTS_MIGRATION_KEY = 'nas_library_modules_default_off_v1';

  paths: NasPath[] = [];
  selectedPathId: number | null = null;
  currentSubPath = '';

  favoriteFolders: { pathId: number; subPath: string; name: string }[] = [];
  private brokenCoverPaths = new Set<string>();

  playlists: any[] = [];
  selectedPlaylist: any | null = null;
  playlistPicker: { open: boolean; track: MusicMetadataDto | null; folder: MusicMetadataDto | null } = { open: false, track: null, folder: null };

  currentView: 'home' | 'liked' | 'history' | 'folder' | 'playlist' = 'folder';

  private navHistory: NavEntry[] = [];
  private navFuture:  NavEntry[] = [];
  get canGoBack()    { return this.navHistory.length > 0; }
  get canGoForward() { return this.navFuture.length > 0; }

  items: MusicMetadataDto[] = [];
  historyItems: any[] = [];
  likedItems: any[] = [];

  state: PlayerState | null = null;
  shuffle = false;
  repeat: 'none' | 'one' | 'all' = 'none';
  queueIndex = -1;
  searchQuery = '';
  searchResults: MusicMetadataDto[] | null = null;
  searchLoading = false;
  private searchDebounce?: ReturnType<typeof setTimeout>;
  private searchSub?: Subscription;
  private searchRequestId = 0;
  likedSortBy: 'date' | 'title' | 'artist' = 'date';

  private static readonly RANDOM_GRADIENTS = [
    'linear-gradient(135deg, #0a1f14 0%, #14532d 45%, #1db954 100%)',
    'linear-gradient(135deg, #1c0a0a 0%, #7f1d1d 45%, #ef4444 100%)',
    'linear-gradient(135deg, #0c1a2e 0%, #0e3a5c 45%, #0ea5e9 100%)',
    'linear-gradient(135deg, #1a1200 0%, #713f12 45%, #f59e0b 100%)',
    'linear-gradient(135deg, #150a2a 0%, #581c87 45%, #a855f7 100%)',
  ];

  // ── Banners ───────────────────────────────────────────────────────────────
  banners: NasBanner[] = [
    {
      id: 1,
      title: 'MUSIC.BANNER_FAV_TITLE',
      subtitle: 'MUSIC.BANNER_FAV_SUB',
      gradient: 'linear-gradient(135deg, #1a0533 0%, #4c1d95 45%, #7c3aed 100%)',
      view: 'liked'
    },
    {
      id: 2,
      title: 'MUSIC.BANNER_RECENT_TITLE',
      subtitle: 'MUSIC.BANNER_RECENT_SUB',
      gradient: 'linear-gradient(135deg, #0c1445 0%, #1e3a8a 45%, #3b82f6 100%)',
      view: 'history'
    },
    {
      id: 3,
      title: 'MUSIC.BANNER_LIB_TITLE',
      subtitle: 'MUSIC.BANNER_LIB_SUB',
      gradient: LibraryModeComponent.RANDOM_GRADIENTS[0],
    },
    {
      id: 4,
      title: 'MUSIC.BANNER_LIB_TITLE',
      subtitle: 'MUSIC.BANNER_LIB_SUB',
      gradient: LibraryModeComponent.RANDOM_GRADIENTS[1],
    },
    {
      id: 5,
      title: 'MUSIC.BANNER_LIB_TITLE',
      subtitle: 'MUSIC.BANNER_LIB_SUB',
      gradient: LibraryModeComponent.RANDOM_GRADIENTS[2],
    }
  ];
  activeBannerIndex = 0;
  private bannerInterval?: ReturnType<typeof setInterval>;
  private pendingAutoPlay = false;
  private preloadAudio = new Audio();

  // ── Mobile ────────────────────────────────────────────────────────────────
  mobileMenuOpen = false;
  mobileSearchOpen = false;
  settingsOpen = false;
  isMobileViewport = false;
  sidebarWidth = 240;
  sidebarCollapsed = false;
  private sidebarResizing = false;
  private readonly MIN_SIDEBAR_WIDTH = 88;
  private readonly MAX_SIDEBAR_WIDTH = 360;

  uiPrefs: LibraryUiPrefs = {
    density: 'comfortable',
    rightbarSize: 'wide',
    rightPanelMode: 'cards',
    studioVariant: 'vinyl',
    showRightbar: true,
    mobilePlayerOnly: false,
    rememberContextLayout: true,
    spaciousMode: true,
    showBanners: true,
    showActionsCard: false,
    showSkinsCard: false,
    showStatsCard: false,
    cardOrder: ['actions', 'skins', 'stats'],
  };
  private globalUiPrefs: LibraryUiPrefs = { ...this.uiPrefs };
  private contextUiPrefs: Record<string, Partial<LibraryUiPrefs>> = {};
  draggedCardId: RightbarCardId | null = null;
  customPresets: LibraryCustomPreset[] = [];
  defaultPresetId: string | null = null;

  readonly rightbarCards: { id: RightbarCardId; label: string; hint: string }[] = [
    { id: 'actions', label: 'MUSIC.UI_QUICK_ACTIONS', hint: 'MUSIC.UI_QUICK_ACTIONS_HINT' },
    { id: 'skins', label: 'MUSIC.UI_SKINS', hint: 'MUSIC.UI_SKINS_HINT' },
    { id: 'stats', label: 'MUSIC.NAS_LIBRARY_LOGO', hint: 'MUSIC.UI_LIBRARY_STATS_HINT' },
  ];

  get sortedCustomPresets(): LibraryCustomPreset[] {
    return [...this.customPresets].sort((a, b) => {
      if (a.id === this.defaultPresetId) return -1;
      if (b.id === this.defaultPresetId) return 1;
      return b.createdAt - a.createdAt;
    });
  }

  getRightPanelModeLabel(mode: RightPanelMode): string {
    const keyMap: Record<RightPanelMode, string> = {
      mini: 'MUSIC.UI_MODE_MINI',
      cards: 'MUSIC.UI_MODE_CARDS',
      studio: 'MUSIC.UI_MODE_STUDIO',
      focus: 'MUSIC.UI_MODE_FOCUS',
    };
    return this.translate.instant(keyMap[mode]);
  }

  getPlayerSkinLabel(skin: PlayerSkin): string {
    const keyMap: Record<PlayerSkin, string> = {
      xp: 'MUSIC.UI_SKIN_XP',
      neon: 'MUSIC.UI_SKIN_NEON',
      sunset: 'MUSIC.UI_SKIN_SUNSET',
      spotify: 'MUSIC.UI_SKIN_SPOTIFY',
      aqua: 'MUSIC.UI_SKIN_AQUA',
      midnight: 'MUSIC.UI_SKIN_MIDNIGHT',
      aurora: 'MUSIC.UI_SKIN_AURORA',
      ruby: 'MUSIC.UI_SKIN_RUBY',
      mono: 'MUSIC.UI_SKIN_MONO',
      vista: 'MUSIC.UI_SKIN_VISTA',
    };
    return this.translate.instant(keyMap[skin]);
  }

  toggleMobileMenu(): void { this.mobileMenuOpen = !this.mobileMenuOpen; }
  closeMobileMenu(): void  { this.mobileMenuOpen = false; }
  toggleSettings(event?: Event): void {
    event?.stopPropagation();
    this.settingsOpen = !this.settingsOpen;
  }

  get mobilePlayerOnlyActive(): boolean {
    return this.isMobileViewport && this.uiPrefs.mobilePlayerOnly;
  }

  toggleMobilePlayerOnly(force?: boolean, event?: Event): void {
    event?.stopPropagation();
    this.uiPrefs.mobilePlayerOnly = typeof force === 'boolean' ? force : !this.uiPrefs.mobilePlayerOnly;
    if (this.uiPrefs.mobilePlayerOnly) {
      this.uiPrefs.showRightbar = true;
      this.mobileMenuOpen = false;
      this.mobileSearchOpen = false;
      this.settingsOpen = false;
    }
    this.syncGlobalPlayerVisibility();
    this.saveUiPrefs();
  }

  private updateViewportState(): void {
    this.isMobileViewport = typeof window !== 'undefined' ? window.innerWidth <= 768 : false;
    this.syncGlobalPlayerVisibility();
  }

  private syncGlobalPlayerVisibility(): void {
    this.musicService.globalPlayerHidden = this.mobilePlayerOnlyActive;
  }

  toggleSidebarCollapsed(event?: Event): void {
    event?.stopPropagation();
    this.sidebarCollapsed = !this.sidebarCollapsed;
    if (!this.sidebarCollapsed && this.sidebarWidth < 180) {
      this.sidebarWidth = 240;
    }
    this.saveSidebarPrefs();
  }

  startSidebarResize(event: MouseEvent): void {
    if (window.innerWidth <= 768) return;
    event.preventDefault();
    event.stopPropagation();
    this.sidebarResizing = true;
  }

  private clampSidebarWidth(width: number): number {
    return Math.min(this.MAX_SIDEBAR_WIDTH, Math.max(this.MIN_SIDEBAR_WIDTH, width));
  }

  private loadSidebarPrefs(): void {
    try {
      const saved = localStorage.getItem(LibraryModeComponent.SIDEBAR_PREFS_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Partial<{ width: number; collapsed: boolean }>;
      if (typeof parsed.width === 'number') {
        this.sidebarWidth = this.clampSidebarWidth(parsed.width);
      }
      if (typeof parsed.collapsed === 'boolean') {
        this.sidebarCollapsed = parsed.collapsed;
      }
    } catch {}
  }

  private saveSidebarPrefs(): void {
    try {
      localStorage.setItem(LibraryModeComponent.SIDEBAR_PREFS_KEY, JSON.stringify({
        width: this.sidebarWidth,
        collapsed: this.sidebarCollapsed,
      }));
    } catch {}
  }

  // ── Edit mode ─────────────────────────────────────────────────────────────
  editMode = false;
  activeMenuPath: string | null = null;

  dialog: {
    type: 'rename' | 'delete' | 'move' | 'metadata' | 'createFolder' | 'cover' | null;
    item: MusicMetadataDto | null;
    value: string;
    title: string;
    artist: string;
    album: string;
    year: string;
    loading: boolean;
    error: string;
  } = { type: null, item: null, value: '', title: '', artist: '', album: '', year: '', loading: false, error: '' };

  uploadState: {
    active: boolean;
    progress: number;
    status: 'idle' | 'uploading' | 'done' | 'error';
    results: { name: string; status: 'ok' | 'error'; message?: string }[];
    totalFiles: number;
  } = { active: false, progress: 0, status: 'idle', results: [], totalFiles: 0 };

  downloadingPaths = new Set<string>();

  copyModal: {
    open: boolean;
    track: MusicMetadataDto | null;
    copying: boolean;
    error: string;
    success: boolean;
  } = { open: false, track: null, copying: false, error: '', success: false };

  // ── YouTube → NAS panel ───────────────────────────────────────────────────
  ytPanel = false;
  ytQuery = '';
  ytSearching = false;
  ytResults: any[] = [];
  ytFormat = 'mp3';
  ytDownloadingIds = new Set<string>();

  // ── Stream quality ────────────────────────────────────────────────────────
  readonly qualityOptions = MusicService.QUALITY_OPTIONS;
  streamQuality = localStorage.getItem('streamQuality') || 'original';

  setStreamQuality(q: string) {
    this.musicService.setStreamQuality(q);
    this.streamQuality = q;
  }

  // ── Visualizer (sidebar mini) ─────────────────────────────────────────────
  vizActive = false;
  playerSkin: PlayerSkin = 'xp';
  readonly availableSkins: { id: PlayerSkin; label: string; hint: string }[] = [
    { id: 'xp', label: 'MUSIC.UI_SKIN_XP', hint: 'MUSIC.UI_SKIN_XP_HINT' },
    { id: 'neon', label: 'MUSIC.UI_SKIN_NEON', hint: 'MUSIC.UI_SKIN_NEON_HINT' },
    { id: 'sunset', label: 'MUSIC.UI_SKIN_SUNSET', hint: 'MUSIC.UI_SKIN_SUNSET_HINT' },
    { id: 'spotify', label: 'MUSIC.UI_SKIN_SPOTIFY', hint: 'MUSIC.UI_SKIN_SPOTIFY_HINT' },
    { id: 'aqua', label: 'MUSIC.UI_SKIN_AQUA', hint: 'MUSIC.UI_SKIN_AQUA_HINT' },
    { id: 'midnight', label: 'MUSIC.UI_SKIN_MIDNIGHT', hint: 'MUSIC.UI_SKIN_MIDNIGHT_HINT' },
    { id: 'aurora', label: 'MUSIC.UI_SKIN_AURORA', hint: 'MUSIC.UI_SKIN_AURORA_HINT' },
    { id: 'ruby', label: 'MUSIC.UI_SKIN_RUBY', hint: 'MUSIC.UI_SKIN_RUBY_HINT' },
    { id: 'mono', label: 'MUSIC.UI_SKIN_MONO', hint: 'MUSIC.UI_SKIN_MONO_HINT' },
    { id: 'vista', label: 'MUSIC.UI_SKIN_VISTA', hint: 'MUSIC.UI_SKIN_VISTA_HINT' },
  ];
  @ViewChild('vizCanvas') vizCanvas?: ElementRef<HTMLCanvasElement>;
  private vizRaf?: number;
  private vizPeaks: number[] = [];
  studioVizMode: StudioVizMode = 'bars';

  // ── Now playing panel (rendered at app root level via NowPlayingPanelComponent) ──

  toggleViz(): void {
    this.vizActive = !this.vizActive;
    if (this.vizActive) this.startViz();
    else this.stopViz();
  }

  private startViz(): void {
    this.stopViz();
    this.drawViz();
  }

  private stopViz(): void {
    if (this.vizRaf) { cancelAnimationFrame(this.vizRaf); this.vizRaf = undefined; }
  }

  private drawViz(): void {
    const canvas = this.vizCanvas?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = this.musicService.mainPlayer.getFrequencyData();
    const W = canvas.width;
    const H = canvas.height;
    const bins = data ? data.length : 0;
    const BAR_COUNT = Math.min(bins, 48);
    const gap = 2;
    const barW = Math.floor((W - gap * (BAR_COUNT - 1)) / BAR_COUNT);

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    if (!data) { this.vizRaf = requestAnimationFrame(() => this.drawViz()); return; }

    if (this.vizPeaks.length !== BAR_COUNT) this.vizPeaks = new Array(BAR_COUNT).fill(0);

    for (let i = 0; i < BAR_COUNT; i++) {
      const value = data[i] / 255;
      const barH = Math.max(2, Math.floor(value * H));
      const x = i * (barW + gap);

      // Gradient per-bar: green → yellow → red
      const grad = ctx.createLinearGradient(0, H, 0, H - barH);
      grad.addColorStop(0,    '#00e676');
      grad.addColorStop(0.5,  '#ffea00');
      grad.addColorStop(0.8,  '#ff6d00');
      grad.addColorStop(1,    '#d50000');
      ctx.fillStyle = grad;
      ctx.fillRect(x, H - barH, barW, barH);

      // Peak dot
      if (barH > this.vizPeaks[i]) this.vizPeaks[i] = barH;
      else this.vizPeaks[i] = Math.max(0, this.vizPeaks[i] - 1.5);

      if (this.vizPeaks[i] > 2) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(x, H - this.vizPeaks[i] - 2, barW, 2);
      }
    }

    this.vizRaf = requestAnimationFrame(() => this.drawViz());
  }

  setPlayerSkin(skin: PlayerSkin): void {
    this.playerSkin = skin;
    this.applyGlobalSkinClass();
    try {
      localStorage.setItem(LibraryModeComponent.PLAYER_SKIN_KEY, skin);
    } catch {}
  }

  setDensity(density: LayoutDensity): void {
    this.uiPrefs.density = density;
    this.saveUiPrefs();
  }

  setRightbarSize(size: RightbarSize): void {
    this.uiPrefs.rightbarSize = size;
    this.saveUiPrefs();
  }

  setRightPanelMode(mode: RightPanelMode): void {
    this.uiPrefs.rightPanelMode = mode;
    this.saveUiPrefs();
  }

  setStudioVariant(variant: StudioVariant): void {
    this.uiPrefs.studioVariant = variant;
    this.saveUiPrefs();
  }

  setStudioVizMode(mode: StudioVizMode): void {
    this.studioVizMode = mode;
  }

  applyLayoutPreset(preset: 'balanced' | 'minimal' | 'showcase' | 'studio'): void {
    if (preset === 'balanced') {
      this.uiPrefs = {
        ...this.uiPrefs,
        density: 'comfortable',
        rightbarSize: 'normal',
        rightPanelMode: 'cards',
        studioVariant: 'vinyl',
        showRightbar: true,
        mobilePlayerOnly: false,
        rememberContextLayout: true,
        spaciousMode: true,
        showBanners: true,
        showActionsCard: true,
        showSkinsCard: true,
        showStatsCard: true,
        cardOrder: ['actions', 'skins', 'stats'],
      };
    } else if (preset === 'minimal') {
      this.uiPrefs = {
        ...this.uiPrefs,
        density: 'compact',
        rightbarSize: 'narrow',
        rightPanelMode: 'mini',
        studioVariant: 'glass',
        showRightbar: true,
        mobilePlayerOnly: false,
        rememberContextLayout: true,
        spaciousMode: false,
        showBanners: false,
        showActionsCard: false,
        showSkinsCard: false,
        showStatsCard: false,
        cardOrder: ['actions', 'skins', 'stats'],
      };
    } else if (preset === 'showcase') {
      this.uiPrefs = {
        ...this.uiPrefs,
        density: 'comfortable',
        rightbarSize: 'wide',
        rightPanelMode: 'cards',
        studioVariant: 'orb',
        showRightbar: true,
        mobilePlayerOnly: false,
        rememberContextLayout: true,
        spaciousMode: true,
        showBanners: true,
        showActionsCard: true,
        showSkinsCard: true,
        showStatsCard: false,
        cardOrder: ['skins', 'actions', 'stats'],
      };
    } else if (preset === 'studio') {
      this.uiPrefs = {
        ...this.uiPrefs,
        density: 'cozy',
        rightbarSize: 'normal',
        rightPanelMode: 'studio',
        studioVariant: 'vinyl',
        showRightbar: true,
        mobilePlayerOnly: false,
        rememberContextLayout: true,
        spaciousMode: false,
        showBanners: false,
        showActionsCard: false,
        showSkinsCard: false,
        showStatsCard: false,
        cardOrder: ['actions', 'skins', 'stats'],
      };
    }
    this.saveUiPrefs();
  }

  toggleUiPref(key: keyof Pick<LibraryUiPrefs, 'showRightbar' | 'mobilePlayerOnly' | 'rememberContextLayout' | 'spaciousMode' | 'showBanners' | 'showActionsCard' | 'showSkinsCard' | 'showStatsCard'>): void {
    this.uiPrefs[key] = !this.uiPrefs[key];
    if (key === 'mobilePlayerOnly' && this.uiPrefs.mobilePlayerOnly) {
      this.uiPrefs.showRightbar = true;
      this.mobileMenuOpen = false;
      this.mobileSearchOpen = false;
      this.settingsOpen = false;
    }
    this.syncGlobalPlayerVisibility();
    this.saveUiPrefs();
  }

  get orderedRightbarCards(): { id: RightbarCardId; label: string; hint: string }[] {
    const order = this.uiPrefs.cardOrder ?? [];
    const sorted = [...this.rightbarCards].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    return sorted;
  }

  isCardVisible(cardId: RightbarCardId): boolean {
    if (cardId === 'actions') return this.uiPrefs.showActionsCard;
    if (cardId === 'skins') return this.uiPrefs.showSkinsCard;
    return this.uiPrefs.showStatsCard;
  }

  moveCard(cardId: RightbarCardId, direction: 'up' | 'down'): void {
    const currentOrder = [...(this.uiPrefs.cardOrder ?? ['actions', 'skins', 'stats'])];
    const index = currentOrder.indexOf(cardId);
    if (index < 0) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentOrder.length) return;

    [currentOrder[index], currentOrder[targetIndex]] = [currentOrder[targetIndex], currentOrder[index]];
    this.uiPrefs.cardOrder = currentOrder;
    this.saveUiPrefs();
  }

  onCardDragStart(cardId: RightbarCardId): void {
    this.draggedCardId = cardId;
  }

  onCardDragEnd(): void {
    this.draggedCardId = null;
  }

  onCardDrop(targetCardId: RightbarCardId): void {
    if (!this.draggedCardId || this.draggedCardId === targetCardId) {
      this.draggedCardId = null;
      return;
    }

    const currentOrder = [...(this.uiPrefs.cardOrder ?? ['actions', 'skins', 'stats'])];
    const draggedIndex = currentOrder.indexOf(this.draggedCardId);
    const targetIndex = currentOrder.indexOf(targetCardId);
    if (draggedIndex < 0 || targetIndex < 0) {
      this.draggedCardId = null;
      return;
    }

    currentOrder.splice(draggedIndex, 1);
    currentOrder.splice(targetIndex, 0, this.draggedCardId);
    this.uiPrefs.cardOrder = currentOrder;
    this.draggedCardId = null;
    this.saveUiPrefs();
  }

  saveCurrentAsCustomPreset(): void {
    const suggestedName = `${this.currentFolderName} ${this.translate.instant('MUSIC.UI_PRESET_SUFFIX')}`.trim();
    const name = window.prompt(this.translate.instant('MUSIC.UI_PRESET_NAME_PROMPT'), suggestedName)?.trim();
    if (!name) return;

    const preset: LibraryCustomPreset = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      uiPrefs: {
        ...this.uiPrefs,
        cardOrder: [...this.uiPrefs.cardOrder],
      },
      playerSkin: this.playerSkin,
      createdAt: Date.now(),
    };

    this.customPresets = [preset, ...this.customPresets];
    this.saveCustomPresets();
  }

  applyCustomPreset(preset: LibraryCustomPreset): void {
    this.uiPrefs = {
      ...preset.uiPrefs,
      cardOrder: [...preset.uiPrefs.cardOrder],
    };
    this.playerSkin = preset.playerSkin;
    this.applyGlobalSkinClass();

    try {
      localStorage.setItem(LibraryModeComponent.PLAYER_SKIN_KEY, preset.playerSkin);
    } catch {}

    this.saveUiPrefs();
  }

  renameCustomPreset(preset: LibraryCustomPreset): void {
    const name = window.prompt(this.translate.instant('MUSIC.UI_PRESET_RENAME_PROMPT'), preset.name)?.trim();
    if (!name || name === preset.name) return;

    this.customPresets = this.customPresets.map(item => item.id === preset.id ? { ...item, name } : item);
    this.saveCustomPresets();
  }

  deleteCustomPreset(preset: LibraryCustomPreset): void {
    const confirmed = window.confirm(this.translate.instant('MUSIC.UI_PRESET_DELETE_CONFIRM', { name: preset.name }));
    if (!confirmed) return;

    this.customPresets = this.customPresets.filter(item => item.id !== preset.id);
    if (this.defaultPresetId === preset.id) {
      this.defaultPresetId = null;
      try {
        localStorage.removeItem(LibraryModeComponent.DEFAULT_PRESET_KEY);
      } catch {}
    }
    this.saveCustomPresets();
  }

  setDefaultCustomPreset(preset: LibraryCustomPreset | null): void {
    this.defaultPresetId = preset?.id ?? null;
    try {
      if (this.defaultPresetId) {
        localStorage.setItem(LibraryModeComponent.DEFAULT_PRESET_KEY, this.defaultPresetId);
      } else {
        localStorage.removeItem(LibraryModeComponent.DEFAULT_PRESET_KEY);
      }
    } catch {}
  }

  canMoveCard(cardId: RightbarCardId, direction: 'up' | 'down'): boolean {
    const index = (this.uiPrefs.cardOrder ?? []).indexOf(cardId);
    if (index < 0) return false;
    return direction === 'up' ? index > 0 : index < (this.uiPrefs.cardOrder.length - 1);
  }

  private loadPlayerSkin(): void {
    try {
      const saved = localStorage.getItem(LibraryModeComponent.PLAYER_SKIN_KEY) as PlayerSkin | null;
      if (saved && this.availableSkins.some(s => s.id === saved)) {
        this.playerSkin = saved;
      }
    } catch {}
  }

  private loadUiPrefs(): void {
    try {
      const saved = localStorage.getItem(LibraryModeComponent.UI_PREFS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<LibraryUiPrefs>;
        const parsedOrder = Array.isArray(parsed.cardOrder)
          ? parsed.cardOrder.filter((id): id is RightbarCardId => ['actions', 'skins', 'stats'].includes(id))
          : [];
        this.uiPrefs = {
          ...this.uiPrefs,
          ...parsed,
          cardOrder: parsedOrder.length === this.rightbarCards.length
            ? parsedOrder
            : this.uiPrefs.cardOrder,
        };
      }
      if (!localStorage.getItem(LibraryModeComponent.MODULE_DEFAULTS_MIGRATION_KEY)) {
        this.uiPrefs.showActionsCard = false;
        this.uiPrefs.showSkinsCard = false;
        this.uiPrefs.showStatsCard = false;
        localStorage.setItem(LibraryModeComponent.MODULE_DEFAULTS_MIGRATION_KEY, '1');
        localStorage.setItem(LibraryModeComponent.UI_PREFS_KEY, JSON.stringify(this.uiPrefs));
      }
      this.globalUiPrefs = { ...this.uiPrefs };
    } catch {}

    try {
      const savedContexts = localStorage.getItem(LibraryModeComponent.CONTEXT_UI_PREFS_KEY);
      this.contextUiPrefs = savedContexts ? JSON.parse(savedContexts) : {};
    } catch {
      this.contextUiPrefs = {};
    }
  }

  private saveUiPrefs(): void {
    try {
      this.globalUiPrefs = { ...this.uiPrefs };
      localStorage.setItem(LibraryModeComponent.UI_PREFS_KEY, JSON.stringify(this.uiPrefs));
    } catch {}

    this.saveCurrentContextUiPrefs();
  }

  private loadCustomPresets(): void {
    try {
      const saved = localStorage.getItem(LibraryModeComponent.CUSTOM_PRESETS_KEY);
      const parsed = saved ? JSON.parse(saved) as LibraryCustomPreset[] : [];
      this.customPresets = Array.isArray(parsed) ? parsed.map(preset => ({
        ...preset,
        uiPrefs: {
          ...this.uiPrefs,
          ...preset.uiPrefs,
          cardOrder: Array.isArray(preset.uiPrefs?.cardOrder) && preset.uiPrefs.cardOrder.length === this.rightbarCards.length
            ? [...preset.uiPrefs.cardOrder]
            : [...this.uiPrefs.cardOrder],
        },
      })) : [];
    } catch {
      this.customPresets = [];
    }

    try {
      this.defaultPresetId = localStorage.getItem(LibraryModeComponent.DEFAULT_PRESET_KEY);
    } catch {
      this.defaultPresetId = null;
    }
  }

  private saveCustomPresets(): void {
    try {
      localStorage.setItem(LibraryModeComponent.CUSTOM_PRESETS_KEY, JSON.stringify(this.customPresets));
    } catch {}
  }

  private applyDefaultCustomPreset(): void {
    if (!this.defaultPresetId) return;
    const preset = this.customPresets.find(item => item.id === this.defaultPresetId);
    if (!preset) return;
    this.uiPrefs = {
      ...preset.uiPrefs,
      cardOrder: [...preset.uiPrefs.cardOrder],
    };
    this.playerSkin = preset.playerSkin;
    this.applyGlobalSkinClass();
  }

  private applyGlobalSkinClass(): void {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('nas-library-skin-aqua', this.playerSkin === 'aqua');
  }

  private clearGlobalSkinClass(): void {
    if (typeof document === 'undefined') return;
    document.body.classList.remove('nas-library-skin-aqua');
  }

  private currentUiContextKey(): string {
    if (this.currentView === 'folder') {
      return `folder:${this.selectedPathId ?? 'none'}:${this.currentSubPath || '/'}`;
    }
    return `view:${this.currentView}`;
  }

  private applyUiPrefsForCurrentContext(): void {
    const basePrefs: LibraryUiPrefs = {
      ...this.globalUiPrefs,
      cardOrder: [...this.globalUiPrefs.cardOrder],
    };

    if (!basePrefs.rememberContextLayout) {
      this.uiPrefs = basePrefs;
      return;
    }

    const contextPrefs = this.contextUiPrefs[this.currentUiContextKey()];
    const parsedOrder = Array.isArray(contextPrefs?.cardOrder)
      ? contextPrefs.cardOrder.filter((id): id is RightbarCardId => ['actions', 'skins', 'stats'].includes(id))
      : [];

    this.uiPrefs = {
      ...basePrefs,
      ...(contextPrefs ?? {}),
      cardOrder: parsedOrder.length === this.rightbarCards.length ? parsedOrder : basePrefs.cardOrder,
    };
  }

  private saveCurrentContextUiPrefs(): void {
    const currentKey = this.currentUiContextKey();
    if (!this.uiPrefs.rememberContextLayout) {
      if (this.contextUiPrefs[currentKey]) {
        delete this.contextUiPrefs[currentKey];
        try {
          localStorage.setItem(LibraryModeComponent.CONTEXT_UI_PREFS_KEY, JSON.stringify(this.contextUiPrefs));
        } catch {}
      }
      return;
    }

    this.contextUiPrefs[currentKey] = {
      ...this.uiPrefs,
      cardOrder: [...this.uiPrefs.cardOrder],
    };
    try {
      localStorage.setItem(LibraryModeComponent.CONTEXT_UI_PREFS_KEY, JSON.stringify(this.contextUiPrefs));
    } catch {}
  }

  resetCurrentContextLayout(): void {
    delete this.contextUiPrefs[this.currentUiContextKey()];
    try {
      localStorage.setItem(LibraryModeComponent.CONTEXT_UI_PREFS_KEY, JSON.stringify(this.contextUiPrefs));
    } catch {}
    this.uiPrefs = {
      ...this.globalUiPrefs,
      cardOrder: [...this.globalUiPrefs.cardOrder],
    };
  }

  // ── Active yt-dlp downloads panel ────────────────────────────────────────
  ytJobs: any[] = [];
  private pollInterval?: ReturnType<typeof setInterval>;
  private completedJobIds = new Set<string>();

  // ── Cover scan ────────────────────────────────────────────────────────────
  coverScanActive = false;
  coverScanProgress = '';

  // ── Pagination ────────────────────────────────────────────────────────────
  private readonly PAGE_SIZE = 50;
  private currentPage = 0;
  totalTracks = 0;
  pageLoading = false;
  loadError = false;
  loadingPage = false; // dedup guard, también usado en template
  private loadingAllPages = false;
  private intersectionObserver?: IntersectionObserver;
  private tracksSentinel?: ElementRef;
  @ViewChild('tracksEndSentinel') set tracksEndSentinel(value: ElementRef | undefined) {
    if (this.tracksSentinel) this.intersectionObserver?.unobserve(this.tracksSentinel.nativeElement);
    this.tracksSentinel = value;
    if (value) this.intersectionObserver?.observe(value.nativeElement);
  }
  get tracksEndSentinel(): ElementRef | undefined { return this.tracksSentinel; }
  @ViewChild('lmArtistsRow') lmArtistsRowRef?: ElementRef<HTMLElement>;

  // ── Listen Now / Top Artists ──────────────────────────────────────────────
  lmListenNow: { album: string; artist: string; track: MusicMetadataDto; pathId: number }[] = [];
  lmTopArtists: { artist: string; pathId: number; imageUrl?: string; autoImageUrl?: string; profile?: ArtistProfileDto; tracks: MusicMetadataDto[] }[] = [];
  lmMusicLoading = false;
  lmHomeError = false;
  lmAlbums: LibraryHomeAlbum[] = [];
  lmRecent: MusicMetadataDto[] = [];
  homeDashboardActive = true;
  lmCoverRevision = 0;

  get showHomeDashboard(): boolean {
    return this.homeDashboardActive && !this.searchQuery.trim() && !this.editMode
      && (this.currentView === 'home' || (this.currentView === 'folder' && !this.currentSubPath));
  }

  lmBrowseFolders(): void {
    this.pushNav();
    this.homeDashboardActive = false;
  }

  lmPlayRecent(track: MusicMetadataDto): void {
    const tracks = this.lmRecent.filter(item => item.available !== false && !!item.nasPathId);
    const index = tracks.indexOf(track);
    if (index >= 0) this.musicService.setQueue(track.nasPathId!, tracks, index);
  }

  private uploadSub?: Subscription;
  private subs: Subscription[] = [];

  constructor(
    public musicService: MusicService,
    private nasService: NasService,
    private authService: AuthService,
    private translate: TranslateService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.updateViewportState();
    this.loadSidebarPrefs();
    this.loadPlayerSkin();
    this.loadUiPrefs();
    this.loadCustomPresets();
    this.applyDefaultCustomPreset();
    this.applyGlobalSkinClass();
    this.loadFavoriteFolders();
    this.startBannerRotation();
    this.loadFavHistoryBanners();
    this.nasService.getPaths().subscribe({
      next: paths => {
        this.paths = paths;
        const readablePath = paths.find(path => path.readable);
        if (readablePath) this.selectPath(readablePath.id, true);
        else {
          this.setView('home');
          this.loadError = paths.length > 0;
        }
        this.lmLoadMusicSections(paths.filter(path => path.readable));
      },
      error: () => {
        this.paths = [];
        this.loadError = true;
      }
    });
    this.loadRandomBanners();

    this.subs.push(this.musicService.mainPlayer.state$.subscribe(s => {
      const prev = this.state?.currentTrack?.path;
      this.state = s;
      if (s.currentTrack && s.currentTrack.path !== prev) {
        this.musicService.fetchCoverIfNeeded(s.currentTrack);
      }
    }));

    this.subs.push(this.musicService.shuffle$.subscribe(v => this.shuffle = v));
    this.subs.push(this.musicService.repeat$.subscribe(v => this.repeat = v));
    this.subs.push(this.musicService.queue$.subscribe(q => this.queueIndex = q.index));

    // Cuando llega una portada de iTunes, forzar re-render si afecta a un banner
    this.subs.push(this.musicService.coverReady$.subscribe(trackPath => {
      this.lmCoverRevision++;
      const affectsBanner = this.banners.some(b => b.track?.path === trackPath);
      if (affectsBanner) this.cdr.detectChanges();
    }));

    this.musicService.getFavorites().subscribe(favs => {
      this.likedItems = favs;
    });

    this.loadPlaylists();
  }

  ngAfterViewInit(): void {
    this.setupIntersectionObserver();
  }

  ngOnDestroy(): void {
    this.musicService.globalPlayerHidden = false;
    this.clearGlobalSkinClass();
    this.subs.forEach(s => s.unsubscribe());
    this.searchSub?.unsubscribe();
    clearTimeout(this.searchDebounce);
    clearInterval(this.bannerInterval);
    this.stopPollJobs();
    this.stopViz();
    this.intersectionObserver?.disconnect();
    this.preloadAudio.src = '';
    this.preloadAudio.load();
  }


  private setupIntersectionObserver(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    this.intersectionObserver = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting) this.loadNextPage();
    }, { threshold: 0.1 });
    if (this.tracksEndSentinel) {
      this.intersectionObserver.observe(this.tracksEndSentinel.nativeElement);
    }
  }

  // ── Banner methods ────────────────────────────────────────────────────────

  startBannerRotation(): void {
    clearInterval(this.bannerInterval);
    this.bannerInterval = setInterval(() => {
      if (this.showHomeDashboard) return;
      this.activeBannerIndex = (this.activeBannerIndex + 1) % this.banners.length;
      this.preloadActiveBanner();
    }, 5000);
  }

  goToBanner(index: number): void {
    this.activeBannerIndex = index;
    this.preloadActiveBanner();
    this.startBannerRotation();
  }

  nextBanner(): void {
    this.goToBanner((this.activeBannerIndex + 1) % this.banners.length);
  }

  prevBanner(): void {
    this.goToBanner((this.activeBannerIndex - 1 + this.banners.length) % this.banners.length);
  }

  onBannerClick(banner: NasBanner): void {
    if (banner.track && banner.pathId != null) {
      // Track already pre-buffered → instant play like DJ booth
      this.musicService.mainPlayer.load(banner.track, banner.pathId).then(() => {
        this.musicService.mainPlayer.play();
      });
      return;
    }
    // Fallback: navigate to view and auto-play first track
    this.pendingAutoPlay = true;
    if (banner.view) {
      this.setView(banner.view);
    } else if (banner.pathIndex !== undefined && this.paths.length > banner.pathIndex) {
      this.pushNav();
      this.currentView = 'folder';
      this.selectedPathId = this.paths[banner.pathIndex].id;
      this.currentSubPath = banner.subPath || '';
      this.searchQuery = '';
      this.searchResults = null;
      this.applyUiPrefsForCurrentContext();
      this.load();
    } else {
      this.pendingAutoPlay = false;
    }
  }

  private preloadActiveBanner(): void {
    const banner = this.banners[this.activeBannerIndex];
    if (banner?.track && banner.pathId != null) {
      const url = this.musicService.getStreamUrl(banner.pathId, banner.track.path);
      this.preloadAudio.preload = 'auto';
      this.preloadAudio.src = url;
      this.preloadAudio.load();
    }
  }

  getBannerCoverUrl(banner: NasBanner): string {
    if (!banner.track || banner.pathId == null) return '';
    return this.musicService.getCoverUrlWithCache(banner.pathId, banner.track.path);
  }

  private loadFavHistoryBanners(): void {
    this.musicService.getFavorites().subscribe(favs => {
      if (!favs.length) return;
      const fav = favs.find((item: any) => item.available !== false);
      if (!fav) return;
      const track: MusicMetadataDto = {
        name: fav.title, path: fav.trackPath, title: fav.title, artist: fav.artist,
        album: fav.album, hasCover: false, directory: false, nasPathId: fav.nasPathId,
        duration: 0, size: 0, format: '', lastModified: '', bpm: 0
      };
      this.musicService.fetchCoverIfNeeded(track);
      this.banners = this.banners.map((b, i) => i === 0
        ? { ...b, title: fav.title || b.title, subtitle: fav.artist || b.subtitle, track, pathId: fav.nasPathId }
        : b);
      if (this.activeBannerIndex === 0) this.preloadActiveBanner();
    });

    this.musicService.getHistory(1).subscribe(hist => {
      if (!hist.length) return;
      const h = hist.find((item: any) => item.available !== false);
      if (!h) return;
      const track: MusicMetadataDto = {
        name: h.title, path: h.trackPath, title: h.title, artist: h.artist,
        album: h.album, hasCover: false, directory: false, nasPathId: h.nasPathId,
        duration: h.durationSeconds || 0, size: 0, format: '', lastModified: '', bpm: 0
      };
      this.musicService.fetchCoverIfNeeded(track);
      this.banners = this.banners.map((b, i) => i === 1
        ? { ...b, title: h.title || b.title, subtitle: h.artist || b.subtitle, track, pathId: h.nasPathId }
        : b);
      if (this.activeBannerIndex === 1) this.preloadActiveBanner();
    });
  }

  private loadRandomBanners(): void {
    this.musicService.getRandomTracks(3).subscribe(tracks => {
      if (!tracks.length) return;
      const updated = [...this.banners];
      tracks.forEach((track, i) => {
        const slotIndex = 2 + i;
        if (slotIndex >= updated.length) return;
        const pathId = track.nasPathId;
        if (!pathId) return;
        track.nasPathId = pathId;
        this.musicService.fetchCoverIfNeeded(track);
        updated[slotIndex] = {
          ...updated[slotIndex],
          title: track.title || track.name || updated[slotIndex].title,
          subtitle: track.artist || updated[slotIndex].subtitle,
          gradient: LibraryModeComponent.RANDOM_GRADIENTS[i % LibraryModeComponent.RANDOM_GRADIENTS.length],
          track,
          pathId,
        };
      });
      this.banners = updated;
      if (this.activeBannerIndex >= 2) this.preloadActiveBanner();
    });
  }

  private checkPendingAutoPlay(): void {
    if (this.pendingAutoPlay && this.tracks.length > 0) {
      this.pendingAutoPlay = false;
      this.playTrack(this.tracks[0]);
    } else if (this.pendingAutoPlay && this.tracks.length === 0) {
      this.pendingAutoPlay = false;
    }
  }

  // ── Navigation ────────────────────────────────────────────────────────────

  private pushNav() {
    this.navHistory.push({ view: this.currentView, pathId: this.selectedPathId, subPath: this.currentSubPath, dashboard: this.homeDashboardActive });
    this.navFuture = [];
  }

  private restoreNav(entry: NavEntry) {
    this.currentView    = entry.view;
    this.selectedPathId = entry.pathId;
    this.currentSubPath = entry.subPath;
    this.homeDashboardActive = entry.dashboard ?? false;
    this.searchQuery    = '';
    this.searchResults  = null;
    this.applyUiPrefsForCurrentContext();
    this.items = [];
    this.load();
  }

  navBack() {
    if (!this.canGoBack) return;
    this.navFuture.push({ view: this.currentView, pathId: this.selectedPathId, subPath: this.currentSubPath, dashboard: this.homeDashboardActive });
    this.restoreNav(this.navHistory.pop()!);
  }

  navForward() {
    if (!this.canGoForward) return;
    this.navHistory.push({ view: this.currentView, pathId: this.selectedPathId, subPath: this.currentSubPath, dashboard: this.homeDashboardActive });
    this.restoreNav(this.navFuture.pop()!);
  }

  setView(view: 'home' | 'liked' | 'history') {
    this.pushNav();
    this.currentView = view;
    this.homeDashboardActive = view === 'home';
    this.selectedPathId = null;
    this.currentSubPath = '';
    this.searchQuery = '';
    this.searchResults = null;
    this.applyUiPrefsForCurrentContext();
    this.items = [];
    this.load();
  }

  /** Navigate to the root of the first NAS path — same view the user sees on first load */
  goHome(): void {
    this.closeMobileMenu();
    if (this.paths.length > 0) {
      this.selectPath((this.paths.find(path => path.readable) ?? this.paths[0]).id, true);
    } else {
      this.setView('home');
    }
  }

  selectPath(id: number, dashboard = false) {
    this.pushNav();
    this.currentView = 'folder';
    this.homeDashboardActive = dashboard;
    this.selectedPathId = id;
    this.currentSubPath = '';
    this.searchQuery = '';
    this.searchResults = null;
    this.applyUiPrefsForCurrentContext();
    this.load();
  }

  load() {
    this.loadError = false;
    this.brokenCoverPaths.clear();
    this.currentPage = 0;
    this.totalTracks = 0;
    this.loadingPage = false;
    this.loadingAllPages = false;
    if (this.currentView === 'home') {
      this.musicService.getHistory(10).subscribe(h => {
        this.historyItems = h;
      });
      if (this.paths.length > 0) {
        this.musicService.browse(this.paths[0].id, '', 0, this.PAGE_SIZE).subscribe({
          next: result => {
            this.items = result.items;
            this.totalTracks = result.totalTracks;
            this.currentPage = 0;
            this.fetchCoversForVisible();
            this.checkPendingAutoPlay();
          },
          error: () => { this.loadError = true; }
        });
      }
    } else if (this.currentView === 'liked') {
      this.musicService.getFavorites().subscribe(favs => {
        this.likedItems = favs;
        const sorted = [...favs];
        if (this.likedSortBy === 'title') {
          sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        } else if (this.likedSortBy === 'artist') {
          sorted.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
        }
        this.items = sorted.map(f => ({
          name: f.title,
          path: f.trackPath,
          title: f.title,
          artist: f.artist,
          album: f.album,
          hasCover: false,
          directory: false,
          nasPathId: f.nasPathId,
          available: f.available,
          duration: 0,
          size: 0,
          format: '',
          lastModified: '',
          bpm: 0
        } as MusicMetadataDto));
        this.totalTracks = this.items.length;
        this.items.slice(0, 30).forEach(t => this.musicService.fetchCoverIfNeeded(t));
        this.checkPendingAutoPlay();
      });
    } else if (this.currentView === 'history') {
      this.musicService.getHistory(50).subscribe(hist => {
        this.historyItems = hist;
        this.items = hist.map(h => ({
           name: h.title,
           path: h.trackPath,
           title: h.title,
           artist: h.artist,
           album: h.album,
           hasCover: false,
           directory: false,
           nasPathId: h.nasPathId,
           available: h.available,
           duration: h.durationSeconds,
           size: 0,
           format: '',
           lastModified: h.playedAt || '',
           bpm: 0
        } as MusicMetadataDto));
        this.totalTracks = this.items.length;
        this.items.slice(0, 30).forEach(t => this.musicService.fetchCoverIfNeeded(t));
        this.checkPendingAutoPlay();
      });
    } else if (this.currentView === 'folder' && this.selectedPathId !== null) {
      this.pageLoading = true;
      this.musicService.browse(this.selectedPathId, this.currentSubPath, 0, this.PAGE_SIZE).subscribe({
        next: result => {
          this.items = result.items;
          this.totalTracks = result.totalTracks;
          this.currentPage = 0;
          this.pageLoading = false;
          this.fetchCoversForVisible();
          this.checkPendingAutoPlay();
        },
        error: () => {
          this.pageLoading = false;
          this.loadError = true;
        }
      });
    } else if (this.currentView === 'playlist' && this.selectedPlaylist) {
      const tracks = (this.selectedPlaylist.tracks ?? []).map((t: any) => ({
        name: t.title, path: t.trackPath, title: t.title, artist: t.artist,
        album: t.album, hasCover: false, directory: false, nasPathId: t.nasPathId,
        duration: t.durationSeconds ?? 0, size: 0, format: '', lastModified: '', bpm: 0,
        source: t.source || 'nas'
      } as MusicMetadataDto));
      this.items = tracks;
      this.totalTracks = tracks.length;
      tracks.slice(0, 30).forEach((t: MusicMetadataDto) => this.musicService.fetchCoverIfNeeded(t));
    }
  }

  retryLoad(): void {
    if (this.paths.some(path => path.readable)) {
      this.load();
      return;
    }
    this.loadError = false;
    this.nasService.getPaths().subscribe({
      next: paths => {
        this.paths = paths;
        const readablePath = paths.find(path => path.readable);
        if (readablePath) this.selectPath(readablePath.id);
        else this.loadError = true;
      },
      error: () => { this.loadError = true; }
    });
  }

  get allTracksLoaded(): boolean {
    return this.totalTracks > 0 && this.tracks.length >= this.totalTracks;
  }

  loadNextPage(): void {
    if (this.currentView !== 'folder') return;
    if (this.allTracksLoaded) return;
    if (this.loadingPage || this.pageLoading) return;
    if (this.selectedPathId === null) return;
    if (this.searchQuery.trim()) return; // búsqueda activa: no paginar

    this.loadingPage = true;
    const nextPage = this.currentPage + 1;
    this.musicService.browse(this.selectedPathId, this.currentSubPath, nextPage, this.PAGE_SIZE).subscribe({
      next: result => {
        this.items = [...this.items, ...result.items];
        this.totalTracks = result.totalTracks;
        this.currentPage = nextPage;
        this.loadingPage = false;
        // Buscar portadas solo para las pistas recién cargadas (no repetir las anteriores)
        result.items
          .filter((t: MusicMetadataDto) => !this.musicService.hasCoverToShow(t))
          .forEach((t: MusicMetadataDto) => this.musicService.fetchCoverIfNeeded(t));
      },
      error: () => { this.loadingPage = false; }
    });
  }

  // Carga todas las páginas restantes (usado cuando el usuario busca)
  private loadAllRemainingPages(): void {
    if (this.currentView !== 'folder') return;
    if (this.allTracksLoaded) return;
    if (this.loadingAllPages) return; // ya hay una cadena en curso, no lanzar otra
    if (this.selectedPathId === null) return;

    this.loadingAllPages = true;
    const startPage = this.currentPage + 1;

    const fetchNext = (page: number) => {
      this.musicService.browse(this.selectedPathId!, this.currentSubPath, page, this.PAGE_SIZE).subscribe({
        next: result => {
          // Deduplicar: solo añadir items cuyo path no esté ya en this.items
          const existingPaths = new Set(this.items.map(i => i.path));
          const newItems = result.items.filter((i: any) => !existingPaths.has(i.path));
          this.items = [...this.items, ...newItems];
          this.totalTracks = result.totalTracks;
          this.currentPage = page;
          if (this.tracks.length < this.totalTracks) {
            fetchNext(page + 1);
          } else {
            this.loadingAllPages = false;
          }
        },
        error: () => { this.loadingAllPages = false; }
      });
    };
    fetchNext(startPage);
  }

  navigate(item: MusicMetadataDto) {
    if (!item.directory) return;
    this.pushNav();
    this.currentSubPath = item.path;
    this.searchQuery = '';
    this.searchResults = null;
    this.applyUiPrefsForCurrentContext();
    this.load();
  }

  goUp() {
    if (!this.currentSubPath || this.currentView !== 'folder') return;
    this.pushNav();
    const parts = this.currentSubPath.split(/[/\\]/).filter(Boolean);
    parts.pop();
    this.currentSubPath = parts.join('/');
    this.searchQuery = '';
    this.searchResults = null;
    this.applyUiPrefsForCurrentContext();
    this.load();
  }

  get isRoot() { return !this.currentSubPath || this.currentView !== 'folder'; }

  get folders(): MusicMetadataDto[] { return this.items.filter(i => i.directory); }
  get tracks():  MusicMetadataDto[] { return this.items.filter(i => !i.directory); }

  get filteredFolders(): MusicMetadataDto[] {
    if (this.searchQuery.trim()) return [];
    return this.folders;
  }

  get filteredTracks(): MusicMetadataDto[] {
    if (this.searchResults !== null) return this.searchResults;
    return this.tracks;
  }

  onSearchChange(): void {
    clearTimeout(this.searchDebounce);
    if (!this.searchQuery.trim()) {
      this.searchRequestId++;
      this.searchSub?.unsubscribe();
      this.searchResults = null;
      this.searchLoading = false;
      return;
    }
    this.searchLoading = true;
    this.searchDebounce = setTimeout(() => this.runSearch(), 400);
  }

  private runSearch(): void {
    if (!this.selectedPathId || !this.searchQuery.trim()) return;
    const subPath = this.currentSubPath || undefined;
    const requestId = ++this.searchRequestId;
    this.searchSub?.unsubscribe();
    this.searchSub = this.musicService.search(this.selectedPathId, subPath, this.searchQuery.trim()).subscribe({
      next: (results: MusicMetadataDto[]) => {
        if (requestId !== this.searchRequestId) return;
        this.searchResults = results;
        this.searchLoading = false;
        results.filter((t: MusicMetadataDto) => !this.musicService.hasCoverToShow(t))
               .forEach((t: MusicMetadataDto) => this.musicService.fetchCoverIfNeeded(t));
      },
      error: () => {
        if (requestId === this.searchRequestId) this.searchLoading = false;
      }
    });
  }

  get breadcrumbs(): string[] {
    if (!this.currentSubPath) return [];
    return this.currentSubPath.split(/[/\\]/).filter(Boolean);
  }

  get headerGradient(): string {
    const palettes = [
      'linear-gradient(180deg, #1a3a2a 0%, #121212 100%)',
      'linear-gradient(180deg, #2d1b69 0%, #121212 100%)',
      'linear-gradient(180deg, #4a1942 0%, #121212 100%)',
      'linear-gradient(180deg, #1a2a4a 0%, #121212 100%)',
      'linear-gradient(180deg, #3a2a10 0%, #121212 100%)',
    ];
    let idx = 0;
    if (this.currentView === 'liked') idx = 1;
    else if (this.currentView === 'history') idx = 2;
    else if (this.currentView === 'folder') idx = (this.selectedPathId ?? 0) % palettes.length;

    return palettes[idx];
  }

  getPathName(pathId: number | null): string {
    return this.paths.find(p => p.id === pathId)?.name ?? this.translate.instant('MUSIC.SIDEBAR_LIBRARY');
  }

  get currentFolderName(): string {
    if (this.currentView === 'home') return this.translate.instant('MUSIC.VIEW_HOME');
    if (this.currentView === 'liked') return this.translate.instant('MUSIC.VIEW_LIKED');
    if (this.currentView === 'history') return this.translate.instant('MUSIC.VIEW_HISTORY');
    if (this.currentView === 'playlist') return this.selectedPlaylist?.name ?? 'Playlist';
    
    if (!this.currentSubPath) {
      return this.paths.find(p => p.id === this.selectedPathId)?.name ?? this.translate.instant('MUSIC.SIDEBAR_LIBRARY');
    }
    const parts = this.currentSubPath.split(/[/\\]/).filter(Boolean);
    return parts[parts.length - 1] || this.translate.instant('MUSIC.SIDEBAR_LIBRARY');
  }

  formatBytes(bytes?: number | null): string {
    if (!bytes || bytes <= 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex++;
    }
    return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
  }

  get heroPrimaryMeta(): string {
    const track = this.state?.currentTrack;
    if (track?.artist) return track.artist;
    if (this.currentView === 'liked') return this.translate.instant('MUSIC.VIEW_LIKED');
    if (this.currentView === 'history') return this.translate.instant('MUSIC.VIEW_HISTORY');
    return this.getPathName(this.selectedPathId);
  }

  get heroSecondaryMeta(): string {
    const track = this.state?.currentTrack;
    if (track?.album) return track.album;
    if (this.currentSubPath) return this.currentSubPath;
    return this.translate.instant('MUSIC.SIDEBAR_LIBRARY');
  }

  sortLikedBy(sort: 'date' | 'title' | 'artist') {
    this.likedSortBy = sort;
    if (this.currentView === 'liked') this.load();
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  playTrack(track: MusicMetadataDto) {
    if (track.available === false) return;
    const pid = track.nasPathId ?? this.selectedPathId;
    if (pid === null || pid === undefined) return;
    const queueTracks = this.filteredTracks.filter(t => t.available !== false);
    const idx = queueTracks.findIndex(t => t.path === track.path && t.nasPathId === track.nasPathId);
    this.musicService.setQueue(pid, queueTracks, Math.max(0, idx));
  }

  isCurrentTrack(track: MusicMetadataDto): boolean {
    return this.state?.currentTrack?.path === track.path;
  }


  // ── Cover art & Interactions ──────────────────────────────────────────────

  coverUrl(track: MusicMetadataDto): string {
    const pid = track.nasPathId ?? ((this.state?.currentTrack?.path === track.path && this.state?.pathId)
                ? this.state.pathId
                : this.selectedPathId);
    if (pid === null || pid === undefined) return '';
    return this.musicService.getCoverUrlWithCache(pid, track.path);
  }
  
  folderCoverUrl(folder: MusicMetadataDto): string {
    if (this.selectedPathId == null) return '';
    return this.musicService.getFolderCoverUrl(this.selectedPathId, folder.path);
  }

  folderCoverError(event: Event) {
    // On 404, hide the broken image and let CSS fallback show
    const img = event.target as HTMLImageElement;
    if (img) img.style.display = 'none';
  }

  hasCoverToShow(track: MusicMetadataDto): boolean {
    if (this.brokenCoverPaths.has(track.path)) return false;
    return this.musicService.hasCoverToShow(track) || this.currentView !== 'folder';
  }

  onTrackCoverError(e: Event, track: MusicMetadataDto): void {
    const img = e.target as HTMLImageElement;
    if (img) img.style.display = 'none';
    this.brokenCoverPaths.add(track.path);
    // La portada falló (corrupta, formato no soportado, URL caducada, etc.)
    // Limpiar la cache para que fetchCoverIfNeeded intente buscar de nuevo
    track.hasCover = false;
    this.musicService.coverOverrideMap.delete(track.path);
    this.musicService.fetchCoverIfNeeded(track);
  }

  playerHasCover(): boolean {
    const t = this.state?.currentTrack;
    return !!t && this.musicService.hasCoverToShow(t);
  }

  playerCoverUrl(): string {
    const t = this.state?.currentTrack;
    if (!t || !this.state?.pathId) return '';
    return this.musicService.getCoverUrlWithCache(this.state.pathId, t.path);
  }

  toggleLike(e: Event, track: MusicMetadataDto) {
    e.stopPropagation();
    const pid = track.nasPathId ?? this.selectedPathId;
    if (pid === null || pid === undefined) return;

    // Optimistic update: toggle immediately for instant visual feedback
    const wasLiked = this.isLiked(track);
    if (wasLiked) {
      this.likedItems = this.likedItems.filter(f => !(f.trackPath === track.path && f.nasPathId === pid));
    } else {
      this.likedItems = [...this.likedItems, { trackPath: track.path, nasPathId: pid }];
    }

    this.musicService.toggleFavorite(track.path, track.title || track.name, track.artist || '', track.album || '', pid)
      .subscribe({
        next: (res: any) => {
          // Sync final state with server response
          const nowLiked = this.isLiked(track);
          if (res.isFavorite && !nowLiked) {
            this.likedItems = [...this.likedItems, { trackPath: track.path, nasPathId: pid }];
          } else if (!res.isFavorite && nowLiked) {
            this.likedItems = this.likedItems.filter(f => !(f.trackPath === track.path && f.nasPathId === pid));
          }
          if (this.currentView === 'liked') this.load();
        },
        error: () => {
          // Rollback optimistic update on error
          if (wasLiked) {
            this.likedItems = [...this.likedItems, { trackPath: track.path, nasPathId: pid }];
          } else {
            this.likedItems = this.likedItems.filter(f => !(f.trackPath === track.path && f.nasPathId === pid));
          }
        }
      });
  }

  isLiked(track: MusicMetadataDto): boolean {
    const pid = track.nasPathId ?? this.selectedPathId;
    if (pid === null || pid === undefined) return false;
    return this.likedItems.some(f => f.trackPath === track.path && Number(f.nasPathId) === Number(pid));
  }

  private fetchCoversForVisible() {
    this.tracks.filter(t => !this.musicService.hasCoverToShow(t)).slice(0, 60).forEach(t => this.musicService.fetchCoverIfNeeded(t));
  }

  // ── Cover scan ────────────────────────────────────────────────────────────

  async scanCovers(): Promise<void> {
    const tracksToScan = this.filteredTracks.filter(t => !this.musicService.hasCoverToShow(t));
    if (tracksToScan.length === 0) {
      // All tracks already have covers — force re-scan by fetching all
      const all = this.filteredTracks;
      if (all.length === 0) return;
      this.coverScanActive = true;
      for (let i = 0; i < all.length; i++) {
        this.coverScanProgress = `${i + 1}/${all.length}`;
        this.musicService.fetchCoverIfNeeded(all[i]);
        await this.delay(400);
      }
      this.coverScanActive = false;
      this.coverScanProgress = '';
      return;
    }

    this.coverScanActive = true;
    for (let i = 0; i < tracksToScan.length; i++) {
      this.coverScanProgress = `${i + 1}/${tracksToScan.length}`;
      this.musicService.fetchCoverIfNeeded(tracksToScan[i]);
      await this.delay(400);
    }
    this.coverScanActive = false;
    this.coverScanProgress = '';
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // ── Edit mode ─────────────────────────────────────────────────────────────

  get canEdit(): boolean {
    return this.authService.canManageNas();
  }

  toggleEditMode(): void {
    if (!this.canEdit) return;
    this.editMode = !this.editMode;
    this.activeMenuPath = null;
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    this.activeMenuPath = null;
    this.settingsOpen = false;
  }

  @HostListener('document:mousemove', ['$event'])
  onDocumentMouseMove(event: MouseEvent): void {
    if (!this.sidebarResizing) return;
    const nextWidth = this.clampSidebarWidth(event.clientX);
    this.sidebarCollapsed = nextWidth <= 110;
    this.sidebarWidth = nextWidth;
  }

  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    if (!this.sidebarResizing) return;
    this.sidebarResizing = false;
    this.saveSidebarPrefs();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.updateViewportState();
  }

  toggleMenu(e: Event, item: MusicMetadataDto): void {
    e.stopPropagation();
    this.activeMenuPath = this.activeMenuPath === item.path ? null : item.path;
  }

  openRename(e: Event, item: MusicMetadataDto): void {
    e.stopPropagation();
    if (!this.canEdit) return;
    this.activeMenuPath = null;
    // For files, strip extension from the display name so the user edits only the stem;
    // the backend always preserves the original extension automatically.
    let displayName = item.name;
    if (!item.directory) {
      const dot = item.name.lastIndexOf('.');
      displayName = dot > 0 ? item.name.substring(0, dot) : item.name;
    }
    this.dialog = { type: 'rename', item, value: displayName, title: '', artist: '', album: '', year: '', loading: false, error: '' };
  }

  openDelete(e: Event, item: MusicMetadataDto): void {
    e.stopPropagation();
    if (!this.canEdit) return;
    this.activeMenuPath = null;
    this.dialog = { type: 'delete', item, value: '', title: '', artist: '', album: '', year: '', loading: false, error: '' };
  }

  openMove(e: Event, item: MusicMetadataDto): void {
    e.stopPropagation();
    if (!this.canEdit) return;
    this.activeMenuPath = null;
    this.dialog = { type: 'move', item, value: this.currentSubPath, title: '', artist: '', album: '', year: '', loading: false, error: '' };
  }

  openMetadata(e: Event, track: MusicMetadataDto): void {
    e.stopPropagation();
    if (!this.canEdit) return;
    this.activeMenuPath = null;
    this.dialog = { type: 'metadata', item: track, value: '', title: track.title || track.name, artist: track.artist || '', album: (track as any).album || '', year: (track as any).year || '', loading: false, error: '' };
  }

  openCreateFolder(): void {
    if (!this.canEdit) return;
    this.dialog = { type: 'createFolder', item: null, value: '', title: '', artist: '', album: '', year: '', loading: false, error: '' };
  }

  openCover(e: Event, folder: MusicMetadataDto): void {
    e.stopPropagation();
    if (!this.canEdit) return;
    this.activeMenuPath = null;
    this.dialog = { type: 'cover', item: folder, value: '', title: '', artist: '', album: '', year: '', loading: false, error: '' };
  }

  closeDialog(): void {
    this.dialog = { type: null, item: null, value: '', title: '', artist: '', album: '', year: '', loading: false, error: '' };
  }

  // ── AcoustID fingerprint ──────────────────────────────────────────────────

  fingerprintingPaths = new Set<string>();
  fingerprintResults = new Map<string, { found: boolean; msg: string }>();

  fingerprintTrack(e: Event, track: MusicMetadataDto): void {
    e.stopPropagation();
    if (!this.canEdit) return;
    this.activeMenuPath = null;
    const pid = this.selectedPathId!;
    this.fingerprintingPaths.add(track.path);
    this.musicService.fingerprintTrack(pid, track.path).subscribe({
      next: (r: any) => {
        this.fingerprintingPaths.delete(track.path);
        if (r.found) {
          if (r.title)  track.title  = r.title;
          if (r.artist) track.artist = r.artist;
          if (r.album)  (track as any).album = r.album;
          if (r.coverEmbedded) {
            track.hasCover = true;
            this.musicService.coverOverrideMap?.delete(track.path);
          }
          const parts = [];
          if (r.tagsUpdated)    parts.push(this.translate.instant('NAS.FINGERPRINT_UPDATED'));
          if (r.coverEmbedded)  parts.push(this.translate.instant('NAS.FINGERPRINT_COVER_ADDED'));
          const msg = parts.length ? `✅ ${parts.join(', ')}` : this.translate.instant('NAS.FINGERPRINT_IDENTIFIED');
          this.fingerprintResults.set(track.path, { found: true, msg });
        } else {
          this.fingerprintResults.set(track.path, { found: false, msg: r.error || this.translate.instant('NAS.FINGERPRINT_NOT_FOUND') });
        }
        setTimeout(() => this.fingerprintResults.delete(track.path), 4000);
      },
      error: () => {
        this.fingerprintingPaths.delete(track.path);
        this.fingerprintResults.set(track.path, { found: false, msg: '❌ ' + this.translate.instant('CHAT.ERROR') });
        setTimeout(() => this.fingerprintResults.delete(track.path), 4000);
      }
    });
  }

  confirmRename(): void {
    if (!this.canEdit) return;
    const item = this.dialog.item!;
    const pid = (item.nasPathId != null ? item.nasPathId : this.selectedPathId)!;
    if (!this.dialog.value.trim()) return;
    this.dialog.loading = true;
    this.nasService.rename(pid, item.path, this.dialog.value.trim()).subscribe({
      next: () => { this.invalidateCurrentBrowseCache(); this.closeDialog(); this.load(); },
      error: (err: any) => { this.dialog.loading = false; this.dialog.error = err.error?.error || this.translate.instant('NAS.ERROR_RENAME'); }
    });
  }

  confirmDelete(): void {
    if (!this.canEdit) return;
    const item = this.dialog.item!;
    const pid = (item.nasPathId != null ? item.nasPathId : this.selectedPathId)!;
    this.dialog.loading = true;
    this.nasService.deleteFile(pid, item.path).subscribe({
      next: () => { this.invalidateCurrentBrowseCache(); this.closeDialog(); this.load(); },
      error: (err: any) => { this.dialog.loading = false; this.dialog.error = err.error?.error || this.translate.instant('NAS.ERROR_DELETE'); }
    });
  }

  confirmMove(): void {
    if (!this.canEdit) return;
    const item = this.dialog.item!;
    const pid = (item.nasPathId != null ? item.nasPathId : this.selectedPathId)!;
    this.dialog.loading = true;
    this.nasService.move(pid, item.path, this.dialog.value.trim()).subscribe({
      next: () => { this.invalidateCurrentBrowseCache(); this.closeDialog(); this.load(); },
      error: (err: any) => { this.dialog.loading = false; this.dialog.error = err.error?.error || this.translate.instant('NAS.ERROR_MOVE'); }
    });
  }

  confirmMetadata(): void {
    if (!this.canEdit) return;
    const track = this.dialog.item!;
    const pid = (track.nasPathId != null ? track.nasPathId : this.selectedPathId)!;
    this.dialog.loading = true;
    this.nasService.updateMetadata(pid, track.path, this.dialog.title, this.dialog.artist, this.dialog.album, this.dialog.year).subscribe({
      next: () => { this.invalidateCurrentBrowseCache(); this.closeDialog(); this.load(); },
      error: (err: any) => { this.dialog.loading = false; this.dialog.error = err.error?.error || this.translate.instant('NAS.ERROR_METADATA'); }
    });
  }

  confirmCreateFolder(): void {
    if (!this.canEdit) return;
    if (!this.selectedPathId || !this.dialog.value.trim()) return;
    this.dialog.loading = true;
    this.nasService.mkdir(this.selectedPathId, this.dialog.value.trim(), this.currentSubPath).subscribe({
      next: () => { this.invalidateCurrentBrowseCache(); this.closeDialog(); this.load(); },
      error: (err: any) => { this.dialog.loading = false; this.dialog.error = err.error?.error || this.translate.instant('NAS.ERROR_CREATE_FOLDER'); }
    });
  }

  onCoverFileSelected(e: Event): void {
    if (!this.canEdit) return;
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.dialog.item) return;
    const pid = (this.dialog.item.nasPathId != null ? this.dialog.item.nasPathId : this.selectedPathId)!;
    const folderPath = this.dialog.item.path;
    this.dialog.loading = true;
    this.nasService.uploadFolderCover(pid, folderPath, file).subscribe({
      next: () => {
        this.musicService.invalidateFolderCover(pid, folderPath);
        this.invalidateCurrentBrowseCache();
        this.closeDialog();
        this.load();
      },
      error: (err: any) => { this.dialog.loading = false; this.dialog.error = err.error?.error || this.translate.instant('NAS.ERROR_UPLOAD'); }
    });
  }

  // ── Playlists in library ─────────────────────────────────────────────────

  loadPlaylists(): void {
    this.musicService.getPlaylists().subscribe(pls => this.playlists = pls);
  }

  openPlaylistView(pl: any): void {
    this.closeMobileMenu();
    this.pushNav();
    this.currentView = 'playlist';
    this.selectedPlaylist = pl;
    this.searchQuery = '';
    this.searchResults = null;
    this.applyUiPrefsForCurrentContext();
    const tracks = (pl.tracks ?? []).map((t: any) => ({
      name: t.title, path: t.trackPath, title: t.title, artist: t.artist,
      album: t.album, hasCover: false, directory: false, nasPathId: t.nasPathId,
      duration: t.durationSeconds ?? 0, size: 0, format: '', lastModified: '', bpm: 0,
      source: t.source || 'nas', available: t.available
    } as MusicMetadataDto));
    this.items = tracks;
    this.totalTracks = tracks.length;
    tracks.slice(0, 30).forEach((t: MusicMetadataDto) => this.musicService.fetchCoverIfNeeded(t));
  }

  openPlaylistPicker(e: Event, track: MusicMetadataDto | null, folder?: MusicMetadataDto): void {
    e.stopPropagation();
    this.playlistPicker = { open: true, track: track ?? null, folder: folder ?? null };
  }

  closePlaylistPicker(): void {
    this.playlistPicker = { open: false, track: null, folder: null };
  }

  addToPlaylistQuick(pl: any): void {
    if (this.playlistPicker.folder) {
      this.addFolderToPlaylistQuick(pl, this.playlistPicker.folder);
    } else if (this.playlistPicker.track) {
      const track = this.playlistPicker.track;
      const pid = track.nasPathId ?? this.selectedPathId;
      if (pid == null || this.isPickerTrackInPlaylist(pl)) return;
      this.musicService.addTrackToPlaylist(pl.id, track, pid).subscribe(() => this.loadPlaylists());
      this.closePlaylistPicker();
    }
  }

  isPickerTrackInPlaylist(pl: any): boolean {
    const track = this.playlistPicker.track;
    if (!pl || !track) return false;
    const pid = track.nasPathId ?? this.selectedPathId;
    return (pl.tracks ?? []).some((t: any) => t.trackPath === track.path && (pid == null || t.nasPathId === pid));
  }

  createPlaylistAndAdd(): void {
    const name = window.prompt('Nombre de la nueva playlist:')?.trim();
    if (!name) return;
    this.musicService.createPlaylist(name).subscribe((pl: any) => {
      this.playlists = [...this.playlists, pl];
      this.addToPlaylistQuick(pl);
    });
  }

  private addFolderToPlaylistQuick(pl: any, folder: MusicMetadataDto): void {
    const pid = this.selectedPathId;
    if (pid == null) return;
    this.closePlaylistPicker();
    this.musicService.browse(pid, folder.path, 0, 200).subscribe(result => {
      const tracksToAdd = result.items.filter((t: MusicMetadataDto) => !t.directory);
      tracksToAdd.forEach((t: MusicMetadataDto) => {
        this.musicService.addTrackToPlaylist(pl.id, t, t.nasPathId ?? pid).subscribe();
      });
      setTimeout(() => this.loadPlaylists(), 600);
    });
  }

  // ── Favorite folders ─────────────────────────────────────────────────────

  loadFavoriteFolders(): void {
    try {
      const stored = localStorage.getItem('nas_fav_folders');
      this.favoriteFolders = stored ? JSON.parse(stored) : [];
    } catch { this.favoriteFolders = []; }
  }

  saveFavoriteFolders(): void {
    localStorage.setItem('nas_fav_folders', JSON.stringify(this.favoriteFolders));
  }

  isFolderFav(folder: MusicMetadataDto): boolean {
    const pid = this.selectedPathId;
    return this.favoriteFolders.some(f => f.pathId === pid && f.subPath === folder.path);
  }

  toggleFolderFav(e: Event, folder: MusicMetadataDto): void {
    e.stopPropagation();
    const pid = this.selectedPathId;
    if (pid === null) return;
    if (this.isFolderFav(folder)) {
      this.favoriteFolders = this.favoriteFolders.filter(f => !(f.pathId === pid && f.subPath === folder.path));
    } else {
      this.favoriteFolders = [...this.favoriteFolders, { pathId: pid, subPath: folder.path, name: folder.name }];
    }
    this.saveFavoriteFolders();
  }

  removeFolderFav(e: Event, fav: { pathId: number; subPath: string; name: string }): void {
    e.stopPropagation();
    this.favoriteFolders = this.favoriteFolders.filter(f => !(f.pathId === fav.pathId && f.subPath === fav.subPath));
    this.saveFavoriteFolders();
  }

  navigateToFavFolder(fav: { pathId: number; subPath: string; name: string }): void {
    this.pushNav();
    this.currentView = 'folder';
    this.selectedPathId = fav.pathId;
    this.currentSubPath = fav.subPath;
    this.searchQuery = '';
    this.searchResults = null;
    this.closeMobileMenu();
    this.applyUiPrefsForCurrentContext();
    this.load();
  }

  favFolderCoverUrl(fav: { pathId: number; subPath: string }): string {
    return this.musicService.getFolderCoverUrl(fav.pathId, fav.subPath);
  }

  folderFallbackGradient(folder: MusicMetadataDto): string {
    const gradients = [
      'linear-gradient(135deg, #1a3a2a 0%, #2d5a3d 100%)',
      'linear-gradient(135deg, #2d1b69 0%, #4a2f8f 100%)',
      'linear-gradient(135deg, #4a1942 0%, #7b2960 100%)',
      'linear-gradient(135deg, #1a2a4a 0%, #2d4a7a 100%)',
      'linear-gradient(135deg, #3a2a10 0%, #6b4a1a 100%)',
      'linear-gradient(135deg, #1a3a3a 0%, #2d6060 100%)',
      'linear-gradient(135deg, #3a1a1a 0%, #6b2d2d 100%)',
      'linear-gradient(135deg, #2a3a1a 0%, #4a6b2d 100%)',
      'linear-gradient(135deg, #3a1a3a 0%, #6b2d6b 100%)',
      'linear-gradient(135deg, #1a1a3a 0%, #2d2d6b 100%)',
    ];
    let hash = 0;
    for (let i = 0; i < folder.name.length; i++) {
      hash = ((hash << 5) - hash) + folder.name.charCodeAt(i);
      hash |= 0;
    }
    return gradients[Math.abs(hash) % gradients.length];
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  get progressPct(): number {
    const s = this.state;
    return s && s.duration > 0 ? (s.currentTime / s.duration) * 100 : 0;
  }

  get playerVolume(): number {
    return this.state?.volume ?? 1;
  }

  seekFromClick(e: MouseEvent, el: HTMLElement) {
    if (!this.state?.duration) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    this.musicService.mainPlayer.seek(pct * this.state.duration);
  }

  setPlayerVolume(e: Event) {
    const v = +(e.target as HTMLInputElement).value / 100;
    this.musicService.mainPlayer.setVolume(v);
  }

  fmt(seconds: number): string {
    if (!seconds || seconds <= 0) return '—';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  fmtClass(format: string): string {
    return (format || '').toLowerCase();
  }


  repeatIcon(): string {
    if (this.repeat === 'one') return 'repeat1';
    if (this.repeat === 'all') return 'repeatAll';
    return 'none';
  }

  // ── Upload ────────────────────────────────────────────────────────────────

  onUploadFilesSelected(event: Event): void {
    if (!this.canEdit) return;
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.selectedPathId === null) return;
    this.startUpload(files, undefined);
  }

  onUploadFolderSelected(event: Event): void {
    if (!this.canEdit) return;
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.selectedPathId === null) return;
    // webkitRelativePath gives e.g. "Beatles/Abbey Road/01-Come Together.mp3"
    const relativePaths = files.map(f => (f as any).webkitRelativePath || f.name);
    this.startUpload(files, relativePaths);
  }

  private startUpload(files: File[], relativePaths?: string[]): void {
    if (!this.canEdit) return;
    this.uploadState = { active: true, progress: 0, status: 'uploading', results: [], totalFiles: files.length };

    this.uploadSub = this.nasService.uploadFiles(
      this.selectedPathId!, this.currentSubPath || undefined, files, relativePaths
    ).subscribe({
      next: (ev: any) => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) {
          this.uploadState.progress = Math.round(100 * ev.loaded / ev.total);
        } else if (ev.type === HttpEventType.Response) {
          const results = ev.body as any[];
          this.uploadState.status = results.some((r: any) => r.status === 'error') ? 'error' : 'done';
          this.uploadState.results = results;
          this.uploadState.progress = 100;
          this.invalidateCurrentBrowseCache();
          this.load();
        }
      },
      error: (err: any) => {
        this.uploadState.status = 'error';
        this.uploadState.results = [{ name: 'Upload', status: 'error', message: err.error?.error || this.translate.instant('NAS.ERROR_UPLOAD') }];
      }
    });
  }

  cancelUpload(): void {
    this.uploadSub?.unsubscribe();
    this.uploadState = { active: false, progress: 0, status: 'idle', results: [], totalFiles: 0 };
  }

  closeUploadPanel(): void {
    this.uploadState = { active: false, progress: 0, status: 'idle', results: [], totalFiles: 0 };
  }

  private invalidateCurrentBrowseCache(): void {
    if (this.selectedPathId == null) {
      this.musicService.invalidateBrowseCache();
      return;
    }
    this.musicService.invalidateBrowseCache(this.selectedPathId, this.currentSubPath);
  }

  // ── Download ──────────────────────────────────────────────────────────────

  openCopyModal(e: Event, track: MusicMetadataDto): void {
    e.stopPropagation();
    this.copyModal = { open: true, track, copying: false, error: '', success: false };
  }

  closeCopyModal(): void {
    this.copyModal = { open: false, track: null, copying: false, error: '', success: false };
  }

  onCopyDestinationSelected(dest: { pathId: number; subPath: string }): void {
    if (!this.copyModal.track) return;
    const track = this.copyModal.track;
    const pid = track.nasPathId ?? this.selectedPathId;
    if (pid === null) return;
    this.copyModal.copying = true;
    this.copyModal.error = '';
    this.nasService.copyFile(pid, track.path, dest.pathId, dest.subPath).subscribe({
      next: () => {
        this.copyModal.copying = false;
        this.copyModal.success = true;
        setTimeout(() => this.closeCopyModal(), 1500);
      },
      error: (err) => {
        this.copyModal.copying = false;
        this.copyModal.error = err.error?.error || this.translate.instant('NAS.ERROR_COPY');
      }
    });
  }

  downloadTrack(e: Event, track: MusicMetadataDto): void {
    e.stopPropagation();
    const pid = track.nasPathId ?? this.selectedPathId;
    if (pid === null) return;
    this.downloadingPaths.add(track.path);
    this.nasService.downloadFile(pid, track.path).subscribe({
      next: (blob) => {
        this.triggerBlobDownload(blob, track.name);
        this.downloadingPaths.delete(track.path);
      },
      error: () => this.downloadingPaths.delete(track.path)
    });
  }

  downloadFolder(e: Event, folder: MusicMetadataDto): void {
    e.stopPropagation();
    if (this.selectedPathId === null) return;
    this.downloadingPaths.add(folder.path);
    this.nasService.downloadFolderZip(this.selectedPathId, folder.path).subscribe({
      next: (blob) => {
        this.triggerBlobDownload(blob, folder.name + '.zip');
        this.downloadingPaths.delete(folder.path);
      },
      error: () => this.downloadingPaths.delete(folder.path)
    });
  }

  isDownloading(path: string): boolean {
    return this.downloadingPaths.has(path);
  }

  // ── YouTube → NAS ─────────────────────────────────────────────────────────

  toggleYtPanel(): void {
    this.ytPanel = !this.ytPanel;
    if (!this.ytPanel) { this.ytResults = []; this.ytQuery = ''; }
  }

  searchYouTube(): void {
    if (!this.ytQuery.trim()) return;
    this.ytSearching = true;
    this.ytResults = [];
    this.musicService.searchYouTube(this.ytQuery.trim(), 10).subscribe({
      next: (res: any) => { this.ytResults = res?.items || []; this.ytSearching = false; },
      error: () => { this.ytSearching = false; }
    });
  }

  downloadYtToNas(video: any): void {
    if (!this.selectedPathId) return;
    const vid = video.id?.videoId || video.id;
    const title = video.snippet?.title || vid;
    this.ytDownloadingIds.add(vid);
    this.musicService.ytDlpQueue(vid, title, this.selectedPathId, this.currentSubPath, this.ytFormat).subscribe({
      next: () => {
        this.ytDownloadingIds.delete(vid);
        this.startPollJobs();
      },
      error: () => this.ytDownloadingIds.delete(vid)
    });
  }

  isYtDownloading(video: any): boolean {
    return this.ytDownloadingIds.has(video.id?.videoId || video.id);
  }

  ytThumbnail(video: any): string {
    const id = video.id?.videoId || video.id;
    return `https://img.youtube.com/vi/${id}/mqdefault.jpg`;
  }

  // ── Downloads polling ─────────────────────────────────────────────────────

  startPollJobs(): void {
    if (this.pollInterval) return;
    this.pollInterval = setInterval(() => this.pollJobs(), 2500);
    this.pollJobs();
  }

  stopPollJobs(): void {
    clearInterval(this.pollInterval);
    this.pollInterval = undefined;
  }

  private pollJobs(): void {
    this.musicService.ytDlpActiveJobs().subscribe({
      next: (jobs: any[]) => {
        this.ytJobs = jobs;
        const hasActive = jobs.some(j => j.status === 'QUEUED' || j.status === 'RUNNING');
        if (!hasActive) this.stopPollJobs();
        // Auto-refresh folder when a new job finishes in current location
        jobs.filter(j => j.status === 'DONE' && !this.completedJobIds.has(j.jobId)).forEach(j => {
          this.completedJobIds.add(j.jobId);
          if (j.nasPathId === this.selectedPathId && (j.subPath || '') === (this.currentSubPath || '')) {
            this.load();
          }
        });
      },
      error: () => this.stopPollJobs()
    });
  }

  closeJobsPanel(): void {
    this.ytJobs = this.ytJobs.filter(j => j.status === 'RUNNING' || j.status === 'QUEUED');
    if (!this.ytJobs.length) this.stopPollJobs();
  }

  jobStatusLabel(job: any): string {
    if (job.status === 'QUEUED') return this.translate.instant('QUEUE.STATUS_PENDING');
    if (job.status === 'RUNNING') return `${job.progress}%`;
    if (job.status === 'DONE') return this.translate.instant('QUEUE.STATUS_DONE') + ' ✓';
    return this.translate.instant('CHAT.ERROR');
  }

  private triggerBlobDownload(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── Listen Now / Top Artists ──────────────────────────────────────────────

  lmLoadMusicSections(paths: NasPath[]) {
    const path = paths.find(p => p.readable);
    if (!path) return;
    const pathId = path.id;
    this.lmMusicLoading = true;
    this.lmHomeError = false;
    this.subs.push(forkJoin({
      history: this.musicService.getHistory(24).pipe(catchError(() => of([]))),
      overview: this.musicService.getFullLibraryOverview(pathId),
      profiles: this.musicService.getArtistProfiles().pipe(catchError(() => of([]))),
      recent: this.musicService.getRecentTracks(pathId, 12).pipe(catchError(() => of([]))),
      plays: this.musicService.getTopArtists(50).pipe(catchError(() => of([]))),
      favorites: this.musicService.getFavorites().pipe(catchError(() => of([]))),
      community: this.musicService.getCommunityDiscover(60).pipe(catchError(() => of({ topArtists: [], topTracks: [] }))),
    }).subscribe({
      next: ({ history, overview, profiles, recent, plays, favorites, community }) => {
        const tracks = (overview.tracks || []).filter(track => !track.directory && track.available !== false)
          .map(track => ({ ...track, nasPathId: track.nasPathId ?? pathId }));
        this.lmRecent = recent.filter(track => !track.directory && track.available !== false)
          .map(track => ({ ...track, nasPathId: track.nasPathId ?? pathId }));
        const albums = new Map<string, LibraryHomeAlbum>();
        tracks.forEach(track => {
          const album = track.album?.trim() || track.title || track.name;
          const key = `${track.nasPathId}:${album.toLocaleLowerCase()}:${(track.artist || '').toLocaleLowerCase()}`;
          const existing = albums.get(key);
          if (existing) existing.tracks!.push(track);
          else albums.set(key, { album, artist: track.artist, track, pathId: track.nasPathId!, tracks: [track] });
        });
        this.lmAlbums = Array.from(albums.values());
        const albumMap = new Map<string, any>();
        (history || []).forEach((h: any) => {
          const label = (h.album || h.title || '').trim();
          if (h.available === false || !label || !h.trackPath) return;
          const key = `${h.nasPathId ?? pathId}:${label.toLocaleLowerCase()}:${(h.artist || '').toLocaleLowerCase()}`;
          if (key && !albumMap.has(key)) {
            const t: MusicMetadataDto = { name: h.title, path: h.trackPath, directory: false, size: 0, lastModified: '', title: h.title, artist: h.artist, album: h.album, duration: 0, format: '', hasCover: false, bpm: 0, source: 'nas', nasPathId: h.nasPathId ?? pathId, available: h.available };
            albumMap.set(key, albums.get(key) ?? { album: h.album || h.title, artist: h.artist, track: t, pathId: h.nasPathId ?? pathId });
          }
        });
        albums.forEach((album, key) => { if (!albumMap.has(key)) albumMap.set(key, album); });
        this.lmListenNow = Array.from(albumMap.values()).slice(0, 8);

        const profileByKey = new Map<string, ArtistProfileDto>();
        profiles.forEach(p => {
          [p.name, ...(p.aliases || '').split(/[\n,]+/).map((a: string) => a.trim()).filter(Boolean)]
            .forEach(n => profileByKey.set(homeArtistKey(n), p));
        });
        const artistMap = new Map<string, any>();
        tracks.forEach(t => {
          homeArtistNames(t.artist || '').forEach(name => {
            const profile = profileByKey.get(homeArtistKey(name));
            const key = homeArtistKey(profile?.name || name);
            if (!artistMap.has(key)) {
              artistMap.set(key, { artist: profile?.name || name, pathId: t.nasPathId ?? pathId, tracks: [t], profile, imageUrl: profile?.imageUrl ? (profile.imageUrl.startsWith('http') ? profile.imageUrl : `${this.musicService.BASE}${profile.imageUrl}`) : undefined });
            } else {
              if (!artistMap.get(key).tracks.some((track: MusicMetadataDto) => track.path === t.path)) artistMap.get(key).tracks.push(t);
            }
          });
        });
        profiles.forEach(p => {
          const key = homeArtistKey(p.name);
          if (!artistMap.has(key)) artistMap.set(key, { artist: p.name, pathId, tracks: [], profile: p, imageUrl: p.imageUrl ? (p.imageUrl.startsWith('http') ? p.imageUrl : `${this.musicService.BASE}${p.imageUrl}`) : undefined });
        });
        const personalization = homePersonalization(this.authService.getCurrentUser?.()?.createdAt, history.length, plays, favorites.filter(track => track.available !== false).length);
        this.lmTopArtists = rankHomeArtists(Array.from(artistMap.values()), {
          plays, history, favorites, community: community.topArtists, ...personalization
        });
        this.lmMusicLoading = false;
        this.lmResolveAutoImages();
      },
      error: () => { this.lmMusicLoading = false; this.lmHomeError = true; }
    }));
  }

  private lmResolveAutoImages() {
    this.lmTopArtists.slice(0,14).filter(a => !a.imageUrl && a.tracks.length).forEach(a => {
      this.subs.push(this.musicService.getArtistImage(a.artist).subscribe({
        next: (r: any) => {
          if (r.found && r.imageUrl && !a.imageUrl) {
            a.autoImageUrl = r.imageUrl;
            this.lmTopArtists = [...this.lmTopArtists];
          }
        },
        error: () => {}
      }));
    });
  }

  private lmNormalizeKey(v: string): string {
    return (v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  lmCoverFor(t: MusicMetadataDto, pathId: number): string {
    return this.musicService.getCoverUrlWithCache(pathId, t.path, t.source);
  }

  lmPlayAlbum(card: { track: MusicMetadataDto; pathId: number; tracks?: MusicMetadataDto[] }) {
    const tracks = (card.tracks?.length ? card.tracks : [card.track]).filter(track => track.available !== false);
    if (tracks.length) this.musicService.setQueue(card.pathId, tracks, 0);
  }

  lmOpenArtist(artist: { artist: string; pathId: number; tracks: MusicMetadataDto[] }) {
    this.musicService.setQueue(artist.pathId, artist.tracks.length ? artist.tracks : [], 0);
  }

  lmScrollArtists(dir: 1 | -1) {
    const el = this.lmArtistsRowRef?.nativeElement;
    if (el) el.scrollBy({ left: dir * 220, behavior: 'smooth' });
  }
}
