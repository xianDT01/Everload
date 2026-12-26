import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { auditTime, catchError, distinctUntilChanged, map, merge, of, Subject, Subscription, switchMap, tap } from 'rxjs';
import { MusicMetadataDto, MusicService, PlayerState } from '../../../services/music.service';
import { activeLyricAt, LrcLine, parseLrc } from '../modern-lyrics';
import { ModernLyricsSettingsService } from '../modern-lyrics-settings.service';

type Tab = 'lyrics' | 'next';
interface ListedTrack { index: number; track: MusicMetadataDto; }

/** Fills the column under the player: lyrics and upcoming songs, or recent plays while idle. */
@Component({
  selector: 'app-modern-now-playing-extras',
  templateUrl: './modern-now-playing-extras.component.html',
  styleUrls: ['./modern-now-playing-extras.component.css']
})
export class ModernNowPlayingExtrasComponent implements OnInit, OnDestroy {
  @ViewChild('lyrics') lyricsBox?: ElementRef<HTMLElement>;

  track: MusicMetadataDto | null = null;
  upcoming: ListedTrack[] = [];
  recent: ListedTrack[] = [];
  lines: LrcLine[] = [];
  plain = '';
  loading = false;
  activeLine = -1;
  private preferred: Tab = localStorage.getItem('modern_now_playing_tab') === 'next' ? 'next' : 'lyrics';
  /** The user explicitly opened the lyrics of a song that has none. */
  private lyricsForced = false;
  private pathId = 0;
  private followAfter = 0;
  private readonly lyricsRequest = new Subject<PlayerState | null>();
  private readonly subs: Subscription[] = [];

  constructor(public music: MusicService, public lyricsSettings: ModernLyricsSettingsService) {}

  ngOnInit() {
    const state$ = this.music.mainPlayer.state$;
    this.subs.push(
      this.lyricsRequest.pipe(
        tap(() => { this.lines = []; this.plain = ''; this.activeLine = -1; this.loading = false; }),
        switchMap(state => {
          const track = state?.currentTrack;
          if (!track || this.preferred !== 'lyrics') return of(null);
          this.loading = true;
          return this.music.getLyrics(state.pathId ?? track.nasPathId ?? 0, track.path,
            track.title || track.name, track.artist, track.duration, track.source).pipe(catchError(() => of(null)));
        })
      ).subscribe(result => {
        this.loading = false;
        this.lines = result?.lrc ? parseLrc(result.lrc) : [];
        this.plain = this.lines.length ? '' : result?.plain || '';
      }),
      state$.pipe(distinctUntilChanged((a, b) => a?.currentTrack?.path === b?.currentTrack?.path)).subscribe(state => {
        this.track = state?.currentTrack ?? null;
        this.pathId = state?.pathId ?? 0;
        this.lyricsForced = false;
        this.followAfter = 0;
        this.lyricsRequest.next(state);
        if (!this.track) this.loadRecent();
      }),
      merge(state$, this.lyricsSettings.changes$).subscribe(() => this.follow(this.music.mainPlayer.state?.currentTime ?? 0)),
      // The shuffled order is rebuilt right after the queue is emitted, so read it on the next tick.
      merge(this.music.queue$, this.music.shuffle$, this.music.repeat$,
        state$.pipe(map(state => state?.currentTrack?.path), distinctUntilChanged()))
        .pipe(auditTime(0)).subscribe(() => this.upcoming = this.music.getUpcoming(20)),
    );
  }

  ngOnDestroy() { this.subs.forEach(sub => sub.unsubscribe()); }

  get hasLyrics(): boolean { return this.lines.length > 0 || !!this.plain; }

  get tab(): Tab {
    const nothingToRead = !this.loading && !this.hasLyrics && !this.lyricsForced;
    return this.preferred === 'lyrics' && nothingToRead && this.upcoming.length ? 'next' : this.preferred;
  }

  select(tab: Tab) {
    const needsLyrics = tab === 'lyrics' && this.preferred !== 'lyrics';
    this.preferred = tab;
    this.lyricsForced = tab === 'lyrics';
    localStorage.setItem('modern_now_playing_tab', tab);
    if (needsLyrics) this.lyricsRequest.next(this.music.mainPlayer.state);
  }

  seek(line: LrcLine) {
    this.followAfter = 0;
    this.music.mainPlayer.seek(Math.max(0, line.time - this.lyricsSettings.offset(this.track?.path)));
  }

  /** Let the user read ahead before following the song again. */
  pauseFollow() { this.followAfter = Date.now() + 4000; }

  playRecent(position: number) {
    const tracks = this.recent.map(item => item.track);
    this.music.setQueue(tracks[position].nasPathId ?? 0, tracks, position);
  }

  cover(track: MusicMetadataDto): string {
    return this.music.getPlaybackCoverUrl(track, track.nasPathId ?? this.pathId);
  }

  trackByIndex(_: number, item: ListedTrack): string { return `${item.index}:${item.track.path}`; }

  private follow(time: number) {
    const line = activeLyricAt(this.lines, time + this.lyricsSettings.offset(this.track?.path));
    if (line === this.activeLine) return;
    this.activeLine = line;
    if (line < 0 || Date.now() < this.followAfter) return;
    requestAnimationFrame(() => {
      const box = this.lyricsBox?.nativeElement;
      const element = box?.querySelectorAll<HTMLElement>('.mne-line')[line];
      if (!box || !element) return;
      const calm = !!box.closest('.ml-reduced-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollTo({ top: element.offsetTop - (box.clientHeight - element.offsetHeight) / 2, behavior: calm ? 'auto' : 'smooth' });
    });
  }

  private loadRecent() {
    this.subs.push(this.music.getHistory(40).pipe(catchError(() => of([]))).subscribe(items => {
      const seen = new Set<string>();
      this.recent = (items || [])
        .filter((item: any) => {
          const key = `${item.nasPathId}:${item.trackPath}`;
          return item.available !== false && !!item.trackPath && !seen.has(key) && !!seen.add(key);
        })
        .slice(0, 15)
        .map((item: any, index: number) => ({ index, track: {
          path: item.trackPath, name: item.title || item.trackPath.split('/').pop(), title: item.title,
          artist: item.artist, album: item.album, nasPathId: item.nasPathId,
        } as MusicMetadataDto }));
    }));
  }
}
