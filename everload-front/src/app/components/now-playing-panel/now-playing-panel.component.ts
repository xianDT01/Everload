import { Component, OnInit, OnDestroy, AfterViewChecked, HostListener, ViewChild, ElementRef, ChangeDetectorRef } from '@angular/core';
import { HttpClient, HttpEvent, HttpEventType } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { EMPTY, forkJoin, Subscription, from, of, timer } from 'rxjs';
import { catchError, concatMap, exhaustMap, finalize, tap } from 'rxjs/operators';
import { ArtistProfileDto, MusicMetadataDto, MusicService, PlayerState } from '../../services/music.service';
import { NasPath, NasService } from '../../services/nas.service';
import { ChatGroupDto, ChatMessageDto, ChatService } from '../../services/chat.service';
import { AuthService } from '../../services/auth.service';
import { ApiBaseService } from '../../services/api-base.service';
import { TranslateService } from '@ngx-translate/core';
import { readWinampPresets, writeWinampPreset, WinampPreset } from './winamp-presets';
import { loadMessengerAppearance, MessengerAppearance, XpMessengerDirectoryComponent } from './xp-messenger-directory.component';
import { XpBalloon, XpBalloonQueue, PresenceWatch } from './xp-balloon.component';
import { XpWindowManager } from './xp-window-manager';
import { DeletedNote, readDeletedNotes, writeDeletedNotes } from './xp-recycle-notes';
import type { WinampSkin } from './winamp-skin';
import { normalizeXpSettings, readXpValue, writeXpValues, XpDesktopSettings } from './xp-desktop-settings';

type DesktopWindowTarget = 'player' | 'explorer' | 'manager' | 'messenger' | 'youtube' | 'browser' | 'minesweeper' | 'calculator' | 'notepad' | 'equalizer' | 'snake' | 'paint' | 'recycle' | 'rooms' | 'bpm' | `conversation-${number}`;
type DesktopIconId = 'explorer' | 'music' | 'manager' | 'player' | 'calculator' | 'notepad' | 'equalizer' | 'snake' | 'paint' | 'recycle' | 'rooms' | 'bpm' | 'xp' | 'messenger' | 'youtube' | 'browser' | 'minesweeper' | 'wallpaper' | 'settings';

interface WindowsYoutubeDownload {
  id: string;
  videoId: string;
  type: 'video' | 'music';
  status: 'downloading' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  filename?: string;
  error?: string;
}

interface MessengerConversationWindow {
  target: `conversation-${number}`;
  group: ChatGroupDto;
  position: { x: number; y: number };
  size: { width: number; height: number };
  minimized: boolean;
  maximized: boolean;
  buzzing?: boolean;
  restore?: { position: { x: number; y: number }; size: { width: number; height: number } };
}

interface MinesweeperCell {
  row: number;
  col: number;
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
}

interface NotepadFile {
  id: string;
  name: string;
  content: string;
  updatedAt: number;
}

interface BrowserFavorite {
  id: string;
  title: string;
  url: string;
}

interface MetadataReviewItem {
  track: MusicMetadataDto;
  pathId: number;
  reason: string;
  status: 'idle' | 'loading' | 'suggested' | 'saved' | 'rejected' | 'error';
  suggestion?: { title: string; artist: string; album: string; rawTitle?: string; channelName?: string };
}

interface ArtistReviewItem {
  artist: string;
  tracks: MusicMetadataDto[];
  profile?: ArtistProfileDto;
  imageUrl?: string;
  suggestionUrl?: string;
  status: 'idle' | 'loading' | 'suggested' | 'saved' | 'rejected' | 'error';
}

@Component({
  selector: 'app-now-playing-panel',
  templateUrl: './now-playing-panel.component.html',
  styleUrls: ['./now-playing-panel.component.css', './xp-messenger.css', './xp-desktop-chrome.css', './xp-desktop-retro.css', './winamp-classic.css']
})
export class NowPlayingPanelComponent implements OnInit, AfterViewChecked, OnDestroy {
  @ViewChild(XpMessengerDirectoryComponent) messengerDirectory?: XpMessengerDirectoryComponent;
  messengerConversations: MessengerConversationWindow[] = [];
  messengerAppearance: MessengerAppearance = { accent: '#245db5', background: '#f4f8ff' };
  private desktopHiddenWindows: DesktopWindowTarget[] = [];
  private messengerAccount: string | null = null;
  private readonly messengerBuzzTimers = new Set<ReturnType<typeof setTimeout>>();

  state: PlayerState | null = null;
  shuffle = false;
  repeat: 'none' | 'one' | 'all' = 'none';

  vizMode: 'bars' | 'wave' | 'scope' = 'bars';
  @ViewChild('panelCanvas') panelCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('desktopPanel') desktopPanel?: ElementRef<HTMLElement>;
  @ViewChild('waPresetMenu') waPresetMenu?: ElementRef<HTMLDetailsElement>;
  private panelRaf?: number;
  private panelPeaks: number[] = [];

  likedItems: any[] = [];
  readonly Math = Math;
  taskbarClock = '';
  desktopTrayPopup: 'network' | 'sound' | 'calendar' | null = null;
  desktopSessionSoundsEnabled = true;
  private readonly desktopSessionSoundsKey = 'everload.windows.sessionSounds';
  private desktopVolumeBeforeMute = 70;
  calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  readonly calendarWeekdays = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  desktopSelectedIcons = new Set<DesktopIconId>();
  desktopIconPositions: Record<DesktopIconId, { x: number; y: number }> = {
    explorer: { x: 18, y: 24 },
    music: { x: 18, y: 108 },
    manager: { x: 18, y: 192 },
    player: { x: 18, y: 276 },
    calculator: { x: 18, y: 360 },
    notepad: { x: 18, y: 444 },
    equalizer: { x: 18, y: 528 },
    snake: { x: 18, y: 570 },
    xp: { x: 118, y: 24 },
    messenger: { x: 118, y: 108 },
    youtube: { x: 118, y: 192 },
    browser: { x: 118, y: 276 },
    minesweeper: { x: 118, y: 360 },
    wallpaper: { x: 118, y: 444 },
    settings: { x: 218, y: 24 },
    rooms: { x: 118, y: 612 },
    bpm: { x: 218, y: 108 },
    paint: { x: 118, y: 528 },
    // Bottom right: the position is fitted to the screen.
    recycle: { x: 99999, y: 99999 },
  };
  private readonly defaultDesktopIcons = structuredClone(this.desktopIconPositions);
  desktopSettings = normalizeXpSettings({});
  settingsOpen = false;
  settingsError = false;
  settingsValue: XpDesktopSettings | null = null;
  private settingsAccount?: string;
  private settingsGeometry?: {position:{x:number;y:number};size:{width:number;height:number};scale:number};
  get settingsUser(): string { return this.authService?.getCurrentUser?.()?.username || ''; }
  private readDesktopValue(key: string): string | null { return readXpValue(this.settingsUser,key); }
  private writeDesktopValue(key: string,value: string): boolean { return writeXpValues(this.settingsUser,{[key]:value}); }

  private captureDesktopSettings(): XpDesktopSettings {
    return structuredClone({...this.desktopSettings,sessionSounds:this.desktopSessionSoundsEnabled,
      skin:this.playerSkin,wallpaper:this.selectedWallpaper,customWallpaper:this.customWallpaperUrl,positions:this.desktopIconPositions});
  }
  openControlPanel(): void {
    if (this.settingsOpen) return;
    this.settingsValue = this.captureDesktopSettings(); this.settingsError = false;
    this.settingsGeometry = {position:{...this.desktopPanelPosition},size:{...this.desktopPanelSize},scale:this.winampScale};
    this.settingsOpen = true; this.desktopStartOpen = false; this.wallpaperSettingsOpen = false;
    this.resetInactivityTimestamp();
  }
  previewDesktopSettings(value: XpDesktopSettings): void {
    const settings = normalizeXpSettings(value);
    const skinChanged = this.playerSkin !== settings.skin;
    this.desktopSettings = settings;
    this.desktopSessionSoundsEnabled = settings.sessionSounds;
    this.playerSkin = settings.skin;
    this.selectedWallpaper = settings.wallpaper; this.customWallpaperUrl = settings.customWallpaper;
    this.desktopIconPositions = this.fitDesktopIconPositions({...this.defaultDesktopIcons,...settings.positions} as Record<DesktopIconId,{x:number;y:number}>);
    this.desktopSelectedIcons.clear();
    if (skinChanged) this.fitPlayerWindowToSkin();
    this.dismissScreensaver();
  }
  applyDesktopSettings(event: {value:XpDesktopSettings;close:boolean}): void {
    this.previewDesktopSettings(event.value);
    const value = this.captureDesktopSettings();
    const {positions,customWallpaper,...preferences} = value;
    this.settingsError = !writeXpValues(this.settingsUser,{
      'everload.windows.preferences':JSON.stringify(preferences),
      [this.desktopSessionSoundsKey]:String(value.sessionSounds),[this.skinStorageKey]:value.skin,
      [this.wallpaperStorageKey]:value.wallpaper,[this.customWallpaperStorageKey]:value.customWallpaper,
      'everload.windows.desktopIcons':JSON.stringify(value.positions)
    });
    if (this.settingsError) return;
    this.settingsValue = value;
    this.settingsGeometry = {position:{...this.desktopPanelPosition},size:{...this.desktopPanelSize},scale:this.winampScale};
    if (event.close) this.settingsOpen = false;
  }
  cancelDesktopSettings(): void {
    if (this.settingsValue) this.previewDesktopSettings(this.settingsValue);
    if (this.settingsGeometry) {
      this.desktopPanelPosition = {...this.settingsGeometry.position}; this.desktopPanelSize = {...this.settingsGeometry.size}; this.winampScale = this.settingsGeometry.scale;
    }
    this.settingsOpen = false; this.settingsError = false;
  }
  private loadDesktopPreferences(): void {
    this.settingsOpen = false; this.settingsValue = null;
    let saved = {};
    try { saved = JSON.parse(this.readDesktopValue('everload.windows.preferences') || '{}') || {}; } catch {}
    this.desktopSettings = normalizeXpSettings(saved);
    this.playerSkin = 'wmp'; this.selectedWallpaper = 'xp'; this.customWallpaperUrl = '';
    this.desktopIconPositions = structuredClone(this.defaultDesktopIcons);
    this.loadSkinPreference(); this.loadWallpaperPreference(); this.loadDesktopSoundPreference(); this.loadDesktopSizing(); this.loadDesktopIconPositions();
    this.dismissScreensaver();
  }
  desktopSelection: { startX: number; startY: number; currentX: number; currentY: number } | null = null;

  desktopStartOpen = false;
  desktopStartAllPrograms = false;
  desktopTaskbarHeight = 32;
  desktopStartMenuSize = { width: 470, height: 500 };
  winampScale = 1.65;
  desktopExplorerOpen = true;
  musicManagerOpen = false;
  messengerOpen = false;
  youtubeDownloaderOpen = false;
  browserOpen = false;
  minesweeperOpen = false;
  wallpaperSettingsOpen = false;
  messengerBuzzing = false;
  playerMinimized = false;
  explorerMinimized = false;
  musicManagerMinimized = false;
  messengerMinimized = false;
  youtubeDownloaderMinimized = false;
  browserMinimized = false;
  minesweeperMinimized = false;
  explorerMaximized = false;
  messengerMaximized = false;
  youtubeDownloaderMaximized = false;
  browserMaximized = false;
  activeDesktopWindow: DesktopWindowTarget = 'player';
  private desktopWindowZOrder: Record<DesktopWindowTarget, number> = {
    player: 9502, explorer: 9501, manager: 9499, messenger: 9498, youtube: 9497,
    browser: 9496, minesweeper: 9495, calculator: 9494, notepad: 9493,
    equalizer: 9492, snake: 9491, paint: 9490, recycle: 9489, rooms: 9488, bpm: 9487
  };
  private readonly activateDesktopWindow = (event: Event) => this.onDesktopWindowActivate(event);
  desktopPanelPosition = { x: 0, y: 0 };
  desktopPanelSize = { width: 1060, height: 690 };
  explorerWindowPosition = { x: 132, y: 84 };
  explorerWindowSize = { width: 560, height: 420 };
  musicManagerWindowPosition = { x: 190, y: 96 };
  musicManagerWindowSize = { width: 760, height: 500 };
  musicManagerTab: 'properties' | 'queue' | 'history' | 'stats' | 'playlists' | 'review' | 'artists' = 'properties';
  musicManagerStatus = '';
  historyItems: any[] = [];
  statsData: { totalPlays: number; topTracks: any[] } | null = null;
  statsLoading = false;
  metadataReviewItems: MetadataReviewItem[] = [];
  metadataReviewLoading = false;
  metadataReviewStatus = '';
  artistReviewItems: ArtistReviewItem[] = [];
  artistReviewLoading = false;
  artistReviewStatus = '';
  private readonly rejectedArtistImageKeys = new Set<string>();

  // ── Playlists ─────────────────────────────────────────────────────────────
  playlists: any[] = [];
  playlistsLoading = false;
  newPlaylistName = '';
  renamingPlaylistId: number | null = null;
  renamingPlaylistName = '';
  selectedPlaylist: any = null;
  playlistSearchQuery = '';
  playlistLibraryTracks: MusicMetadataDto[] = [];
  playlistLibraryLoading = false;

  // ── Lyrics ─────────────────────────────────────────────────────────────
  lyricsLines: { time: number; text: string }[] = [];
  lyricsPlain = '';
  lyricsSource: 'none' | 'file' | 'lrclib' | 'lrclib_plain' = 'none';
  lyricsLoading = false;
  lyricsTrackPath = '';
  get currentLyricIndex(): number {
    if (!this.lyricsLines.length || !this.state) return -1;
    const t = this.state.currentTime;
    let idx = -1;
    for (let i = 0; i < this.lyricsLines.length; i++) {
      if (this.lyricsLines[i].time <= t) idx = i; else break;
    }
    return idx;
  }
  explorerRestoreWindow = {
    position: { x: 132, y: 84 },
    size: { width: 560, height: 420 }
  };
  messengerWindowPosition = { x: 220, y: 112 };
  messengerWindowSize = { width: 340, height: 560 };
  messengerRestoreWindow = {
    position: { x: 220, y: 112 },
    size: { width: 760, height: 560 }
  };
  youtubeWindowPosition = { x: 292, y: 132 };
  youtubeWindowSize = { width: 620, height: 430 };
  youtubeRestoreWindow = {
    position: { x: 292, y: 132 },
    size: { width: 620, height: 430 }
  };
  browserWindowPosition = { x: 250, y: 86 };
  browserWindowSize = { width: 820, height: 560 };
  browserRestoreWindow = {
    position: { x: 250, y: 86 },
    size: { width: 820, height: 560 }
  };
  browserAddress = 'https://example.com';
  browserCurrentUrl = 'https://example.com';
  browserFrameUrl: SafeResourceUrl | null = null;
  browserHistory: string[] = ['https://example.com'];
  browserHistoryIndex = 0;
  browserLoading = false;
  browserFavorites: BrowserFavorite[] = [];
  private readonly browserFavoritesPrefix = 'everload.windows.browserFavorites';
  minesweeperWindowPosition = { x: 360, y: 96 };
  minesweeperWindowSize = { width: 288, height: 386 };

  // ── Calculator ─────────────────────────────────────────────────────────────
  calculatorOpen = false;
  calculatorMinimized = false;
  calculatorMaximized = false;
  calculatorWindowPosition = { x: 430, y: 80 };
  calculatorWindowSize = { width: 272, height: 378 };
  calculatorRestoreWindow = { position: { x: 430, y: 80 }, size: { width: 272, height: 378 } };
  calcDisplay = '0';
  private calcPendingOp = '';
  private calcPendingVal = 0;
  private calcNewInput = true;

  // ── Paint ─────────────────────────────────────────────────────────────────
  paintOpen = false;
  paintMinimized = false;
  paintMaximized = false;
  paintWindowPosition = { x: 260, y: 60 };
  paintWindowSize = { width: 640, height: 530 };
  paintRestoreWindow = { position: { x: 260, y: 60 }, size: { width: 640, height: 530 } };
  readonly loadControlPanel = () => import('./xp-control-panel.component').then(file => file.XpControlPanelComponent);
  readonly controlPanelOutputs = {
    preview: (value: XpDesktopSettings) => this.previewDesktopSettings(value),
    applied: (change: { value: XpDesktopSettings; close: boolean }) => this.applyDesktopSettings(change),
    cancelled: () => this.cancelDesktopSettings()
  };
  readonly loadVisualizer = () => import('./winamp-visualizer.component').then(file => file.WinampVisualizerComponent);
  readonly visualizerOutputs = { closed: () => { this.waVisualizerVisible = false; } };
  readonly loadPaint = () => import('./xp-paint.component').then(file => file.XpPaintComponent);
  readonly paintOutputs = {
    conversation: (group: ChatGroupDto) => this.openMessengerConversation(group),
    wallpaper: (image: string) => { this.customWallpaperUrl = image; this.selectedWallpaper = 'custom'; this.saveWallpaperPreference(); }
  };

  roomsOpen = false;
  roomsMinimized = false;
  roomsMaximized = false;
  roomsWindowPosition = { x: 160, y: 60 };
  roomsWindowSize = { width: 960, height: 600 };
  roomsRestoreWindow = { position: { x: 160, y: 60 }, size: { width: 960, height: 600 } };
  readonly loadRooms = () => import('./xp-rooms.component').then(file => file.XpRoomsComponent);

  bpmOpen = false;
  bpmMinimized = false;
  bpmMaximized = false;
  bpmWindowPosition = { x: 60, y: 20 };
  bpmWindowSize = { width: 1080, height: 820 };
  bpmRestoreWindow = { position: { x: 60, y: 20 }, size: { width: 1080, height: 820 } };
  bpmPlaying = false;
  readonly loadBpm = () => import('./xp-bpm.component').then(file => file.XpBpmComponent);
  readonly bpmOutputs = { playingChange: (value: boolean) => { this.bpmPlaying = value; } };

  recycleOpen = false;
  recycleMinimized = false;
  recycleMaximized = false;
  recycleWindowPosition = { x: 300, y: 110 };
  recycleWindowSize = { width: 620, height: 400 };
  recycleRestoreWindow = { position: { x: 300, y: 110 }, size: { width: 620, height: 400 } };
  recycleCount = 0;
  /** Tells the open bin that something else was deleted. */
  recycleRevision = 0;
  readonly loadRecycle = () => import('./xp-recycle-bin.component').then(file => file.XpRecycleBinComponent);
  readonly recycleOutputs = {
    count: (count: number) => { this.recycleCount = count; },
    note: (note: DeletedNote) => this.restoreNote(note),
    restored: () => { if (this.desktopExplorerOpen) this.loadExplorerItems(); }
  };

  /** Docking, the keyboard switcher and the layout kept between visits. */
  readonly windows = new XpWindowManager(this);
  readonly balloons = new XpBalloonQueue();
  private readonly presence = new PresenceWatch();
  private balloonGroups: ChatGroupDto[] = [];

  // ── Notepad ───────────────────────────────────────────────────────────────
  notepadOpen = false;
  notepadMinimized = false;
  notepadMaximized = false;
  notepadWindowPosition = { x: 200, y: 100 };
  notepadWindowSize = { width: 500, height: 360 };
  notepadRestoreWindow = { position: { x: 200, y: 100 }, size: { width: 500, height: 360 } };
  notepadText = '';
  notepadFiles: NotepadFile[] = [];
  activeNotepadFileId = '';
  notepadFileName = 'notas.txt';
  notepadSaveStatus = '';
  private readonly notepadStorageKey = 'everload.windows.notepad';
  private readonly notepadDiskPrefix = 'everload.windows.disk';
  private notepadOwnerKey = '';
  private notepadSaveTimer?: number;

  // ── Channel Mode ─────────────────────────────────────────────────────────
  readonly channelModes = [
    { id: 'stereo' as const, label: 'ST' },
    { id: 'mono'   as const, label: 'MO' },
    { id: 'left'   as const, label: 'L'  },
    { id: 'right'  as const, label: 'R'  },
    { id: 'swap'   as const, label: 'SW' },
  ];

  setChannelMode(mode: 'stereo' | 'mono' | 'left' | 'right' | 'swap'): void {
    this.musicService.mainPlayer.setChannelMode(mode);
    this.musicService.deckAPlayer.setChannelMode(mode);
    this.musicService.deckBPlayer.setChannelMode(mode);
  }

  // ── Equalizer ─────────────────────────────────────────────────────────────
  equalizerOpen = false;
  equalizerMinimized = false;
  equalizerMaximized = false;
  equalizerWindowPosition = { x: 310, y: 200 };
  equalizerWindowSize = { width: 460, height: 230 };
  equalizerRestoreWindow = { position: { x: 310, y: 200 }, size: { width: 460, height: 230 } };
  eqBands: number[] = [0, 0, 0, 0, 0];
  readonly eqBandNames = ['60 Hz', '250 Hz', '1 kHz', '4 kHz', '16 kHz'];

