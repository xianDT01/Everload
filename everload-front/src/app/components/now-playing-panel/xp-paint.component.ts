import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ChatGroupDto, ChatService } from '../../services/chat.service';
import { PersonalStickersService } from '../chat/personal-stickers.service';
import { ellipsePoints, floodFill, linePoints, Pixel } from './xp-paint-tools';

type Tool = 'pencil' | 'brush' | 'spray' | 'eraser' | 'fill' | 'pick' | 'text' | 'line' | 'rect' | 'ellipse';
const PACK = 'Paint';

/** The inside of the Paint window. Drawings travel through Messenger as stickers of the sender's "Paint" pack. */
@Component({
  selector: 'app-xp-paint', standalone: true, imports: [CommonModule, FormsModule, MatIconModule, TranslateModule],
  templateUrl: './xp-paint.component.html', styleUrls: ['./xp-paint.component.css'],
  host: {tabindex: '-1', '(keydown)': 'keydown($event)'}
})
export class XpPaintComponent implements AfterViewInit, OnDestroy {
  @Input() owner = '';
  @Output() conversation = new EventEmitter<ChatGroupDto>();
  @Output() wallpaper = new EventEmitter<string>();
  @ViewChild('canvas') canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('writer') writer?: ElementRef<HTMLInputElement>;
  readonly width = 512;
  readonly height = 384;
  readonly tools: {id: Tool; icon: string}[] = [
    {id: 'pencil', icon: 'edit'}, {id: 'brush', icon: 'brush'}, {id: 'spray', icon: 'blur_on'}, {id: 'eraser', icon: 'auto_fix_normal'},
    {id: 'fill', icon: 'format_color_fill'}, {id: 'pick', icon: 'colorize'}, {id: 'text', icon: 'title'}, {id: 'line', icon: 'horizontal_rule'},
    {id: 'rect', icon: 'crop_din'}, {id: 'ellipse', icon: 'radio_button_unchecked'}];
  readonly colors = ['#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080', '#808040', '#004040', '#0080ff', '#004080', '#4000ff', '#804000',
    '#ffffff', '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffff80', '#00ff80', '#80ffff', '#8080ff', '#ff0080', '#ff8040'];
  readonly sizes = [1, 3, 6, 12, 24];
  tool: Tool = 'brush';
  size = 6;
  color = '#000000';
  second = '#ffffff';
  zoom = 1;
  text: {x: number; y: number; value: string} | null = null;
  groupId: number | null = null;
  sending = false;
  status = '';
  drawn = false;
  undoStack: ImageData[] = [];
  redoStack: ImageData[] = [];
  readonly groups$ = this.chat.groups$;
  private context!: CanvasRenderingContext2D;
  private stroke: {from: Pixel; last: Pixel; ink: string; base: ImageData; pointer: number} | null = null;
  private spraying?: ReturnType<typeof setInterval>;
  private draftTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly chat: ChatService, private readonly stickers: PersonalStickersService) {}

  ngAfterViewInit(): void {
    this.context = this.canvas.nativeElement.getContext('2d', {willReadFrequently: true})!;
    this.blank();
    let draft: string | null = null;
    try { draft = localStorage.getItem(this.draftKey); } catch { /* Start with a clean sheet. */ }
    if (draft?.startsWith('data:image/png;base64,')) {
      const image = new Image();
      image.onload = () => { if (!this.undoStack.length && !this.stroke) { this.context.drawImage(image, 0, 0); this.drawn = true; } };
      image.src = draft;
    }
  }
  ngOnDestroy(): void { clearInterval(this.spraying); if (this.draftTimer) this.saveDraft(); }

  // ── Drawing ──────────────────────────────────────────────────────────────
  down(event: PointerEvent): void {
    if (event.button !== 0 && event.button !== 2 || this.stroke) return;
    event.preventDefault();
    if (this.text) { this.write(); return; }
    const at = this.at(event), ink = event.button === 2 ? this.second : this.color;
    if (this.tool === 'pick') { 
      if (event.button === 2) this.second = this.read(at); else this.color = this.read(at);
      return;
    }
    if (this.tool === 'text') { this.text = {...at, value: ''}; setTimeout(() => this.writer?.nativeElement.focus()); return; }
    this.remember();
    if (this.tool === 'fill') {
      const image = this.snapshot();
      floodFill(image, at, ink);
      this.context.putImageData(image, 0, 0);
      this.changed(); return;
    }
    this.canvas.nativeElement.setPointerCapture(event.pointerId);
    this.stroke = {from: at, last: at, ink: this.tool === 'eraser' ? this.second : ink, base: this.undoStack[this.undoStack.length - 1], pointer: event.pointerId};
    this.draw(at, false);
    if (this.tool === 'spray') this.spraying = setInterval(() => this.stroke && this.spray(this.stroke.last), 25);
  }
  move(event: PointerEvent): void {
    if (this.stroke?.pointer !== event.pointerId) return;
    for (const step of event.getCoalescedEvents?.().length ? event.getCoalescedEvents() : [event]) this.draw(this.at(step), event.shiftKey);
  }
  up(event: PointerEvent): void {
    if (this.stroke?.pointer !== event.pointerId) return;
    clearInterval(this.spraying);
    this.stroke = null;
    this.changed();
  }

  private draw(at: Pixel, straight: boolean): void {
    const stroke = this.stroke!;
    this.context.fillStyle = stroke.ink;
    if (this.tool === 'spray') { stroke.last = at; this.spray(at); return; }
    if (['pencil', 'brush', 'eraser'].includes(this.tool)) {
      for (const point of linePoints(stroke.last, at)) this.stamp(point);
      stroke.last = at; return;
    }
    this.context.putImageData(stroke.base, 0, 0);
    const {from} = stroke;
    if (straight && this.tool !== 'line') {
      const side = Math.max(Math.abs(at.x - from.x), Math.abs(at.y - from.y));
      at = {x: from.x + side * Math.sign(at.x - from.x), y: from.y + side * Math.sign(at.y - from.y)};
    }
    const points = this.tool === 'line' ? linePoints(from, at) : this.tool === 'ellipse' ? ellipsePoints(from, at)
      : [[from, {x: at.x, y: from.y}], [{x: at.x, y: from.y}, at], [at, {x: from.x, y: at.y}], [{x: from.x, y: at.y}, from]].flatMap(([a, b]) => linePoints(a, b));
    for (const point of points) this.stamp(point);
  }
  /** Hard edges, as in the original: an antialiased border would leave a halo when filling. */
  private stamp({x, y}: Pixel): void {
    const size = this.tool === 'pencil' ? 1 : this.size, left = x - (size >> 1), top = y - (size >> 1);
    if (size < 4 || this.tool === 'eraser' || this.tool === 'rect') { this.context.fillRect(left, top, size, size); return; }
    const radius = size / 2;
    for (let row = 0; row < size; row++) {
      const half = Math.round(Math.sqrt(Math.max(0, radius * radius - (row + .5 - radius) ** 2)));
      this.context.fillRect(left + radius - half, top + row, half * 2, 1);
    }
  }
  private spray({x, y}: Pixel): void {
    const radius = 6 + this.size;
    for (let drops = 8 + this.size; drops > 0; drops--) {
      const turn = Math.random() * Math.PI * 2, far = Math.random() * radius;
      this.context.fillRect(Math.round(x + Math.cos(turn) * far), Math.round(y + Math.sin(turn) * far), 1, 1);
    }
  }
  write(): void {
    const text = this.text;
    this.text = null;
    if (!text?.value.trim()) return;
    this.remember();
    this.context.fillStyle = this.color; this.context.font = this.font; this.context.textBaseline = 'top';
    this.context.fillText(text.value, text.x, text.y);
    this.changed();
  }
  get fontSize(): number { return 12 + this.size * 2; }
  get font(): string { return `${this.fontSize}px Tahoma, Verdana, sans-serif`; }

  // ── Sheet ────────────────────────────────────────────────────────────────
  undo(): void { this.travel(this.undoStack, this.redoStack); }
  redo(): void { this.travel(this.redoStack, this.undoStack); }
  clear(): void { this.remember(); this.blank(); this.changed(); this.drawn = false; }
  async open(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, this.width / image.width, this.height / image.height);
      const width = image.width * scale, height = image.height * scale;
      this.remember(); this.blank();
      this.context.drawImage(image, (this.width - width) / 2, (this.height - height) / 2, width, height);
      image.close(); this.changed(); this.status = '';
    } catch { this.status = 'WINDOWS.PAINT_OPEN_ERROR'; }
  }
  save(): void {
    const link = document.createElement('a');
    link.href = this.canvas.nativeElement.toDataURL('image/png'); link.download = 'paint.png'; link.click();
  }
  asWallpaper(): void { this.wallpaper.emit(this.canvas.nativeElement.toDataURL('image/png')); }

  keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.stopPropagation(); this.text = null; return; }
    if (!event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return;
    const key = event.key.toLowerCase();
    if (key === 'z') event.shiftKey ? this.redo() : this.undo();
    else if (key === 'y') this.redo();
    else return;
    event.preventDefault();
  }

  // ── Messenger ────────────────────────────────────────────────────────────
  name(group: ChatGroupDto): string { return group.type === 'PRIVATE' ? group.privatePartnerUsername || group.name : group.name; }

  async send(groups: ChatGroupDto[]): Promise<void> {
    const group = groups.find(item => item.id === Number(this.groupId));
    if (!group || this.sending || !this.drawn) return;
    if (this.text) this.write();
    this.sending = true; this.status = '';
    try {
      const image = await new Promise<Blob>((resolve, reject) => this.canvas.nativeElement.toBlob(blob => blob ? resolve(blob) : reject(new Error('PAINT_IMAGE')), 'image/png'));
      const pack = (await this.stickers.packs()).find(item => item.name === PACK) ?? await this.stickers.createPack(PACK, false);
      const sticker = await this.stickers.upload({visual: new File([image], 'Paint.png', {type: 'image/png'})}, pack.id);
      await firstValueFrom(this.chat.sendSticker(group.id, sticker.id));
      this.status = 'WINDOWS.PAINT_SENT';
      this.conversation.emit(group);
    } catch { this.status = 'WINDOWS.PAINT_SEND_ERROR'; }
    finally { this.sending = false; }
  }

  private get draftKey(): string { return 'everload.windows.paint.' + encodeURIComponent(this.owner); }
  private saveDraft(): void {
    clearTimeout(this.draftTimer); this.draftTimer = undefined;
    try { this.drawn ? localStorage.setItem(this.draftKey, this.canvas.nativeElement.toDataURL('image/png')) : localStorage.removeItem(this.draftKey); }
    catch { /* The drawing is still on screen and can be saved to a file. */ }
  }
  private changed(): void { this.drawn = true; clearTimeout(this.draftTimer); this.draftTimer = setTimeout(() => this.saveDraft(), 800); }
  private blank(): void { this.context.fillStyle = '#ffffff'; this.context.fillRect(0, 0, this.width, this.height); }
  private snapshot(): ImageData { return this.context.getImageData(0, 0, this.width, this.height); }
  private remember(): void { this.undoStack = [...this.undoStack, this.snapshot()].slice(-20); this.redoStack = []; }
  private travel(from: ImageData[], to: ImageData[]): void {
    const image = from.pop();
    if (!image) return;
    if (this.stroke) { from.push(image); return; }
    to.push(this.snapshot()); this.context.putImageData(image, 0, 0); this.changed();
  }
  private at(event: PointerEvent): Pixel {
    const box = this.canvas.nativeElement.getBoundingClientRect();
    return {x: Math.floor((event.clientX - box.left) * this.width / box.width), y: Math.floor((event.clientY - box.top) * this.height / box.height)};
  }
  private read({x, y}: Pixel): string {
    return '#' + [...this.context.getImageData(x, y, 1, 1).data.slice(0, 3)].map(value => value.toString(16).padStart(2, '0')).join('');
  }
}
