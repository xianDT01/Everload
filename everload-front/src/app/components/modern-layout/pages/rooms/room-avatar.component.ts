import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RoomsService } from '../../../../services/rooms.service';

@Component({
  selector: 'app-room-avatar', standalone: true, imports: [CommonModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span aria-hidden="true">{{ name.charAt(0) }}</span><img *ngIf="url && !broken" [src]="rooms.media(url)" alt="" (error)="broken = true" />`,
  styles: [`
    :host { position: relative; flex: none; display: grid; place-items: center; width: var(--avatar, 28px); height: var(--avatar, 28px); overflow: hidden; border-radius: 50%; background: color-mix(in srgb, var(--ml-accent) 34%, var(--ml-bg)); color: var(--ml-text); font-size: calc(var(--avatar, 28px) * .42); font-weight: 700; text-transform: uppercase; }
    img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  `]
})
export class RoomAvatarComponent {
  @Input() name = '';
  @Input() url?: string | null;
  broken = false;
  constructor(public rooms: RoomsService) {}
}
