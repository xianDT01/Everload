import { Component, Input, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { NotificationService, ToastNotification } from '../../services/notification.service';
import { ModernNoticesService, NOTICE_BADGES, toastIcon } from '../modern-layout/notices/modern-notices.service';
import { Router } from '@angular/router';

@Component({
  selector: 'app-notification-toast',
  templateUrl: './notification-toast.component.html',
  styleUrls: ['./notification-toast.component.css']
})
export class NotificationToastComponent implements OnInit, OnDestroy {
  @Input() islandActive = false;
  toasts: ToastNotification[] = [];
  readonly badges = NOTICE_BADGES;
  readonly icon = toastIcon;
  brokenCover = '';
  private sub!: Subscription;

  constructor(private readonly notificationService: NotificationService, private readonly router: Router,
    public readonly notices: ModernNoticesService) {}

  ngOnInit(): void {
    this.sub = this.notificationService.toasts$.subscribe(toasts => {
      this.toasts = toasts;
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  dismiss(id: string): void {
    this.notificationService.dismissToast(id);
  }

  byId(_: number, toast: ToastNotification): string { return toast.id; }

  enterRoom(room: string, toastId: string): void {
    this.notificationService.dismissToast(toastId);
    this.router.navigate(['/modern/rooms'], { queryParams: { room } });
  }

  replyToChat(groupId: number, toastId: string): void {
    this.notificationService.dismissToast(toastId);
    this.router.navigate(['/chat'], { queryParams: { group: groupId } });
  }
}
