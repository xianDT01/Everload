import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { ChatSticker } from './chat-expression-catalog';
import { CHAT_EMOJIS, ChatEmoji, EMOJI_CATEGORIES } from './chat-emoji-catalog';
import { StickerLibraryComponent } from './sticker-library.component';

@Component({
  selector: 'app-expression-picker', standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, TranslateModule, StickerLibraryComponent],
  templateUrl: './expression-picker.component.html',
  styleUrls: ['./expression-picker.component.css']
})
export class ExpressionPickerComponent implements OnChanges, AfterViewInit {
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

  private get storageKey(): string { return 'chat.emojis.' + encodeURIComponent(this.username); }

  ngAfterViewInit(): void { this.searchInput?.nativeElement.focus(); }

  ngOnChanges(): void {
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

  chooseEmoji(value: string): void {
    this.recents = [value, ...this.recents.filter(item => item !== value)].slice(0, 24);
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.recents)); } catch {}
    this.emojiSelected.emit(value);
  }

  private normalize(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
}
