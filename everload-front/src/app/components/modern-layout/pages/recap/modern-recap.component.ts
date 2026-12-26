import { CommonModule } from '@angular/common';
import { Component, Directive, ElementRef, OnDestroy, OnInit } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { filter, Subscription } from 'rxjs';
import { MusicService, RecapDto, RecapSong } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { persona, recapTrack } from './recap-story';
import { CountUpDirective, RecapStoryComponent } from './recap-story.component';

const SEEN = 'everload.recap.seen';

interface Bar { label: string; name: string; value: number; height: number; best: boolean; }

/** Marks the element the first time it is on screen, so its animations begin when they can be seen. */
@Directive({ selector: '[appReveal]', standalone: true })
export class RevealDirective implements OnInit, OnDestroy {
  private watcher?: IntersectionObserver;
  constructor(private readonly host: ElementRef<HTMLElement>) {}
  ngOnInit(): void {
    const element = this.host.nativeElement;
    this.watcher = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      element.classList.add('in'); this.watcher?.disconnect();
    }, { threshold: .15 });
    this.watcher.observe(element);
  }
  ngOnDestroy(): void { this.watcher?.disconnect(); }
}

/** The listening year of this person, told in one page. */
@Component({
  selector: 'app-modern-recap', standalone: true, imports: [CommonModule, MatIconModule, RouterModule, TranslateModule, RecapStoryComponent, CountUpDirective, RevealDirective],
  templateUrl: './modern-recap.component.html', styleUrls: ['./modern-recap.component.css']
})
export class ModernRecapComponent implements OnInit, OnDestroy {
  recap: RecapDto | null = null;
  loading = false;
  failed = false;
  months: Bar[] = [];
  hours: Bar[] = [];
  days: Bar[] = [];
  /** The hour shown in the middle of the clock. */
  hour: Bar | null = null;
  persona = '';
  /** Covers for the moving wall of the header, repeated until they fill it. */
  wall: RecapSong[] = [];
  /** Translation key of the part of the day with more music. */
  moment = '';
  weekday = '';
  saving = false;
  saved = false;
  /** How many of the songs are shown. */
  shown = 10;
  story = false;
  private request?: Subscription;
  private readonly navigation: Subscription;

  constructor(private readonly music: MusicService, private readonly translate: TranslateService, private readonly notify: NotificationService, router: Router) {
    // The page stays alive behind the others: on returning it must count the latest songs.
    this.navigation = router.events.pipe(filter(event => event instanceof NavigationEnd)).subscribe(event => {
      if (!(event as NavigationEnd).url.startsWith('/modern/recap')) this.story = false;
      else if (this.recap) this.load(this.recap.year);
    });
  }

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { this.navigation.unsubscribe(); this.request?.unsubscribe(); }

  load(year?: number): void {
    this.request?.unsubscribe();
    this.loading = !this.recap;
    this.failed = false;
    this.request = this.music.getRecap(year).subscribe({
      next: recap => { this.loading = false; this.show(recap); },
      error: () => { this.loading = false; this.failed = true; },
    });
  }

  get peak(): Bar | null { return this.hours.find(bar => bar.best) ?? null; }

  cover(song: RecapSong): string { return this.music.getPlaybackCoverUrl(recapTrack(this.music, song), song.nasPathId); }

  play(index: number): void { this.music.setQueue(this.recap!.topSongs[index].nasPathId ?? 0, this.recap!.topSongs.map(song => recapTrack(this.music, song)), index); }

  save(): void {
    if (this.saving || this.saved || !this.recap) return;
    this.saving = true;
    const tracks = this.recap.topSongs.map(song => {
      const { path, title, artist, album, source, nasPathId } = recapTrack(this.music, song);
      return { trackPath: path, title, artist, album, source: source!, nasPathId: nasPathId! };
    });
    this.music.savePlaylist(this.translate.instant('RECAP.PLAYLIST', { year: this.recap.year }), tracks).subscribe({
      next: () => { this.saving = false; this.saved = true; },
      error: () => { this.saving = false; this.notify.showToast('error', this.translate.instant('RECAP.TITLE'), this.translate.instant('ROOMS.FAILED')); },
    });
  }

  date(day: string): string { return new Date(day + 'T12:00').toLocaleDateString(this.locale, { weekday: 'long', day: 'numeric', month: 'long' }); }

  get locale(): string | undefined { return this.translate.currentLang || undefined; }

  openStory(): void {
    this.story = true;
    try { localStorage.setItem(SEEN, `${this.recap!.year}`); } catch { /* It opens by itself again another day. */ }
  }

  private show(recap: RecapDto): void {
    if (recap.year !== this.recap?.year) this.saved = false;
    this.recap = recap;
    const name = (options: Intl.DateTimeFormatOptions) => (date: Date) => date.toLocaleDateString(this.locale, options);
    const month = (index: number) => new Date(2024, index, 15);
    this.months = this.bars(recap.months, index => name({ month: 'narrow' })(month(index)), index => name({ month: 'long' })(month(index)));
    this.hours = this.bars(recap.hours, index => index % 6 ? '' : `${index}`, index => `${index}:00`);
    this.hour = this.peak;
    this.days = this.bars(recap.weekdays, index => name({ weekday: 'short' })(new Date(2024, 0, 1 + index)), index => name({ weekday: 'long' })(new Date(2024, 0, 1 + index)));
    this.persona = 'RECAP.P_' + persona(recap);
    const covers = recap.topSongs.slice(0, 18);
    this.wall = covers.length ? Array.from({ length: 18 }, (_, index) => covers[index % covers.length]) : [];
    const sum = (...hours: number[]) => hours.reduce((total, hour) => total + recap.hours[hour], 0);
    const parts: [string, number][] = [['MORNING', sum(6, 7, 8, 9, 10, 11)], ['AFTERNOON', sum(12, 13, 14, 15, 16, 17, 18, 19)],
      ['EVENING', sum(20, 21, 22, 23)], ['NIGHT', sum(0, 1, 2, 3, 4, 5)]];
    this.moment = 'RECAP.' + parts.reduce((best, part) => part[1] > best[1] ? part : best, parts[0])[0];
    // 1 January 2024 was a Monday.
    this.weekday = name({ weekday: 'long' })(new Date(2024, 0, 1 + recap.weekdays.indexOf(Math.max(...recap.weekdays))));
    // The first visit with enough music goes straight to the story.
    if (recap.plays >= 20 && this.seen() < recap.year) this.openStory();
  }

  private seen(): number { try { return Number(localStorage.getItem(SEEN)); } catch { return Infinity; } }

  private bars(values: number[], label: (index: number) => string, name: (index: number) => string): Bar[] {
    const top = Math.max(...values, 1), best = values.indexOf(top);
    return values.map((value, index) => ({ label: label(index), name: name(index), value, height: value / top * 100, best: index === best }));
  }
}
