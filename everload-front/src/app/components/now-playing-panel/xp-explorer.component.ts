import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpEventType } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { catchError, concatMap, defer, forkJoin, from, map, Observable, of, Subscription } from 'rxjs';
import { MusicMetadataDto, MusicService } from '../../services/music.service';
import { NasPath, NasService } from '../../services/nas.service';
import { readXpValue, writeXpValues } from './xp-desktop-settings';
import { clock, ExplorerView, extension, Favourite, fileSize, freeName, parentOf, parts, Place, readExplorerSettings, samePlace, sortItems, SortKey, SORTS, VIEWS } from './xp-explorer-files';
import { XpFolderTreeComponent } from './xp-folder-tree.component';

export interface ExplorerTitle extends Place { title: string; icon: 'pc' | 'drive' | 'folder' | 'search'; }
export interface MenuEntry { label: string; run?: () => void; off?: boolean; tick?: boolean; dot?: boolean; bold?: boolean; key?: string; sub?: MenuEntry[]; raw?: boolean; line?: boolean; }
interface Menu { id: string; x: number; y: number; entries: MenuEntry[]; left: boolean; }
interface Carried { items: MusicMetadataDto[]; pathId: number; }
type Tag = 'title' | 'artist' | 'album' | 'year';
type Dialog =
  | { kind: 'message'; icon: 'warn' | 'error' | 'ask' | 'info'; title: string; text: string; yes?: () => void }
  | { kind: 'pick'; title: string; items: Carried; mode: 'copy' | 'move'; place: Place }
  | { kind: 'work'; title: string; name: string; done: number; total: number; stop: () => void }
  | { kind: 'props'; item: MusicMetadataDto; id: number | null; tab: 'general' | 'summary'; inside?: string }
  | { kind: 'tags'; tracks: MusicMetadataDto[]; use: Record<Tag, boolean>; value: Record<Tag, string> };

const PAGE = 250, STEP = 300, KEY = 'everload.windows.explorer', LINE: MenuEntry = { label: '', line: true };

