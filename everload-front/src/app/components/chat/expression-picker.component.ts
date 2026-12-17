import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { CHAT_STICKERS, ChatSticker } from './chat-expression-catalog';
import { CHAT_EMOJIS, ChatEmoji, EMOJI_CATEGORIES } from './chat-emoji-catalog';
import { PersonalStickersService } from './personal-stickers.service';

@Component({
  selector: 'app-expression-picker', standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, TranslateModule],
  templateUrl: './expression-picker.component.html',
  styleUrls: ['./expression-picker.component.css']
})
export class ExpressionPickerComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() username = '';
  @Input() busy = false;
  @Output() emojiSelected = new EventEmitter<string>();
  @Output() stickerSelected = new EventEmitter<ChatSticker>();
  @Output() closed = new EventEmitter<void>();
  @ViewChild('expressionSearch') searchInput?: ElementRef<HTMLInputElement>;
  tab: 'emojis' | 'stickers' = 'emojis';
  category = 'faces';
  query = '';
  recents: string[] = [];
  readonly categories = EMOJI_CATEGORIES;
  readonly stickers = CHAT_STICKERS;
  collection: ChatSticker[] = [];
  shelf: 'original' | 'mine' = 'original';
  importing = false;
  loadingCollection = false;
  helpOpen = false;
  error = '';
  progress = '';
  removing: string | null = null;
  removeTarget: ChatSticker | null = null;
  private destroyed = false;
  private generation = 0;
  private collectionUser = '';
  constructor(private library: PersonalStickersService) {}

  ngOnDestroy(): void { this.destroyed = true; this.generation++; }

  async showShelf(shelf: 'original' | 'mine'): Promise<void> {
    this.shelf = shelf;
    this.error = '';
    if (shelf !== 'mine') return;
    const generation = ++this.generation;
    this.loadingCollection = true;
    try {
      const items = await this.library.list();
      if (!this.destroyed && generation === this.generation) this.collection = items;
    } catch { if (!this.destroyed && generation === this.generation) this.error = 'CHAT.STICKER_LOAD_ERROR'; }
    finally { if (generation === this.generation) this.loadingCollection = false; }
  }

  async importFiles(input: HTMLInputElement): Promise<void> {
    const files = Array.from(input.files || []);
    input.value = '';
    if (this.importing || !files.length) return;
    if (files.length > 30) { this.error = 'CHAT.STICKER_BATCH_LIMIT'; return; }
    this.importing = true;
    this.error = '';
    const account = this.username;
    let failed = 0;
    let imported = 0;
    try {
      for (const file of files) {
        if (this.destroyed || account !== this.username) break;
        try { await this.library.upload(file); imported++; } catch { failed++; }
        this.progress = `${imported} / ${files.length}`;
      }
      if (!this.destroyed && account === this.username) {
        await this.showShelf('mine');
        if (failed) this.error = 'CHAT.STICKER_IMPORT_ERROR';
      }
    } finally { this.importing = false; this.progress = ''; }
  }

  async removeSticker(): Promise<void> {
    const sticker = this.removeTarget;
    if (!sticker || this.removing) return;
    this.removing = sticker.id;
    try {
      await this.library.remove(sticker.id);
      this.collection = this.collection.filter(item => item.id !== sticker.id);
      this.removeTarget = null;
    } catch { this.error = 'CHAT.STICKER_REMOVE_ERROR'; }
    finally { this.removing = null; }
  }

  private get storageKey(): string { return 'chat.emojis.' + encodeURIComponent(this.username); }

  ngAfterViewInit(): void { this.searchInput?.nativeElement.focus(); }

  ngOnChanges(): void {
    if (this.collectionUser !== this.username) {
      this.generation++;
      this.collectionUser = this.username;
      this.collection = [];
      this.removeTarget = null;
      if (this.shelf === 'mine') void this.showShelf('mine');
    }
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) || '[]');
      this.recents = Array.isArray(saved) ? [...new Set(saved.filter((item: unknown) =>
        typeof item === 'string' && CHAT_EMOJIS.some(emoji => emoji.value === item)))].slice(0, 24) as string[] : [];
    } catch { this.recents = []; }
  }

  get filteredEmojis(): readonly ChatEmoji[] {
    const query = this.normalize(this.query.trim());
    if (query) return CHAT_EMOJIS.filter(emoji => this.normalize(emoji.name).includes(query) || emoji.value.includes(query));
    if (this.category === 'recent') return this.recents.map(value => CHAT_EMOJIS.find(emoji => emoji.value === value)!);
    return CHAT_EMOJIS.filter(emoji => emoji.category === this.category);
  }

  get filteredStickers(): readonly ChatSticker[] {
    const query = this.normalize(this.query.trim());
    return (this.shelf === 'mine' ? this.collection : this.stickers).filter(sticker => this.normalize(sticker.label + ' ' + sticker.id).includes(query));
  }

  chooseEmoji(value: string): void {
    this.recents = [value, ...this.recents.filter(item => item !== value)].slice(0, 24);
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.recents)); } catch {}
    this.emojiSelected.emit(value);
  }

  private normalize(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
}
