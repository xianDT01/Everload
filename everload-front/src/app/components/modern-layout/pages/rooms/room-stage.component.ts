import { CommonModule } from '@angular/common';
import { Component, ElementRef, Input, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { catchError, distinctUntilChanged, map, of, Subscription, switchMap, tap } from 'rxjs';
import { MusicMetadataDto, MusicService } from '../../../../services/music.service';
import { fromRoomTrack, RoomReaction, RoomReveal } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { ChatSticker, chatSticker } from '../../../chat/chat-expression-catalog';
import { ExpressionPickerHostComponent } from '../../../chat/expression-picker-host.component';
import { stickerPlayer } from '../../../chat/sticker-player';
import { ModernCoverComponent } from '../../modern-cover.component';
import { activeLyricAt, LrcLine, parseLrc } from '../../modern-lyrics';
import { ModernLyricsSettingsService } from '../../modern-lyrics-settings.service';

interface FloatingReaction { key: number; sender: string; emoji?: string; image?: string; left: number; sway: number; echo: boolean; }
const MUTE_KEY = 'ev_room_mute_reactions';
const MAX_FLOATING = 30;

/** What is playing in the room: cover, lyrics, controls and the reactions that fly over it. */
@Component({
  selector: 'app-room-stage', standalone: true,
  imports: [CommonModule, MatIconModule, TranslateModule, ModernCoverComponent, ExpressionPickerHostComponent],
  templateUrl: './room-stage.component.html', styleUrls: ['./room-stage.component.css']
})
export class RoomStageComponent implements OnInit, OnDestroy {
  /** On a television: bigger and without buttons. */
  @Input() tv = false;
  reveal: RoomReveal | null = null;
  @ViewChild('lyrics') lyricsBox?: ElementRef<HTMLElement>;
  readonly quick = ['🔥', '😂', '❤️', '👏', '🤘', '😮', '💀'];
  track: MusicMetadataDto | null = null;
  cover = '';
  lines: LrcLine[] = [];
  activeLine = -1;
  elapsed = 0;
  floating: FloatingReaction[] = [];
  picking = false;
  muted = localStorage.getItem(MUTE_KEY) === '1';
  private sequence = 0;
  private echoedUntil = 0;
  private revealTimer?: ReturnType<typeof setTimeout>;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly subs = new Subscription();

  constructor(public rooms: RoomsService, private readonly music: MusicService, private readonly lyricsSettings: ModernLyricsSettingsService) {}

  ngOnInit(): void {
    this.subs.add(this.rooms.view$.pipe(
      map(view => view?.current ?? null),
      distinctUntilChanged((a, b) => a?.id === b?.id),
      tap(item => {
        this.track = item && fromRoomTrack(item.track);
        this.cover = this.track ? this.music.getPlaybackCoverUrl(this.track, this.track.nasPathId ?? 0) : '';
        this.lines = [];
        this.activeLine = -1;
        this.echoedUntil = this.rooms.view ? Math.max(0, this.rooms.sync.target(this.rooms.view)) : 0;
      }),
      switchMap(item => item ? this.music.getLyrics(item.track.nasPathId ?? 0, item.track.path, item.track.title,
        item.track.artist ?? '', item.track.duration, item.track.source).pipe(catchError(() => of(null))) : of(null)),
    ).subscribe(result => { this.lines = result?.lrc ? parseLrc(result.lrc) : []; this.tick(); }));
    this.subs.add(this.rooms.reactions$.subscribe(reaction => this.float(reaction)));
    this.subs.add(this.rooms.reveals$.subscribe(reveal => {
      this.reveal = reveal;
      clearTimeout(this.revealTimer);
      this.revealTimer = setTimeout(() => this.reveal = null, 9000);
    }));
    const clock = setInterval(() => this.tick(), 250);
    this.subs.add(() => clearInterval(clock));
  }

  ngOnDestroy(): void { this.subs.unsubscribe(); this.timers.forEach(clearTimeout); clearTimeout(this.revealTimer); }

  get duration(): number { return this.rooms.view?.current?.track.duration || 0; }
  get percent(): number { return this.duration ? Math.min(100, this.elapsed / this.duration * 100) : 0; }
  get silent(): boolean { return this.rooms.sync.pausedHere || this.rooms.sync.waitingForTouch; }
  get votedSkip(): boolean { return !!this.rooms.view?.skipVotes.includes(this.rooms.me); }

  /** Everybody except oneself. */
  get suspects(): string[] { return this.rooms.view?.game?.suspects.filter(name => name !== this.rooms.me) ?? []; }
  get canGuess(): boolean { const view = this.rooms.view; return !!view?.game && view.current?.addedBy === null; }

  toggle(): void { const view = this.rooms.view!; if (view.paused || this.silent) this.rooms.play(); else this.rooms.pause(); }
  seek(event: Event): void { this.rooms.seek(Number((event.target as HTMLInputElement).value)); }
  react(emoji: string): void { this.rooms.react('TEXT', emoji); }
  reactSticker(sticker: ChatSticker): void { this.picking = false; this.rooms.react('STICKER', sticker.id); }
  toggleMute(): void {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.muted) stickerPlayer.stop();
  }

  time(seconds: number): string {
    const whole = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  }
  byKey(_: number, item: FloatingReaction): number { return item.key; }

  private tick(): void {
    const view = this.rooms.view;
    if (!view?.current) { this.elapsed = 0; return; }
    const elapsed = Math.max(0, this.rooms.sync.target(view));
    this.elapsed = this.duration ? Math.min(elapsed, this.duration) : elapsed;
    this.playEchoes();
    const line = activeLyricAt(this.lines, this.elapsed + this.lyricsSettings.offset(this.track?.path));
    if (line === this.activeLine) return;
    this.activeLine = line;
    requestAnimationFrame(() => {
      const box = this.lyricsBox?.nativeElement;
      const element = box?.children[Math.max(0, line)] as HTMLElement | undefined;
      if (box && element) box.scrollTo({ top: element.offsetTop - (box.clientHeight - element.offsetHeight) / 2, behavior: this.calm(box) ? 'auto' : 'smooth' });
    });
  }

  /** The reactions of other times come back in their second. */
  private playEchoes(): void {
    const { itemId, list } = this.rooms.echoes;
    const from = this.echoedUntil;
    this.echoedUntil = this.elapsed;
    // After a jump, or a while in the background, they would all come at once.
    if (itemId !== this.rooms.view?.current?.id || this.elapsed <= from || this.elapsed - from > 3) return;
    for (const echo of list) if (echo.second > from && echo.second <= this.elapsed) this.float(echo, true);
  }

  private calm(box: HTMLElement): boolean {
    return !!box.closest('.ml-reduced-motion') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private float(reaction: RoomReaction, echo = false): void {
    const sticker = reaction.type === 'STICKER' ? chatSticker(reaction.content) : undefined;
    if (reaction.type === 'STICKER' && !sticker) return;
    const key = ++this.sequence;
    if (sticker?.sound && !this.muted && !echo) stickerPlayer.toggle(`room-${key}`, this.rooms.media(sticker.sound)!);
    if (this.floating.length >= MAX_FLOATING) this.floating.shift();
    this.floating.push({
      key, echo, sender: reaction.sender, left: 8 + Math.random() * 80, sway: Math.random() * 60 - 30,
      emoji: sticker ? undefined : reaction.content, image: this.rooms.media(sticker?.src) ?? undefined,
    });
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.floating = this.floating.filter(item => item.key !== key);
    }, 3600);
    this.timers.add(timer);
  }
}
