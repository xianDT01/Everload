import { Component, OnInit, OnDestroy, OnChanges, SimpleChanges, ViewChild, ElementRef, AfterViewChecked, HostListener, Output, EventEmitter, Input } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { ChatService, ChatGroupDto, ChatMessageDto, ActiveUser, YoutubeSharePayload, MemberDto } from '../../services/chat.service';
import { NotificationService } from '../../services/notification.service';
import { AuthService } from '../../services/auth.service';
import { TranslateService } from '@ngx-translate/core';
import { EMPTY, Subscription, timer } from 'rxjs';
import { catchError, exhaustMap, switchMap } from 'rxjs/operators';
import { MusicService } from '../../services/music.service';
import { PlayerPreferencesService } from '../../services/player-preferences.service';
import { chatSticker, ChatSticker } from './chat-expression-catalog';
import { stickerPlayer } from './sticker-player';
import { toRoomTrack } from '../../services/rooms.model';
import { CHAT_REACTIONS, chatColor, personColor, sameMessages } from './chat-look';

const PAGE = 100;

@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.css', './chat-messages.css', './chat-modern.css', './chat-dialog.css', './chat-confirm.css']
})
export class ChatComponent implements OnInit, OnDestroy, OnChanges, AfterViewChecked {
  @Input() embedded = false;
  @Input() desktopConversation: ChatGroupDto | null = null;
  @Input() conversationActive = true;
  @Output() messageSent = new EventEmitter<void>();
  @Output() buzzReceived = new EventEmitter<ChatMessageDto>();
  @ViewChild('messagesContainer') messagesContainer!: ElementRef;

  groups: ChatGroupDto[] = [];
  selectedGroup: ChatGroupDto | null = null;
  messages: ChatMessageDto[] = [];
  messageInput = '';
  sidebarVisible = true;
  groupSearch = '';
  conversationFilter: 'all' | 'online' | 'unread' = 'all';

  showCreateGroupModal = false;
  showPrivateChatModal = false;
  showGroupInfoModal = false;
  activeUsers: ActiveUser[] = [];
  userSearch = '';

  currentUsername = '';
  isAdmin = false;

  emojiPickerOpen = false;
  stickerBusy = false;
  stickerFor(id: string): ChatSticker | undefined {
    const sticker = chatSticker(id);
    return sticker?.src.startsWith('/api/') ? {...sticker, src:this.resolveAvatarUrl(sticker.src)!, sound:this.resolveAvatarUrl(sticker.sound) ?? undefined} : sticker;
  }
  savedStickers = new Set<number>();
  savingSticker: number | null = null;
  readonly stickerPlayer = stickerPlayer;
  packOffer: {messageId: number; name: string; size: number} | null = null;

