import { Component, ElementRef, EventEmitter, HostListener, Input, NgZone, OnChanges, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { ApiBaseService } from '../../services/api-base.service';
import { Cell, COLS, DELTA, Direction, ROWS, SnakeGame, SnakeMode } from './snake-game';

interface Entry { rank: number; username: string; avatarUrl: string; score: number }
interface Saved { best: number; mode: SnakeMode; muted: boolean; pending: number | null }

const CELL = 20;
const KEYS: Record<string, Direction> = {
  arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', w: 'up', s: 'down', a: 'left', d: 'right'
};

/** The inside of the Snake window. */
@Component({
  selector: 'app-xp-snake', standalone: true, imports: [CommonModule, MatIconModule, TranslateModule],
  templateUrl: './xp-snake.component.html', styleUrls: ['./xp-snake.component.css']
})
export class XpSnakeComponent implements OnInit, OnChanges, OnDestroy {
  @Input() owner = '';
  /** The window is in front and nothing covers it. Otherwise the game pauses. */
  @Input() active = false;
  @Input() sounds = true;
  @Output() playingChange = new EventEmitter<boolean>();
  @ViewChild('board', {static: true}) board!: ElementRef<HTMLCanvasElement>;

  readonly modes: {id: SnakeMode; name: string; hint: string}[] = [
    {id: 'open', name: 'WINDOWS.SNAKE_OPEN', hint: 'WINDOWS.SNAKE_OPEN_HINT'},
    {id: 'walls', name: 'WINDOWS.SNAKE_WALLS', hint: 'WINDOWS.SNAKE_WALLS_HINT'},
    {id: 'maze', name: 'WINDOWS.SNAKE_MAZE', hint: 'WINDOWS.SNAKE_MAZE_HINT'}];
  status: 'ready' | 'playing' | 'paused' | 'over' = 'ready';
  game = new SnakeGame();
  won = false;
  record = false;
  saved: Saved = {best: 0, mode: 'open', muted: false, pending: null};
  saving: 'idle' | 'saving' | 'saved' | 'error' = 'idle';
  ranking = false;
  entries: Entry[] = [];
  loading = false;
  failed = false;

  private frame = 0;
  private last = 0;
  private elapsed = 0;
  private endedAt = 0;
  private flash: (Cell & {text: string; since: number}) | null = null;
  private swipe: {x: number; y: number} | null = null;
  private audio?: AudioContext;
  private request?: Subscription;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly http: HttpClient, private readonly api: ApiBaseService, private readonly zone: NgZone, private readonly host: ElementRef<HTMLElement>) {}

  get modeHint(): string { return this.modes.find(mode => mode.id === this.saved.mode)!.hint; }
  private get url(): string { return `${this.api.backendUrl || ''}/api/snake`; }
  private get key(): string { return `everload.windows.snake.${this.owner}`; }

  ngOnInit(): void {
    try {
      const value = JSON.parse(localStorage.getItem(this.key) || '{}');
      const score = (item: unknown) => Number.isFinite(item) && (item as number) >= 0 ? item as number : null;
      this.saved = {best: score(value?.best) ?? 0, mode: this.modes.some(mode => mode.id === value?.mode) ? value.mode : 'open', muted: value?.muted === true, pending: score(value?.pending)};
    } catch { /* A damaged record starts from zero. */ }
    this.game = new SnakeGame(this.saved.mode);
    this.draw(0);
    if (this.saved.pending !== null) this.send(); else this.load();
  }

  ngOnChanges(): void {
    if (this.active) setTimeout(() => this.active && this.board.nativeElement.focus({preventScroll: true}));
    else this.pause();
  }

  ngOnDestroy(): void { cancelAnimationFrame(this.frame); this.request?.unsubscribe(); void this.audio?.close(); }

  choose(mode: SnakeMode): void {
    this.saved.mode = mode; this.store();
    this.game = new SnakeGame(mode); this.status = 'ready';
    this.draw(0);
  }

  start(direction?: Direction): void {
    this.game = new SnakeGame(this.saved.mode);
    if (direction) this.game.turn(direction);
    this.won = this.record = this.ranking = false;
    this.elapsed = 0; this.flash = null;
    this.run();
  }

  pause(): void {
    if (this.status !== 'playing') return;
    cancelAnimationFrame(this.frame);
    this.status = 'paused'; this.playingChange.emit(false);
  }
  resume(): void { if (this.status === 'paused') { this.ranking = false; this.run(); } }

  toggleRanking(): void { this.pause(); this.ranking = !this.ranking; if (this.ranking) this.load(); }
  toggleSound(): void { this.saved.muted = !this.saved.muted; this.store(); }

  private run(): void {
    this.status = 'playing'; this.playingChange.emit(true);
    this.board.nativeElement.focus({preventScroll: true});
    cancelAnimationFrame(this.frame);
    this.last = performance.now();
    // Outside Angular: sixty frames a second must not refresh the whole desktop.
    this.zone.runOutsideAngular(() => { this.frame = requestAnimationFrame(now => this.tick(now)); });
  }

  private tick(now: number): void {
    this.elapsed += Math.min(100, Math.max(0, now - this.last));
    this.last = now;
    while (this.status === 'playing' && this.elapsed >= this.game.delay) { this.elapsed -= this.game.delay; this.advance(); }
    this.draw(this.status === 'over' || this.calm ? 1 : this.elapsed / this.game.delay);
    if (this.status === 'playing') this.frame = requestAnimationFrame(next => this.tick(next));
  }

  private advance(): void {
    const before = this.game.score, level = this.game.level;
    const event = this.game.step();
    if (event === 'move') return;
    if (event === 'dead' || event === 'won') { this.zone.run(() => this.finish(event === 'won')); return; }
    this.zone.run(() => {
      this.flash = {...this.game.body[0], text: `+${this.game.score - before}`, since: performance.now()};
      this.beep(...(event === 'gold' ? [880, 1175, 1568] : this.game.level > level ? [523, 784] : [660]));
    });
  }

  private finish(won: boolean): void {
    this.status = 'over'; this.won = won; this.endedAt = performance.now();
    this.playingChange.emit(false);
    const {score} = this.game;
    this.record = score > this.saved.best;
    this.saved.best = Math.max(this.saved.best, score);
    // Only the best score counts, so an unsent one never blocks the next game.
    this.saved.pending = Math.max(this.saved.pending ?? 0, score);
    this.store();
    this.beep(...(won || this.record ? [659, 784, 1047] : [220, 165, 110]));
    this.send();
  }

  // ── Scores ──
  send(): void {
    const score = this.saved.pending;
    if (score === null) return;
    this.saving = 'saving';
    this.request?.unsubscribe();
    this.request = this.http.post(`${this.url}/score`, {score}).subscribe({
      next: () => { this.saving = 'saved'; this.saved.pending = null; this.store(); this.load(); },
      error: () => { this.saving = 'error'; }
    });
  }

  load(): void {
    if (this.saving === 'saving') return;
    this.loading = true; this.failed = false;
    this.request?.unsubscribe();
    this.request = this.http.get<Entry[]>(`${this.url}/leaderboard`).subscribe({
      next: entries => {
        this.loading = false;
        this.entries = entries.map(entry => ({...entry, avatarUrl: this.api.withBackend(entry.avatarUrl)}));
        const mine = this.entries.find(entry => this.isMine(entry));
        if (mine && mine.score > this.saved.best) { this.saved.best = mine.score; this.store(); }
      },
      error: () => { this.loading = false; this.failed = true; }
    });
  }
  isMine(entry: Entry): boolean { return entry.username === this.owner; }

  private store(): void { try { localStorage.setItem(this.key, JSON.stringify(this.saved)); } catch { /* Still kept while the window is open. */ } }

  // ── Controls ──
  @HostListener('document:visibilitychange') onVisibility(): void { if (document.hidden) this.pause(); }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (!this.active || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest('input, textarea, select, [contenteditable]')) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') { this.pause(); return; }
    const direction = KEYS[key];
    if (direction) {
      event.preventDefault();
      if (event.repeat || this.ranking) return;
      if (this.status === 'playing') this.game.turn(direction);
      else if (this.status === 'ready') this.start(direction);
      else if (this.status === 'paused') { this.game.turn(direction); this.resume(); }
      return;
    }
    if (key !== ' ' && key !== 'enter' && key !== 'p') return;
    // A focused button of the window already answers to these keys.
    if (key !== 'p' && target?.closest('button')) return;
    event.preventDefault();
    if (event.repeat || this.ranking) return;
    if (this.status === 'playing') { if (key !== 'enter') this.pause(); }
    else if (this.status === 'paused') this.resume();
    // A key meant for the last turn must not skip the result.
    else if (key !== 'p' && (this.status === 'ready' || performance.now() - this.endedAt > 500)) this.start();
  }

  swipeStart(event: PointerEvent): void { this.swipe = {x: event.clientX, y: event.clientY}; }
  swipeMove(event: PointerEvent): void {
    if (!this.swipe || this.status !== 'playing') return;
    const x = event.clientX - this.swipe.x, y = event.clientY - this.swipe.y;
    if (Math.max(Math.abs(x), Math.abs(y)) < 20) return;
    this.game.turn(Math.abs(x) > Math.abs(y) ? x > 0 ? 'right' : 'left' : y > 0 ? 'down' : 'up');
    this.swipeStart(event);
  }
  swipeEnd(): void { this.swipe = null; }

  private beep(...notes: number[]): void {
    if (this.saved.muted || !this.sounds) return;
    try {
      const audio = this.audio ??= new AudioContext();
      void audio.resume();
      notes.forEach((frequency, index) => {
        const at = audio.currentTime + index * .08, tone = audio.createOscillator(), volume = audio.createGain();
        tone.type = 'square'; tone.frequency.value = frequency;
        volume.gain.setValueAtTime(.04, at); volume.gain.exponentialRampToValueAtTime(.0001, at + .1);
        tone.connect(volume).connect(audio.destination);
        tone.start(at); tone.stop(at + .11);
      });
    } catch { /* The game goes on without sound. */ }
  }

  // ── Drawing ──
  /** @param progress how far the snake is between its previous cell and the current one, from 0 to 1. */
  private draw(progress: number): void {
    const canvas = this.board.nativeElement, scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const width = Math.round(COLS * CELL * scale), height = Math.round(ROWS * CELL * scale);
    if (canvas.width !== width) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const {game} = this, now = performance.now();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#8fc246' : '#99ca50';
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
    for (const {x, y} of game.blocks) {
      ctx.fillStyle = '#8a4a2c'; ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
      ctx.fillStyle = '#c67648'; ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, 8);
      ctx.fillRect(x * CELL + 1, y * CELL + 11, 8, 8); ctx.fillRect(x * CELL + 11, y * CELL + 11, 8, 8);
    }
    if (game.food) this.fruit(ctx, game.food, '#e0352b', 7);
    if (game.gold && (game.gold.steps > 12 || game.gold.steps % 2)) this.fruit(ctx, game.gold, '#ffc61a', this.calm ? 8 : 8 + Math.sin(now / 120));
    this.snake(ctx, progress);
    if (game.mode !== 'open') { ctx.strokeStyle = '#8a4a2c'; ctx.lineWidth = 4; ctx.strokeRect(1, 1, COLS * CELL - 2, ROWS * CELL - 2); }
    if (this.flash && now - this.flash.since < 700) {
      const age = (now - this.flash.since) / 700;
      ctx.globalAlpha = 1 - age; ctx.font = 'bold 14px Tahoma, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3;
      const x = Math.min(COLS * CELL - 20, Math.max(20, (this.flash.x + .5) * CELL)), y = Math.max(16, this.flash.y * CELL - (this.calm ? 0 : age * 18));
      ctx.strokeStyle = '#24480a'; ctx.strokeText(this.flash.text, x, y); ctx.fillStyle = '#fff'; ctx.fillText(this.flash.text, x, y);
      ctx.globalAlpha = 1;
    }
  }

  private fruit(ctx: CanvasRenderingContext2D, cell: Cell, color: string, radius: number): void {
    const x = (cell.x + .5) * CELL, y = (cell.y + .5) * CELL + 1;
    const circle = (cx: number, cy: number, r: number, fill: string) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); };
    circle(x, y + 1.5, radius, '#0003'); circle(x, y, radius, color); circle(x - 2.5, y - 2.5, 2, '#fffa');
    ctx.fillStyle = '#2f7a1d'; ctx.beginPath(); ctx.ellipse(x + 2, y - radius, 3.5, 1.8, -.5, 0, Math.PI * 2); ctx.fill();
  }

  private snake(ctx: CanvasRenderingContext2D, progress: number): void {
    const {body, left, direction, over} = this.game;
    const wrap = (value: number) => Math.abs(value) > 1 ? -Math.sign(value) : value;
    ctx.lineCap = 'round'; ctx.lineWidth = 15;
    /** Part of the way from one cell to the next. Crossing the edge shows both halves. */
    const link = (from: Cell, to: Cell, start: number, end: number) => {
      const x = wrap(to.x - from.x), y = wrap(to.y - from.y);
      const line = (cell: Cell) => {
        ctx.beginPath(); ctx.moveTo((cell.x + .5 + x * start) * CELL, (cell.y + .5 + y * start) * CELL);
        ctx.lineTo((cell.x + .5 + x * end) * CELL, (cell.y + .5 + y * end) * CELL); ctx.stroke();
      };
      line(from);
      if (from.x + x !== to.x || from.y + y !== to.y) line({x: to.x - x, y: to.y - y});
    };
    const moving = this.game.left !== null || this.game.eaten > 0 ? progress : 1;
    for (let index = body.length - 1; index > 0; index--) {
      const shade = index / body.length;
      ctx.strokeStyle = over && !this.won ? `hsl(215 12% ${42 + shade * 14}%)` : `hsl(${218 - shade * 14} 85% ${42 + shade * 14}%)`;
      if (index === body.length - 1 && left) link(left, body[index], moving, 1);
      link(body[index], body[index - 1], 0, index === 1 ? moving : 1);
    }
    const {x, y} = DELTA[direction];
    const back = 1 - moving, cx = (body[0].x + .5 - x * back) * CELL, cy = (body[0].y + .5 - y * back) * CELL;
    // While crossing the edge the head is half on each side.
    for (const [ox, oy] of [[0, 0], [cx < CELL / 2 ? COLS : cx > (COLS - .5) * CELL ? -COLS : 0, cy < CELL / 2 ? ROWS : cy > (ROWS - .5) * CELL ? -ROWS : 0]])
      for (const side of [-1, 1]) {
        const ex = cx + ox * CELL + x * 3 + y * side * 4, ey = cy + oy * CELL + y * 3 + x * side * 4;
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex, ey, 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#101a30'; ctx.beginPath(); ctx.arc(ex + x, ey + y, 1.6, 0, Math.PI * 2); ctx.fill();
      }
  }
}
