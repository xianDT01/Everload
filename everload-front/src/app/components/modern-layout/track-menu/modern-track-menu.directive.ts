import { Directive, HostListener, Input, OnDestroy } from '@angular/core';
import { ModernTrackMenuService } from '../modern-track-menu.service';

/** Right click, or long press on touch screens, opens the queue actions of a song row. */
@Directive({ selector: '[mlTrackMenu]', standalone: true })
export class ModernTrackMenuDirective implements OnDestroy {
  @Input('mlTrackMenu') row: any;
  @Input('mlTrackMenuPath') pathId: number | null | undefined;
  private press?: ReturnType<typeof setTimeout>;
  private opened = false;

  constructor(private readonly menu: ModernTrackMenuService) {}

  ngOnDestroy(): void { clearTimeout(this.press); }

  @HostListener('contextmenu', ['$event'])
  onContextMenu(event: MouseEvent): void {
    if (this.menu.open(this.row, this.pathId, event.clientX, event.clientY)) event.preventDefault();
  }

  // iOS never fires contextmenu, so time the press.
  @HostListener('touchstart', ['$event'])
  onTouchStart(event: TouchEvent): void {
    clearTimeout(this.press);
    this.opened = false;
    const { clientX, clientY } = event.touches[0];
    this.press = setTimeout(() => { this.opened = this.menu.open(this.row, this.pathId, clientX, clientY); }, 550);
  }

  @HostListener('touchmove') @HostListener('touchcancel')
  onTouchMove(): void { clearTimeout(this.press); }

  @HostListener('touchend', ['$event'])
  onTouchEnd(event: TouchEvent): void {
    clearTimeout(this.press);
    if (this.opened && event.cancelable) event.preventDefault(); // Do not play the song on release.
    this.opened = false;
  }
}