  saveSticker(message: ChatMessageDto): void {
    if (this.savingSticker !== null) return;
    this.savingSticker = message.id;
    this.chatService.saveReceivedSticker(message.id).subscribe({
      next: () => {
        this.savedStickers.add(message.id);
        this.savingSticker = null;
        this.chatService.getStickerPackOffer(message.id).subscribe({
          next: offer => this.packOffer = offer && {...offer, messageId: message.id},
          error: () => undefined
        });
      },
      error: () => { this.savingSticker = null; this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.STICKER_SAVE_ERROR')); }
    });
  }

  savePack(message: ChatMessageDto): void {
    if (this.savingSticker !== null) return;
    this.savingSticker = message.id;
    this.chatService.saveReceivedStickerPack(message.id).subscribe({
      next: () => {
        this.savingSticker = this.packOffer = null;
        this.notificationService.showToast('success', this.translate.instant('CHAT.STICKERS'), this.translate.instant('CHAT.STICKER_PACK_SAVED'));
      },
      error: () => { this.savingSticker = null; this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.STICKER_SAVE_ERROR')); }
    });
  }

  // ── Themes ─────────────────────────────────────────────────────────────────
  currentTheme = 'everload';
  get accent(): string { return chatColor(this.currentTheme).color; }
  readonly personColor = personColor;
  readonly reactions = CHAT_REACTIONS;
  showNewMenu = false;

  // ── Mute UI ─────────────────────────────────────────────────────────────────
  showMutePicker = false;

  // ── Chat options (clear / delete) ─────────────────────────────────────────
  showChatOptions = false;
  showClearConfirm = false;
  showDeleteConfirm = false;
  chatActionBusy = false;
  chatActionError = '';
  messageToDelete: ChatMessageDto | null = null;

  // ── Reply ──────────────────────────────────────────────────────────────────
  replyTo: ChatMessageDto | null = null;

  // ── Edit, react and drafts ────────────────────────────────────────────────
  editing: ChatMessageDto | null = null;
  reactingTo: number | null = null;
  menuFor: number | null = null;
  /** What was left unsent in each conversation. */
  private drafts: Record<string, string> = {};
  private draftsKey = '';

  // ── Older and newer messages ──────────────────────────────────────────────
  hasOlder = false;
  loadingOlder = false;
  /** Messages that arrived below while reading further up. */
  newBelow = 0;
  songBusy = false;
  private readStatusAt = 0;

  // ── Mentions ───────────────────────────────────────────────────────────────
  mentionSuggestions: MemberDto[] = [];
  showMentionDropdown = false;
  private mentionStartIndex = -1;
  private groupMembers: MemberDto[] = [];

  // ── Search ─────────────────────────────────────────────────────────────────
  searchMode = false;
  searchQuery = '';
  searchResults: ChatMessageDto[] | null = null;

  // ── Read receipts ──────────────────────────────────────────────────────────
  readStatus: Record<string, string> = {};

  // ── Message actions (hover) ────────────────────────────────────────────────
  hoveredMessageId: number | null = null;

  @ViewChild('messageTextarea') messageTextarea!: ElementRef<HTMLTextAreaElement>;
  @ViewChild('emojiPickerRef') emojiPickerRef!: ElementRef;
  @ViewChild('emojiBtnRef') emojiBtnRef!: ElementRef;
  @ViewChild('chatOptionsPanelRef') chatOptionsPanelRef!: ElementRef;
  @ViewChild('chatOptionsBtnRef') chatOptionsBtnRef!: ElementRef;

  private groupsSub!: Subscription;
  private authSub?: Subscription;
  private routeSub?: Subscription;
  private pendingGroupId: number | null = null;
  private messagesSub?: Subscription;
  private desktopPolling?: Subscription;
  private initialized = false;
  buzzBusy = false;
  private lastDesktopBuzz = 0;
  private shouldScrollToBottom = false;
  private userScrolledUp = false;  // true when user has scrolled above the bottom

  constructor(
    public chatService: ChatService,
    private readonly notificationService: NotificationService,
    public authService: AuthService,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly translate: TranslateService,
    public musicService: MusicService,
    public playerPreferences: PlayerPreferencesService
  ) {}

  ngOnInit(): void {
    const savedTheme = localStorage.getItem('chat_theme');
    if (savedTheme) this.currentTheme = savedTheme;

    this.authSub = this.authService.currentUser$.subscribe(user => {
      if (this.currentUsername !== (user?.username || '')) this.savedStickers.clear();
      this.currentUsername = user?.username || '';
      this.loadDrafts();
      this.isAdmin = user?.role === 'ADMIN';
    });

    this.groupsSub = this.chatService.groups$.subscribe(groups => {
      this.groups = groups;
      if (this.selectedGroup) {
        this.selectedGroup = groups.find(g => g.id === this.selectedGroup!.id) || this.selectedGroup;
      }
      this.openPendingGroup();
    });

    this.initialized = true;
    if (this.desktopConversation) {
      this.selectGroup(this.desktopConversation);
      return;
    }
    this.chatService.refreshGroups();
    this.chatService.startGroupsPolling();

    // Auto-open group from notification action
    this.routeSub = this.route.queryParamMap.subscribe(params => {
      const groupId = params.get('group');
      const id = Number(groupId);
      this.pendingGroupId = groupId && Number.isSafeInteger(id) && id > 0 ? id : null;
      this.openPendingGroup();
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.initialized || !this.desktopConversation) return;
    if (changes['desktopConversation']) {
      if (this.selectedGroup?.id !== this.desktopConversation.id) this.selectGroup(this.desktopConversation);
      else this.selectedGroup = this.desktopConversation;
    }
    if (changes['conversationActive']) this.startDesktopPolling();
  }

  private startDesktopPolling(): void {
    this.desktopPolling?.unsubscribe();
    if (!this.conversationActive || !this.selectedGroup) return;
    const groupId = this.selectedGroup.id;
    this.desktopPolling = timer(0, 5000).pipe(
      exhaustMap(() => document.hidden ? EMPTY : this.chatService.getMessages(groupId).pipe(catchError(() => EMPTY)))
    ).subscribe(msgs => {
      if (this.selectedGroup?.id !== groupId) return;
      // The buzzes from before the window opened stay quiet.
      this.receive(groupId, msgs, this.messages.length > 0);
    });
  }

  /** Puts the last page that the server gives after the older ones that were already loaded. */
  private receive(groupId: number, msgs: ChatMessageDto[], buzzes = true): void {
    const lastKnown = this.messages.length ? this.messages[this.messages.length - 1].id : -1;
    if (lastKnown < 0) this.hasOlder = msgs.length >= PAGE;
    const next = msgs.length < PAGE ? msgs : [...this.messages.filter(msg => msg.id < msgs[0].id), ...msgs];
    if (sameMessages(next, this.messages)) {
      this.watchTicks(groupId);
      return;
    }
    const arrived = next.filter(msg => msg.id > lastKnown && !this.isOwnMessage(msg));
    this.messages = next;
    if (this.searchMode) this.runSearch();
    const buzz = buzzes && arrived.find(msg => msg.messageType === 'BUZZ');
    if (buzz) this.buzzReceived.emit(buzz);
    if (this.userScrolledUp) {
      this.newBelow += arrived.length;
    } else {
      // We're at the bottom = actively reading
      this.shouldScrollToBottom = true;
      this.markAsRead(groupId);
    }
    this.refreshReadStatus(groupId);
  }

  private markAsRead(groupId: number): void {
    this.newBelow = 0;
    this.chatService.markRead(groupId).subscribe({ error: () => {} });
    this.chatService.markGroupRead(groupId);
  }

  /** The other person may read without answering. */
  private watchTicks(groupId: number): void {
    const last = this.messages[this.messages.length - 1];
    if (last && this.getTickStatus(last) === 'sent' && Date.now() - this.readStatusAt > 6000) this.refreshReadStatus(groupId);
  }

  private loadOlder(): void {
    const group = this.selectedGroup;
    if (!group || !this.hasOlder || this.loadingOlder || this.searchMode || !this.messages.length) return;
    this.loadingOlder = true;
    this.chatService.getOlderMessages(group.id, this.messages[0].id).subscribe({
      next: older => {
        this.loadingOlder = false;
        if (this.selectedGroup?.id !== group.id) return;
        this.hasOlder = older.length >= PAGE;
        const el: HTMLElement | undefined = this.messagesContainer?.nativeElement;
        const fromEnd = el ? el.scrollHeight - el.scrollTop : 0;
        this.messages = [...older, ...this.messages.filter(msg => !older.some(one => one.id === msg.id))];
        // What was being read stays in its place.
        setTimeout(() => { if (el) el.scrollTop = el.scrollHeight - fromEnd; });
      },
      error: () => this.loadingOlder = false
    });
  }

  goToNewest(): void {
    this.shouldScrollToBottom = true;
    if (this.selectedGroup) this.markAsRead(this.selectedGroup.id);
  }

  sendDesktopBuzz(): void {
    if (!this.selectedGroup || !this.canSendMessage() || this.buzzBusy || Date.now() - this.lastDesktopBuzz < 5000) return;
    this.buzzBusy = true;
    this.lastDesktopBuzz = Date.now();
    this.chatService.sendBuzz(this.selectedGroup.id).subscribe({
      next: msg => { this.buzzBusy = false; this.messages = [...this.messages, msg]; this.buzzReceived.emit(msg); },
      error: () => {
        this.buzzBusy = false;
        this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.ERROR_SEND_MESSAGE'));
      }
    });
  }

  private openPendingGroup(): void {
    const group = this.groups.find(g => g.id === this.pendingGroupId);
    if (!group) return;
    this.pendingGroupId = null;
    this.selectGroup(group);
  }

  ngOnDestroy(): void {
    stickerPlayer.stop();
    this.keepDraft();
    this.groupsSub?.unsubscribe();
    this.authSub?.unsubscribe();
    this.routeSub?.unsubscribe();
    this.messagesSub?.unsubscribe();
    this.desktopPolling?.unsubscribe();
    if (!this.desktopConversation) {
      this.chatService.stopPolling();
      this.chatService.stopGroupsPolling();
    }
  }

  ngAfterViewChecked(): void {
    if (this.shouldScrollToBottom) {
      this.scrollToBottom();
      this.shouldScrollToBottom = false;
    }
  }

  private scrollToBottom(): void {
    try {
      if (this.messagesContainer) {
        const el = this.messagesContainer.nativeElement;
        el.scrollTop = el.scrollHeight;
        this.userScrolledUp = false;
      }
    } catch {}
  }

  /** Called from (scroll) event on the messages container */
  onMessagesScroll(event: Event): void {
    const el = event.target as HTMLElement;
    // If more than 100px from bottom, consider the user scrolled up
    this.userScrolledUp = (el.scrollHeight - el.scrollTop - el.clientHeight) > 100;
    if (!this.userScrolledUp && this.newBelow && this.selectedGroup) this.markAsRead(this.selectedGroup.id);
    if (el.scrollTop < 200) this.loadOlder();
  }

  get filteredGroups(): ChatGroupDto[] {
    const base = this.groupSearch.trim()
      ? this.groups.filter(g =>
          g.name.toLowerCase().includes(this.groupSearch.toLowerCase()) ||
          (g.privatePartnerUsername || '').toLowerCase().includes(this.groupSearch.toLowerCase())
        )
      : this.groups;
    // Keep server-side order (already sorted by lastMessageTime desc)
    if (this.conversationFilter === 'online') {
      return base.filter(g => this.isPartnerOnline(g) || (g.type !== 'PRIVATE' && (g.onlineCount ?? 0) > 0));
    }
    if (this.conversationFilter === 'unread') return base.filter(g => this.chatService.isGroupUnread(g));
    return base;
  }

  selectGroup(group: ChatGroupDto): void {
    if (this.selectedGroup?.id === group.id && !this.sidebarVisible) return;
    this.keepDraft();
    this.selectedGroup = group;
    this.messageInput = this.drafts[group.id] ?? '';
    this.hasOlder = this.loadingOlder = this.showNewMenu = false;
    this.newBelow = 0;
    this.reactingTo = this.menuFor = null;
    this.emojiPickerOpen = false;
    this.messages = [];
    this.sidebarVisible = false;
    this.userScrolledUp = false;
    this.replyTo = null;
    this.searchMode = false;
    this.searchQuery = '';
    this.searchResults = null;
    this.showMentionDropdown = false;
    this.groupMembers = [];
    this.showMutePicker = false;
    this.showChatOptions = false;
    this.messagesSub?.unsubscribe();
    this.showClearConfirm = this.showDeleteConfirm = false;
    this.messageToDelete = null;
    if (!this.desktopConversation) this.chatService.stopPolling();

    // Load members for @mention autocomplete
    if (group.type !== 'PRIVATE') {
      this.chatService.getMembers(group.id).subscribe({
        next: members => { if (this.selectedGroup?.id === group.id) this.groupMembers = members; },
        error: () => {}
      });
    } else if (group.privatePartnerUsername) {
      this.groupMembers = [{
        username: group.privatePartnerUsername,
        role: 'MEMBER',
        avatarUrl: group.privatePartnerAvatarUrl,
        joinedAt: ''
      }];
    }

    // Mark group as read immediately when selected (local + backend)
    this.chatService.markGroupRead(group.id);
    this.chatService.markRead(group.id).subscribe({ error: () => {} });
    this.readStatus = {};

    if (this.desktopConversation) {
      this.startDesktopPolling();
      return;
    }
    this.messagesSub = this.chatService.getMessages(group.id).subscribe({
      next: msgs => {
        if (this.selectedGroup?.id !== group.id) return;
        this.messages = msgs;
        this.hasOlder = msgs.length >= PAGE;
        this.shouldScrollToBottom = true;
        this.refreshReadStatus(group.id);
      },
      error: () => this.notificationService.showToast(
        'error',
        this.translate.instant('CHAT.ERROR'),
        this.translate.instant('CHAT.ERROR_LOAD_MESSAGES')
      )
    });

    this.chatService.startPolling(group.id, (msgs) => {
      if (this.selectedGroup?.id === group.id) this.receive(group.id, msgs);
    });
  }

  onInput(event: Event): void {
    const textarea = event.target as HTMLTextAreaElement;
    const value = textarea.value;
    const cursor = textarea.selectionStart ?? value.length;
    const textBeforeCursor = value.slice(0, cursor);
    const match = /@(\w*)$/.exec(textBeforeCursor);

    if (match) {
      this.mentionStartIndex = cursor - match[0].length;
      const query = match[1].toLowerCase();
      this.mentionSuggestions = this.groupMembers
        .filter(m => m.username !== this.currentUsername && m.username.toLowerCase().startsWith(query))
        .slice(0, 6);
      this.showMentionDropdown = this.mentionSuggestions.length > 0;
    } else {
      this.showMentionDropdown = false;
      this.mentionSuggestions = [];
    }
  }

  selectMention(member: MemberDto): void {
    const textarea = this.messageTextarea?.nativeElement;
    const cursorPos = textarea?.selectionStart ?? this.messageInput.length;
    const before = this.messageInput.slice(0, this.mentionStartIndex);
    const after = this.messageInput.slice(cursorPos);
    this.messageInput = `${before}@${member.username} ${after}`;
    this.showMentionDropdown = false;
    this.mentionSuggestions = [];

    setTimeout(() => {
      if (textarea) {
        const pos = this.mentionStartIndex + member.username.length + 2;
        textarea.focus();
        textarea.setSelectionRange(pos, pos);
      }
    });
  }

  onTextareaBlur(): void {
    // Small delay so mousedown on suggestion items fires before dropdown closes
    setTimeout(() => { this.showMentionDropdown = false; }, 150);
  }

  sendMessage(): void {
    if (!this.messageInput.trim() || !this.selectedGroup) return;
    this.showMentionDropdown = false;
    if (this.editing) { this.saveEdit(this.editing); return; }

    const content = this.messageInput.trim();
    this.messageInput = '';
    const replyId = this.replyTo?.id;
    this.replyTo = null;

    const groupId = this.selectedGroup.id;
    this.keepDraft();
    this.chatService.sendMessage(groupId, content, replyId).subscribe({
      next: msg => {
        this.messageSent.emit();
        // Another conversation may be open by now.
        if (this.selectedGroup?.id === groupId) {
          this.messages = [...this.messages, msg];
          this.shouldScrollToBottom = true;
        }

        // Update last message in group list and re-sort
        const g = this.groups.find(gr => gr.id === groupId);
        if (g) {
          g.lastMessage = this.currentUsername + ': ' + content.substring(0, 50);
          g.lastMessageTime = msg.sentAt;
          // Move this group to the top
          this.groups = [g, ...this.groups.filter(gr => gr.id !== g.id)];
        }
      },
      error: () => {
        this.notificationService.showToast(
          'error',
          this.translate.instant('CHAT.ERROR'),
          this.translate.instant('CHAT.ERROR_SEND_MESSAGE')
        );
        // Back to the box, or to the draft of its conversation if another one is open by now.
        if (this.selectedGroup?.id === groupId) this.messageInput = content;
        else this.setDraft(groupId, content);
      }
    });
  }

  onKeyDown(event: KeyboardEvent): void {
    if (this.showMentionDropdown) {
      if (event.key === 'Escape') {
        this.showMentionDropdown = false;
        event.preventDefault();
        return;
      }
      if (event.key === 'Enter' && this.mentionSuggestions.length > 0) {
        this.selectMention(this.mentionSuggestions[0]);
        event.preventDefault();
        return;
      }
    }
    if (event.key === 'Escape' && this.editing) {
      event.preventDefault();
      event.stopPropagation();
      this.cancelEdit();
      return;
    }
    if (event.key === 'ArrowUp' && !this.messageInput && !this.editing) {
      const last = [...this.messages].reverse().find(msg => this.canEdit(msg));
      if (last) { event.preventDefault(); this.startEdit(last); }
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendMessage();
    }
  }

  isOwnMessage(msg: ChatMessageDto): boolean {
    return msg.senderUsername === this.currentUsername;
  }

  canSendMessage(): boolean {
    if (!this.selectedGroup) return false;
    if (this.selectedGroup.type === 'ANNOUNCEMENT') {
      return this.isAdmin;
    }
    return true;
  }

  isAnnouncementGroup(group: ChatGroupDto): boolean {
    return group.type === 'ANNOUNCEMENT';
  }

  getGroupIcon(group: ChatGroupDto): string {
    if (group.type === 'ANNOUNCEMENT') return '📢';
    if (group.type === 'PRIVATE') return '👤';
    return '👥';
  }

  getInitials(name: string): string {
    return name.charAt(0).toUpperCase();
  }

  private getDateLocale(): string {
    const lang = this.translate.currentLang || 'es';
    return lang === 'en' ? 'en-GB' : lang === 'gl' ? 'gl-ES' : 'es-ES';
  }

  formatTime(dateStr?: string): string {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const now = new Date();
    const locale = this.getDateLocale();
    if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    now.setDate(now.getDate() - 1);
    if (date.toDateString() === now.toDateString()) return this.translate.instant('CHAT.YESTERDAY');
    return date.toLocaleDateString(locale, { day: '2-digit', month: 'short' });
  }

  formatMessageTime(dateStr?: string): string {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleTimeString(this.getDateLocale(), { hour: '2-digit', minute: '2-digit' });
  }

  resolveAvatarUrl(url?: string | null): string | null {
    if (!url) return null;
    return url.startsWith('http') ? url : `${this.authService.BASE}${url}`;
  }

  toggleEmojiPicker(): void {
    this.emojiPickerOpen = !this.emojiPickerOpen;
  }

  insertEmoji(emoji: string): void {
    const textarea = this.messageTextarea?.nativeElement;
    const selectedLength = textarea ? (textarea.selectionEnd ?? 0) - (textarea.selectionStart ?? 0) : 0;
    if (this.messageInput.length - selectedLength + emoji.length > 4000) return;
    if (textarea) {
      const start = textarea.selectionStart ?? this.messageInput.length;
      const end = textarea.selectionEnd ?? start;
      this.messageInput = this.messageInput.slice(0, start) + emoji + this.messageInput.slice(end);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + emoji.length, start + emoji.length);
      });
    } else {
      this.messageInput += emoji;
    }
    this.emojiPickerOpen = false;
  }

