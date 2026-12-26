import { Component, OnInit, OnDestroy, OnChanges, SimpleChanges, ViewChild, ElementRef, AfterViewChecked, HostListener, Output, EventEmitter, Input } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { ChatService, ChatGroupDto, ChatMessageDto, ActiveUser, YoutubeSharePayload, MemberDto } from '../../services/chat.service';
import { NotificationService } from '../../services/notification.service';
import { AuthService } from '../../services/auth.service';
import { TranslateService } from '@ngx-translate/core';
import { EMPTY, Subscription, timer } from 'rxjs';
import { catchError, exhaustMap } from 'rxjs/operators';
import { MusicService } from '../../services/music.service';
import { PlayerPreferencesService } from '../../services/player-preferences.service';
import { chatSticker, ChatSticker } from './chat-expression-catalog';
import { stickerPlayer } from './sticker-player';

@Component({
  selector: 'app-chat',
  templateUrl: './chat.component.html',
  styleUrls: ['./chat.component.css', './chat-modern.css', './chat-dialog.css', './chat-confirm.css']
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
  showThemePicker = false;
  readonly themes = [
    { id: 'everload', label: 'EverLoad', color: '#6bd5c8' },
    { id: 'whatsapp', label: 'WhatsApp', color: '#25d366' },
    { id: 'telegram', label: 'Telegram', color: '#2aabee' },
    { id: 'discord', label: 'Discord', color: '#5865f2' }
  ];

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
      const lastKnown = this.messages.length ? this.messages[this.messages.length - 1].id : -1;
      const incomingBuzz = lastKnown >= 0 && msgs.find(msg => msg.id > lastKnown && msg.messageType === 'BUZZ' && !this.isOwnMessage(msg));
      const changed = msgs.length !== this.messages.length || (msgs.length ? msgs[msgs.length - 1].id : -1) !== lastKnown;
      this.messages = msgs;
      if (this.searchMode) this.runSearch();
      if (incomingBuzz) this.buzzReceived.emit(incomingBuzz);
      if (!this.userScrolledUp && changed) {
        this.shouldScrollToBottom = true;
        this.chatService.markGroupRead(groupId);
        this.chatService.markRead(groupId).subscribe({ error: () => {} });
      }
      if (changed) this.refreshReadStatus(groupId);
    });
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
    this.selectedGroup = group;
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
      if (this.selectedGroup?.id !== group.id) return;
      const lastKnown = this.messages.length > 0 ? this.messages[this.messages.length - 1].id : -1;
      const lastNew   = msgs.length > 0 ? msgs[msgs.length - 1].id : -1;
      const changed = lastNew !== lastKnown || msgs.length !== this.messages.length
        || msgs.some((msg, i) => msg.id !== this.messages[i]?.id || msg.replyToId !== this.messages[i]?.replyToId);
      if (changed) {
        const incomingBuzz = msgs.find(msg =>
          msg.id > lastKnown &&
          msg.messageType === 'BUZZ' &&
          !this.isOwnMessage(msg)
        );
        this.messages = msgs;
        if (this.searchMode) this.runSearch();
        if (incomingBuzz) this.buzzReceived.emit(incomingBuzz);
        if (!this.userScrolledUp) {
          this.shouldScrollToBottom = true;
          // We're at the bottom = actively reading, mark as read
          this.chatService.markRead(this.selectedGroup!.id).subscribe({ error: () => {} });
          this.chatService.markGroupRead(this.selectedGroup!.id);
        }
        this.refreshReadStatus(this.selectedGroup!.id);
      }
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

    const content = this.messageInput.trim();
    this.messageInput = '';
    const replyId = this.replyTo?.id;
    this.replyTo = null;

    const groupId = this.selectedGroup.id;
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
        this.messageInput = content; // restore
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
    const diff = now.getTime() - date.getTime();
    const locale = this.getDateLocale();
    if (diff < 86400000) {
      return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    }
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
    this.replyTo = msg;
    // When the reply preview appears the input area grows, shrinking the messages area.
    // Scroll to bottom so the latest message stays visible instead of scrolling off.
    this.shouldScrollToBottom = true;
    this.messageTextarea?.nativeElement.focus();
  }

  cancelReply(): void {
    this.replyTo = null;
  }

  replyPreview(msg: ChatMessageDto): string {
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
    if (!this.searchQuery.trim() || !this.selectedGroup) return;
    const q = this.searchQuery.toLowerCase();
    this.searchResults = this.messages.filter(m =>
      (m.messageType === 'STICKER' && (chatSticker(m.content)?.label || '').toLowerCase().includes(q)) ||
      m.content.toLowerCase().includes(q) ||
      m.senderUsername.toLowerCase().includes(q) ||
      (m.videoTitle || '').toLowerCase().includes(q)
    );
  }

  clearSearch(): void {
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
      : msg.content;

    navigator.clipboard.writeText(text).then(() => {
      this.notificationService.showToast(
        'success',
        this.translate.instant('CHAT.COPIED'),
        '',
        2000
      );
    }).catch(() => {});
  }

  // ── Theme methods ─────────────────────────────────────────────────────────

  applyTheme(themeId: string): void {
    this.currentTheme = themeId;
    localStorage.setItem('chat_theme', themeId);
    this.showThemePicker = false;
  }

  toggleThemePicker(): void {
    this.showThemePicker = !this.showThemePicker;
    if (this.showThemePicker) this.showMutePicker = false;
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
    if (this.showMutePicker) this.showThemePicker = false;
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
      this.showThemePicker = false;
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

  canDeleteAnnouncementMessage(): boolean {
    return this.selectedGroup?.type === 'ANNOUNCEMENT' && this.canManageChat();
  }

  get chatActionTitle(): string {
    return this.messageToDelete ? 'CHAT.DELETE_MESSAGE' : this.showClearConfirm ? 'CHAT.CLEAR_MESSAGES' : 'CHAT.DELETE_CHAT';
  }

  confirmDeleteMessage(message: ChatMessageDto): void {
    if (!this.canDeleteAnnouncementMessage() || this.chatActionBusy) return;
    this.messageToDelete = message;
    this.showClearConfirm = this.showDeleteConfirm = this.showChatOptions = false;
    this.chatActionError = '';
  }

  executeMessageDelete(): void {
    if (!this.selectedGroup || !this.messageToDelete || !this.canDeleteAnnouncementMessage() || this.chatActionBusy) return;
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