  // ── Winamp 10-band EQ + playlist ─────────────────────────────────────────
  waEqBands: number[] = new Array(10).fill(0);
  waPreamp = 0;
  waVisualizerVisible = false;
  waVisualizerFocused = true;
  waBalance = 0;
  waShaded = false;
  waRemainingTime = false;
  waImportedPresets: WinampPreset[] = [];
  waPresetError = false;
  get waTimeLabel(): string {
    const value = this.waRemainingTime ? (this.state?.duration || 0) - (this.state?.currentTime || 0) : this.state?.currentTime || 0;
    const seconds = Number.isFinite(value) ? Math.floor(Math.max(0, value)) : 0;
    return (this.waRemainingTime ? '-' : '') + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
  readonly waEqBandNames = ['60','170','310','600','1K','3K','6K','12K','14K','16K'];
  readonly waEqPresets: Array<{ id: string; label: string; bands: number[] }> = [
    { id: 'flat', label: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { id: 'rock', label: 'Rock', bands: [4, 4, 2, 0, -2, -1, 3, 4, 4, 4] },
    { id: 'pop', label: 'Pop', bands: [-1, 1, 3, 4, 2, -1, -1, -1, 0, 1] },
    { id: 'classical', label: 'Classical', bands: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
    { id: 'bass', label: 'Bass boost', bands: [7, 7, 5, 3, 1, 0, -1, -2, -2, -2] },
    { id: 'voice', label: 'Voice', bands: [-3, -2, -1, 2, 4, 4, 3, 1, 0, -1] },
  ];
  waEqPreset = 'flat';
  waQueueSelection = new Set<number>();
  waEqOn = true;
  waEqVisible = true;
  waPlVisible = true;
  winampQueue: { tracks: MusicMetadataDto[]; pathId: number; index: number } = { tracks: [], pathId: 0, index: -1 };

  // ── Snake ──────────────────────────────────────────────────────────────────
  snakeOpen = false;
  snakeMinimized = false;
  snakeWindowPosition = { x: 250, y: 60 };
  snakeWindowSize = { width: 406, height: 426 };
  snakePlaying = false;
  readonly loadSnake = () => import('./xp-snake.component').then(file => file.XpSnakeComponent);
  readonly snakeOutputs = { playingChange: (value: boolean) => { this.snakePlaying = value; } };
  /** Anything in front of the game pauses it. */
  get snakeActive(): boolean {
    return this.activeDesktopWindow === 'snake' && !this.snakeMinimized && !this.isFullscreen && !this.settingsOpen && !this.waSkinsOpen && !this.screensaverActive && !this.bsodActive;
  }

  // ── Screensaver ───────────────────────────────────────────────────────────
  screensaverActive = false;
  dvdX = 120;
  dvdY = 80;
  dvdVX = 1.8;
  dvdVY = 1.4;
  dvdColor = '#ff6040';
  private screensaverRaf?: number;
  private inactivityTimer?: number;
  private readonly screensaverDelay = 90000;

  // ── BSOD ──────────────────────────────────────────────────────────────────
  bsodActive = false;
  private bsodKeySeq = '';
  private readonly bsodCode = 'bsod';

  // ── XP Notifications ──────────────────────────────────────────────────────
  private prevTrackPath = '';

  // ── Context menu (desktop wallpaper) ─────────────────────────────────────
  ctxMenuOpen = false;
  windowMenu: { target: DesktopWindowTarget; x: number; y: number } | null = null;
  private windowMenuPreviousFocus: HTMLElement | null = null;
  ctxMenuX = 0;
  ctxMenuY = 0;

  // ── Explorer context menu & clipboard ─────────────────────────────────────
  explorerCtxOpen = false;
  explorerCtxX = 0;
  explorerCtxY = 0;
  explorerCtxTarget: MusicMetadataDto | null = null;
  explorerClipboard: { items: MusicMetadataDto[]; pathId: number; mode: 'copy' | 'cut' } | null = null;

  explorerPaths: NasPath[] = [];
  explorerPathId: number | null = null;
  explorerSubPath = '';
  explorerItems: MusicMetadataDto[] = [];
  explorerSelectedPath: string | null = null;
  explorerSelectedPaths = new Set<string>();
  explorerMetadataEditorOpen = false;
  explorerMetadataSaving = false;
  explorerMetadataProgress = '';
  explorerMetadataResult = '';
  explorerMetadataFields = { title: false, artist: false, album: false, year: false };
  explorerMetadataValues = { title: '', artist: '', album: '', year: '' };
  private explorerSelectionAnchorPath: string | null = null;
  explorerLoading = false;
  explorerError = '';
  wallpaperUploadError = '';
  youtubeUrl = '';
  youtubeResolution = '720';
  youtubeDownloadType: 'video' | 'music' = 'music';
  youtubeDownloads: WindowsYoutubeDownload[] = [];
  youtubeError = '';
  private youtubeDownloadSub?: Subscription;
  private get backendUrl(): string {
    return `${this.apiBase.backendUrl || ''}/api`;
  }
  playerSkin: 'wmp' | 'winamp' | 'winamp-legacy' | 'macos' | 'foobar' = 'wmp';
  readonly skinOptions: Array<{ id: 'wmp' | 'winamp' | 'winamp-legacy' | 'macos' | 'foobar'; name: string }> = [
    { id: 'wmp',    name: 'Windows Media Player' },
    { id: 'winamp', name: 'Winamp Classic' },
    { id: 'winamp-legacy', name: 'Winamp' },
    { id: 'macos',  name: 'macOS Music' },
    { id: 'foobar', name: 'foobar2000' }
  ];
  private readonly skinStorageKey = 'everload.windows.playerSkin';

  selectedWallpaper = 'xp';
  customWallpaperUrl = '';
  readonly wallpaperOptions = [
    { id: 'xp', name: 'Pradera XP', previewClass: 'xp' },
    { id: 'midnight', name: 'Azul nocturno', previewClass: 'midnight' },
    { id: 'sunset', name: 'Atardecer', previewClass: 'sunset' },
    { id: 'forest', name: 'Bosque', previewClass: 'forest' }
  ];
  minesBoard: MinesweeperCell[][] = [];
  minesStatus: 'ready' | 'playing' | 'won' | 'lost' = 'ready';
  minesRows = 9;
  minesCols = 9;
  minesCount = 10;
  minesFlagsLeft = 10;
  minesElapsed = 0;
  private minesTimer?: number;
  private minesGenerated = false;
  private clockTimer?: number;
  private dragState: { target: DesktopWindowTarget; offsetX: number; offsetY: number } | null = null;
  private resizeState: {
    target: DesktopWindowTarget;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    startLeft: number;
    startTop: number;
    edgeX: 'left' | 'right';
    edgeY: 'top' | 'bottom';
  } | null = null;
  private chromeResizeState: {
    kind: 'taskbar' | 'start-menu' | 'winamp';
    startX: number;
    startY: number;
    startHeight: number;
    startWidth: number;
    startScale: number;
  } | null = null;

  private readonly subs: Subscription[] = [];
  private wasOpen = false;
  private readonly wallpaperStorageKey = 'everload.windows.wallpaper';
  private readonly customWallpaperStorageKey = 'everload.windows.customWallpaper';
  private desktopIconDragState: {
    ids: DesktopIconId[];
    startX: number;
    startY: number;
    origins: Record<string, { x: number; y: number }>;
    moved: boolean;
  } | null = null;
  private suppressNextDesktopIconClick = false;
  private suppressNextDesktopWallpaperClick = false;

  constructor(
    public musicService: MusicService,
    private readonly nasService: NasService,
    private readonly chatService: ChatService,
    private readonly authService: AuthService,
    private readonly http: HttpClient,
    private readonly cdr: ChangeDetectorRef,
    private readonly apiBase: ApiBaseService,
    private readonly sanitizer: DomSanitizer,
    private readonly translate: TranslateService,
    private readonly host: ElementRef<HTMLElement>
  ) {}

  ngOnInit(): void {
    // Capture activation before child controls can stop the event bubbling.
    this.host.nativeElement.addEventListener('pointerdown', this.activateDesktopWindow, true);
    this.host.nativeElement.addEventListener('focusin', this.activateDesktopWindow, true);
    this.subs.push(this.musicService.mainPlayer.state$.subscribe(s => {
      this.state = s;
      if (s.currentTrack && s.currentTrack.path !== this.prevTrackPath) {
        const wasEmpty = !this.prevTrackPath;
        this.prevTrackPath = s.currentTrack.path;
        if (!wasEmpty) {
          this.notify({ kind: 'song', title: this.translate.instant('WINDOWS.NOTIF_NOW_PLAYING'), body: [s.currentTrack.title || s.currentTrack.name, s.currentTrack.artist].filter(Boolean).join(' — ') });
        }
        this.loadLyricsForTrack();
      }
    }));
    this.subs.push(this.musicService.shuffle$.subscribe(v => { this.shuffle = v; }));
    this.subs.push(this.musicService.repeat$.subscribe(v => { this.repeat = v; }));
    this.subs.push(this.musicService.queue$.subscribe(q => { this.winampQueue = q; this.waQueueSelection.clear(); }));
    this.musicService.getFavorites().subscribe({ next: favs => { this.likedItems = favs; } });
    this.loadExplorerPaths();
    this.loadWallpaperPreference();
    this.loadDesktopSizing();
    this.loadDesktopSoundPreference();
    this.loadDesktopIconPositions();
    this.loadSkinPreference();
    this.loadNotepad();
    this.loadBrowserFavorites();
    this.subs.push(this.authService.currentUser$.subscribe(() => {
      this.loadNotepad();
      this.loadBrowserFavorites();
      const username = this.authService.getCurrentUser()?.username || '';
      const switched = this.settingsAccount !== undefined && this.settingsAccount !== username;
      if (this.settingsAccount !== username) { this.settingsAccount = username; this.loadDesktopPreferences(); void this.loadWinampSkin(); }
      if (this.messengerAccount !== null && this.messengerAccount !== username) {
        for (const conversation of [...this.messengerConversations]) this.closeMessengerConversation(conversation);
        this.closeMessengerWindow();
      }
      this.messengerAccount = username;
      this.messengerAppearance = loadMessengerAppearance(username);
      if (switched) { this.balloons.clear(); this.presence.reset(); this.windows.reset(); this.windows.restore(); this.wakeRestoredWindows(); }
    }));
    this.subs.push(this.chatService.groups$.subscribe(groups => {
      for (const conversation of this.messengerConversations) {
        const fresh = groups.find(group => group.id === conversation.group.id);
        if (fresh) conversation.group = fresh;
      }
      this.balloonGroups = groups;
      this.windows.adoptConversations(groups);
    }));
    this.resetMinesweeper();
    this.updateTaskbarClock();
    this.resetDesktopWindowPositions();
    this.chatService.desktopNotices = () => this.showsBalloons;
    this.windows.restore();
    this.windows.adoptConversations(this.balloonGroups);
    this.subs.push(timer(3000, 30000).pipe(
      exhaustMap(() => this.showsBalloons && !document.hidden ? this.chatService.getActiveUsers().pipe(catchError(() => EMPTY)) : EMPTY)
    ).subscribe(users => {
      const arrivals = this.presence.arrivals(users, this.settingsUser);
      if (arrivals.length) this.playMsnOnline();
      for (const username of arrivals) this.notify({ kind: 'online', title: username, body: this.translate.instant('WINDOWS.BALLOON_ONLINE', { name: username }), username });
    }));
    this.clockTimer = window.setInterval(() => this.updateTaskbarClock(), 30000);
    this.inactivityTimer = window.setInterval(() => this.checkInactivity(), 10000);
    this.subs.push(this.chatService.newMessageAlert$.subscribe(alert => {
      if (!this.canPlayWindowsChatSound()) return;
      if (alert.content === 'Zumbido') {
        const conversation = this.messengerConversations.find(item => item.group.id === alert.groupId);
        if (conversation) {
          if (conversation.minimized || this.activeDesktopWindow !== conversation.target) this.buzzConversation(conversation);
          return;
        }
        this.showIncomingMessengerBuzz();
        return;
      }
      this.playMsnMessageReceived();
      const conversation = this.messengerConversations.find(item => item.group.id === alert.groupId);
      if (conversation && !conversation.minimized && this.activeDesktopWindow === conversation.target) return;
      this.notify({ kind: 'message', title: alert.isPrivate ? alert.senderName : `${alert.senderName} · ${alert.groupName}`, body: alert.content, groupId: alert.groupId });
    }));
  }

  ngAfterViewChecked(): void {
    const open = this.musicService.nowPlayingPanelOpen;
    if (open && !this.wasOpen) {
      this.wasOpen = true;
      if (this.desktopSessionSoundsEnabled) {
        this.playSound('assets/Windows%20songs/Voicy_Windows%20XP%20Startup.mp3', 0.7);
      }
      requestAnimationFrame(() => this.startViz());
      setTimeout(() => this.wakeRestoredWindows());
    } else if (!open && this.wasOpen) {
      this.wasOpen = false;
      this.stopViz();
    }
  }

  ngOnDestroy(): void {
    this.chatService.desktopNotices = null;
    this.windows.save();
    this.balloons.clear();
    this.waSkin?.dispose();
    this.messengerBuzzTimers.forEach(timer => clearTimeout(timer));
    this.host.nativeElement.removeEventListener('pointerdown', this.activateDesktopWindow, true);
    this.host.nativeElement.removeEventListener('focusin', this.activateDesktopWindow, true);
    this.clearCoverPreview();
    this.subs.forEach(s => s.unsubscribe());
    this.stopViz();
    this.stopMinesTimer();
    if (this.clockTimer) window.clearInterval(this.clockTimer);
    if (this.inactivityTimer) window.clearInterval(this.inactivityTimer);
    if (this.screensaverRaf) cancelAnimationFrame(this.screensaverRaf);
    if (this.notepadSaveTimer) window.clearTimeout(this.notepadSaveTimer);
    this.saveNotepad();
  }

  get isOpen(): boolean { return this.musicService.nowPlayingPanelOpen; }
  get isDesktopWmp(): boolean {
    return typeof window !== 'undefined' && window.innerWidth >= 980;
  }
  get isFullscreen(): boolean {
    // The television screen of a room is not the player filling the screen.
    return typeof document !== 'undefined' && !!document.fullscreenElement && !document.fullscreenElement.closest('app-xp-rooms');
  }
  get desktopPanelStyle(): Record<string, string> {
    if (!this.isDesktopWmp || this.isFullscreen) return {};
    const isWinamp = this.isWinampSkin;
    const size = isWinamp ? this.getWinampWindowSize() : this.desktopPanelSize;
    const position = isWinamp
      ? this.clampPlayerWindowPosition(this.desktopPanelPosition.x, this.desktopPanelPosition.y, size)
      : this.desktopPanelPosition;
    return {
      left: `${position.x}px`,
      top: `${position.y}px`,
      width: `${size.width}px`,
      height: `${size.height}px`,
      zIndex: String(this.getWindowZIndex('player')),
      transform: 'none'
    };
  }
  get calendarMonthLabel(): string {
    return this.calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  get currentDateLabel(): string {
    return new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  }
  get calendarDays(): { day: number; currentMonth: boolean; today: boolean }[] {
    const year = this.calendarMonth.getFullYear();
    const month = this.calendarMonth.getMonth();
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    const start = new Date(year, month, 1 - offset);
    const today = new Date();
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      return {
        day: date.getDate(),
        currentMonth: date.getMonth() === month,
        today: date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()
      };
    });
  }
  toggleTrayPopup(popup: 'network' | 'sound' | 'calendar'): void {
    this.desktopTrayPopup = this.desktopTrayPopup === popup ? null : popup;
  }
  setDesktopSessionSounds(enabled: boolean): void {
    this.desktopSessionSoundsEnabled = enabled;
    try { this.writeDesktopValue(this.desktopSessionSoundsKey, String(enabled)); }
    catch { /* Keep the setting for this session when storage is unavailable. */ }
  }
  private loadDesktopSoundPreference(): void {
    try {
      this.desktopSessionSoundsEnabled = this.readDesktopValue(this.desktopSessionSoundsKey) !== 'false';
    } catch {
      this.desktopSessionSoundsEnabled = true;
    }
  }
  shiftCalendarMonth(amount: number): void {
    this.calendarMonth = new Date(this.calendarMonth.getFullYear(), this.calendarMonth.getMonth() + amount, 1);
  }
  goToToday(): void {
    const today = new Date();
    this.calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  }
  get desktopStartMenuStyle(): Record<string, string> {
    const maxWidth = Math.max(300, window.innerWidth - 12);
    const maxHeight = Math.max(320, window.innerHeight - this.desktopTaskbarHeight - 12);
    return {
      width: `${Math.min(this.desktopStartMenuSize.width, maxWidth)}px`,
      height: `${Math.min(this.desktopStartMenuSize.height, maxHeight)}px`,
      bottom: `${this.desktopTaskbarHeight}px`
    };
  }
  get explorerWindowStyle(): Record<string, string> {
    if (this.isFullscreen) return {};
    return {
      left: `${this.explorerWindowPosition.x}px`,
      top: `${this.explorerWindowPosition.y}px`,
      width: `${this.explorerWindowSize.width}px`,
      height: `${this.explorerWindowSize.height}px`,
      zIndex: String(this.getWindowZIndex('explorer'))
    };
  }
  get musicManagerWindowStyle(): Record<string, string> {
    if (this.isFullscreen) return {};
    return {
      left: `${this.musicManagerWindowPosition.x}px`,
      top: `${this.musicManagerWindowPosition.y}px`,
      width: `${this.musicManagerWindowSize.width}px`,
      height: `${this.musicManagerWindowSize.height}px`,
      zIndex: String(this.getWindowZIndex('manager'))
    };
  }
  get messengerWindowStyle(): Record<string, string> {
    if (this.isFullscreen) return {};
    return {
      left: `${this.messengerWindowPosition.x}px`,
      top: `${this.messengerWindowPosition.y}px`,
      width: `${this.messengerWindowSize.width}px`,
      height: `${this.messengerWindowSize.height}px`,
      zIndex: String(this.getWindowZIndex('messenger'))
    };
  }
  get youtubeWindowStyle(): Record<string, string> {
    if (this.isFullscreen) return {};
    return {
      left: `${this.youtubeWindowPosition.x}px`,
      top: `${this.youtubeWindowPosition.y}px`,
      width: `${this.youtubeWindowSize.width}px`,
      height: `${this.youtubeWindowSize.height}px`,
      zIndex: String(this.getWindowZIndex('youtube'))
    };
  }
  get browserWindowStyle(): Record<string, string> {
    if (this.isFullscreen) return {};
    return {
      left: `${this.browserWindowPosition.x}px`,
      top: `${this.browserWindowPosition.y}px`,
      width: `${this.browserWindowSize.width}px`,
      height: `${this.browserWindowSize.height}px`,
      zIndex: String(this.getWindowZIndex('browser'))
    };
  }
  get youtubeVideoId(): string | null {
    return this.extractYoutubeVideoId(this.youtubeUrl);
  }
  get youtubeThumbUrl(): string {
    return this.youtubeVideoId ? `https://img.youtube.com/vi/${this.youtubeVideoId}/hqdefault.jpg` : '';
  }
  get youtubeDownloading(): boolean {
    return !!this.youtubeDownloadSub;
  }
  get minesweeperWindowStyle(): Record<string, string> {
    if (this.isFullscreen) return {};
    return {
      left: `${this.minesweeperWindowPosition.x}px`,
      top: `${this.minesweeperWindowPosition.y}px`,
      width: `${this.minesweeperWindowSize.width}px`,
      height: `${this.minesweeperWindowSize.height}px`,
      zIndex: String(this.getWindowZIndex('minesweeper'))
    };
  }
  get minesFace(): string {
    if (this.minesStatus === 'won') return '😎';
    if (this.minesStatus === 'lost') return '😵';
    return '🙂';
  }
  get canManageNas(): boolean {
    return this.authService.canManageNas();
  }
  get desktopUserName(): string {
    return this.authService.getCurrentUser()?.username || 'Invitado';
  }
  get desktopUserInitial(): string {
    return this.desktopUserName.trim().charAt(0).toUpperCase() || '?';
  }
  get desktopUserRole(): string {
    const role = this.authService.getCurrentUser()?.role;
    return role === 'ADMIN' ? 'Administrador' : role === 'NAS_USER' ? 'Usuario NAS' : 'Everload';
  }
  get desktopAvatarUrl(): string | null {
    return this.authService.getAvatarUrl();
  }
  get messengerPersonalMessage(): string {
    const track = this.state?.currentTrack;
    return this.state?.playing && track
      ? `♫ ${track.title || track.name}${track.artist ? ` - ${track.artist}` : ''}`
      : 'EverLoad';
  }
  get messengerHasActiveConversation(): boolean {
    return this.chatService.currentPollGroupId !== null;
  }
  get currentSkinName(): string {
    return this.skinOptions.find(s => s.id === this.playerSkin)?.name ?? '';
  }

  get currentSkinIcon(): string {
    return { wmp: 'play_arrow', winamp: 'bolt', 'winamp-legacy': 'bolt', macos: 'music_note', foobar: 'graphic_eq' }[this.playerSkin];
  }

  get notepadDiskLabel(): string {
    return `${this.getNotepadUserName()} (C:)`;
  }
  get activeNotepadFile(): NotepadFile | undefined {
    return this.notepadFiles.find(file => file.id === this.activeNotepadFileId);
  }
  get desktopWallpaperClass(): string {
    return `np-wallpaper-${this.selectedWallpaper}`;
  }
  get desktopWallpaperStyle(): Record<string, string> {
    if (this.selectedWallpaper !== 'custom' || !this.customWallpaperUrl) return {};
    return {
      backgroundImage: `linear-gradient(180deg, rgba(20, 45, 90, 0.16), rgba(20, 45, 90, 0.08)), url("${this.customWallpaperUrl}")`
    };
  }

  close(): void {
    if (this.settingsOpen) this.cancelDesktopSettings();
    this.windows?.save();
    this.balloons?.clear();
    if (this.desktopSessionSoundsEnabled) {
      this.playSound('assets/Windows%20songs/Voicy_Windows%20XP%20Shutdown.mp3', 0.7);
    }
    this.musicService.nowPlayingPanelOpen = false;
    this.desktopStartOpen = false;
    this.stopViz();
  }

  onDesktopBackdropClick(): void {
    this.desktopStartOpen = false;
    this.wallpaperSettingsOpen = false;
    this.desktopSelectedIcons.clear();
    this.desktopSelection = null;
  }

  onDesktopWallpaperClick(event: MouseEvent): void {
    event.stopPropagation();
    if (this.suppressNextDesktopWallpaperClick) {
      this.suppressNextDesktopWallpaperClick = false;
      return;
    }
    this.onDesktopBackdropClick();
    this.closeCtxMenu();
  }

  desktopIconStyle(id: DesktopIconId): Record<string, string> {
    const pos = this.desktopIconPositions[id];
    return {
      left: `${pos.x}px`,
      top: `${pos.y}px`,
      display: this.desktopSettings?.hiddenIcons.includes(id) ? 'none' : ''
    };
  }

  isDesktopIconSelected(id: DesktopIconId): boolean {
    return this.desktopSelectedIcons.has(id);
  }

  desktopSelectionStyle(): Record<string, string> {
    if (!this.desktopSelection) return {};
    const left = Math.min(this.desktopSelection.startX, this.desktopSelection.currentX);
    const top = Math.min(this.desktopSelection.startY, this.desktopSelection.currentY);
    return {
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.abs(this.desktopSelection.currentX - this.desktopSelection.startX)}px`,
      height: `${Math.abs(this.desktopSelection.currentY - this.desktopSelection.startY)}px`
    };
  }

  beginDesktopSelection(event: MouseEvent): void {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('.np-desktop-icon')) return;
    this.desktopStartOpen = false;
    this.wallpaperSettingsOpen = false;
    this.desktopSelectedIcons.clear();
    this.desktopSelection = {
      startX: event.clientX,
      startY: event.clientY,
      currentX: event.clientX,
      currentY: event.clientY
    };
  }

  beginDesktopIconPointer(event: MouseEvent): void {
    if (event.button !== 0) return;
    const button = (event.target as HTMLElement).closest('.np-desktop-icon') as HTMLElement | null;
    const iconId = button?.dataset['icon'] as DesktopIconId | undefined;
    if (!iconId || !this.desktopIconPositions[iconId]) return;
    event.stopPropagation();
    this.desktopSelection = null;
    if (event.ctrlKey || event.metaKey) {
      if (this.desktopSelectedIcons.has(iconId)) this.desktopSelectedIcons.delete(iconId);
      else this.desktopSelectedIcons.add(iconId);
    } else if (!this.desktopSelectedIcons.has(iconId)) {
      this.desktopSelectedIcons = new Set([iconId]);
    }
    const ids = this.desktopSelectedIcons.has(iconId) ? [...this.desktopSelectedIcons] : [iconId];
    const origins = ids.reduce<Record<string, { x: number; y: number }>>((acc, id) => {
      acc[id] = { ...this.desktopIconPositions[id] };
      return acc;
    }, {});
    this.desktopIconDragState = {
      ids,
      startX: event.clientX,
      startY: event.clientY,
      origins,
      moved: false
    };
  }

  runDesktopIcon(id: DesktopIconId, event: MouseEvent): void {
    event.stopPropagation();
    if (this.suppressNextDesktopIconClick) {
      this.suppressNextDesktopIconClick = false;
      return;
    }
    this.desktopSelectedIcons = new Set([id]);
    switch (id) {
      case 'explorer': this.openExplorerWindow(); break;
      case 'music': this.openCurrentTrackFolder(); break;
      case 'manager': this.openMusicManager(); break;
      case 'player':
        this.desktopStartOpen = false;
        this.playerMinimized = false;
        this.focusWindow('player');
        break;
      case 'calculator': this.openCalculator(); break;
      case 'notepad': this.openNotepad(); break;
      case 'equalizer': this.openEqualizer(); break;
      case 'snake': this.openSnake(); break;
      case 'xp': void this.toggleFullscreen(); break;
      case 'messenger': this.openMessengerWindow(); break;
      case 'youtube': this.openYoutubeDownloader(); break;
      case 'browser': this.openBrowser(); break;
      case 'minesweeper': this.openMinesweeper(); break;
      case 'wallpaper': this.openWallpaperSettings(); break;
      case 'settings': this.openControlPanel(); break;
      case 'paint': this.openPaint(); break;
      case 'recycle': this.openRecycle(); break;
      case 'rooms': this.openRooms(); break;
      case 'bpm': this.openBpm(); break;
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.windows?.switcher) { this.windows.cancelSwitch(); return; }
    if (this.settingsOpen) { this.cancelDesktopSettings(); return; }
    if (this.windowMenu) { this.windowMenu = null; return; }
    if (document.fullscreenElement?.classList.contains('visual-window')) return;
    if (document.querySelector('app-xp-rooms :is(app-room-party, .su-veil, .rm-veil)')) return; // It closes that first.
    if (this.snakePlaying) return; // Snake pauses instead of closing the desktop.
    if (this.bpmPlaying) return; // Closing the desktop would cut the mix.
    if (this.isOpen) this.close();
  }

  closeWaPresetMenuOutside(event: Event): void {
    const menu = this.waPresetMenu?.nativeElement;
    if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.clampAllWindows();
    this.desktopIconPositions = this.fitDesktopIconPositions(this.desktopIconPositions);
  }

  @HostListener('document:mousemove', ['$event'])
  onDocumentMouseMove(event: MouseEvent): void {
    this.resetInactivityTimestamp();
    if (this.isFullscreen) return;
    if (this.desktopIconDragState) {
      const dx = event.clientX - this.desktopIconDragState.startX;
      const dy = event.clientY - this.desktopIconDragState.startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.desktopIconDragState.moved = true;
      const snapX = Math.round(dx / 100) * 100;
      const snapY = Math.round(dy / 78) * 78;
      const next = { ...this.desktopIconPositions };
      for (const id of this.desktopIconDragState.ids) {
        const origin = this.desktopIconDragState.origins[id];
        if (origin) next[id] = this.clampDesktopIconPosition(origin.x + snapX, origin.y + snapY);
      }
      if (this.desktopIconMoveIsFree(next, this.desktopIconDragState.ids)) {
        for (const id of this.desktopIconDragState.ids) this.desktopIconPositions[id] = next[id];
      }
      return;
    }
    if (this.desktopSelection) {
      this.desktopSelection.currentX = event.clientX;
      this.desktopSelection.currentY = event.clientY;
      return;
    }
    if (this.chromeResizeState) { this.handleChromeResize(event); return; }
    if (this.resizeState) { this.handleWindowResize(event); return; }
    if (this.dragState) {
      if (this.windows && !this.windows.dragMove(event, this.dragState)) return;
      const nextX = event.clientX - this.dragState.offsetX;
      const nextY = event.clientY - this.dragState.offsetY;
      const size = this.getWindowSize(this.dragState.target);
      const position = this.dragState.target === 'player'
        ? this.clampPlayerWindowPosition(nextX, nextY, size)
        : this.clampWindowPosition(nextX, nextY, size);
      this.setWindowPosition(this.dragState.target, position);
    }
  }

  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    if (this.desktopIconDragState) {
      if (this.desktopIconDragState.moved) {
        this.suppressNextDesktopIconClick = true;
        this.saveDesktopIconPositions();
        window.setTimeout(() => { this.suppressNextDesktopIconClick = false; }, 0);
      }
      this.desktopIconDragState = null;
    }
    if (this.desktopSelection) {
      const moved = Math.abs(this.desktopSelection.currentX - this.desktopSelection.startX) > 3 ||
        Math.abs(this.desktopSelection.currentY - this.desktopSelection.startY) > 3;
      this.selectDesktopIconsInRect();
      if (moved) {
        this.suppressNextDesktopWallpaperClick = true;
        window.setTimeout(() => { this.suppressNextDesktopWallpaperClick = false; }, 0);
      }
      this.desktopSelection = null;
    }
    if (this.dragState) this.windows?.endDrag();
    this.dragState = null;
    this.resizeState = null;
    // Later: the click that follows may still open, close or minimize something.
    if (this.isOpen) this.windows?.schedule();
    if (this.chromeResizeState) this.saveDesktopSizing();
    this.chromeResizeState = null;
  }

  beginChromeResize(event: MouseEvent, kind: 'taskbar' | 'start-menu' | 'winamp'): void {
    event.preventDefault();
    event.stopPropagation();
    this.chromeResizeState = {
      kind, startX: event.clientX, startY: event.clientY,
      startHeight: kind === 'taskbar' ? this.desktopTaskbarHeight : this.desktopStartMenuSize.height,
      startWidth: this.desktopStartMenuSize.width,
      startScale: this.effectiveWinampScale
    };
  }

  private handleChromeResize(event: MouseEvent): void {
    const state = this.chromeResizeState;
    if (!state) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (state.kind === 'taskbar') {
      this.desktopTaskbarHeight = Math.round(Math.max(32, Math.min(58, state.startHeight - dy)));
    } else if (state.kind === 'start-menu') {
      this.desktopStartMenuSize = {
        width: Math.round(Math.max(400, Math.min(Math.min(620, window.innerWidth - 12), state.startWidth + dx))),
        height: Math.round(Math.max(380, Math.min(Math.min(680, window.innerHeight - this.desktopTaskbarHeight - 12), state.startHeight - dy)))
      };
    } else {
      const delta = Math.abs(dx) >= Math.abs(dy) ? dx / this.winampNativeWidth : dy / this.getWinampContentHeight();
      this.winampScale = Math.max(0.85, Math.min(2.5, state.startScale + delta));
      this.fitPlayerWindowToSkin();
    }
  }

  private loadDesktopSizing(): void {
    try {
      const saved = JSON.parse(this.readDesktopValue('everload.windows.desktopSizing') || '{}');
      this.desktopTaskbarHeight = Math.max(32, Math.min(58, Number(saved.taskbarHeight) || 32));
      this.desktopStartMenuSize = {
        width: Math.max(400, Math.min(620, Number(saved.startWidth) || 470)),
        height: Math.max(380, Math.min(680, Number(saved.startHeight) || 500))
      };
      const scale = Number(saved.winampScale);
      const legacyDefault = scale === 1.1 && saved.winampSizingVersion !== 2;
      this.winampScale = Number.isFinite(scale) && scale > 0 && !legacyDefault
        ? Math.max(0.85, Math.min(2.5, scale)) : 1.65;
    } catch { /* Ignore invalid local sizing preferences. */ }
  }

  private saveDesktopSizing(): void {
    try {
      this.writeDesktopValue('everload.windows.desktopSizing', JSON.stringify({
        taskbarHeight: this.desktopTaskbarHeight,
        startWidth: this.desktopStartMenuSize.width,
        startHeight: this.desktopStartMenuSize.height,
        winampScale: this.winampScale,
        winampSizingVersion: 2
      }));
    } catch { /* Storage may be unavailable in private browsing. */ }
  }

  private clampDesktopIconPosition(x: number, y: number): { x: number; y: number } {
    const iconWidth = 92;
    const iconHeight = 74;
    const maxX = Math.max(18, window.innerWidth - iconWidth - 8);
    const maxY = Math.max(24, window.innerHeight - this.desktopTaskbarHeight - iconHeight - 8);
    const snappedX = 18 + Math.round((x - 18) / 100) * 100;
    const snappedY = 24 + Math.round((y - 24) / 78) * 78;
    return {
      x: Math.max(18, Math.min(18 + Math.floor((maxX - 18) / 100) * 100, snappedX)),
      y: Math.max(24, Math.min(24 + Math.floor((maxY - 24) / 78) * 78, snappedY))
    };
  }

  private desktopIconMoveIsFree(
    positions: Record<DesktopIconId, { x: number; y: number }>,
    movingIds: DesktopIconId[]
  ): boolean {
    const moving = new Set(movingIds);
    const occupied: { x: number; y: number }[] = [];
    for (const id of Object.keys(positions) as DesktopIconId[]) {
      if (moving.has(id)) continue;
      const pos = positions[id];
      occupied.push(pos);
    }
    for (const id of movingIds) {
      const pos = positions[id];
      if (occupied.some(other => Math.abs(other.x - pos.x) < 92 && Math.abs(other.y - pos.y) < 74)) return false;
      occupied.push(pos);
    }
    return true;
  }

  private loadDesktopIconPositions(): void {
    let saved: Partial<Record<DesktopIconId, { x: number; y: number }>> = {};
    try {
      saved = JSON.parse(this.readDesktopValue('everload.windows.desktopIcons') || '{}') || {};
    } catch { /* Arrange the default icons even when browser storage is unavailable. */ }
    const positions = { ...this.desktopIconPositions };
    for (const id of Object.keys(positions) as DesktopIconId[]) {
      const candidate = saved[id];
      if (Number.isFinite(candidate?.x) && Number.isFinite(candidate?.y)) {
        positions[id] = candidate!;
      }
    }
    this.desktopIconPositions = this.fitDesktopIconPositions(positions);
  }

  private fitDesktopIconPositions(positions: Record<DesktopIconId, { x: number; y: number }>): Record<DesktopIconId, { x: number; y: number }> {
    const next = { ...positions };
    const occupied: { x: number; y: number }[] = [];
    const cols = Math.max(1, Math.floor((window.innerWidth - 92 - 18) / 100) + 1);
    const rows = Math.max(1, Math.floor((window.innerHeight - this.desktopTaskbarHeight - 74 - 24) / 78) + 1);
    const isFree = (pos: { x: number; y: number }) => !occupied.some(other => Math.abs(other.x - pos.x) < 92 && Math.abs(other.y - pos.y) < 74);
    for (const id of Object.keys(next) as DesktopIconId[]) {
      let pos = this.clampDesktopIconPosition(next[id].x, next[id].y);
      if (!isFree(pos)) {
        for (let cell = 0; cell < cols * rows; cell++) {
          const candidate = { x: 18 + (cell % cols) * 100, y: 24 + Math.floor(cell / cols) * 78 };
          if (isFree(candidate)) { pos = candidate; break; }
        }
      }
      next[id] = pos;
      occupied.push(pos);
    }
    return next;
  }

  private saveDesktopIconPositions(): void {
    try { this.writeDesktopValue('everload.windows.desktopIcons', JSON.stringify(this.desktopIconPositions)); }
    catch { /* Storage may be unavailable in private browsing. */ }
  }

  get isWinampSkin(): boolean {
    return this.playerSkin === 'winamp' || this.playerSkin === 'winamp-legacy';
  }

  private get winampNativeWidth(): number {
    return this.playerSkin === 'winamp-legacy' ? 300 : 275;
  }

  private getWinampContentHeight(): number {
    if (this.usesWaSkin) return (this.waShaded ? 14 : 116) + (this.waEqVisible ? 116 : 0) + (this.waPlVisible ? 174 : 0);
    if (this.waShaded) return 26;
    if (this.playerSkin === 'winamp-legacy') return 145 + (this.waEqVisible ? 132 : 0) + (this.waPlVisible ? 172 : 0);
    return 116 + (this.waEqVisible ? 120 : 0) + (this.waPlVisible ? 120 : 0);
  }

  get effectiveWinampScale(): number {
    const preferred = Math.max(0.85, Math.min(2.5, this.winampScale));
    if (typeof window === 'undefined') return preferred;
    const taskbarHeight = this.isDesktopWmp && !this.isFullscreen ? this.desktopTaskbarHeight : 0;
    return Math.min(preferred, (window.innerWidth - 24) / this.winampNativeWidth,
      (window.innerHeight - taskbarHeight - 24) / this.getWinampContentHeight());
  }

  private getWinampWindowSize(): { width: number; height: number } {
    return {
      width: Math.ceil(this.winampNativeWidth * this.effectiveWinampScale) + 8,
      height: Math.ceil(this.getWinampContentHeight() * this.effectiveWinampScale) + 8
    };
  }

  getWindowZIndex(target: DesktopWindowTarget): number {
    return this.desktopWindowZOrder[target];
  }

  private selectDesktopIconsInRect(): void {
    if (!this.desktopSelection) return;
    const rect = {
      left: Math.min(this.desktopSelection.startX, this.desktopSelection.currentX),
      top: Math.min(this.desktopSelection.startY, this.desktopSelection.currentY),
      right: Math.max(this.desktopSelection.startX, this.desktopSelection.currentX),
      bottom: Math.max(this.desktopSelection.startY, this.desktopSelection.currentY)
    };
    const selected = Object.entries(this.desktopIconPositions)
      .filter(([, pos]) => {
        const iconRect = {
          left: pos.x,
          top: pos.y,
          right: pos.x + 92,
          bottom: pos.y + 74
        };
        return iconRect.left < rect.right &&
          iconRect.right > rect.left &&
          iconRect.top < rect.bottom &&
          iconRect.bottom > rect.top;
      })
      .map(([id]) => id as DesktopIconId);
    this.desktopSelectedIcons = new Set(selected);
  }

  async toggleFullscreen(): Promise<void> {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    const target = this.desktopPanel?.nativeElement;
    if (target?.requestFullscreen) {
      await target.requestFullscreen().catch(() => {});
    }
  }

  onSeek(e: MouseEvent): void {
    const bar = e.currentTarget as HTMLElement;
    const rect = bar.getBoundingClientRect();
    const pct = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0;
    const duration = this.state?.duration ?? 0;
    if (duration > 0) this.musicService.mainPlayer.seek(pct * duration);
  }

  playerHasCover(): boolean {
    return !!this.playerCoverUrl();
  }

  playerCoverUrl(): string {
    return this.musicService.getPlaybackCoverUrl(this.state?.currentTrack, this.state?.pathId);
  }

  get currentTrackSizeLabel(): string {
    return this.formatBytes(this.state?.currentTrack?.size || 0);
  }

  get queueDurationLabel(): string {
    const seconds = this.winampQueue.tracks.reduce((total, track) => total + (track.duration || 0), 0);
    return this.fmt(seconds);
  }

  isLiked(track: MusicMetadataDto): boolean {
    const pid = track.nasPathId ?? this.state?.pathId;
    if (pid === null || pid === undefined) return false;
    return this.likedItems.some(f => f.trackPath === track.path && Number(f.nasPathId) === Number(pid));
  }

  toggleLike(e: Event, track: MusicMetadataDto): void {
    e.stopPropagation();
    const pid = track.nasPathId ?? this.state?.pathId;
    if (pid === null || pid === undefined) return;
    const wasLiked = this.isLiked(track);
    if (wasLiked) {
      this.likedItems = this.likedItems.filter(f => !(f.trackPath === track.path && f.nasPathId === pid));
    } else {
      this.likedItems = [...this.likedItems, { trackPath: track.path, nasPathId: pid }];
    }
    this.musicService.toggleFavorite(track.path, track.title || track.name, track.artist || '', track.album || '', pid as number).subscribe({
      next: (res: any) => {
        const nowLiked = this.isLiked(track);
        if (res.isFavorite && !nowLiked) {
          this.likedItems = [...this.likedItems, { trackPath: track.path, nasPathId: pid }];
        } else if (!res.isFavorite && nowLiked) {
          this.likedItems = this.likedItems.filter(f => !(f.trackPath === track.path && f.nasPathId === pid));
        }
      },
      error: () => {
        if (wasLiked) {
          this.likedItems = [...this.likedItems, { trackPath: track.path, nasPathId: pid }];
        } else {
          this.likedItems = this.likedItems.filter(f => !(f.trackPath === track.path && f.nasPathId === pid));
        }
      }
    });
  }

  openMusicManager(tab: 'properties' | 'queue' | 'history' | 'stats' | 'playlists' | 'review' | 'artists' = this.musicManagerTab): void {
    if (!this.canManageNas) return;
    this.musicManagerOpen = true;
    this.musicManagerMinimized = false;
    this.musicManagerTab = tab;
    this.focusWindow('manager');
    this.desktopStartOpen = false;
    this.loadManagerTab(tab);
  }

  private loadManagerTab(tab: string): void {
    if (tab === 'history') this.loadMusicHistory();
    if (tab === 'stats') this.loadStats();
    if (tab === 'playlists') this.loadPlaylists();
    if (tab === 'review') this.loadMetadataReview();
    if (tab === 'artists') this.loadArtistReview();
  }

  closeMusicManager(): void {
    this.musicManagerOpen = false;
    this.musicManagerMinimized = false;
    this.focusNextVisibleWindow('manager');
  }

  loadMusicHistory(): void {
    this.musicService.getHistory(60).subscribe({
      next: items => { this.historyItems = items || []; },
      error: () => { this.historyItems = []; }
    });
  }

  loadStats(): void {
    if (this.statsLoading) return;
    this.statsLoading = true;
    this.musicService.getListeningStats(15).subscribe({
      next: data => { this.statsData = data; this.statsLoading = false; },
      error: () => { this.statsLoading = false; }
    });
  }

  loadPlaylists(): void {
    this.playlistsLoading = true;
    this.musicService.getPlaylists().subscribe({
      next: pl => {
        this.playlists = pl || [];
        if (this.selectedPlaylist) {
          this.selectedPlaylist = this.playlists.find(p => p.id === this.selectedPlaylist.id) || this.playlists[0] || null;
        } else {
          this.selectedPlaylist = this.playlists[0] || null;
        }
        this.playlistsLoading = false;
      },
      error: () => { this.playlistsLoading = false; }
    });
  }

  loadMetadataReview(): void {
    if (!this.canManageNas) {
      this.metadataReviewItems = [];
      this.metadataReviewStatus = 'No tienes permisos para editar metadatos.';
      return;
    }
    const pathId = this.state?.pathId ?? this.winampQueue.pathId;
    if (!pathId) {
      this.metadataReviewItems = [];
      this.metadataReviewStatus = 'Selecciona una biblioteca o reproduce una canción del NAS.';
      return;
    }

    this.metadataReviewLoading = true;
    this.metadataReviewStatus = '';
    this.musicService.getLibraryOverview(pathId, 5000).subscribe({
      next: overview => {
        const tracks = overview.tracks || [];
        this.metadataReviewItems = tracks
          .map(track => ({ track, pathId, reason: this.metadataReviewReason(track), status: 'idle' as const }))
          .filter(item => !!item.reason)
          .slice(0, 120);
        this.metadataReviewStatus = this.metadataReviewItems.length
          ? `${this.metadataReviewItems.length} canciones para revisar`
          : 'No hay metadatos pendientes de revisar.';
        this.metadataReviewLoading = false;
      },
      error: () => {
        this.metadataReviewItems = [];
        this.metadataReviewStatus = 'No se pudo cargar la revisión.';
        this.metadataReviewLoading = false;
      }
    });
  }

  previewReviewMetadata(item: MetadataReviewItem): void {
    if (!this.canManageNas) return;
    const query = item.track.title || item.track.name || item.track.path;
    if (!query || item.status === 'loading') return;
    item.status = 'loading';
    item.suggestion = undefined;
    this.musicService.fetchYoutubeMetadata(query).subscribe({
      next: res => {
        if (res.found && res.title) {
          item.suggestion = {
            title: res.title || '',
            artist: res.artist || '',
            album: res.album || '',
            rawTitle: res.rawTitle,
            channelName: res.channelName
          };
          item.status = 'suggested';
        } else {
          item.status = 'error';
        }
      },
      error: () => { item.status = 'error'; }
    });
  }

  acceptReviewMetadata(item: MetadataReviewItem): void {
    if (!this.canManageNas) return;
    if (!item.suggestion || item.status === 'loading') return;
    item.status = 'loading';
    const title = item.suggestion.title || item.track.title || item.track.name || '';
    const artist = item.suggestion.artist || item.track.artist || '';
    const album = item.suggestion.album || item.track.album || '';
    this.nasService.updateMetadata(item.pathId, item.track.path, title, artist, album, (item.track as any).year || '').subscribe({
      next: () => {
        item.track.title = title;
        item.track.artist = artist;
        item.track.album = album;
        item.reason = '';
        item.status = 'saved';
        this.metadataReviewStatus = 'Metadatos guardados.';
      },
      error: () => {
        item.status = 'error';
        this.metadataReviewStatus = 'No se pudieron guardar esos metadatos.';
      }
    });
  }

  rejectReviewMetadata(item: MetadataReviewItem): void {
    item.status = 'rejected';
    item.suggestion = undefined;
  }

  loadArtistReview(): void {
    if (!this.canManageNas) {
      this.artistReviewItems = [];
      this.artistReviewStatus = 'No tienes permisos para gestionar artistas.';
      return;
    }
    const pathId = this.state?.pathId ?? this.winampQueue.pathId;
    if (!pathId) {
      this.artistReviewItems = [];
      this.artistReviewStatus = 'Selecciona una biblioteca o reproduce una canción del NAS.';
      return;
    }

    this.artistReviewLoading = true;
    this.artistReviewStatus = '';
    forkJoin({
      overview: this.musicService.getLibraryOverview(pathId, 5000),
      profiles: this.musicService.getArtistProfiles()
    }).subscribe({
      next: ({ overview, profiles }) => {
        const profileByKey = new Map<string, ArtistProfileDto>();
        profiles.forEach(profile => {
          [profile.name, ...(profile.aliases || '').split(/[\n,]+/)]
            .map(value => value.trim())
            .filter(Boolean)
            .forEach(value => this.artistNameParts(value).forEach(key => profileByKey.set(this.cleanMeta(key), profile)));
        });
        const groups = new Map<string, ArtistReviewItem>();

        (overview.tracks || []).forEach(track => {
          this.artistNameParts(track.artist || '').forEach(name => {
            const key = this.cleanMeta(name);
            if (!key || this.isSuspiciousMetadataArtist(name) || this.rejectedArtistImageKeys.has(key)) return;
            const profile = profileByKey.get(key);
            const imageUrl = this.profileImage(profile);
            if (imageUrl) return;
            if (!groups.has(key)) {
              groups.set(key, { artist: profile?.name || name, tracks: [track], profile, imageUrl, status: 'idle' });
            } else {
              const item = groups.get(key)!;
              if (!item.tracks.some(existing => existing.path === track.path)) item.tracks.push(track);
            }
          });
        });

        this.artistReviewItems = Array.from(groups.values())
          .sort((a, b) => b.tracks.length - a.tracks.length || a.artist.localeCompare(b.artist))
          .slice(0, 120);
        this.artistReviewStatus = this.artistReviewItems.length
          ? `${this.artistReviewItems.length} artistas sin foto revisada`
          : 'No hay artistas pendientes de foto.';
        this.artistReviewLoading = false;
      },
      error: () => {
        this.artistReviewItems = [];
        this.artistReviewStatus = 'No se pudo cargar la revisión de artistas.';
        this.artistReviewLoading = false;
      }
    });
  }

  previewArtistImage(item: ArtistReviewItem): void {
    if (!this.canManageNas) return;
    if (item.status === 'loading') return;
    item.status = 'loading';
    item.suggestionUrl = undefined;
    this.musicService.getArtistImage(item.artist).subscribe({
      next: result => {
        if (result.found && result.imageUrl) {
          item.suggestionUrl = result.imageUrl;
          item.status = 'suggested';
        } else {
          item.status = 'error';
        }
      },
      error: () => { item.status = 'error'; }
    });
  }

  acceptArtistImage(item: ArtistReviewItem): void {
    if (!this.canManageNas) return;
    if (!item.suggestionUrl || item.status === 'loading') return;
    item.status = 'loading';
    const saveImage = (profile: ArtistProfileDto) => {
      this.musicService.uploadArtistImageFromUrl(profile.id, item.suggestionUrl!).subscribe({
        next: updated => {
          item.profile = updated;
          item.imageUrl = this.profileImage(updated);
          item.status = 'saved';
          this.artistReviewStatus = 'Imagen de artista guardada.';
        },
        error: () => {
          item.status = 'error';
          this.artistReviewStatus = 'No se pudo guardar la imagen.';
        }
      });
    };

    if (item.profile) {
      saveImage(item.profile);
    } else {
      this.musicService.createArtistProfile(item.artist).subscribe({
        next: profile => saveImage(profile),
        error: () => {
          item.status = 'error';
          this.artistReviewStatus = 'No se pudo crear el perfil de artista.';
        }
      });
    }
  }

  rejectArtistImage(item: ArtistReviewItem): void {
    if (!this.canManageNas) return;
    this.rejectedArtistImageKeys.add(this.cleanMeta(item.artist));
    item.status = 'rejected';
    item.suggestionUrl = undefined;
  }

  private artistNameParts(value: string): string[] {
    const raw = (value || '').trim();
    if (!raw) return [];
    const parts = raw
      .split(/\s*(?:,|;|&|\+|\/|\bfeat\b\.?|\bft\b\.?|\bcon\b|\band\b| y )\s*/i)
      .map(part => part.trim())
      .filter(Boolean);
    const unique = new Map<string, string>();
    (parts.length ? parts : [raw]).forEach(part => {
      const key = this.cleanMeta(part);
      if (key && !unique.has(key)) unique.set(key, part);
    });
    return Array.from(unique.values());
  }

  private profileImage(profile?: ArtistProfileDto): string {
    if (!profile?.imageUrl) return '';
    return profile.imageUrl.startsWith('http') ? profile.imageUrl : `${this.musicService.BASE}${profile.imageUrl}`;
  }

  private metadataReviewReason(track: MusicMetadataDto): string {
    const reasons: string[] = [];
    if (!this.cleanMeta(track.title) || this.cleanMeta(track.title) === this.cleanMeta(track.name)) reasons.push('título');
    if (!this.cleanMeta(track.artist) || this.isSuspiciousMetadataArtist(track.artist)) reasons.push('artista');
    if (!this.cleanMeta(track.album)) reasons.push('álbum');
    return reasons.length ? `Falta o revisar: ${reasons.join(', ')}` : '';
  }

  private isSuspiciousMetadataArtist(value: string): boolean {
    const key = this.cleanMeta(value);
    if (!key) return true;
    return /\b(clean edit|audio edit|extended edit|radio edit|lyrics?|lyric video)\b/.test(key)
      || /\b(vevo|official|topic|records|recordings|music tv|musictv|entertainment|official channel)\b/.test(key)
      || key === 'dj clean edit'
      || key === 'unknown'
      || key === 'desconocido';
  }

  private cleanMeta(value: string): string {
    return (value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  createPlaylist(): void {
    const name = this.newPlaylistName.trim();
    if (!name) return;
    this.musicService.createPlaylist(name).subscribe({
      next: pl => { this.playlists = [pl, ...this.playlists]; this.selectedPlaylist = pl; this.newPlaylistName = ''; }
    });
  }

  deletePlaylist(id: number, e: Event): void {
    e.stopPropagation();
    this.musicService.deletePlaylist(id).subscribe({
      next: () => { this.playlists = this.playlists.filter(p => p.id !== id); }
    });
  }

  startRenamePlaylist(pl: any, e: Event): void {
    e.stopPropagation();
    this.renamingPlaylistId = pl.id;
    this.renamingPlaylistName = pl.name;
  }

  confirmRenamePlaylist(pl: any): void {
    const name = this.renamingPlaylistName.trim();
    if (!name) return;
    this.musicService.renamePlaylist(pl.id, name).subscribe({
      next: updated => {
        const idx = this.playlists.findIndex(p => p.id === pl.id);
        if (idx >= 0) this.playlists[idx] = updated;
        this.renamingPlaylistId = null;
      }
    });
  }

  addCurrentTrackToPlaylist(playlistId: number): void {
    const track = this.state?.currentTrack;
    const pathId = track?.nasPathId ?? this.state?.pathId ?? this.winampQueue.pathId;
    const playlist = this.playlists.find(pl => pl.id === playlistId);
    if (!track || pathId == null || this.isTrackInPlaylist(playlist, track, pathId)) return;
    this.musicService.addTrackToPlaylist(playlistId, track, pathId).subscribe({
      next: () => this.loadPlaylists()
    });
  }

  selectPlaylist(pl: any): void {
    this.selectedPlaylist = pl;
    this.playlistLibraryTracks = [];
    this.playlistSearchQuery = '';
  }

  playSelectedPlaylist(): void {
    if (!this.selectedPlaylist?.tracks?.length) return;
    this.queuePlaylist(this.selectedPlaylist, 0);
  }

  playPlaylistTrack(index: number): void {
    if (!this.selectedPlaylist?.tracks?.[index]) return;
    if (this.selectedPlaylist.tracks[index].available === false) return;
    this.queuePlaylist(this.selectedPlaylist, index);
  }

  private queuePlaylist(playlist: any, originalIndex: number): void {
    const playable = playlist.tracks
      .map((track: any, index: number) => ({ track, index }))
      .filter(({ track }: any) => track.available !== false);
    if (!playable.length) return;
    const next = playable.findIndex(({ index }: any) => index >= originalIndex);
    const startIndex = next < 0 ? playable.length - 1 : next;
    const tracks = playable.map(({ track }: any) => this.playlistTrackToMusic(track));
    this.musicService.setQueue(tracks[startIndex].nasPathId ?? this.state?.pathId ?? this.winampQueue.pathId, tracks, startIndex);
  }

  removeSelectedPlaylistTrack(trackId: number, event?: Event): void {
    event?.stopPropagation();
    if (!this.selectedPlaylist?.id) return;
    this.musicService.removeTrackFromPlaylist(this.selectedPlaylist.id, trackId).subscribe({
      next: () => this.loadPlaylists()
    });
  }

  searchTracksForPlaylist(): void {
    const pathId = this.state?.pathId ?? this.winampQueue.pathId;
    if (!pathId) return;
    const query = this.playlistSearchQuery.trim();
    this.playlistLibraryLoading = true;
    if (query) {
      this.musicService.search(pathId, undefined, query, 80).subscribe({
        next: tracks => {
          this.playlistLibraryTracks = tracks.filter(track => !track.directory).slice(0, 80);
          this.playlistLibraryLoading = false;
        },
        error: () => { this.playlistLibraryTracks = []; this.playlistLibraryLoading = false; }
      });
      return;
    }

    this.musicService.getLibraryOverview(pathId, 5000).subscribe({
      next: result => {
        const tracks = result.tracks || [];
        this.playlistLibraryTracks = tracks.filter((track: MusicMetadataDto) => !track.directory).slice(0, 80);
        this.playlistLibraryLoading = false;
      },
      error: () => { this.playlistLibraryTracks = []; this.playlistLibraryLoading = false; }
    });
  }

  addTrackToSelectedPlaylist(track: MusicMetadataDto, event?: Event): void {
    event?.stopPropagation();
    if (!this.selectedPlaylist?.id) return;
    const pathId = track.nasPathId ?? this.state?.pathId ?? this.winampQueue.pathId;
    if (!pathId || this.isTrackInSelectedPlaylist(track)) return;
    this.musicService.addTrackToPlaylist(this.selectedPlaylist.id, track, pathId).subscribe({
      next: () => this.loadPlaylists()
    });
  }

  isTrackInSelectedPlaylist(track: MusicMetadataDto): boolean {
    const pathId = track.nasPathId ?? this.state?.pathId ?? this.winampQueue.pathId;
    return this.isTrackInPlaylist(this.selectedPlaylist, track, pathId);
  }

  isCurrentTrackInPlaylist(pl: any): boolean {
    const track = this.state?.currentTrack;
    const pathId = track?.nasPathId ?? this.state?.pathId ?? this.winampQueue.pathId;
    return this.isTrackInPlaylist(pl, track || null, pathId);
  }

  private isTrackInPlaylist(pl: any, track: MusicMetadataDto | null, pathId?: number | null): boolean {
    if (!pl || !track) return false;
    const pid = track.nasPathId ?? pathId;
    return (pl.tracks ?? []).some((t: any) => t.trackPath === track.path && (pid == null || t.nasPathId === pid));
  }

  private playlistTrackToMusic(t: any): MusicMetadataDto {
    return {
      name: t.title || t.trackPath,
      path: t.trackPath,
      directory: false,
      size: 0,
      lastModified: '',
      title: t.title || '',
      artist: t.artist || '',
      album: t.album || '',
      duration: t.durationSeconds || 0,
      format: '',
      bpm: 0,
      hasCover: false,
      source: t.source || 'nas',
      available: t.available,
      nasPathId: t.nasPathId
    };
  }

  playPlaylist(pl: any): void {
    if (!pl.tracks?.length) return;
    this.queuePlaylist(pl, 0);
  }

  loadLyricsForTrack(): void {
    const track = this.state?.currentTrack;
    const pathId = this.state?.pathId;
    if (!track || pathId == null || track.source === 'youtube' || track.source === 'local') {
      this.lyricsLines = []; this.lyricsPlain = ''; this.lyricsSource = 'none';
      return;
    }
    if (this.lyricsTrackPath === track.path) return;
    this.lyricsTrackPath = track.path;
    this.lyricsLoading = true;
    this.lyricsLines = []; this.lyricsPlain = '';
    this.musicService.getLyrics(pathId, track.path, track.title || track.name, track.artist, track.duration)
      .subscribe({
        next: res => {
          this.lyricsSource = (res.source as any) || 'none';
          if ((res.source === 'file' || res.source === 'lrclib') && res.lrc) {
            this.lyricsLines = this.parseLrc(res.lrc);
          } else if (res.source === 'lrclib_plain' && res.plain) {
            this.lyricsPlain = res.plain;
          }
          this.lyricsLoading = false;
        },
        error: () => { this.lyricsLoading = false; this.lyricsSource = 'none'; }
      });
  }

  private parseLrc(lrc: string): { time: number; text: string }[] {
    const lines: { time: number; text: string }[] = [];
    const re = /\[(\d{2}):(\d{2})\.(\d{1,3})\](.*)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lrc)) !== null) {
      const min = Number.parseInt(m[1], 10);
      const sec = Number.parseInt(m[2], 10);
      const ms  = Number.parseInt(m[3].padEnd(3, '0'), 10);
      const text = m[4].trim();
      lines.push({ time: min * 60 + sec + ms / 1000, text });
    }
    return lines.sort((a, b) => a.time - b.time);
  }

  playQueueTrack(index: number): void {
    if (!this.winampQueue.tracks[index]) return;
    this.musicService.setQueue(this.winampQueue.pathId, this.winampQueue.tracks, index);
  }

  moveQueueTrack(index: number, direction: -1 | 1): void {
    const nextIndex = index + direction;
    const tracks = [...this.winampQueue.tracks];
    if (!tracks[index] || !tracks[nextIndex]) return;
    [tracks[index], tracks[nextIndex]] = [tracks[nextIndex], tracks[index]];
    const currentPath = this.state?.currentTrack?.path;
    const activeIndex = currentPath ? tracks.findIndex(track => track.path === currentPath) : this.winampQueue.index;
    this.musicService.updateQueue(this.winampQueue.pathId, tracks, activeIndex);
  }

  removeQueueTrack(index: number): void {
    const tracks = this.winampQueue.tracks.filter((_, i) => i !== index);
    const currentPath = this.state?.currentTrack?.path;
    const activeIndex = currentPath ? tracks.findIndex(track => track.path === currentPath) : Math.min(index, tracks.length - 1);
    this.musicService.updateQueue(this.winampQueue.pathId, tracks, activeIndex);
  }

  clearQueue(): void {
    this.musicService.updateQueue(this.winampQueue.pathId, [], -1);
  }

  playHistoryItem(item: any): void {
    if (item.available === false) return;
    const pathId = Number(item.nasPathId ?? item.pathId ?? this.state?.pathId ?? 0);
    const trackPath = item.trackPath || item.path;
    if (!pathId || !trackPath) return;
    const track: MusicMetadataDto = {
      name: item.title || item.name || trackPath.split(/[\\/]/).pop() || trackPath,
      path: trackPath,
      directory: false,
      size: item.size || 0,
      lastModified: item.playedAt || item.lastModified || '',
      title: item.title || item.name || '',
      artist: item.artist || '',
      album: item.album || '',
      duration: item.durationSeconds || item.duration || 0,
      format: item.format || '',
      bpm: item.bpm || 0,
      hasCover: !!item.hasCover,
      source: 'nas',
      nasPathId: pathId,
    };
    this.musicService.setQueue(pathId, [track], 0);
  }

  downloadCurrentMetadata(format: 'json' | 'csv' = 'json'): void {
    if (!this.state?.currentTrack) return;
    this.downloadMetadata([this.state.currentTrack], `everload-current-track.${format}`, format);
  }

  downloadQueueMetadata(format: 'json' | 'csv' = 'json'): void {
    this.downloadMetadata(this.winampQueue.tracks, `everload-queue-metadata.${format}`, format);
  }

  downloadHistoryMetadata(format: 'json' | 'csv' = 'json'): void {
    const tracks = this.historyItems.map(item => ({
      title: item.title || item.name || '',
      artist: item.artist || '',
      album: item.album || '',
      path: item.trackPath || item.path || '',
      duration: item.durationSeconds || item.duration || 0,
      playedAt: item.playedAt || item.createdAt || '',
      nasPathId: item.nasPathId ?? item.pathId ?? '',
    }));
    this.downloadMetadata(tracks, `everload-history-metadata.${format}`, format);
  }

  refreshCoverForCurrentTrack(): void {
    if (!this.state?.currentTrack) return;
    this.musicService.fetchCoverIfNeeded(this.state.currentTrack, true);
    this.musicManagerStatus = 'WINDOWS.MANAGER_STATUS_METADATA_REQUESTED';
  }

  // ── Metadata editing (XP Music Manager) ──────────────────────────────────
  metadataEditing = false;
  metaTitle = '';
  metaArtist = '';
  metaAlbum = '';
  metaYear = '';
  metadataLoading = false;
  metadataYtLoading = false;
  coverFile: File | null = null;
  coverPreviewUrl = '';
  coverUploading = false;
  metadataSuggestion: { title: string; artist: string; album: string; rawTitle?: string; channelName?: string } | null = null;

  /** Song of the open form: another one may start playing before the person saves. */
  private editing: { track: MusicMetadataDto; pathId: number } | null = null;

  private get editTarget(): { track: MusicMetadataDto; pathId: number } | null {
    if (this.editing) return this.editing;
    const track = this.state?.currentTrack;
    return track ? { track, pathId: track.nasPathId ?? this.state?.pathId ?? this.winampQueue.pathId } : null;
  }

  get editCoverUrl(): string {
    const target = this.editTarget;
    return target ? this.musicService.getPlaybackCoverUrl(target.track, target.pathId) : '';
  }

  openMetadataEdit(): void {
    this.editing = null;
    this.editing = this.editTarget;
    if (!this.editing) return;
    const t = this.editing.track;
    this.metaTitle = t.title || t.name || '';
    this.metaArtist = t.artist || '';
    this.metaAlbum = t.album || '';
    this.metaYear = (t as any).year || '';
    this.metadataSuggestion = null;
    this.metadataEditing = true;
    this.clearCoverPreview();
    this.musicManagerStatus = '';
  }

  cancelMetadataEdit(): void {
    this.clearCoverPreview();
    this.metadataEditing = false;
    this.editing = null;
    this.metadataSuggestion = null;
    this.musicManagerStatus = '';
  }

  onCoverFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      this.clearCoverPreview();
      this.musicManagerStatus = 'WINDOWS.MANAGER_COVER_INVALID';
      input.value = '';
      return;
    }
    this.clearCoverPreview();
    this.coverFile = file;
    this.coverPreviewUrl = URL.createObjectURL(file);
    input.value = '';
    this.musicManagerStatus = '';
  }

  uploadTrackCover(): void {
    const { track, pathId } = this.editTarget ?? {};
    if (!track || !pathId || !this.coverFile || !this.canManageNas || this.coverUploading) return;
    this.coverUploading = true;
    this.nasService.uploadTrackCover(pathId, track.path, this.coverFile).subscribe({
      next: () => {
        track.hasCover = true;
        this.musicService.coverOverrideMap.delete(track.path);
        this.musicService.invalidateTrackCover(pathId, track.path);
        this.musicService.fetchCoverIfNeeded(track);
        this.coverUploading = false;
        this.clearCoverPreview();
        this.musicManagerStatus = 'WINDOWS.MANAGER_COVER_SAVED';
      },
      error: (err) => {
        this.coverUploading = false;
        this.musicManagerStatus = err?.error?.error || 'WINDOWS.MANAGER_COVER_ERROR';
      }
    });
  }

  private clearCoverPreview(): void {
    if (this.coverPreviewUrl) URL.revokeObjectURL(this.coverPreviewUrl);
    this.coverPreviewUrl = '';
    this.coverFile = null;
  }

  saveMetadata(): void {
    const target = this.editTarget;
    if (!target || !this.canManageNas) return;
    const { track, pathId } = target;
    if (!pathId) { this.musicManagerStatus = 'WINDOWS.MANAGER_METADATA_ERROR'; return; }

    this.metadataLoading = true;
    this.musicManagerStatus = '';
    this.nasService.updateMetadata(pathId, track.path, this.metaTitle, this.metaArtist, this.metaAlbum, this.metaYear).subscribe({
      next: () => {
        // Update the in-memory track object so the UI reflects changes immediately
        track.title = this.metaTitle;
        track.artist = this.metaArtist;
        track.album = this.metaAlbum;
        (track as any).year = this.metaYear;
        this.metadataLoading = false;
        this.metadataEditing = false;
        this.editing = null;
        this.clearCoverPreview();
        this.metadataSuggestion = null;
        this.musicManagerStatus = 'WINDOWS.MANAGER_METADATA_SAVED';
        // Also update the MediaSession if available
        this.musicService.refreshMediaSessionMetadata();
      },
      error: (err) => {
        this.metadataLoading = false;
        this.musicManagerStatus = 'WINDOWS.MANAGER_METADATA_ERROR';
        console.error('Could not save track metadata', err);
      }
    });
  }

  fetchYoutubeMetadata(): void {
    const t = this.editTarget?.track;
    if (!t) return;
    const query = t.title || t.name || '';
    if (!query) return;

    this.metadataYtLoading = true;
    this.metadataSuggestion = null;
    this.musicManagerStatus = 'WINDOWS.MANAGER_FETCHING_YT';
    this.musicService.fetchYoutubeMetadata(query).subscribe({
      next: (res) => {
        this.metadataYtLoading = false;
        if (res.found && res.title) {
          this.metadataSuggestion = {
            title: res.title || '',
            artist: res.artist || '',
            album: res.album || '',
            rawTitle: res.rawTitle,
            channelName: res.channelName
          };
          this.musicManagerStatus = 'WINDOWS.MANAGER_YT_FOUND';
        } else {
          this.musicManagerStatus = 'WINDOWS.MANAGER_YT_NOT_FOUND';
        }
      },
      error: () => {
        this.metadataYtLoading = false;
        this.musicManagerStatus = 'WINDOWS.MANAGER_YT_NOT_FOUND';
      }
    });
  }

  applyMetadataSuggestion(): void {
    if (!this.metadataSuggestion) return;
    this.metaTitle = this.metadataSuggestion.title || this.metaTitle;
    this.metaArtist = this.metadataSuggestion.artist || this.metaArtist;
    this.metaAlbum = this.metadataSuggestion.album || this.metaAlbum;
    this.metadataSuggestion = null;
    this.musicManagerStatus = 'WINDOWS.MANAGER_YT_FOUND';
  }

  rejectMetadataSuggestion(): void {
    this.metadataSuggestion = null;
    this.musicManagerStatus = '';
  }

  private downloadMetadata(items: any[], filename: string, format: 'json' | 'csv'): void {
    if (!items.length || typeof document === 'undefined') return;
    const payload = format === 'json'
      ? JSON.stringify(items, null, 2)
      : this.toCsv(items);
    const blob = new Blob([payload], { type: format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    this.musicManagerStatus = 'WINDOWS.MANAGER_STATUS_METADATA_DOWNLOADED';
  }

  private toCsv(items: any[]): string {
    const keys = Array.from(items.reduce((set: Set<string>, item: any) => {
      Object.keys(item || {}).forEach(key => set.add(key));
      return set;
    }, new Set<string>()));
    const escape = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    return [keys.join(','), ...items.map(item => keys.map(key => escape(item[key])).join(','))].join('\n');
  }

  private formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '-';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
  }

  fmt(seconds: number): string {
    if (!seconds || seconds <= 0) return '—';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  startViz(): void {
    this.stopViz();
    this.drawViz();
  }

  private stopViz(): void {
    if (this.panelRaf) { cancelAnimationFrame(this.panelRaf); this.panelRaf = undefined; }
  }

  private drawViz(): void {
    if (!this.isOpen) return;
    const canvas = this.panelCanvas?.nativeElement;
    if (!canvas) { this.panelRaf = requestAnimationFrame(() => this.drawViz()); return; }

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.offsetWidth;
    const cssH = canvas.offsetHeight;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width  = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = cssW;
    const H = cssH;
    ctx.clearRect(0, 0, W, H);

    if      (this.vizMode === 'bars') this.drawBars(ctx, W, H);
    else if (this.vizMode === 'wave') this.drawWave(ctx, W, H);
    else                              this.drawScope(ctx, W, H);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.panelRaf = requestAnimationFrame(() => this.drawViz());
  }

  private drawBars(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const data = this.musicService.mainPlayer.getFrequencyData();
    const BAR_COUNT = 80;
    const gap  = 2;
    const barW = (W - gap * (BAR_COUNT - 1)) / BAR_COUNT;

    if (this.panelPeaks.length !== BAR_COUNT) this.panelPeaks = new Array(BAR_COUNT).fill(0);

    const baseline = H * 0.72;
    const maxBarH  = baseline * 0.95;
    const reflZone = H - baseline;
    const hueStep  = 240 / BAR_COUNT;

    for (let i = 0; i < BAR_COUNT; i++) {
      let value = 0;
      if (data) {
        const di = Math.floor((i / BAR_COUNT) * data.length * 0.75);
        value = Math.pow(data[di] / 255, 0.75);
      }
      const barH = Math.max(2, value * maxBarH);
      const x    = i * (barW + gap);
      const hue  = i * hueStep;

      const grad = ctx.createLinearGradient(0, baseline, 0, baseline - barH);
      grad.addColorStop(0,   `hsla(${hue},      100%,50%,0.9)`);
      grad.addColorStop(0.6, `hsla(${hue + 30}, 100%,62%,0.9)`);
      grad.addColorStop(1,   `hsla(${hue + 60}, 100%,78%,1)`);
      ctx.fillStyle  = grad;
      ctx.shadowColor = `hsla(${hue},100%,65%,0.7)`;
      ctx.shadowBlur  = 10;
      ctx.fillRect(x, baseline - barH, barW, barH);

      const reflH = Math.min(barH * 0.35, reflZone);
      ctx.shadowBlur  = 0;
      ctx.globalAlpha = 0.22;
      const rg = ctx.createLinearGradient(0, baseline, 0, baseline + reflH);
      rg.addColorStop(0, `hsla(${hue},100%,50%,0.7)`);
      rg.addColorStop(1, `hsla(${hue},100%,50%,0)`);
      ctx.fillStyle = rg;
      ctx.fillRect(x, baseline, barW, reflH);
      ctx.globalAlpha = 1;

      if (barH > this.panelPeaks[i]) this.panelPeaks[i] = barH;
      else this.panelPeaks[i] = Math.max(0, this.panelPeaks[i] - 1.2);
      if (this.panelPeaks[i] > 3) {
        ctx.shadowColor = '#fff'; ctx.shadowBlur = 6; ctx.fillStyle = '#fff';
        ctx.fillRect(x, baseline - this.panelPeaks[i] - 2, barW, 2);
      }
    }
    ctx.shadowBlur  = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(0, baseline); ctx.lineTo(W, baseline); ctx.stroke();
  }

  private drawWave(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const data    = this.musicService.mainPlayer.getTimeDomainData();
    const cy      = H / 2;
    const samples = data ? Math.min(data.length, W * 2) : 0;

    const drawLine = (alpha: number, blur: number, color: string, width: number, flip: boolean) => {
      ctx.shadowBlur  = blur;
      ctx.shadowColor = color;
      ctx.strokeStyle = color;
      ctx.lineWidth   = width;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i < samples; i++) {
        const x = (i / samples) * W;
        const v = (data![i] / 128.0) - 1;
        const y = cy + (flip ? -v : v) * cy * 0.85;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      if (!data) { ctx.moveTo(0, cy); ctx.lineTo(W, cy); }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    drawLine(1, 18, '#00e5ff', 2.5, false);
    drawLine(1, 6,  '#e0f7fa', 1.2, false);
    drawLine(0.3, 8, '#00e5ff', 1.5, true);
    ctx.shadowBlur = 0;
  }

  private drawScope(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const data    = this.musicService.mainPlayer.getTimeDomainData();
    const cy      = H / 2;
    const samples = data ? Math.min(data.length, W * 2) : 0;

    const areaGrad = ctx.createLinearGradient(0, 0, 0, H);
    areaGrad.addColorStop(0,   'rgba(29,185,84,0)');
    areaGrad.addColorStop(0.4, 'rgba(29,185,84,0.55)');
    areaGrad.addColorStop(0.5, 'rgba(29,185,84,0.8)');
    areaGrad.addColorStop(0.6, 'rgba(29,185,84,0.55)');
    areaGrad.addColorStop(1,   'rgba(29,185,84,0)');

    ctx.beginPath();
    ctx.moveTo(0, cy);
    for (let i = 0; i < samples; i++) {
      const x = (i / samples) * W;
      const v = (data![i] / 128.0) - 1;
      ctx.lineTo(x, cy + v * cy * 0.85);
    }
    if (!data || samples === 0) ctx.lineTo(W, cy);
    ctx.lineTo(W, cy); ctx.closePath();
    ctx.fillStyle = areaGrad; ctx.fill();

    ctx.shadowBlur = 14; ctx.shadowColor = '#1db954';
    ctx.strokeStyle = '#1db954'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < samples; i++) {
      const x = (i / samples) * W;
      const v = (data![i] / 128.0) - 1;
      i === 0 ? ctx.moveTo(x, cy + v * cy * 0.85) : ctx.lineTo(x, cy + v * cy * 0.85);
    }
    if (!data || samples === 0) { ctx.moveTo(0, cy); ctx.lineTo(W, cy); }
    ctx.stroke();

    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(29,185,84,0.3)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.stroke();
  }

  toggleStartMenu(): void {
    this.desktopStartOpen = !this.desktopStartOpen;
    this.desktopStartAllPrograms = false;
  }

  logoffDesktop(): void {
    this.desktopStartOpen = false;
    this.windows.save();
    this.authService.logout();
  }

  focusWindow(target: DesktopWindowTarget): void {
    this.windowMenu = null;
    const order = (Object.keys(this.desktopWindowZOrder) as DesktopWindowTarget[])
      .filter(window => window !== target)
      .sort((a, b) => this.desktopWindowZOrder[a] - this.desktopWindowZOrder[b]);
    order.push(target);
    order.forEach((window, index) => this.desktopWindowZOrder[window] = 9500 + index);
    this.activeDesktopWindow = target;
    this.desktopStartOpen = false;
  }

  onDesktopWindowActivate(event: Event): void {
    if (this.windowMenu && event.target instanceof Element && !event.target.closest('.np-window-system-menu')) this.windowMenu = null;
    this.closeWaPresetMenuOutside(event);
    if (!this.isOpen || !this.isDesktopWmp || this.isFullscreen || !(event.target instanceof Element)) return;
    const window = event.target.closest<HTMLElement>('[data-desktop-window]');
    const target = window?.dataset['desktopWindow'];
    if (target === 'player') this.waVisualizerFocused = !!window?.classList.contains('wa-visualizer-host');
    if (!window || !this.host.nativeElement.contains(window) || !target
      || !Object.prototype.hasOwnProperty.call(this.desktopWindowZOrder, target)
      || target === this.activeDesktopWindow) return;
    this.focusWindow(target as DesktopWindowTarget);
    this.cdr.detectChanges();
  }

  private focusNextVisibleWindow(hidden: DesktopWindowTarget): void {
    if (this.activeDesktopWindow !== hidden) return;
    const next = this.visibleDesktopTargets()
      .filter(target => target !== hidden)
      .sort((a, b) => this.desktopWindowZOrder[b] - this.desktopWindowZOrder[a])[0];
    if (next) this.focusWindow(next);
  }

  private visibleDesktopTargets(): DesktopWindowTarget[] {
    const visible: Record<DesktopWindowTarget, boolean> = {
      player: !this.playerMinimized,
      explorer: this.desktopExplorerOpen && !this.explorerMinimized,
      manager: this.musicManagerOpen && !this.musicManagerMinimized,
      messenger: this.messengerOpen && !this.messengerMinimized,
      youtube: this.youtubeDownloaderOpen && !this.youtubeDownloaderMinimized,
      browser: this.browserOpen && !this.browserMinimized,
      minesweeper: this.minesweeperOpen && !this.minesweeperMinimized,
      calculator: this.calculatorOpen && !this.calculatorMinimized,
      notepad: this.notepadOpen && !this.notepadMinimized,
      equalizer: this.equalizerOpen && !this.equalizerMinimized,
      snake: this.snakeOpen && !this.snakeMinimized,
      paint: this.paintOpen && !this.paintMinimized,
      recycle: this.recycleOpen && !this.recycleMinimized,
      rooms: this.roomsOpen && !this.roomsMinimized,
      bpm: this.bpmOpen && !this.bpmMinimized
    };
    for (const conversation of this.messengerConversations || []) visible[conversation.target] = !conversation.minimized;
    return (Object.keys(visible) as DesktopWindowTarget[]).filter(target => visible[target]);
  }

  showDesktop(): void {
    const visible = this.visibleDesktopTargets();
    if (visible.length) {
      this.desktopHiddenWindows = visible;
      visible.forEach(target => this.minimizeWindow(target));
    } else {
      for (const target of this.desktopHiddenWindows) this.toggleTaskWindow(target);
      this.desktopHiddenWindows = [];
    }
    this.closeCtxMenu();
  }

  arrangeDesktopWindows(mode: 'cascade' | 'tile'): void {
    this.windows?.undock();
    const targets = this.visibleDesktopTargets().filter(target => target !== 'player');
    const columns = Math.max(1, Math.ceil(Math.sqrt(targets.length)));
    const rows = Math.max(1, Math.ceil(targets.length / columns));
    const width = window.innerWidth;
    const height = window.innerHeight - this.desktopTaskbarHeight;
    const tileSizes = targets.map(target => this.clampWindowSize(target, width / columns - 12, height / rows - 12));
    const useTiles = mode === 'tile' && tileSizes.every(size => size.width <= width / columns && size.height <= height / rows);
    targets.forEach((target, index) => {
      const conversation = this.messengerConversations.find(item => item.target === target);
      if (conversation) conversation.maximized = false;
      if (target === 'messenger') this.messengerMaximized = false;
      if (target === 'explorer') this.explorerMaximized = false;
      if (target === 'browser') this.browserMaximized = false;
      if (target === 'youtube') this.youtubeDownloaderMaximized = false;
      if (target === 'calculator') this.calculatorMaximized = false;
      if (target === 'notepad') this.notepadMaximized = false;
      if (target === 'equalizer') this.equalizerMaximized = false;
      if (target === 'paint') this.paintMaximized = false;
      if (target === 'recycle') this.recycleMaximized = false;
      if (target === 'rooms') this.roomsMaximized = false;
      if (target === 'bpm') this.bpmMaximized = false;
      // Preserve usable minimum sizes; small viewports fall back to a cascade.
      const size = useTiles ? tileSizes[index] : this.clampWindowSize(target, target === 'messenger' ? 340 : 570, Math.min(470, height - 48));
      const x = useTiles ? (index % columns) * width / columns + 6 : 20 + (index % 8) * 28;
      const y = useTiles ? Math.floor(index / columns) * height / rows + 6 : 20 + (index % 8) * 28;
      this.setWindowSize(target, size);
      this.setWindowPosition(target, this.clampWindowPosition(x, y, size));
      this.focusWindow(target);
    });
    this.closeCtxMenu();
  }

  getWindowPosition(target: DesktopWindowTarget): { x: number; y: number } {
    const conversation = this.messengerConversations?.find(item => item.target === target);
    if (conversation) return conversation.position;
    switch (target) {
      case 'player':     return this.desktopPanelPosition;
      case 'explorer':   return this.explorerWindowPosition;
      case 'manager':    return this.musicManagerWindowPosition;
      case 'messenger':  return this.messengerWindowPosition;
      case 'browser':    return this.browserWindowPosition;
      case 'minesweeper':return this.minesweeperWindowPosition;
      case 'calculator': return this.calculatorWindowPosition;
      case 'notepad':    return this.notepadWindowPosition;
      case 'equalizer':  return this.equalizerWindowPosition;
      case 'snake':      return this.snakeWindowPosition;
      case 'paint':      return this.paintWindowPosition;
      case 'recycle':      return this.recycleWindowPosition;
      case 'rooms':      return this.roomsWindowPosition;
      case 'bpm':        return this.bpmWindowPosition;
      default:           return this.youtubeWindowPosition;
    }
  }

  getWindowSize(target: DesktopWindowTarget): { width: number; height: number } {
    const conversation = this.messengerConversations?.find(item => item.target === target);
    if (conversation) return conversation.size;
    switch (target) {
      case 'player':     return this.isWinampSkin ? this.getWinampWindowSize() : this.desktopPanelSize;
      case 'explorer':   return this.explorerWindowSize;
      case 'manager':    return this.musicManagerWindowSize;
      case 'messenger':  return this.messengerWindowSize;
      case 'browser':    return this.browserWindowSize;
      case 'minesweeper':return this.minesweeperWindowSize;
      case 'calculator': return this.calculatorWindowSize;
      case 'notepad':    return this.notepadWindowSize;
      case 'equalizer':  return this.equalizerWindowSize;
      case 'snake':      return this.snakeWindowSize;
      case 'paint':      return this.paintWindowSize;
      case 'recycle':      return this.recycleWindowSize;
      case 'rooms':      return this.roomsWindowSize;
      case 'bpm':        return this.bpmWindowSize;
      default:           return this.youtubeWindowSize;
    }
  }

  setWindowPosition(target: DesktopWindowTarget, pos: { x: number; y: number }): void {
    const conversation = this.messengerConversations?.find(item => item.target === target);
    if (conversation) { conversation.position = pos; return; }
    switch (target) {
      case 'player':     this.desktopPanelPosition = pos; break;
      case 'explorer':   this.explorerWindowPosition = pos; break;
      case 'manager':    this.musicManagerWindowPosition = pos; break;
      case 'messenger':  this.messengerWindowPosition = pos; break;
      case 'browser':    this.browserWindowPosition = pos; break;
      case 'minesweeper':this.minesweeperWindowPosition = pos; break;
      case 'calculator': this.calculatorWindowPosition = pos; break;
      case 'notepad':    this.notepadWindowPosition = pos; break;
      case 'equalizer':  this.equalizerWindowPosition = pos; break;
      case 'snake':      this.snakeWindowPosition = pos; break;
      case 'paint':      this.paintWindowPosition = pos; break;
      case 'recycle':      this.recycleWindowPosition = pos; break;
      case 'rooms':      this.roomsWindowPosition = pos; break;
      case 'bpm':        this.bpmWindowPosition = pos; break;
      default:           this.youtubeWindowPosition = pos;
    }
  }

  setWindowSize(target: DesktopWindowTarget, size: { width: number; height: number }): void {
    const conversation = this.messengerConversations?.find(item => item.target === target);
    if (conversation) { conversation.size = size; return; }
    switch (target) {
      case 'player':     this.desktopPanelSize = size; break;
      case 'explorer':   this.explorerWindowSize = size; break;
      case 'manager':    this.musicManagerWindowSize = size; break;
      case 'messenger':  this.messengerWindowSize = size; break;
      case 'browser':    this.browserWindowSize = size; break;
      case 'minesweeper':this.minesweeperWindowSize = size; break;
      case 'calculator': this.calculatorWindowSize = size; break;
      case 'notepad':    this.notepadWindowSize = size; break;
      case 'equalizer':  this.equalizerWindowSize = size; break;
      case 'snake':      this.snakeWindowSize = size; break;
      case 'paint':      this.paintWindowSize = size; break;
      case 'recycle':      this.recycleWindowSize = size; break;
      case 'rooms':      this.roomsWindowSize = size; break;
      case 'bpm':        this.bpmWindowSize = size; break;
      default:           this.youtubeWindowSize = size;
    }
  }

  beginWindowDrag(event: MouseEvent, target: DesktopWindowTarget): void {
    if (event.button > 0) return;
    if (this.isFullscreen) return;
    this.focusWindow(target);
    if (target === 'player' && this.isWinampSkin) this.fitPlayerWindowToSkin();
    const position = this.getWindowPosition(target);
    this.windows?.beginDrag(target, event);
    this.dragState = { target, offsetX: event.clientX - position.x, offsetY: event.clientY - position.y };
    event.preventDefault();
  }

  beginWindowResize(event: MouseEvent, target: DesktopWindowTarget, edgeX: 'left' | 'right', edgeY: 'top' | 'bottom'): void {
    if (this.isFullscreen || this.isWindowMaximized(target)) return;
    this.windows?.undock(target);
    this.focusWindow(target);
    const position = this.getWindowPosition(target);
    const size = this.getWindowSize(target);
    this.resizeState = {
      target, startX: event.clientX, startY: event.clientY,
      startWidth: size.width, startHeight: size.height,
      startLeft: position.x, startTop: position.y, edgeX, edgeY
    };
    event.preventDefault();
    event.stopPropagation();
  }

  openExplorerWindow(): void {
    this.desktopExplorerOpen = true;
    this.explorerMinimized = false;
    this.focusWindow('explorer');
    this.desktopStartOpen = false;
    this.ensureExplorerContext();
  }

  closeExplorerWindow(): void {
    this.desktopExplorerOpen = false;
    this.explorerMinimized = false;
    this.explorerMaximized = false;
    this.desktopStartOpen = false;
    this.focusNextVisibleWindow('explorer');
  }

  closePlayerWindow(): void {
    this.playerMinimized = true;
    this.focusNextVisibleWindow('player');
  }

  openYoutubeDownloader(): void {
    this.youtubeDownloaderOpen = true;
    this.youtubeDownloaderMinimized = false;
    this.focusWindow('youtube');
    this.desktopStartOpen = false;
  }

  closeYoutubeDownloader(): void {
    this.youtubeDownloaderOpen = false;
    this.youtubeDownloaderMinimized = false;
    this.youtubeDownloaderMaximized = false;
    this.focusNextVisibleWindow('youtube');
  }

  openBrowser(): void {
    this.browserOpen = true;
    this.browserMinimized = false;
    this.focusWindow('browser');
    this.desktopStartOpen = false;
    if (!this.browserFrameUrl) this.navigateBrowser(this.browserCurrentUrl, false);
  }

  closeBrowser(): void {
    this.browserOpen = false;
    this.browserMinimized = false;
    this.browserMaximized = false;
    this.focusNextVisibleWindow('browser');
  }

  toggleBrowserMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('browser');
    if (this.browserMaximized) {
      this.browserWindowSize = this.clampWindowSize('browser', this.browserRestoreWindow.size.width, this.browserRestoreWindow.size.height);
      this.browserWindowPosition = this.clampWindowPosition(this.browserRestoreWindow.position.x, this.browserRestoreWindow.position.y, this.browserWindowSize);
      this.browserMaximized = false;
      return;
    }
    this.browserRestoreWindow = {
      position: { ...this.browserWindowPosition },
      size: { ...this.browserWindowSize }
    };
    this.browserMaximized = true;
    this.applyBrowserMaximizedBounds();
  }

  openMinesweeper(): void {
    this.minesweeperOpen = true;
    this.minesweeperMinimized = false;
    this.focusWindow('minesweeper');
    this.desktopStartOpen = false;
    if (!this.minesBoard.length) this.resetMinesweeper();
  }

  closeMinesweeper(): void {
    this.minesweeperOpen = false;
    this.minesweeperMinimized = false;
    this.focusNextVisibleWindow('minesweeper');
  }

  toggleYoutubeMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('youtube');
    if (this.youtubeDownloaderMaximized) {
      this.youtubeWindowSize = this.clampWindowSize(
        'youtube',
        this.youtubeRestoreWindow.size.width,
        this.youtubeRestoreWindow.size.height
      );
      this.youtubeWindowPosition = this.clampWindowPosition(
        this.youtubeRestoreWindow.position.x,
        this.youtubeRestoreWindow.position.y,
        this.youtubeWindowSize
      );
      this.youtubeDownloaderMaximized = false;
      return;
    }

    this.youtubeRestoreWindow = {
      position: { ...this.youtubeWindowPosition },
      size: { ...this.youtubeWindowSize }
    };
    this.youtubeDownloaderMaximized = true;
    this.applyYoutubeMaximizedBounds();
  }

  openWallpaperSettings(): void {
    this.wallpaperSettingsOpen = true;
    this.desktopStartOpen = false;
  }

  closeWallpaperSettings(): void {
    this.wallpaperSettingsOpen = false;
    this.wallpaperUploadError = '';
  }

  selectWallpaper(id: string): void {
    if (id === 'custom' && !this.customWallpaperUrl) return;
    this.selectedWallpaper = id;
    this.wallpaperUploadError = '';
    this.saveWallpaperPreference();
  }

  onWallpaperUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.wallpaperUploadError = 'El archivo tiene que ser una imagen.';
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      this.wallpaperUploadError = 'La imagen es demasiado grande. Usa una de menos de 3 MB.';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.customWallpaperUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!this.customWallpaperUrl) {
        this.wallpaperUploadError = 'No se pudo cargar la imagen.';
        return;
      }
      this.selectedWallpaper = 'custom';
      this.wallpaperUploadError = '';
      this.saveWallpaperPreference();
    };
    reader.onerror = () => {
      this.wallpaperUploadError = 'No se pudo cargar la imagen.';
    };
    reader.readAsDataURL(file);
  }

  resetWallpaper(): void {
    this.selectedWallpaper = 'xp';
    this.customWallpaperUrl = '';
    this.wallpaperUploadError = '';
    this.saveWallpaperPreference();
  }

  toggleExplorerMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('explorer');
    if (this.explorerMaximized) {
      this.explorerWindowSize = this.clampWindowSize(
        'explorer',
        this.explorerRestoreWindow.size.width,
        this.explorerRestoreWindow.size.height
      );
      this.explorerWindowPosition = this.clampWindowPosition(
        this.explorerRestoreWindow.position.x,
        this.explorerRestoreWindow.position.y,
        this.explorerWindowSize
      );
      this.explorerMaximized = false;
      return;
    }

    this.explorerRestoreWindow = {
      position: { ...this.explorerWindowPosition },
      size: { ...this.explorerWindowSize }
    };
    this.explorerMaximized = true;
    this.applyExplorerMaximizedBounds();
  }

  openMessengerWindow(): void {
    const wasOpen = this.messengerOpen;
    this.messengerOpen = true;
    this.messengerMinimized = false;
    this.focusWindow('messenger');
    this.desktopStartOpen = false;
    if (!wasOpen) this.playMsnOnline();
  }

  openMessengerContacts(): void {
    this.focusWindow('messenger');
    this.messengerDirectory?.toggleSection('online');
  }

  openMessengerGroup(): void {
    this.focusWindow('messenger');
    if (this.messengerDirectory) this.messengerDirectory.creatingGroup = true;
  }

  openMessengerConversation(group: ChatGroupDto): void {
    const target = `conversation-${group.id}` as const;
    let conversation = this.messengerConversations.find(item => item.target === target);
    if (!conversation) {
      const offset = (this.messengerConversations.length % 6) * 28;
      const size = this.clampWindowSize(target, 620, 510);
      conversation = { target, group, size, position: this.clampWindowPosition(440 + offset, 90 + offset, size), minimized: false, maximized: false };
      this.messengerConversations = [...this.messengerConversations, conversation];
      this.desktopWindowZOrder[target] = 9490;
    }
    conversation.minimized = false;
    this.focusWindow(target);
  }

  conversationName(group: ChatGroupDto): string { return group.type === 'PRIVATE' ? group.privatePartnerUsername || group.name : group.name; }
  isMessengerUnread(group: ChatGroupDto): boolean { return this.chatService.isGroupUnread(group); }

  buzzConversation(conversation: MessengerConversationWindow): void {
    if (!this.canPlayWindowsChatSound()) return;
    this.playMessengerBuzzInspired();
    conversation.buzzing = true;
    const timer = setTimeout(() => { conversation.buzzing = false; this.messengerBuzzTimers.delete(timer); }, 600);
    this.messengerBuzzTimers.add(timer);
  }

  conversationStyle(conversation: MessengerConversationWindow): Record<string, string> {
    return {
      left: `${conversation.position.x}px`, top: `${conversation.position.y}px`,
      width: `${conversation.size.width}px`, height: `${conversation.size.height}px`,
      zIndex: String(this.getWindowZIndex(conversation.target)),
      '--msn-accent': this.messengerAppearance.accent, '--msn-paper': this.messengerAppearance.background
    };
  }

  closeMessengerConversation(conversation: MessengerConversationWindow): void {
    this.messengerConversations = this.messengerConversations.filter(item => item !== conversation);
    this.focusNextVisibleWindow(conversation.target);
    delete this.desktopWindowZOrder[conversation.target];
  }

  toggleConversationTask(conversation: MessengerConversationWindow): void {
    if (this.activeDesktopWindow === conversation.target && !conversation.minimized) this.minimizeWindow(conversation.target);
    else { conversation.minimized = false; this.focusWindow(conversation.target); }
  }

  toggleConversationMaximize(conversation: MessengerConversationWindow): void {
    if (conversation.maximized && conversation.restore) {
      conversation.size = this.clampWindowSize(conversation.target, conversation.restore.size.width, conversation.restore.size.height);
      conversation.position = this.clampWindowPosition(conversation.restore.position.x, conversation.restore.position.y, conversation.size);
      conversation.maximized = false;
    } else {
      conversation.restore = { position: { ...conversation.position }, size: { ...conversation.size } };
      conversation.position = { x: 0, y: 0 };
      conversation.size = { width: window.innerWidth, height: window.innerHeight - this.desktopTaskbarHeight };
      conversation.maximized = true;
    }
    this.focusWindow(conversation.target);
  }

  closeMessengerWindow(): void {
    this.messengerOpen = false;
    this.messengerMinimized = false;
    this.messengerMaximized = false;
    this.focusNextVisibleWindow('messenger');
  }

  toggleMessengerMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('messenger');
    if (this.messengerMaximized) {
      this.messengerWindowSize = this.clampWindowSize(
        'messenger',
        this.messengerRestoreWindow.size.width,
        this.messengerRestoreWindow.size.height
      );
      this.messengerWindowPosition = this.clampWindowPosition(
        this.messengerRestoreWindow.position.x,
        this.messengerRestoreWindow.position.y,
        this.messengerWindowSize
      );
      this.messengerMaximized = false;
      return;
    }

    this.messengerRestoreWindow = {
      position: { ...this.messengerWindowPosition },
      size: { ...this.messengerWindowSize }
    };
    this.messengerMaximized = true;
    this.applyMessengerMaximizedBounds();
  }

  minimizeWindow(target: DesktopWindowTarget): void {
    const conversation = this.messengerConversations?.find(item => item.target === target);
    if (conversation) conversation.minimized = true;
    if (target === 'player')     this.playerMinimized = true;
    if (target === 'explorer')   this.explorerMinimized = true;
    if (target === 'manager')    this.musicManagerMinimized = true;
    if (target === 'messenger')  this.messengerMinimized = true;
    if (target === 'youtube')    this.youtubeDownloaderMinimized = true;
    if (target === 'browser')    this.browserMinimized = true;
    if (target === 'minesweeper')this.minesweeperMinimized = true;
    if (target === 'calculator') this.calculatorMinimized = true;
    if (target === 'notepad')    this.notepadMinimized = true;
    if (target === 'equalizer')  this.equalizerMinimized = true;
    if (target === 'snake')      this.snakeMinimized = true;
    if (target === 'paint')      this.paintMinimized = true;
    if (target === 'recycle')      this.recycleMinimized = true;
    if (target === 'rooms')      this.roomsMinimized = true;
    if (target === 'bpm')        this.bpmMinimized = true;
    this.focusNextVisibleWindow(target);
  }

  toggleTaskWindow(target: DesktopWindowTarget): void {
    const conversation = this.messengerConversations?.find(item => item.target === target);
    if (conversation) { this.toggleConversationTask(conversation); return; }
    if (target.startsWith('conversation-')) return;
    if (target === 'player') {
      this.playerMinimized = this.activeDesktopWindow === target && !this.playerMinimized;
      if (!this.playerMinimized) this.focusWindow('player');
      else this.focusNextVisibleWindow('player');
      return;
    }
    if (target === 'explorer') {
      if (!this.desktopExplorerOpen) {
        this.openExplorerWindow();
        return;
      }
      this.explorerMinimized = this.activeDesktopWindow === target && !this.explorerMinimized;
      if (!this.explorerMinimized) this.focusWindow('explorer');
      else this.focusNextVisibleWindow('explorer');
      return;
    }
    if (target === 'manager') {
      if (!this.musicManagerOpen) {
        this.openMusicManager();
        return;
      }
      this.musicManagerMinimized = this.activeDesktopWindow === target && !this.musicManagerMinimized;
      if (!this.musicManagerMinimized) this.focusWindow('manager');
      else this.focusNextVisibleWindow('manager');
      return;
    }
    if (target === 'messenger') {
      if (!this.messengerOpen) {
        this.openMessengerWindow();
        return;
      }
      this.messengerMinimized = this.activeDesktopWindow === target && !this.messengerMinimized;
      if (!this.messengerMinimized) this.focusWindow('messenger');
      else this.focusNextVisibleWindow('messenger');
      return;
    }
    if (target === 'minesweeper') {
      if (!this.minesweeperOpen) {
        this.openMinesweeper();
        return;
      }
      this.minesweeperMinimized = this.activeDesktopWindow === target && !this.minesweeperMinimized;
      if (!this.minesweeperMinimized) this.focusWindow('minesweeper');
      else this.focusNextVisibleWindow('minesweeper');
      return;
    }
    if (target === 'browser') {
      if (!this.browserOpen) {
        this.openBrowser();
        return;
      }
      this.browserMinimized = this.activeDesktopWindow === target && !this.browserMinimized;
      if (!this.browserMinimized) this.focusWindow('browser');
      else this.focusNextVisibleWindow('browser');
      return;
    }
    if (target === 'calculator') {
      if (!this.calculatorOpen) { this.openCalculator(); return; }
      this.calculatorMinimized = this.activeDesktopWindow === target && !this.calculatorMinimized;
      if (!this.calculatorMinimized) this.focusWindow('calculator');
      else this.focusNextVisibleWindow('calculator');
      return;
    }
    if (target === 'notepad') {
      if (!this.notepadOpen) { this.openNotepad(); return; }
      this.notepadMinimized = this.activeDesktopWindow === target && !this.notepadMinimized;
      if (!this.notepadMinimized) this.focusWindow('notepad');
      else this.focusNextVisibleWindow('notepad');
      return;
    }
    if (target === 'equalizer') {
      if (!this.equalizerOpen) { this.openEqualizer(); return; }
      this.equalizerMinimized = this.activeDesktopWindow === target && !this.equalizerMinimized;
      if (!this.equalizerMinimized) this.focusWindow('equalizer');
      else this.focusNextVisibleWindow('equalizer');
      return;
    }
    if (target === 'snake') {
      if (!this.snakeOpen) { this.openSnake(); return; }
      this.snakeMinimized = this.activeDesktopWindow === target && !this.snakeMinimized;
      if (!this.snakeMinimized) this.focusWindow('snake');
      else this.focusNextVisibleWindow('snake');
      return;
    }
    if (target === 'paint') {
      if (!this.paintOpen) { this.openPaint(); return; }
      this.paintMinimized = this.activeDesktopWindow === target && !this.paintMinimized;
      if (!this.paintMinimized) this.focusWindow('paint');
      else this.focusNextVisibleWindow('paint');
      return;
    }
    if (target === 'bpm') {
      if (!this.bpmOpen) { this.openBpm(); return; }
      this.bpmMinimized = this.activeDesktopWindow === target && !this.bpmMinimized;
      if (!this.bpmMinimized) this.focusWindow('bpm');
      else this.focusNextVisibleWindow('bpm');
      return;
    }
    if (target === 'rooms') {
      if (!this.roomsOpen) { this.openRooms(); return; }
      this.roomsMinimized = this.activeDesktopWindow === target && !this.roomsMinimized;
      if (!this.roomsMinimized) this.focusWindow('rooms');
      else this.focusNextVisibleWindow('rooms');
      return;
    }
    if (target === 'recycle') {
      if (!this.recycleOpen) { this.openRecycle(); return; }
      this.recycleMinimized = this.activeDesktopWindow === target && !this.recycleMinimized;
      if (!this.recycleMinimized) this.focusWindow('recycle');
      else this.focusNextVisibleWindow('recycle');
      return;
    }
    if (!this.youtubeDownloaderOpen) {
      this.openYoutubeDownloader();
      return;
    }
    this.youtubeDownloaderMinimized = this.activeDesktopWindow === target && !this.youtubeDownloaderMinimized;
    if (!this.youtubeDownloaderMinimized) this.focusWindow('youtube');
    else this.focusNextVisibleWindow('youtube');
  }

  startYoutubeDownload(): void {
    this.youtubeError = '';
    const videoId = this.extractYoutubeVideoId(this.youtubeUrl);
    if (!videoId) {
      this.youtubeError = 'Pega un enlace válido de YouTube.';
      return;
    }

    const item: WindowsYoutubeDownload = {
      id: Math.random().toString(36).slice(2),
      videoId,
      type: this.youtubeDownloadType,
      status: 'downloading',
      progress: 0
    };
    this.youtubeDownloads.unshift(item);

    const endpoint = item.type === 'video' ? 'downloadVideo' : 'downloadMusic';
    const params: Record<string, string> = item.type === 'video'
      ? { videoId, resolution: this.youtubeResolution }
      : { videoId, format: 'mp3' };

    this.youtubeDownloadSub = this.http.get(`${this.backendUrl}/${endpoint}`, {
      params,
      responseType: 'blob',
      observe: 'events',
      reportProgress: true
    }).subscribe({
      next: (event: HttpEvent<Blob>) => {
        if (event.type === HttpEventType.DownloadProgress) {
          item.progress = event.total
            ? Math.round((event.loaded / event.total) * 100)
            : Math.min(item.progress + 6, 92);
        } else if (event.type === HttpEventType.Response) {
          const contentDisposition = event.headers.get('content-disposition');
          const filename = this.filenameFromDisposition(contentDisposition) || `${videoId}.${item.type === 'video' ? 'webm' : 'mp3'}`;
          item.filename = filename;
          item.status = 'completed';
          item.progress = 100;
          this.triggerBlobDownload(event.body!, filename);
          this.youtubeDownloadSub = undefined;
        }
      },
      error: () => {
        item.status = 'failed';
        item.error = 'No se pudo descargar.';
        this.youtubeDownloadSub = undefined;
      }
    });
  }

  cancelYoutubeDownload(): void {
    this.youtubeDownloadSub?.unsubscribe();
    this.youtubeDownloadSub = undefined;
    const active = this.youtubeDownloads.find(item => item.status === 'downloading');
    if (active) {
      active.status = 'cancelled';
      active.progress = 0;
    }
  }

  submitBrowserAddress(): void {
    this.navigateBrowser(this.browserAddress, true);
  }

  browserHome(): void {
    this.navigateBrowser('https://example.com', true);
  }

  browserBack(): void {
    if (this.browserHistoryIndex <= 0) return;
    this.browserHistoryIndex--;
    this.loadBrowserUrl(this.browserHistory[this.browserHistoryIndex]);
  }

  browserForward(): void {
    if (this.browserHistoryIndex >= this.browserHistory.length - 1) return;
    this.browserHistoryIndex++;
    this.loadBrowserUrl(this.browserHistory[this.browserHistoryIndex]);
  }

  browserRefresh(): void {
    this.loadBrowserUrl(this.browserCurrentUrl);
  }

  openBrowserExternal(): void {
    if (!this.browserCurrentUrl) return;
    window.open(this.browserCurrentUrl, '_blank', 'noopener,noreferrer');
  }

  addBrowserFavorite(): void {
    const url = this.normalizeBrowserUrl(this.browserCurrentUrl || this.browserAddress);
    if (this.isBrowserFavorite(url)) return;
    this.browserFavorites = [
      ...this.browserFavorites,
      {
        id: `fav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: this.getBrowserFavoriteTitle(url),
        url
      }
    ];
    this.saveBrowserFavorites();
  }

