import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { NotificationService, ToastNotification } from '../../../services/notification.service';
import { ModernStateService } from '../modern-state.service';
import { ModernNoticesService, NOTICE_BADGES, toastIcon } from './modern-notices.service';

/** The notice of the last action over the player bar, and those of rooms, chat and the server in the corner. */
@Component({
  selector: 'app-modern-notices',
  templateUrl: './modern-notices.component.html',
  styleUrls: ['./modern-notices.component.css']
})
export class ModernNoticesComponent {
  readonly badges = NOTICE_BADGES;
  readonly icon = toastIcon;
  brokenCover = '';

  constructor(public readonly notices: ModernNoticesService, public readonly toasts: NotificationService,
    private readonly state: ModernStateService, private readonly router: Router) {}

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
