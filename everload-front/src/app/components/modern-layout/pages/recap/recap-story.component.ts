import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, Directive, ElementRef, EventEmitter, HostListener, Input, NgZone, OnChanges, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { MusicService, RecapDto, RecapSong, YTMUSIC_PATH_ID } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { RecapAudio } from './recap-audio';
import { drawCard, persona, quizOptions, recapTrack, Scene, scenes } from './recap-story';

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Counts up to a number. */
@Directive({ selector: '[appCountUp]', standalone: true })
export class CountUpDirective implements OnChanges, OnDestroy {
  @Input() appCountUp = 0;
  @Input() countLocale?: string;
  private frame = 0;
  constructor(private readonly host: ElementRef<HTMLElement>, private readonly zone: NgZone) {}
  ngOnChanges(): void {
    cancelAnimationFrame(this.frame);
    const write = (value: number) => { this.host.nativeElement.textContent = Math.round(value).toLocaleString(this.countLocale); };
    if (still()) { write(this.appCountUp); return; }
    write(0);
    this.zone.runOutsideAngular(() => {
      const start = performance.now() + 500;
      const tick = (now: number) => {
        const part = Math.max(0, Math.min(1, (now - start) / 2200));
        write(this.appCountUp * (1 - (1 - part) ** 4));
        if (part < 1) this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    });
  }
  ngOnDestroy(): void { cancelAnimationFrame(this.frame); }
}

/** The listening year told as a full screen story, with the person's own music. */
@Component({
  selector: 'app-recap-story', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule, CountUpDirective],
  templateUrl: './recap-story.component.html', styleUrls: ['./recap-story.component.css']
})
export class RecapStoryComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input({ required: true }) year!: RecapDto;
  @Input() moment = '';
  @Input() weekday = '';
  @Input() saved = false;
  @Output() closed = new EventEmitter<void>();
  @Output() keep = new EventEmitter<void>();
  @ViewChild('dialog') private readonly dialog!: ElementRef<HTMLDialogElement>;

  scenes: Scene[] = [];
  index = 0;
  /** The scene on screen and, under it, the one it covers while it opens. Every visit is new, so its animations start again. */
  layers: { visit: number; scene: Scene }[] = [];
  paused = false;
  muted = false;
  sharing = false;
  guess: RecapSong | null = null;
  options: RecapSong[] = [];
  wall: RecapSong[] = [];
  persona = '';
  hours: { angle: number; size: number; best: boolean }[] = [];
  months: { label: string; size: number; best: boolean }[] = [];
  bestMonth = '';
  readonly confetti = Array.from({ length: 36 }, (_, index) => ({ x: (index * 47) % 100, delay: (index * 13) % 10 / 12, turn: (index * 83) % 360, hue: (index * 67) % 360 }));
  private audio!: RecapAudio;
  private visits = 0;
  private next?: ReturnType<typeof setTimeout>;
  private resume = false;
  private pressed = 0;
  private held = false;

  constructor(private readonly music: MusicService, private readonly translate: TranslateService, private readonly notify: NotificationService) {}

  visitOf(_: number, layer: { visit: number }): number { return layer.visit; }
  get scene(): Scene { return this.scenes[this.index]; }
  get locale(): string | undefined { return this.translate.currentLang || undefined; }
  get days(): number { return Math.round(this.year.minutes / 144) / 10; }

  ngOnInit(): void {
    const year = this.year, top = Math.max(...year.hours, 1), best = Math.max(...year.months, 1);
    this.scenes = scenes(year);
    this.options = year.topSongs.length > 3 ? quizOptions(year) : [];
    this.persona = 'RECAP.P_' + persona(year);
    this.hours = year.hours.map((plays, hour) => ({ angle: hour * 15, size: plays / top, best: plays === top }));
    this.months = year.months.map((plays, month) => ({ label: this.month(month, 'narrow'), size: plays / best, best: plays === best }));
    this.bestMonth = this.month(year.months.indexOf(best), 'long');
    const covers = year.topSongs.slice(0, 24);
    this.wall = covers.length ? Array.from({ length: 24 }, (_, index) => covers[index % covers.length]) : [];
    // In a room the music belongs to everybody: the story begins silent and does not stop it.
    this.muted = this.inRoom;
    this.audio = new RecapAudio(Math.min(this.music.mainPlayer.state.volume, .8));
    this.audio.mute(this.muted);
    if (!this.muted) this.silencePlayer();
    this.show();
    this.sound();
  }

  ngAfterViewInit(): void { this.dialog.nativeElement.showModal(); this.focus(); }

  ngOnDestroy(): void {
    clearTimeout(this.next);
    this.audio.stop();
    if (this.resume && !this.inRoom) this.music.mainPlayer.play();
  }

  go(index: number): void {
    if (index < 0 || index >= this.scenes.length || index === this.index) return;
    this.index = index;
    // The buttons of the scene are about to disappear; the ones of the bar stay.
    if (!document.activeElement?.closest('.bar')) this.focus();
    this.show();
    this.setPaused(false);
    this.sound();
  }

  store(): void { this.focus(); this.keep.emit(); }

  /** Keeps the keyboard working when the focused button is disabled or removed. */
  private focus(): void { this.dialog.nativeElement.focus(); }

  private show(): void {
    clearTimeout(this.next); this.guess = null;
    this.layers = [...this.layers.slice(-1), { visit: ++this.visits, scene: this.scene }];
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused; this.audio.pause(paused);
  }

  toggleSound(): void {
    this.muted = !this.muted;
    if (!this.muted) this.silencePlayer();
    this.audio.mute(this.muted);
  }

  answer(song: RecapSong): void {
    if (this.guess) return;
    this.focus();
    this.guess = song;
    const visit = this.visits;
    this.next = setTimeout(() => { if (visit === this.visits) this.go(this.index + 1); }, 3200);
  }

  press(event: PointerEvent): void {
    if (event.button || (event.target as Element).closest('button')) return;
    this.held = true; this.pressed = event.timeStamp; this.setPaused(true);
  }

  release(event: PointerEvent): void {
    if (!this.held) return;
    this.held = false; this.setPaused(false);
    // A short touch turns the page, a long one only stopped it.
    if (event.type === 'pointerup' && event.timeStamp - this.pressed < 300) this.go(this.index + (event.clientX < innerWidth * .3 ? -1 : 1));
  }

  @HostListener('document:visibilitychange') hidden(): void { if (document.hidden) this.setPaused(true); }

  key(event: KeyboardEvent): void {
    // The shortcuts of the player must not act behind the story.
    event.stopPropagation();
    const onButton = (event.target as Element).closest('button');
    if (event.key === 'ArrowRight') this.go(this.index + 1);
    else if (event.key === 'ArrowLeft') this.go(this.index - 1);
    else if (event.key === ' ' && !onButton) { event.preventDefault(); this.setPaused(!this.paused); }
    else if (event.key.toLowerCase() === 'm') this.toggleSound();
  }

  cover(song: RecapSong): string { return this.music.getPlaybackCoverUrl(recapTrack(this.music, song), song.nasPathId); }

  async share(): Promise<void> {
    if (this.sharing) return;
    this.focus();
    this.sharing = true;
    try {
      const say = (key: string) => this.translate.instant(key), year = this.year, canvas = document.createElement('canvas');
      drawCard(canvas, { title: say('RECAP.TITLE'), year: `${year.year}`, minutes: year.minutes.toLocaleString(this.locale), minutesLabel: say('RECAP.S_MINUTES'),
        persona: say(this.persona), songsLabel: say('RECAP.TOP_SONGS'), artistsLabel: say('RECAP.TOP_ARTISTS'),
        songs: year.topSongs.slice(0, 5).map(song => song.title), artists: year.topArtists.map(artist => artist.name) }, await this.picture());
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('empty picture')), 'image/png'));
      const file = new File([blob], `everload-${year.year}.png`, { type: 'image/png' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else this.download(file);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') this.notify.showToast('error', this.translate.instant('RECAP.TITLE'), this.translate.instant('RECAP.S_SHARE_FAILED'));
    } finally { this.sharing = false; }
  }

  private download(file: File): void {
    const url = URL.createObjectURL(file), link = document.createElement('a');
    link.href = url; link.download = file.name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private async picture(): Promise<ImageBitmap | null> {
    const song = this.year.topSongs[0], url = song && this.cover(song);
    if (!url) return null;
    try {
      const answer = await fetch(url, { signal: AbortSignal.timeout(6000) });
      return answer.ok ? await createImageBitmap(await answer.blob()) : null;
    } catch { return null; }
  }

  private get inRoom(): boolean { return !!this.music.remote; }

  private silencePlayer(): void {
    if (!this.music.mainPlayer.state.playing) return;
    this.resume = !this.inRoom;
    this.music.pauseHere();
  }

  private sound(): void {
    const song = this.scene.song;
    if (!song) return;
    const online = song.nasPathId === YTMUSIC_PATH_ID;
    this.audio.play(`${song.nasPathId}:${song.trackPath}`,
      online ? this.music.getYtMusicAudioUrl(song.trackPath) : this.music.getStreamUrl(song.nasPathId ?? 0, song.trackPath, recapTrack(this.music, song)));
  }

  private month(index: number, month: 'narrow' | 'long'): string { return new Date(2024, index, 15).toLocaleDateString(this.locale, { month }); }
}
