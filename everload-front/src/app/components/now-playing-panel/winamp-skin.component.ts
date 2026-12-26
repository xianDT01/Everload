import { AfterViewInit, Component, DoCheck, ElementRef, EventEmitter, HostListener, Input, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import type { NowPlayingPanelComponent } from './now-playing-panel.component';
import type { WinampSkin } from './winamp-skin';
import { eqFrame, glyph, Sprite, SPRITES, SpriteName, volumeFrame } from './winamp-skin-sprites';

type Style = Record<string, string>;

/** The classic Winamp windows, pixel by pixel, painted with an imported skin. The panel still owns all the state. */
@Component({
  selector: 'app-winamp-skin', standalone: true, imports: [CommonModule, TranslateModule],
  templateUrl: './winamp-skin.component.html', styleUrls: ['./winamp-skin.component.css']
})
export class WinampSkinComponent implements AfterViewInit, DoCheck, OnDestroy {
  @Input({required: true}) panel!: NowPlayingPanelComponent;
  @Input() set skin(value: WinampSkin) { this.look = value; this.styles.clear(); this.drawn = ''; }
  @Output() skins = new EventEmitter<void>();
  @ViewChild('marquee') marquee?: ElementRef<HTMLCanvasElement>;
  @ViewChild('scope') scope?: ElementRef<HTMLCanvasElement>;
  @ViewChild('curve') curve?: ElementRef<HTMLCanvasElement>;
  @ViewChild('list') list?: ElementRef<HTMLElement>;
  look!: WinampSkin;
  wave = false;
  handleTop = 0;
  readonly levels = Array.from({length: 11}, (_, index) => index);
  private readonly styles = new Map<string, Style>();
  private drawn = '';
  private shift = 0;
  private stepAt = 0;
  private frame = 0;
  private peaks: number[] = [];

  constructor(private readonly zone: NgZone) {}
  ngAfterViewInit(): void { this.zone.runOutsideAngular(() => { const loop = (now: number) => { this.frame = requestAnimationFrame(loop); this.paint(now); }; this.frame = requestAnimationFrame(loop); }); }
  ngOnDestroy(): void { cancelAnimationFrame(this.frame); }
  ngDoCheck(): void { if (this.curve) this.paintCurve(); }

  /** The window moves from any spot that is not a control. */
  @HostListener('mousedown', ['$event'])
  grab(event: MouseEvent): void { if ((event.target as Element).closest('button, input, select, .list, .handle')) event.stopPropagation(); }

  get active(): boolean { return this.panel.activeDesktopWindow === 'player'; }
  get track(): string {
    const track = this.panel.state?.currentTrack;
    return track ? `${track.artist ? track.artist + ' - ' : ''}${track.title || track.name}` : 'EverLoad';
  }
  get digits(): string[] {
    const {currentTime = 0, duration = 0, currentTrack} = this.panel.state ?? {} as any;
    if (!currentTrack) return [];
    const seconds = Math.max(0, Math.floor(this.panel.waRemainingTime ? duration - currentTime : currentTime) || 0);
    return [...String(Math.floor(seconds / 60) % 100).padStart(2, '0'), ...String(seconds % 60).padStart(2, '0')];
  }

  /** Background, and the pressed one that CSS swaps in. */
  art(name: SpriteName, down?: SpriteName): Style { return this.keep(name + down, () => this.style(SPRITES[name], down && SPRITES[down])); }
  digit(value: string): Style { return this.keep('digit' + value, () => this.style(['NUMBERS', +value * 9, 0, 9, 13])); }
  slider(kind: 'VOLUME' | 'BALANCE', level: number): Style {
    const sprite = volumeFrame(kind, level);
    return this.keep(kind + sprite[2], () => this.style(sprite));
  }
  band(value: number): Style { const sprite = eqFrame((value + 12) / 24); return this.keep('band' + sprite.join(), () => this.style(sprite)); }
  level(index: number): number { return index ? this.panel.waEqBands[index - 1] : this.panel.waPreamp; }
  setLevel(index: number, value: string): void { index ? this.panel.setWaEqBand(index - 1, value) : this.panel.setWaPreamp(value); }
  preset(select: HTMLSelectElement, file: HTMLInputElement): void {
    if (select.value === 'open') file.click(); else if (select.value === 'save') this.panel.exportWaPreset(); else this.panel.applyWaEqPreset(select.value);
    select.value = '';
  }
  press(key: string): void {
    const {musicService} = this.panel, player = musicService.mainPlayer;
    if (key === 'previous') musicService.playPrevMain(); else if (key === 'next') musicService.playNextMain();
    else if (key === 'play') player.play(); else if (key === 'pause') player.pause(); else if (key === 'stop') player.cue();
    else this.panel.openExplorerWindow();
  }
  resizeDouble(): void { this.panel.setWinampScale(this.panel.winampScale === 2 ? 1 : 2); }

  scrolled(): void {
    const list = this.list!.nativeElement, room = list.scrollHeight - list.clientHeight;
    this.handleTop = room > 0 ? Math.round(list.scrollTop / room * (list.clientHeight - 18)) : 0;
  }
  dragHandle(event: PointerEvent): void {
    const list = this.list!.nativeElement, handle = event.currentTarget as HTMLElement;
    if (event.type === 'pointerdown') { handle.setPointerCapture(event.pointerId); event.preventDefault(); return; }
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const box = list.getBoundingClientRect(), scale = box.height / list.clientHeight;
    list.scrollTop = ((event.clientY - box.top) / scale - 9) / (list.clientHeight - 18) * (list.scrollHeight - list.clientHeight);
  }

  private keep(key: string, make: () => Style): Style {
    let style = this.styles.get(key);
    if (!style) {
      style = make();
      this.styles.set(key, style);
    }
    return style;
  }
  private style([sheet, x, y, width, height]: Sprite, down?: Sprite): Style {
    const image = (item: Sprite) => `url("${this.look.urls[item[0]]}") ${-item[1]}px ${-item[2]}px`;
    return {'--art': image([sheet, x, y, width, height]), '--down': image(down ?? [sheet, x, y, width, height]), width: width + 'px', height: height + 'px'};
  }

  private paint(now: number): void {
    if (document.hidden) return;
    this.paintMarquee(now);
    const context = this.scope?.nativeElement.getContext('2d');
    if (context) this.paintScope(context);
  }
  private paintMarquee(now: number): void {
    const canvas = this.marquee?.nativeElement;
    if (!canvas) return;
    const seconds = this.panel.state?.duration || 0;
    const title = this.track + (seconds > 0 && !this.panel.waShaded ? ` (${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')})` : '');
    const letters = Math.floor(canvas.width / 5), text = title.length > letters ? title + '  ***  ' : title.padEnd(letters + 1);
    if (now - this.stepAt > 220) { this.stepAt = now; this.shift = title.length > letters ? (this.shift + 1) % text.length : 0; }
    const key = text + this.shift + canvas.width;
    if (key === this.drawn) return;
    this.drawn = key;
    const context = canvas.getContext('2d')!, all = [...text];
    for (let i = 0; i <= letters; i++) {
      const [column, row] = glyph(all[(i + this.shift) % all.length] ?? ' ');
      context.drawImage(this.look.pictures['TEXT'], column * 5, row * 6, 5, 6, i * 5, 0, 5, 6);
    }
  }
  private paintScope(context: CanvasRenderingContext2D): void {
    const colors = this.look.visualizer, player = this.panel.musicService.mainPlayer;
    context.fillStyle = colors[0]; context.fillRect(0, 0, 76, 16);
    context.fillStyle = colors[1];
    for (let y = 1; y < 16; y += 2) for (let x = 0; x < 76; x += 2) context.fillRect(x, y, 1, 1);
    if (!this.panel.state?.playing) return;
    if (this.wave) {
      const data = player.getTimeDomainData();
      if (!data) return;
      let last = 8;
      for (let x = 0; x < 76; x++) {
        const y = Math.max(0, Math.min(15, Math.round(8 + (data[Math.floor(x / 76 * data.length)] - 128) / 14)));
        context.fillStyle = colors[18 + Math.min(4, Math.abs(y - 8) >> 1)];
        context.fillRect(x, Math.min(last, y), 1, Math.abs(last - y) + 1);
        last = y;
      }
      return;
    }
    const data = player.getFrequencyData();
    if (!data) return;
    for (let bar = 0; bar < 19; bar++) {
      const from = Math.floor(data.length * .7 * (bar / 19) ** 2), to = Math.max(from + 1, Math.floor(data.length * .7 * ((bar + 1) / 19) ** 2));
      let loud = 0;
      for (let i = from; i < to; i++) loud = Math.max(loud, data[i]);
      const height = Math.round((loud / 255) ** 1.4 * 16);
      for (let row = 0; row < height; row++) { context.fillStyle = colors[17 - row]; context.fillRect(bar * 4, 15 - row, 3, 1); }
      this.peaks[bar] = Math.max(height, (this.peaks[bar] || 0) - .18);
      if (this.peaks[bar] >= 1) { context.fillStyle = colors[23]; context.fillRect(bar * 4, 16 - Math.round(this.peaks[bar]), 3, 1); }
    }
  }
  private curveKey = '';
  private paintCurve(): void {
    const canvas = this.curve!.nativeElement, bands = this.panel.waEqBands, key = this.look.name + bands.join() + canvas.isConnected;
    if (key === this.curveKey) return;
    this.curveKey = key;
    const context = canvas.getContext('2d')!;
    context.clearRect(0, 0, 113, 19);
    let last: number | null = null;
    for (let x = 0; x < 109; x++) {
      const at = x / 12, i = Math.min(8, Math.floor(at)), t = at - i, p = [bands[Math.max(0, i - 1)], bands[i], bands[i + 1], bands[Math.min(9, i + 2)]];
      const value = p[1] + .5 * t * (p[2] - p[0] + t * (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3] + t * (3 * (p[1] - p[2]) + p[3] - p[0])));
      const y = Math.max(0, Math.min(18, Math.round(9 - value / 12 * 9))), from = last === null ? y : Math.min(last, y), to = last === null ? y : Math.max(last, y);
      for (let row = from; row <= to; row++) context.drawImage(this.look.pictures['EQMAIN'], 115, 294 + row, 1, 1, x + 2, row, 1, 1);
      last = y;
    }
  }
}
