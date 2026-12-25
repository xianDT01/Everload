import { Component, Input, OnDestroy } from '@angular/core';
import { ModernLyricsSettingsService } from '../modern-lyrics-settings.service';

@Component({
  selector: 'app-modern-lyric-controls',
  templateUrl: './modern-lyric-controls.component.html',
  styleUrls: ['./modern-lyric-controls.component.css']
})
export class ModernLyricControlsComponent implements OnDestroy {
  @Input() path = '';
  /** Timing only makes sense for lyrics with timestamps. */
  @Input() synced = false;
  private delay?: ReturnType<typeof setTimeout>;
  private repeat?: ReturnType<typeof setInterval>;
  private held = false;

  constructor(public settings: ModernLyricsSettingsService) {}

  ngOnDestroy(): void { this.release(); }

  get offsetLabel(): string {
    const offset = this.settings.offset(this.path);
    return `${offset > 0 ? '+' : ''}${offset.toFixed(1)} s`;
  }

  /** One step per click; holding the button keeps going. */
  hold(seconds: number): void {
    this.release();
    this.held = false;
    this.delay = setTimeout(() => {
      this.held = true;
      this.repeat = setInterval(() => this.settings.nudge(this.path, seconds), 80);
    }, 400);
  }

  release(): void { clearTimeout(this.delay); clearInterval(this.repeat); }

  step(seconds: number): void {
    this.release();
    if (!this.held) this.settings.nudge(this.path, seconds);
    this.held = false;
  }
}
