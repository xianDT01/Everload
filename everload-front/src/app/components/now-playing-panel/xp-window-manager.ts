import type { ChatGroupDto } from '../../services/chat.service';

export interface Point { x: number; y: number; }
export interface Size { width: number; height: number; }
export interface Placement { position: Point; size: Size; }
export type SnapZone = 'left' | 'right' | 'max';

/** Names of the panel properties that hold the state of each window. */
interface WindowFields { open?: string; minimized: string; maximized?: string; restore?: string; fixedSize?: boolean; }
export const WINDOW_FIELDS: Record<string, WindowFields> = {
  player: {minimized: 'playerMinimized', maximized: 'playerMaximized', restore: 'playerRestoreWindow'},
  explorer: {open: 'desktopExplorerOpen', minimized: 'explorerMinimized', maximized: 'explorerMaximized', restore: 'explorerRestoreWindow'},
  manager: {open: 'musicManagerOpen', minimized: 'musicManagerMinimized', maximized: 'musicManagerMaximized', restore: 'musicManagerRestoreWindow'},
  messenger: {open: 'messengerOpen', minimized: 'messengerMinimized', maximized: 'messengerMaximized', restore: 'messengerRestoreWindow'},
  youtube: {open: 'youtubeDownloaderOpen', minimized: 'youtubeDownloaderMinimized', maximized: 'youtubeDownloaderMaximized', restore: 'youtubeRestoreWindow'},
  browser: {open: 'browserOpen', minimized: 'browserMinimized', maximized: 'browserMaximized', restore: 'browserRestoreWindow'},
  minesweeper: {open: 'minesweeperOpen', minimized: 'minesweeperMinimized', fixedSize: true},
  calculator: {open: 'calculatorOpen', minimized: 'calculatorMinimized', maximized: 'calculatorMaximized', restore: 'calculatorRestoreWindow'},
  notepad: {open: 'notepadOpen', minimized: 'notepadMinimized', maximized: 'notepadMaximized', restore: 'notepadRestoreWindow'},
  equalizer: {open: 'equalizerOpen', minimized: 'equalizerMinimized', maximized: 'equalizerMaximized', restore: 'equalizerRestoreWindow'},
  snake: {open: 'snakeOpen', minimized: 'snakeMinimized', fixedSize: true},
  paint: {open: 'paintOpen', minimized: 'paintMinimized', maximized: 'paintMaximized', restore: 'paintRestoreWindow'},
  recycle: {open: 'recycleOpen', minimized: 'recycleMinimized', maximized: 'recycleMaximized', restore: 'recycleRestoreWindow'},
  rooms: {open: 'roomsOpen', minimized: 'roomsMinimized', maximized: 'roomsMaximized', restore: 'roomsRestoreWindow'},
  bpm: {open: 'bpmOpen', minimized: 'bpmMinimized', maximized: 'bpmMaximized', restore: 'bpmRestoreWindow'}
};

export interface SavedWindow {
  id: string; open: boolean; minimized: boolean; maximized: boolean; position: Point; size: Size;
  restore?: Placement; zone?: 'left' | 'right'; free?: Placement;
}
export interface DesktopSession {
  version: 1;
  /** From the back to the front. */
  windows: SavedWindow[];
  browserUrl?: string;
  managerTab?: string;
  winamp?: {shaded: boolean; eq: boolean; playlist: boolean};
}

/** What the manager needs from the desktop. The window state itself stays in the panel. */
export interface WindowDesk {
  messengerConversations: {target: string; group: {id: number}; position: Point; size: Size; minimized: boolean; maximized: boolean; restore?: Placement}[];
  desktopTaskbarHeight: number; activeDesktopWindow: string; isDesktopWmp: boolean; isFullscreen: boolean; isWinampSkin: boolean;
  canManageNas: boolean; browserCurrentUrl: string; browserAddress: string; musicManagerTab: string;
  waShaded: boolean; waEqVisible: boolean; waPlVisible: boolean;
  settingsUser: string;
  getWindowPosition(target: any): Point; getWindowSize(target: any): Size; getWindowZIndex(target: any): number;
  setWindowPosition(target: any, position: Point): void; setWindowSize(target: any, size: Size): void;
  clampWindowSize(target: any, width: number, height: number): Size;
  clampWindowPosition(x: number, y: number, size: Size): Point; clampPlayerWindowPosition(x: number, y: number, size: Size): Point;
  isWindowMaximized(target: any): boolean; canMaximizeWindow(target: any): boolean; toggleWindowMaximize(target: any): void;
  focusWindow(target: any): void; openMessengerConversation(group: ChatGroupDto): void;
  resetDesktopWindowPositions(): void;
}

export function snapZoneAt(x: number, y: number, width: number): SnapZone | null {
  return y <= 4 ? 'max' : x <= 4 ? 'left' : x >= width - 5 ? 'right' : null;
}

