import { CommonModule } from '@angular/common';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, HostBinding, Input, NgZone, OnChanges, OnDestroy, SimpleChanges, ViewChild } from '@angular/core';

/** Where the needle rests for each step: parked, three points across the record, and the last groove. */
const ARM = [0, 17, 23.5, 30, 36];
const FIRST_GROOVE = 16.5, LAST_GROOVE = 37;
const FULL_SPEED = 200; // 33⅓ rpm in degrees per second

/**
 * The turntable that follows the whole wizard. The needle is the progress bar, the label carries
 * the name of the owner, the lights are the connected services and, at the end, it really plays.
 */
@Component({
  selector: 'app-setup-deck', standalone: true, imports: [CommonModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="plinth" aria-hidden="true">
      <div class="platter">
        <div class="disc" #disc (pointerdown)="grab($event)">
          <svg viewBox="0 0 200 200">
            <defs><path id="deck-ring" d="M100 100m-27 0a27 27 0 1 1 54 0a27 27 0 1 1-54 0"/></defs>
            <circle class="vinyl" cx="100" cy="100" r="99"/>
            <circle *ngFor="let r of grooves" class="groove" cx="100" cy="100" [attr.r]="r"/>
            <circle *ngFor="let r of gaps" class="gap" cx="100" cy="100" [attr.r]="r"/>
            <circle class="label" cx="100" cy="100" r="36"/>
            <circle class="label-line" cx="100" cy="100" r="32.5"/>
            <text class="ring"><textPath href="#deck-ring" startOffset="25%">EVERLOAD · 33⅓</textPath></text>
            <text class="owner" x="100" y="92" [attr.textLength]="shortOwner.length > 9 ? 44 : null" lengthAdjust="spacingAndGlyphs">{{ shortOwner }}</text>
            <text class="detail" x="100" y="117">{{ detail }}</text>
            <circle class="hole" cx="100" cy="100" r="2.6"/>
          </svg>
        </div>
        <div class="sheen"></div>
      </div>
      <svg class="arm" viewBox="0 0 100 100" [style.--arm.deg]="arm">
        <circle class="base" cx="89" cy="17" r="7"/>
        <g class="swing" [class.live]="audioRunning"><path class="weight" d="M86 4h6v8h-6z"/><path class="tube" d="M89 9V62l-1.6 6"/><path class="head" d="M85.2 66.4l4.6 1.2-1.9 7.3-4.6-1.2z"/></g>
        <circle class="pivot" cx="89" cy="17" r="3"/>
      </svg>
      <div class="lights"><span *ngFor="let light of lights" [class.on]="light.on"><i></i>{{ light.name }}</span></div>
      <div class="power" [class.on]="step > 1"><i></i></div>
    </div>`,
  styleUrls: ['./setup-deck.component.css']
})
export class SetupDeckComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() step = 1;
  @Input() owner = '';
  @Input() detail = '';
  @Input() lights: { name: string; on: boolean }[] = [];
  /** Set while the first song of the library is playing. */
  @Input() audio: HTMLAudioElement | null = null;
  @HostBinding('class.playing') get audioRunning(): boolean { return !!this.audio; }
  @ViewChild('disc') disc!: ElementRef<HTMLElement>;
  readonly grooves = Array.from({ length: 27 }, (_, i) => 40 + i * 2.15);
  readonly gaps = [52, 67, 83];
  private angle = 0;
  private speed = 0;
  private last = 0;
  private frame = 0;
  private held: { x: number; y: number; from: number; at: number } | null = null;
  private readonly still = matchMedia('(prefers-reduced-motion:reduce)').matches;

  constructor(private readonly zone: NgZone, private readonly host: ElementRef<HTMLElement>) {}

  get shortOwner(): string { return (this.owner || 'EverLoad').slice(0, 16); }
  get arm(): number { return this.audio ? FIRST_GROOVE : ARM[Math.min(this.step, 5) - 1]; }

  ngAfterViewInit(): void { this.run(); }
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['audio'] && !this.audio) this.host.nativeElement.style.removeProperty('--track');
    if (this.disc) this.run();
  }
  ngOnDestroy(): void { cancelAnimationFrame(this.frame); this.release(); }

  private get target(): number {
    if (this.audio) return FULL_SPEED;
    return this.step > 1 ? 24 : 0;
  }
  private run(): void {
    if (this.still || this.frame) return;
    this.last = performance.now();
    this.zone.runOutsideAngular(() => { this.frame = requestAnimationFrame(now => this.turn(now)); });
  }
  private turn(now: number): void {
    const time = Math.min(.05, Math.max(0, now - this.last) / 1000);
    this.last = now; this.frame = 0;
    if (!this.held) {
      this.speed += (this.target - this.speed) * Math.min(1, time * 2.6);
      this.angle = (this.angle + this.speed * time) % 360;
    }
    this.disc.nativeElement.style.transform = `rotate(${this.angle.toFixed(2)}deg)`;
    if (this.audio) this.followSong(this.audio);
    if (this.target || this.held || Math.abs(this.speed) > .4) this.frame = requestAnimationFrame(next => this.turn(next));
  }
  /** The pitch follows the platter, so the song winds up like on a real turntable. */
  private followSong(audio: HTMLAudioElement): void {
    const rate = Math.min(1.6, Math.max(.35, Math.abs(this.speed) / FULL_SPEED));
    const wanted = rate > .97 && rate < 1.03 ? 1 : Math.round(rate * 50) / 50;
    if (audio.playbackRate !== wanted) audio.playbackRate = wanted;
    const done = audio.duration > 0 && Number.isFinite(audio.duration) ? audio.currentTime / audio.duration : 0;
    this.host.nativeElement.style.setProperty('--track', `${(FIRST_GROOVE + (LAST_GROOVE - FIRST_GROOVE) * done).toFixed(2)}deg`);
  }

  grab(event: PointerEvent): void {
    if (this.still || event.button) return;
    const box = this.disc.nativeElement.parentElement!.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    this.held = { x, y, from: Math.atan2(event.clientY - y, event.clientX - x), at: performance.now() };
    this.speed = 0;
    this.zone.runOutsideAngular(() => {
      window.addEventListener('pointermove', this.drag); window.addEventListener('pointerup', this.release); window.addEventListener('pointercancel', this.release);
    });
    this.run();
  }
  private readonly drag = (event: PointerEvent) => {
    if (!this.held) return;
    const now = performance.now(), to = Math.atan2(event.clientY - this.held.y, event.clientX - this.held.x);
    let turned = (to - this.held.from) * 180 / Math.PI;
    if (turned > 180) turned -= 360; else if (turned < -180) turned += 360;
    this.angle += turned;
    this.speed = Math.max(-900, Math.min(900, turned / Math.max(.008, (now - this.held.at) / 1000)));
    this.held.from = to; this.held.at = now;
  };
  private readonly release = () => {
    if (this.held && performance.now() - this.held.at > 90) this.speed = 0;
    this.held = null;
    window.removeEventListener('pointermove', this.drag); window.removeEventListener('pointerup', this.release); window.removeEventListener('pointercancel', this.release);
  };
}