  closeExpressionPicker(): void {
    this.emojiPickerOpen = false;
    this.messageTextarea?.nativeElement.focus();
  }

  sendSticker(sticker: ChatSticker): void {
    if (!this.selectedGroup || !this.canSendMessage() || this.stickerBusy || !chatSticker(sticker.id)) return;
    const groupId = this.selectedGroup.id;
    const reply = this.replyTo;
    this.stickerBusy = true;
    this.chatService.sendSticker(groupId, sticker.id, reply?.id).subscribe({
      next: msg => {
        this.stickerBusy = false;
        this.messageSent.emit();
        if (this.selectedGroup?.id === groupId) {
          if (!this.messages.some(item => item.id === msg.id)) this.messages = [...this.messages, msg];
          if (this.replyTo === reply) this.replyTo = null;
          this.shouldScrollToBottom = true;
          this.closeExpressionPicker();
        }
        const group = this.groups.find(item => item.id === groupId);
        if (group) {
          group.lastMessage = this.currentUsername + ': ' + this.translate.instant('CHAT.STICKER') + ' · ' + sticker.label;
          group.lastMessageTime = msg.sentAt;
          this.groups = [group, ...this.groups.filter(item => item.id !== groupId)];
        }
      },
      error: () => {
        this.stickerBusy = false;
        this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.ERROR_SEND_MESSAGE'));
      }
    });
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as Element;
    if (this.showNewMenu && !target.closest?.('.new-wrap')) this.showNewMenu = false;
    if (!target.closest?.('.msg-tools')) this.reactingTo = this.menuFor = null;
    // Close emoji picker
    if (this.emojiPickerOpen) {
      const picker = this.emojiPickerRef?.nativeElement;
      const btn = this.emojiBtnRef?.nativeElement;
      if (picker && btn &&
          !picker.contains(event.target as Node) &&
          !btn.contains(event.target as Node)) {
        this.emojiPickerOpen = false;
      }
    }
    // Close chat options panel
    if (this.showChatOptions) {
      const panel = this.chatOptionsPanelRef?.nativeElement;
      const btn = this.chatOptionsBtnRef?.nativeElement;
      if (panel && btn &&
          !panel.contains(event.target as Node) &&
          !btn.contains(event.target as Node)) {
        this.showChatOptions = false;
      }
    }
  }

