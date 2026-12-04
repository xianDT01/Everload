import { Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { EMPTY, Subscription, timer } from 'rxjs';
import { catchError, exhaustMap } from 'rxjs/operators';
import { ActiveUser, ChatGroupDto, ChatService } from '../../services/chat.service';
import { AuthService } from '../../services/auth.service';

export interface MessengerAppearance { accent: string; background: string; }
export const messengerAccents = ['#245db5', '#35754e', '#875296', '#a44a58', '#416c79'];
export const messengerBackgrounds = ['#f4f8ff', '#edf6ef', '#f7f0fa', '#fff1f2'];

export function loadMessengerAppearance(username: string): MessengerAppearance {
  try {
    const saved = JSON.parse(localStorage.getItem('everload.windows.messenger.' + username) || '{}');
    return {
      accent: messengerAccents.includes(saved.accent) ? saved.accent : messengerAccents[0],
      background: messengerBackgrounds.includes(saved.background) ? saved.background : messengerBackgrounds[0]
    };
  } catch { return { accent: messengerAccents[0], background: messengerBackgrounds[0] }; }
}

@Component({
  selector: 'app-xp-messenger-directory',
  templateUrl: './xp-messenger-directory.component.html',
  styleUrls: ['./xp-messenger-directory.component.css']
})
export class XpMessengerDirectoryComponent implements OnInit, OnDestroy {
  @Input() active = true;
  @Output() conversation = new EventEmitter<ChatGroupDto>();
  @Output() appearanceChange = new EventEmitter<MessengerAppearance>();
  groups: ChatGroupDto[] = [];
  users: ActiveUser[] = [];
  search = '';
  settingsOpen = false;
  creatingGroup = false;
  loading = true;
  error = false;
  openingUser: string | null = null;
  favorites = new Set<string>();
  collapsed = new Set<string>();
  appearance = loadMessengerAppearance(this.auth.getCurrentUser()?.username || '');
  readonly accents = messengerAccents;
  readonly backgrounds = messengerBackgrounds;
  private readonly subs = new Subscription();
  private readonly username = this.auth.getCurrentUser()?.username || '';

  constructor(public chat: ChatService, public auth: AuthService) {}

  ngOnInit(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(this.favoriteKey) || '[]');
      if (Array.isArray(saved)) this.favorites = new Set(saved.filter(value => typeof value === 'string'));
    } catch { /* Invalid local preferences are ignored. */ }
    this.subs.add(this.chat.groups$.subscribe(groups => this.groups = groups));
    this.chat.refreshGroups();
    this.subs.add(timer(0, 15000).pipe(
      exhaustMap(() => !this.active || document.hidden ? EMPTY : this.chat.getActiveUsers().pipe(catchError(() => {
        this.loading = false;
        this.error = true;
        return EMPTY;
      })))
    ).subscribe(users => {
      this.users = users.filter(user => user.username !== this.username);
      this.loading = false;
      this.error = false;
    }));
  }

  ngOnDestroy(): void { this.subs.unsubscribe(); }
  get favoriteKey(): string { return 'everload.windows.messenger.favorites.' + this.username; }
  trackSection(_index: number, section: { id: string }): string { return section.id; }
  trackUser(_index: number, user: ActiveUser): string { return user.username; }
  isUnread(user: ActiveUser): boolean {
    return this.groups.some(group => group.type === 'PRIVATE' && group.privatePartnerUsername === user.username && this.chat.isGroupUnread(group));
  }
  get sections(): { id: string; label: string; users: ActiveUser[] }[] {
    const users = this.users.filter(user => user.username.toLowerCase().includes(this.search.trim().toLowerCase()));
    return [
      { id: 'favorites', label: 'WINDOWS.MSN_FAVORITES', users: users.filter(user => this.favorites.has(user.username)) },
      { id: 'online', label: 'CHAT.ONLINE', users: users.filter(user => user.online && !this.favorites.has(user.username)) },
      { id: 'offline', label: 'CHAT.OFFLINE', users: users.filter(user => !user.online && !this.favorites.has(user.username)) }
    ];
  }
  get filteredGroups(): ChatGroupDto[] {
    return this.groups.filter(group => group.type !== 'PRIVATE' && group.name.toLowerCase().includes(this.search.trim().toLowerCase()));
  }
  toggleSection(id: string): void { this.collapsed.has(id) ? this.collapsed.delete(id) : this.collapsed.add(id); }
  toggleFavorite(user: ActiveUser): void {
    this.favorites.has(user.username) ? this.favorites.delete(user.username) : this.favorites.add(user.username);
    try { localStorage.setItem(this.favoriteKey, JSON.stringify([...this.favorites])); } catch {}
  }
  open(user: ActiveUser): void {
    if (this.openingUser) return;
    const existing = this.groups.find(group => group.type === 'PRIVATE' && group.privatePartnerUsername === user.username);
    if (existing) { this.conversation.emit(existing); return; }
    this.openingUser = user.username;
    this.subs.add(this.chat.startPrivateChat(user.username).subscribe({
      next: group => { this.openingUser = null; this.chat.refreshGroups(); this.conversation.emit(group); },
      error: () => { this.openingUser = null; this.error = true; }
    }));
  }
  groupCreated(group: ChatGroupDto): void {
    this.creatingGroup = false;
    this.chat.refreshGroups();
    this.conversation.emit(group);
  }
  setAppearance(key: keyof MessengerAppearance, value: string): void {
    if (!(key === 'accent' ? this.accents : this.backgrounds).includes(value)) return;
    this.appearance = { ...this.appearance, [key]: value };
    try { localStorage.setItem('everload.windows.messenger.' + this.username, JSON.stringify(this.appearance)); } catch {}
    this.appearanceChange.emit(this.appearance);
  }
  avatar(url?: string): string | null { return url ? (url.startsWith('http') ? url : this.auth.BASE + url) : null; }
}