/** Reads a stored session, dropping whatever is damaged instead of trusting it. */
export function readSession(raw: string | null): DesktopSession | null {
  let saved: any;
  try { saved = JSON.parse(raw || 'null'); } catch { return null; }
  if (saved?.version !== 1 || !Array.isArray(saved.windows)) return null;
  const point = (value: any): value is Point => Number.isFinite(value?.x) && Number.isFinite(value?.y);
  const size = (value: any): value is Size => value?.width > 0 && value?.height > 0;
  const placement = (value: any): value is Placement => point(value?.position) && size(value?.size);
  const windows = saved.windows.slice(0, 60).filter((item: any) => placement(item) && typeof (item as any).id === 'string'
    && (Object.prototype.hasOwnProperty.call(WINDOW_FIELDS, (item as any).id) || /^conversation-\d{1,15}$/.test((item as any).id)))
    .map((item: any): SavedWindow => ({
      id: item.id, open: item.open === true, minimized: item.minimized === true, maximized: item.maximized === true && placement(item.restore),
      position: item.position, size: item.size, ...(placement(item.restore) && {restore: item.restore}),
      ...(['left', 'right'].includes(item.zone) && placement(item.free) && {zone: item.zone, free: item.free})
    }));
  const text = (value: unknown) => typeof value === 'string' && value.length < 2000 ? value : undefined;
  return {
    version: 1, windows, browserUrl: text(saved.browserUrl), managerTab: text(saved.managerTab),
    ...(saved.winamp && {winamp: {shaded: saved.winamp.shaded === true, eq: saved.winamp.eq !== false, playlist: saved.winamp.playlist !== false}})
  };
}

