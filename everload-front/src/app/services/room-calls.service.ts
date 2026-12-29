import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { wantsNotice } from './notice-preferences';
import { NotificationDto, NotificationService } from './notification.service';

const EVERY_MS = 60_000;
/** The appointment is long gone after this. */
const OLD_MS = 3_600_000;

/** Tells the person, wherever they are in the app, that a room they are waiting for is about to start. */
@Injectable({ providedIn: 'root' })
export class RoomCallsService {
  private timer?: ReturnType<typeof setInterval>;
  private readonly seen = new Set<number>();

  constructor(private readonly notifications: NotificationService, private readonly router: Router) {}

  start(): void {
    this.stop();
    this.check();
    this.timer = setInterval(() => this.check(), EVERY_MS);
  }

  stop(): void { clearInterval(this.timer); this.seen.clear(); }

  check(): void {
    if (!wantsNotice('rooms')) return;
    this.notifications.getNotifications().subscribe({
      next: list => list.filter(call => call.type === 'ROOM' && !call.read && !this.seen.has(call.id)).forEach(call => this.tell(call)),
      error: () => undefined,
    });
  }

  private tell(call: NotificationDto): void {
    this.seen.add(call.id);
    this.notifications.markRead(call.id).subscribe({ error: () => undefined });
    if (Date.now() - new Date(call.createdAt).getTime() > OLD_MS) return;
    const room = new URLSearchParams(call.actionUrl?.split('?')[1]).get('room') ?? undefined;
    this.notifications.showToast('info', call.title, call.message, 30_000, undefined, undefined, room);
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const notice = new Notification(call.title, { body: call.message, tag: `room-${room}`, icon: '/icons/icon-192x192.png' });
      notice.onclick = () => { window.focus(); notice.close(); void this.router.navigate(['/modern/rooms'], { queryParams: { room } }); };
    } catch { /* Some phones only allow them from a service worker. */ }
  }
}
