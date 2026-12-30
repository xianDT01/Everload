import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from './auth.service';
import { BehaviorSubject, EMPTY, expand, filter, firstValueFrom, from, map, mergeMap, Observable, of, reduce, Subject, take, tap, shareReplay } from 'rxjs';
import { ApiBaseService } from './api-base.service';
import { PRO_FREQUENCIES, StudioChain } from './audio-studio';
import { MixPlan, MixPoints } from './auto-mix-plan';
import { MixChannel, MixRun } from './mix-channel';

export interface PagedMusicResult {
  items: MusicMetadataDto[];
  totalTracks: number;
  page: number;
  size: number;
}

export interface MusicMetadataDto {
  name: string;
  path: string;
  directory: boolean;
  size: number;
  lastModified: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  format: string;
  hasCover: boolean;
  /** Playlist it was queued from, to know whether it is mixed. */
  mixList?: string;
  /** Its place in that playlist, while the queue is in the order that mixes best. */
  mixPlace?: number;
  bpm: number;
  source?: 'nas' | 'youtube' | 'local' | 'ytmusic';
  localHandle?: any;
  nasPathId?: number; // Set when track comes from favorites/history
  available?: boolean;
  thumbnailUrl?: string;
  playlistTrackId?: number; // Entry of the playlist it was queued from
  playlist?: { id: number; name: string }; // That playlist, when the user can edit it
}

/** Favourites and queues keep YouTube Music songs under this id instead of a NAS folder. */
export const YTMUSIC_PATH_ID = -20;

export interface PlaylistTrackDto {
  trackPath: string; title: string; artist?: string | null; album?: string | null; source: string; nasPathId: number; durationSeconds?: number | null;
}
export interface AutoPlaylistDto { id: string; detail?: string | null; tracks: PlaylistTrackDto[]; }
export interface RecapSong { trackPath: string; title: string; artist: string; album: string; nasPathId: number | null; plays: number; }
export interface RecapNamed { name: string; by?: string | null; plays: number; song: RecapSong; }
export interface RecapDto {
  year: number; years: number[]; plays: number; minutes: number; songs: number; artists: number; newArtists: number;
  topSongs: RecapSong[]; topArtists: RecapNamed[]; topAlbums: RecapNamed[]; months: number[]; hours: number[]; weekdays: number[];
  busiestDay: { date: string; plays: number } | null; streak: number; activeDays: number; first: RecapSong | null;
}
export interface CareSong { path: string; title?: string; artist?: string; album?: string; duration: number; format: string; size: number; }
export interface LibraryCareDto {
  songs: number; duplicates: CareSong[][]; reclaimable: number; untagged: CareSong[]; withoutCover: CareSong[]; totalUntagged: number; totalWithoutCover: number;
}
export interface FavoriteChange { trackPath: string; nasPathId: number; isFavorite: boolean; title?: string; artist?: string; album?: string; }

export interface YtMusicTrackDto {
  videoId: string;
  title: string;
  artist: string;
  artists?: string[];
  album?: string;
  albumId?: string;
  durationSeconds?: number;
  thumbnailUrl?: string;
}

export interface YtMusicDiscoverItemDto {
  type: 'SONG' | 'PLAYLIST' | 'ALBUM' | 'ARTIST' | 'MOOD';
  title: string;
  subtitle?: string;
  thumbnailUrl?: string;
  track?: YtMusicTrackDto;
  playlistId?: string;
  browseId?: string;
  channelId?: string;
  moodBrowseId?: string;
  moodParams?: string;
}

export interface YtMusicDiscoverShelfDto {
  title: string;
  strapline?: string;
  moreBrowseId?: string;
  items: YtMusicDiscoverItemDto[];
}

export interface CommunityDiscoverDto {
  topArtists: { artist: string; playCount: number }[];
  topTracks: { title: string; artist: string; album: string; playCount: number }[];
}

export interface CommunityChartEntry {
  title: string; artist: string; album: string; trackPath: string; nasPathId: number;
}
export interface CommunityChart {
  period: string; updatedAt: string;
  tracks: CommunityChartEntry[]; artists: CommunityChartEntry[]; albums: CommunityChartEntry[];
}
export interface RegionalDiscovery {
  country: string; updatedAt: string; shelves: YtMusicDiscoverShelfDto[];
}

export interface YtMusicDiscoverHomeDto {
  shelves: YtMusicDiscoverShelfDto[];
  continuation?: string;
}

export interface YtMusicAlbumDto {
  browseId: string;
  title: string;
  artist?: string;
  year?: string;
  thumbnailUrl?: string;
  tracks: YtMusicTrackDto[];
}

export interface YtMusicArtistDto {
  channelId: string;
  name: string;
  description?: string;
  /** Imagen ancha del header inmersivo — sirve directamente como banner. */
  thumbnailUrl?: string;
  topSongs: YtMusicTrackDto[];
  albums: YtMusicAlbumDto[];
  singles?: YtMusicAlbumDto[];
}

export interface YtMusicStreamInfoDto {
  url: string;
  format?: string;
  userAgent?: string;
  contentLength?: number;
  durationSeconds?: number;
  resolvedBy?: string;
}

export interface ArtistProfileDto {
  id: number;
  name: string;
  aliases: string;
  description: string;
  imageUrl: string;
}

export interface LibraryOverviewDto {
  tracks: MusicMetadataDto[];
  indexing: boolean;
}

export interface ArtistImageLookupDto {
  found: boolean;
  imageUrl?: string;
}

export interface PlayerState {
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  currentTrack: MusicMetadataDto | null;
  pathId: number | null;
  loading: boolean;
  error: string | null;
  playbackRate: number;
  loopActive: boolean;
  loopStart: number;
  loopEnd: number;
}

interface HlsPrepareResult {
  key: string;
  eligible: boolean;
  status: 'DIRECT' | 'IDLE' | 'RUNNING' | 'READY' | 'FAILED';
  ready: boolean;
  progress: number;
  durationSeconds: number;
  fileSizeBytes: number;
  error?: string;
}

/** Drives the main player while listening in a room: whatever the person asks for goes to the room first. */
export interface PlaybackRemote {
  play(): void;
  pause(): void;
  /** Silences only this device. */
  pauseHere(): void;
  seek(time: number): void;
  next(): void;
  add(track: MusicMetadataDto, pathId: number): void;
  pick(queueIndex: number): void;
  remove(queueIndex: number): void;
}

// ── YouTube IFrame API loader ─────────────────────────────────────────────────

let ytApiReady: Promise<void> | null = null;

function ensureYouTubeAPI(): Promise<void> {
  if (ytApiReady) return ytApiReady;
  ytApiReady = new Promise<void>((resolve) => {
    if (typeof window === 'undefined') { resolve(); return; }
    if ((window as any).YT?.Player) { resolve(); return; }
    const existing = (window as any).onYouTubeIframeAPIReady;
    (window as any).onYouTubeIframeAPIReady = () => {
      if (existing) existing();
      resolve();
    };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  });
  return ytApiReady;
}

// ── DeckPlayer (unified NAS + YouTube) ────────────────────────────────────────

export class DeckPlayer {
  /** The one of the current song: an automatic mix changes it for the other. */
  private audio: HTMLAudioElement;
  private channel: MixChannel | null = null;
  private spare: MixChannel | null = null;
  private mixing: MixRun | null = null;
  /** Finished mix whose song is still going back to its own speed. */
  private mixed: MixRun | null = null;
  /** Song waiting in the spare channel. */
  private nextUp: { track: MusicMetadataDto; pathId: number; at: number } | null = null;
  readonly mixing$ = new BehaviorSubject<boolean>(false);
  private ytPlayer: any = null;
  private readonly ytContainerId: string;
  private ytReady = false;
  private ytPlayRequested = false;
  private ytInterval: any = null;
  private activeSource: 'nas' | 'youtube' | 'local' | 'ytmusic' | null = null;
  private loadNonce = 0;
  private hls: any = null;
  private hlsCtorPromise?: Promise<any>;
  private hlsPollTimer?: ReturnType<typeof setTimeout>;

  private audioCtx: AudioContext | null = null;
  private analyserNode: AnalyserNode | null = null;
  private timeDomainData: Uint8Array | null = null;
  private analyserData: Uint8Array | null = null;

  // EQ Filters (5-band: 60Hz, 250Hz, 1kHz, 4kHz, 16kHz)
  private filterBands: BiquadFilterNode[] = [];
  private winampBands: BiquadFilterNode[] = [];
  private winampPreamp: GainNode | null = null;
  private studio: StudioChain | null = null;
  private balance = 0;

  // Channel Mode
  private channelSplitter: ChannelSplitterNode | null = null;
  private channelMerger: ChannelMergerNode | null = null;
  private channelModeGains: GainNode[] = [];
  channelMode: 'stereo' | 'mono' | 'left' | 'right' | 'swap' = 'stereo';

  // Master gain — used for crossfade in/out (separate from user volume)
  private masterGain: GainNode | null = null;

  // Normalizador de volumen (compresor/leveler + makeup) para igualar canciones
  private normalizeCompressor: DynamicsCompressorNode | null = null;
  private normalizeMakeup: GainNode | null = null;
  normalizeEnabled = false;
  private normalizeFrame: number | null = null;
  private normalizeRmsData: Float32Array | null = null;

  // Combo Filter
  private comboFilter: BiquadFilterNode | null = null;

  // Echo/Delay FX
  private delayNode: DelayNode | null = null;
  private delayGain: GainNode | null = null; // Feedback
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;

  private loopActive = false;
  private loopStart = 0;
  private loopEnd = 0;

  private readonly stateSubj = new BehaviorSubject<PlayerState>({
    playing: false, currentTime: 0, duration: 0,
    volume: 1, currentTrack: null, pathId: null, loading: false, error: null,
    playbackRate: 1, loopActive: false, loopStart: 0, loopEnd: 0
  });

  public state$ = this.stateSubj.asObservable();
  public onTrackEnded?: () => void;

  /** Song left ready by prepare(); it only loads when somebody presses play. */
  private prepared: { track: MusicMetadataDto; pathId: number; time: number } | null = null;
  private driven = false;
  private get remote(): PlaybackRemote | null {
    return this.deckId === 'main' && !this.driven ? this.musicService.remote : null;
  }
  /** Commands of the remote itself, which must reach the player. */
  drive(action: () => void): void {
    this.driven = true;
    try { action(); } finally { this.driven = false; }
  }
  /** Shows a paused song without downloading or playing anything yet. */
  prepare(track: MusicMetadataDto | null, pathId: number | null, time: number): void {
    ++this.loadNonce;
    this.stopAll();
    this.resetMasterGain();
    this.prepared = track ? { track, pathId: pathId ?? 0, time } : null;
    this.patch({ currentTrack: track, pathId, currentTime: time, duration: track?.duration || 0, playing: false, loading: false, error: null });
  }

