import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { ModernTrackMenuService, TrackMenu } from '../modern-track-menu.service';

const WIDTH = 220;
const HEIGHT = 130;

@Component({
  selector: 'app-modern-track-menu',
  templateUrl: './modern-track-menu.component.html',
  styleUrls: ['./modern-track-menu.component.css']
})
export class ModernTrackMenuComponent implements OnInit, OnDestroy {
  @ViewChild('first') first?: ElementRef<HTMLButtonElement>;
  menu: TrackMenu | null = null;
  left = 0;
  top = 0;
  private sub?: Subscription;
  private opener: HTMLElement | null = null;

  constructor(public actions: ModernTrackMenuService) {}

  ngOnInit(): void {
    this.sub = this.actions.menu$.subscribe(menu => {
      if (menu) {
        this.opener = document.activeElement as HTMLElement | null;
        this.left = Math.max(8, Math.min(menu.x, window.innerWidth - WIDTH - 8));
        this.top = Math.max(8, Math.min(menu.y, window.innerHeight - HEIGHT - 8));
        setTimeout(() => this.first?.nativeElement.focus({ preventScroll: true }));
      } else if (this.menu) {
        this.opener?.focus?.({ preventScroll: true });
      }
      this.menu = menu;
    });
  }

  ngOnDestroy(): void { this.sub?.unsubscribe(); this.actions.close(); }

  @HostListener('document:keydown.escape')
  @HostListener('window:resize')
  close(): void { this.actions.close(); }
}
