import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, EventEmitter, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { catchError, debounceTime, distinctUntilChanged, EMPTY, map, merge, of, Subject, Subscription, switchMap, tap } from 'rxjs';
import { AuthService } from '../../../services/auth.service';
import { MusicMetadataDto, MusicService } from '../../../services/music.service';
import { NotificationService } from '../../../services/notification.service';
import { RoomsService } from '../../../services/rooms.service';
import { ModernAppearanceService } from '../modern-appearance.service';
import { ModernStateService } from '../modern-state.service';
import { SleepTimerService } from '../sleep-timer.service';

interface Entry { icon: string; name: string; detail?: string; cover?: string; run: () => void; track?: MusicMetadataDto; pathId?: number; }
interface Section { title: string; entries: Entry[]; }

const PAGES: [string, string, string][] = [
  ['home', 'MUSIC.MODERN_SIDEBAR_HOME', '/modern'], ['explore', 'MUSIC.MODERN_SIDEBAR_DISCOVER', '/modern/discover'], ['headphones', 'ROOMS.TITLE', '/modern/rooms'],
  ['library_music', 'MUSIC.MODERN_SIDEBAR_LIBRARY', '/modern/library'], ['album', 'MUSIC.MODERN_SIDEBAR_ALBUMS', '/modern/albums'], ['person', 'MUSIC.MODERN_SIDEBAR_ARTISTS', '/modern/artists'],
  ['queue_music', 'MUSIC.MODERN_SIDEBAR_PLAYLISTS', '/modern/playlists'], ['favorite', 'MUSIC.MODERN_SIDEBAR_FAVORITES', '/modern/favorites'], ['bar_chart', 'MUSIC.MODERN_SIDEBAR_ACTIVITY', '/modern/activity'],
  ['celebration', 'RECAP.TITLE', '/modern/recap'], ['smart_display', 'MUSIC.MODERN_SIDEBAR_YTMUSIC', '/modern/ytmusic'], ['download', 'MUSIC.MODERN_SIDEBAR_DOWNLOADS', '/modern/downloads'],
  ['settings', 'MUSIC.MODERN_SIDEBAR_SETTINGS', '/modern/settings'],
];

/** Accents and capitals do not matter when looking for something. */
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Every word typed has to start some word of the name. */
export function matches(name: string, query: string): boolean {
  const words = plain(name).split(/[^\p{L}\p{N}]+/u);
  return plain(query).split(/\s+/).every(part => words.some(word => word.startsWith(part)));
}

/** Ctrl+K: goes anywhere, does anything and plays any song without leaving the keyboard. */
@Component({
  selector: 'app-quick-find', standalone: true, imports: [CommonModule, FormsModule, MatIconModule, TranslateModule],
  templateUrl: './quick-find.component.html', styleUrls: ['./quick-find.component.css']
})
export class QuickFindComponent implements OnInit, AfterViewInit, OnDestroy {
  @Output() closed = new EventEmitter<void>();
  @ViewChild('box') box!: ElementRef<HTMLInputElement>;
  query = '';
  sections: Section[] = [];
  chosen = 0;
  searching = false;
  readonly search$ = new Subject<string>();
  private fixed: Section[] = [];
  private rooms$: Entry[] = [];
  private playlists: Entry[] = [];
  private library: Entry[] = [];
  private online: Entry[] = [];
  private readonly subs = new Subscription();
  private readonly before = document.activeElement as HTMLElement | null;

  constructor(private readonly music: MusicService, public rooms: RoomsService, private readonly state: ModernStateService, private readonly appearance: ModernAppearanceService,
    private readonly sleep: SleepTimerService, private readonly auth: AuthService, private readonly notify: NotificationService, private readonly translate: TranslateService,
    private readonly router: Router, private readonly host: ElementRef<HTMLElement>) {}

  get entries(): Entry[] { return this.sections.flatMap(section => section.entries); }