  backToSidebar(): void {
    this.keepDraft();
    this.sidebarVisible = true;
    this.chatService.stopPolling();
  }

  goHome(): void {
    this.router.navigate(['/']);
  }

  openCreateGroup(): void {
    this.showCreateGroupModal = true;
  }

  onGroupCreated(group: ChatGroupDto): void {
    this.showCreateGroupModal = false;
    this.chatService.refreshGroups();
    setTimeout(() => this.selectGroup(group), 300);
  }

  openPrivateChatModal(): void {
    this.userSearch = '';
    this.chatService.getActiveUsers().subscribe({
      next: users => {
        this.activeUsers = users;
        this.showPrivateChatModal = true;
      },
      error: () => this.notificationService.showToast(
        'error',
        this.translate.instant('CHAT.ERROR'),
        this.translate.instant('CHAT.ERROR_LOAD_USERS')
      )
    });
  }

  @HostListener('document:keydown.escape')
  closeChatDialogs(): void {
    this.showPrivateChatModal = false;
    this.cancelChatAction();
    this.showChatOptions = false;
    this.showMutePicker = false;
    this.showNewMenu = false;
    this.reactingTo = this.menuFor = null;
  }

  get filteredActiveUsers(): ActiveUser[] {
    if (!this.userSearch.trim()) return this.activeUsers;
    const q = this.userSearch.toLowerCase();
    return this.activeUsers.filter(u => u.username.toLowerCase().includes(q));
  }