/** What is inside the NAS Explorer window. It looks and answers like the Explorer of Windows XP. */
@Component({
  selector: 'app-xp-explorer', standalone: true, imports: [CommonModule, FormsModule, TranslateModule, XpFolderTreeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush, templateUrl: './xp-explorer.component.html', styleUrls: ['./xp-explorer-icons.css', './xp-explorer.component.css']
})
export class XpExplorerComponent implements OnInit, OnChanges, OnDestroy {
  @Input() user = '';
  @Input() manage = false;
  /** Asks for a folder from outside, such as "My music". */
  @Input() start: Place | null = null;
  /** Library and path of the song that sounds: "1:folder/song.mp3". */
  @Input() playing = '';
  /** Changes when files came back from the recycle bin. */
  @Input() revision = 0;
  @Output() moved = new EventEmitter<ExplorerTitle>();
  @Output() trashed = new EventEmitter<void>();
  @Output() bin = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();
  @ViewChild('files') files?: ElementRef<HTMLElement>;
  @ViewChild('upFiles') upFiles?: ElementRef<HTMLInputElement>;
  @ViewChild('upFolder') upFolder?: ElementRef<HTMLInputElement>;

  readonly tags: Tag[] = ['title', 'artist', 'album', 'year'];
  readonly columns: { key: SortKey; label: string }[] = [{ key: 'name', label: 'XPX.C_NAME' }, { key: 'size', label: 'XPX.C_SIZE' }, { key: 'type', label: 'XPX.C_TYPE' },
    { key: 'artist', label: 'XPX.C_ARTIST' }, { key: 'length', label: 'XPX.C_LENGTH' }, { key: 'date', label: 'XPX.C_DATE' }];
  settings = readExplorerSettings(null);
  drives: NasPath[] = [];
  place: Place = { pathId: null, sub: '' };
  address = '';
  items: MusicMetadataDto[] = [];
  shown: MusicMetadataDto[] = [];
  limit = STEP;
  loading = false;
  error = '';
  /** The words being searched, or null in a normal folder. */
  found: string | null = null;
  searching = false;
  query = '';
  searchAll = false;
  back: Place[] = [];
  forward: Place[] = [];
  selected = new Set<string>();
  focused = '';
  renaming: string | null = null;
  menu: Menu | null = null;
  dialog: Dialog | null = null;
  clipboard: (Carried & { mode: 'copy' | 'cut' }) | null = null;
  dragging: Carried | null = null;
  over = '';
  band: { x: number; y: number; width: number; height: number } | null = null;
  tree = 0;
  private anchor = '';
  private bandFrom: { x: number; y: number; keep: Set<string> } | null = null;
  private typed = '';
  private typedAt = 0;
  private request?: Subscription;
  private work?: Subscription;
  private slowClick?: ReturnType<typeof setTimeout>;

  constructor(private readonly nas: NasService, private readonly music: MusicService, private readonly translate: TranslateService,
    private readonly cdr: ChangeDetectorRef, private readonly host: ElementRef<HTMLElement>) {}

  // ── Beginning ─────────────────────────────────────────────────────────────
  ngOnInit(): void {
    this.settings = readExplorerSettings(readXpValue(this.user, KEY));
    this.loading = true;
    this.nas.getPaths().subscribe({
      next: drives => {
        this.drives = drives; this.loading = false;
        const wanted = this.start && (this.start.pathId === null || drives.some(drive => drive.id === this.start!.pathId)) ? this.start : null;
        this.open(wanted ?? { pathId: drives[0]?.id ?? null, sub: '' });
      },
      error: () => { this.loading = false; this.error = 'XPX.PATHS_ERROR'; this.cdr.markForCheck(); }
    });
  }
  ngOnChanges(changes: SimpleChanges): void {
    const start = this.start, asked = changes['start'] && !changes['start'].firstChange && start && this.drives.length, stale = changes['revision'] && !changes['revision'].firstChange;
    // Later: the desktop is still being drawn and the title of its window changes.
    if (asked || stale) queueMicrotask(() => {
      if (stale) { this.tree++; this.refresh(); }
      if (asked) this.go(start);
      this.cdr.markForCheck();
    });
  }
  ngOnDestroy(): void { this.request?.unsubscribe(); this.work?.unsubscribe(); clearTimeout(this.slowClick); }

  t(key: string, values?: object): string { return this.translate.instant(key, values); }
  private save(change: Partial<typeof this.settings>): void {
    this.settings = { ...this.settings, ...change };
    writeXpValues(this.user, { [KEY]: JSON.stringify(this.settings) });
  }

  // ── Moving around ─────────────────────────────────────────────────────────
  get atTop(): boolean { return this.place.pathId === null; }
  get driveName(): string { return this.nameOf({ pathId: this.place.pathId, sub: '' }); }
  nameOf(place: Place): string {
    if (place.pathId === null) return this.t('WINDOWS.MY_COMPUTER');
    return parts(place.sub).pop() ?? this.drives.find(drive => drive.id === place.pathId)?.name ?? 'NAS';
  }
  get parent(): Place | null {
    if (this.found !== null) return this.place;
    if (this.atTop) return null;
    return this.place.sub ? { pathId: this.place.pathId, sub: parentOf(this.place.sub) } : { pathId: null, sub: '' };
  }

  go(place: Place): void {
    if (samePlace(place, this.place) && this.found === null) { this.refresh(); return; }
    if (!samePlace(place, this.place)) { this.back = [...this.back, this.place].slice(-50); this.forward = []; }
    this.open(place);
  }
  goBack(): void {
    if (this.found !== null) { this.open(this.place); return; }
    const place = this.back[this.back.length - 1];
    if (!place) return;
    this.back = this.back.slice(0, -1); this.forward = [this.place, ...this.forward]; this.open(place);
  }
  goForward(): void {
    const [place, ...rest] = this.forward;
    if (!place) return;
    this.back = [...this.back, this.place]; this.forward = rest; this.open(place);
  }
  goUp(): void {
    const place = this.parent, from = this.found === null ? this.place : null;
    if (!place) return;
    this.go(place);
    // As in Windows, the folder one comes from stays marked.
    if (from) this.pickOne(place.pathId === null ? String(from.pathId) : `${from.pathId}:${from.sub}`);
  }

  private open(place: Place): void {
    this.place = place; this.found = null; this.items = this.shown = []; this.clearSelection(); this.limit = STEP;
    this.address = this.pathText(place);
    if (this.files) this.files.nativeElement.scrollTop = 0;
    this.announce(); this.load();
  }
  private announce(): void {
    const place = this.place.sub ? 'folder' : 'drive';
    if (this.found !== null) this.moved.emit({ ...this.place, title: this.t('XPX.SEARCH_RESULTS'), icon: 'search' });
    else this.moved.emit({ ...this.place, title: this.nameOf(this.place), icon: this.atTop ? 'pc' : place });
  }
  pathText(place: Place): string {
    return place.pathId === null ? this.t('WINDOWS.MY_COMPUTER') : [this.nameOf({ pathId: place.pathId, sub: '' }), ...parts(place.sub)].join('\\');
  }

  refresh(then?: () => void): void {
    if (this.found !== null) { this.search(); return; }
    this.load(then);
  }

  private load(then?: () => void): void {
    this.request?.unsubscribe(); this.error = '';
    const { pathId, sub } = this.place;
    if (pathId === null) {
      this.loading = false;
      this.show(this.drives.map(drive => ({ name: drive.name, path: String(drive.id), directory: true, size: 0, lastModified: '' } as MusicMetadataDto)));
      then?.(); return;
    }
    this.loading = true;
    this.music.invalidateBrowseCache(pathId, sub);
    this.request = this.allPages({ pathId, sub }).subscribe({
      next: ({ items, last }) => {
        this.loading = !last;
        this.show(items);
        if (last) then?.();
        this.cdr.markForCheck();
      },
      error: () => { this.loading = false; this.show([]); this.error = 'XPX.OPEN_ERROR'; this.cdr.markForCheck(); }
    });
  }

  /** The server answers in pages; a folder can hold thousands of songs. */
  private allPages(place: Place): Observable<{ items: MusicMetadataDto[]; last: boolean }> {
    return new Observable(out => {
      let items: MusicMetadataDto[] = [], current: Subscription;
      const next = (page: number) => {
        current = this.music.browse(place.pathId!, place.sub, page, PAGE).subscribe({
          next: result => {
            items = [...items, ...result.items];
            const last = !result.items.length || (page + 1) * PAGE >= (result.totalTracks || 0);
            out.next({ items, last });
            if (last) out.complete(); else next(page + 1);
          }, error: error => out.error(error)
        });
      };
      next(0);
      return () => current?.unsubscribe();
    });
  }

  private show(items: MusicMetadataDto[]): void {
    this.items = items;
    this.shown = sortItems(items, this.settings.sort, this.settings.down);
    const here = new Set(this.shown.map(item => this.key(item)));
    this.selected = new Set([...this.selected].filter(key => here.has(key) || this.loading));
  }

  /** Follows what was written in the address bar, checking that the folder is there. */
  travel(text: string): void {
    const names = parts(text.trim()), computer = this.t('WINDOWS.MY_COMPUTER').toLowerCase();
    if (names[0]?.toLowerCase() === computer) names.shift();
    if (!names.length) { this.go({ pathId: null, sub: '' }); return; }
    const drive = this.drives.find(item => item.name.toLowerCase() === names[0].toLowerCase());
    const missing = () => { this.address = this.pathText(this.place); this.say('error', 'XPX.ADDRESS', 'XPX.NOT_FOUND', { name: text.trim() }); };
    if (!drive) { missing(); return; }
    const folders = names.slice(1), last = folders[folders.length - 1], above = folders.slice(0, -1).join('/');
    if (!last) { this.go({ pathId: drive.id, sub: '' }); return; }
    this.nas.browse(drive.id, above || undefined).subscribe({
      next: files => {
        const folder = files.find(file => file.directory && file.name.toLowerCase() === last.toLowerCase());
        if (folder) this.go({ pathId: drive.id, sub: folder.path }); else missing();
        this.cdr.markForCheck();
      }, error: () => { missing(); this.cdr.markForCheck(); }
    });
  }

  // ── Searching ─────────────────────────────────────────────────────────────
  search(): void {
    const query = this.query.trim();
    if (!query) return;
    const everywhere = this.searchAll || this.atTop;
    const places: Place[] = everywhere ? this.drives.map(drive => ({ pathId: drive.id, sub: '' })) : [this.place];
    this.request?.unsubscribe();
    if (this.found === null) this.clearSelection();
    this.found = query; this.loading = true; this.error = ''; this.items = this.shown = []; this.limit = STEP; this.announce();
    this.request = forkJoin(places.map(place => this.music.search(place.pathId!, place.sub || undefined, query, 300).pipe(
      map(items => items.map(item => ({ ...item, nasPathId: item.nasPathId ?? place.pathId! })))))).subscribe({
      next: lists => { this.loading = false; this.show(lists.flat()); this.cdr.markForCheck(); },
      error: () => { this.loading = false; this.error = 'XPX.SEARCH_ERROR'; this.cdr.markForCheck(); }
    });
  }
  toggleSearch(): void {
    this.searching = !this.searching;
    if (this.searching) setTimeout(() => this.host.nativeElement.querySelector<HTMLInputElement>('.find input[type=search]')?.focus());
  }
  toggleTree(): void { this.searching = false; this.save({ side: this.settings.side === 'folders' ? 'tasks' : 'folders' }); }

  // ── Items ─────────────────────────────────────────────────────────────────
  idOf(item: MusicMetadataDto): number { return item.nasPathId ?? this.place.pathId!; }
  key(item: MusicMetadataDto): string { return this.atTop && this.found === null ? item.path : `${this.idOf(item)}:${item.path}`; }
  readonly byKey = (_: number, item: MusicMetadataDto): string => this.key(item);
  icon(item: MusicMetadataDto): string {
    if (this.atTop && this.found === null) return 'drive';
    return item.directory ? 'folder' : 'song';
  }
  type(item: MusicMetadataDto): string {
    if (this.icon(item) === 'drive') return this.t('XPX.DRIVE');
    return item.directory ? this.t('WINDOWS.TYPE_FOLDER') : this.t('XPX.SOUND', { type: extension(item.name).slice(1).toUpperCase() || 'MP3' });
  }
  size(bytes: number): string { return fileSize(bytes, this.translate.currentLang); }
  time(item: MusicMetadataDto): string { return clock(item.duration); }
  cover(item: MusicMetadataDto): string { return !item.directory && item.hasCover ? this.music.getPlaybackCoverUrl(item, this.idOf(item)) : ''; }
  folderOf(item: MusicMetadataDto): string { return this.pathText({ pathId: this.idOf(item), sub: parentOf(item.path) }); }
  isCut(item: MusicMetadataDto): boolean {
    return this.clipboard?.mode === 'cut' && this.clipboard.pathId === this.idOf(item) && this.clipboard.items.some(other => other.path === item.path);
  }
  get hasSongs(): boolean { return this.shown.some(item => !item.directory); }
  parentText(id: number, path: string): string { return this.pathText({ pathId: id, sub: parentOf(path) }); }
  get chosen(): MusicMetadataDto[] { return this.shown.filter(item => this.selected.has(this.key(item))); }
  get canChange(): boolean { return this.manage && !(this.atTop && this.found === null); }
  /** New things need a real folder, not a list of results. */
  get canAdd(): boolean { return this.manage && !this.atTop && this.found === null; }

  get statusLeft(): string {
    const chosen = this.chosen;
    if (chosen.length === 1 && !chosen[0].directory) return [this.type(chosen[0]), chosen[0].artist, this.time(chosen[0])].filter(Boolean).join(' · ');
    return chosen.length ? this.t('XPX.SELECTED', { count: chosen.length }) : this.t('XPX.OBJECTS', { count: this.shown.length });
  }
  get statusSize(): string {
    const total = (this.selected.size ? this.chosen : this.shown).reduce((sum, item) => sum + (item.size || 0), 0);
    return total ? this.size(total) : '';
  }

  activate(item: MusicMetadataDto): void {
    clearTimeout(this.slowClick);
    if (this.renaming) return;
    if (this.icon(item) === 'drive') this.go({ pathId: Number(item.path), sub: '' });
    else if (item.directory) this.go({ pathId: this.idOf(item), sub: item.path });
    else this.play(this.shown, item);
  }
  play(list: MusicMetadataDto[], first?: MusicMetadataDto): void {
    const tracks = list.filter(item => !item.directory);
    if (!tracks.length) return;
    this.music.setQueue(this.idOf(tracks[0]), tracks, Math.max(0, first ? tracks.indexOf(first) : 0));
  }
  /** One chosen folder plays what it has inside. */
  playChosen(): void {
    const chosen = this.chosen, folder = chosen.find(item => item.directory);
    if (chosen.some(item => !item.directory)) this.play(chosen);
    else if (folder) this.playFolder(this.icon(folder) === 'drive' ? { ...folder, nasPathId: Number(folder.path), path: '' } : folder);
  }
  playFolder(item: MusicMetadataDto): void {
    this.allPages({ pathId: this.idOf(item), sub: item.path }).subscribe({
      next: ({ items, last }) => {
        if (!last) return;
        const id = this.idOf(item), tracks = sortItems(items, 'name', false).filter(track => !track.directory);
        if (tracks.length) this.music.setQueue(id, tracks, 0); else this.say('info', 'NAS Explorer', 'XPX.NO_SONGS');
        this.cdr.markForCheck();
      }, error: () => this.fail()
    });
  }

  // ── Selecting ─────────────────────────────────────────────────────────────
  private clearSelection(): void { this.selected = new Set(); this.focused = this.anchor = ''; this.renaming = null; }
  private pickOne(key: string): void { this.selected = new Set([key]); this.focused = this.anchor = key; }

  click(item: MusicMetadataDto, event: MouseEvent): void {
    const key = this.key(item), again = this.selected.size === 1 && this.selected.has(key);
    clearTimeout(this.slowClick);
    if (event.shiftKey && this.anchor) this.range(key, event.ctrlKey || event.metaKey);
    else if (event.ctrlKey || event.metaKey) {
      const next = new Set(this.selected);
      if (!next.delete(key)) next.add(key);
      this.selected = next; this.focused = this.anchor = key;
    } else {
      this.pickOne(key);
      // A second, slow click on the name writes a new one.
      if (again && this.canChange && event.detail === 1 && (event.target as Element).closest?.('.label')) {
        this.slowClick = setTimeout(() => { this.beginRename(); this.cdr.markForCheck(); }, 600);
      }
    }
  }
  private range(key: string, add = false): void {
    const keys = this.shown.map(item => this.key(item)), from = keys.indexOf(this.anchor), to = keys.indexOf(key);
    if (from < 0 || to < 0) { this.pickOne(key); return; }
    this.selected = new Set([...(add ? this.selected : []), ...keys.slice(Math.min(from, to), Math.max(from, to) + 1)]);
    this.focused = key;
  }
  selectAll(): void { this.selected = new Set(this.shown.map(item => this.key(item))); }
  invert(): void { this.selected = new Set(this.shown.map(item => this.key(item)).filter(key => !this.selected.has(key))); }

  startBand(event: MouseEvent): void {
    const box = this.files!.nativeElement, target = event.target as Element;
    if (event.button !== 0 || target.closest('.item, input, .head')) return;
    const edge = box.getBoundingClientRect();
    if (event.clientX > edge.left + box.clientWidth || event.clientY > edge.top + box.clientHeight) return; // The scroll bar.
    const keep = event.ctrlKey || event.shiftKey ? this.selected : new Set<string>();
    this.selected = new Set(keep);
    this.bandFrom = { x: event.clientX - edge.left + box.scrollLeft, y: event.clientY - edge.top + box.scrollTop, keep };
    const move = (next: MouseEvent) => { this.moveBand(next); this.cdr.markForCheck(); };
    const end = () => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', end);
      this.bandFrom = this.band = null; this.cdr.markForCheck();
    };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', end);
  }
  private moveBand(event: MouseEvent): void {
    const box = this.files?.nativeElement, from = this.bandFrom;
    if (!box || !from) return;
    const edge = box.getBoundingClientRect();
    if (event.clientY > edge.bottom - 12) box.scrollTop += 14; else if (event.clientY < edge.top + 12) box.scrollTop -= 14;
    const x = Math.max(0, Math.min(event.clientX - edge.left, box.clientWidth)) + box.scrollLeft, y = Math.max(0, Math.min(event.clientY - edge.top, box.clientHeight)) + box.scrollTop;
    this.band = { x: Math.min(x, from.x), y: Math.min(y, from.y), width: Math.abs(x - from.x), height: Math.abs(y - from.y) };
    const next = new Set(from.keep);
    box.querySelectorAll<HTMLElement>('.item').forEach(item => {
      const at = item.getBoundingClientRect(), left = at.left - edge.left + box.scrollLeft, top = at.top - edge.top + box.scrollTop;
      if (left < this.band!.x + this.band!.width && left + at.width > this.band!.x && top < this.band!.y + this.band!.height && top + at.height > this.band!.y) next.add(item.dataset['key']!);
    });
    this.selected = next;
  }
  scrolled(): void {
    const box = this.files!.nativeElement;
    if (this.limit < this.shown.length && box.scrollTop + box.clientHeight > box.scrollHeight - 600) this.limit += STEP;
  }

  // ── Keyboard ──────────────────────────────────────────────────────────────
  @HostListener('keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (!this.dismiss()) return;
      event.preventDefault(); event.stopPropagation(); return;
    }
    if (this.dialog || (event.target as Element).closest('input, select')) return;
    if (this.menu) {
      if (this.menuKey(event)) event.preventDefault();
      return;
    }
    const inFiles = !!(event.target as Element).closest('.files');
    if (this.shortcut(event) || inFiles && this.fileKey(event)) { event.preventDefault(); event.stopPropagation(); }
  }
  /** Closes the innermost thing that is open. */
  private dismiss(): boolean {
    if (this.renaming) { this.renaming = null; this.focusFiles(); return true; }
    if (this.menu) { this.closeMenu(); this.focusFiles(); return true; }
    if (this.dialog) {
      if (this.dialog.kind === 'work') this.dialog.stop(); else this.dialog = null;
      this.focusFiles();
      return true;
    }
    if (this.clipboard?.mode === 'cut') { this.clipboard = null; return true; }
    if (this.selected.size) { this.selected = new Set(); return true; }
    return false;
  }
  private shortcut(event: KeyboardEvent): boolean {
    if (event.altKey) {
      if (event.key === 'ArrowLeft') this.goBack(); else if (event.key === 'ArrowRight') this.goForward(); else if (event.key === 'ArrowUp') this.goUp();
      else if (event.key === 'Enter') this.properties(); else return false;
      return true;
    }
    if (event.ctrlKey || event.metaKey) {
      const action: Record<string, () => void> = { a: () => this.selectAll(), c: () => this.toClipboard('copy'), x: () => this.toClipboard('cut'), v: () => this.paste() };
      const run = action[event.key.toLowerCase()];
      run?.(); return !!run;
    }
    switch (event.key) {
      case 'F2': this.beginRename(); return true;
      case 'F3': this.toggleSearch(); return true;
      case 'F5': this.refresh(); return true;
      case 'Delete': this.remove(); return true;
      default: return false;
    }
  }
  private fileKey(event: KeyboardEvent): boolean {
    if (event.key === 'Backspace') { this.goUp(); return true; }
    if (event.key === 'Enter') {
      const item = this.chosen.find(one => this.key(one) === this.focused) ?? this.chosen[0];
      if (item) this.activate(item);
      return true;
    }
    const keys = this.shown.map(item => this.key(item)), at = keys.indexOf(this.focused);
    if (!keys.length) return false;
    const across = this.across(), page = Math.max(1, Math.floor((this.files!.nativeElement.clientHeight || 300) / this.itemHeight())) * across.row;
    const steps: Record<string, number> = { ArrowDown: across.down, ArrowUp: -across.down, ArrowRight: across.right, ArrowLeft: -across.right, PageDown: page, PageUp: -page, Home: -keys.length, End: keys.length };
    if (event.key in steps) {
      const next = at < 0 && event.key !== 'End' ? 0 : Math.max(0, Math.min(keys.length - 1, at + steps[event.key]));
      if (event.shiftKey && this.anchor) this.range(keys[next]); else this.pickOne(keys[next]);
      this.reveal(next); return true;
    }
    if (event.key.length !== 1 || event.key === ' ' && !this.typed) return false;
    // Writing jumps to the name that starts like that.
    this.typed = event.timeStamp - this.typedAt < 900 ? this.typed + event.key : event.key; this.typedAt = event.timeStamp;
    const text = this.typed.toLowerCase(), repeated = [...text].every(letter => letter === text[0]);
    const from = text.length === 1 || repeated ? at + 1 : Math.max(0, at), wanted = repeated ? text[0] : text;
    const hit = [...this.shown.keys()].map(index => (index + from) % keys.length).find(index => this.shown[index].name.toLowerCase().startsWith(wanted));
    if (hit !== undefined) { this.pickOne(keys[hit]); this.reveal(hit); }
    return true;
  }
  /** How many places each arrow moves in the view being used. */
  private across(): { down: number; right: number; row: number } {
    const view = this.found !== null ? 'details' : this.settings.view;
    if (view === 'details') return { down: 1, right: 0, row: 1 };
    const drawn = Array.from(this.files!.nativeElement.querySelectorAll<HTMLElement>('.item')), first = drawn[0];
    if (!first) return { down: 1, right: 1, row: 1 };
    if (view === 'list') { const rows = Math.max(1, drawn.filter(item => item.offsetLeft === first.offsetLeft).length); return { down: 1, right: rows, row: 1 }; }
    const columns = Math.max(1, drawn.filter(item => item.offsetTop === first.offsetTop).length);
    return { down: columns, right: 1, row: columns };
  }
  private itemHeight(): number { return this.files!.nativeElement.querySelector<HTMLElement>('.item')?.offsetHeight || 20; }
  private reveal(index: number): void {
    if (index >= this.limit) this.limit = index + STEP;
    setTimeout(() => this.files?.nativeElement.querySelectorAll('.item')[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }
  private focusFiles(): void { setTimeout(() => this.files?.nativeElement.focus({ preventScroll: true })); }

  // ── Menus ─────────────────────────────────────────────────────────────────
  readonly bar = [['file', 'WINDOWS.MENU_FILE'], ['edit', 'WINDOWS.MENU_EDIT'], ['view', 'WINDOWS.MENU_VIEW'], ['favourites', 'WINDOWS.MENU_FAVORITES'], ['tools', 'WINDOWS.MENU_TOOLS'], ['help', 'WINDOWS.MENU_HELP']];

  toggleMenu(id: string, event: Event): void { if (this.menu?.id === id) this.closeMenu(); else this.showMenu(id, event.currentTarget as HTMLElement); }
  slideMenu(id: string, event: Event): void { if (this.menu && this.bar.some(([name]) => name === this.menu!.id) && this.menu.id !== id) this.showMenu(id, event.currentTarget as HTMLElement); }
  private showMenu(id: string, from: HTMLElement): void {
    const at = from.getBoundingClientRect();
    this.menuAt(id, at.left, at.bottom, this.entries(id));
  }
  private menuAt(id: string, x: number, y: number, entries: MenuEntry[]): void {
    this.menu = { id, x, y, entries, left: x > window.innerWidth - 440 };
    setTimeout(() => {
      const box = this.host.nativeElement.querySelector<HTMLElement>('.menu');
      if (!box || !this.menu) return;
      const { width, height } = box.getBoundingClientRect();
      this.menu = { ...this.menu, x: Math.max(4, Math.min(this.menu.x, window.innerWidth - width - 4)), y: Math.max(4, Math.min(this.menu.y, window.innerHeight - height - 4)) };
      box.focus({ preventScroll: true }); this.cdr.markForCheck();
    });
  }
  closeMenu(): void { this.menu = null; }
  @HostListener('document:mousedown', ['$event'])
  outside(event: Event): void { if (this.menu && !(event.target as Element).closest?.('app-xp-explorer .menu, app-xp-explorer .opens')) this.closeMenu(); }

  choose(entry: MenuEntry): void {
    if (entry.off || entry.sub || !entry.run) return;
    this.closeMenu(); this.focusFiles(); entry.run();
  }
  private menuKey(event: KeyboardEvent): boolean {
    const box = this.host.nativeElement.querySelector('.menu'), now = document.activeElement as HTMLElement;
    const list = now?.closest('.menu ul') ?? box?.querySelector('ul');
    const buttons = Array.from(list?.querySelectorAll<HTMLElement>(':scope > li > button:not(:disabled)') ?? []), at = buttons.indexOf(now);
    const move = (index: number) => buttons[(index + buttons.length) % buttons.length]?.focus();
    switch (event.key) {
      case 'ArrowDown': move(at + 1); return true;
      case 'ArrowUp': move(at < 0 ? -1 : at - 1); return true;
      case 'Home': move(0); return true;
      case 'End': move(-1); return true;
      case 'ArrowLeft': case 'ArrowRight': {
        const side = event.key === 'ArrowRight' ? 1 : -1, inner = now?.parentElement?.querySelector<HTMLElement>(':scope > ul button:not(:disabled)');
        if (side > 0 && inner) { inner.focus(); return true; }
        if (side < 0 && list?.parentElement?.matches('li')) { list.parentElement.querySelector<HTMLElement>(':scope > button')?.focus(); return true; }
        const index = this.bar.findIndex(([name]) => name === this.menu!.id);
        if (index < 0) return true;
        const next = (index + side + this.bar.length) % this.bar.length;
        this.showMenu(this.bar[next][0], this.host.nativeElement.querySelectorAll<HTMLElement>('.menubar button')[next]); return true;
      }
      default: return false;
    }
  }

  private entries(id: string): MenuEntry[] {
    const one = this.chosen.length === 1, some = this.chosen.length > 0, change = this.canChange && some;
    const ops: MenuEntry[] = [
      { label: 'PLAYER.CUT', key: 'Ctrl+X', off: !change, run: () => this.toClipboard('cut') }, { label: 'COMMON.COPY', key: 'Ctrl+C', off: !change, run: () => this.toClipboard('copy') },
      { label: 'PLAYER.PASTE', key: 'Ctrl+V', off: !this.canAdd || !this.clipboard, run: () => this.paste() }];
    const own: MenuEntry[] = [{ label: 'COMMON.DELETE', key: this.t('XPX.KEY_DELETE'), off: !change, run: () => this.remove() },
      { label: 'COMMON.RENAME', key: 'F2', off: !change || !one, run: () => this.beginRename() }, { label: 'XPX.PROPERTIES', key: 'Alt+↵', off: this.chosen.length > 1, run: () => this.properties() }];
    switch (id) {
      case 'file': return [{ label: 'XPX.OPEN', bold: true, off: !one, run: () => this.activate(this.chosen[0]) }, { label: 'XPX.PLAY_ALL', off: !this.hasSongs, run: () => this.play(this.shown) }, LINE,
        { label: 'WINDOWS.NAV_NEW_FOLDER', off: !this.canAdd, run: () => this.newFolder() }, { label: 'WINDOWS.NAV_UPLOAD_FILES', off: !this.canAdd, run: () => this.upFiles?.nativeElement.click() },
        { label: 'WINDOWS.NAV_UPLOAD_FOLDER', off: !this.canAdd, run: () => this.upFolder?.nativeElement.click() }, { label: 'DOWNLOAD', off: !some || this.atTop && this.found === null, run: () => this.download() },
        LINE, ...own, LINE, { label: 'COMMON.CLOSE', run: () => this.closed.emit() }];
      case 'edit': return [...ops, LINE, { label: 'XPX.COPY_TO', off: !change, run: () => this.pick('copy') }, { label: 'XPX.MOVE_TO', off: !change, run: () => this.pick('move') }, LINE,
        { label: 'XPX.SELECT_ALL', key: 'Ctrl+A', off: !this.shown.length, run: () => this.selectAll() }, { label: 'XPX.INVERT', off: !this.shown.length, run: () => this.invert() }];
      case 'view': return [{ label: 'XPX.STATUS_BAR', tick: this.settings.status, run: () => this.save({ status: !this.settings.status }) },
        { label: 'XPX.FOLDERS', tick: this.settings.side === 'folders' && !this.searching, run: () => this.toggleTree() }, LINE, ...this.viewEntries(), LINE, this.arrange(), LINE,
        { label: 'XPX.GO_TO', sub: [{ label: 'WINDOWS.NAV_BACK', key: 'Alt+←', off: !this.back.length, run: () => this.goBack() }, { label: 'XPX.FORWARD', key: 'Alt+→', off: !this.forward.length, run: () => this.goForward() }, { label: 'XPX.UP', key: 'Alt+↑', off: !this.parent, run: () => this.goUp() }] },
        { label: 'ADMIN.REFRESH', key: 'F5', run: () => this.refresh() }];
      case 'views': return this.viewEntries();
      case 'places': return [{ label: 'WINDOWS.MY_COMPUTER', run: () => this.go({ pathId: null, sub: '' }) }, ...this.drives.map(drive => ({ label: drive.name, raw: true, run: () => this.go({ pathId: drive.id, sub: '' }) }))];
      case 'favourites': {
        const saved = this.settings.favourites.some(item => samePlace(item, this.place));
        return [{ label: saved ? 'XPX.FAV_REMOVE' : 'XPX.FAV_ADD', off: this.atTop, run: () => this.toggleFavourite() }, ...(this.settings.favourites.length ? [LINE] : []),
          ...this.settings.favourites.map((item: Favourite) => ({ label: item.name, raw: true, run: () => this.go({ pathId: item.pathId, sub: item.sub }) }))];
      }
      case 'tools': return [{ label: 'COMMON.EDIT_METADATA', off: !this.canTag, run: () => this.editTags() }, { label: 'XPX.SEARCH', key: 'F3', run: () => { this.searching = false; this.toggleSearch(); } }, { label: 'WINDOWS.BIN', run: () => this.bin.emit() }];
      default: return [{ label: 'XPX.SHORTCUTS', run: () => this.say('info', 'XPX.SHORTCUTS', 'XPX.SHORTCUTS_TEXT') }, { label: 'XPX.ABOUT', run: () => this.say('info', 'NAS Explorer', 'XPX.ABOUT_TEXT') }];
    }
  }
  private viewEntries(): MenuEntry[] { return VIEWS.map(view => ({ label: 'XPX.V_' + view.toUpperCase(), dot: this.settings.view === view, run: () => this.setView(view) })); }
  private arrange(): MenuEntry { return { label: 'XPX.ARRANGE', sub: SORTS.map(key => ({ label: 'XPX.C_' + key.toUpperCase(), dot: this.settings.sort === key, run: () => this.sortBy(key, false) })) }; }

  contextMenu(event: MouseEvent, item: MusicMetadataDto | null): void {
    if ((event.target as Element).closest?.('input')) return;
    event.preventDefault(); event.stopPropagation();
    if (item && !this.selected.has(this.key(item))) this.pickOne(this.key(item)); else if (!item) this.selected = new Set();
    const [cut, copy, paste] = this.entries('edit'), own = this.entries('file').slice(-5, -2);
    const manage = (...entries: MenuEntry[]) => this.manage ? entries : [];
    if (!item) {
      this.menuAt('context', event.clientX, event.clientY, [{ label: 'WINDOWS.MENU_VIEW', sub: this.viewEntries() }, this.arrange(), { label: 'ADMIN.REFRESH', run: () => this.refresh() },
        ...manage(LINE, paste, LINE, { label: 'WINDOWS.NAV_NEW_FOLDER', off: !this.canAdd, run: () => this.newFolder() }, { label: 'WINDOWS.NAV_UPLOAD_FILES', off: !this.canAdd, run: () => this.upFiles?.nativeElement.click() }), LINE, own[2]]);
      return;
    }
    const chosen = this.chosen, many = chosen.length > 1, drive = this.icon(item) === 'drive';
    this.menuAt('context', event.clientX, event.clientY, [
      { label: item.directory ? 'XPX.OPEN' : 'COMMON.PLAY', bold: true, run: () => many && !item.directory ? this.play(chosen) : this.activate(item) },
      ...(item.directory ? [{ label: 'COMMON.PLAY', run: () => this.playChosen() }] : []),
      ...(this.found !== null ? [{ label: 'XPX.OPEN_PLACE', run: () => this.openContaining(item) }] : []),
      ...(drive ? [LINE, own[2]] : [{ label: 'DOWNLOAD', run: () => this.download() }, ...manage(LINE, cut, copy, ...(item.directory && !many && this.clipboard ? [{ label: 'PLAYER.PASTE', run: () => this.paste({ pathId: this.idOf(item), sub: item.path }) }] : [])),
        ...manage(LINE, own[0], own[1], ...(this.canTag ? [{ label: 'COMMON.EDIT_METADATA', run: () => this.editTags() }] : [])), LINE, own[2]])]);
  }
  /** Leaves the results and marks the song inside its folder. */
  openContaining(item: MusicMetadataDto): void {
    const id = this.idOf(item), path = item.path;
    this.go({ pathId: id, sub: parentOf(path) }); this.pickOne(`${id}:${path}`);
  }

  setView(view: ExplorerView): void { this.save({ view }); }
  sortBy(key: SortKey, turn = true): void {
    this.save({ sort: key, down: turn && this.settings.sort === key ? !this.settings.down : false });
    this.shown = sortItems(this.items, this.settings.sort, this.settings.down);
  }
  isClosed(pane: string): boolean { return this.settings.closed.includes(pane); }
  togglePane(pane: string): void { this.save({ closed: this.isClosed(pane) ? this.settings.closed.filter(name => name !== pane) : [...this.settings.closed, pane] }); }
  private toggleFavourite(): void {
    const { pathId, sub } = this.place, rest = this.settings.favourites.filter(item => !samePlace(item, this.place));
    this.save({ favourites: rest.length < this.settings.favourites.length ? rest : [...rest, { pathId, sub, name: this.nameOf(this.place) }] });
  }

  // ── Dialogs ───────────────────────────────────────────────────────────────
  private say(icon: 'warn' | 'error' | 'ask' | 'info', title: string, text: string, values?: object, yes?: () => void): void {
    this.dialog = { kind: 'message', icon, title: this.t(title), text: this.t(text, values), yes }; this.focusDialog(); this.cdr.markForCheck();
  }
  private fail(error?: any): void { this.dialog = null; this.say('error', 'XPX.ERROR', error?.error?.error || 'XPX.FAILED'); }
  private focusDialog(): void { setTimeout(() => (this.host.nativeElement.querySelector<HTMLElement>('.dialog [data-first]') ?? this.host.nativeElement.querySelector<HTMLElement>('.dialog button'))?.focus()); }
  answer(yes: boolean): void {
    const run = yes && this.dialog?.kind === 'message' ? this.dialog.yes : undefined;
    this.dialog = null; this.focusFiles(); run?.();
  }
  keepInside(event: Event): void {
    const key = event as KeyboardEvent, buttons = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.dialog :is(button, input):not(:disabled)')), at = buttons.indexOf(document.activeElement as HTMLElement);
    if (!buttons.length) return;
    if (key.shiftKey && at <= 0) { key.preventDefault(); buttons[buttons.length - 1].focus(); } else if (!key.shiftKey && at === buttons.length - 1) { key.preventDefault(); buttons[0].focus(); }
  }

  properties(): void {
    const item = this.chosen[0], id = this.found === null && this.atTop ? Number(item?.path) || null : this.place.pathId;
    if (this.chosen.length > 1) return;
    const drive = this.found === null && this.atTop, target = item && !drive ? item
      : { name: item?.name ?? this.nameOf(this.place), path: drive ? '' : this.place.sub, directory: true, size: 0, lastModified: '' } as MusicMetadataDto;
    const library = item && !drive ? this.idOf(item) : id, dialog: Dialog = { kind: 'props', item: target, id: library, tab: 'general' };
    this.dialog = dialog; this.focusDialog();
    if (!target.directory || library === null) return;
    this.nas.browse(library, target.path || undefined).subscribe({
      next: files => {
        const folders = files.filter(file => file.directory).length, songs = files.filter(file => !file.directory);
        dialog.inside = this.t('XPX.CONTAINS', { files: songs.length, folders }); dialog.item = { ...target, size: songs.reduce((sum, file) => sum + (file.size || 0), 0) };
        this.cdr.markForCheck();
      }, error: () => {}
    });
  }

  // ── Tags ──────────────────────────────────────────────────────────────────
  get canTag(): boolean { const chosen = this.chosen; return this.canChange && chosen.length > 0 && chosen.length <= 100 && chosen.every(item => !item.directory); }
  editTags(): void {
    if (!this.canTag) return;
    const tracks = this.chosen, one = tracks.length === 1 ? tracks[0] : null;
    this.dialog = { kind: 'tags', tracks, use: { title: false, artist: false, album: false, year: false }, value: { title: one?.title || '', artist: one?.artist || '', album: one?.album || '', year: '' } };
    this.focusDialog();
  }
  canSaveTags(): boolean {
    const dialog = this.dialog;
    return dialog?.kind === 'tags' && this.tags.some(tag => dialog.use[tag]) && this.tags.every(tag => !dialog.use[tag] || !!dialog.value[tag].trim());
  }
  saveTags(): void {
    const dialog = this.dialog;
    if (dialog?.kind !== 'tags' || !this.canSaveTags()) return;
    const pick = (tag: Tag, old: string) => dialog.use[tag] ? dialog.value[tag].trim() : old;
    this.runAll('XPX.SAVING', dialog.tracks, item => this.nas.updateMetadata(this.idOf(item), item.path, pick('title', item.title || item.name), pick('artist', item.artist || ''), pick('album', item.album || ''), pick('year', '')));
  }

  // ── Changing files ────────────────────────────────────────────────────────
  /** One after another, going on after a failure and telling at the end what could not be done. */
  private runAll(title: string, items: MusicMetadataDto[], step: (item: MusicMetadataDto) => Observable<unknown>, done?: () => void): void {
    let count = 0; const errors: string[] = [];
    const end = () => {
      this.dialog = null; this.tree++; done?.(); this.refresh(); this.focusFiles();
      if (errors.length) this.say('error', 'XPX.ERROR', items.length > 1 ? 'XPX.FAILED_SOME' : errors[0], { count: errors.length, total: items.length, why: errors[0] });
      this.cdr.markForCheck();
    };
    const dialog: Dialog = { kind: 'work', title: this.t(title), name: items[0].name, done: 0, total: items.length, stop: () => { this.work?.unsubscribe(); end(); } };
    this.dialog = dialog;
    this.work = from(items).pipe(concatMap(item => defer(() => { dialog.name = item.name; this.cdr.markForCheck(); return step(item); })
      .pipe(catchError(error => { errors.push(error?.error?.error || this.t('XPX.FAILED')); return of(null); }), map(() => { dialog.done = ++count; return count; })))).subscribe({ complete: end });
  }

  toClipboard(mode: 'copy' | 'cut'): void {
    const items = this.chosen;
    if (!this.canChange || !items.length) return;
    this.clipboard = { ...this.carry(items), mode };
  }
  /** Files travel together only when they come from the same library. */
  private carry(items: MusicMetadataDto[]): Carried { const pathId = this.idOf(items[0]); return { items: items.filter(item => this.idOf(item) === pathId), pathId }; }

  paste(to: Place = this.place): void {
    const held = this.clipboard;
    if (!held || !this.manage || to.pathId === null || this.found !== null && to === this.place) return;
    this.transfer(held.mode === 'cut' ? 'move' : 'copy', held, to);
  }

  transfer(mode: 'copy' | 'move', from_: Carried, to: Place): void {
    if (!this.manage || to.pathId === null) return;
    const { items, pathId } = from_, same = pathId === to.pathId;
    if (mode === 'move' && !same) { this.say('error', 'XPX.ERROR', 'XPX.OTHER_DRIVE'); return; }
    if (same && items.some(item => item.directory && (to.sub === item.path || to.sub.startsWith(item.path + '/')))) { this.say('error', 'XPX.ERROR', 'XPX.INSIDE_SELF'); return; }
    if (same && items.some(item => parentOf(item.path) === to.sub)) { this.say('error', 'XPX.ERROR', 'XPX.SAME_PLACE'); return; }
    const run = () => this.runAll(mode === 'copy' ? 'XPX.COPYING' : 'XPX.MOVING', items,
      item => mode === 'copy' ? this.nas.copyFile(pathId, item.path, to.pathId!, to.sub) : this.nas.move(pathId, item.path, to.sub),
      () => { if (mode === 'move') this.clipboard = null; });
    if (mode === 'move') { run(); return; } // The server never moves over something that exists.
    // Copying would write over what is there, so it is asked first.
    this.nas.browse(to.pathId, to.sub || undefined).subscribe({
      next: files => {
        const there = new Set(files.map(file => file.name.toLowerCase())), repeated = items.filter(item => there.has(item.name.toLowerCase()));
        if (repeated.length) this.say('warn', 'XPX.REPLACE_TITLE', repeated.length === 1 ? 'XPX.REPLACE_ONE' : 'XPX.REPLACE_MANY', { name: repeated[0].name, count: repeated.length }, run);
        else run();
        this.cdr.markForCheck();
      }, error: error => this.fail(error)
    });
  }

  pick(mode: 'copy' | 'move'): void {
    const items = this.chosen;
    if (!this.canChange || !items.length) return;
    this.dialog = { kind: 'pick', title: this.t(mode === 'copy' ? 'XPX.PICK_COPY' : 'XPX.PICK_MOVE', { count: items.length }), items: this.carry(items), mode, place: { ...this.place } };
    this.focusDialog();
  }
  picked(): void {
    const dialog = this.dialog;
    if (dialog?.kind !== 'pick' || dialog.place.pathId === null) return;
    this.dialog = null; this.transfer(dialog.mode, dialog.items, dialog.place);
  }

  remove(): void {
    const items = this.chosen;
    if (!this.canChange || !items.length) return;
    this.say('ask', 'XPX.DELETE_TITLE', items.length === 1 ? 'WINDOWS.BIN_SEND_ONE' : 'WINDOWS.BIN_SEND_MANY', { name: items[0].name, count: items.length },
      () => this.runAll('XPX.DELETING', items, item => this.nas.trashFile(this.idOf(item), item.path), () => this.trashed.emit()));
  }

  newFolder(): void {
    if (!this.canAdd) return;
    const place = this.place, name = freeName(this.t('WINDOWS.NAV_NEW_FOLDER'), this.items.map(item => item.name));
    this.nas.mkdir(place.pathId!, name, place.sub || undefined).subscribe({
      next: () => { this.tree++; this.refresh(() => { this.pickOne(`${place.pathId}:${[...parts(place.sub), name].join('/')}`); this.reveal(this.shown.findIndex(item => this.key(item) === this.focused)); this.beginRename(); }); },
      error: error => this.fail(error)
    });
  }

  beginRename(): void {
    const item = this.chosen[0];
    if (!this.canChange || this.chosen.length !== 1) return;
    this.renaming = this.key(item); this.cdr.markForCheck();
    setTimeout(() => {
      const box = this.host.nativeElement.querySelector<HTMLInputElement>('.item input');
      box?.focus(); box?.setSelectionRange(0, item.directory ? item.name.length : item.name.length - extension(item.name).length);
    });
  }
  finishRename(item: MusicMetadataDto, text: string, byKey = false): void {
    if (this.renaming !== this.key(item)) return;
    this.renaming = null; if (byKey) this.focusFiles();
    let name = text.trim(); const end = item.directory ? '' : extension(item.name), id = this.idOf(item);
    if (!name || name === item.name) return;
    if (/[\\/:*?"<>|]/.test(name)) { this.say('error', 'XPX.ERROR', 'XPX.BAD_NAME'); return; }
    if (end && !name.toLowerCase().endsWith(end.toLowerCase())) name += end;
    this.nas.rename(id, item.path, name).subscribe({
      next: () => {
        this.pickOne(`${id}:${[...parts(parentOf(item.path)), name].join('/')}`);
        if (item.directory) this.tree++;
        this.refresh();
        this.cdr.markForCheck();
      },
      error: error => this.fail(error)
    });
  }

  // ── From and to the computer ──────────────────────────────────────────────
  chosenFiles(event: Event, folder = false): void {
    const input = event.target as HTMLInputElement, files = Array.from(input.files ?? []);
    this.upload(this.place, files, folder ? files.map(file => (file as any).webkitRelativePath || file.name) : undefined);
    input.value = '';
  }
  upload(to: Place, files: File[], paths?: string[]): void {
    if (!this.manage || to.pathId === null || !files.length) return;
    const end = () => { this.dialog = null; this.tree++; this.refresh(); this.focusFiles(); this.cdr.markForCheck(); };
    const dialog: Dialog = { kind: 'work', title: this.t('XPX.UPLOADING'), name: files.length === 1 ? files[0].name : this.t('XPX.OBJECTS', { count: files.length }), done: 0, total: 0, stop: () => { this.work?.unsubscribe(); end(); } };
    this.dialog = dialog;
    this.work = this.nas.uploadFiles(to.pathId, to.sub || undefined, files, paths).subscribe({
      next: (event: any) => { if (event.type === HttpEventType.UploadProgress) { dialog.done = event.loaded; dialog.total = event.total || 0; this.cdr.markForCheck(); } },
      complete: end, error: error => this.fail(error)
    });
  }
  download(): void {
    for (const item of this.chosen) {
      const file = item.directory ? this.nas.downloadFolderZip(this.idOf(item), item.path) : this.nas.downloadFile(this.idOf(item), item.path);
      file.subscribe({
        next: blob => {
          const link = document.createElement('a'); link.href = URL.createObjectURL(blob);
          link.download = item.directory ? item.name + '.zip' : item.name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        }, error: () => this.fail()
      });
    }
  }

  // ── Dragging ──────────────────────────────────────────────────────────────
  startDrag(event: DragEvent, item: MusicMetadataDto): void {
    if (!this.canChange || this.renaming) { event.preventDefault(); return; }
    clearTimeout(this.slowClick);
    if (!this.selected.has(this.key(item))) this.pickOne(this.key(item));
    this.dragging = this.carry(this.chosen);
    event.dataTransfer?.setData('text/plain', this.dragging.items.map(one => one.name).join('\n'));
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove';
  }
  endDrag(): void { this.dragging = null; this.over = ''; }
  dragOver(event: DragEvent, folder: MusicMetadataDto | null): void {
    const outside = !this.dragging && !!event.dataTransfer?.types.includes('Files');
    if (!this.manage || !this.dragging && !outside || folder && !folder.directory || !folder && !this.canAdd) return;
    event.preventDefault(); event.stopPropagation(); this.over = folder ? this.key(folder) : '';
    if (event.dataTransfer) event.dataTransfer.dropEffect = outside || event.ctrlKey ? 'copy' : 'move';
  }
  drop(event: DragEvent, folder: MusicMetadataDto | null): void {
    if (folder && !folder.directory) return;
    event.stopPropagation();
    if (!folder) this.dropOn(event, this.place);
    else this.dropOn(event, this.icon(folder) === 'drive' ? { pathId: Number(folder.path), sub: '' } : { pathId: this.idOf(folder), sub: folder.path });
  }
  dropOn(event: DragEvent, to: Place): void {
    event.preventDefault();
    const held = this.dragging; this.endDrag();
    if (held) {
      if (held.pathId === to.pathId && held.items.some(item => item.path === to.sub || parentOf(item.path) === to.sub)) return; // Dropped where it was.
      // Between libraries Windows copies, as between two drives.
      this.transfer(event.ctrlKey || held.pathId !== to.pathId ? 'copy' : 'move', held, to); return;
    }
    const entries = Array.from(event.dataTransfer?.items ?? []).map(item => item.webkitGetAsEntry?.()), files = Array.from(event.dataTransfer?.files ?? []);
    if (entries.some(entry => entry?.isDirectory)) { this.say('info', 'NAS Explorer', 'XPX.DROP_FOLDER'); return; }
    if (to.pathId !== null && (to !== this.place || this.found === null)) this.upload(to, files);
  }
}
