import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { MusicService } from '../../../services/music.service';
import { NotificationService, ToastNotification } from '../../../services/notification.service';
import { ModernStateService } from '../modern-state.service';
import { ModernNoticesService, Notice } from './modern-notices.service';

/** The notice of the last action over the player bar, and those of rooms, chat and the server in the corner. */
@Component({
  selector: 'app-modern-notices',
  templateUrl: './modern-notices.component.html',
  styleUrls: ['./modern-notices.component.css']
})
export class ModernNoticesComponent implements OnInit, OnDestroy {
  readonly badges: Record<Notice['kind'], string> = { playlist: '', queue: 'queue_music', heart: 'heart_broken', removed: 'remove', error: 'priority_high', done: 'undo' };
  readonly icons: Record<ToastNotification['type'], string> = { success: 'check', error: 'priority_high', warning: 'priority_high', info: 'notifications' };
  brokenCover = '';
  private sub?: Subscription;

  constructor(public readonly notices: ModernNoticesService, public readonly toasts: NotificationService, private readonly music: MusicService,
    private readonly state: ModernStateService, private readonly router: Router) {}

  ngOnInit(): void { this.sub = this.music.favoriteChanges$.subscribe(change => this.notices.favorite(change)); }
  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  openList(id: number): void {
    this.notices.close();
    this.state.closeFullscreen();
    this.router.navigate(['/modern/playlists'], { queryParams: { playlist: id } });
  }

  enterRoom(toast: ToastNotification): void {
    this.toasts.dismissToast(toast.id);
    this.router.navigate(['/modern/rooms'], { queryParams: { room: toast.roomId } });
  }

  replyToChat(toast: ToastNotification): void {
    this.toasts.dismissToast(toast.id);
    this.router.navigate(['/chat'], { queryParams: { group: toast.chatGroupId } });
  }

  byId(_: number, toast: ToastNotification): string { return toast.id; }
}