  startPrivateChat(username: string): void {
    this.showPrivateChatModal = false;
    this.chatService.startPrivateChat(username).subscribe({
      next: group => {
        this.chatService.refreshGroups();
        setTimeout(() => this.selectGroup(group), 300);
      },
      error: () => this.notificationService.showToast(
        'error',
        this.translate.instant('CHAT.ERROR'),
        this.translate.instant('CHAT.ERROR_START_CHAT')
      )
    });
  }

  // ── Group Info Modal ───────────────────────────────────────────────────────

  openGroupInfo(): void {
    if (this.selectedGroup && this.selectedGroup.type !== 'PRIVATE') {
      this.showGroupInfoModal = true;
    }
  }

  onGroupInfoUpdated(): void {
    // Refresh group string info like name or avatar
    this.chatService.refreshGroups();
    
    // If the selected group was left by the current user, it won't be returned by refreshGroups.
    // However, refreshGroups takes time to propagate, so we must proactively check
    // if the user left or were deleted. Let's just fetch groups manually and verify.
    this.chatService.getGroups().subscribe({
      next: (groups) => {
        if (!groups.some(g => g.id === this.selectedGroup?.id)) {
           this.selectedGroup = null;
           this.messages = [];
           this.sidebarVisible = true;
           this.showGroupInfoModal = false;
        } else {
           // Update loaded selectedGroup reference so the UI reflects new name/avatar/description immediately
           this.selectedGroup = groups.find(g => g.id === this.selectedGroup?.id) || null;
        }
      }
    });
  }

  // ── Reply ──────────────────────────────────────────────────────────────────

  setReply(msg: ChatMessageDto): void {
    if (this.editing) this.cancelEdit();
    this.replyTo = msg;
    // When the reply preview appears the input area grows, shrinking the messages area.
    // Scroll to bottom so the latest message stays visible instead of scrolling off.
    this.shouldScrollToBottom = true;
    this.messageTextarea?.nativeElement.focus();
  }

  cancelReply(): void {
    this.replyTo = null;
  }

  // ── Edit ───────────────────────────────────────────────────────────────────

  canEdit(msg: ChatMessageDto): boolean {
    return this.isOwnMessage(msg) && msg.messageType === 'TEXT' && this.canSendMessage();
  }

  startEdit(msg: ChatMessageDto): void {
    if (!this.canEdit(msg)) return;
    if (!this.editing) this.keepDraft();
    this.menuFor = null;
    this.replyTo = null;
    this.editing = msg;
    this.messageInput = msg.content;
    const box = this.messageTextarea?.nativeElement;
    setTimeout(() => { box?.focus(); box?.setSelectionRange(msg.content.length, msg.content.length); });
  }

  cancelEdit(): void {
    this.editing = null;
    this.messageInput = this.drafts[this.selectedGroup?.id ?? ''] ?? '';
  }

  private saveEdit(msg: ChatMessageDto): void {
    const content = this.messageInput.trim();
    this.cancelEdit();
    if (content === msg.content) return;
    this.chatService.editMessage(msg.groupId, msg.id, content).subscribe({
      next: saved => { this.replace(saved); this.chatService.refreshGroups(); },
      error: () => {
        this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.EDIT_ERROR'));
        if (this.selectedGroup?.id !== msg.groupId || this.editing) return;
        this.startEdit(msg);
        this.messageInput = content;
      }
    });
  }

  private replace(saved: ChatMessageDto): void {
    if (this.selectedGroup?.id !== saved.groupId) return;
    this.messages = this.messages.map(msg => msg.id === saved.id ? saved : msg);
    if (this.searchMode) this.runSearch();
  }

  // ── Reactions and actions of a message ─────────────────────────────────────

  react(msg: ChatMessageDto, emoji: string): void {
    this.reactingTo = null;
    this.chatService.react(msg.groupId, msg.id, emoji).subscribe({
      next: saved => {
        this.replace(saved);
        if (!this.userScrolledUp) this.shouldScrollToBottom = true;
      },
      error: () => this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.REACT_ERROR'))
    });
  }

  hover(msg: ChatMessageDto): void {
    if (this.hoveredMessageId === msg.id) return;
    this.hoveredMessageId = msg.id;
    if (this.reactingTo !== msg.id) this.reactingTo = null;
    if (this.menuFor !== msg.id) this.menuFor = null;
  }

  showsTools(msg: ChatMessageDto): boolean {
    return msg.messageType !== 'BUZZ' && [this.hoveredMessageId, this.reactingTo, this.menuFor].includes(msg.id);
  }

  toggleReactions(msg: ChatMessageDto): void {
    this.menuFor = null;
    this.reactingTo = this.reactingTo === msg.id ? null : msg.id;
  }

  toggleMenu(msg: ChatMessageDto): void {
    this.reactingTo = null;
    this.menuFor = this.menuFor === msg.id ? null : msg.id;
  }

  // ── The song that is playing ───────────────────────────────────────────────

  get playingTitle(): string {
    const track = this.musicService.mainPlayer?.state?.currentTrack;
    return track ? track.title || track.name : '';
  }