  constructor(private readonly musicService: MusicService, private readonly deckId: string) {
    this.ytContainerId = 'yt-player-' + deckId;
    this.audio = this.createAudio();
    this.setupAudioNodes();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      });
    }

    if (this.audioCtx) {
      this.audioCtx.addEventListener('statechange', () => {
        if (this.audioCtx?.state === 'suspended' && !document.hidden) {
          this.audioCtx.resume().catch(() => {});
        }
      });
    }
  }

  /** Only the audio of the current song is announced. */
  private createAudio(): HTMLAudioElement {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.crossOrigin = 'anonymous'; // Important for CORS Web Audio
    const on = (name: string, action: () => void) => audio.addEventListener(name, () => { if (audio === this.audio) action(); });
    on('timeupdate',     () => {
      this.patch({ currentTime: this.audio.currentTime });
      this.checkLoop();
    });
    on('play',           () => this.patch({ playing: true, loading: false, error: null }));
    on('playing',        () => this.patch({ playing: true, loading: false, error: null }));
    on('pause',          () => this.patch({ playing: false }));
    on('loadedmetadata', () => this.patch({ duration: this.audio.duration, loading: false }));
    on('canplay',        () => this.patch({ loading: false }));
    on('seeked',         () => this.patch({ loading: false, currentTime: this.audio.currentTime }));
    on('seeking',        () => {
      if (this.state.currentTrack) this.patch({ loading: true });
    });
    on('waiting',        () => {
      if (this.state.currentTrack) this.patch({ loading: true });
    });
    on('stalled',        () => {
      if (this.state.currentTrack) this.patch({ loading: true });
    });
    on('volumechange',   () => this.patch({ volume: this.audio.volume }));
    on('ended',          () => {
      if (this.mixing && !this.mixing.swapped) { this.mixing.swap(); return; } // Shorter than it said.
      this.patch({ playing: false, currentTime: 0 });
      if (this.onTrackEnded) this.onTrackEnded();
    });
    on('error', () => {
      if (!this.audio.currentSrc && !this.audio.src) return;
      const e = this.audio.error;
      const msg = e ? `Audio error (code ${e.code}): ${e.message || 'stream no disponible'}` : 'Error de reproduccion';
      this.patch({ playing: false, loading: false, error: msg });
    });
    return audio;
  }

  private patch(partial: Partial<PlayerState>) {
    this.stateSubj.next({ ...this.stateSubj.value, ...partial });
  }

  get state(): PlayerState { return this.stateSubj.value; }
  get supportsAudioEffects(): boolean { return this.activeSource !== 'youtube' && this.audioCtx !== null; }

  get visualizationAudio(): { context: AudioContext; source: AudioNode } | null {
    return this.audioCtx && this.analyserNode
      ? { context: this.audioCtx, source: this.analyserNode } : null;
  }

  private setupAudioNodes() {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.audioCtx = new AudioCtx();
      const source = this.audioCtx.createMediaElementSource(this.audio);

      // 5-band EQ: 60Hz lowshelf, 250Hz peaking, 1kHz peaking, 4kHz peaking, 16kHz highshelf
      const bandDefs: Array<{ type: BiquadFilterType; freq: number; Q?: number }> = [
        { type: 'lowshelf',  freq: 60 },
        { type: 'peaking',   freq: 250,   Q: 1.0 },
        { type: 'peaking',   freq: 1000,  Q: 1.0 },
        { type: 'peaking',   freq: 4000,  Q: 1.0 },
        { type: 'highshelf', freq: 16000 },
      ];
      this.filterBands = bandDefs.map(def => {
        const f = this.audioCtx!.createBiquadFilter();
        f.type = def.type;
        f.frequency.value = def.freq;
        if (def.Q !== undefined) f.Q.value = def.Q;
        f.gain.value = 0;
        return f;
      });

      // Combo Filter (HP / LP)
      this.comboFilter = this.audioCtx.createBiquadFilter();
      this.comboFilter.type = 'allpass'; // Default flat

      // Delay FX
      this.dryGain = this.audioCtx.createGain();
      this.wetGain = this.audioCtx.createGain();
      this.wetGain.gain.value = 0; // Default dry

      this.delayNode = this.audioCtx.createDelay(2.0); // 2sec max delay
      this.delayNode.delayTime.value = 0.5; // Default 500ms
      this.delayGain = this.audioCtx.createGain();
      this.delayGain.gain.value = 0.5; // Feedback

      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 2048;
      this.analyserNode.smoothingTimeConstant = 0.8;

      // Routing: source -> 5-band EQ chain -> ComboFilter -> [Dry / Wet(Delay)] -> Analyser -> Destination
      if (this.deckId === 'main') this.channel = new MixChannel(this.audioCtx, this.audio, source, this.filterBands[0]);
      else source.connect(this.filterBands[0]);
      for (let i = 0; i < this.filterBands.length - 1; i++) {
        this.filterBands[i].connect(this.filterBands[i + 1]);
      }
      if (this.deckId === 'main') {
        this.winampPreamp = this.audioCtx.createGain();
        this.winampBands = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000].map(frequency => {
          const filter = this.audioCtx!.createBiquadFilter();
          filter.type = 'peaking';
          filter.frequency.value = frequency;
          filter.Q.value = 1.4;
          return filter;
        });
        this.studio = new StudioChain(this.audioCtx);
        this.filterBands[this.filterBands.length - 1].connect(this.studio.input);
        this.studio.output.connect(this.winampPreamp);
        this.winampPreamp.connect(this.winampBands[0]);
        this.winampBands.forEach((filter, i) => filter.connect(this.winampBands[i + 1] ?? this.comboFilter!));
      } else {
        this.filterBands[this.filterBands.length - 1].connect(this.comboFilter);
      }
      
      // FX Routing
      this.comboFilter.connect(this.dryGain);
      this.comboFilter.connect(this.delayNode);
      this.delayNode.connect(this.delayGain);
      this.delayGain.connect(this.delayNode); // Feedback loop
      this.delayNode.connect(this.wetGain);

      this.dryGain.connect(this.analyserNode);
      this.wetGain.connect(this.analyserNode);

      // Channel mode routing: analyser → splitter → 4 gain crosspoints → merger → destination
      // channelModeGains = [gLL, gRL, gLR, gRR]
      this.channelSplitter = this.audioCtx.createChannelSplitter(2);
      this.channelMerger   = this.audioCtx.createChannelMerger(2);
      this.channelModeGains = [
        this.audioCtx.createGain(), // gLL: splitter[0] → merger[0]
        this.audioCtx.createGain(), // gRL: splitter[1] → merger[0]
        this.audioCtx.createGain(), // gLR: splitter[0] → merger[1]
        this.audioCtx.createGain(), // gRR: splitter[1] → merger[1]
      ];
      this.analyserNode.connect(this.channelSplitter);
      this.channelSplitter.connect(this.channelModeGains[0], 0);
      this.channelSplitter.connect(this.channelModeGains[1], 1);
      this.channelSplitter.connect(this.channelModeGains[2], 0);
      this.channelSplitter.connect(this.channelModeGains[3], 1);
      this.channelModeGains[0].connect(this.channelMerger, 0, 0);
      this.channelModeGains[1].connect(this.channelMerger, 0, 0);
      this.channelModeGains[2].connect(this.channelMerger, 0, 1);
      this.channelModeGains[3].connect(this.channelMerger, 0, 1);
      this.masterGain = this.audioCtx.createGain();
      // Normalizador al final: masterGain → compresor → makeup → destino
      this.normalizeCompressor = this.audioCtx.createDynamicsCompressor();
      this.normalizeMakeup = this.audioCtx.createGain();
      this.channelMerger.connect(this.masterGain);
      this.masterGain.connect(this.normalizeCompressor);
      this.normalizeCompressor.connect(this.normalizeMakeup);
      this.normalizeMakeup.connect(this.audioCtx.destination);
      this.applyNormalize();
      this.setChannelMode('stereo');
    } catch (e) {
      console.error('[DeckPlayer ' + this.deckId + '] Web Audio API setup failed — EQ will not work:', e);
      this.audioCtx = null;
    }
  }

  // ── Load ──────────────────────────────────────────────────────────────────

  async load(track: MusicMetadataDto, pathId: number) {
    if (this.remote) { this.remote.add(track, track.nasPathId ?? pathId); return; }
    this.prepared = null;
    pathId = track.nasPathId ?? pathId;
    const loadId = ++this.loadNonce;
    this.stopAll();
    this.resetMasterGain();
    this.patch({ currentTrack: track, pathId, currentTime: 0, playing: false, duration: 0, loading: true, error: null });

    if (track.source === 'youtube' || track.source === 'ytmusic') {
      this.activeSource = 'youtube';
      await this.loadYoutube(track.path, loadId);
    } else if (track.source === 'local') {
      this.activeSource = 'local';
      this.loadLocal(track, loadId);
    } else {
      this.activeSource = 'nas';
      await this.loadNas(track, pathId, loadId);
    }
  }

  private isStaleLoad(loadId: number): boolean {
    return loadId !== this.loadNonce;
  }

  private loadLocal(track: MusicMetadataDto, loadId: number) {
    if (this.isStaleLoad(loadId)) return;
    // Para local, track.path contiene directamente la URL de blob: generada
    this.audio.preload = 'auto';
    this.audio.src = track.path;
    this.audio.load();
  }

  private async loadNas(track: MusicMetadataDto, pathId: number, loadId: number) {
    if (this.isStaleLoad(loadId)) return;
    const url = this.musicService.getStreamUrl(pathId, track.path, track);
    const preferHls = this.musicService.shouldUseHls(track);

    if (!preferHls || !(await this.canPlayHls())) {
      this.loadDirectAudio(url);
      return;
    }

    try {
      const info = await firstValueFrom(this.musicService.prepareHls(pathId, track.path));
      if (this.isStaleLoad(loadId)) return;

      if (info.ready) {
        await this.loadHlsAudio(this.musicService.getHlsPlaylistUrl(pathId, track.path), loadId, url);
        return;
      }

      this.loadDirectAudio(url);
      this.pollHlsReady(track, pathId, loadId, url);
    } catch {
      if (!this.isStaleLoad(loadId)) this.loadDirectAudio(url);
    }
  }

  private loadDirectAudio(url: string) {
    this.destroyHls();
    this.audio.preload = 'auto';
    this.audio.src = url;
    this.audio.load();
  }

  private async canPlayHls(): Promise<boolean> {
    if (this.audio.canPlayType('application/vnd.apple.mpegurl') !== '') return true;
    const HlsCtor = await this.getHlsCtor();
    return !!HlsCtor?.isSupported?.();
  }

  private getHlsCtor(): Promise<any> {
    this.hlsCtorPromise ??= import('hls.js')
      .then(mod => mod.default)
      .catch(() => null);
    return this.hlsCtorPromise;
  }

  private async loadHlsAudio(
    playlistUrl: string,
    loadId: number,
    fallbackUrl: string,
    resumeAt = 0,
    autoPlay = false
  ): Promise<void> {
    if (this.isStaleLoad(loadId)) return;

    this.destroyHls();
    this.audio.preload = 'auto';

    const ready = () => {
      if (this.isStaleLoad(loadId)) return;
      if (resumeAt > 0 && Number.isFinite(resumeAt)) {
        try { this.audio.currentTime = resumeAt; } catch { /* Not seekable yet: it starts from the beginning. */ }
      }
      this.patch({ loading: false });
      if (autoPlay) this.play();
    };

    if (this.audio.canPlayType('application/vnd.apple.mpegurl')) {
      this.audio.src = playlistUrl;
      this.audio.addEventListener('loadedmetadata', ready, { once: true });
      this.audio.load();
      return;
    }

    const HlsCtor = await this.getHlsCtor();
    if (!HlsCtor?.isSupported?.()) {
      this.loadDirectAudio(fallbackUrl);
      return;
    }

    const hls = new HlsCtor({
      maxBufferLength: 45,
      backBufferLength: 30,
      startPosition: resumeAt > 0 ? resumeAt : -1,
    });
    this.hls = hls;

    hls.on(HlsCtor.Events.MEDIA_ATTACHED, () => hls.loadSource(playlistUrl));
    hls.on(HlsCtor.Events.MANIFEST_PARSED, ready);
    hls.on(HlsCtor.Events.ERROR, (_event: any, data: any) => {
      if (!data?.fatal || this.isStaleLoad(loadId)) return;
      const current = this.audio.currentTime || resumeAt || 0;
      const wasPlaying = this.state.playing;
      this.destroyHls();
      this.loadDirectAudio(fallbackUrl);
      if (current > 0) {
        try { this.audio.currentTime = current; } catch { /* Not seekable yet: it starts from the beginning. */ }
      }
      if (wasPlaying) this.play();
    });

    hls.attachMedia(this.audio);
  }

  private pollHlsReady(
    track: MusicMetadataDto,
    pathId: number,
    loadId: number,
    fallbackUrl: string,
    attempt = 0
  ): void {
    if (this.hlsPollTimer) clearTimeout(this.hlsPollTimer);
    if (this.isStaleLoad(loadId) || attempt > 45) return;

    this.hlsPollTimer = setTimeout(async () => {
      this.hlsPollTimer = undefined;
      if (this.isStaleLoad(loadId) || this.state.currentTrack?.path !== track.path) return;

      try {
        const info = await firstValueFrom(this.musicService.getHlsStatus(pathId, track.path));
        if (this.isStaleLoad(loadId) || this.state.currentTrack?.path !== track.path) return;

        if (info.ready) {
          const current = this.state.currentTime || 0;
          const wasPlaying = this.state.playing;
          this.loadHlsAudio(this.musicService.getHlsPlaylistUrl(pathId, track.path), loadId, fallbackUrl, current, wasPlaying);
          return;
        }
        if (info.status === 'FAILED' || !info.eligible) return;
      } catch { /* The next attempt asks again. */ }

      this.pollHlsReady(track, pathId, loadId, fallbackUrl, attempt + 1);
    }, attempt < 3 ? 2500 : 5000);
  }

  private async loadYoutube(videoId: string, loadId: number) {
    await ensureYouTubeAPI();
    if (this.isStaleLoad(loadId)) return;
    this.ensureYtContainer();

    if (this.ytPlayer && this.ytReady) {
      this.ytPlayer.loadVideoById(videoId);
      if (!this.isStaleLoad(loadId)) this.patch({ loading: false });
    } else {
      // Destroy old broken player if exists
      if (this.ytPlayer) {
        try { this.ytPlayer.destroy(); } catch { /* Already destroyed. */ }
        this.ytPlayer = null;
        this.ytReady = false;
        // Re-create container since destroy removes the DOM element
        const old = document.getElementById(this.ytContainerId);
        if (old) old.remove();
        this.ensureYtContainer();
      }

      this.ytPlayer = new (window as any).YT.Player(this.ytContainerId, {
        height: '1', width: '1',
        videoId: videoId,
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, modestbranding: 1 },
        events: {
          onReady: () => {
            if (this.isStaleLoad(loadId)) return;
            this.ytReady = true;
            this.ytPlayer.setVolume(this.state.volume * 100);
            this.patch({ loading: false, duration: this.ytPlayer.getDuration() || 0 });
            if (this.ytPlayRequested) this.ytPlayer.playVideo();
          },
          onStateChange: (event: any) => this.onYtStateChange(event),
          onError: (event: any) => {
            if (this.isStaleLoad(loadId)) return;
            const codes: Record<number, string> = {
              2: 'ID de video invalido', 5: 'Error del reproductor HTML5',
              100: 'Video no encontrado', 101: 'Reproduccion restringida', 150: 'Reproduccion restringida'
            };
            this.patch({ playing: false, loading: false, error: codes[event.data] || 'Error de YouTube (' + event.data + ')' });
          }
        }
      });
    }

    this.startYtPolling();
  }

  private ensureYtContainer() {
    if (!document.getElementById(this.ytContainerId)) {
      const div = document.createElement('div');
      div.id = this.ytContainerId;
      div.style.position = 'absolute';
      div.style.left = '-9999px';
      div.style.width = '1px';
      div.style.height = '1px';
      document.body.appendChild(div);
    }
  }

  private onYtStateChange(event: any) {
    const YT = (window as any).YT?.PlayerState;
    if (!YT) return;
    switch (event.data) {
      case YT.PLAYING:
        this.patch({ playing: true, error: null, loading: false, duration: this.ytPlayer.getDuration() || 0 });
        break;
      case YT.PAUSED:
        this.patch({ playing: false });
        break;
      case YT.ENDED:
        this.patch({ playing: false, currentTime: 0 });
        if (this.onTrackEnded) this.onTrackEnded();
        break;
      case YT.BUFFERING:
        this.patch({ loading: true });
        break;
      case YT.CUED:
        this.patch({ loading: false });
        break;
    }
  }

  private startYtPolling() {
    this.stopYtPolling();
    this.ytInterval = setInterval(() => {
      if (this.ytPlayer && this.ytReady && this.activeSource === 'youtube') {
        const t = this.ytPlayer.getCurrentTime?.() || 0;
        const d = this.ytPlayer.getDuration?.() || 0;
        this.patch({ currentTime: t, duration: d });
        this.checkLoop();
      }
    }, 250);
  }

  private stopYtPolling() {
    if (this.ytInterval) { clearInterval(this.ytInterval); this.ytInterval = null; }
  }

  // ── Controls ──────────────────────────────────────────────────────────────

  play() {
    if (this.remote) { this.remote.play(); return; }
    if (this.prepared) {
      const { track, pathId, time } = this.prepared;
      void this.load(track, pathId).then(() => this.play());
      if (time > 0) this.state$.pipe(filter(state => state.currentTrack !== track || (state.duration > 0 && !state.loading)), take(1))
        .subscribe(state => { if (state.currentTrack === track) this.seek(time); });
      return;
    }
    if (this.activeSource === 'youtube') {
      // The first play request can arrive before the iframe emits onReady.
      this.ytPlayRequested = true;
      if (this.ytPlayer && this.ytReady) this.ytPlayer.playVideo();
      return;
    }
    const doPlay = () => {
      if (!this.audio.src) return;
      this.audio.play().catch(err => {
        this.patch({ playing: false, error: 'No se pudo reproducir: ' + (err.message || err) });
      });
    };

    if (this.audioCtx?.state === 'suspended') {
      this.audioCtx.resume().then(doPlay).catch(() => doPlay());
    } else {
      doPlay();
    }
  }

  pause() {
    if (this.remote) { this.remote.pause(); return; }
    this.ytPlayRequested = false;
    if (this.activeSource === 'youtube') {
      if (this.ytPlayer && this.ytReady) this.ytPlayer.pauseVideo();
    } else {
      this.settleMix();
      this.audio.pause();
    }
  }

  togglePlay() { this.state.playing ? this.pause() : this.play(); }

  resumeAudioContext(): Promise<void> {
    if (this.audioCtx?.state !== 'suspended') return Promise.resolve();
    return this.audioCtx.resume().catch(() => {});
  }

  seek(time: number) {
    if (!Number.isFinite(time)) return;
    if (this.remote) { this.remote.seek(time); return; }
    if (this.prepared) { this.prepared.time = Math.max(0, time); this.patch({ currentTime: this.prepared.time }); return; }
    if (this.activeSource === 'youtube') {
      if (this.ytPlayer && this.ytReady) this.ytPlayer.seekTo(time, true);
    } else {
      this.settleMix();
      const duration = this.state.duration;
      const target = duration > 0 ? Math.max(0, Math.min(time, duration)) : Math.max(0, time);
      try {
        this.patch({ loading: true, currentTime: target });
        this.audio.currentTime = target;
      } catch (err: any) {
        this.patch({ loading: false, error: 'No se pudo saltar en la pista: ' + (err?.message || err) });
      }
    }
  }

  setVolume(vol: number) {
    vol = Math.max(0, Math.min(1, vol));
    if (this.activeSource === 'youtube') {
      if (this.ytPlayer && this.ytReady) this.ytPlayer.setVolume(vol * 100);
    } else {
      this.audio.volume = vol;
      if (this.spare) this.spare.audio.volume = vol;
    }
    this.patch({ volume: vol });
  }

  cue() {
    this.seek(0);
    if (this.state.playing) this.pause();
  }

  getFrequencyData(): Uint8Array | null {
    if (!this.analyserNode) return null;
    this.analyserData ??= new Uint8Array(this.analyserNode.frequencyBinCount);
    this.analyserNode.getByteFrequencyData(this.analyserData as any);
    return this.analyserData;
  }

  getTimeDomainData(): Uint8Array | null {
    if (!this.analyserNode) return null;
    if (this.timeDomainData?.length !== this.analyserNode.fftSize) {
      this.timeDomainData = new Uint8Array(this.analyserNode.fftSize);
    }
    this.analyserNode.getByteTimeDomainData(this.timeDomainData as any);
    return this.timeDomainData;
  }

  setEqBand(index: number, dB: number) {
    const f = this.filterBands[index];
    if (f) f.gain.value = dB;
  }

  /** Modern equaliser: 5 or 12 gains and dB before the filters. Main player only. */
  setStudio(gains: readonly number[], preampDb: number): void {
    const pro = gains.length === PRO_FREQUENCIES.length;
    this.filterBands.forEach((_, i) => this.setEqBand(i, pro ? 0 : gains[i] ?? 0));
    this.studio?.setCurve(pro ? gains : [], preampDb);
  }

  setWinampEq(bands: number[], preamp: number, enabled: boolean): void {
    if (bands.length !== 10 || !bands.every(Number.isFinite) || !Number.isFinite(preamp)) return;
    const time = this.audioCtx?.currentTime ?? 0;
    this.winampBands.forEach((filter, i) =>
      filter.gain.setTargetAtTime(enabled ? Math.max(-12, Math.min(12, bands[i])) : 0, time, 0.02));
    this.winampPreamp?.gain.setTargetAtTime(enabled ? Math.pow(10, Math.max(-12, Math.min(12, preamp)) / 20) : 1, time, 0.02);
  }

  setBalance(value: number): void {
    if (!Number.isFinite(value)) return;
    this.balance = Math.max(-1, Math.min(1, value));
    this.setChannelMode(this.channelMode);
  }

  setEq(band: 'low' | 'mid' | 'high', dB: number) {
    const map: Record<string, number> = { low: 0, mid: 2, high: 4 };
    this.setEqBand(map[band], dB);
  }

  // ── Channel Mode ──────────────────────────────────────────────────────────
  // Gain matrix [gLL, gRL, gLR, gRR] — each row is an output channel (L, R)
  // splitter[0]=L, splitter[1]=R → merger[0]=L, merger[1]=R
  setChannelMode(mode: 'stereo' | 'mono' | 'left' | 'right' | 'swap') {
    this.channelMode = mode;
    const g = this.channelModeGains;
    if (!g.length) return;
    const t = this.audioCtx?.currentTime ?? 0;
    const matrices: Record<string, number[]> = {
      stereo: [1, 0, 0, 1],
      mono:   [0.5, 0.5, 0.5, 0.5],
      left:   [1, 0, 1, 0],
      right:  [0, 1, 0, 1],
      swap:   [0, 1, 1, 0],
    };
    const m = matrices[mode] ?? matrices['stereo'];
    m.forEach((v, i) => {
      const attenuation = i < 2 ? 1 - Math.max(0, this.balance) : 1 + Math.min(0, this.balance);
      g[i].gain.setTargetAtTime(v * attenuation, t, 0.02);
    });
  }

  // ── Normalización de volumen ──────────────────────────────────────────────
  // Compresor/leveler + ganancia de makeup: sube las canciones flojas y limita las
  // fuertes para que suenen a un nivel parecido. Transparente cuando está apagado.
  setNormalize(enabled: boolean) {
    this.normalizeEnabled = enabled;
    this.applyNormalize();
    if (enabled) this.startNormalizeMonitor();
    else this.stopNormalizeMonitor();
  }

  private startNormalizeMonitor() {
    if (this.normalizeFrame !== null || typeof requestAnimationFrame === 'undefined') return;
    const tick = () => {
      this.normalizeFrame = requestAnimationFrame(tick);
      this.updateNormalizeGain();
    };
    this.normalizeFrame = requestAnimationFrame(tick);
  }

  private stopNormalizeMonitor() {
    if (this.normalizeFrame !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.normalizeFrame);
    }
    this.normalizeFrame = null;
    this.normalizeRmsData = null;
  }

  private updateNormalizeGain() {
    if (!this.normalizeEnabled || !this.normalizeCompressor || !this.normalizeMakeup ||
        !this.analyserNode || !this.audioCtx || this.activeSource === 'youtube' || !this.state.playing) return;

    if (this.normalizeRmsData?.length !== this.analyserNode.fftSize) {
      this.normalizeRmsData = new Float32Array(this.analyserNode.fftSize);
    }
    this.analyserNode.getFloatTimeDomainData(this.normalizeRmsData);
    let sum = 0;
    for (const sample of this.normalizeRmsData) sum += sample * sample;
    const rms = Math.sqrt(sum / this.normalizeRmsData.length);
    if (!Number.isFinite(rms) || rms < 0.001) return;

    // Adapt slowly to the measured RMS so volume changes do not pump.
    const targetRms = 0.14;
    const targetGain = Math.max(0.55, Math.min(2.2, targetRms / rms));
    const currentGain = this.normalizeMakeup.gain.value || 1;
    const smoothedGain = currentGain + (targetGain - currentGain) * 0.08;
    this.normalizeMakeup.gain.setTargetAtTime(smoothedGain, this.audioCtx.currentTime, 0.08);
  }

  private applyNormalize() {
    const c = this.normalizeCompressor;
    const m = this.normalizeMakeup;
    const ctx = this.audioCtx;
    if (!c || !m || !ctx) return;
    const t = ctx.currentTime;
    if (this.normalizeEnabled) {
      c.threshold.setValueAtTime(-18, t);
      c.knee.setValueAtTime(18, t);
      c.ratio.setValueAtTime(4, t);
      c.attack.setValueAtTime(0.005, t);
      c.release.setValueAtTime(0.25, t);
      m.gain.setTargetAtTime(1, t, 0.05);
    } else {
      // Ratio 1 = sin compresión (transparente)
      c.threshold.setValueAtTime(0, t);
      c.knee.setValueAtTime(0, t);
      c.ratio.setValueAtTime(1, t);
      m.gain.setTargetAtTime(1, t, 0.05);
    }
  }

  // ── Automatic mix ─────────────────────────────────────────────────────────

  /** Whether the current song can overlap with another one. */
  get canMix(): boolean {
    return !!this.channel && this.activeSource === 'nas' && !this.hls && !this.loopActive && (this.audio.playbackRate === 1 || !!this.mixed);
  }

  /** Browsers only let the second channel sound by itself if it was touched while the person was pressing something. */
  readyMix(): void {
    if (this.spare || !this.audioCtx || !this.channel) return;
    const audio = this.createAudio();
    this.spare = new MixChannel(this.audioCtx, audio, this.audioCtx.createMediaElementSource(audio), this.filterBands[0]);
    audio.load();
  }

  /** Downloads the next song in the spare channel, placed at the second in which it will come in. */
  prepareMix(track: MusicMetadataDto, pathId: number, at: number): void {
    if (this.mixing) return;
    this.readyMix();
    if (!this.spare) return;
    const { audio } = this.spare;
    const ready = this.nextUp;
    this.nextUp = { track, pathId, at };
    if (ready?.track.path === track.path && ready.pathId === pathId) {
      if (audio.readyState && Math.abs(ready.at - at) > 0.01) audio.currentTime = at;
      return;
    }
    audio.preload = 'auto';
    audio.volume = this.audio.volume;
    audio.addEventListener('loadedmetadata', () => { if (this.nextUp) audio.currentTime = this.nextUp.at; }, { once: true });
    audio.src = this.musicService.getStreamUrl(pathId, track.path, track);
    audio.load();
  }

  /** Starts the mix with the prepared song. False when it is not ready: then the songs follow each other as always. */
  startMix(plan: MixPlan, onSwap: () => void): boolean {
    const spare = this.spare;
    const leaving = this.channel;
    const next = this.nextUp;
    if (!spare || !leaving || !next || !this.audioCtx || this.mixing || !this.canMix || !this.state.playing || spare.audio.readyState < 3) return false;
    spare.audio.volume = this.audio.volume;
    this.mixing = new MixRun(this.audioCtx, leaving, spare, plan, () => {
      ++this.loadNonce;
      this.channel = spare;
      this.spare = leaving;
      this.audio = spare.audio;
      this.nextUp = null;
      onSwap();
      this.patch({ currentTrack: next.track, pathId: next.pathId, currentTime: this.audio.currentTime, duration: this.audio.duration || 0,
        playing: !this.audio.paused, loading: false, error: null });
    }, completed => {
      if (completed) this.mixed = this.mixing;
      this.mixing = null;
      this.releaseSpare();
      this.mixing$.next(false);
    });
    this.mixing$.next(true);
    this.mixing.start();
    return true;
  }

  /** Leaves only the current song, for example before pausing or moving inside it. */
  private settleMix(): void {
    this.mixing?.stop();
    this.mixed?.stop();
    this.mixed = null;
  }

  private releaseSpare(): void {
    this.nextUp = null;
    if (!this.spare) return;
    const { audio } = this.spare;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    this.spare.reset();
  }

  /** Forgets the prepared song. */
  cancelMix(): void {
    this.settleMix();
    this.releaseSpare();
  }

  scheduleFadeOut(durationSec: number) {
    if (!this.masterGain || !this.audioCtx) return;
    const t = this.audioCtx.currentTime;
    this.masterGain.gain.cancelScheduledValues(t);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, t);
    this.masterGain.gain.linearRampToValueAtTime(0, t + Math.max(0.05, durationSec));
  }

  scheduleFadeIn(durationSec: number) {
    if (!this.masterGain || !this.audioCtx) return;
    const t = this.audioCtx.currentTime;
    this.masterGain.gain.cancelScheduledValues(t);
    this.masterGain.gain.setValueAtTime(0, t);
    this.masterGain.gain.linearRampToValueAtTime(1, t + Math.max(0.05, durationSec));
  }

  resetMasterGain() {
    if (!this.masterGain || !this.audioCtx) return;
    const t = this.audioCtx.currentTime;
    this.masterGain.gain.cancelScheduledValues(t);
    this.masterGain.gain.setValueAtTime(1, t);
  }

  setPlaybackRate(rate: number) {
    rate = Math.max(0.1, Math.min(4, rate));
    if (this.activeSource === 'youtube') {
      if (this.ytPlayer && this.ytReady) {
        // YouTube supports fixed rates: 0.25, 0.5, 1, 1.5, 2
        // We find the closest supported one
        const supported = this.ytPlayer.getAvailablePlaybackRates?.() || [0.25, 0.5, 1, 1.5, 2];
        const closest = supported.reduce((prev: number, curr: number) => 
          Math.abs(curr - rate) < Math.abs(prev - rate) ? curr : prev
        );
        this.ytPlayer.setPlaybackRate(closest);
        this.patch({ playbackRate: closest });
      }
    } else {
      this.settleMix();
      this.audio.playbackRate = rate;
      this.patch({ playbackRate: rate });
    }
  }

  // ── Advanced FX ───────────────────────────────────────────────────────────

  setComboFilter(value: number) {
    // value: -100 (LowPass max) to 0 (flat) to +100 (HighPass max)
    if (!this.comboFilter) return;

    if (Math.abs(value) < 1) {
      this.comboFilter.type = 'allpass';
    } else if (value < 0) {
      // LOW PASS: decrease freq as value goes to -100
      this.comboFilter.type = 'lowpass';
      // Map -1 to -100 into 20000 to 200
      const freq = 20000 * Math.pow(10, (value / 50)); 
      this.comboFilter.frequency.setTargetAtTime(Math.max(200, freq), this.audioCtx!.currentTime, 0.05);
    } else {
      // HIGH PASS: increase freq as value goes to +100
      this.comboFilter.type = 'highpass';
      // Map 1 to 100 into 20 to 5000
      const freq = 20 * Math.pow(10, (value / 40));
      this.comboFilter.frequency.setTargetAtTime(Math.min(10000, freq), this.audioCtx!.currentTime, 0.05);
    }
  }

  setDelayFX(level: number, feedback: number, time: number) {
    // level: 0 to 1, feedback: 0 to 0.9, time: 0.1 to 2.0
    if (!this.wetGain || !this.dryGain || !this.delayNode || !this.delayGain) return;
    this.wetGain.gain.setTargetAtTime(level, this.audioCtx!.currentTime, 0.05);
    this.dryGain.gain.setTargetAtTime(1 - (level * 0.5), this.audioCtx!.currentTime, 0.05);
    this.delayGain.gain.value = Math.min(0.9, feedback);
    this.delayNode.delayTime.setTargetAtTime(Math.max(0.01, time), this.audioCtx!.currentTime, 0.1);
  }

  // ── Looping ───────────────────────────────────────────────────────────────

  setLoop(start: number, end: number, active: boolean) {
    if (this.remote) return;
    this.loopStart = start;
    this.loopEnd = end;
    this.loopActive = active;
    this.patch({ loopActive: active, loopStart: start, loopEnd: end });
    
    // If we are currently outside the loop, seek to start
    if (active && (this.state.currentTime < start || this.state.currentTime > end)) {
      this.seek(start);
    }
  }

  disableLoop() {
    this.loopActive = false;
    this.patch({ loopActive: false });
  }

  /** Exact jump back, without waiting for the browser to announce the position. For whoever needs it on the beat. */
  followLoop(): void {
    if (!this.loopActive || this.audio.paused || this.audio.seeking) return;
    const late = this.audio.currentTime - this.loopEnd;
    if (late >= 0) this.seek(this.loopStart + (late < this.loopEnd - this.loopStart ? late : 0));
  }

  private checkLoop() {
    if (!this.loopActive) return;
    const t = this.state.currentTime;
    if (t >= this.loopEnd) {
      this.seek(this.loopStart);
    }
  }

  private stopAll() {
    this.cancelMix();
    this.ytPlayRequested = false;
    if (this.hlsPollTimer) {
      clearTimeout(this.hlsPollTimer);
      this.hlsPollTimer = undefined;
    }
    this.destroyHls();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.stopYtPolling();
    if (this.ytPlayer && this.ytReady) {
      try { this.ytPlayer.stopVideo(); } catch { /* The player is not ready, so nothing sounds. */ }
    }
  }

  private destroyHls(): void {
    if (!this.hls) return;
    try { this.hls.destroy(); } catch { /* Already destroyed. */ }
    this.hls = null;
  }
}

