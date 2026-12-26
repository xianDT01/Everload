import { AfterViewInit, Component, ElementRef, Input, NgZone, OnDestroy, ViewChild } from '@angular/core';
import { MusicService } from '../../../services/music.service';
import { EQ_LIMIT_DB, eqResponse, SOUND_EFFECTS } from '../../../services/audio-studio';
import { ModernAppearanceService } from '../modern-appearance.service';
import { EQ_PRESETS, ModernEqualizerService } from './modern-equalizer.service';

const LOW = 20, HIGH = 20000;
/** Position of a frequency in the chart, from 0 to 1. */
const place = (frequency: number) => Math.log(frequency / LOW) / Math.log(HIGH / LOW);

@Component({
  selector: 'app-modern-equalizer',
  templateUrl: './modern-equalizer.component.html',
  styleUrls: ['./modern-equalizer.component.css']
})
export class ModernEqualizerComponent implements AfterViewInit, OnDestroy {
  /** The bottom bar panel shows each part in its own tab; settings shows both. */
  @Input() part: 'all' | 'curve' | 'effects' = 'all';
  @ViewChild('chart') chart?: ElementRef<HTMLElement>;
  @ViewChild('spectrum') spectrum?: ElementRef<HTMLCanvasElement>;

  readonly presets = EQ_PRESETS;
  readonly effects = SOUND_EFFECTS;
  readonly limit = EQ_LIMIT_DB;
  readonly gridLines = [-12, -6, 0, 6, 12];
  naming = false;
  dragging = -1;
  private frame = 0;
  private drawnFor: readonly number[] = [];
  private path = '';

  constructor(public eq: ModernEqualizerService, private readonly music: MusicService,
    private readonly appearance: ModernAppearanceService, private readonly zone: NgZone) {}

  ngAfterViewInit(): void {
    if (this.spectrum) this.zone.runOutsideAngular(() => this.draw());
  }

  ngOnDestroy(): void { cancelAnimationFrame(this.frame); }

  x(frequency: number): number { return place(frequency) * 100; }
  y(dB: number): number { return 50 - dB / this.limit * 42; }

  label(frequency: number): string { return frequency >= 1000 ? `${+(frequency / 1000).toFixed(1)}k` : String(frequency); }
  signed(dB: number): string { return `${dB > 0 ? '+' : ''}${+dB.toFixed(1)}`; }

  /** The line that really sounds, as SVG coordinates of a 100 × 100 box. */
  get curve(): string {
    const bands = this.eq.bands;
    if (bands !== this.drawnFor) {
      this.drawnFor = bands;
      this.path = Array.from({ length: 121 }, (_, i) => {
        const dB = eqResponse(bands, LOW * Math.pow(HIGH / LOW, i / 120));
        return `${i ? 'L' : 'M'}${(i / 1.2).toFixed(2)} ${Math.max(0, Math.min(100, this.y(dB))).toFixed(2)}`;
      }).join('');
    }
    return this.path;
  }

  trackIndex(index: number): number { return index; }

  // ── Dragging ──────────────────────────────────────────────────────────────

  /** Anywhere in the chart grabs the nearest band, which is easier than hitting a small dot. */
  grab(event: PointerEvent): void {
    if (event.button) return;
    const box = this.chart!.nativeElement.getBoundingClientRect();
    const at = (event.clientX - box.left) / box.width;
    const distances = this.eq.frequencies.map(frequency => Math.abs(place(frequency) - at));
    this.dragging = distances.indexOf(Math.min(...distances));
    this.chart!.nativeElement.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    this.drag(event);
  }

  drag(event: PointerEvent): void {
    if (this.dragging < 0) return;
    const box = this.chart!.nativeElement.getBoundingClientRect();
    const dB = (50 - (event.clientY - box.top) / box.height * 100) / 42 * this.limit;
    const step = Math.round(dB * 2) / 2;
    this.eq.setBand(this.dragging, Math.abs(step) < 0.75 ? 0 : step);
  }

  drop(): void { this.dragging = -1; }

  nudge(event: KeyboardEvent, index: number): void {
    const move = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 3, PageDown: -3 }[event.key];
    const value = event.key === 'Home' ? 0 : move === undefined ? null : this.eq.bands[index] + move;
    if (value === null) return;
    event.preventDefault();
    event.stopPropagation();
    this.eq.setBand(index, value);
  }

  // ── Own presets ───────────────────────────────────────────────────────────

  save(input: HTMLInputElement): void {
    if (this.eq.save(input.value)) this.naming = false;
  }

  // ── Live spectrum behind the curve ────────────────────────────────────────

  private readonly draw = (): void => {
    this.frame = requestAnimationFrame(this.draw);
    const canvas = this.spectrum?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx || document.hidden) return;
    const width = canvas.width, height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    const player = this.music.mainPlayer;
    if (this.appearance.value.reducedMotion || !player.state.playing || !player.supportsAudioEffects) return;
    const data = player.getFrequencyData();
    const rate = player.visualizationAudio?.context.sampleRate;
    if (!data || !rate) return;
    ctx.fillStyle = getComputedStyle(canvas).color;
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const bin = (step: number) => LOW * Math.pow(HIGH / LOW, step / bars) / (rate / 2) * data.length;
      const from = Math.floor(bin(i)), to = Math.max(from + 1, Math.ceil(bin(i + 1)));
      let peak = 0;
      for (let at = from; at < to && at < data.length; at++) peak = Math.max(peak, data[at]);
      const bar = peak / 255 * height * 0.9;
      ctx.fillRect(i * width / bars + 1, height - bar, width / bars - 2, bar);
    }
  };
}
