import { ChatComponent } from './chat.component';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { convertToParamMap } from '@angular/router';
import { ChatGroupDto, ChatService } from '../../services/chat.service';
import { AuthService } from '../../services/auth.service';
import { TranslateService } from '@ngx-translate/core';
import { fakeAsync, tick } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';

describe('ChatComponent conversations', () => {
  let chat: ChatComponent;
  let service: any;
  let groups: BehaviorSubject<ChatGroupDto[]>;
  let users: BehaviorSubject<any>;
  const online = { id: 1, name: 'Private', type: 'PRIVATE', privatePartnerUsername: 'Adrian', partnerOnline: true } as ChatGroupDto;
  const offline = { id: 2, name: 'Private', type: 'PRIVATE', privatePartnerUsername: 'Lucia', partnerOnline: false } as ChatGroupDto;
  const group = { id: 3, name: 'Music', type: 'GROUP', onlineCount: 2 } as ChatGroupDto;

  beforeEach(() => {
    groups = new BehaviorSubject([online, offline, group]);
    users = new BehaviorSubject({ username: 'Demo', role: 'NAS_USER' });
    service = jasmine.createSpyObj('ChatService', ['refreshGroups', 'startGroupsPolling', 'stopGroupsPolling', 'stopPolling',
      'markGroupRead', 'markRead', 'getMessages', 'getReadStatus', 'startPolling', 'isGroupUnread', 'getMembers']);
    service.groups$ = groups.asObservable();
    service.markRead.and.returnValue(of({})); service.getMessages.and.returnValue(of([]));
    service.getReadStatus.and.returnValue(of({})); service.getMembers.and.returnValue(of([]));
    service.isGroupUnread.and.callFake((g: ChatGroupDto) => g.id === 2);
    chat = new ChatComponent(service as ChatService, {} as any,
      { getCurrentUser: () => users.value, currentUser$: users.asObservable() } as AuthService,
      {} as any, { queryParamMap: of(convertToParamMap({})) } as any,
      { instant: (key: string) => key, currentLang: 'gl' } as TranslateService,
      { mainPlayer: { state: { currentTrack: null } } } as any, { style$: new BehaviorSubject(null) } as any);
    chat.ngOnInit();
  });
  afterEach(() => chat.ngOnDestroy());

  it('updates administrator controls when the account role changes without reopening chat', () => {
    users.next({ username: 'Demo', role: 'ADMIN' });
    expect(chat.isAdmin).toBeTrue();
    users.next({ username: 'Demo', role: 'NAS_USER' });
    expect(chat.isAdmin).toBeFalse();
    users.next(null);
    expect(chat.currentUsername).toBe('');
  });

  it('combines search with online and unread filters without changing server order', () => {
    expect(chat.filteredGroups.map(g => g.id)).toEqual([1, 2, 3]);
    chat.conversationFilter = 'online';
    expect(chat.filteredGroups.map(g => g.id)).toEqual([1, 3]);
    chat.groupSearch = 'Adrian';
    expect(chat.filteredGroups.map(g => g.id)).toEqual([1]);
    chat.groupSearch = ''; chat.conversationFilter = 'unread';
    expect(chat.filteredGroups.map(g => g.id)).toEqual([2]);
  });

  it('updates selected contact presence when the groups poll refreshes', () => {
    chat.selectGroup(online);
    groups.next([{ ...online, partnerOnline: false }, offline]);
    expect(chat.selectedGroup?.partnerOnline).toBeFalse();
    expect(chat.getPresenceSubtitle(chat.selectedGroup!)).toBe('CHAT.OFFLINE');
  });

  it('reopens the same mobile conversation and resumes its polling', () => {
    chat.selectGroup(online);
    chat.backToSidebar();
    expect(chat.sidebarVisible).toBeTrue();
    chat.selectGroup(online);
    expect(chat.sidebarVisible).toBeFalse();
    expect(service.startPolling).toHaveBeenCalledTimes(2);
  });

  it('keeps the XP embedding separate from the standalone redesign', () => {
    expect(chat.embedded).toBeFalse();
    chat.embedded = true;
    expect(chat.filteredGroups.length).toBe(3);
    expect(chat.getDateLabel(new Date().toISOString())).toBe('CHAT.TODAY');
  });

  it('closes standalone dialogs and popup menus with Escape', () => {
    chat.showPrivateChatModal = chat.showClearConfirm = chat.showDeleteConfirm = true;
    chat.showChatOptions = chat.showMutePicker = true;
    chat.closeChatDialogs();
    expect(chat.showPrivateChatModal || chat.showClearConfirm || chat.showDeleteConfirm || chat.showChatOptions || chat.showMutePicker).toBeFalse();
  });

  it('cancels a previous message load when changing conversations', () => {
    const delayed = new Subject<any[]>();
    service.getMessages.and.returnValue(delayed);
    chat.selectGroup(online);
    expect(delayed.observed).toBeTrue();
    service.getMessages.and.returnValue(of([]));
    chat.selectGroup(offline);
    expect(delayed.observed).toBeFalse();
    delayed.next([{ id: 99, content: 'Previous chat' }]);
    expect(chat.messages).toEqual([]);
  });
});