// ── MusicService ──────────────────────────────────────────────────────────────

@Injectable({ providedIn: 'root' })
export class MusicService {

  get BASE(): string {
    return this.apiBase.backendUrl;
  }

  private get api(): string {
    return `${this.BASE}/api/music`;
  }

  // Library main player
  public mainPlayer: DeckPlayer;
  // Deck players (two simultaneous, NAS + YouTube)
  public deckAPlayer: DeckPlayer;
  public deckBPlayer: DeckPlayer;

  // Library queue
  private readonly queueSubj = new BehaviorSubject<{ tracks: MusicMetadataDto[]; pathId: number; index: number }>({
    tracks: [], pathId: 0, index: -1
  });
  public queue$ = this.queueSubj.asObservable();
  get queueSnapshot(): { tracks: MusicMetadataDto[]; pathId: number; index: number } {
    return this.queueSubj.value;
  }

  // Shuffle & Repeat
  private _shuffle = false;
  private _repeat: 'none' | 'one' | 'all' = 'none';
  private _ytMusicAutomix = true;
  private shuffleOrder: number[] = [];
  private readonly shuffleSubj  = new BehaviorSubject<boolean>(false);
  private readonly repeatSubj   = new BehaviorSubject<'none' | 'one' | 'all'>('none');
  private readonly ytMusicAutomixSubj = new BehaviorSubject<boolean>(true);
  public shuffle$ = this.shuffleSubj.asObservable();
  public repeat$  = this.repeatSubj.asObservable();
  public ytMusicAutomix$ = this.ytMusicAutomixSubj.asObservable();
  get shuffle() { return this._shuffle; }
  get repeat()  { return this._repeat; }
  get ytMusicAutomix() { return this._ytMusicAutomix; }

