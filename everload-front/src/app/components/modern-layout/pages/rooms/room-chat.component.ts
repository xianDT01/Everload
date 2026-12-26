import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { RoomMessage } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { ChatSticker, chatSticker } from '../../../chat/chat-expression-catalog';
import { ExpressionPickerHostComponent } from '../../../chat/expression-picker-host.component';
import { stickerPlayer } from '../../../chat/sticker-player';
import { RoomAvatarComponent } from './room-avatar.component';

interface Line extends RoomMessage { first: boolean; sticker?: ChatSticker; }
const SAME_BLOCK_MS = 5 * 60_000;

@Component({
  selector: 'app-room-chat', standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, TranslateModule, ExpressionPickerHostComponent, RoomAvatarComponent],
  templateUrl: './room-chat.component.html', styleUrls: ['./room-chat.component.css']
})
export class RoomChatComponent implements AfterViewInit, OnDestroy {
  @ViewChild('scroll') scroll!: ElementRef<HTMLElement>;
  @ViewChild('box') box!: ElementRef<HTMLInputElement>;
  readonly player = stickerPlayer;
  lines: Line[] = [];
  draft = '';
  sending = false;
  picking = false;
  /** Messages that arrived while reading older ones. */
  unread = 0;
  private readonly sub: Subscription;

  constructor(public rooms: RoomsService) {
    this.sub = rooms.messages$.subscribe(messages => this.show(messages));
  }

  ngAfterViewInit(): void { this.toEnd(); }
  ngOnDestroy(): void { this.sub.unsubscribe(); }

  send(): void {
    const text = this.draft.trim();
    if (!text || this.sending) return;
    this.sending = true;
    this.draft = '';
    this.rooms.say('TEXT', text).subscribe(sent => { this.sending = false; if (!sent) this.draft ||= text; });
  }

  sendSticker(sticker: ChatSticker): void {
    this.picking = false;
    this.rooms.say('STICKER', sticker.id).subscribe();
  }

  insert(emoji: string): void {
    const input = this.box.nativeElement;
    const at = input.selectionStart ?? this.draft.length;
    this.draft = this.draft.slice(0, at) + emoji + this.draft.slice(input.selectionEnd ?? at);
    setTimeout(() => { input.focus(); input.setSelectionRange(at + emoji.length, at + emoji.length); });
  }

  onScroll(): void { if (this.atEnd()) this.unread = 0; }
  toEnd(): void {
    this.unread = 0;
    setTimeout(() => { const box = this.scroll?.nativeElement; if (box) box.scrollTop = box.scrollHeight; });
  }
  byId(_: number, line: Line): string { return line.id; }

  private show(messages: RoomMessage[]): void {
    const last = messages[messages.length - 1];
    const fresh = !!last && last.id !== this.lines[this.lines.length - 1]?.id;
    const follow = !this.scroll || !this.lines.length || this.atEnd() || last?.sender === this.rooms.me;
    this.lines = messages.map((message, i) => {
      const before = messages[i - 1];
      const sticker = message.type === 'STICKER' ? chatSticker(message.content) : undefined;
      return {
        ...message,
        first: before?.sender !== message.sender || message.sentAt - before.sentAt > SAME_BLOCK_MS,
        sticker: sticker && { ...sticker, src: this.rooms.media(sticker.src)!, sound: this.rooms.media(sticker.sound) ?? undefined },
      };
    });
    if (!fresh) return;
    if (follow) this.toEnd(); else this.unread++;
  }

  private atEnd(): boolean {
    const box = this.scroll.nativeElement;
    return box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  }
}