  sendSong(): void {
    const state = this.musicService.mainPlayer?.state;
    const group = this.selectedGroup;
    if (!group || !this.canSendMessage() || this.songBusy) return;
    const song = state?.currentTrack && toRoomTrack(state.currentTrack, state.pathId ?? 0);
    if (!song) {
      this.notificationService.showToast('info', this.translate.instant('CHAT.SEND_SONG'), this.translate.instant(state?.currentTrack ? 'CHAT.SONG_LOCAL' : 'CHAT.SONG_NONE'));
      return;
    }
    if (!song.duration) song.duration = state!.duration || 0;
    const reply = this.replyTo;
    this.songBusy = true;
    this.chatService.sendSong(group.id, song, reply?.id).subscribe({
      next: msg => {
        this.songBusy = false;
        this.messageSent.emit();
        this.chatService.refreshGroups();
        if (this.selectedGroup?.id !== group.id) return;
        if (this.replyTo === reply) this.replyTo = null;
        if (!this.messages.some(item => item.id === msg.id)) this.messages = [...this.messages, msg];
        this.shouldScrollToBottom = true;
      },
      error: () => {
        this.songBusy = false;
        this.notificationService.showToast('error', this.translate.instant('CHAT.ERROR'), this.translate.instant('CHAT.ERROR_SEND_MESSAGE'));
      }
    });
  }

  // ── Drafts ─────────────────────────────────────────────────────────────────

  draftOf(group: ChatGroupDto): string { return this.selectedGroup?.id === group.id && !this.sidebarVisible ? '' : this.drafts[group.id] ?? ''; }

  private loadDrafts(): void {
    this.draftsKey = this.currentUsername && `chat_drafts_${this.currentUsername}`;
    try { this.drafts = JSON.parse(localStorage.getItem(this.draftsKey) || '{}') ?? {}; } catch { this.drafts = {}; }
  }

  /** Keeps what is written in the open conversation. The text of an edit is not a draft. */
  keepDraft(): void {
    if (this.editing) { this.cancelEdit(); return; }
    if (this.selectedGroup) this.setDraft(this.selectedGroup.id, this.messageInput.trim() ? this.messageInput : '');
  }

  private setDraft(groupId: number, text: string): void {
    if ((this.drafts[groupId] ?? '') === text) return;
    // Another window of the messenger may have kept its own meanwhile.
    this.loadDrafts();
    if (text) this.drafts[groupId] = text; else delete this.drafts[groupId];
    if (this.draftsKey) localStorage.setItem(this.draftsKey, JSON.stringify(this.drafts));
  }

  // ── List of conversations ──────────────────────────────────────────────────

  unread(group: ChatGroupDto): number {
    return this.selectedGroup?.id === group.id && !this.userScrolledUp || !this.chatService.isGroupUnread(group) ? 0 : group.unreadCount || 1;
  }

  get unreadTotal(): number { return this.groups.reduce((sum, group) => sum + this.unread(group), 0); }

  /** In a private chat it is clear who writes. */
  previewOf(group: ChatGroupDto): string {
    const text = group.lastMessage ?? '', cut = text.indexOf(': '), sender = text.slice(0, cut), content = text.slice(cut + 2);
    if (cut < 0) return text;
    if (sender === this.currentUsername) return `${this.translate.instant('CHAT.YOU_SHORT')}: ${content}`;
    return group.type === 'GROUP' ? text : content;
  }

  headerSubtitle(group: ChatGroupDto): string {
    const others = this.groupMembers.filter(member => member.username !== this.currentUsername).map(member => member.username);
    if (group.type !== 'GROUP' || !others.length || others.length > 5) return this.getPresenceSubtitle(group);
    const names = this.translate.instant('CHAT.AND_YOU', { names: others.join(', ') });
    return group.onlineCount ? `${names} · ${this.translate.instant('CHAT.ONLINE_COUNT', { count: group.onlineCount })}` : names;
  }

  replyPreview(msg: ChatMessageDto): string {
    if (msg.messageType === 'SONG') return '🎵 ' + msg.videoTitle;
    if (msg.messageType === 'STICKER') return this.translate.instant('CHAT.STICKER') + ': ' + (chatSticker(msg.content)?.label || this.translate.instant('CHAT.STICKER_UNAVAILABLE'));
    if (msg.messageType === 'YOUTUBE_SHARE') return '🎬 ' + (msg.videoTitle || 'YouTube');
    if (msg.messageType === 'BUZZ') return 'Zumbido';
    return msg.content.length > 80 ? msg.content.slice(0, 80) + '…' : msg.content;
  }

  // ── Search ─────────────────────────────────────────────────────────────────

  toggleSearch(): void {
    this.searchMode = !this.searchMode;
    if (!this.searchMode) {
      this.searchQuery = '';
      this.searchResults = null;
    }
  }

  runSearch(): void {
    if (!this.searchQuery.trim() || !this.selectedGroup) { this.searchResults = null; return; }
    const q = this.searchQuery.toLowerCase();
    this.searchResults = this.messages.filter(m =>
      (m.messageType === 'STICKER' && (chatSticker(m.content)?.label || '').toLowerCase().includes(q)) ||
      m.content.toLowerCase().includes(q) ||
      m.senderUsername.toLowerCase().includes(q) ||
      (m.videoTitle || '').toLowerCase().includes(q)
    );
    if (this.hasOlder && q.trim().length > 1) this.searchOlder(this.selectedGroup.id, this.searchQuery);
  }

  /** The messages that are not on screen yet are searched by the server. */
  private searchOlder(groupId: number, query: string): void {
    this.olderSearch?.unsubscribe();
    this.olderSearch = timer(300).pipe(switchMap(() => this.chatService.searchMessages(groupId, query))).subscribe({
      next: found => {
        if (!this.searchResults || this.searchQuery !== query || this.selectedGroup?.id !== groupId) return;
        const older = found.filter(msg => msg.id < this.messages[0]?.id).reverse();
        this.searchResults = [...older, ...this.searchResults.filter(msg => !older.some(one => one.id === msg.id))];
      },
      error: () => undefined
    });
  }
  private olderSearch?: Subscription;

  clearSearch(): void {
    this.olderSearch?.unsubscribe();
    this.searchQuery = '';
    this.searchResults = null;
  }

  get displayMessages(): ChatMessageDto[] {
    return this.searchResults ?? this.messages;
  }

  // ── Copy message ───────────────────────────────────────────────────────────