  nowPlayingPanelOpen = false;
  readonly playerOpenRequested$ = new Subject<void>();
  globalPlayerHidden = false;
  private mediaMetadataKey = '';
  private mediaArtworkImage: HTMLImageElement | null = null;

  coverOverrideMap = new Map<string, string>();
  private readonly trackCoverBust = new Map<string, number>();
  private readonly artistImageCache = new Map<string, string | null>();
  /** Emite el trackPath cada vez que se guarda una portada nueva (iTunes o manual) */
  readonly coverReady$ = new Subject<string>();
  /** Id of a playlist entry that has just been deleted. */
  readonly playlistTrackRemoved$ = new Subject<number>();
  /** Términos ya buscados esta sesión (evita duplicados en memoria) */
  private readonly itunesFetchedTerms = new Set<string>();
  /** Paths de canciones que iTunes confirmó que no tiene (persistido en localStorage) */
  private readonly itunesNotFoundPaths = new Set<string>();
  private readonly folderCoverBust = new Map<string, number>();
  private static readonly COVER_CACHE_KEY = 'ev_covers_v2';
  private static readonly COVER_NOT_FOUND_KEY = 'ev_covers_nf_v1';
  private static readonly ARTIST_IMAGE_CACHE_KEY = 'ev_artist_images_v2';

  crossfadeDuration = 0;
  /** Says whether the current song will be mixed with the next one; then nothing else fades or preloads. */
  mixes: (() => boolean) | null = null;
  /** Songs that have to be found to the hundredth of a second, because they are going to be mixed. */
  exact: (track: MusicMetadataDto) => boolean = () => false;
  /** Set while listening in a room. */
  remote: PlaybackRemote | null = null;
  /** Lets the sleep timer stop at the end of a song: return true to stay on it. */
  interceptTrackEnd: (() => boolean) | null = null;
  backBehavior: 'rewind-then-prev' | 'always-prev' = 'rewind-then-prev';
  private crossfadeTriggeredForPath: string | null = null;

  private preloadAudio: HTMLAudioElement | null = null;
  private preloadedPath: string | null = null;
  private preloadTriggeredForPath: string | null = null;
  private preloadTimer?: ReturnType<typeof setTimeout>;
  private nativeAudioListenerReady = false;
  private nativeAudioLastSync = 0;
  private nativeAudioLastKey = '';
  private readonly browseCache = new Map<string, { result: PagedMusicResult; timestamp: number }>();
  private readonly browseCacheTtlMs = 15_000;
  private ytMusicMixLoadingFor: string | null = null;
  private readonly ytMusicMixLoadedSeeds = new Set<string>();

  constructor(private readonly http: HttpClient, private readonly auth: AuthService, private readonly apiBase: ApiBaseService) {
    this.mainPlayer  = new DeckPlayer(this, 'main');
    this.deckAPlayer = new DeckPlayer(this, 'deckA');
    this.deckBPlayer = new DeckPlayer(this, 'deckB');

    // Keep lookup misses for explicit searches, but do not restore legacy online artwork.
    try {
      const nf = JSON.parse(localStorage.getItem(MusicService.COVER_NOT_FOUND_KEY) || '[]');
      (nf as string[]).forEach(p => this.itunesNotFoundPaths.add(p));
    } catch {}
    try {
      const artistImages = JSON.parse(localStorage.getItem(MusicService.ARTIST_IMAGE_CACHE_KEY) || '{}');
      Object.entries(artistImages).forEach(([artist, url]) => {
        // Only restore successful lookups — null entries are retried on next load
        if (typeof url === 'string' && url) this.artistImageCache.set(artist, url);
      });
    } catch {}

    // Auto-advance queue when main player track ends naturally
    this.mainPlayer.onTrackEnded = () => {
      // Capture the finished track BEFORE advancing to the next one
      const finishedTrack = this.mainPlayer.state.currentTrack;
      const finishedPathId = this.mainPlayer.state.pathId;
      this.recordHistory(finishedTrack, finishedPathId);
      if (this.interceptTrackEnd?.()) {
        this.mainPlayer.resetMasterGain(); // A crossfade may have left it silent.
        this.remote?.pauseHere();
        return;
      }
      if (this.remote) return; // The room decides when the next one starts.
      this.playNextMain();
    };

    this.loadPersistedState();
    this.setupMediaSession();
    this.setupNativeAudioSession();
    this.setupNowPlayingNotifications();
    this.setupPreloading();
  }

  setNormalize(enabled: boolean): void {
    this.mainPlayer.setNormalize(enabled);
    this.deckAPlayer.setNormalize(enabled);
    this.deckBPlayer.setNormalize(enabled);
  }

