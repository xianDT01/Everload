import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, Subscription, switchMap } from 'rxjs';
import { MusicService } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { fromRoomTrack, RoomCard, RoomSettings } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { RoomAmbienceComponent } from './room-ambience.component';
import { RoomAvatarComponent } from './room-avatar.component';
import { RoomChatComponent } from './room-chat.component';
import { RoomPartyComponent } from './room-party.component';
import { RoomQueueComponent } from './room-queue.component';
import { RoomStageComponent } from './room-stage.component';
import { RoomSummaryComponent } from './room-summary.component';

type Dialog = 'create' | 'settings' | 'invite' | 'people' | 'delete' | null;
type Tab = 'music' | 'queue' | 'chat';
const REFRESH_MS = 5000;

/** Rooms to listen together: the list on the left and, inside one, its music, chat and queue. */
@Component({
  selector: 'app-modern-rooms', standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, TranslateModule, RoomAvatarComponent, RoomStageComponent, RoomQueueComponent, RoomChatComponent, RoomAmbienceComponent, RoomSummaryComponent, RoomPartyComponent],
  templateUrl: './modern-rooms.component.html', styleUrls: ['./modern-rooms.component.css']
})
export class ModernRoomsComponent implements OnInit, OnDestroy {
  readonly emojis = ['🎧', '🎸', '🔥', '🌙', '🎉', '☕', '🪩', '🎮', '🌊', '🚗', '💿', '🐙'];
  cards: RoomCard[] = [];
  loaded = false;
  failed = false;
  dialog: Dialog = null;
  form: Required<RoomSettings> = this.blank();
  /** What the date field shows, in the time of this device. */
  when = '';
  tv = false;
  busy = false;
  tab: Tab = 'music';
  guest = '';
  guests: string[] = [];
  invited = new Set<string>();
  readonly guest$ = new Subject<string>();
  private timer?: ReturnType<typeof setInterval>;
  private readonly subs = new Subscription();

  constructor(public rooms: RoomsService, private readonly music: MusicService, private readonly notify: NotificationService,
    private readonly translate: TranslateService, private readonly host: ElementRef<HTMLElement>, private readonly route: ActivatedRoute, private readonly router: Router) {}

  ngOnInit(): void {
    this.refresh();
    // The page is kept alive behind the others: only ask while it can be seen.
    this.timer = setInterval(() => { if (this.host.nativeElement.isConnected && !document.hidden) this.refresh(); }, REFRESH_MS);
    // From a call or a shared address.
    this.subs.add(this.route.queryParamMap.subscribe(params => {
      const id = params.get('room');
      if (!id) return;
      void this.rooms.join(id);
      void this.router.navigate([], { relativeTo: this.route, queryParams: { room: null }, queryParamsHandling: 'merge', replaceUrl: true });
    }));
    this.subs.add(this.rooms.view$.pipe(map(view => view && `${view.id}:${view.members.length}:${view.current?.id}`), distinctUntilChanged())
      .subscribe(state => { if (!state) { this.dialog = null; this.tv = false; } if (this.loaded) this.refresh(); }));
    this.subs.add(this.guest$.pipe(map(query => query.trim()), debounceTime(250), distinctUntilChanged(),
      switchMap(query => query ? this.music.searchUsers(query).pipe(catchError(() => of([]))) : of([])))
      .subscribe(names => this.guests = names.filter(name => name !== this.rooms.me)));
  }

  ngOnDestroy(): void { clearInterval(this.timer); this.subs.unsubscribe(); }

  refresh(): void {
    this.rooms.list().subscribe({
      next: cards => { this.cards = cards; this.loaded = true; this.failed = false; },
      error: () => { this.loaded = true; this.failed = !this.cards.length; },
    });
  }

  enter(card: RoomCard): void { this.tab = 'music'; void this.rooms.join(card.id); }
  cover(card: RoomCard): string { return card.current ? this.music.getPlaybackCoverUrl(fromRoomTrack(card.current), card.current.nasPathId ?? 0) : ''; }
  byId(_: number, card: RoomCard): string { return card.id; }

  open(dialog: Dialog): void {
    const room = this.rooms.view;
    this.form = dialog === 'settings' && room ? { name: room.name, emoji: room.emoji, open: room.open, permanent: room.permanent,
      turns: !!room.turns, guess: !!room.guess, radio: !!room.radio, startsAt: room.startsAt ?? 0, weekly: !!room.weekly } : this.blank();
    this.when = this.form.startsAt ? this.toField(this.form.startsAt) : '';
    this.guest = ''; this.guests = []; this.invited.clear();
    this.guest$.next('');
    this.dialog = dialog;
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.rm-dialog input, .rm-dialog button')?.focus());
  }

  save(): void {
    const settings: RoomSettings = { ...this.form, name: this.form.name.trim(), startsAt: this.when ? new Date(this.when).getTime() : 0 };
    // An appointment that is already going on cannot be set again, only kept or removed.
    if (this.when && this.when === this.toField(this.rooms.view?.startsAt ?? 0) && this.dialog === 'settings') delete settings.startsAt;
    else if (this.when && settings.startsAt! <= Date.now()) { this.notify.showToast('warning', this.text('ROOMS.TITLE'), this.text('ROOMS.DATE_PAST')); return; }
    if (!settings.name || this.busy) return;
    this.busy = true;
    const failed = () => { this.busy = false; this.notify.showToast('error', this.text('ROOMS.TITLE'), this.text('ROOMS.FAILED')); };
    if (this.dialog === 'settings') {
      this.rooms.change(settings).subscribe({ next: () => { this.busy = false; this.dialog = null; }, error: failed });
    } else {
      this.rooms.create(settings).subscribe({
        next: card => { this.busy = false; this.dialog = null; this.enter(card); },
        error: error => error?.status === 409 ? (this.busy = false, this.notify.showToast('warning', this.text('ROOMS.TITLE'), this.text('ROOMS.TOO_MANY'))) : failed(),
      });
    }
  }

  invite(name: string): void {
    if (this.invited.has(name)) return;
    this.invited.add(name);
    this.rooms.invite(name).subscribe(sent => { if (!sent) this.invited.delete(name); });
  }

  remind(card: RoomCard): void {
    this.rooms.remind(card.id).subscribe({
      next: ({ reminded }) => {
        card.reminded = reminded;
        if (reminded) this.notify.showToast('success', card.name, this.text('ROOMS.REMIND_DONE'), 3000);
      },
      error: () => this.notify.showToast('error', this.text('ROOMS.TITLE'), this.text('ROOMS.FAILED')),
    });
  }

  date(card: { startsAt?: number | null }): string {
    return new Date(card.startsAt!).toLocaleString(this.translate.currentLang || undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  points(name: string): number { return this.rooms.view?.game?.points[name] ?? 0; }

  deleteRoom(): void { this.dialog = null; this.rooms.deleteRoom(); }

  private blank(): Required<RoomSettings> { return { name: '', emoji: '🎧', open: true, permanent: false, turns: false, guess: false, radio: false, startsAt: 0, weekly: false }; }
  private toField(time: number): string { return time ? new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : ''; }
  private text(key: string): string { return this.translate.instant(key); }
}