  copyMessage(msg: ChatMessageDto): void {
    const text = msg.messageType === 'YOUTUBE_SHARE'
      ? `${msg.videoTitle || ''} — https://www.youtube.com/watch?v=${msg.videoId}`
      : msg.messageType === 'SONG' ? [msg.videoTitle, msg.channelTitle].filter(Boolean).join(' — ') : msg.content;
    this.menuFor = null;

    navigator.clipboard.writeText(text).then(() => {
      this.notificationService.showToast(
        'success',
        this.translate.instant('CHAT.COPIED'),
        '',
        2000
      );
    }).catch(() => {});
  }

  // ── Presence helpers ─────────────────────────────────────────────────────

  /** Returns the online status line shown below the group name in the header. */
  getPresenceSubtitle(group: ChatGroupDto): string {
    if (group.type === 'PRIVATE') {
      if (group.partnerOnline) return this.translate.instant('CHAT.ONLINE');
      if (group.partnerLastSeen) return this.translate.instant('CHAT.LAST_SEEN', { time: this.formatLastSeen(group.partnerLastSeen) });
      return this.translate.instant('CHAT.OFFLINE');
    }
    // GROUP or ANNOUNCEMENT
    const total = group.memberCount;
    const online = group.onlineCount ?? 0;
    if (online > 0) {
      return this.translate.instant('CHAT.MEMBERS_ONLINE', { count: total, online });
    }
    return this.translate.instant('CHAT.MEMBER_COUNT', { count: total });
  }

