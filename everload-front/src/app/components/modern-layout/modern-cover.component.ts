import { CommonModule } from '@angular/common';
import { Component, Input, OnChanges } from '@angular/core';
import { ModernAppearanceService } from './modern-appearance.service';

interface CoverFrame { id: number; src: string; }

@Component({
  selector: 'app-modern-cover',
  standalone: true,
  imports: [CommonModule],
  template: `
    <img *ngIf="previous" class="mc-previous" [src]="previous.src" alt="" aria-hidden="true" />
    <ng-container *ngFor="let frame of frames; trackBy: frameId">
      <img class="mc-current" [src]="frame.src" alt="" [class.mc-ready]="loadedId === frame.id"
        [class.mc-failed]="failed" (load)="loaded(frame)" (error)="errored(frame)"
        (animationend)="finished(frame)" (animationcancel)="finished(frame)" />
    </ng-container>`,
  styles: [`
    :host { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; border-radius: inherit; }
    img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
    .mc-current { opacity: 0; }
    .mc-current.mc-ready { animation: modern-cover-in 560ms cubic-bezier(.2,.7,.2,1) both; }
    .mc-current.mc-failed { visibility: hidden; }
    @keyframes modern-cover-in { from { opacity: 0; transform: scale(1.035); } to { opacity: 1; transform: scale(1); } }
    :host-context(.ml-reduced-motion) .mc-current.mc-ready { animation: none; opacity: 1; }
    :host-context(.ml-reduced-motion) .mc-previous { display: none; }
    @media (prefers-reduced-motion: reduce) { .mc-current.mc-ready { animation: none; opacity: 1; } .mc-previous { display: none; } }
  `]
})
export class ModernCoverComponent implements OnChanges {
  @Input() src: string | null = null;
  frames: CoverFrame[] = [];
  previous?: CoverFrame;
  loadedId = 0;
  failed = false;
  private visible?: CoverFrame;
  private sequence = 0;

  constructor(private readonly appearance: ModernAppearanceService) {}

  ngOnChanges(): void {
    this.previous = this.src ? this.visible : undefined;
    this.frames = this.src ? [{ id: ++this.sequence, src: this.src }] : [];
    this.loadedId = 0;
    this.failed = false;
    if (!this.src) this.visible = undefined;
  }

  frameId(_index: number, frame: CoverFrame): number { return frame.id; }

  loaded(frame: CoverFrame): void {
    if (frame.id !== this.frames[0]?.id || this.failed) return;
    this.visible = frame;
    this.loadedId = frame.id;
    if (this.appearance.value.reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.previous = undefined;
    }
  }

  finished(frame: CoverFrame): void {
    if (frame.id === this.loadedId) this.previous = undefined;
  }

  errored(frame: CoverFrame): void {
    if (frame.id !== this.frames[0]?.id) return;
    this.failed = true;
    this.visible = this.previous = undefined;
  }
}