  ngOnInit(): void {
    const action = (icon: string, key: string, run: () => void): Entry => ({ icon, name: this.text('FIND.' + key), run });
    this.fixed = [
      { title: 'FIND.ACTIONS', entries: [
        action('play_arrow', 'PLAY', () => this.music.mainPlayer.togglePlay()), action('skip_next', 'NEXT', () => this.music.playNextMain()),
        action('skip_previous', 'PREVIOUS', () => this.music.playPrevMain()), action('shuffle', 'SHUFFLE', () => this.music.toggleShuffle()),
        action('open_in_full', 'FULLSCREEN', () => this.state.toggleFullscreen()), action('playlist_play', 'QUEUE', () => this.state.toggleQueue()),
        ...(this.sleep.state.mode === 'off' ? [action('bedtime', 'SLEEP', () => this.sleep.startMinutes(30)), action('bedtime', 'SLEEP_TRACK', () => this.sleep.stopAfterTrack())]
          : [action('bedtime_off', 'SLEEP_OFF', () => this.sleep.cancel())]),
        ...this.appearance.themes.map(theme => ({ icon: 'palette', name: this.text('FIND.THEME', { name: theme.label }), run: () => this.appearance.setTheme(theme.id) })),
      ] },
      { title: 'FIND.PAGES', entries: [...PAGES, ...(this.auth.canManageNas() ? [['cleaning_services', 'CARE.TITLE', '/modern/library/care']] : [])]
        .map(([icon, key, route]) => ({ icon, name: this.text(key), run: () => void this.router.navigateByUrl(route) })) },
    ];
    this.show();
    this.subs.add(this.rooms.list().pipe(catchError(() => of([]))).subscribe(cards => {
      this.rooms$ = cards.filter(card => card.id !== this.rooms.view?.id).map(card => ({ icon: 'headphones', name: `${card.emoji} ${card.name}`, detail: card.current?.title,
        run: () => { void this.router.navigateByUrl('/modern/rooms'); void this.rooms.join(card.id); } }));
      this.show();
    }));
    this.subs.add(this.music.getPlaylists().pipe(catchError(() => of([]))).subscribe(lists => {
      this.playlists = lists.map(list => ({ icon: 'queue_music', name: list.name, detail: this.text('MUSIC.MODERN_TRACK_COUNT', { count: list.tracks?.length ?? 0 }),
        run: () => void this.router.navigate(['/modern/playlists'], { queryParams: { playlist: list.id } }) }));
      this.show();
    }));
    this.subs.add(this.search$.pipe(
      map(query => query.trim()), distinctUntilChanged(),
      tap(query => { this.library = this.online = []; this.chosen = 0; this.searching = query.length > 1; this.show(); }), debounceTime(250),
      switchMap(query => {
        if (query.length < 2) return EMPTY;
        const pathId = this.state.pathId;
        const library = pathId == null ? of([]) : this.music.search(pathId, undefined, query, 6).pipe(map(found => found.filter(track => !track.directory)), catchError(() => of([])));
        const online = this.music.searchYtMusic(query).pipe(map(found => this.music.toYtMusicQueue(found.items).slice(0, 6)), catchError(() => of([])));
        let left = 2;
        const arrived = () => { this.searching = --left > 0; this.show(); };
        return merge(library.pipe(tap(found => { this.library = found.map(track => this.song(track, pathId!)); arrived(); })),
          online.pipe(tap(found => { this.online = found.map(track => this.song(track, track.nasPathId ?? 0)); arrived(); })));
      }),
    ).subscribe());
  }

  ngAfterViewInit(): void { this.box.nativeElement.focus(); }
  ngOnDestroy(): void { this.subs.unsubscribe(); this.before?.focus?.({ preventScroll: true }); }

  key(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.stopPropagation(); this.closed.emit(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const total = this.entries.length;
      if (!total) return;
      this.chosen = (this.chosen + (event.key === 'ArrowDown' ? 1 : -1) + total) % total;
      setTimeout(() => this.host.nativeElement.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));
    } else if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      const entry = this.entries[this.chosen];
      if (entry) this.open(entry, event.shiftKey);
    } else if (event.key === 'Tab') event.preventDefault(); // The arrows move here.
  }

  open(entry: Entry, queue = false): void {
    this.closed.emit();
    if (queue && entry.track) {
      this.music.enqueue(entry.track, entry.pathId!, 'last');
      if (!this.rooms.view) this.notify.showToast('success', this.text('MUSIC.QUEUE_ADDED'), entry.name, 2500);
    } else entry.run();
  }

  index(section: number, entry: number): number { return this.sections.slice(0, section).reduce((total, other) => total + other.entries.length, 0) + entry; }

  private song(track: MusicMetadataDto, pathId: number): Entry {
    return { icon: 'music_note', name: track.title || track.name, detail: track.artist, cover: this.music.getPlaybackCoverUrl(track, pathId), track, pathId,
      run: () => this.music.setQueue(pathId, [track], 0) };
  }

  private show(): void {
    const query = this.query.trim();
    const [actions, pages] = this.fixed;
    const named = (section: Section, limit: number) => ({ ...section, entries: section.entries.filter(entry => matches(entry.name, query)).slice(0, limit) });
    const rooms = { title: 'FIND.ROOMS', entries: this.rooms$ }, playlists = { title: 'FIND.PLAYLISTS', entries: this.playlists };
    this.sections = (query ? [named(pages, 5), named(actions, 5), named(rooms, 4), named(playlists, 4),
      { title: 'FIND.LIBRARY', entries: this.library }, { title: 'FIND.ONLINE', entries: this.online }]
      : [{ ...rooms, entries: rooms.entries.slice(0, 3) }, pages, { ...actions, entries: actions.entries.filter(entry => entry.icon !== 'palette') }])
      .filter(section => section.entries.length);
    this.chosen = Math.min(this.chosen, Math.max(0, this.entries.length - 1));
  }

  private text(key: string, params?: object): string { return this.translate.instant(key, params); }
}