  /** Human-readable "hace X min" from an ISO date string. */
  formatLastSeen(dateStr?: string): string {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const diff = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diff < 60) return this.translate.instant('CHAT.JUST_NOW');
    if (diff < 3600) return this.translate.instant('CHAT.MINUTES_AGO', { count: Math.floor(diff / 60) });
    if (diff < 86400) return this.translate.instant('CHAT.HOURS_AGO', { count: Math.floor(diff / 3600) });
    return date.toLocaleDateString(this.getDateLocale(), { day: '2-digit', month: 'short' });
  }

  /** Whether to show the green online dot on a group item in the sidebar. */
  isPartnerOnline(group: ChatGroupDto): boolean {
    return group.type === 'PRIVATE' && group.partnerOnline === true;
  }

  // ── Display name and avatar helpers ──────────────────────────────────────

  getGroupDisplayName(group: ChatGroupDto): string {
    if (group.type === 'PRIVATE' && group.privatePartnerUsername) {
      return group.privatePartnerUsername;
    }
    return group.name;
  }

  getGroupAvatarUrl(group: ChatGroupDto): string | null {
    if (group.type === 'PRIVATE' && group.privatePartnerAvatarUrl) {
      return this.resolveAvatarUrl(group.privatePartnerAvatarUrl);
    }
    // Show the group's own image if it has one (e.g. for GROUP type chats)
    if (group.imageFilename) {
      return this.resolveAvatarUrl(`/api/user/avatar/img/${group.imageFilename}`);
    }
    return null;
  }

  // ── Mute helpers ─────────────────────────────────────────────────────────

  isGroupMuted(group: ChatGroupDto): boolean {
    return this.chatService.isGroupMuted(group.id);
  }

  getMuteLabel(group: ChatGroupDto): string {
    return this.chatService.getMuteLabel(group.id);
  }

  muteGroup(durationMs: number | 'forever'): void {
    if (!this.selectedGroup) return;
    this.chatService.muteGroup(this.selectedGroup.id, durationMs);
    this.showMutePicker = false;
  }

  unmuteGroup(): void {
    if (!this.selectedGroup) return;
    this.chatService.unmuteGroup(this.selectedGroup.id);
    this.showMutePicker = false;
  }

  toggleMutePicker(): void {
    this.showMutePicker = !this.showMutePicker;
    if (this.showMutePicker) this.showChatOptions = false;
  }

  trackByMessageId(index: number, msg: ChatMessageDto): number {
    return msg.id;
  }

  trackByGroupId(index: number, group: ChatGroupDto): number {
    return group.id;
  }

  isYoutubeShare(msg: ChatMessageDto): boolean {
    return msg.messageType === 'YOUTUBE_SHARE';
  }

  isBuzz(msg: ChatMessageDto): boolean {
    return msg.messageType === 'BUZZ';
  }

  downloadFromChat(videoId: string, type: 'video' | 'music'): void {
    this.router.navigate(['/youtube-downloads'], { queryParams: { v: videoId, type } });
  }

  openInYoutube(videoId: string): void {
    window.open(`https://www.youtube.com/watch?v=${videoId}`, '_blank');
  }

  // ── Chat options (clear / delete) ─────────────────────────────────────────

  toggleChatOptions(): void {
    this.showChatOptions = !this.showChatOptions;
    if (this.showChatOptions) {
      this.showMutePicker = false;
    }
  }

  canManageChat(): boolean {
    if (!this.selectedGroup) return false;
    if (this.selectedGroup.type === 'ANNOUNCEMENT') return this.isAdmin && this.selectedGroup.currentUserRole === 'ADMIN';
    if (this.selectedGroup.type === 'PRIVATE') return true;
    return this.selectedGroup.currentUserRole === 'ADMIN' || this.selectedGroup.createdByUsername === this.currentUsername;
  }

  canDeleteChat(): boolean {
    if (!this.selectedGroup) return false;
    if (this.selectedGroup.type === 'ANNOUNCEMENT') return false;
    if (this.selectedGroup.type === 'PRIVATE') return true;
    return this.selectedGroup.createdByUsername === this.currentUsername;
  }

  confirmClear(): void {
    if (!this.canManageChat() || this.chatActionBusy) return;
    this.showChatOptions = false;
    this.chatActionError = '';
    this.showClearConfirm = true;
  }

  confirmDelete(): void {
    if (!this.canDeleteChat() || !this.canManageChat() || this.chatActionBusy) return;
    this.showChatOptions = false;
    this.chatActionError = '';
    this.showDeleteConfirm = true;
  }

  cancelChatAction(event?: Event): void {
    event?.stopPropagation();
    if (this.chatActionBusy) return;
    this.showClearConfirm = this.showDeleteConfirm = false;
    this.messageToDelete = null;
    this.chatActionError = '';
  }

  canDeleteMessage(message: ChatMessageDto): boolean {
    return this.isOwnMessage(message) || this.selectedGroup?.type === 'ANNOUNCEMENT' && this.canManageChat();
  }

  get chatActionTitle(): string {
    if (this.messageToDelete) return 'CHAT.DELETE_MESSAGE';
    return this.showClearConfirm ? 'CHAT.CLEAR_MESSAGES' : 'CHAT.DELETE_CHAT';
  }

  confirmDeleteMessage(message: ChatMessageDto): void {
    if (!this.canDeleteMessage(message) || this.chatActionBusy) return;
    this.menuFor = null;
    this.messageToDelete = message;
    this.showClearConfirm = this.showDeleteConfirm = this.showChatOptions = false;
    this.chatActionError = '';
  }

  executeMessageDelete(): void {
    if (!this.selectedGroup || !this.messageToDelete || !this.canDeleteMessage(this.messageToDelete) || this.chatActionBusy) return;
    const groupId = this.selectedGroup.id;
    const messageId = this.messageToDelete.id;
    this.chatActionBusy = true;
    this.chatActionError = '';
    this.chatService.deleteMessage(groupId, messageId).subscribe({
      next: () => {
        this.chatActionBusy = false;
        this.messageToDelete = null;
        if (this.selectedGroup?.id === groupId) {
          this.messages = this.messages.filter(m => m.id !== messageId).map(m => m.replyToId === messageId
            ? { ...m, replyToId: undefined, replyToContent: undefined, replyToSender: undefined } : m);
          if (this.replyTo?.id === messageId) this.replyTo = null;
          if (this.editing?.id === messageId) this.cancelEdit();
          this.clearSearch();
        }
        this.chatService.refreshGroups();
      },
      error: () => {
        this.chatActionBusy = false;
        this.chatActionError = this.translate.instant('CHAT.DELETE_MESSAGE_ERROR');
      }
    });
  }

  executeClear(): void {
    if (!this.selectedGroup || !this.showClearConfirm || !this.canManageChat() || this.chatActionBusy) return;
    const groupId = this.selectedGroup.id;
    this.chatActionBusy = true;
    this.chatActionError = '';
    this.chatService.clearMessages(groupId).subscribe({
      next: () => {
        this.chatActionBusy = false;
        this.showClearConfirm = false;
        if (this.selectedGroup?.id === groupId) {
          this.messages = [];
          this.clearSearch();
          this.replyTo = null;
          this.readStatus = {};
        }
        this.chatService.refreshGroups();
        this.notificationService.showToast('success', this.translate.instant('CHAT.CLEAR_SUCCESS'), '');
      },
      error: () => {
        this.chatActionBusy = false;
        this.chatActionError = this.translate.instant('CHAT.CLEAR_ERROR');
      }
    });
  }

  executeDelete(): void {
    if (!this.selectedGroup || !this.showDeleteConfirm || !this.canDeleteChat() || !this.canManageChat() || this.chatActionBusy) return;
    const groupId = this.selectedGroup.id;
    const groupName = this.getGroupDisplayName(this.selectedGroup);
    this.chatActionBusy = true;
    this.chatActionError = '';
    this.chatService.deleteGroup(groupId).subscribe({
      next: () => {
        this.chatActionBusy = false;
        this.showDeleteConfirm = false;
        if (this.selectedGroup?.id === groupId) {
          this.selectedGroup = null;
          this.messages = [];
          this.clearSearch();
          this.replyTo = null;
          this.sidebarVisible = true;
          this.messagesSub?.unsubscribe();
          this.desktopPolling?.unsubscribe();
          if (!this.desktopConversation) this.chatService.stopPolling();
        }
        this.chatService.refreshGroups();
        this.notificationService.showToast('success', this.translate.instant('CHAT.DELETE_SUCCESS'), groupName);
      },
      error: () => {
        this.chatActionBusy = false;
        this.chatActionError = this.translate.instant('CHAT.DELETE_ERROR');
      }
    });
  }

  shareYoutubeCardToCurrentGroup(msg: ChatMessageDto): void {
    if (!this.selectedGroup || !msg.videoId) return;
    const payload: YoutubeSharePayload = {
      videoId: msg.videoId,
      videoTitle: msg.videoTitle || msg.videoId,
      thumbnailUrl: msg.thumbnailUrl || `https://img.youtube.com/vi/${msg.videoId}/hqdefault.jpg`,
      channelTitle: msg.channelTitle || ''
    };
    const groupId = this.selectedGroup.id;
    this.chatService.sendYoutubeShare(groupId, payload).subscribe({
      next: newMsg => {
        if (this.selectedGroup?.id !== groupId) return;
        this.messages = [...this.messages, newMsg];
        this.shouldScrollToBottom = true;
      },
      error: () => {}
    });
  }

  // ── Message grouping & date separators ───────────────────────────────────

  isFirstInGroup(index: number): boolean {
    const msgs = this.displayMessages;
    if (index === 0) return true;
    return msgs[index].senderUsername !== msgs[index - 1].senderUsername;
  }

  isLastInGroup(index: number): boolean {
    const msgs = this.displayMessages;
    if (index === msgs.length - 1) return true;
    return msgs[index].senderUsername !== msgs[index + 1].senderUsername;
  }

  shouldShowDateSeparator(index: number): boolean {
    const msgs = this.displayMessages;
    if (index === 0) return true;
    const curr = new Date(msgs[index].sentAt);
    const prev = new Date(msgs[index - 1].sentAt);
    return curr.toDateString() !== prev.toDateString();
  }

  getDateLabel(sentAt: string): string {
    const date = new Date(sentAt);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return this.translate.instant('CHAT.TODAY');
    if (date.toDateString() === yesterday.toDateString()) return this.translate.instant('CHAT.YESTERDAY');
    return date.toLocaleDateString(this.getDateLocale(), { day: '2-digit', month: 'long', year: 'numeric' });
  }

  // ── Read receipts ─────────────────────────────────────────────────────────

  private refreshReadStatus(groupId: number): void {
    this.readStatusAt = Date.now();
    this.chatService.getReadStatus(groupId).subscribe({
      next: status => { if (this.selectedGroup?.id === groupId) this.readStatus = status; },
      error: () => {}
    });
  }

  /**
   * Returns 'read' (✓✓) or 'sent' (✓) for own messages in PRIVATE chats.
   * Returns null for messages from others or in group/announcement chats.
   */
  getTickStatus(msg: ChatMessageDto): 'read' | 'sent' | null {
    if (msg.senderUsername !== this.currentUsername) return null;
    if (this.selectedGroup?.type !== 'PRIVATE') return null;
    const partnerUsername = this.selectedGroup.privatePartnerUsername;
    if (!partnerUsername) return null;
    const partnerLastRead = this.readStatus[partnerUsername];
    if (partnerLastRead && msg.sentAt <= partnerLastRead) return 'read';
    return 'sent';
  }
}
