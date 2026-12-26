import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { CHAT_STICKERS, ChatSticker } from './chat-expression-catalog';
import { PersonalStickersService, StickerPack } from './personal-stickers.service';
import { parseSignalPackLink } from './signal-sticker-pack';
import { cleanName, MAX_BATCH, pairFiles, StickerPackSource } from './sticker-import';
import { fileKind } from './sticker-media';
import { stickerPlayer } from './sticker-player';

type Shelf = 'recent' | 'original' | 'mine' | number;
const LIMIT = 500;

@Component({
  selector: 'app-sticker-library', standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, TranslateModule],
  templateUrl: './sticker-library.component.html',
  styleUrls: ['./sticker-library.component.css']
})
export class StickerLibraryComponent implements OnInit, OnChanges, OnDestroy {
  @Input() username = '';
  @Input() busy = false;
  @Input() query = '';
  @Output() stickerSelected = new EventEmitter<ChatSticker>();

  readonly player = stickerPlayer;
  readonly limit = LIMIT;
  shelf: Shelf = 'original';
  packs: StickerPack[] = [];
  collection: ChatSticker[] = [];
  recents: string[] = [];
  loading = false;
  working = false;
  progress = '';
  error = '';

  adding = false;
  target: number | 'mine' | 'new' = 'mine';
  newName = '';
  link = '';
  dragging = false;

  editing = false;
  selected: ChatSticker | null = null;
  packName = '';
  confirming: 'pack' | 'sticker' | null = null;

  private items = new Map<string, ChatSticker>();
  private loose: ChatSticker[] = [];
  private loadedUser = '';
  private generation = 0;
  private destroyed = false;

  constructor(private readonly library: PersonalStickersService) {}

  ngOnInit(): void { void this.load(); }
  ngOnDestroy(): void { this.destroyed = true; this.generation++; stickerPlayer.stop(); }

