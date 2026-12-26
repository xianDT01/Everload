import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { filter, take, takeUntil, timer } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { RoomsService } from '../../../../services/rooms.service';

/** Reminder in the sidebar of the room the person is in, from any page. */
@Component({
  selector: 'app-room-badge', standalone: true, imports: [CommonModule, RouterModule, TranslateModule],
  template: `
    <div class="rb" *ngIf="rooms.view$ | async as room">
      <a routerLink="/modern/rooms" [title]="room.name">
        <span class="rb-emoji">{{ room.emoji }}<i [class.off]="rooms.offline$ | async"></i></span>
        <span class="rb-text"><strong>{{ room.name }}</strong><small>{{ ((rooms.offline$ | async) ? 'ROOMS.RECONNECTING' : 'ROOMS.CONNECTED') | translate: { count: room.members.length } }}</small></span>
      </a>
      <button type="button" class="rb-leave" (click)="leave()" [title]="'ROOMS.LEAVE' | translate" [attr.aria-label]="'ROOMS.LEAVE' | translate">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h8v2H7v12h6v2H5V4Zm11.6 4.4L20.2 12l-3.6 3.6-1.4-1.4 1.2-1.2H10v-2h6.4l-1.2-1.2 1.4-1.4Z"/></svg>
      </button>
    </div>`,
  styles: [`
    .rb { display: flex; align-items: center; gap: 4px; margin: 8px 0; padding: 6px; border: 1px solid color-mix(in srgb, var(--ml-good) 34%, transparent); border-radius: 12px; background: color-mix(in srgb, var(--ml-good) 9%, transparent); }
    a { display: flex; flex: 1; min-width: 0; align-items: center; gap: 8px; color: var(--ml-text); text-decoration: none; }
    .rb-emoji { position: relative; flex: none; width: 28px; font-size: 20px; line-height: 28px; text-align: center; }
    i { position: absolute; right: 0; bottom: 0; width: 8px; height: 8px; border: 2px solid var(--ml-bg); border-radius: 50%; background: var(--ml-good); }
    i.off { background: var(--ml-danger); }
    .rb-text { min-width: 0; }
    strong, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    strong { font-size: 12px; } small { color: var(--ml-muted); font-size: 11px; }
    .rb-leave { flex: none; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ml-muted); cursor: pointer; }
    button:hover { background: var(--ml-card-hover); color: var(--ml-danger); }
    svg { width: 18px; height: 18px; fill: currentColor; }
    :host-context(.ms-collapsed) .rb-text, :host-context(.ms-collapsed) .rb-leave { display: none; }
    :host-context(.ms-collapsed) a { justify-content: center; }
    @media (max-width: 760px) { .rb-text, .rb-leave { display: none; } a { justify-content: center; } }
  `]
})
export class RoomBadgeComponent {
  constructor(public rooms: RoomsService, private readonly router: Router) {}

  leave(): void {
    // The summary of the evening is shown on the page of the rooms.
    this.rooms.summary$.pipe(filter(summary => !!summary), take(1), takeUntil(timer(5000))).subscribe(() => void this.router.navigate(['/modern/rooms']));
    this.rooms.leave();
  }
}
