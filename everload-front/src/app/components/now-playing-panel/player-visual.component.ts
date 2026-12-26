import { AfterViewInit, Component, ElementRef, Input, NgZone, OnDestroy, ViewChild } from '@angular/core';
import { MusicService } from '../../services/music.service';

export type VisualMode = 'bars' | 'mist' | 'wave' | 'swirl';
export const VISUAL_MODES: VisualMode[] = ['bars', 'mist', 'wave', 'swirl'];

/** The music drawn on a canvas. It rests when nothing sounds. */
@Component({
  selector: 'app-player-visual', standalone: true, template: `<canvas #canvas aria-hidden="true"></canvas>`,
  styles: [`:host{display:block;overflow:hidden;min-height:0} canvas{display:block;width:100%;height:100%}`]
})
export class PlayerVisualComponent implements AfterViewInit, OnDestroy {
  @Input() set mode(mode: VisualMode) { this.kind = mode; this.levels = []; this.peaks = []; this.fresh = true; }
  @Input() color = '#4aa3ff';
  /** How wide each bar is, in pixels. */
  @Input() bar = 8;
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLCanvasElement>;
  private kind: VisualMode = 'bars';
  private levels: number[] = [];
  private peaks: number[] = [];
  private fresh = true;
  private quiet = 0;
  private last = 0;
  private frame = 0;
  private readonly pace = matchMedia('(prefers-reduced-motion: reduce)').matches ? 120 : 16;

  constructor(private readonly music: MusicService, private readonly zone: NgZone) {}
  ngAfterViewInit(): void { this.zone.runOutsideAngular(() => this.tick(0)); }
  ngOnDestroy(): void { cancelAnimationFrame(this.frame); }

  private tick(time: number): void {
    this.frame = requestAnimationFrame(next => this.tick(next));
    if (document.hidden || time - this.last < this.pace) return;
    const playing = !!this.music.mainPlayer.state?.playing;
    this.quiet = playing ? 0 : this.quiet + 1;
    if (this.quiet > 90 && !this.fresh && !this.resized()) return; // Everything has already fallen.
    this.last = time; this.draw(time, playing); this.fresh = false;
  }

  private resized(): boolean {
    const own = this.canvas.nativeElement, scale = Math.min(2, devicePixelRatio || 1), width = Math.round(own.clientWidth * scale), height = Math.round(own.clientHeight * scale);
    if (own.width === width && own.height === height) return false;
    own.width = width; own.height = height;
    return true;
  }

  private draw(time: number, playing: boolean): void {
    this.resized();
    const own = this.canvas.nativeElement, paint = own.getContext('2d'), width = own.clientWidth, height = own.clientHeight;
    if (!paint || !width || !height) return;
    paint.setTransform(own.width / width, 0, 0, own.height / height, 0, 0);
    if (this.kind === 'wave') this.wave(paint, width, height, playing);
    else if (this.kind === 'swirl') this.swirl(paint, width, height, time, playing);
    else this.bars(paint, width, height, playing);
  }

  /** Loudness of each band from low to high, spread as the ear hears it. */
  private measure(count: number, playing: boolean): void {
    const data = playing ? this.music.mainPlayer.getFrequencyData() : null;
    for (let i = 0; i < count; i++) {
      let level = 0;
      if (data?.length) {
        const from = Math.floor(Math.pow(i / count, 1.9) * data.length * .72), to = Math.max(from + 1, Math.floor(Math.pow((i + 1) / count, 1.9) * data.length * .72));
        for (let at = from; at < to; at++) level = Math.max(level, data[at] / 255);
      }
      const before = this.levels[i] || 0;
      this.levels[i] = level > before ? level : Math.max(level, before - .035);
      this.peaks[i] = Math.max(this.levels[i], (this.peaks[i] || 0) - .009);
    }
  }

  private bars(paint: CanvasRenderingContext2D, width: number, height: number, playing: boolean): void {
    const count = Math.max(4, Math.floor(width / (this.bar + 1))), step = width / count;
    this.measure(count, playing);
    paint.clearRect(0, 0, width, height);
    if (this.kind === 'mist') {
      const glow = paint.createLinearGradient(0, height, 0, 0);
      glow.addColorStop(0, this.color); glow.addColorStop(1, '#fff');
      for (const [grow, alpha] of [[1, .25], [.8, .35], [.55, .7]]) {
        paint.globalAlpha = alpha; paint.fillStyle = glow; paint.beginPath(); paint.moveTo(0, height);
        for (let i = 0; i <= count; i++) paint.lineTo(i * step, height - (this.levels[Math.min(i, count - 1)] || 0) * height * .92 * grow);
        paint.lineTo(width, height); paint.fill();
      }
      paint.globalAlpha = 1;
      return;
    }
    for (let i = 0; i < count; i++) {
      const tall = this.levels[i] * (height - 4);
      paint.fillStyle = this.color; paint.fillRect(i * step, height - tall, step - 1, tall);
      paint.fillStyle = '#ffffffd9'; if (this.peaks[i] > .01) paint.fillRect(i * step, height - this.peaks[i] * (height - 4) - 3, step - 1, 2);
    }
  }

  private wave(paint: CanvasRenderingContext2D, width: number, height: number, playing: boolean): void {
    const data = playing ? this.music.mainPlayer.getTimeDomainData() : null;
    paint.clearRect(0, 0, width, height); paint.strokeStyle = this.color; paint.lineWidth = 1.5; paint.beginPath();
    for (let x = 0; x <= width; x++) {
      const y = height / 2 + (data?.length ? (data[Math.min(data.length - 1, Math.floor(x / width * data.length))] - 128) / 128 : 0) * height * .46;
      if (x) paint.lineTo(x, y); else paint.moveTo(x, y);
    }
    paint.stroke();
  }

  /** Coloured threads that turn around the centre and leave a trail. */
  private swirl(paint: CanvasRenderingContext2D, width: number, height: number, time: number, playing: boolean): void {
    this.measure(24, playing);
    paint.globalCompositeOperation = 'source-over'; paint.fillStyle = this.fresh ? '#000' : 'rgba(0,0,0,.07)'; paint.fillRect(0, 0, width, height);
    paint.globalCompositeOperation = 'lighter';
    const reach = Math.min(width, height) * .46, turn = time / 5200;
    for (let arm = 0; arm < 6; arm++) {
      paint.strokeStyle = `hsla(${(time / 45 + arm * 52) % 360},90%,58%,.5)`; paint.lineWidth = 1 + this.levels[arm] * 3; paint.beginPath();
      for (let i = 0; i <= 40; i++) {
        const along = i / 40, angle = turn * (arm % 2 ? -1 : 1) + arm * Math.PI / 3 + along * (2.4 + Math.sin(time / 3100 + arm) * 1.6);
        const far = reach * along * (.35 + this.levels[Math.floor(along * 23)] * .95) * (width > height ? 1.25 : 1);
        const x = width / 2 + Math.cos(angle) * far * 1.3, y = height / 2 + Math.sin(angle) * far;
        if (i) paint.lineTo(x, y); else paint.moveTo(x, y);
      }
      paint.stroke();
    }
    paint.globalCompositeOperation = 'source-over';
  }
}