  ngOnChanges(): void {
    if (this.loadedUser === this.username) return;
    const first = !this.loadedUser;
    this.loadedUser = this.username;
    this.setLibrary([], []);
    this.shelf = 'original';
    this.adding = this.editing = false;
    this.selected = null;
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || '[]');
      this.recents = Array.isArray(saved) ? saved.filter((id: unknown) => typeof id === 'string').slice(0, 24) : [];
    } catch { this.recents = []; }
    if (!first) void this.load();
  }

  async load(): Promise<void> {
    const generation = ++this.generation;
    this.loading = true;
    try {
      const [collection, packs] = await Promise.all([this.library.list(), this.library.packs()]);
      if (generation !== this.generation) return;
      this.setLibrary(collection, packs);
      if (this.error === 'CHAT.STICKER_LOAD_ERROR') this.error = '';
    } catch { if (generation === this.generation) this.error = 'CHAT.STICKER_LOAD_ERROR'; }
    finally { if (generation === this.generation) this.loading = false; }
  }

  private setLibrary(collection: ChatSticker[], packs: StickerPack[]): void {
    this.collection = collection;
    this.packs = packs;
    this.items = new Map([...CHAT_STICKERS, ...collection].map(item => [item.id, item]));
    const packed = new Set(packs.flatMap(pack => pack.stickers));
    this.loose = collection.filter(item => !packed.has(item.id));
    if (typeof this.shelf === 'number' && !this.pack) this.shelf = 'mine';
    if (this.selected) this.selected = this.items.get(this.selected.id) || null;
    if (typeof this.target === 'number' && !packs.some(pack => pack.id === this.target)) this.target = 'mine';
  }

  // ── Browsing ───────────────────────────────────────────────────────────────
  get pack(): StickerPack | undefined { return this.packs.find(pack => pack.id === this.shelf); }
  get personal(): boolean { return this.shelf === 'mine' || typeof this.shelf === 'number'; }

  get visible(): ChatSticker[] {
    const query = this.normalize(this.query.trim());
    if (query && !this.editing) {
      const packs = new Map(this.packs.flatMap(pack => pack.stickers.map(id => [id, pack.name] as const)));
      return [...this.items.values()].filter(item => this.normalize(`${item.label} ${item.id} ${packs.get(item.id) || ''}`).includes(query));
    }
    if (this.shelf === 'original') return [...CHAT_STICKERS];
    if (this.shelf === 'mine') return this.loose;
    return this.resolve(this.shelf === 'recent' ? this.recents : this.pack?.stickers || []);
  }

  cover(pack: StickerPack): string | undefined { return this.resolve(pack.stickers.slice(0, 1))[0]?.src; }
  private resolve(ids: string[]): ChatSticker[] { return ids.map(id => this.items.get(id)).filter((item): item is ChatSticker => !!item); }
  byId(_: number, item: {id: string | number}): string | number { return item.id; }

  show(shelf: Shelf): void {
    this.shelf = shelf;
    this.adding = this.editing = false;
    this.selected = this.confirming = null;
    this.error = '';
    stickerPlayer.stop();
  }

  choose(sticker: ChatSticker): void {
    if (this.editing) {
      this.selected = this.selected === sticker ? null : sticker;
      this.confirming = null;
      return;
    }
    this.recents = [sticker.id, ...this.recents.filter(id => id !== sticker.id)].slice(0, 24);
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.recents)); } catch {}
    this.stickerSelected.emit(sticker);
  }

  // ── Adding ─────────────────────────────────────────────────────────────────
  toggleAdd(): void {
    this.adding = !this.adding;
    this.editing = false;
    this.selected = this.confirming = null;
    this.error = '';
    if (this.adding) this.target = typeof this.shelf === 'number' ? this.shelf : 'mine';
  }

  pick(input: HTMLInputElement): void {
    const files = Array.from(input.files || []);
    input.value = '';
    void this.importFiles(files);
  }

  drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging = false;
    if (!this.adding) this.toggleAdd();
    void this.importFiles(Array.from(event.dataTransfer?.files || []));
  }

  async importFiles(files: File[]): Promise<void> {
    if (this.working || !files.length) return;
    if (files.length > MAX_BATCH) { this.error = 'CHAT.STICKER_BATCH_LIMIT'; return; }
    const archives = files.filter(file => fileKind(file) === 'archive');
    const {stickers, unused} = pairFiles(files.filter(file => !archives.includes(file)));
    let error = unused ? (stickers.length || archives.length || files.some(file => fileKind(file) !== 'audio') ? 'CHAT.STICKER_IMPORT_ERROR' : 'CHAT.STICKER_AUDIO_ALONE') : '';
    await this.work(async () => {
      for (const file of archives) {
        try { error = await this.importPack(await this.library.openArchive(file)) || error; }
        catch { error = 'CHAT.STICKER_ARCHIVE_ERROR'; }
      }
      if (stickers.length) {
        const source = {title: this.newName, size: stickers.length, sticker: async (index: number) => stickers[index]};
        error = await (this.target === 'new' ? this.importPack(source, false) : this.upload(source, this.target === 'mine' ? null : this.target)) || error;
      }
    });
    if (error) this.error = error;
  }

  async importLink(): Promise<void> {
    if (this.working || !this.link.trim()) return;
    if (!parseSignalPackLink(this.link)) {
      this.error = /sigstick\.com/i.test(this.link) ? 'CHAT.STICKER_LINK_SIGSTICK' : 'CHAT.STICKER_LINK_INVALID';
      return;
    }
    let error = '';
    await this.work(async () => {
      try {
        error = await this.importPack(await this.library.openPack(this.link));
        if (!error) this.link = '';
      } catch { error = 'CHAT.STICKER_LINK_ERROR'; }
    });
    if (error) this.error = error;
  }

  /** Packs that came whole can be passed on whole; the user's own ones stay private until they say so. */
  private async importPack(source: StickerPackSource, shared = true): Promise<string> {
    const pack = await this.library.createPack(cleanName(source.title) || 'Stickers', shared);
    let error = 'CHAT.STICKER_IMPORT_ERROR';
    let imported = 0;
    try { error = await this.upload(source, pack.id, () => imported++); }
    finally { if (!imported) await this.library.removePack(pack.id).catch(() => undefined); }
    return error;
  }

  private async upload(source: StickerPackSource, packId: number | null, done: () => void = () => {}): Promise<string> {
    const account = this.username;
    let failed = 0;
    for (let index = 0; index < source.size && !this.destroyed && account === this.username; index++) {
      this.progress = `${index + 1} / ${source.size}`;
      try { await this.library.upload(await source.sticker(index), packId); done(); } catch { failed++; }
    }
    if (failed < source.size && account === this.username) {
      this.shelf = packId ?? 'mine';
      this.adding = false;
    }
    return failed ? 'CHAT.STICKER_IMPORT_ERROR' : '';
  }

  // ── Editing ────────────────────────────────────────────────────────────────
  toggleEdit(): void {
    this.editing = !this.editing;
    this.adding = false;
    this.selected = this.confirming = null;
    this.packName = this.pack?.name || '';
  }

  rename(): Promise<void> {
    const pack = this.pack, name = cleanName(this.packName);
    if (!pack || !name || name === pack.name) return Promise.resolve();
    return this.change(() => this.library.changePack(pack.id, {name}));
  }
  share(shared: boolean): Promise<void> { return this.change(() => this.library.changePack(this.pack!.id, {shared})); }
  shift(step: number): Promise<void> {
    return this.change(() => this.library.changePack(this.pack!.id, {position: this.packs.indexOf(this.pack!) + step}));
  }
  async removePack(): Promise<void> {
    const pack = this.pack!;
    await this.change(() => this.library.removePack(pack.id));
    if (!this.error) this.editing = false;
  }

  move(value: string): Promise<void> {
    const id = this.selected!.id;
    return this.change(async () => {
      const packId = value === 'mine' ? null : value === 'new' ? (await this.library.createPack(cleanName(this.newName) || 'Stickers', false)).id : +value;
      await this.library.move(id, packId);
    });
  }
  removeSticker(): Promise<void> { return this.change(() => this.library.remove(this.selected!.id)); }

  async changeSound(input: HTMLInputElement | null): Promise<void> {
    const file = input?.files?.[0] || null, sticker = this.selected;
    if (input) input.value = '';
    if (!sticker || input && !file) return;
    stickerPlayer.stop();
    let changed: ChatSticker | undefined;
    await this.change(async () => changed = await this.library.changeSound(sticker.id, file), 'CHAT.STICKER_SOUND_ERROR');
    if (changed) this.selected = this.items.get(changed.id) || null;
  }

  play(sticker: ChatSticker): void { if (sticker.sound) stickerPlayer.toggle(sticker.id, sticker.sound); }

  private async change(action: () => Promise<unknown>, message = 'CHAT.STICKER_CHANGE_ERROR'): Promise<void> {
    if (this.working) return;
    let failed = false;
    await this.work(() => action().catch(() => { failed = true; }));
    this.confirming = null;
    if (failed) this.error = message;
  }

  /** Runs one change at a time and shows the server's result afterwards, also when part of it failed. */
  private async work(action: () => Promise<unknown>): Promise<void> {
    this.working = true;
    this.error = '';
    try { await action(); } catch { this.error = 'CHAT.STICKER_CHANGE_ERROR'; }
    finally {
      if (!this.destroyed) await this.load();
      this.working = false;
      this.progress = '';
    }
  }

  private get storageKey(): string { return 'chat.stickers.' + encodeURIComponent(this.username); }
  private normalize(value: string): string { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
}