  removeBrowserFavorite(event: MouseEvent, favorite: BrowserFavorite): void {
    event.stopPropagation();
    this.browserFavorites = this.browserFavorites.filter(item => item.id !== favorite.id);
    this.saveBrowserFavorites();
  }

  isBrowserFavorite(url = this.browserCurrentUrl): boolean {
    const normalized = this.normalizeBrowserUrl(url);
    return this.browserFavorites.some(item => this.normalizeBrowserUrl(item.url) === normalized);
  }

  navigateBrowser(rawUrl: string, pushHistory = true): void {
    const url = this.normalizeBrowserUrl(rawUrl);
    this.loadBrowserUrl(url);
    if (pushHistory) {
      this.browserHistory = this.browserHistory.slice(0, this.browserHistoryIndex + 1);
      if (this.browserHistory[this.browserHistory.length - 1] !== url) {
        this.browserHistory.push(url);
      }
      this.browserHistoryIndex = this.browserHistory.length - 1;
    }
  }

  onBrowserFrameLoad(): void {
    this.browserLoading = false;
  }

  private loadBrowserUrl(url: string): void {
    this.browserCurrentUrl = url;
    this.browserAddress = url;
    this.browserLoading = true;
    this.browserFrameUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }

  private normalizeBrowserUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!trimmed) return 'https://example.com';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.includes('.') || trimmed.includes('localhost')) return `https://${trimmed}`;
    return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
  }

  private loadBrowserFavorites(): void {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(this.getBrowserFavoritesKey());
    try {
      const stored = raw ? JSON.parse(raw) as BrowserFavorite[] : null;
      this.browserFavorites = Array.isArray(stored) && stored.length
        ? stored.filter(item => item?.url).map(item => ({
            id: item.id || `fav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            title: item.title || this.getBrowserFavoriteTitle(item.url),
            url: this.normalizeBrowserUrl(item.url)
          }))
        : this.getDefaultBrowserFavorites();
    } catch {
      this.browserFavorites = this.getDefaultBrowserFavorites();
    }
    this.saveBrowserFavorites();
  }

  private saveBrowserFavorites(): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(this.getBrowserFavoritesKey(), JSON.stringify(this.browserFavorites));
  }

  private getBrowserFavoritesKey(): string {
    return `${this.browserFavoritesPrefix}.${this.getNotepadOwnerKey()}`;
  }

  private getDefaultBrowserFavorites(): BrowserFavorite[] {
    return [
      { id: 'fav-everload', title: 'Everload', url: window.location.origin },
      { id: 'fav-wikipedia', title: 'Wikipedia', url: 'https://www.wikipedia.org' },
      { id: 'fav-archive', title: 'Internet Archive', url: 'https://archive.org' }
    ];
  }

  private getBrowserFavoriteTitle(url: string): string {
    try {
      const parsed = new URL(this.normalizeBrowserUrl(url));
      if (parsed.hostname === window.location.hostname) return 'Everload';
      return parsed.hostname.replace(/^www\./, '');
    } catch {
      return url || 'Favorito';
    }
  }

  private extractYoutubeVideoId(url: string): string | null {
    const trimmed = url.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const match = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/.exec(trimmed);
    return match ? match[1] : null;
  }

  private filenameFromDisposition(contentDisposition: string | null): string | null {
    if (!contentDisposition) return null;
    const utfMatch = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition);
    if (utfMatch) return decodeURIComponent(utfMatch[1]);
    const match = /filename="?([^"]+)"?/i.exec(contentDisposition);
    return match ? match[1] : null;
  }

  private triggerBlobDownload(blob: Blob, filename: string): void {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  saveYoutubeAudioToNas(): void {
    if (!this.canManageNas) return;
    const videoId = this.extractYoutubeVideoId(this.youtubeUrl);
    if (!videoId || !this.explorerPathId) {
      this.youtubeError = 'Abre una ruta del NAS Explorer y pega un enlace válido.';
      return;
    }
    this.musicService.ytDlpQueue(videoId, videoId, this.explorerPathId, this.explorerSubPath || '', 'mp3').subscribe({
      next: () => {
        this.youtubeError = '';
        this.openExplorerWindow();
      },
      error: () => {
        this.youtubeError = 'No se pudo enviar al NAS.';
      }
    });
  }

  openMessengerFromTask(): void {
    if (!this.messengerOpen) {
      this.openMessengerWindow();
      return;
    }
    this.messengerMinimized = !this.messengerMinimized;
    if (!this.messengerMinimized) this.focusWindow('messenger');
  }

  resetMinesweeper(): void {
    this.stopMinesTimer();
    this.minesStatus = 'ready';
    this.minesElapsed = 0;
    this.minesFlagsLeft = this.minesCount;
    this.minesGenerated = false;
    this.minesBoard = Array.from({ length: this.minesRows }, (_, row) =>
      Array.from({ length: this.minesCols }, (_, col) => ({
        row,
        col,
        mine: false,
        revealed: false,
        flagged: false,
        adjacent: 0
      }))
    );
  }

  revealMineCell(cell: MinesweeperCell): void {
    if (cell.flagged || cell.revealed || this.minesStatus === 'won' || this.minesStatus === 'lost') return;
    if (!this.minesGenerated) {
      this.generateMines(cell.row, cell.col);
      this.startMinesTimer();
      this.minesStatus = 'playing';
    }
    if (cell.mine) {
      cell.revealed = true;
      this.minesStatus = 'lost';
      this.revealAllMines();
      this.stopMinesTimer();
      return;
    }
    this.floodReveal(cell.row, cell.col);
    this.checkMinesWin();
  }

  toggleMineFlag(event: MouseEvent, cell: MinesweeperCell): void {
    event.preventDefault();
    if (cell.revealed || this.minesStatus === 'won' || this.minesStatus === 'lost') return;
    if (!cell.flagged && this.minesFlagsLeft <= 0) return;
    cell.flagged = !cell.flagged;
    this.minesFlagsLeft += cell.flagged ? -1 : 1;
  }

  private generateMines(safeRow: number, safeCol: number): void {
    const candidates = this.minesBoard.flat().filter(cell => {
      const nearSafeClick = Math.abs(cell.row - safeRow) <= 1 && Math.abs(cell.col - safeCol) <= 1;
      return !nearSafeClick;
    });
    for (let placed = 0; placed < this.minesCount && candidates.length; placed++) {
      const index = Math.floor(Math.random() * candidates.length);
      const [cell] = candidates.splice(index, 1);
      cell.mine = true;
    }
    for (const row of this.minesBoard) {
      for (const cell of row) {
        cell.adjacent = this.neighborCells(cell.row, cell.col).filter(neighbor => neighbor.mine).length;
      }
    }
    this.minesGenerated = true;
  }

  private floodReveal(row: number, col: number): void {
    const cell = this.minesBoard[row]?.[col];
    if (!cell || cell.revealed || cell.flagged || cell.mine) return;
    cell.revealed = true;
    if (cell.adjacent > 0) return;
    for (const neighbor of this.neighborCells(row, col)) {
      this.floodReveal(neighbor.row, neighbor.col);
    }
  }

  private neighborCells(row: number, col: number): MinesweeperCell[] {
    const cells: MinesweeperCell[] = [];
    for (let y = row - 1; y <= row + 1; y++) {
      for (let x = col - 1; x <= col + 1; x++) {
        if (y === row && x === col) continue;
        const cell = this.minesBoard[y]?.[x];
        if (cell) cells.push(cell);
      }
    }
    return cells;
  }

  private revealAllMines(): void {
    for (const cell of this.minesBoard.flat()) {
      if (cell.mine) cell.revealed = true;
    }
  }

  private checkMinesWin(): void {
    const hiddenSafeCells = this.minesBoard.flat().some(cell => !cell.mine && !cell.revealed);
    if (hiddenSafeCells) return;
    this.minesStatus = 'won';
    this.stopMinesTimer();
    for (const cell of this.minesBoard.flat()) {
      if (cell.mine && !cell.flagged) {
        cell.flagged = true;
      }
    }
    this.minesFlagsLeft = 0;
  }

  private startMinesTimer(): void {
    this.stopMinesTimer();
    this.minesTimer = window.setInterval(() => {
      this.minesElapsed = Math.min(999, this.minesElapsed + 1);
    }, 1000);
  }

  private stopMinesTimer(): void {
    if (this.minesTimer) {
      window.clearInterval(this.minesTimer);
      this.minesTimer = undefined;
    }
  }

  triggerMessengerBuzz(): void {
    this.focusWindow('messenger');
    this.runMessengerBuzz();
    const groupId = this.chatService.currentPollGroupId;
    if (groupId !== null) {
      this.chatService.sendBuzz(groupId).subscribe({ error: () => {} });
    }
  }

  onMessengerBuzzReceived(_message: ChatMessageDto): void {
    if (!this.canPlayWindowsChatSound()) return;
    this.showIncomingMessengerBuzz();
  }

  private showIncomingMessengerBuzz(): void {
    if (!this.messengerOpen) this.openMessengerWindow();
    this.messengerMinimized = false;
    this.focusWindow('messenger');
    this.runMessengerBuzz();
  }

  private runMessengerBuzz(): void {
    this.messengerBuzzing = true;
    window.setTimeout(() => {
      this.messengerBuzzing = false;
    }, 560);
    this.playMessengerBuzzInspired();
  }

  openCurrentTrackFolder(): void {
    this.desktopStartOpen = false;
    this.desktopExplorerOpen = true;
    this.focusWindow('explorer');
    this.ensureExplorerContext(true);
  }

  selectExplorerPath(pathId: number): void {
    if (this.explorerPathId === pathId && !this.explorerSubPath && this.explorerItems.length) return;
    this.explorerPathId = pathId;
    this.explorerSubPath = '';
    this.clearExplorerSelection();
    this.loadExplorerItems();
  }

  openExplorerFolder(item: MusicMetadataDto): void {
    if (!item.directory) return;
    this.explorerSubPath = item.path;
    this.clearExplorerSelection();
    this.loadExplorerItems();
  }

  goExplorerUp(): void {
    if (!this.explorerSubPath) return;
    const parts = this.explorerSubPath.split(/[/\\]/).filter(Boolean);
    parts.pop();
    this.explorerSubPath = parts.join('/');
    this.clearExplorerSelection();
    this.loadExplorerItems();
  }

  playExplorerTrack(track: MusicMetadataDto): void {
    if (!this.explorerPathId || track.directory) return;
    const tracks = this.explorerItems.filter(item => !item.directory);
    const index = tracks.findIndex(item => item.path === track.path);
    this.musicService.setQueue(this.explorerPathId, tracks, Math.max(0, index));
  }

  selectExplorerItem(item: MusicMetadataDto, event?: MouseEvent): void {
    if (event?.shiftKey && this.explorerSelectionAnchorPath) {
      this.selectExplorerRange(this.explorerSelectionAnchorPath, item.path);
      this.explorerSelectedPath = item.path;
      return;
    }

    if (event?.ctrlKey || event?.metaKey) {
      const next = new Set(this.explorerSelectedPaths);
      if (next.has(item.path)) {
        next.delete(item.path);
      } else {
        next.add(item.path);
      }
      this.explorerSelectedPaths = next;
      const selectedPaths = Array.from(next);
      this.explorerSelectedPath = next.has(item.path) ? item.path : (selectedPaths[selectedPaths.length - 1] || null);
      this.explorerSelectionAnchorPath = item.path;
      return;
    }

    this.explorerSelectedPaths = new Set([item.path]);
    this.explorerSelectedPath = item.path;
    this.explorerSelectionAnchorPath = item.path;
  }

  isExplorerItemSelected(item: MusicMetadataDto): boolean {
    return this.explorerSelectedPaths.has(item.path);
  }

  get explorerSelectedItem(): MusicMetadataDto | null {
    const selected = this.explorerSelectedItems;
    return selected.length === 1 ? selected[0] : null;
  }

  get explorerSelectedItems(): MusicMetadataDto[] {
    if (!this.explorerSelectedPaths.size) return [];
    return this.explorerVisibleItems.filter(item => this.explorerSelectedPaths.has(item.path));
  }

  get explorerSelectionCount(): number {
    return this.explorerSelectedItems.length;
  }

  get explorerCanRename(): boolean {
    return this.explorerSelectionCount === 1;
  }

  get explorerCanBulkOperate(): boolean {
    return this.explorerSelectionCount > 0;
  }

  get explorerSelectedTracks(): MusicMetadataDto[] {
    return this.explorerSelectedItems.filter(item => !item.directory);
  }

  get explorerCanEditMetadata(): boolean {
    const selected = this.explorerSelectedItems;
    return this.canManageNas && selected.length > 0 && selected.length <= 100 && selected.every(item => !item.directory);
  }

  openExplorerMetadataEditor(): void {
    if (!this.explorerCanEditMetadata) return;
    this.explorerMetadataFields = { title: false, artist: false, album: false, year: false };
    this.explorerMetadataValues = { title: '', artist: '', album: '', year: '' };
    this.explorerMetadataProgress = '';
    this.explorerMetadataResult = '';
    this.explorerMetadataEditorOpen = true;
  }

  saveExplorerMetadata(): void {
    const fields = this.explorerMetadataFields;
    const selectedFields = (Object.keys(fields) as Array<keyof typeof fields>).filter(field => fields[field]);
    const tracks = this.explorerSelectedTracks;
    if (!this.explorerCanEditMetadata || !this.explorerPathId || !tracks.length || !selectedFields.length) return;
    if (selectedFields.some(field => !this.explorerMetadataValues[field].trim())) return;

    let saved = 0;
    let failed = 0;
    this.explorerMetadataSaving = true;
    from(tracks).pipe(
      concatMap(track => this.nasService.updateMetadata(
        track.nasPathId ?? this.explorerPathId!,
        track.path,
        fields.title ? this.explorerMetadataValues.title.trim() : (track.title || track.name),
        fields.artist ? this.explorerMetadataValues.artist.trim() : (track.artist || ''),
        fields.album ? this.explorerMetadataValues.album.trim() : (track.album || ''),
        fields.year ? this.explorerMetadataValues.year.trim() : (track as any).year || ''
      ).pipe(
        tap(() => saved++),
        catchError(() => { failed++; return of(null); }),
        tap(() => this.explorerMetadataProgress = `${saved + failed}/${tracks.length}`)
      )),
      finalize(() => {
        this.explorerMetadataSaving = false;
        this.explorerMetadataEditorOpen = false;
        this.explorerMetadataResult = this.translate.instant(
          failed ? 'WINDOWS.METADATA_PARTIAL' : 'WINDOWS.METADATA_RESULT',
          failed ? { saved, failed } : { count: saved }
        );
        this.explorerMetadataProgress = '';
        this.loadExplorerItems();
        const result = this.explorerMetadataResult;
        window.setTimeout(() => { if (this.explorerMetadataResult === result) this.explorerMetadataResult = ''; }, 6000);
      })
    ).subscribe();
  }

  get explorerClipboardLabel(): string {
    if (!this.explorerClipboard) return '';
    if (this.explorerClipboard.items.length === 1) return this.explorerClipboard.items[0].name;
    return `${this.explorerClipboard.items.length} elementos`;
  }

  private get explorerVisibleItems(): MusicMetadataDto[] {
    return [...this.explorerFolders, ...this.explorerTracks];
  }

  private clearExplorerSelection(): void {
    this.explorerSelectedPath = null;
    this.explorerSelectedPaths = new Set();
    this.explorerSelectionAnchorPath = null;
  }

  private selectExplorerRange(fromPath: string, toPath: string): void {
    const items = this.explorerVisibleItems;
    const fromIndex = items.findIndex(item => item.path === fromPath);
    const toIndex = items.findIndex(item => item.path === toPath);
    if (fromIndex < 0 || toIndex < 0) {
      this.explorerSelectedPaths = new Set([toPath]);
      return;
    }
    const [start, end] = fromIndex < toIndex ? [fromIndex, toIndex] : [toIndex, fromIndex];
    this.explorerSelectedPaths = new Set(items.slice(start, end + 1).map(item => item.path));
  }

  get currentVolumePercent(): number {
    return Math.round((this.state?.volume ?? 1) * 100);
  }

  setDesktopVolume(value: number | string): void {
    const numeric = typeof value === 'string' ? Number(value) : value;
    const percent = Math.max(0, Math.min(100, numeric));
    if (percent > 0) this.desktopVolumeBeforeMute = percent;
    this.musicService.mainPlayer.setVolume(percent / 100);
  }

  toggleDesktopMute(): void {
    if (this.currentVolumePercent > 0) {
      this.desktopVolumeBeforeMute = this.currentVolumePercent;
      this.setDesktopVolume(0);
      return;
    }
    this.setDesktopVolume(this.desktopVolumeBeforeMute || 70);
  }

  nudgeDesktopVolume(delta: number): void {
    this.setDesktopVolume(this.currentVolumePercent + delta);
  }

  createExplorerFolder(): void {
    if (!this.canManageNas) return;
    if (this.explorerPathId == null) return;
    const folderName = window.prompt('Nombre de la nueva carpeta');
    if (!folderName?.trim()) return;
    this.explorerLoading = true;
    this.nasService.mkdir(this.explorerPathId, folderName.trim(), this.explorerSubPath || undefined).subscribe({
      next: () => this.loadExplorerItems(),
      error: (err) => {
        this.explorerLoading = false;
        this.explorerError = err.error?.error || 'No se pudo crear la carpeta.';
      }
    });
  }

  renameExplorerItem(): void {
    if (!this.canManageNas) return;
    const item = this.explorerSelectedItem;
    if (!item || this.explorerPathId == null) return;
    const nextName = window.prompt('Nuevo nombre', item.name);
    if (!nextName?.trim() || nextName.trim() === item.name) return;
    this.explorerLoading = true;
    this.nasService.rename(this.explorerPathId, item.path, nextName.trim()).subscribe({
      next: () => this.loadExplorerItems(),
      error: (err) => {
        this.explorerLoading = false;
        this.explorerError = err.error?.error || 'No se pudo renombrar.';
      }
    });
  }

  moveExplorerItem(): void {
    if (!this.canManageNas) return;
    const items = this.explorerSelectedItems;
    if (!items.length || this.explorerPathId == null) return;
    const destination = window.prompt('Mover a carpeta', this.explorerSubPath || '');
    if (destination === null) return;
    this.explorerLoading = true;
    forkJoin(items.map(item => this.nasService.move(this.explorerPathId!, item.path, destination.trim()))).subscribe({
      next: () => this.loadExplorerItems(),
      error: (err) => {
        this.explorerLoading = false;
        this.explorerError = err.error?.error || 'No se pudo mover.';
      }
    });
  }

  deleteExplorerItem(): void {
    if (!this.canManageNas) return;
    const items = this.explorerSelectedItems;
    if (!items.length || this.explorerPathId == null) return;
    const ok = window.confirm(this.buildExplorerDeleteMessage(items));
    if (!ok) return;
    this.explorerLoading = true;
    forkJoin(items.map(item => this.nasService.trashFile(this.explorerPathId!, item.path))).subscribe({
      next: () => {
        this.clearExplorerSelection();
        this.loadExplorerItems();
        this.refreshRecycleCount();
      },
      error: (err) => {
        this.explorerLoading = false;
        this.explorerError = err.error?.error || 'No se pudo eliminar.';
      }
    });
  }

  onExplorerFilesSelected(event: Event): void {
    if (!this.canManageNas) return;
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.explorerPathId == null) return;
    this.uploadExplorerFiles(files);
  }

  onExplorerFolderSelected(event: Event): void {
    if (!this.canManageNas) return;
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.explorerPathId == null) return;
    const relativePaths = files.map(file => (file as any).webkitRelativePath || file.name);
    this.uploadExplorerFiles(files, relativePaths);
  }

  get explorerFolders(): MusicMetadataDto[] {
    return this.explorerItems.filter(item => item.directory);
  }

  get explorerTracks(): MusicMetadataDto[] {
    return this.explorerItems.filter(item => !item.directory);
  }

  get explorerPathName(): string {
    return this.explorerPaths.find(path => path.id === this.explorerPathId)?.name || 'NAS';
  }

  get explorerCrumbs(): string[] {
    return this.explorerSubPath.split(/[/\\]/).filter(Boolean);
  }

  private loadExplorerPaths(): void {
    this.nasService.getPaths().subscribe({
      next: (paths) => {
        this.explorerPaths = paths;
        this.ensureExplorerContext();
      },
      error: () => {
        this.explorerError = 'No se pudo cargar el NAS Explorer.';
      }
    });
  }

  private ensureExplorerContext(forceCurrentTrackFolder = false): void {
    if (!this.explorerPaths.length) return;

    const playerPathId = this.state?.pathId ?? null;
    if ((forceCurrentTrackFolder || this.explorerPathId == null) && playerPathId != null) {
      this.explorerPathId = playerPathId;
      if (forceCurrentTrackFolder && this.state?.currentTrack?.path) {
        const parts = this.state.currentTrack.path.split(/[/\\]/).filter(Boolean);
        parts.pop();
        this.explorerSubPath = parts.join('/');
      }
      this.loadExplorerItems();
      return;
    }

    if (this.explorerPathId == null) {
      this.explorerPathId = this.explorerPaths[0].id;
      this.loadExplorerItems();
    }
  }

  loadExplorerItems(): void {
    if (this.explorerPathId == null) return;
    this.explorerLoading = true;
    this.explorerError = '';
    // The kept listing would hide what was just deleted, renamed or moved.
    this.musicService.invalidateBrowseCache(this.explorerPathId, this.explorerSubPath);
    this.musicService.browse(this.explorerPathId, this.explorerSubPath, 0, 250).subscribe({
      next: (result) => {
        this.explorerItems = result.items;
        if (this.explorerSelectedPaths.size) {
          const visiblePaths = new Set(this.explorerItems.map(item => item.path));
          this.explorerSelectedPaths = new Set(Array.from(this.explorerSelectedPaths).filter(path => visiblePaths.has(path)));
          if (this.explorerSelectedPath && !this.explorerSelectedPaths.has(this.explorerSelectedPath)) {
            this.explorerSelectedPath = Array.from(this.explorerSelectedPaths)[0] || null;
          }
          if (this.explorerSelectionAnchorPath && !this.explorerSelectedPaths.has(this.explorerSelectionAnchorPath)) {
            this.explorerSelectionAnchorPath = this.explorerSelectedPath;
          }
        }
        this.explorerLoading = false;
      },
      error: () => {
        this.explorerItems = [];
        this.explorerLoading = false;
        this.explorerError = 'No se pudo abrir esta carpeta del NAS.';
      }
    });
  }

  private updateTaskbarClock(): void {
    const now = new Date();
    this.taskbarClock = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  resetDesktopWindowPositions(): void {
    if (typeof window === 'undefined') return;
    const player = this.getDefaultPlayerWindowSize();
    const explorer = this.getDefaultExplorerWindowSize();
    const messenger = this.getDefaultMessengerWindowSize();
    const youtube = this.getDefaultYoutubeWindowSize();
    const browser = this.getDefaultBrowserWindowSize();
    const manager = this.getDefaultMusicManagerWindowSize();
    this.desktopPanelSize = player;
    this.desktopPanelPosition = {
      x: Math.max(24, Math.round((window.innerWidth - player.width) / 2)),
      y: Math.max(24, Math.round((window.innerHeight - player.height) / 2) - 12)
    };
    this.explorerWindowSize = explorer;
    this.explorerWindowPosition = this.clampWindowPosition(132, 84, explorer);
    this.musicManagerWindowSize = manager;
    this.musicManagerWindowPosition = this.clampWindowPosition(190, 96, manager);
    this.messengerWindowSize = messenger;
    this.messengerWindowPosition = this.clampWindowPosition(220, 112, messenger);
    this.youtubeWindowSize = youtube;
    this.youtubeWindowPosition = this.clampWindowPosition(292, 132, youtube);
    this.browserWindowSize = browser;
    this.browserWindowPosition = this.clampWindowPosition(250, 86, browser);
  }

  setSkin(skin: 'wmp' | 'winamp' | 'winamp-legacy' | 'macos' | 'foobar'): void {
    this.playerSkin = skin;
    this.desktopStartOpen = false;
    this.writeDesktopValue(this.skinStorageKey, skin);
    this.fitPlayerWindowToSkin();
  }

  cycleSkin(): void {
    const ids = this.skinOptions.map(s => s.id);
    this.setSkin(ids[(ids.indexOf(this.playerSkin) + 1) % ids.length]);
  }

  private loadSkinPreference(): void {
    if (typeof localStorage === 'undefined') return;
    const saved = this.readDesktopValue(this.skinStorageKey) as any;
    if (saved && this.skinOptions.some(s => s.id === saved)) this.playerSkin = saved;
  }

  private loadWallpaperPreference(): void {
    if (typeof localStorage === 'undefined') return;
    const savedWallpaper = this.readDesktopValue(this.wallpaperStorageKey);
    const savedCustomWallpaper = this.readDesktopValue(this.customWallpaperStorageKey) || '';
    this.customWallpaperUrl = savedCustomWallpaper;
    if (savedWallpaper === 'custom' && savedCustomWallpaper) {
      this.selectedWallpaper = 'custom';
      return;
    }
    if (savedWallpaper && this.wallpaperOptions.some(option => option.id === savedWallpaper)) {
      this.selectedWallpaper = savedWallpaper;
    }
  }

  private saveWallpaperPreference(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      this.writeDesktopValue(this.wallpaperStorageKey, this.selectedWallpaper);
      if (this.customWallpaperUrl) {
        this.writeDesktopValue(this.customWallpaperStorageKey, this.customWallpaperUrl);
      } else {
        this.writeDesktopValue(this.customWallpaperStorageKey, '');
      }
    } catch {
      this.wallpaperUploadError = 'No se pudo guardar el fondo en este navegador.';
    }
  }

  private clampAllWindows(): void {
    if (typeof window === 'undefined' || !this.isDesktopWmp) return;
    for (const conversation of this.messengerConversations || []) {
      if (conversation.maximized) {
        conversation.position = { x: 0, y: 0 };
        conversation.size = { width: window.innerWidth, height: window.innerHeight - this.desktopTaskbarHeight };
      } else {
        conversation.size = this.clampWindowSize(conversation.target, conversation.size.width, conversation.size.height);
        conversation.position = this.clampWindowPosition(conversation.position.x, conversation.position.y, conversation.size);
      }
    }
    this.desktopPanelPosition = this.clampPlayerWindowPosition(
      this.desktopPanelPosition.x,
      this.desktopPanelPosition.y,
      this.getWindowSize('player')
    );
    if (this.explorerMaximized) {
      this.applyExplorerMaximizedBounds();
    } else {
      this.explorerWindowPosition = this.clampWindowPosition(
        this.explorerWindowPosition.x,
        this.explorerWindowPosition.y,
        this.explorerWindowSize
      );
    }
    this.musicManagerWindowPosition = this.clampWindowPosition(
      this.musicManagerWindowPosition.x,
      this.musicManagerWindowPosition.y,
      this.musicManagerWindowSize
    );
    if (this.messengerMaximized) {
      this.applyMessengerMaximizedBounds();
    } else {
      this.messengerWindowPosition = this.clampWindowPosition(
        this.messengerWindowPosition.x,
        this.messengerWindowPosition.y,
        this.messengerWindowSize
      );
    }
    if (this.youtubeDownloaderMaximized) {
      this.applyYoutubeMaximizedBounds();
    } else {
      this.youtubeWindowPosition = this.clampWindowPosition(
        this.youtubeWindowPosition.x,
        this.youtubeWindowPosition.y,
        this.youtubeWindowSize
      );
    }
    if (this.browserMaximized) {
      this.applyBrowserMaximizedBounds();
    } else {
      this.browserWindowPosition = this.clampWindowPosition(
        this.browserWindowPosition.x,
        this.browserWindowPosition.y,
        this.browserWindowSize
      );
    }
    this.minesweeperWindowPosition = this.clampWindowPosition(
      this.minesweeperWindowPosition.x,
      this.minesweeperWindowPosition.y,
      this.minesweeperWindowSize
    );
    this.desktopPanelSize = this.clampWindowSize('player', this.desktopPanelSize.width, this.desktopPanelSize.height);
    if (!this.explorerMaximized) {
      this.explorerWindowSize = this.clampWindowSize('explorer', this.explorerWindowSize.width, this.explorerWindowSize.height);
    }
    this.musicManagerWindowSize = this.clampWindowSize('manager', this.musicManagerWindowSize.width, this.musicManagerWindowSize.height);
    if (!this.messengerMaximized) {
      this.messengerWindowSize = this.clampWindowSize('messenger', this.messengerWindowSize.width, this.messengerWindowSize.height);
    }
    if (!this.youtubeDownloaderMaximized) {
      this.youtubeWindowSize = this.clampWindowSize('youtube', this.youtubeWindowSize.width, this.youtubeWindowSize.height);
    }
    if (!this.browserMaximized) {
      this.browserWindowSize = this.clampWindowSize('browser', this.browserWindowSize.width, this.browserWindowSize.height);
    }
    this.windows?.refit();
  }

  private applyExplorerMaximizedBounds(): void {
    if (typeof window === 'undefined') return;
    const taskbarHeight = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
    this.explorerWindowPosition = { x: 0, y: 0 };
    this.explorerWindowSize = {
      width: window.innerWidth,
      height: Math.max(300, window.innerHeight - taskbarHeight)
    };
  }

  private applyMessengerMaximizedBounds(): void {
    if (typeof window === 'undefined') return;
    const taskbarHeight = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
    this.messengerWindowPosition = { x: 0, y: 0 };
    this.messengerWindowSize = {
      width: window.innerWidth,
      height: Math.max(420, window.innerHeight - taskbarHeight)
    };
  }

  private applyYoutubeMaximizedBounds(): void {
    if (typeof window === 'undefined') return;
    const taskbarHeight = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
    this.youtubeWindowPosition = { x: 0, y: 0 };
    this.youtubeWindowSize = {
      width: window.innerWidth,
      height: Math.max(390, window.innerHeight - taskbarHeight)
    };
  }

  private applyBrowserMaximizedBounds(): void {
    if (typeof window === 'undefined') return;
    const taskbarHeight = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
    this.browserWindowPosition = { x: 0, y: 0 };
    this.browserWindowSize = {
      width: window.innerWidth,
      height: Math.max(420, window.innerHeight - taskbarHeight)
    };
  }

  clampWindowPosition(x: number, y: number, size: { width: number; height: number }): { x: number; y: number } {
    if (typeof window === 'undefined') return { x, y };
    const taskbarHeight = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
    const maxX = Math.max(8, window.innerWidth - size.width - 8);
    const maxY = Math.max(8, window.innerHeight - size.height - taskbarHeight - 8);
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY)
    };
  }

  clampPlayerWindowPosition(x: number, y: number, size: { width: number; height: number }): { x: number; y: number } {
    if (!this.isWinampSkin || typeof window === 'undefined' || this.isFullscreen) {
      return this.clampWindowPosition(x, y, size);
    }
    // Winamp can extend off-screen, but its title bar must remain draggable.
    const visibleWidth = Math.min(size.width, Math.max(96, Math.ceil(80 * this.effectiveWinampScale)));
    const titleHeight = Math.max(24, Math.ceil(16 * this.effectiveWinampScale));
    return {
      x: Math.min(Math.max(8 + visibleWidth - size.width, x), Math.max(8, window.innerWidth - visibleWidth - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - this.desktopTaskbarHeight - titleHeight - 8))
    };
  }

  private getDefaultPlayerWindowSize(skin: 'wmp' | 'winamp' | 'winamp-legacy' | 'macos' | 'foobar' = this.playerSkin): { width: number; height: number } {
    if (skin === 'winamp' || skin === 'winamp-legacy') {
      return this.getWinampWindowSize();
    }
    if (typeof window === 'undefined') return { width: 1060, height: 690 };
    return {
      width: Math.min(1060, window.innerWidth - 64),
      height: Math.min(690, window.innerHeight - 70)
    };
  }

  private fitPlayerWindowToSkin(): void {
    if (typeof window === 'undefined' || !this.isDesktopWmp || this.isFullscreen) return;
    const defaults = this.getDefaultPlayerWindowSize();
    const size = this.isWinampSkin ? defaults : this.clampWindowSize('player', defaults.width, defaults.height);
    this.desktopPanelSize = size;
    this.desktopPanelPosition = this.clampPlayerWindowPosition(this.desktopPanelPosition.x, this.desktopPanelPosition.y, size);
  }

  private getDefaultExplorerWindowSize(): { width: number; height: number } {
    if (typeof window === 'undefined') return { width: 560, height: 420 };
    return {
      width: Math.min(560, window.innerWidth - 200),
      height: Math.min(420, window.innerHeight - 180)
    };
  }

  private getDefaultMusicManagerWindowSize(): { width: number; height: number } {
    if (typeof window === 'undefined') return { width: 760, height: 500 };
    return {
      width: Math.min(760, window.innerWidth - 120),
      height: Math.min(500, window.innerHeight - 120)
    };
  }

  private getDefaultMessengerWindowSize(): { width: number; height: number } {
    if (typeof window === 'undefined') return { width: 340, height: 560 };
    return {
      width: Math.min(340, window.innerWidth - 120),
      height: Math.min(560, window.innerHeight - 120)
    };
  }

  private getDefaultYoutubeWindowSize(): { width: number; height: number } {
    if (typeof window === 'undefined') return { width: 620, height: 430 };
    return {
      width: Math.min(620, window.innerWidth - 140),
      height: Math.min(430, window.innerHeight - 140)
    };
  }

  private getDefaultBrowserWindowSize(): { width: number; height: number } {
    if (typeof window === 'undefined') return { width: 820, height: 560 };
    return {
      width: Math.min(820, window.innerWidth - 110),
      height: Math.min(560, window.innerHeight - 100)
    };
  }

  clampWindowSize(target: DesktopWindowTarget, width: number, height: number): { width: number; height: number } {
    if (typeof window === 'undefined') return { width, height };
    const taskbarHeight = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
    const minWidth = target === 'player' ? (this.isWinampSkin ? 500 : 760) : target === 'manager' ? 560 : target === 'messenger' ? 300 : target === 'browser' ? 540 : target === 'youtube' ? 500
      : target === 'calculator' ? 220 : target === 'notepad' ? 280 : target === 'equalizer' ? 280 : 420;
    const minHeight = target === 'player' ? (this.isWinampSkin ? 560 : 500) : target === 'manager' ? 360 : target === 'messenger' ? 420 : target === 'browser' ? 380 : target === 'youtube' ? 360
      : target === 'calculator' ? 280 : target === 'notepad' ? 200 : target === 'equalizer' ? 160 : 300;
    const maxWidth = Math.max(minWidth, window.innerWidth - 16);
    const maxHeight = Math.max(minHeight, window.innerHeight - taskbarHeight - 16);
    return {
      width: Math.min(Math.max(minWidth, width), maxWidth),
      height: Math.min(Math.max(minHeight, height), maxHeight)
    };
  }

  private handleWindowResize(event: MouseEvent): void {
    if (!this.resizeState) return;
    const state = this.resizeState;
    const deltaX = event.clientX - state.startX;
    const deltaY = event.clientY - state.startY;

    let nextWidth = state.startWidth + (state.edgeX === 'right' ? deltaX : -deltaX);
    let nextHeight = state.startHeight + (state.edgeY === 'bottom' ? deltaY : -deltaY);
    const clampedSize = this.clampWindowSize(state.target, nextWidth, nextHeight);
    nextWidth = clampedSize.width;
    nextHeight = clampedSize.height;

    let nextLeft = state.startLeft;
    let nextTop = state.startTop;
    if (state.edgeX === 'left') {
      nextLeft = state.startLeft + (state.startWidth - nextWidth);
    }
    if (state.edgeY === 'top') {
      nextTop = state.startTop + (state.startHeight - nextHeight);
    }

    const clampedPosition = this.clampWindowPosition(nextLeft, nextTop, { width: nextWidth, height: nextHeight });
    this.setWindowSize(state.target, { width: nextWidth, height: nextHeight });
    this.setWindowPosition(state.target, clampedPosition);
  }

  private uploadExplorerFiles(files: File[], relativePaths?: string[]): void {
    if (!this.canManageNas) return;
    if (this.explorerPathId == null) return;
    this.explorerLoading = true;
    this.explorerError = '';
    this.nasService.uploadFiles(this.explorerPathId, this.explorerSubPath || undefined, files, relativePaths).subscribe({
      next: (event: any) => {
        if (event.type === HttpEventType.Response) {
          this.loadExplorerItems();
        }
      },
      error: (err) => {
        this.explorerLoading = false;
        this.explorerError = err.error?.error || 'No se pudo subir el contenido.';
      }
    });
  }

  // ── Calculator ─────────────────────────────────────────────────────────────
  openCalculator(): void { this.calculatorOpen = true; this.calculatorMinimized = false; this.focusWindow('calculator'); this.desktopStartOpen = false; }
  closeCalculator(): void { this.calculatorOpen = false; this.calculatorMaximized = false; this.focusNextVisibleWindow('calculator'); }

  toggleCalculatorMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('calculator');
    if (this.calculatorMaximized) {
      this.calculatorWindowSize = this.clampWindowSize('calculator', this.calculatorRestoreWindow.size.width, this.calculatorRestoreWindow.size.height);
      this.calculatorWindowPosition = this.clampWindowPosition(this.calculatorRestoreWindow.position.x, this.calculatorRestoreWindow.position.y, this.calculatorWindowSize);
      this.calculatorMaximized = false;
    } else {
      this.calculatorRestoreWindow = { position: { ...this.calculatorWindowPosition }, size: { ...this.calculatorWindowSize } };
      this.calculatorMaximized = true;
      const h = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
      this.calculatorWindowPosition = { x: 0, y: 0 };
      this.calculatorWindowSize = { width: window.innerWidth, height: Math.max(280, window.innerHeight - h) };
    }
  }

  calcInput(digit: string): void {
    if (this.calcNewInput) { this.calcDisplay = digit === '.' ? '0.' : digit; this.calcNewInput = false; return; }
    if (digit === '.' && this.calcDisplay.includes('.')) return;
    if (this.calcDisplay === '0' && digit !== '.') { this.calcDisplay = digit; return; }
    if (this.calcDisplay.length < 15) this.calcDisplay += digit;
  }

  calcOperation(op: string): void {
    if (this.calcPendingOp && !this.calcNewInput) this.calcEquals();
    this.calcPendingVal = Number.parseFloat(this.calcDisplay);
    this.calcPendingOp = op;
    this.calcNewInput = true;
  }

  calcEquals(): void {
    if (!this.calcPendingOp) return;
    const cur = Number.parseFloat(this.calcDisplay);
    let result = 0;
    switch (this.calcPendingOp) {
      case '+': result = this.calcPendingVal + cur; break;
      case '-': result = this.calcPendingVal - cur; break;
      case '*': result = this.calcPendingVal * cur; break;
      case '/': result = cur !== 0 ? this.calcPendingVal / cur : 0; break;
    }
    this.calcDisplay = Number.parseFloat(result.toPrecision(10)).toString();
    this.calcPendingOp = '';
    this.calcNewInput = true;
  }

  calcClear(): void { this.calcDisplay = '0'; this.calcPendingOp = ''; this.calcPendingVal = 0; this.calcNewInput = true; }
  calcClearEntry(): void { this.calcDisplay = '0'; this.calcNewInput = true; }
  calcBackspace(): void { 
    if (this.calcNewInput) return;
    this.calcDisplay = this.calcDisplay.length > 1 ? this.calcDisplay.slice(0, -1) : '0'; }
  calcPlusMinus(): void { this.calcDisplay = (Number.parseFloat(this.calcDisplay) * -1).toString(); }
  calcPercent(): void { this.calcDisplay = (Number.parseFloat(this.calcDisplay) / 100).toString(); this.calcNewInput = true; }
  calcSqrt(): void { this.calcDisplay = Math.sqrt(Number.parseFloat(this.calcDisplay)).toString(); this.calcNewInput = true; }

  // ── Notepad ───────────────────────────────────────────────────────────────
  openNotepad(): void {
    this.loadNotepad();
    this.notepadOpen = true;
    this.notepadMinimized = false;
    this.focusWindow('notepad');
    this.desktopStartOpen = false;
  }
  closeNotepad(): void { this.saveNotepad(); this.notepadOpen = false; this.notepadMaximized = false; this.focusNextVisibleWindow('notepad'); }

  createNotepadFile(): void {
    this.saveNotepad();
    const file: NotepadFile = {
      id: this.createNotepadFileId(),
      name: this.nextNotepadFileName(),
      content: '',
      updatedAt: Date.now()
    };
    this.notepadFiles = [...this.notepadFiles, file];
    this.selectNotepadFile(file.id);
    this.saveNotepad();
  }

  /** Saving rebuilds the files: without this, a click made at that moment would be lost. */
  byNotepadFile(_: number, file: NotepadFile): string { return file.id; }

  selectNotepadFile(id: string): void {
    this.saveNotepad();
    const file = this.notepadFiles.find(item => item.id === id);
    if (!file) return;
    this.activeNotepadFileId = file.id;
    this.notepadFileName = file.name;
    this.notepadText = file.content;
    this.notepadSaveStatus = '';
  }

  deleteNotepadFile(file: NotepadFile, event?: MouseEvent): void {
    event?.stopPropagation();
    this.saveNotepad();
    const saved = this.notepadFiles.find(item => item.id === file.id);
    if (saved?.content) {
      const owner = this.getNotepadOwnerKey();
      const note = { id: this.createNotepadFileId(), name: saved.name, content: saved.content, deletedAt: Date.now() };
      if (!writeDeletedNotes(owner, [note, ...readDeletedNotes(owner)])) { alert(this.translate.instant('WINDOWS.BIN_NO_ROOM')); return; }
      this.refreshRecycleCount();
    }
    if (this.notepadFiles.length <= 1) {
      this.notepadText = '';
      this.notepadFileName = file.name;
      this.saveNotepad();
      return;
    }
    this.notepadFiles = this.notepadFiles.filter(item => item.id !== file.id);
    if (this.activeNotepadFileId === file.id) {
      const next = this.notepadFiles[0];
      this.activeNotepadFileId = next.id;
      this.notepadFileName = next.name;
      this.notepadText = next.content;
    }
    this.saveNotepad();
  }

  onNotepadInput(): void {
    this.notepadSaveStatus = 'WINDOWS.NOTEPAD_STATUS_SAVING';
    if (this.notepadSaveTimer) window.clearTimeout(this.notepadSaveTimer);
    this.notepadSaveTimer = window.setTimeout(() => this.saveNotepad(), 350);
  }

  renameNotepadFile(): void {
    const nextName = window.prompt('Nombre del archivo', this.notepadFileName);
    if (!nextName?.trim()) return;
    this.notepadFileName = nextName.trim().endsWith('.txt') ? nextName.trim() : `${nextName.trim()}.txt`;
    this.saveNotepad();
  }

  saveNotepad(): void {
    if (typeof localStorage === 'undefined') return;
    if (!this.notepadFiles.length) {
      this.notepadFiles = [this.createDefaultNotepadFile('')];
      this.activeNotepadFileId = this.notepadFiles[0].id;
    }
    const activeIndex = this.notepadFiles.findIndex(file => file.id === this.activeNotepadFileId);
    if (activeIndex >= 0) {
      const name = this.notepadFileName.trim() || 'notas.txt';
      this.notepadFiles = this.notepadFiles.map((file, index) => index === activeIndex
        ? { ...file, name, content: this.notepadText, updatedAt: Date.now() }
        : file
      );
    }
    localStorage.setItem(this.getNotepadStorageKey(), JSON.stringify({
      owner: this.getNotepadUserName(),
      activeId: this.activeNotepadFileId,
      files: this.notepadFiles
    }));
    this.notepadSaveStatus = 'WINDOWS.NOTEPAD_STATUS_SAVED';
  }

  private loadNotepad(): void {
    if (typeof localStorage === 'undefined') return;
    const ownerKey = this.getNotepadOwnerKey();
    this.notepadOwnerKey = ownerKey;
    const raw = localStorage.getItem(this.getNotepadStorageKey());
    try {
      if (raw) {
        const disk = JSON.parse(raw) as { activeId?: string; files?: NotepadFile[] };
        this.notepadFiles = Array.isArray(disk.files) && disk.files.length
          ? disk.files
          : [this.createDefaultNotepadFile('')];
        this.activeNotepadFileId = disk.activeId && this.notepadFiles.some(file => file.id === disk.activeId)
          ? disk.activeId
          : this.notepadFiles[0].id;
      } else {
        const legacyText = localStorage.getItem(this.notepadStorageKey) || '';
        this.notepadFiles = [this.createDefaultNotepadFile(legacyText)];
        this.activeNotepadFileId = this.notepadFiles[0].id;
        // What is on screen may still belong to whoever was signed in before.
        this.notepadFileName = this.notepadFiles[0].name;
        this.notepadText = legacyText;
        this.saveNotepad();
      }
    } catch {
      this.notepadFiles = [this.createDefaultNotepadFile('')];
      this.activeNotepadFileId = this.notepadFiles[0].id;
    }
    const active = this.activeNotepadFile || this.notepadFiles[0];
    this.activeNotepadFileId = active.id;
    this.notepadFileName = active.name;
    this.notepadText = active.content;
    this.notepadSaveStatus = raw ? 'WINDOWS.NOTEPAD_STATUS_LOADED' : 'WINDOWS.NOTEPAD_STATUS_READY';
  }

  private getNotepadStorageKey(): string {
    return `${this.notepadDiskPrefix}.${this.getNotepadOwnerKey()}.notepad`;
  }

  get notepadOwner(): string { return this.getNotepadOwnerKey(); }
  private getNotepadOwnerKey(): string {
    return this.getNotepadUserName().toLowerCase().replace(/[^a-z0-9_-]+/g, '_') || 'invitado';
  }

  private getNotepadUserName(): string {
    return this.authService.getCurrentUser()?.username || 'Invitado';
  }

  private createDefaultNotepadFile(content: string): NotepadFile {
    return {
      id: this.createNotepadFileId(),
      name: 'notas.txt',
      content,
      updatedAt: Date.now()
    };
  }

  private createNotepadFileId(): string {
    return `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  private nextNotepadFileName(): string {
    const base = 'nota';
    let count = this.notepadFiles.length + 1;
    let name = `${base}-${count}.txt`;
    while (this.notepadFiles.some(file => file.name === name)) {
      count++;
      name = `${base}-${count}.txt`;
    }
    return name;
  }

  toggleNotepadMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('notepad');
    if (this.notepadMaximized) {
      this.notepadWindowSize = this.clampWindowSize('notepad', this.notepadRestoreWindow.size.width, this.notepadRestoreWindow.size.height);
      this.notepadWindowPosition = this.clampWindowPosition(this.notepadRestoreWindow.position.x, this.notepadRestoreWindow.position.y, this.notepadWindowSize);
      this.notepadMaximized = false;
    } else {
      this.notepadRestoreWindow = { position: { ...this.notepadWindowPosition }, size: { ...this.notepadWindowSize } };
      this.notepadMaximized = true;
      const h = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
      this.notepadWindowPosition = { x: 0, y: 0 };
      this.notepadWindowSize = { width: window.innerWidth, height: Math.max(200, window.innerHeight - h) };
    }
  }

  // ── Equalizer ─────────────────────────────────────────────────────────────
  openEqualizer(): void { this.equalizerOpen = true; this.equalizerMinimized = false; this.focusWindow('equalizer'); this.desktopStartOpen = false; }
  closeEqualizer(): void { this.equalizerOpen = false; this.equalizerMaximized = false; this.focusNextVisibleWindow('equalizer'); }

  toggleEqualizerMaximize(): void {
    if (typeof window === 'undefined') return;
    this.focusWindow('equalizer');
    if (this.equalizerMaximized) {
      this.equalizerWindowSize = this.clampWindowSize('equalizer', this.equalizerRestoreWindow.size.width, this.equalizerRestoreWindow.size.height);
      this.equalizerWindowPosition = this.clampWindowPosition(this.equalizerRestoreWindow.position.x, this.equalizerRestoreWindow.position.y, this.equalizerWindowSize);
      this.equalizerMaximized = false;
    } else {
      this.equalizerRestoreWindow = { position: { ...this.equalizerWindowPosition }, size: { ...this.equalizerWindowSize } };
      this.equalizerMaximized = true;
      const h = this.isFullscreen ? 0 : this.desktopTaskbarHeight;
      this.equalizerWindowPosition = { x: 0, y: 0 };
      this.equalizerWindowSize = { width: window.innerWidth, height: Math.max(160, window.innerHeight - h) };
    }
  }

  setEqBand(index: number, value: string | number): void {
    const dB = Number.parseFloat(value as string);
    this.eqBands[index] = dB;
    this.musicService.mainPlayer.setEqBand(index, dB);
  }

  applyEqPreset(bands: number[]): void {
    bands.forEach((dB, i) => this.setEqBand(i, dB));
  }

  resetEq(): void { this.applyEqPreset([0, 0, 0, 0, 0]); }

  setWaEqBand(index: number, value: string | number): void {
    const db = Number(value);
    if (!Number.isInteger(index) || index < 0 || index >= 10 || !Number.isFinite(db)) return;
    this.waEqBands[index] = Math.max(-12, Math.min(12, db));
    this.waEqPreset = 'custom';
    this.syncWaEq();
  }

  toggleWaEq(): void {
    this.waEqOn = !this.waEqOn;
    this.syncWaEq();
  }

  resetWaEq(): void {
    this.applyWaEqPreset('flat');
  }

  applyWaEqPreset(id: string): void {
    if (id.startsWith('import-')) {
      const imported = this.waImportedPresets[Number(id.slice(7))];
      if (!imported) return;
      this.waEqPreset = id; this.waEqBands = [...imported.bands]; this.waPreamp = imported.preamp;
      this.waEqOn = true; this.syncWaEq(); return;
    }
    const preset = this.waEqPresets.find(item => item.id === id) ?? this.waEqPresets[0];
    this.waEqPreset = preset.id;
    this.waEqBands = [...preset.bands];
    if (!this.waEqOn) this.waEqOn = true;
    this.waPreamp = 0;
    this.syncWaEq();
  }

  private syncWaEq(): void {
    this.musicService.mainPlayer.setWinampEq(this.waEqBands, this.waPreamp, this.waEqOn);
  }

  setWaPreamp(value: string | number): void {
    if (!Number.isFinite(Number(value))) return;
    this.waPreamp = Math.max(-12, Math.min(12, Number(value)));
    this.waEqPreset = 'custom'; this.syncWaEq();
  }

  setWaBalance(value: string | number): void {
    if (!Number.isFinite(Number(value))) return;
    this.waBalance = Math.max(-100, Math.min(100, Number(value)));
    this.musicService.mainPlayer.setBalance(this.waBalance / 100);
  }

  toggleWaShade(): void { this.waShaded = !this.waShaded; this.fitPlayerWindowToSkin(); }

  seekWa(value: string | number): void {
    const duration = this.state?.duration ?? 0;
    if (duration > 0 && Number.isFinite(Number(value))) this.musicService.mainPlayer.seek(Math.max(0, Math.min(duration, Number(value))));
  }

  async importWaPreset(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; this.waPresetError = false;
    if (!file) return;
    try {
      if (file.size > 65536) throw new Error('EQF too large');
      const presets = readWinampPresets(await file.arrayBuffer());
      this.waImportedPresets = presets; this.applyWaEqPreset('import-0');
    } catch { this.waPresetError = true; }
  }

  exportWaPreset(): void {
    const data = writeWinampPreset({ name: 'EverLoad ' + this.waEqPreset, bands: this.waEqBands, preamp: this.waPreamp });
    const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    const link = document.createElement('a'); link.href = url; link.download = 'everload.eqf'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  toggleWaQueueSelection(index: number, event: Event): void {
    event.stopPropagation();
    if (this.waQueueSelection.has(index)) this.waQueueSelection.delete(index);
    else this.waQueueSelection.add(index);
  }

  selectAllWaQueue(): void {
    if (this.waQueueSelection.size === this.winampQueue.tracks.length) this.waQueueSelection.clear();
    else this.waQueueSelection = new Set(this.winampQueue.tracks.map((_, index) => index));
  }

  removeWaQueueSelection(): void {
    if (!this.waQueueSelection.size) return;
    const removed = this.waQueueSelection;
    const currentPath = this.state?.currentTrack?.path;
    const tracks = this.winampQueue.tracks.filter((_, index) => !removed.has(index));
    const activeIndex = currentPath ? tracks.findIndex(track => track.path === currentPath) : Math.min(this.winampQueue.index, tracks.length - 1);
    this.waQueueSelection = new Set();
    this.musicService.updateQueue(this.winampQueue.pathId, tracks, activeIndex);
  }

  sortWaQueue(): void {
    const currentPath = this.state?.currentTrack?.path;
    const tracks = [...this.winampQueue.tracks].sort((a, b) =>
      `${a.artist || ''} ${a.title || a.name}`.localeCompare(`${b.artist || ''} ${b.title || b.name}`, undefined, { sensitivity: 'base' })
    );
    const activeIndex = currentPath ? tracks.findIndex(track => track.path === currentPath) : this.winampQueue.index;
    this.waQueueSelection.clear();
    this.musicService.updateQueue(this.winampQueue.pathId, tracks, activeIndex);
  }

  // ── Snake ──────────────────────────────────────────────────────────────────
  openSnake(): void { this.snakeOpen = true; this.snakeMinimized = false; this.focusWindow('snake'); this.desktopStartOpen = false; }
  closeSnake(): void { this.snakeOpen = this.snakePlaying = false; this.focusNextVisibleWindow('snake'); }

  // ── Screensaver ───────────────────────────────────────────────────────────
  private lastActivity = Date.now();

  private resetInactivityTimestamp(): void { this.lastActivity = Date.now(); }

  private checkInactivity(): void {
    if (!this.isOpen || this.bsodActive || this.screensaverActive) return;
    if (this.desktopSettings?.screensaver === false || this.settingsOpen) return;
    if (this.snakePlaying) {
      this.resetInactivityTimestamp();
      return;
    }
    if (Date.now() - this.lastActivity > (this.desktopSettings ? this.desktopSettings.minutes * 60000 : this.screensaverDelay)) this.activateScreensaver();
  }

  private activateScreensaver(): void {
    this.screensaverActive = true;
    this.dvdX = Math.random() * 200 + 50;
    this.dvdY = Math.random() * 100 + 50;
    this.screensaverRaf = requestAnimationFrame(() => this.screensaverLoop());
  }

  private screensaverLoop(): void {
    if (!this.screensaverActive) return;
    if (typeof window === 'undefined') return;
    const w = window.innerWidth - 180;
    const h = window.innerHeight - 60;
    this.dvdX += this.dvdVX;
    this.dvdY += this.dvdVY;
    let bounced = false;
    if (this.dvdX <= 0 || this.dvdX >= w) { this.dvdVX *= -1; bounced = true; }
    if (this.dvdY <= 0 || this.dvdY >= h) { this.dvdVY *= -1; bounced = true; }
    if (bounced) this.dvdColor = `hsl(${Math.random() * 360},100%,60%)`;
    this.dvdX = Math.max(0, Math.min(this.dvdX, w));
    this.dvdY = Math.max(0, Math.min(this.dvdY, h));
    this.screensaverRaf = requestAnimationFrame(() => this.screensaverLoop());
  }

  dismissScreensaver(): void {
    this.screensaverActive = false;
    this.lastActivity = Date.now();
    if (this.screensaverRaf) { cancelAnimationFrame(this.screensaverRaf); this.screensaverRaf = undefined; }
  }

  // ── BSOD ──────────────────────────────────────────────────────────────────
  // Angular keeps one listener per event and class: a second decorator for the same event would replace the first.
  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    this.onSwitcherKey(event);
    this.onGlobalKeydown(event);
    this.onWindowMenuShortcut(event);
  }
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    this.closeWaPresetMenuOutside(event);
    this.closeWindowMenuOutside(event);
  }

  onGlobalKeydown(event: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (this.settingsOpen) { this.resetInactivityTimestamp(); return; }
    if (this.screensaverActive) { this.dismissScreensaver(); return; }
    if (this.bsodActive) { if (event.key === 'Enter') this.bsodActive = false; return; }
    this.resetInactivityTimestamp();
    this.bsodKeySeq = (this.bsodKeySeq + event.key.toLowerCase()).slice(-this.bsodCode.length);
    if (this.bsodKeySeq === this.bsodCode) { this.bsodActive = true; this.bsodKeySeq = ''; }
  }

  // ── Balloons ──────────────────────────────────────────────────────────────
  private get showsBalloons(): boolean { return this.isOpen && this.isDesktopWmp && this.desktopSettings?.balloons !== false; }
  private notify(balloon: XpBalloon): void { if (this.showsBalloons) this.balloons?.push(balloon); }

  onBalloon({ action, item }: { action: 'open' | 'next'; item: XpBalloon }): void {
    if (action === 'next') { this.musicService.playNextMain(); return; }
    if (item.kind === 'song') { this.windows.show('player'); return; }
    const group = this.balloonGroups.find(entry => item.groupId ? entry.id === item.groupId : entry.type === 'PRIVATE' && entry.privatePartnerUsername === item.username);
    if (group) { this.openMessengerConversation(group); return; }
    if (item.username) this.chatService.startPrivateChat(item.username).subscribe({
      next: created => { this.chatService.refreshGroups(); this.openMessengerConversation(created); }, error: () => this.openMessengerWindow()
    });
    else this.openMessengerWindow();
  }

  // ── Restored desktop ──────────────────────────────────────────────────────
  /** What a window loads when opened by hand, for those that came back already open. */
  private wakeRestoredWindows(): void {
    if (!this.isOpen || !this.isDesktopWmp) return;
    this.windows?.restore();
    if (this.browserOpen && !this.browserFrameUrl) this.navigateBrowser(this.browserCurrentUrl, false);
    if (this.musicManagerOpen) this.loadManagerTab(this.musicManagerTab);
    this.refreshRecycleCount();
  }

  @HostListener('window:pagehide')
  @HostListener('window:blur')
  onLeave(): void { this.windows?.cancelSwitch(); this.windows?.save(); }

  onSwitcherKey(event: KeyboardEvent): void {
    if (this.isOpen && this.isDesktopWmp && !this.isFullscreen && !this.settingsOpen) this.windows?.keydown(event);
  }
  @HostListener('document:keyup', ['$event'])
  onSwitcherKeyup(event: KeyboardEvent): void { this.windows?.keyup(event); }

  /** Icon class and name of a window, for the keyboard switcher. */
  windowFace(target: string): { icon: string; name: string } {
    const conversation = this.messengerConversations.find(item => item.target === target);
    if (conversation) return { icon: 'messenger', name: this.conversationName(conversation.group) };
    const names: Record<string, string> = {
      player: this.currentSkinName, explorer: 'NAS Explorer', manager: 'WINDOWS.MANAGER_TITLE', messenger: 'Messenger', youtube: 'YouTube XP', browser: 'WINDOWS.BROWSER',
      minesweeper: 'WINDOWS.MINESWEEPER', calculator: 'WINDOWS.CALCULATOR', notepad: 'WINDOWS.NOTEPAD', equalizer: 'WINDOWS.EQUALIZER', snake: 'Snake', paint: 'Paint', recycle: 'WINDOWS.BIN', rooms: 'ROOMS.TITLE', bpm: 'BPM Studio'
    };
    return { icon: target === 'explorer' ? 'folder' : target, name: names[target] };
  }

  // ── Paint ─────────────────────────────────────────────────────────────────
  openPaint(): void { this.paintOpen = true; this.paintMinimized = false; this.focusWindow('paint'); this.desktopStartOpen = false; }
  closePaint(): void { this.paintOpen = false; this.paintMinimized = false; this.paintMaximized = false; this.focusNextVisibleWindow('paint'); }
  togglePaintMaximize(): void {
    this.focusWindow('paint');
    if (this.paintMaximized) {
      this.paintWindowSize = this.clampWindowSize('paint', this.paintRestoreWindow.size.width, this.paintRestoreWindow.size.height);
      this.paintWindowPosition = this.clampWindowPosition(this.paintRestoreWindow.position.x, this.paintRestoreWindow.position.y, this.paintWindowSize);
    } else {
      this.paintRestoreWindow = { position: { ...this.paintWindowPosition }, size: { ...this.paintWindowSize } };
      this.paintWindowPosition = { x: 0, y: 0 };
      this.paintWindowSize = { width: window.innerWidth, height: window.innerHeight - this.desktopTaskbarHeight };
    }
    this.paintMaximized = !this.paintMaximized;
  }

  // ── BPM Studio ────────────────────────────────────────────────────────────
  openBpm(): void {
    if (!this.bpmOpen) {
      this.bpmWindowSize = this.clampWindowSize('bpm', this.bpmWindowSize.width, this.bpmWindowSize.height);
      this.bpmWindowPosition = this.clampWindowPosition(this.bpmWindowPosition.x, this.bpmWindowPosition.y, this.bpmWindowSize);
    }
    this.bpmOpen = true; this.bpmMinimized = false; this.focusWindow('bpm'); this.desktopStartOpen = false;
  }
  closeBpm(): void { this.bpmOpen = this.bpmMinimized = this.bpmMaximized = this.bpmPlaying = false; this.focusNextVisibleWindow('bpm'); }
  toggleBpmMaximize(): void {
    this.focusWindow('bpm');
    if (this.bpmMaximized) {
      this.bpmWindowSize = this.clampWindowSize('bpm', this.bpmRestoreWindow.size.width, this.bpmRestoreWindow.size.height);
      this.bpmWindowPosition = this.clampWindowPosition(this.bpmRestoreWindow.position.x, this.bpmRestoreWindow.position.y, this.bpmWindowSize);
    } else {
      this.bpmRestoreWindow = { position: { ...this.bpmWindowPosition }, size: { ...this.bpmWindowSize } };
      this.bpmWindowPosition = { x: 0, y: 0 };
      this.bpmWindowSize = { width: window.innerWidth, height: window.innerHeight - this.desktopTaskbarHeight };
    }
    this.bpmMaximized = !this.bpmMaximized;
  }

  // ── Rooms ─────────────────────────────────────────────────────────────────
  /** Closing the window does not leave the room: the music goes on. */
  openRooms(): void {
    if (!this.roomsOpen) {
      this.roomsWindowSize = this.clampWindowSize('rooms', this.roomsWindowSize.width, this.roomsWindowSize.height);
      this.roomsWindowPosition = this.clampWindowPosition(this.roomsWindowPosition.x, this.roomsWindowPosition.y, this.roomsWindowSize);
    }
    this.roomsOpen = true; this.roomsMinimized = false; this.focusWindow('rooms'); this.desktopStartOpen = false;
  }
  closeRooms(): void { this.roomsOpen = false; this.roomsMinimized = false; this.roomsMaximized = false; this.focusNextVisibleWindow('rooms'); }
  toggleRoomsMaximize(): void {
    this.focusWindow('rooms');
    if (this.roomsMaximized) {
      this.roomsWindowSize = this.clampWindowSize('rooms', this.roomsRestoreWindow.size.width, this.roomsRestoreWindow.size.height);
      this.roomsWindowPosition = this.clampWindowPosition(this.roomsRestoreWindow.position.x, this.roomsRestoreWindow.position.y, this.roomsWindowSize);
    } else {
      this.roomsRestoreWindow = { position: { ...this.roomsWindowPosition }, size: { ...this.roomsWindowSize } };
      this.roomsWindowPosition = { x: 0, y: 0 };
      this.roomsWindowSize = { width: window.innerWidth, height: window.innerHeight - this.desktopTaskbarHeight };
    }
    this.roomsMaximized = !this.roomsMaximized;
  }

  // ── Recycle bin ───────────────────────────────────────────────────────────
  openRecycle(): void { this.recycleOpen = true; this.recycleMinimized = false; this.focusWindow('recycle'); this.desktopStartOpen = false; }
  closeRecycle(): void { this.recycleOpen = false; this.recycleMinimized = false; this.recycleMaximized = false; this.focusNextVisibleWindow('recycle'); }
  toggleRecycleMaximize(): void {
    this.focusWindow('recycle');
    if (this.recycleMaximized) {
      this.recycleWindowSize = this.clampWindowSize('recycle', this.recycleRestoreWindow.size.width, this.recycleRestoreWindow.size.height);
      this.recycleWindowPosition = this.clampWindowPosition(this.recycleRestoreWindow.position.x, this.recycleRestoreWindow.position.y, this.recycleWindowSize);
    } else {
      this.recycleRestoreWindow = { position: { ...this.recycleWindowPosition }, size: { ...this.recycleWindowSize } };
      this.recycleWindowPosition = { x: 0, y: 0 };
      this.recycleWindowSize = { width: window.innerWidth, height: window.innerHeight - this.desktopTaskbarHeight };
    }
    this.recycleMaximized = !this.recycleMaximized;
  }
  private refreshRecycleCount(): void {
    const notes = readDeletedNotes(this.getNotepadOwnerKey()).length;
    this.recycleCount = notes;
    this.recycleRevision++;
    if (this.canManageNas && !this.recycleOpen) this.nasService.trashItems().subscribe({ next: files => { this.recycleCount = notes + files.length; }, error: () => {} });
  }
  private restoreNote(note: DeletedNote): void {
    this.saveNotepad();
    let name = note.name;
    for (let number = 2; this.notepadFiles.some(file => file.name === name); number++) name = note.name.replace(/(\.[^.]*)?$/, extension => ` (${number})${extension}`);
    this.notepadFiles = [...this.notepadFiles, { id: this.createNotepadFileId(), name, content: note.content, updatedAt: Date.now() }];
    this.selectNotepadFile(this.notepadFiles[this.notepadFiles.length - 1].id);
    this.saveNotepad();
  }

  // ── Winamp skins ──────────────────────────────────────────────────────────
  waSkin: WinampSkin | null = null;
  waSkinsOpen = false;
  waSkinFiles: FileList | null = null;
  waSkinDrop = false;
  private readonly waSkinKey = 'everload.windows.winampSkin';
  readonly loadSkinView = () => import('./winamp-skin.component').then(file => file.WinampSkinComponent);
  readonly loadSkinList = () => import('./winamp-skins.component').then(file => file.WinampSkinsComponent);
  readonly skinViewOutputs = { skins: () => this.openWinampSkins() };
  readonly skinListOutputs = {
    closed: () => { this.waSkinsOpen = false; this.waSkinFiles = null; },
    imported: (skin: WinampSkin) => this.useWinampSkin(skin),
    chosen: (name: string | null) => { this.writeDesktopValue(this.waSkinKey, name || ''); void this.loadWinampSkin(true); }
  };
  get usesWaSkin(): boolean { return !!this.waSkin && this.playerSkin === 'winamp'; }

  openWinampSkins(files: FileList | null = null): void { this.waSkinFiles = files; this.waSkinsOpen = true; this.closeCtxMenu(); this.desktopStartOpen = false; }
  toggleWaWindow(part: 'eq' | 'playlist'): void {
    if (part === 'eq') this.waEqVisible = !this.waEqVisible; else this.waPlVisible = !this.waPlVisible;
  }
  setWinampScale(scale: number): void { this.winampScale = scale; this.fitPlayerWindowToSkin(); this.saveDesktopSizing(); }

  private useWinampSkin(skin: WinampSkin | null): void {
    const previous = this.waSkin;
    this.waSkin = skin;
    if (previous) setTimeout(() => previous.dispose());
    if (!skin) { this.fitPlayerWindowToSkin(); return; }
    this.writeDesktopValue(this.waSkinKey, skin.name);
    this.playerMinimized = false;
    this.setSkin('winamp');
    // Whole pixels look sharp; the corner handle still allows any size.
    if (!previous) this.setWinampScale(this.effectiveWinampScale > 1.5 ? 2 : 1);
  }
  private async loadWinampSkin(show = false): Promise<void> {
    const owner = this.settingsUser, name = this.readDesktopValue(this.waSkinKey);
    let skin: WinampSkin | null = null;
    if (name) try { skin = await (await import('./winamp-skin')).loadSkin(owner, name); } catch { /* The base skin always works. */ }
    if (owner !== this.settingsUser) { skin?.dispose(); return; }
    if (show) { this.useWinampSkin(skin); return; }
    this.waSkin?.dispose(); this.waSkin = skin;
  }

  @HostListener('document:dragover', ['$event'])
  onSkinDragOver(event: DragEvent): void {
    const wanted = this.isOpen && this.isDesktopWmp && !!event.dataTransfer?.types.includes('Files')
      && !(event.target instanceof Element && event.target.closest('app-chat, .np-explorer-window, .np-youtube-window, .np-music-manager-window'));
    this.waSkinDrop = wanted;
    if (wanted) event.preventDefault();
  }
  @HostListener('document:dragleave', ['$event'])
  onSkinDragLeave(event: DragEvent): void { if (!event.relatedTarget) this.waSkinDrop = false; }
  @HostListener('document:drop', ['$event'])
  onSkinDrop(event: DragEvent): void {
    if (!this.waSkinDrop) return;
    this.waSkinDrop = false;
    event.preventDefault();
    if (event.dataTransfer?.files.length) this.openWinampSkins(event.dataTransfer.files);
  }

  // ── Context menu ──────────────────────────────────────────────────────────
  openCtxMenu(e: MouseEvent): void {
    e.preventDefault();
    this.ctxMenuOpen = true;
    this.ctxMenuX = e.clientX;
    this.ctxMenuY = e.clientY;
    this.desktopStartOpen = false;
  }

  closeCtxMenu(): void { this.ctxMenuOpen = false; }

  @HostListener('contextmenu', ['$event'])
  onWindowTitleContextMenu(event: MouseEvent): void {
    if (!this.isOpen || !this.isDesktopWmp || this.isFullscreen || !(event.target instanceof Element)) return;
    const title = event.target.closest('[class$="-titlebar"], .np-msn-titlebar');
    const frame = title?.closest<HTMLElement>('[data-desktop-window]');
    const target = frame?.dataset['desktopWindow'] as DesktopWindowTarget | undefined;
    if (!target || target === 'player' || !Object.prototype.hasOwnProperty.call(this.desktopWindowZOrder, target)) return;
    event.preventDefault();
    event.stopPropagation();
    this.openWindowMenu(target, event.clientX, event.clientY);
  }

  openWindowMenu(target: DesktopWindowTarget, x: number, y: number): void {
    this.windowMenuPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.focusWindow(target);
    this.closeCtxMenu();
    this.windowMenu = { target, x: Math.max(4, Math.min(x, window.innerWidth - 214)), y: Math.max(4, Math.min(y, window.innerHeight - this.desktopTaskbarHeight - 160)) };
    setTimeout(() => this.host.nativeElement.querySelector<HTMLButtonElement>('.np-window-system-menu button:not(:disabled)')?.focus(), 0);
  }

  isWindowMaximized(target: DesktopWindowTarget): boolean {
    const conversation = this.messengerConversations.find(item => item.target === target);
    if (conversation) return conversation.maximized;
    switch (target) {
      case 'explorer': return this.explorerMaximized;
      case 'messenger': return this.messengerMaximized;
      case 'youtube': return this.youtubeDownloaderMaximized;
      case 'browser': return this.browserMaximized;
      case 'calculator': return this.calculatorMaximized;
      case 'notepad': return this.notepadMaximized;
      case 'equalizer': return this.equalizerMaximized;
      case 'paint': return this.paintMaximized;
      case 'recycle': return this.recycleMaximized;
      case 'rooms': return this.roomsMaximized;
      case 'bpm': return this.bpmMaximized;
      default: return false;
    }
  }

  canMaximizeWindow(target: DesktopWindowTarget): boolean {
    return ['explorer', 'messenger', 'youtube', 'browser', 'calculator', 'notepad', 'equalizer', 'paint', 'recycle', 'rooms', 'bpm'].includes(target)
      || this.messengerConversations.some(item => item.target === target);
  }

  runWindowMenuAction(action: 'restore' | 'minimize' | 'maximize' | 'close'): void {
    const target = this.windowMenu?.target;
    if (!target) return;
    this.windowMenu = null;
    if (action === 'minimize') { this.minimizeWindow(target); return; }
    const conversation = this.messengerConversations.find(item => item.target === target);
    if (action === 'close') {
      if (conversation) this.closeMessengerConversation(conversation);
      else switch (target) {
        case 'explorer': this.closeExplorerWindow(); break;
        case 'manager': this.closeMusicManager(); break;
        case 'messenger': this.closeMessengerWindow(); break;
        case 'youtube': this.closeYoutubeDownloader(); break;
        case 'browser': this.closeBrowser(); break;
        case 'calculator': this.closeCalculator(); break;
        case 'notepad': this.closeNotepad(); break;
        case 'equalizer': this.closeEqualizer(); break;
        case 'minesweeper': this.closeMinesweeper(); break;
        case 'snake': this.closeSnake(); break;
        case 'paint': this.closePaint(); break;
        case 'recycle': this.closeRecycle(); break;
        case 'rooms': this.closeRooms(); break;
        case 'bpm': this.closeBpm(); break;
      }
      return;
    }
    if (!this.canMaximizeWindow(target) || (action === 'restore') !== this.isWindowMaximized(target)) return;
    this.toggleWindowMaximize(target);
    if (this.windowMenuPreviousFocus?.isConnected) this.windowMenuPreviousFocus.focus({ preventScroll: true });
  }

  toggleWindowMaximize(target: DesktopWindowTarget): void {
    const conversation = this.messengerConversations.find(item => item.target === target);
    if (conversation) this.toggleConversationMaximize(conversation);
    else switch (target) {
      case 'explorer': this.toggleExplorerMaximize(); break;
      case 'messenger': this.toggleMessengerMaximize(); break;
      case 'youtube': this.toggleYoutubeMaximize(); break;
      case 'browser': this.toggleBrowserMaximize(); break;
      case 'calculator': this.toggleCalculatorMaximize(); break;
      case 'notepad': this.toggleNotepadMaximize(); break;
      case 'equalizer': this.toggleEqualizerMaximize(); break;
      case 'paint': this.togglePaintMaximize(); break;
      case 'recycle': this.toggleRecycleMaximize(); break;
      case 'rooms': this.toggleRoomsMaximize(); break;
      case 'bpm': this.toggleBpmMaximize(); break;
    }
  }

  onWindowMenuShortcut(event: KeyboardEvent): void {
    if (!this.isOpen || !this.isDesktopWmp || this.isFullscreen || this.activeDesktopWindow === 'player') return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    event.preventDefault();
    const position = this.getWindowPosition(this.activeDesktopWindow);
    this.openWindowMenu(this.activeDesktopWindow, position.x + 8, position.y + 30);
  }

  closeWindowMenuOutside(event: Event): void {
    if (event.target instanceof Element && event.target.closest('.np-window-system-menu')) return;
    this.windowMenu = null;
  }

  onWindowMenuKeydown(event: KeyboardEvent): void {
    const buttons = Array.from(this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.np-window-system-menu button:not(:disabled)'));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (event.key === 'Escape' || event.key === 'Tab') {
      this.windowMenu = null;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (this.windowMenuPreviousFocus?.isConnected) this.windowMenuPreviousFocus.focus({ preventScroll: true });
      }
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
    buttons[next]?.focus();
  }

  // ── Explorer context menu ─────────────────────────────────────────────────
  openExplorerCtxMenu(e: MouseEvent, item: MusicMetadataDto | null): void {
    e.preventDefault();
    e.stopPropagation();
    if (item && !this.explorerSelectedPaths.has(item.path)) {
      this.explorerSelectedPaths = new Set([item.path]);
      this.explorerSelectedPath = item.path;
      this.explorerSelectionAnchorPath = item.path;
    }
    this.explorerCtxTarget = item;
    this.explorerCtxOpen = true;
    this.explorerCtxX = e.clientX;
    this.explorerCtxY = e.clientY;
  }

  closeExplorerCtxMenu(): void { this.explorerCtxOpen = false; }

  explorerCtxCopy(): void {
    const items = this.getExplorerContextItems();
    if (!items.length || !this.explorerPathId) return;
    this.explorerClipboard = { items: items.map(item => ({ ...item })), pathId: this.explorerPathId, mode: 'copy' };
    this.closeExplorerCtxMenu();
  }

  explorerCtxCut(): void {
    const items = this.getExplorerContextItems();
    if (!items.length || !this.explorerPathId) return;
    this.explorerClipboard = { items: items.map(item => ({ ...item })), pathId: this.explorerPathId, mode: 'cut' };
    this.closeExplorerCtxMenu();
  }

  explorerCtxPaste(): void {
    if (!this.explorerClipboard || !this.explorerPathId) return;
    const { items, pathId, mode } = this.explorerClipboard;
    if (!items.length) return;
    const destFolder = this.explorerSubPath || '';
    this.explorerLoading = true;
    if (mode === 'copy') {
      forkJoin(items.map(item => this.nasService.copyFile(pathId, item.path, this.explorerPathId!, destFolder))).subscribe({
        next: () => { this.explorerClipboard = null; this.loadExplorerItems(); },
        error: (err) => {
          this.explorerLoading = false;
          alert('Error al copiar: ' + (err.error?.error || err.message));
        }
      });
    } else {
      if (pathId !== this.explorerPathId) { this.explorerLoading = false; alert('El cortar entre rutas NAS distintas no esta soportado. Usa Copiar.'); return; }
      forkJoin(items.map(item => this.nasService.move(this.explorerPathId!, item.path, destFolder))).subscribe({
        next: () => { this.explorerClipboard = null; this.clearExplorerSelection(); this.loadExplorerItems(); },
        error: (err) => {
          this.explorerLoading = false;
          alert('Error al mover: ' + (err.error?.error || err.message));
        }
      });
    }
    this.closeExplorerCtxMenu();
  }

  explorerCtxDelete(): void {
    const items = this.getExplorerContextItems();
    if (!items.length || !this.explorerPathId) return;
    const ok = window.confirm(this.buildExplorerDeleteMessage(items));
    this.closeExplorerCtxMenu();
    if (!ok) return;
    this.explorerLoading = true;
    forkJoin(items.map(item => this.nasService.trashFile(this.explorerPathId!, item.path))).subscribe({
      next: () => { this.clearExplorerSelection(); this.loadExplorerItems(); this.refreshRecycleCount(); },
      error: (err) => {
        this.explorerLoading = false;
        alert('Error al eliminar: ' + (err.error?.error || err.message));
      }
    });
  }

  explorerCtxRename(): void {
    if (!this.explorerSelectedItem || !this.explorerPathId) return;
    const item = this.explorerSelectedItem;
    this.closeExplorerCtxMenu();
    const nextName = window.prompt('Nuevo nombre', item.name);
    if (!nextName || nextName.trim() === item.name) return;
    this.nasService.rename(this.explorerPathId, item.path, nextName.trim()).subscribe({
      next: () => this.loadExplorerItems(),
      error: (err) => alert('Error al renombrar: ' + (err.error?.error || err.message))
    });
  }

  explorerCtxPlay(): void {
    const item = this.explorerCtxTarget;
    this.closeExplorerCtxMenu();
    if (item && !item.directory) this.playExplorerTrack(item);
  }

  explorerCtxDownload(): void {
    const item = this.explorerCtxTarget;
    this.closeExplorerCtxMenu();
    if (!item || !this.explorerPathId) return;
    if (item.directory) {
      this.nasService.downloadFolderZip(this.explorerPathId, item.path).subscribe(blob => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = item.name + '.zip'; a.click();
      });
    } else {
      this.nasService.downloadFile(this.explorerPathId, item.path).subscribe(blob => {
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = item.name; a.click();
      });
    }
  }

  explorerCtxNewFolder(): void {
    this.closeExplorerCtxMenu();
    this.createExplorerFolder();
  }

  private getExplorerContextItems(): MusicMetadataDto[] {
    if (this.explorerCtxTarget && this.explorerSelectedPaths.has(this.explorerCtxTarget.path)) {
      return this.explorerSelectedItems;
    }
    return this.explorerCtxTarget ? [this.explorerCtxTarget] : [];
  }

  private buildExplorerDeleteMessage(items: MusicMetadataDto[]): string {
    return items.length === 1
      ? this.translate.instant('WINDOWS.BIN_SEND_ONE', { name: items[0].name })
      : this.translate.instant('WINDOWS.BIN_SEND_MANY', { count: items.length });
  }

  private playSound(url: string, volume = 1): void {
    if (this.desktopSettings?.sounds === false) return;
    if (typeof window === 'undefined') return;
    try {
      const audio = new Audio(url);
      audio.volume = Math.max(0, Math.min(1, volume));
      audio.play().catch(() => {});
    } catch {}
  }

  private canPlayWindowsChatSound(): boolean {
    return this.isOpen && this.isDesktopWmp;
  }

  private playMsnMessageReceived(): void {
    if (!this.canPlayWindowsChatSound() || this.desktopSettings?.messages === false) return;
    this.playSound('assets/Windows%20songs/messenger-tono-mensaje-.mp3', 0.8);
  }

  playMsnMessageSent(): void {
    if (!this.canPlayWindowsChatSound() || this.desktopSettings?.messages === false) return;
    this.playSound('assets/Windows%20songs/messenger-tono-mensaje-.mp3', 0.5);
  }

  private playMsnOnline(): void {
    if (!this.canPlayWindowsChatSound() || this.desktopSettings?.online === false) return;
    this.playSound('assets/Windows%20songs/Voicy_Windows%20XP%20Logon.mp3', 0.7);
  }

  private playMessengerBuzzInspired(): void {
    if (!this.canPlayWindowsChatSound() || this.desktopSettings?.buzz === false) return;
    this.playSound('assets/Windows%20songs/Zumbido%20messenger.mp3', 0.9);
  }
}