/** Docking to the edges, the keyboard switcher and the desktop layout that survives a reload. */
export class XpWindowManager {
  preview: (Point & Size & {z: number}) | null = null;
  switcher: {targets: string[]; index: number} | null = null;
  private readonly docked = new Map<string, {zone: 'left' | 'right'; free: Placement}>();
  private drag: {target: string; x: number; y: number; free: Placement; moved: boolean; zone: SnapZone | null} | null = null;
  private waiting: SavedWindow[] = [];
  private waitingUntil = 0;
  private order: string[] = [];
  private ready = false;
  private stored = '';
  private saveTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly desk: WindowDesk) {}

  // ── Docking ──────────────────────────────────────────────────────────────
  beginDrag(target: string, event: MouseEvent): void {
    const restore = this.desk.isWindowMaximized(target) ? this.restoreOf(target) : this.docked.get(target)?.free;
    this.drag = {target, x: event.clientX, y: event.clientY, free: copy(restore ?? this.placement(target)), moved: false, zone: null};
  }

  /** False while the pointer has not really moved, so a click never tears off a docked window. */
  dragMove(event: MouseEvent, state: {offsetX: number; offsetY: number}): boolean {
    const drag = this.drag;
    if (!drag) return true;
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) < 5) return false;
      drag.moved = true;
      if (this.desk.isWindowMaximized(drag.target) || this.docked.has(drag.target)) {
        const current = this.placement(drag.target);
        const share = (drag.x - current.position.x) / current.size.width;
        if (this.desk.isWindowMaximized(drag.target)) this.desk.toggleWindowMaximize(drag.target);
        this.docked.delete(drag.target);
        this.desk.setWindowSize(drag.target, {...drag.free.size});
        state.offsetX = drag.free.size.width * share;
        state.offsetY = drag.y - current.position.y;
      }
    }
    const zone = this.canDock(drag.target) ? snapZoneAt(event.clientX, event.clientY, window.innerWidth) : null;
    drag.zone = zone === 'max' && !this.desk.canMaximizeWindow(drag.target) ? null : zone;
    this.preview = drag.zone && {...this.bounds(drag.target, drag.zone), z: this.desk.getWindowZIndex(drag.target) - 1};
    return true;
  }

  endDrag(): void {
    const drag = this.drag;
    this.drag = null; this.preview = null;
    if (!drag?.zone) return;
    if (drag.zone === 'max') {
      // Restoring later brings back the place it had before the drag.
      this.desk.setWindowPosition(drag.target, {...drag.free.position});
      this.desk.setWindowSize(drag.target, {...drag.free.size});
      this.desk.toggleWindowMaximize(drag.target);
    } else {
      this.docked.set(drag.target, {zone: drag.zone, free: drag.free});
      this.place(drag.target, this.bounds(drag.target, drag.zone));
    }
  }

  undock(target?: string): void { target ? this.docked.delete(target) : this.docked.clear(); }

  /** Keeps docked, maximized and loose windows inside a screen that has just changed size. */
  refit(): void {
    for (const target of this.known()) {
      if (this.desk.isWindowMaximized(target)) this.place(target, {x: 0, y: 0, width: window.innerWidth, height: this.workHeight});
      else if (this.docked.has(target)) this.place(target, this.bounds(target, this.docked.get(target)!.zone));
      else this.settle(target, this.placement(target));
    }
  }

  private get workHeight(): number { return window.innerHeight - (this.desk.isFullscreen ? 0 : this.desk.desktopTaskbarHeight); }
  private canDock(target: string): boolean { return target === 'player' ? !this.desk.isWinampSkin : !WINDOW_FIELDS[target]?.fixedSize; }
  private bounds(target: string, zone: SnapZone): Point & Size {
    const minimum = this.desk.clampWindowSize(target, 0, 0);
    const width = zone === 'max' ? window.innerWidth : Math.max(minimum.width, Math.floor(window.innerWidth / 2));
    return {x: zone === 'right' ? window.innerWidth - width : 0, y: 0, width, height: Math.max(minimum.height, this.workHeight)};
  }

  // ── Keyboard switcher ────────────────────────────────────────────────────
  /** Ctrl and the key left of 1 (º or `): the browser never sees Alt+Tab. */
  keydown(event: KeyboardEvent): boolean {
    if (this.switcher && event.key === 'Escape') { event.preventDefault(); this.switcher = null; return true; }
    if (event.code !== 'Backquote' || !event.ctrlKey || event.altKey || event.metaKey) return false;
    event.preventDefault();
    const targets = this.switcher?.targets ?? this.known().filter(target => this.isOpen(target))
      .sort((a, b) => this.desk.getWindowZIndex(b) - this.desk.getWindowZIndex(a));
    const from = this.switcher?.index ?? (this.isMinimized(targets[0]) ? -1 : 0);
    this.switcher = {targets, index: (from + (event.shiftKey ? targets.length - 1 : 1) + targets.length) % targets.length};
    return true;
  }
  keyup(event: KeyboardEvent): void {
    if (event.key !== 'Control' || !this.switcher) return;
    this.pick(this.switcher.targets[this.switcher.index]);
  }
  pick(target: string): void { this.switcher = null; this.show(target); this.schedule(); }
  cancelSwitch(): void { this.switcher = null; }

  show(target: string): void {
    this.setMinimized(target, false);
    this.desk.focusWindow(target);
  }

  // ── Session ──────────────────────────────────────────────────────────────
  private get key(): string { return 'everload.windows.session.' + encodeURIComponent(this.desk.settingsUser); }

  restore(): void {
    if (this.ready || !this.desk.settingsUser || !this.desk.isDesktopWmp) return;
    this.ready = true;
    try { this.stored = localStorage.getItem(this.key) || ''; } catch { this.stored = ''; }
    const session = readSession(this.stored);
    if (!session) return;
    this.order = session.windows.filter(item => item.open).map(item => item.id);
    this.waiting = session.windows.filter(item => item.open && item.id.startsWith('conversation-'));
    this.waitingUntil = Date.now() + 20000;
    if (session.winamp) {
      this.desk.waShaded = session.winamp.shaded; this.desk.waEqVisible = session.winamp.eq; this.desk.waPlVisible = session.winamp.playlist;
    }
    if (/^https?:\/\//.test(session.browserUrl || '')) this.desk.browserCurrentUrl = this.desk.browserAddress = session.browserUrl!;
    if (['properties', 'queue', 'history', 'stats', 'playlists', 'review', 'artists'].includes(session.managerTab || '')) this.desk.musicManagerTab = session.managerTab!;
    for (const saved of session.windows) {
      const fields = WINDOW_FIELDS[saved.id];
      if (!fields) continue;
      if (fields.open) this.desk[fields.open as keyof WindowDesk] = (saved.open && (saved.id !== 'manager' || this.desk.canManageNas)) as never;
      this.apply(saved);
    }
    this.arrange();
  }

  /** Conversations need their group, which arrives a moment later than the rest of the desktop. */
  adoptConversations(groups: ChatGroupDto[]): void {
    if (!this.waiting.length || !groups.length) return;
    if (Date.now() < this.waitingUntil) for (const saved of this.waiting) {
      const group = groups.find(item => 'conversation-' + item.id === saved.id);
      if (!group || this.desk.messengerConversations.some(item => item.target === saved.id)) continue;
      this.desk.openMessengerConversation(group);
      this.apply(saved);
    }
    this.waiting = [];
    this.arrange();
  }

  /** Forgets this account's windows before another one takes the desktop. */
  reset(): void {
    clearTimeout(this.saveTimer);
    this.ready = false; this.waiting = []; this.order = []; this.drag = this.preview = this.switcher = null;
    this.docked.clear();
    for (const [target, fields] of Object.entries(WINDOW_FIELDS)) {
      if (fields.open) this.desk[fields.open as keyof WindowDesk] = (target === 'explorer') as never;
      if (fields.maximized) this.desk[fields.maximized as keyof WindowDesk] = false as never;
      this.setMinimized(target, false);
    }
    this.desk.resetDesktopWindowPositions();
  }

  schedule(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 400);
  }

  save(): void {
    clearTimeout(this.saveTimer);
    if (!this.ready || !this.desk.settingsUser || !this.desk.isDesktopWmp || this.desk.isFullscreen) return;
    const windows = this.known().sort((a, b) => this.desk.getWindowZIndex(a) - this.desk.getWindowZIndex(b)).map((id): SavedWindow => {
      const maximized = this.desk.isWindowMaximized(id), dock = this.docked.get(id);
      return {id, open: this.isOpen(id), minimized: this.isMinimized(id), maximized, ...this.placement(id),
        ...(maximized && {restore: this.restoreOf(id)}), ...(dock && {zone: dock.zone, free: dock.free})};
    });
    const session: DesktopSession = {
      version: 1, windows: [...this.waiting, ...windows], browserUrl: this.desk.browserCurrentUrl, managerTab: this.desk.musicManagerTab,
      winamp: {shaded: !!this.desk.waShaded, eq: !!this.desk.waEqVisible, playlist: !!this.desk.waPlVisible}
    };
    const value = JSON.stringify(session);
    if (value === this.stored) return;
    try { localStorage.setItem(this.key, value); this.stored = value; } catch { /* The layout is a convenience: a full disk must not interrupt. */ }
  }

  private apply(saved: SavedWindow): void {
    const free = saved.maximized ? saved.restore! : saved.free ?? saved;
    this.settle(saved.id, free);
    if (saved.zone && saved.free && this.canDock(saved.id)) {
      this.docked.set(saved.id, {zone: saved.zone, free: this.placement(saved.id)});
      this.place(saved.id, this.bounds(saved.id, saved.zone));
    }
    if (saved.open && saved.maximized && this.desk.canMaximizeWindow(saved.id)) this.desk.toggleWindowMaximize(saved.id);
    this.setMinimized(saved.id, saved.minimized);
  }

  private arrange(): void {
    const open = this.order.filter(target => this.isOpen(target));
    // Minimized windows go to the back so that the active one is always visible.
    for (const target of [...open.filter(item => this.isMinimized(item)), ...open.filter(item => !this.isMinimized(item))]) this.desk.focusWindow(target);
  }

  // ── State of one window ──────────────────────────────────────────────────
  private known(): string[] { return [...Object.keys(WINDOW_FIELDS), ...this.desk.messengerConversations.map(item => item.target)]; }
  private conversation(target: string) { return this.desk.messengerConversations.find(item => item.target === target); }
  private isOpen(target: string): boolean {
    const fields = WINDOW_FIELDS[target];
    return fields ? !fields.open || !!this.desk[fields.open as keyof WindowDesk] : !!this.conversation(target);
  }
  private isMinimized(target: string): boolean {
    const fields = WINDOW_FIELDS[target];
    return fields ? !!this.desk[fields.minimized as keyof WindowDesk] : !!this.conversation(target)?.minimized;
  }
  private setMinimized(target: string, value: boolean): void {
    const fields = WINDOW_FIELDS[target], conversation = this.conversation(target);
    if (fields) this.desk[fields.minimized as keyof WindowDesk] = value as never;
    else if (conversation) conversation.minimized = value;
  }
  private restoreOf(target: string): Placement | undefined {
    const fields = WINDOW_FIELDS[target];
    return fields?.restore ? this.desk[fields.restore as keyof WindowDesk] as unknown as Placement : this.conversation(target)?.restore;
  }
  private placement(target: string): Placement { return copy({position: this.desk.getWindowPosition(target), size: this.desk.getWindowSize(target)}); }
  private place(target: string, {x, y, width, height}: Point & Size): void {
    this.desk.setWindowSize(target, {width, height});
    this.desk.setWindowPosition(target, {x, y});
  }
  private settle(target: string, wanted: Placement): void {
    const {x, y} = wanted.position;
    if (target === 'player' && this.desk.isWinampSkin) {
      this.desk.setWindowPosition(target, this.desk.clampPlayerWindowPosition(x, y, this.desk.getWindowSize(target)));
      return;
    }
    const size = WINDOW_FIELDS[target]?.fixedSize ? this.desk.getWindowSize(target) : this.desk.clampWindowSize(target, wanted.size.width, wanted.size.height);
    this.desk.setWindowSize(target, size);
    this.desk.setWindowPosition(target, this.desk.clampWindowPosition(x, y, size));
  }
}

const copy = ({position, size}: Placement): Placement => ({position: {...position}, size: {...size}});
