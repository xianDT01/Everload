export type Direction = 'up' | 'down' | 'left' | 'right';
export type SnakeMode = 'open' | 'walls' | 'maze';
export type SnakeEvent = 'move' | 'eat' | 'gold' | 'dead' | 'won';
export interface Cell { x: number; y: number }

export const COLS = 20, ROWS = 18;
export const DELTA: Record<Direction, Cell> = {up: {x: 0, y: -1}, down: {x: 0, y: 1}, left: {x: -1, y: 0}, right: {x: 1, y: 0}};
const OPPOSITE: Record<Direction, Direction> = {up: 'down', down: 'up', left: 'right', right: 'left'};
const WORTH: Record<SnakeMode, number> = {open: 1, walls: 1.5, maze: 2};
const GOLD_STEPS = 45;
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const column = (x: number, y: number) => [0, 1, 2, 3].map(step => ({x, y: y + step}));
const row = (x: number, y: number) => [0, 1, 2, 3].map(step => ({x: x + step, y}));
/** The middle row stays clear: the snake starts there. */
const MAZE = [...column(4, 3), ...column(15, 3), ...column(4, 11), ...column(15, 11), ...row(8, 4), ...row(8, 13)];

/** The rules of Snake, without screen or clock. */
export class SnakeGame {
  body: Cell[] = [{x: 10, y: 9}, {x: 9, y: 9}, {x: 8, y: 9}];
  /** The cell the tail has just left, or null if the snake grew. */
  left: Cell | null = null;
  direction: Direction = 'right';
  food: Cell | null = null;
  gold: (Cell & {steps: number}) | null = null;
  score = 0;
  eaten = 0;
  over = false;
  readonly blocks: Cell[];
  private readonly turns: Direction[] = [];

  constructor(readonly mode: SnakeMode = 'open', private readonly random: () => number = Math.random) {
    this.blocks = mode === 'maze' ? MAZE : [];
    this.food = this.place();
  }

  get level(): number { return Math.floor(this.eaten / 5) + 1; }
  /** Milliseconds per step. */
  get delay(): number { return Math.max(70, 158 - this.level * 8); }
  get goldPoints(): number { return this.gold ? Math.ceil(this.gold.steps / GOLD_STEPS * 5) * 10 * WORTH[this.mode] : 0; }

  /** Turns wait in line, so two quick keys make two turns instead of losing one. */
  turn(direction: Direction): boolean {
    const last = this.turns[this.turns.length - 1] ?? this.direction;
    if (this.turns.length > 2 || direction === last || direction === OPPOSITE[last]) return false;
    this.turns.push(direction);
    return true;
  }

  step(): SnakeEvent {
    if (this.over) return 'dead';
    this.direction = this.turns.shift() ?? this.direction;
    const {x, y} = DELTA[this.direction];
    let head = {x: this.body[0].x + x, y: this.body[0].y + y};
    const outside = head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS;
    if (this.mode === 'open') head = {x: (head.x + COLS) % COLS, y: (head.y + ROWS) % ROWS};
    const eats = !!this.food && same(head, this.food);
    // The tail moves away in this same step, unless the snake grows.
    const body = eats ? this.body : this.body.slice(0, -1);
    if ((outside && this.mode !== 'open') || [...body, ...this.blocks].some(cell => same(cell, head))) { this.over = true; return 'dead'; }

    this.left = eats ? null : this.body[this.body.length - 1];
    this.body = [head, ...body];
    if (this.gold && same(head, this.gold)) { this.score += this.goldPoints; this.gold = null; return 'gold'; }
    if (this.gold && --this.gold.steps <= 0) this.gold = null;
    if (!eats) return 'move';

    this.score += 10 * WORTH[this.mode];
    this.eaten++;
    this.food = null;
    this.food = this.place();
    if (!this.food) { this.over = true; return 'won'; }
    if (this.eaten % 5 === 0) { const cell = this.place(); this.gold = cell && {...cell, steps: GOLD_STEPS}; }
    return 'eat';
  }

  private place(): Cell | null {
    const taken = new Set([...this.body, ...this.blocks, ...(this.food ? [this.food] : []), ...(this.gold ? [this.gold] : [])].map(cell => cell.y * COLS + cell.x));
    const free = Array.from({length: COLS * ROWS}, (_, index) => index).filter(index => !taken.has(index));
    if (!free.length) return null;
    const index = free[Math.floor(this.random() * free.length)];
    return {x: index % COLS, y: Math.floor(index / COLS)};
  }
}