  private setupMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const actions: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => {
        this.mainPlayer.resumeAudioContext().then(() => this.mainPlayer.play());
      }],
      ['pause', () => this.mainPlayer.pause()],
      ['nexttrack', () => {
        this.mainPlayer.resumeAudioContext().then(() => this.playNextMain());
      }],
      ['previoustrack', () => {
        this.mainPlayer.resumeAudioContext().then(() => this.playPrevMain());
      }],
      ['seekto', details => {
        if (details.seekTime != null && Number.isFinite(details.seekTime)) this.mainPlayer.seek(details.seekTime);
      }],
      ['seekbackward', details => this.mainPlayer.seek(Math.max(0,
        this.mainPlayer.state.currentTime - (details.seekOffset ?? 10)))],
      ['seekforward', details => this.mainPlayer.seek(Math.min(this.mainPlayer.state.duration || Infinity,
        this.mainPlayer.state.currentTime + (details.seekOffset ?? 10)))]
    ];
    actions.forEach(([action, handler]) => {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* Optional browser action. */ }
    });

    this.mainPlayer.state$.subscribe(state => {
      navigator.mediaSession.playbackState = !state.currentTrack ? 'none' : state.playing ? 'playing' : 'paused';
      this.refreshMediaSessionMetadata();
      try {
        if (state.currentTrack && Number.isFinite(state.duration) && state.duration > 0) {
          navigator.mediaSession.setPositionState?.({ duration: state.duration,
            position: Math.max(0, Math.min(state.duration, state.currentTime || 0)),
            playbackRate: Number.isFinite(state.playbackRate) && state.playbackRate > 0 ? state.playbackRate : 1 });
        } else navigator.mediaSession.setPositionState?.();
      } catch { /* Some backends do not expose a finite timeline. */ }
    });
    this.coverReady$.subscribe(path => {
      if (this.mainPlayer.state.currentTrack?.path === path) this.refreshMediaSessionMetadata();
    });
  }

  refreshMediaSessionMetadata(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const state = this.mainPlayer.state;
    const track = state.currentTrack;
    const logo = new URL('icons/icon-512x512.png', document.baseURI).href;
    const cover = track ? this.getAbsoluteCoverUrl(state.pathId ?? 0, track) : '';
    const key = JSON.stringify([state.pathId, track?.source, track?.path, track?.title, track?.name,
      track?.artist, track?.album, cover]);
    if (key === this.mediaMetadataKey) return;
    this.mediaMetadataKey = key;
    if (this.mediaArtworkImage) this.mediaArtworkImage.onerror = null;
    this.mediaArtworkImage = null;
    if (!track) { navigator.mediaSession.metadata = null; return; }
    const metadata: MediaMetadataInit = { title: track.title || track.name || 'Everload',
      artist: track.artist || '', album: track.album || '',
      artwork: [{ src: cover || logo, sizes: '512x512', ...(cover ? {} : { type: 'image/png' }) }] };
    navigator.mediaSession.metadata = new MediaMetadata(metadata);
    if (cover) {
      const image = new Image();
      this.mediaArtworkImage = image;
      image.onerror = () => {
        if (this.mediaMetadataKey !== key) return;
        navigator.mediaSession.metadata = new MediaMetadata({ ...metadata,
          artwork: [{ src: logo, sizes: '512x512', type: 'image/png' }] });
      };
      image.src = cover;
    }
  }

  private setupNativeAudioSession(): void {
    const plugin = this.getNativeAudioPlugin();
    if (!plugin || this.nativeAudioListenerReady) return;

    this.nativeAudioListenerReady = true;
    plugin.requestNotificationPermission?.().catch?.(() => {});
    plugin.addListener?.('mediaAction', (event: { action?: string }) => {
      const action = event?.action || '';
      if (action === 'play') {
        this.mainPlayer.resumeAudioContext().then(() => this.mainPlayer.play());
      } else if (action === 'pause') {
        this.mainPlayer.pause();
      } else if (action === 'next') {
        this.mainPlayer.resumeAudioContext().then(() => this.playNextMain());
      } else if (action === 'previous') {
        this.mainPlayer.resumeAudioContext().then(() => this.playPrevMain());
      } else if (action.startsWith('seek:')) {
        const ms = Number(action.slice(5));
        if (Number.isFinite(ms)) this.mainPlayer.seek(ms / 1000);
      }
    });

    this.mainPlayer.state$.subscribe(state => this.syncNativeAudioSession(state));
  }

  private syncNativeAudioSession(state: PlayerState): void {
    const plugin = this.getNativeAudioPlugin();
    if (!plugin) return;

    if (!state.currentTrack) {
      plugin.stop?.().catch?.(() => {});
      return;
    }

    const track = state.currentTrack;
    const now = Date.now();
    const syncKey = [
      state.playing ? '1' : '0',
      track.path,
      track.title || track.name,
      track.artist || '',
      track.album || '',
      this.getAbsoluteCoverUrl(state.pathId ?? 0, track),
      Math.floor(state.currentTime),
      Math.floor(state.duration || 0)
    ].join('|');

    if (syncKey === this.nativeAudioLastKey) return;
    if (now - this.nativeAudioLastSync < 1000 && syncKey.split('|').slice(0, 5).join('|') === this.nativeAudioLastKey.split('|').slice(0, 5).join('|')) {
      return;
    }

    this.nativeAudioLastKey = syncKey;
    this.nativeAudioLastSync = now;
    plugin.update?.({
      title: track.title || track.name || 'EverLoad',
      artist: track.artist || '',
      album: track.album || '',
      artworkUrl: this.getAbsoluteCoverUrl(state.pathId ?? 0, track),
      playing: state.playing,
      duration: Number.isFinite(state.duration) ? state.duration : 0,
      position: Number.isFinite(state.currentTime) ? state.currentTime : 0,
    }).catch?.(() => {});
  }

  private getNativeAudioPlugin(): any {
    const capacitor = typeof window !== 'undefined' ? (window as any).Capacitor : null;
    return capacitor?.Plugins?.EverLoadAudio || null;
  }

  private setupNowPlayingNotifications(): void {
    if (typeof window === 'undefined' || !('Notification' in window)) return;

    let lastNotifiedKey: string | null = null;
    let activeNotification: Notification | null = null;

    this.mainPlayer.state$.subscribe(state => {
      if (!state.playing || !state.currentTrack) {
        activeNotification?.close();
        activeNotification = null;
        if (!state.currentTrack) lastNotifiedKey = null;
        return;
      }
      const key = JSON.stringify([state.pathId, state.currentTrack.source, state.currentTrack.path]);
      if (key === lastNotifiedKey) return;

      lastNotifiedKey = key;
      this.showNowPlayingNotification(state.currentTrack, state.pathId ?? 0, (n) => {
        activeNotification?.close();
        activeNotification = n;
      }, () => this.mainPlayer.state.playing && lastNotifiedKey === key);
    });
  }

  private showNowPlayingNotification(
    track: MusicMetadataDto,
    pathId: number,
    onCreated: (n: Notification) => void,
    isCurrent: () => boolean = () => true
  ): void {
    const doShow = () => {
      if (Notification.permission !== 'granted' || !isCurrent()) return;
      try {
        const n = new Notification(track.title || track.name || 'Everload', {
          body: ['Everload', [track.artist, track.album].filter(Boolean).join(' \u00b7 ')].filter(Boolean).join('\n'),
          icon: new URL('icons/icon-192x192.png', document.baseURI).href,
          badge: new URL('icons/icon-96x96.png', document.baseURI).href,
          image: this.getAbsoluteCoverUrl(pathId, track) || undefined,
          silent: true,
          tag: 'everload-now-playing'
        } as NotificationOptions);
        const timer = setTimeout(() => n.close(), 7000);
        n.onclose = () => clearTimeout(timer);
        n.onclick = event => {
          event.preventDefault();
          window.focus();
          this.playerOpenRequested$.next();
          n.close();
        };
        onCreated(n);
      } catch { /* A denied or unsupported notification must not interrupt audio. */ }
    };

    if (Notification.permission === 'granted') {
      doShow();
    } else if (Notification.permission === 'default') {
      Notification.requestPermission().then(perm => { if (perm === 'granted') doShow(); }).catch(() => {});
    }
  }

  private getAbsoluteCoverUrl(pathId: number, track: MusicMetadataDto): string {
    const override = this.coverOverrideMap.get(track.path);
    if (override) return override; // iTunes URLs are already absolute

    if (track.source === 'youtube') {
      return `https://img.youtube.com/vi/${track.path}/hqdefault.jpg`;
    }

    if (track.source === 'ytmusic') {
      return track.thumbnailUrl || override || '';
    }

    if (!track.hasCover) return '';

    const relative = this.getCoverUrl(pathId, track.path, track.source, 500);
    if (relative.startsWith('http')) return relative;
    return window.location.origin + relative;
  }

  private loadPersistedState() {
    try {
      const savedQueue = localStorage.getItem('ev_queue');
      const savedRepeat = localStorage.getItem('ev_repeat');
      const savedShuffle = localStorage.getItem('ev_shuffle');
      const savedYtMusicAutomix = localStorage.getItem('ev_ytmusic_automix');
      if (savedQueue) {
        const q = JSON.parse(savedQueue);
        if (q?.tracks?.length > 0) {
          this.queueSubj.next(q);
        }
      }
      if (savedRepeat === 'one' || savedRepeat === 'all') {
        this._repeat = savedRepeat;
        this.repeatSubj.next(savedRepeat);
      }
      if (savedShuffle) {
        this._shuffle = savedShuffle === 'true';
        this.shuffleSubj.next(this._shuffle);
        if (this._shuffle) this.buildShuffleOrder();
      }
      if (savedYtMusicAutomix != null) {
        this._ytMusicAutomix = savedYtMusicAutomix !== 'false';
        this.ytMusicAutomixSubj.next(this._ytMusicAutomix);
      }
    } catch (e) {
      console.warn('Could not load player state from localStorage', e);
    }
  }

  private persistState() {
    try {
      if (!this.remote) localStorage.setItem('ev_queue', JSON.stringify(this.queueSubj.value));
      localStorage.setItem('ev_repeat', this._repeat);
      localStorage.setItem('ev_shuffle', String(this._shuffle));
      localStorage.setItem('ev_ytmusic_automix', String(this._ytMusicAutomix));
    } catch { /* Storage may be full or blocked; playback goes on. */ }
  }

  toggleShuffle() {
    this._shuffle = !this._shuffle;
    if (this._shuffle) this.buildShuffleOrder();
    this.shuffleSubj.next(this._shuffle);
    this.persistState();
  }

  toggleRepeat() {
    const modes: ('none' | 'one' | 'all')[] = ['none', 'one', 'all'];
    this._repeat = modes[(modes.indexOf(this._repeat) + 1) % modes.length];
    this.repeatSubj.next(this._repeat);
    this.persistState();
  }

  toggleYtMusicAutomix() {
    this._ytMusicAutomix = !this._ytMusicAutomix;
    this.ytMusicAutomixSubj.next(this._ytMusicAutomix);
    this.persistState();
    if (this._ytMusicAutomix) this.ensureYtMusicAutomix();
  }

  private buildShuffleOrder() {
    const q = this.queueSubj.value;
    const rest = q.tracks.map((_, i) => i).filter(i => i !== q.index);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    this.shuffleOrder = [q.index, ...rest];
  }

  // ── API calls ─────────────────────────────────────────────────────────────

  getRandomTracks(count = 3): Observable<MusicMetadataDto[]> {
    return this.http.get<MusicMetadataDto[]>(`${this.api}/random?count=${count}`);
  }

  browse(pathId: number, subPath?: string, page = 0, size = 50): Observable<PagedMusicResult> {
    let url = `${this.api}/metadata?pathId=${pathId}&page=${page}&size=${size}`;
    if (subPath) url += `&subPath=${encodeURIComponent(subPath)}`;
    const key = `${pathId}|${subPath || ''}|${page}|${size}`;
    const cached = this.browseCache.get(key);
    if (cached && Date.now() - cached.timestamp <= this.browseCacheTtlMs) {
      return of(cached.result);
    }
    return this.http.get<PagedMusicResult>(url).pipe(
      tap(result => {
        if (this.browseCache.size > 250) this.browseCache.clear();
        this.browseCache.set(key, { result, timestamp: Date.now() });
      })
    );
  }

  invalidateBrowseCache(pathId?: number, subPath?: string): void {
    if (pathId == null) {
      this.browseCache.clear();
      return;
    }

    const prefix = `${pathId}|${subPath || ''}`;
    Array.from(this.browseCache.keys())
      .filter(key => key.startsWith(prefix))
      .forEach(key => this.browseCache.delete(key));
  }

  static readonly QUALITY_OPTIONS = [
    { value: 'low',      label: '96kbps  — Ahorro datos',   kbps: 96  },
    { value: 'normal',   label: '128kbps — Normal',         kbps: 128 },
    { value: 'high',     label: '192kbps — Alta calidad',   kbps: 192 },
    { value: 'original', label: 'Original (sin cambios)',   kbps: 0   },
  ];

  getStreamQuality(): string {
    return localStorage.getItem('streamQuality') || 'original';
  }

  setStreamQuality(q: string) {
    localStorage.setItem('streamQuality', q);
  }

  getStreamUrl(pathId: number, trackPath: string, track?: MusicMetadataDto): string {
    const token = this.auth.getToken();
    const quality = track && this.exact(track) ? 'exact' : this.getEffectiveStreamQuality(trackPath, track);
    return `${this.api}/stream?pathId=${pathId}&subPath=${encodeURIComponent(trackPath)}&token=${token}&quality=${quality}`;
  }

  private getEffectiveStreamQuality(trackPath: string, track?: MusicMetadataDto): string {
    const preferred = this.getStreamQuality();
    if (preferred !== 'original') return preferred;

    const ext = this.getTrackExtension(trackPath, track);
    if (['wma', 'alac', 'aiff', 'aif', 'mp2', 'mid', 'midi'].includes(ext)) {
      return 'normal';
    }
    return preferred;
  }

  private getTrackExtension(trackPath: string, track?: MusicMetadataDto): string {
    const format = (track?.format || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (format) return format;
    const cleanPath = (trackPath || '').split(/[?#]/, 1)[0];
    const dot = cleanPath.lastIndexOf('.');
    return dot >= 0 ? cleanPath.substring(dot + 1).toLowerCase() : '';
  }

  shouldUseHls(track: MusicMetadataDto): boolean {
    if (!track || track.source === 'youtube' || track.source === 'ytmusic' || track.source === 'local') return false;
    return (track.duration || 0) >= 1200 || (track.size || 0) >= 80 * 1024 * 1024;
  }

  prepareHls(pathId: number, trackPath: string): Observable<HlsPrepareResult> {
    const params = new URLSearchParams({ pathId: String(pathId), subPath: trackPath });
    return this.http.post<HlsPrepareResult>(`${this.api}/hls/prepare?${params}`, {});
  }

  getHlsStatus(pathId: number, trackPath: string): Observable<HlsPrepareResult> {
    const params = new URLSearchParams({ pathId: String(pathId), subPath: trackPath });
    return this.http.get<HlsPrepareResult>(`${this.api}/hls/status?${params}`);
  }

  getHlsPlaylistUrl(pathId: number, trackPath: string): string {
    const token = this.auth.getToken();
    const params = new URLSearchParams({ pathId: String(pathId), subPath: trackPath, token: token || '' });
    return `${this.api}/hls/playlist?${params}`;
  }

  /** [width] is about how wide it will be seen; the server sends it at that size. */
  getCoverUrl(pathId: number, trackPath: string, source?: string, width = 320): string {
    const token = this.auth.getToken();
    if (source === 'youtube') {
      return `https://img.youtube.com/vi/${trackPath}/hqdefault.jpg`;
    }
    if (source === 'ytmusic') {
      return this.coverOverrideMap.get(trackPath) || `https://img.youtube.com/vi/${trackPath}/hqdefault.jpg`;
    }
    const bust = this.trackCoverBust.get(`${pathId}:${trackPath}`);
    const bustParam = bust ? `&v=${bust}` : '';
    return `${this.api}/cover?pathId=${pathId}&subPath=${encodeURIComponent(trackPath)}&token=${token}${bustParam}&w=${width}`;
  }

  invalidateTrackCover(pathId: number, trackPath: string): void {
    this.trackCoverBust.set(`${pathId}:${trackPath}`, Date.now());
  }

  getFolderCoverUrl(pathId: number, folderPath: string): string {
    const token = this.auth.getToken();
    const key = `${pathId}:${folderPath}`;
    const bust = this.folderCoverBust.get(key);
    const bustParam = bust ? `&v=${bust}` : '';
    return `${this.api}/folder-cover?pathId=${pathId}&subPath=${encodeURIComponent(folderPath)}&token=${token}${bustParam}&w=320`;
  }

  invalidateFolderCover(pathId: number, folderPath: string): void {
    this.folderCoverBust.set(`${pathId}:${folderPath}`, Date.now());
  }

  // ── Cover fetching logic (universal) ──────────────────────────────────────

  getCoverUrlWithCache(pathId: number, trackPath: string, source?: string, width = 320): string {
    if (this.coverOverrideMap.has(trackPath)) return this.coverOverrideMap.get(trackPath)!;
    return this.getCoverUrl(pathId, trackPath, source, width);
  }

  getPlaybackCoverUrl(track: MusicMetadataDto | null | undefined, pathId: number | null | undefined, width = 800): string {
    if (!track?.path) return '';
    if (track.source === 'youtube' || track.source === 'ytmusic' || track.source === 'local') {
      return track.thumbnailUrl || this.coverOverrideMap.get(track.path)
        || (track.source === 'youtube' ? this.getCoverUrl(0, track.path, 'youtube') : '');
    }
    const id = track.nasPathId ?? pathId;
    // Probe existing embedded/folder artwork even when cached metadata says it is missing.
    return id != null && id > 0 ? this.getCoverUrlWithCache(id, track.path, track.source, width) : '';
  }

  hasCoverToShow(track: MusicMetadataDto): boolean {
    return track.hasCover || this.coverOverrideMap.has(track.path);
  }

  fetchCoverIfNeeded(track: MusicMetadataDto, allowOnline = false): void {
    // Browsing and playback use existing artwork only; online searches require an explicit action.
    if (!allowOnline) return;
    if (!track || track.hasCover || this.coverOverrideMap.has(track.path)) return;
    // Saltar canciones que iTunes ya confirmó que no tiene
    if (this.itunesNotFoundPaths.has(track.path)) return;

    let artist = (track.artist || '').trim();
    const title  = (track.title  || track.name || '').trim();
    const album  = (track.album  || '').trim();
    if (!title && !artist) return;

    if (!artist && title.includes(' - ')) {
      artist = title.substring(0, title.indexOf(' - ')).trim();
    }

    // Evitar peticiones duplicadas dentro de la misma sesión
    const dedupeKey = `${artist}|${title}`;
    if (this.itunesFetchedTerms.has(dedupeKey)) return;
    this.itunesFetchedTerms.add(dedupeKey);

    const itunesSearch = (term: string, entity: string): Promise<string | null> =>
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=${entity}&limit=3`)
        .then(r => {
          // Si iTunes nos rate-limita, lanzar error especial para no marcar como "no encontrada"
          if (r.status === 429) throw new Error('rate_limited');
          return r.json();
        })
        .then(d => {
          const r = d.results?.[0];
          if (!r) return null;
          const art = r.artworkUrl100 || r.artworkUrl60 || r.artworkUrl30;
          return art ? art.replace(/\d+x\d+bb/, '600x600bb') : null;
        });

    const save = (url: string) => {
      this.coverOverrideMap.set(track.path, url);
      this.coverReady$.next(track.path);
      try {
        const cache = JSON.parse(localStorage.getItem(MusicService.COVER_CACHE_KEY) || '{}');
        cache[track.path] = url;
        localStorage.setItem(MusicService.COVER_CACHE_KEY, JSON.stringify(cache));
      } catch {}
    };

    const saveNotFound = () => {
      this.itunesNotFoundPaths.add(track.path);
      try {
        const nf = JSON.parse(localStorage.getItem(MusicService.COVER_NOT_FOUND_KEY) || '[]') as string[];
        if (!nf.includes(track.path)) {
          nf.push(track.path);
          localStorage.setItem(MusicService.COVER_NOT_FOUND_KEY, JSON.stringify(nf));
        }
      } catch {}
    };

    const tryMusicBrainz = (): Promise<void> => {
      if (!album) { saveNotFound(); return Promise.resolve(); }
      const params = new URLSearchParams({ album });
      if (artist) params.set('artist', artist);
      return fetch(`${this.api}/album-cover?${params}`)
        .then(r => r.json())
        .then((d: any) => {
          if (d?.found && d?.imageUrl) {
            save(d.imageUrl.startsWith('http') ? d.imageUrl : `${this.BASE}${d.imageUrl}`);
          } else {
            saveNotFound();
          }
        })
        .catch(() => saveNotFound());
    };

    // Cascada: artista+título → artista+álbum → solo título → solo artista → MusicBrainz
    const cleanTitle = title.replace(/\b(session|live|set|mix|festival|dj\s*set|\d{4})\b/gi, '').trim();
    const term1 = artist && cleanTitle ? `${artist} ${cleanTitle}` : (cleanTitle || artist);
    itunesSearch(term1, 'song')
      .then(url => {
        if (url) { save(url); return; }
        const fallbacks: Promise<string | null>[] = [];
        if (album) fallbacks.push(itunesSearch(artist ? `${artist} ${album}` : album, 'album'));
        if (artist && cleanTitle && cleanTitle !== term1) fallbacks.push(itunesSearch(cleanTitle, 'song'));
        if (artist) fallbacks.push(itunesSearch(artist, 'album'));
        return fallbacks
          .reduce(
            (chain, next) => chain.then(u => u ?? next),
            Promise.resolve<string | null>(null)
          )
          .then(u => {
            if (u) save(u);
            else tryMusicBrainz(); // cascada iTunes agotada → intentar MusicBrainz
          });
      })
      .catch(err => {
        // Rate limit: quitar de itunesFetchedTerms para que se reintente más adelante
        if (err?.message === 'rate_limited') {
          this.itunesFetchedTerms.delete(dedupeKey);
        }
        // Cualquier otro error de red: silencioso, se reintentará la próxima sesión
      });
  }

  // ── AcoustID fingerprinting ───────────────────────────────────────────────

  fingerprintTrack(pathId: number, subPath: string): Observable<any> {
    const params = new URLSearchParams({ pathId: String(pathId), subPath });
    return this.http.post<any>(`${this.BASE}/api/music/fingerprint?${params}`, {});
  }

  // ── YouTube metadata lookup ───────────────────────────────────────────────

  fetchYoutubeMetadata(query: string): Observable<{ found: boolean; title?: string; artist?: string; album?: string; videoId?: string; channelName?: string; rawTitle?: string }> {
    return this.http.get<any>(`${this.api}/youtube-metadata?query=${encodeURIComponent(query)}`);
  }

  fillYoutubeMetadataBulk(pathId: number, subPath = '', limit = 50, onlyMissing = true): Observable<any> {
    const params = new URLSearchParams({
      pathId: String(pathId),
      subPath,
      limit: String(limit),
      onlyMissing: String(onlyMissing)
    });
    return this.http.post<any>(`${this.api}/youtube-metadata/bulk?${params}`, {});
  }

  // ── NAS yt-dlp async jobs ─────────────────────────────────────────────────

  search(pathId: number, subPath: string | undefined, query: string, limit = 200): Observable<MusicMetadataDto[]> {
    let url = `${this.api}/search?pathId=${pathId}&query=${encodeURIComponent(query)}&limit=${limit}`;
    if (subPath) url += `&subPath=${encodeURIComponent(subPath)}`;
    return this.http.get<MusicMetadataDto[]>(url);
  }

  getLibraryOverview(pathId: number, limit = 5000): Observable<LibraryOverviewDto> {
    return this.http.get<LibraryOverviewDto>(`${this.api}/library-overview?pathId=${pathId}&limit=${limit}`);
  }

  getFullLibraryOverview(pathId: number): Observable<LibraryOverviewDto> {
    type Page = LibraryOverviewDto & { hasMore: boolean; page: number };
    const fetchPage = (page: number) => this.http.get<Page>(
      `${this.api}/library-tracks?pathId=${pathId}&page=${page}&size=1000`
    );
    return fetchPage(0).pipe(
      expand(page => page.hasMore ? fetchPage(page.page + 1) : EMPTY, 1),
      reduce((result, page) => {
        return { tracks: [...result.tracks, ...page.tracks], indexing: result.indexing || page.indexing };
      }, { tracks: [], indexing: false } as LibraryOverviewDto),
      map(result => ({ ...result, tracks: [...new Map(result.tracks.map(track => [track.path, track])).values()] }))
    );
  }

  getRecentTracks(pathId: number, limit = 40): Observable<MusicMetadataDto[]> {
    return this.http.get<MusicMetadataDto[]>(`${this.api}/recent?pathId=${pathId}&limit=${limit}`);
  }

  startLibraryIndex(pathId: number): Observable<any> {
    return this.http.post<any>(`${this.api}/library-index?pathId=${pathId}`, {});
  }

  getArtistTracks(pathId: number, artist: string, aliases: string[] = [], limit = 500): Observable<MusicMetadataDto[]> {
    const params = new URLSearchParams({ pathId: String(pathId), artist, limit: String(limit) });
    aliases.filter(Boolean).forEach(alias => params.append('aliases', alias));
    return this.http.get<MusicMetadataDto[]>(`${this.api}/artist-tracks?${params}`);
  }

  /**
   * Resolves auto images for a list of artist objects sequentially (3 concurrent).
   * Skips artists that already have imageUrl or are in cache.
   * Updates autoImageUrl on each object as results arrive.
   */
  resolveArtistImages<T extends { artist: string; imageUrl?: string; autoImageUrl?: string }>(
    artists: T[]
  ): void {
    const pending = artists.filter(a => !a.imageUrl && !this.artistImageCache.has(this.artistImageKey(a.artist)));
    if (!pending.length) {
      // Still apply cached values for artists with null cached (already tried, not found)
      artists.forEach(a => {
        if (!a.imageUrl) {
          const key = this.artistImageKey(a.artist);
          const cached = this.artistImageCache.get(key);
          if (cached) a.autoImageUrl = cached;
        }
      });
      return;
    }

    // Apply already-cached values immediately
    artists.forEach(a => {
      if (!a.imageUrl) {
        const key = this.artistImageKey(a.artist);
        if (this.artistImageCache.has(key)) {
          const cached = this.artistImageCache.get(key);
          if (cached) a.autoImageUrl = cached;
        }
      }
    });

    // Fetch uncached artists 3 at a time to leave HTTP connections free for data requests
    from(pending).pipe(
      mergeMap(a => this.getArtistImage(a.artist).pipe(
        tap(result => { if (result.found && result.imageUrl) a.autoImageUrl = result.imageUrl; })
      ), 3)
    ).subscribe({ error: () => {} });
  }

  /**
   * Fills in, with a single request, the photos the server already has saved.
   * Returns the artists it has never looked up; those known to have no photo are left out.
   */
  loadSavedArtistImages<T extends { artist: string; autoImageUrl?: string }>(artists: T[]): Observable<T[]> {
    if (!artists.length) return of([]);
    return this.http.post<Record<string, string>>(`${this.api}/saved-artist-images`, artists.map(a => a.artist)).pipe(
      map(images => {
        artists.forEach(a => {
          const url = images[a.artist];
          if (!url) return;
          a.autoImageUrl = url;
          this.artistImageCache.set(this.artistImageKey(a.artist), url);
        });
        this.persistArtistImageCache();
        return artists.filter(a => images[a.artist] === undefined);
      })
    );
  }

  getArtistImage(artist: string): Observable<ArtistImageLookupDto> {
    const key = this.artistImageKey(artist);
    if (!key) return of({ found: false });
    if (this.artistImageCache.has(key)) {
      const imageUrl = this.artistImageCache.get(key);
      return of(imageUrl ? { found: true, imageUrl } : { found: false });
    }
    return this.http.get<ArtistImageLookupDto>(`${this.api}/artist-image?artist=${encodeURIComponent(artist)}`).pipe(
      tap(result => {
        if (result.found && result.imageUrl) {
          this.artistImageCache.set(key, result.imageUrl);
          this.persistArtistImageCache();
        }
        // Don't cache failures — they'll be retried automatically
      })
    );
  }

  private artistImageKey(value: string): string {
    return (value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private persistArtistImageCache(): void {
    try {
      const obj: Record<string, string> = {};
      this.artistImageCache.forEach((url, artist) => {
        if (url) obj[artist] = url;
      });
      localStorage.setItem(MusicService.ARTIST_IMAGE_CACHE_KEY, JSON.stringify(obj));
    } catch {}
  }

  /** Removes not-found entries from the in-session artist image cache so they can be retried. */
  clearArtistImageCacheFailed(): void {
    [...this.artistImageCache.entries()]
      .filter(([, v]) => !v)
      .forEach(([k]) => this.artistImageCache.delete(k));
  }

  searchYouTube(query: string, maxResults = 8): Observable<any> {
    const url = `${this.api.replace('/api/music', '/api/youtube').replace('/music', '/youtube')}/search?query=${encodeURIComponent(query)}&maxResults=${maxResults}`;
    return this.http.get<any>(url);
  }

  ytDlpQueue(videoId: string, title: string, nasPathId: number, subPath: string, format: string): Observable<{jobId: string}> {
    const p = new URLSearchParams({ videoId, title, nasPathId: String(nasPathId), subPath, format });
    return this.http.post<{jobId: string}>(`${this.BASE}/api/nas/ytdlp/queue?${p}`, {});
  }

  ytDlpActiveJobs(): Observable<any[]> {
    return this.http.get<any[]>(`${this.BASE}/api/nas/ytdlp/active`);
  }

  ytDlpQueueUrl(url: string, title: string, nasPathId: number, subPath: string): Observable<{jobId: string}> {
    const p = new URLSearchParams({ url, title, nasPathId: String(nasPathId), subPath });
    return this.http.post<{jobId: string}>(`${this.BASE}/api/nas/ytdlp/queue-url?${p}`, {});
  }

  ytDlpJobStatus(jobId: string): Observable<any> {
    return this.http.get<any>(`${this.BASE}/api/nas/ytdlp/status/${jobId}`);
  }

  // YouTube Music anonymous catalogue
  private get ytMusicApi(): string { return `${this.BASE}/api/ytmusic`; }

  searchYtMusic(query: string): Observable<{ items: YtMusicTrackDto[] }> {
    return this.http.get<{ items: YtMusicTrackDto[] }>(
      `${this.ytMusicApi}/search?query=${encodeURIComponent(query)}`
    );
  }

  suggestYtMusic(query: string): Observable<{ items: string[] }> {
    return this.http.get<{ items: string[] }>(
      `${this.ytMusicApi}/suggestions?query=${encodeURIComponent(query)}`
    );
  }

  resolveYtMusicArtist(name: string): Observable<{ channelId: string }> {
    return this.http.get<{ channelId: string }>(
      `${this.ytMusicApi}/artist/resolve?name=${encodeURIComponent(name)}`
    );
  }

  discoverYtMusicHome(): Observable<YtMusicDiscoverHomeDto> {
    return this.http.get<YtMusicDiscoverHomeDto>(`${this.ytMusicApi}/discover/home`);
  }

  discoverYtMusicContinuation(token: string): Observable<YtMusicDiscoverHomeDto> {
    return this.http.get<YtMusicDiscoverHomeDto>(
      `${this.ytMusicApi}/discover/continuation?token=${encodeURIComponent(token)}`
    );
  }

  discoverYtMusicNewReleases(): Observable<YtMusicDiscoverHomeDto> {
    return this.http.get<YtMusicDiscoverHomeDto>(`${this.ytMusicApi}/discover/new-releases`);
  }

  discoverYtMusicCharts(): Observable<YtMusicDiscoverHomeDto> {
    return this.http.get<YtMusicDiscoverHomeDto>(`${this.ytMusicApi}/discover/charts`);
  }

  discoverYtMusicMoods(): Observable<YtMusicDiscoverHomeDto> {
    return this.http.get<YtMusicDiscoverHomeDto>(`${this.ytMusicApi}/discover/moods`);
  }

  getYtMusicMoodCategory(params: string, browseId?: string): Observable<YtMusicDiscoverHomeDto> {
    const browse = browseId ? `&browseId=${encodeURIComponent(browseId)}` : '';
    return this.http.get<YtMusicDiscoverHomeDto>(
      `${this.ytMusicApi}/discover/moods/category?params=${encodeURIComponent(params)}${browse}`
    );
  }

  getYtMusicAlbum(browseId: string): Observable<YtMusicAlbumDto> {
    return this.http.get<YtMusicAlbumDto>(`${this.ytMusicApi}/album/${encodeURIComponent(browseId)}`);
  }

  getYtMusicArtist(channelId: string): Observable<YtMusicArtistDto> {
    return this.http.get<YtMusicArtistDto>(`${this.ytMusicApi}/artist/${encodeURIComponent(channelId)}`);
  }

  getYtMusicPlaylist(playlistId: string): Observable<{ playlistId: string; title: string; thumbnailUrl?: string; tracks: YtMusicTrackDto[] }> {
    return this.http.get<{ playlistId: string; title: string; thumbnailUrl?: string; tracks: YtMusicTrackDto[] }>(
      `${this.ytMusicApi}/playlist/${encodeURIComponent(playlistId)}`
    );
  }

  startYtMusicMix(videoId: string): Observable<{ items: YtMusicTrackDto[] }> {
    return this.http.get<{ items: YtMusicTrackDto[] }>(`${this.ytMusicApi}/mix/${encodeURIComponent(videoId)}`);
  }

  getYtMusicStream(videoId: string): Observable<YtMusicStreamInfoDto> {
    return this.http.get<YtMusicStreamInfoDto>(`${this.ytMusicApi}/stream/${encodeURIComponent(videoId)}`);
  }

  getYtMusicAudioUrl(videoId: string): string {
    const token = this.auth.getToken();
    return `${this.ytMusicApi}/stream/${encodeURIComponent(videoId)}/audio?token=${encodeURIComponent(token || '')}`;
  }

  toYtMusicTrack(track: YtMusicTrackDto): MusicMetadataDto {
    const videoId = track.videoId || '';
    const title = track.title || videoId;
    const artist = track.artist || (track.artists || []).join(', ');
    if (videoId && track.thumbnailUrl) {
      this.coverOverrideMap.set(videoId, track.thumbnailUrl);
    }
    return {
      name: title,
      path: videoId,
      directory: false,
      size: 0,
      lastModified: '',
      title,
      artist,
      album: track.album || '',
      duration: track.durationSeconds || 0,
      format: 'm4a',
      hasCover: !!track.thumbnailUrl,
      bpm: 0,
      source: 'ytmusic',
      thumbnailUrl: track.thumbnailUrl,
    };
  }

  toYtMusicQueue(tracks: YtMusicTrackDto[]): MusicMetadataDto[] {
    return (tracks || []).filter(t => !!t.videoId).map(t => this.toYtMusicTrack(t));
  }

  getYtMusicHistory(limit = 40): MusicMetadataDto[] {
    try {
      const parsed = JSON.parse(localStorage.getItem('ev_ytmusic_history') || '[]');
      const tracks: MusicMetadataDto[] = Array.isArray(parsed) ? parsed.slice(0, limit) : [];
      // El override map vive en memoria — repoblarlo aquí evita perder las
      // miniaturas del historial tras recargar la página.
      tracks.forEach(t => {
        if (t.path && t.thumbnailUrl) this.coverOverrideMap.set(t.path, t.thumbnailUrl);
      });
      return tracks;
    } catch {
      return [];
    }
  }

  clearYtMusicHistory(): void {
    localStorage.removeItem('ev_ytmusic_history');
  }

  private addYtMusicHistory(track: MusicMetadataDto): void {
    const current = this.getYtMusicHistory(80).filter(t => t.path !== track.path);
    localStorage.setItem('ev_ytmusic_history', JSON.stringify([track, ...current].slice(0, 80)));
  }

  // ── Favorites & History API ───────────────────────────────────────────────

  private readonly favoriteChanges = new Subject<FavoriteChange>();
  /** Every like or unlike the server has accepted, whichever screen it came from. */
  readonly favoriteChanges$ = this.favoriteChanges.asObservable();

  getFavorites(): Observable<any[]> {
    return this.http.get<any[]>(`${this.api.replace('/music', '/library')}/favorites`);
  }

  toggleFavorite(trackPath: string, title: string, artist: string, album: string, nasPathId: number): Observable<any> {
    return this.http.post(`${this.api.replace('/music', '/library')}/favorites/toggle`, {
      trackPath, title, artist, album, nasPathId
    }).pipe(tap((res: any) => this.favoriteChanges.next({ trackPath, nasPathId, isFavorite: !!res?.isFavorite, title, artist, album })));
  }

  checkFavorite(trackPath: string, nasPathId: number): Observable<any> {
    return this.http.get(`${this.api.replace('/music', '/library')}/favorites/check?trackPath=${encodeURIComponent(trackPath)}&nasPathId=${nasPathId}`);
  }

  getHistory(limit: number = 50): Observable<any[]> {
    return this.http.get<any[]>(`${this.api.replace('/music', '/library')}/history?limit=${limit}`);
  }

  getCommunityDiscover(limit = 40): Observable<CommunityDiscoverDto> {
    return this.http.get<CommunityDiscoverDto>(
      `${this.api.replace('/music', '/library')}/community-discover?limit=${limit}`
    );
  }

  getCommunityChart(period: 'week' | 'month' | 'all'): Observable<CommunityChart> {
    return this.http.get<CommunityChart>(`${this.api.replace('/music', '/library')}/discovery?period=${period}`);
  }

  getRegionalDiscovery(country: string): Observable<RegionalDiscovery> {
    return this.http.get<RegionalDiscovery>(`${this.ytMusicApi}/discover/regional?country=${encodeURIComponent(country)}`);
  }

  getListeningStats(topLimit = 10): Observable<{ totalPlays: number; topTracks: any[] }> {
    return this.http.get<{ totalPlays: number; topTracks: any[] }>(
      `${this.api.replace('/music', '/library')}/stats?topLimit=${topLimit}`
    );
  }

  private topArtistsCache$: Observable<{ artist: string; playCount: number }[]> | null = null;
  private topArtistsCacheTs = 0;
  private topArtistsCacheKey = '';

  getTopArtists(limit = 20): Observable<{ artist: string; playCount: number }[]> {
    const now = Date.now();
    const cacheKey = `${this.auth.getCurrentUser()?.username || 'anonymous'}|${limit}`;
    if (!this.topArtistsCache$ || this.topArtistsCacheKey !== cacheKey || now - this.topArtistsCacheTs > 300_000) {
      this.topArtistsCacheTs = now;
      this.topArtistsCacheKey = cacheKey;
      this.topArtistsCache$ = this.http.get<{ artist: string; playCount: number }[]>(
        `${this.api.replace('/music', '/library')}/top-artists?limit=${limit}`
      ).pipe(shareReplay(1));
    }
    return this.topArtistsCache$;
  }

  invalidateTopArtistsCache() {
    this.topArtistsCache$ = null;
    this.topArtistsCacheKey = '';
  }

  // ── Playlists ─────────────────────────────────────────────────────────────

  private get playlistApi(): string { return `${this.BASE}/api/playlists`; }

  getPlaylists(): Observable<any[]> {
    return this.http.get<any[]>(this.playlistApi);
  }

  getPlaylist(id: number): Observable<any> {
    return this.http.get<any>(`${this.playlistApi}/${id}`);
  }

  duplicatePlaylist(id: number): Observable<any> {
    return this.http.post<any>(`${this.playlistApi}/${id}/duplicate`, {});
  }

  importPlaylist(url: string, name: string): Observable<any> {
    return this.http.post<any>(`${this.playlistApi}/import`, { url, name });
  }

  createPlaylist(name: string): Observable<any> {
    return this.http.post<any>(this.playlistApi, { name });
  }

  /** Playlists that write themselves from what this person listens to. */
  getAutoPlaylists(): Observable<AutoPlaylistDto[]> { return this.http.get<AutoPlaylistDto[]>(`${this.playlistApi}/auto`); }

  /** Stores a whole playlist at once. */
  savePlaylist(name: string, tracks: PlaylistTrackDto[]): Observable<any> {
    return this.http.post<any>(`${this.playlistApi}/save`, { name, tracks });
  }

  /** The person's year, or their latest one with music. */
  getRecap(year?: number): Observable<RecapDto> {
    return this.http.get<RecapDto>(`${this.api.replace('/music', '/library')}/recap${year ? `?year=${year}` : ''}`);
  }

  inspectLibrary(pathId: number): Observable<LibraryCareDto> {
    return this.http.get<LibraryCareDto>(`${this.api.replace('/music', '/library')}/care/${pathId}`);
  }

  /** Sends the other copies to the bin; likes, plays and playlists move to the one that stays. */
  keepCopy(pathId: number, keep: string, remove: string[]): Observable<{ trashed: number }> {
    return this.http.post<{ trashed: number }>(`${this.api.replace('/music', '/library')}/care/${pathId}/duplicates`, { keep, remove });
  }

  renamePlaylist(id: number, name: string): Observable<any> {
    return this.http.put<any>(`${this.playlistApi}/${id}`, { name });
  }

  deletePlaylist(id: number): Observable<any> {
    return this.http.delete<any>(`${this.playlistApi}/${id}`);
  }

  addTrackToPlaylist(playlistId: number, track: MusicMetadataDto, nasPathId: number): Observable<any> {
    return this.http.post<any>(`${this.playlistApi}/${playlistId}/tracks`, {
      trackPath: track.path,
      source: track.source || 'nas',
      title: track.title || track.name,
      artist: track.artist || '',
      album: track.album || '',
      nasPathId,
      durationSeconds: track.duration || 0,
    });
  }

  /** Songs left out of the list keep their order after the others. */
  orderPlaylistTracks(playlistId: number, trackIds: number[]): Observable<any> {
    return this.http.put<any>(`${this.playlistApi}/${playlistId}/tracks/order`, { trackIds });
  }

  removeTrackFromPlaylist(playlistId: number, trackId: number): Observable<any> {
    return this.http.delete<any>(`${this.playlistApi}/${playlistId}/tracks/${trackId}`).pipe(tap(() => {
      this.dropPlaylistTrack(trackId);
      this.playlistTrackRemoved$.next(trackId);
    }));
  }

  getPublicPlaylists(): Observable<any[]> {
    return this.http.get<any[]>(`${this.playlistApi}/public`);
  }

  setPlaylistVisibility(id: number, isPublic: boolean): Observable<any> {
    return this.http.patch<any>(`${this.playlistApi}/${id}/visibility`, { isPublic });
  }

  getSharedPlaylists(): Observable<any[]> {
    return this.http.get<any[]>(`${this.playlistApi}/shared`);
  }

  searchUsers(query: string): Observable<string[]> {
    return this.http.get<string[]>(`${this.playlistApi}/users/search`, { params: { q: query } });
  }

  getPlaylistCollaborators(id: number): Observable<string[]> {
    return this.http.get<string[]>(`${this.playlistApi}/${id}/collaborators`);
  }

  addPlaylistCollaborator(id: number, username: string): Observable<any> {
    return this.http.post<any>(`${this.playlistApi}/${id}/collaborators`, { username });
  }

  removePlaylistCollaborator(id: number, username: string): Observable<any> {
    return this.http.delete<any>(`${this.playlistApi}/${id}/collaborators/${encodeURIComponent(username)}`);
  }

  leavePlaylist(id: number): Observable<any> {
    return this.http.post<any>(`${this.playlistApi}/${id}/leave`, {});
  }

  // ── Manual artist profiles ────────────────────────────────────────────────

  private get artistApi(): string { return `${this.BASE}/api/artists`; }

  private artistProfilesCache$: Observable<ArtistProfileDto[]> | null = null;
  private artistProfilesCacheTs = 0;

  getArtistProfiles(): Observable<ArtistProfileDto[]> {
    const now = Date.now();
    if (!this.artistProfilesCache$ || now - this.artistProfilesCacheTs > 300_000) {
      this.artistProfilesCacheTs = now;
      this.artistProfilesCache$ = this.http.get<ArtistProfileDto[]>(this.artistApi).pipe(shareReplay(1));
    }
    return this.artistProfilesCache$;
  }

  invalidateArtistProfilesCache() { this.artistProfilesCache$ = null; }

  createArtistProfile(name: string, aliases = '', description = ''): Observable<ArtistProfileDto> {
    return this.http.post<ArtistProfileDto>(this.artistApi, { name, aliases, description });
  }

  updateArtistProfile(id: number, name: string, aliases = '', description = ''): Observable<ArtistProfileDto> {
    return this.http.put<ArtistProfileDto>(`${this.artistApi}/${id}`, { name, aliases, description });
  }

  deleteArtistProfile(id: number): Observable<any> {
    return this.http.delete<any>(`${this.artistApi}/${id}`);
  }

  uploadArtistImage(id: number, image: File): Observable<ArtistProfileDto> {
    const form = new FormData();
    form.append('image', image);
    return this.http.post<ArtistProfileDto>(`${this.artistApi}/${id}/image`, form);
  }

  uploadArtistImageFromUrl(id: number, imageUrl: string): Observable<ArtistProfileDto> {
    return this.http.post<ArtistProfileDto>(`${this.artistApi}/${id}/image-url`, { imageUrl });
  }

  removeArtistImage(id: number): Observable<ArtistProfileDto> {
    return this.http.delete<ArtistProfileDto>(`${this.artistApi}/${id}/image`);
  }

  /** Where a song can be mixed; the server listens to it the first time. */
  getMixPoints(pathId: number, subPath: string): Observable<MixPoints> {
    return this.http.get<MixPoints>(`${this.api}/mix-points?pathId=${pathId}&subPath=${encodeURIComponent(subPath)}`);
  }

  getLyrics(pathId: number, subPath: string, title?: string, artist?: string, duration?: number, source?: string): Observable<{ source: string; lrc?: string; plain?: string }> {
    let url = `${this.api}/lyrics?pathId=${pathId}&subPath=${encodeURIComponent(subPath)}`;
    if (title)    url += `&title=${encodeURIComponent(title)}`;
    if (artist)   url += `&artist=${encodeURIComponent(artist)}`;
    if (duration) url += `&duration=${Math.round(duration)}`;
    if (source)   url += `&source=${encodeURIComponent(source)}`;
    return this.http.get<{ source: string; lrc?: string; plain?: string }>(url);
  }

  recordHistory(track: MusicMetadataDto | null, pathId: number | null) {
    if (!track) return;
    if (track.source === 'ytmusic') {
      this.addYtMusicHistory(track);
      pathId = YTMUSIC_PATH_ID; // Counts for the person's year, but not as a library song.
    } else if (pathId == null || pathId < 0) return;
    this.http.post(`${this.api.replace('/music', '/library')}/history`, {
      trackPath: track.path,
      title: track.title || track.name,
      artist: track.artist || '',
      album: track.album || '',
      nasPathId: pathId,
      durationSeconds: track.duration || 0,
      completed: true
    }).subscribe({ error: () => {} });
  }


  // ── Preloading ────────────────────────────────────────────────────────────

  private setupPreloading(): void {
    this.mainPlayer.state$.subscribe(state => {
      if (!state.currentTrack || !state.duration || state.duration < 1) return;

      // Reset triggers when track changes
      if (state.currentTrack.path !== this.preloadTriggeredForPath &&
          state.currentTrack.path !== this.preloadedPath) {
        this.preloadTriggeredForPath = null;
      }
      if (this.mixes?.()) { this.crossfadeTriggeredForPath = state.currentTrack.path; return; }
      if (state.currentTrack.path !== this.crossfadeTriggeredForPath) {
        // New track started — apply fade-in if crossfade is on
        if (this.crossfadeDuration > 0 && state.currentTrack.path !== this.crossfadeTriggeredForPath) {
          this.crossfadeTriggeredForPath = state.currentTrack.path;
          this.mainPlayer.scheduleFadeIn(Math.min(this.crossfadeDuration, 5));
        }
      }

      const timeLeft = state.duration - state.currentTime;
      if (timeLeft <= 0) return;

      if (state.currentTrack.source === 'ytmusic' && timeLeft <= 45) {
        this.ensureYtMusicAutomix();
      }

      if (state.currentTrack.source === 'youtube' || state.currentTrack.source === 'ytmusic') return;

      // Auto-crossfade: schedule fade-out when we enter the crossfade window
      if (this.crossfadeDuration > 0 && state.playing && !state.loopActive &&
          timeLeft <= this.crossfadeDuration + 0.1 &&
          timeLeft > this.crossfadeDuration - 0.5) {
        this.mainPlayer.scheduleFadeOut(timeLeft);
      }

      // Preload next track within 30 s
      if (timeLeft > 30) return;
      if (this.preloadTriggeredForPath === state.currentTrack.path) return;

      this.preloadTriggeredForPath = state.currentTrack.path;
      const next = this.peekNextTrack();
      if (next && next.track.path !== state.currentTrack.path) {
        if (next.track.source !== 'youtube' && next.track.source !== 'ytmusic') {
          this.doPreload(next.track, next.pathId);
        }
      }
    });
  }

  /** The song that arrived in an automatic mix is already the current one. */
  mixedInto(track: MusicMetadataDto): void {
    const state = this.mainPlayer.state;
    this.recordHistory(state.currentTrack, state.pathId);
    const { tracks, pathId } = this.queueSubj.value;
    const expected = this.peekNextTrack()?.track;
    const index = expected === track ? this.nextIndex(track) : tracks.indexOf(track);
    this.releasePreloadAudio(true);
    if (index >= 0) this.queueSubj.next({ tracks, pathId, index });
    this.persistState();
  }

  /** The same song may be twice in the queue. */
  private nextIndex(track: MusicMetadataDto): number {
    const order = this.getPlayOrder();
    const at = order.indexOf(this.resolveQueueIndex());
    return [...order.slice(at + 1), ...order].find(index => this.queueSubj.value.tracks[index] === track) ?? -1;
  }

  peekNextTrack(): { track: MusicMetadataDto; pathId: number } | null {
    const q = this.queueSubj.value;
    if (!q.tracks.length) return null;
    const currentIndex = this.resolveQueueIndex();
    if (this.remote) {
      const track = q.tracks[currentIndex + 1];
      return track ? { track, pathId: track.nasPathId ?? q.pathId } : null;
    }

    if (this._repeat === 'one') {
      const track = q.tracks[currentIndex];
      return { track, pathId: track?.nasPathId ?? q.pathId };
    }

    if (this._shuffle) {
      const pos = this.shuffleOrder.indexOf(currentIndex);
      const nextPos = pos + 1;
      if (nextPos < this.shuffleOrder.length) {
        const track = q.tracks[this.shuffleOrder[nextPos]];
        return { track, pathId: track.nasPathId ?? q.pathId };
      }
      if (this._repeat === 'all' && this.shuffleOrder.length > 0) {
        const track = q.tracks[this.shuffleOrder[0]];
        return { track, pathId: track.nasPathId ?? q.pathId };
      }
    } else {
      if (currentIndex < q.tracks.length - 1) {
        const track = q.tracks[currentIndex + 1];
        return { track, pathId: track.nasPathId ?? q.pathId };
      }
      if (this._repeat === 'all') {
        const track = q.tracks[0];
        return { track, pathId: track.nasPathId ?? q.pathId };
      }
    }
    return null;
  }

  private doPreload(track: MusicMetadataDto, pathId: number): void {
    this.releasePreloadAudio();
    const el = new Audio();
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.src = this.getStreamUrl(pathId, track.path, track);
    el.load();
    this.preloadAudio = el;
    this.preloadedPath = track.path;
  }

  private releasePreloadAudio(resetTrigger = false): void {
    if (this.preloadTimer) {
      clearTimeout(this.preloadTimer);
      this.preloadTimer = undefined;
    }
    if (this.preloadAudio) {
      this.preloadAudio.pause();
      this.preloadAudio.removeAttribute('src');
      this.preloadAudio.load();
      this.preloadAudio = null;
    }
    this.preloadedPath = null;
    if (resetTrigger) this.preloadTriggeredForPath = null;
  }

  private scheduleNextPreload(delayMs = 1500): void {
    if (this.preloadTimer) clearTimeout(this.preloadTimer);
    const expectedPath = this.mainPlayer.state.currentTrack?.path;
    this.preloadTimer = setTimeout(() => {
      this.preloadTimer = undefined;
      if (!expectedPath || this.mainPlayer.state.currentTrack?.path !== expectedPath || this.mixes?.()) return;
      const next = this.peekNextTrack();
      if (next && next.track.source !== 'youtube' && next.track.source !== 'ytmusic' && next.track.path !== expectedPath) {
        this.preloadTriggeredForPath = expectedPath;
        this.doPreload(next.track, next.pathId);
      }
    }, delayMs);
  }

  private ensureYtMusicAutomix(playWhenReady = false): void {
    if (!this._ytMusicAutomix || this.remote) return;
    const q = this.queueSubj.value;
    const currentIndex = this.resolveQueueIndex();
    const currentTrack = q.tracks[currentIndex] || this.mainPlayer.state.currentTrack;
    if (currentTrack?.source !== 'ytmusic' || !currentTrack.path) return;
    if (this._repeat === 'one' || this._repeat === 'all') return;
    if (q.tracks.some(t => t.source !== 'ytmusic')) return;

    const shuffled = this.shuffleOrder.indexOf(currentIndex);
    const hasNext = this._shuffle
      ? shuffled >= 0 && shuffled < this.shuffleOrder.length - 1
      : currentIndex < q.tracks.length - 1;
    if (hasNext) return;

    const seed = currentTrack.path;
    if (this.ytMusicMixLoadingFor === seed || this.ytMusicMixLoadedSeeds.has(seed)) return;
    this.ytMusicMixLoadingFor = seed;

    this.startYtMusicMix(seed).subscribe({
      next: res => {
        this.ytMusicMixLoadingFor = null;
        this.ytMusicMixLoadedSeeds.add(seed);
        const current = this.queueSubj.value;
        const currentTrackNow = this.mainPlayer.state.currentTrack;
        if (currentTrackNow?.source !== 'ytmusic') return;

        const known = new Set(current.tracks.map(t => t.path));
        const additions = this.toYtMusicQueue(res.items || []).filter(t => t.path && !known.has(t.path));
        if (!additions.length) return;

        const indexNow = this.resolveQueueIndex();
        const nextQueue = [...current.tracks, ...additions];
        this.updateQueue(current.pathId, nextQueue, indexNow);
        // ytmusic usa IFrame player — no necesita prefetch de resolución de stream

        const stillAtEnd = indexNow >= current.tracks.length - 1;
        if (playWhenReady && stillAtEnd && !this.mainPlayer.state.playing) {
          this.advanceToTrack(current.pathId, nextQueue, indexNow + 1);
        }
      },
      error: () => {
        this.ytMusicMixLoadingFor = null;
      }
    });
  }

  // ── Queue / Library controls ──────────────────────────────────────────────

  /** Stops the music on this device only, even inside a room. */
  pauseHere(): void {
    if (this.remote) this.remote.pauseHere(); else this.mainPlayer.pause();
  }

  /** Shows a queue without playing it. The one of a room is not remembered as the person's own. */
  showQueue(queue: { tracks: MusicMetadataDto[]; pathId: number; index: number }): void {
    this.queueSubj.next(queue);
    if (this._shuffle && !this.remote) this.buildShuffleOrder();
    this.persistState();
    this.releasePreloadAudio(true);
    if (this.remote) this.scheduleNextPreload();
  }

  setQueue(pathId: number, tracks: MusicMetadataDto[], index: number) {
    if (this.remote) { if (tracks[index]) this.remote.add(tracks[index], tracks[index].nasPathId ?? pathId); return; }
    this.releasePreloadAudio(true);
    this.queueSubj.next({ tracks, pathId, index });
    if (this._shuffle) this.buildShuffleOrder();
    this.persistState();
    if (tracks[index]) {
      this.mainPlayer.load(tracks[index], tracks[index].nasPathId ?? pathId).then(() => {
        this.mainPlayer.play();
        this.scheduleNextPreload();
        if (tracks[index]?.source === 'ytmusic') this.ensureYtMusicAutomix();
      });
    }
  }

  updateQueue(pathId: number, tracks: MusicMetadataDto[], index: number) {
    if (this.remote) return;
    const safeIndex = tracks.length ? Math.min(Math.max(index, 0), tracks.length - 1) : -1;
    this.queueSubj.next({ tracks, pathId, index: safeIndex });
    if (this._shuffle) this.buildShuffleOrder();
    this.persistState();
  }

  // Advances to a track within the current queue without rebuilding shuffleOrder,
  // so the full shuffle sequence is preserved across playback.
  private advanceToTrack(pathId: number, tracks: MusicMetadataDto[], index: number) {
    this.releasePreloadAudio(true);
    this.queueSubj.next({ tracks, pathId, index });
    this.persistState();
    if (tracks[index]) {
      this.mainPlayer.load(tracks[index], tracks[index].nasPathId ?? pathId).then(() => {
        this.mainPlayer.play();
        this.scheduleNextPreload();
        if (tracks[index]?.source === 'ytmusic') this.ensureYtMusicAutomix();
      });
    }
  }

  /** Songs that will play after the current one, honouring shuffle and repeat. */
  getUpcoming(limit: number): { index: number; track: MusicMetadataDto }[] {
    const { tracks } = this.queueSubj.value;
    const current = this.resolveQueueIndex();
    let order: number[];
    if (this._shuffle && !this.remote) {
      order = this.shuffleOrder.slice(this.shuffleOrder.indexOf(current) + 1);
    } else {
      const all = tracks.map((_, index) => index);
      order = all.slice(current + 1);
      if (this._repeat === 'all' && !this.remote) order = order.concat(all.slice(0, Math.max(current, 0)));
    }
    return order.slice(0, limit).filter(index => !!tracks[index]).map(index => ({ index, track: tracks[index] }));
  }

  /** Queue indexes in the order they play. */
  getPlayOrder(): number[] {
    const { tracks } = this.queueSubj.value;
    return this._shuffle && !this.remote && this.shuffleOrder.length === tracks.length ? [...this.shuffleOrder] : tracks.map((_, index) => index);
  }

  /** Adds a song after the current one or at the end, whatever library it comes from. */
  /** Returns the queued song, or null when it goes to a room or starts playing at once. */
  enqueue(track: MusicMetadataDto, pathId: number, where: 'next' | 'last'): MusicMetadataDto | null {
    if (this.remote) { this.remote.add(track, track.nasPathId ?? pathId); return null; }
    const item = { ...track, nasPathId: track.nasPathId ?? pathId };
    const { tracks } = this.queueSubj.value;
    if (!tracks.length) { this.setQueue(item.nasPathId, [item], 0); return null; }
    const current = this.resolveQueueIndex();
    const at = where === 'next' ? current + 1 : tracks.length;
    const order = this.getPlayOrder().map(index => index >= at ? index + 1 : index);
    order.splice(where === 'next' ? order.indexOf(current) + 1 : order.length, 0, at);
    this.applyQueueEdit([...tracks.slice(0, at), item, ...tracks.slice(at)], current, order);
    return item;
  }

  /** Moves a song between two positions of the playing order. */
  moveInQueue(from: number, to: number) {
    if (this.remote) return; // Votes decide the order.
    const { tracks } = this.queueSubj.value;
    const order = this.getPlayOrder();
    if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) return;
    const current = this.resolveQueueIndex();
    order.splice(to, 0, ...order.splice(from, 1));
    if (this._shuffle) this.applyQueueEdit(tracks, current, order);
    else this.applyQueueEdit(order.map(index => tracks[index]), order.indexOf(current), []);
  }

  /** Taking off the song that is playing moves on to the next. The only song stays. */
  removeFromQueue(index: number) {
    if (this.remote) { this.remote.remove(index); return; }
    const { tracks } = this.queueSubj.value;
    const current = this.resolveQueueIndex();
    if (!tracks[index] || tracks.length < 2) return;
    if (index === current) { this.removeCurrent(index); return; }
    const order = this.getPlayOrder().filter(i => i !== index).map(i => i > index ? i - 1 : i);
    this.applyQueueEdit(tracks.filter((_, i) => i !== index), current > index ? current - 1 : current, order);
  }

  /** A song removed from its playlist must not come up again. */
  private dropPlaylistTrack(trackId: number) {
    if (this.remote) return;
    const index = this.queueSubj.value.tracks.findIndex(track => track.playlistTrackId === trackId);
    if (index >= 0) this.removeFromQueue(index);
  }

  /** After the last song there is nothing to play: the queue waits at its start. */
  private removeCurrent(index: number) {
    const { tracks, pathId } = this.queueSubj.value;
    const next = this.getUpcoming(1)[0]?.index;
    const target = next ?? this.getPlayOrder().find(i => i !== index)!;
    const { playing, loading } = this.mainPlayer.state;
    const rest = tracks.filter((_, i) => i !== index);
    const at = target > index ? target - 1 : target;
    if (this._shuffle) this.shuffleOrder = this.getPlayOrder().filter(i => i !== index).map(i => i > index ? i - 1 : i);
    if (next !== undefined && (playing || loading)) { this.advanceToTrack(pathId, rest, at); return; }
    this.releasePreloadAudio(true);
    this.queueSubj.next({ tracks: rest, pathId, index: at });
    this.persistState();
    this.mainPlayer.prepare(rest[at], rest[at].nasPathId ?? pathId, 0);
  }

  /** Leaves only the current song. */
  clearQueue() {
    if (this.remote) return;
    const { tracks } = this.queueSubj.value;
    const current = tracks[this.resolveQueueIndex()];
    this.applyQueueEdit(current ? [current] : [], current ? 0 : -1, current ? [0] : []);
  }

  private applyQueueEdit(tracks: MusicMetadataDto[], index: number, order: number[]) {
    if (this._shuffle) this.shuffleOrder = order;
    this.queueSubj.next({ tracks, pathId: this.queueSubj.value.pathId, index });
    this.persistState();
    // The next song may have changed.
    this.releasePreloadAudio(true);
    this.scheduleNextPreload();
  }

  /** Jumps to a queued song without reshuffling the rest. */
  playQueueIndex(index: number) {
    if (this.remote) { this.remote.pick(index); return; }
    const q = this.queueSubj.value;
    if (q.tracks[index]) this.advanceToTrack(q.pathId, q.tracks, index);
  }

  private resolveQueueIndex(): number {
    const q = this.queueSubj.value;
    const currentTrackPath = this.mainPlayer.state.currentTrack?.path;

    if (q.index >= 0 && q.index < q.tracks.length) {
      const indexedTrack = q.tracks[q.index];
      if (!currentTrackPath || indexedTrack?.path === currentTrackPath) return q.index;
    }

    if (currentTrackPath) {
      const actualIndex = q.tracks.findIndex(track => track.path === currentTrackPath);
      if (actualIndex >= 0) return actualIndex;
    }

    return q.index;
  }

  playNextMain() {
    if (this.remote) { this.remote.next(); return; }
    const q = this.queueSubj.value;
    const currentIndex = this.resolveQueueIndex();
    if (this._repeat === 'one') {
      this.mainPlayer.seek(0);
      this.mainPlayer.play();
      return;
    }
    if (this._shuffle) {
      const pos = this.shuffleOrder.indexOf(currentIndex);
      const next = pos + 1;
      if (next < this.shuffleOrder.length) {
        this.advanceToTrack(q.pathId, q.tracks, this.shuffleOrder[next]);
      } else if (this._repeat === 'all') {
        this.buildShuffleOrder();
        this.advanceToTrack(q.pathId, q.tracks, this.shuffleOrder[0]);
      } else {
        this.ensureYtMusicAutomix(true);
      }
    } else if (currentIndex < q.tracks.length - 1) {
      this.setQueue(q.pathId, q.tracks, currentIndex + 1);
    } else if (this._repeat === 'all') {
      this.setQueue(q.pathId, q.tracks, 0);
    } else {
      this.ensureYtMusicAutomix(true);
    }
  }

  playPrevMain() {
    if (this.remote) { this.remote.seek(0); return; }
    const q = this.queueSubj.value;
    const currentIndex = this.resolveQueueIndex();
    const currentTime = this.mainPlayer.state.currentTime ?? 0;
    const shouldRewind = this.backBehavior === 'rewind-then-prev' && currentTime > 3;
    if (shouldRewind) {
      this.mainPlayer.seek(0);
      return;
    }
    if (this._shuffle) {
      const pos = this.shuffleOrder.indexOf(currentIndex);
      if (pos > 0) this.advanceToTrack(q.pathId, q.tracks, this.shuffleOrder[pos - 1]);
      else this.mainPlayer.seek(0);
    } else if (currentIndex > 0) {
      this.setQueue(q.pathId, q.tracks, currentIndex - 1);
    } else {
      this.mainPlayer.seek(0);
    }
  }

  // ── Crossfader ────────────────────────────────────────────────────────────

  /**
   * Equal-power crossfade.
   * value: -1 (full Deck A) ... 0 (equal) ... +1 (full Deck B)
   */
  crossfade(value: number) {
    const t = (value + 1) / 2;
    const volA = Math.cos(t * Math.PI / 2);
    const volB = Math.cos((1 - t) * Math.PI / 2);
    this.deckAPlayer.setVolume(volA);
    this.deckBPlayer.setVolume(volB);
  }
}