describe('Independent XP conversation polling', () => {
  let service: any;
  const conversations: ChatComponent[] = [];
  beforeEach(() => {
    service = jasmine.createSpyObj('ChatService', ['refreshGroups', 'startGroupsPolling', 'stopGroupsPolling', 'stopPolling',
      'markGroupRead', 'markRead', 'getMessages', 'getReadStatus', 'startPolling', 'getMembers']);
    service.groups$ = of([]);
    service.markRead.and.returnValue(of({})); service.getReadStatus.and.returnValue(of({}));
    service.getMembers.and.returnValue(of([]));
    service.getMessages.and.callFake((id: number) => of([{ id, groupId: id, content: 'Chat ' + id, senderUsername: 'Other' }]));
    spyOnProperty(document, 'hidden', 'get').and.returnValue(false);
  });
  afterEach(() => { conversations.splice(0).forEach(chat => chat.ngOnDestroy()); });
  function open(id: number): ChatComponent {
    const user = new BehaviorSubject({ username: 'Demo', role: 'NAS_USER' });
    const chat = new ChatComponent(service, {} as any,
      { getCurrentUser: () => user.value, currentUser$: user } as any, {} as any,
      { queryParamMap: of(convertToParamMap({})) } as any, { instant: (key: string) => key } as any,
      {} as any, {} as any);
    chat.desktopConversation = { id, name: 'Chat ' + id, type: 'PRIVATE' } as any;
    chat.embedded = true;
    conversations.push(chat);
    chat.ngOnInit();
    return chat;
  }
  it('keeps messages isolated and never interrupts shared chat polling', fakeAsync(() => {
    const first = open(1); const second = open(2); tick(0);
    expect(first.messages[0].groupId).toBe(1);
    expect(second.messages[0].groupId).toBe(2);
    expect(service.startPolling).not.toHaveBeenCalled();
    expect(service.stopPolling).not.toHaveBeenCalled();
    first.ngOnDestroy(); tick(5000);
    expect(second.messages[0].groupId).toBe(2);
    expect(service.stopGroupsPolling).not.toHaveBeenCalled();
    second.ngOnDestroy();
  }));
  it('pauses while minimized without losing the draft, then resumes', fakeAsync(() => {
    const chat = open(1); tick(0);
    chat.messageInput = 'Unsent draft';
    chat.conversationActive = false;
    chat.ngOnChanges({ conversationActive: new SimpleChange(true, false, false) });
    service.getMessages.calls.reset(); tick(15000);
    expect(service.getMessages).not.toHaveBeenCalled();
    expect(chat.messageInput).toBe('Unsent draft');
    chat.conversationActive = true;
    chat.ngOnChanges({ conversationActive: new SimpleChange(false, true, false) }); tick(0);
    expect(service.getMessages).toHaveBeenCalledWith(1);
    chat.ngOnDestroy();
  }));
  it('sends buzzes only to its own conversation, throttles repeats, and respects announcement permissions', fakeAsync(() => {
    service.sendBuzz = jasmine.createSpy('sendBuzz').and.returnValue(of({ id: 99, groupId: 1, messageType: 'BUZZ', senderUsername: 'Demo' }));
    const chat = open(1); tick(0);
    chat.sendDesktopBuzz(); chat.sendDesktopBuzz();
    expect(service.sendBuzz).toHaveBeenCalledOnceWith(1);
    tick(5000);
    chat.selectedGroup = { ...chat.selectedGroup!, type: 'ANNOUNCEMENT' };
    chat.sendDesktopBuzz();
    expect(service.sendBuzz).toHaveBeenCalledTimes(1);
    chat.ngOnDestroy();
  }));
});
