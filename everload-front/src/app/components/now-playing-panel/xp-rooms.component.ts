import { Component, OnInit } from '@angular/core';
import { RoomsService } from '../../services/rooms.service';
import { ModernRoomsComponent } from '../modern-layout/pages/rooms/modern-rooms.component';

/** The rooms of Modern inside a window of the desktop, with its colours. */
@Component({
  selector: 'app-xp-rooms', standalone: true, imports: [ModernRoomsComponent],
  template: `<div class="ml-shell xr"><app-modern-rooms></app-modern-rooms></div>`,
  styles: [`
    :host { display: block; flex: 1; min-height: 0; overflow: hidden; }
    .xr { display: flex; flex-direction: column; height: 100%; color-scheme: light; font-size: 14px;
      --color-white: #14284f; --color-black: #f2f6ff; --color-slate-400: #566a92; --color-slate-500: #8494b5; --color-indigo-400: #2b62d0;
      --ml-bg: #f2f6ff; --ml-main: #f2f6ff; --ml-panel: #dfe9fb; --ml-card: #e3ecfc; --ml-card-hover: #cfdef9; --ml-border: #b9cdf0;
      --ml-text: #14284f; --ml-muted: #566a92; --ml-faint: #8494b5; --ml-text-dim: #566a92; --ml-accent: #2b62d0; --ml-accent-strong: #1f4fb0;
      --ml-good: #2f8f3a; --ml-danger: #c23a2b; --ml-dialog: #f7faff; background: #f2f6ff; color: #14284f; }
    app-modern-rooms { flex: 1; min-height: 0; }
  `]
})
export class XpRoomsComponent implements OnInit {
  constructor(private readonly rooms: RoomsService) {}
  ngOnInit(): void { this.rooms.resume(); }
}
