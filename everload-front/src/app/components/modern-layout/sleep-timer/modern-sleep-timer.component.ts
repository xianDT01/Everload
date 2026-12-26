import { Component, ElementRef, HostListener, Input } from '@angular/core';
import { SleepTimerService } from '../sleep-timer.service';

@Component({
  selector: 'app-modern-sleep-timer',
  templateUrl: './modern-sleep-timer.component.html',
  styleUrls: ['./modern-sleep-timer.component.css']
})
export class ModernSleepTimerComponent {
  @Input() align: 'right' | 'center' = 'right';
  readonly options = [5, 10, 15, 30, 45, 60];
  open = false;

  constructor(public timer: SleepTimerService, private readonly host: ElementRef<HTMLElement>) {}

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (this.open && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  @HostListener('document:keydown.escape')
  close(): void { this.open = false; }

  minutes(value: number): void { this.timer.startMinutes(value); this.close(); }
  afterTrack(): void { this.timer.stopAfterTrack(); this.close(); }
  off(): void { this.timer.cancel(); this.close(); }

  isMinutes(value: number): boolean {
    const state = this.timer.state;
    return state.mode === 'minutes' && state.minutes === value;
  }

  fmt(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
