import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { RoomsService } from '../../services/rooms.service';

/** Message that invites to a listening room. */
@Component({
  selector: 'app-room-invite', standalone: true, imports: [CommonModule, TranslateModule],
  template: `
    <small>{{ (own ? 'ROOMS.INVITATION_SENT' : 'ROOMS.INVITATION') | translate }}</small>
    <strong>{{ name }}</strong>
    <button type="button" [disabled]="busy" (click)="enter()">{{ ((rooms.view$ | async)?.id === roomId ? 'ROOMS.INSIDE_NOW' : 'ROOMS.JOIN') | translate }}</button>`,
  styles: [`
    :host { display: grid; gap: 4px; min-width: 200px; max-width: 280px; padding: 12px 14px; border: 1px solid rgba(127, 127, 127, .35); border-radius: 14px; background: rgba(127, 127, 127, .14); }
    small { opacity: .75; font-size: 11px; } strong { overflow-wrap: anywhere; font-size: 15px; }
    button { margin-top: 6px; padding: 8px; border: 0; border-radius: 10px; background: #2f8f5b; color: #fff; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; } button:disabled { opacity: .5; }
  `]
})
export class RoomInviteComponent {
  @Input() name = '';
  @Input() roomId = '';
  @Input() own = false;
  /** The chat window of the Windows desktop stays where it is. */
  @Input() stay = false;
  busy = false;

  constructor(public rooms: RoomsService, private readonly router: Router) {}

  async enter(): Promise<void> {
    this.busy = true;
    const inside = await this.rooms.join(this.roomId);
    this.busy = false;
    if (inside && !this.stay) void this.router.navigate(['/modern/rooms']);
  }
}
