import { ChatComponent } from './chat.component';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { convertToParamMap } from '@angular/router';
import { ChatGroupDto, ChatService } from '../../services/chat.service';
import { AuthService } from '../../services/auth.service';
import { TranslateService } from '@ngx-translate/core';
import { fakeAsync, tick } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { CHAT_STICKERS } from './chat-expression-catalog';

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
      'markGroupRead', 'markRead', 'getMessages', 'getReadStatus', 'startPolling', 'isGroupUnread', 'getMembers', 'clearMessages', 'deleteGroup', 'deleteMessage', 'sendSticker', 'saveReceivedSticker', 'getStickerPackOffer', 'saveReceivedStickerPack']);
    service.groups$ = groups.asObservable();
    service.markRead.and.returnValue(of({})); service.getMessages.and.returnValue(of([]));
    service.getReadStatus.and.returnValue(of({})); service.getMembers.and.returnValue(of([]));
    service.isGroupUnread.and.callFake((g: ChatGroupDto) => g.id === 2);
    chat = new ChatComponent(service as ChatService, { showToast: jasmine.createSpy() } as any,
      { getCurrentUser: () => users.value, currentUser$: users.asObservable() } as AuthService,
      {} as any, { queryParamMap: of(convertToParamMap({})) } as any,
      { instant: (key: string) => key, currentLang: 'gl' } as TranslateService,
      { mainPlayer: { state: { currentTrack: null } } } as any, { style$: new BehaviorSubject(null) } as any);
    chat.ngOnInit();
  });
  afterEach(() => chat.ngOnDestroy());

  it('sends a sticker with the reply, keeps the text draft and previews it in the conversation list', () => {
    chat.selectGroup(group);
    chat.messageInput = 'Draft'; chat.replyTo = {id: 5} as any;
    service.sendSticker.and.returnValue(of({id: 20, content:'temazo', messageType:'STICKER', sentAt:'now'}));
    chat.sendSticker(CHAT_STICKERS[0]);
    expect(service.sendSticker).toHaveBeenCalledOnceWith(group.id, 'temazo', 5);
    expect(chat.messageInput).toBe('Draft'); expect(chat.replyTo).toBeNull();
    expect(chat.messages[0].messageType).toBe('STICKER');
    expect(chat.groups[0].lastMessage).toContain('TEMAZO');
  });

  it('saves a received sticker and offers its whole pack only when the sender shares it', () => {
    const message = {id: 20, content:'sounds-11111111-1111-4111-8111-111111111111', messageType:'STICKER', sentAt:'now'} as any;
    expect(chat.stickerFor(message.content)?.sound).toContain('/sound'); expect(chat.stickerFor('temazo')?.sound).toBeUndefined();
    service.saveReceivedSticker.and.returnValue(of({})); service.getStickerPackOffer.and.returnValue(of(null));
    chat.saveSticker(message); expect(chat.savedStickers.has(20)).toBeTrue(); expect(chat.packOffer).toBeNull();
    service.getStickerPackOffer.and.returnValue(of({name:'Shin-chan', size:61})); chat.saveSticker(message);
    expect(chat.packOffer).toEqual({messageId:20, name:'Shin-chan', size:61});
    service.saveReceivedStickerPack.and.returnValue(throwError(() => new Error('full'))); chat.savePack(message);
    expect(chat.packOffer).not.toBeNull(); expect(chat.savingSticker).toBeNull();
    service.saveReceivedStickerPack.and.returnValue(of({})); chat.savePack(message);
    expect(chat.packOffer).toBeNull(); expect(chat.savingSticker).toBeNull();
  });

  it('keeps the picker and reply available when sticker delivery fails', () => {
    chat.selectGroup(group); chat.emojiPickerOpen = true; chat.replyTo = {id: 5} as any;
    service.sendSticker.and.returnValue(throwError(() => new Error('offline')));
    chat.sendSticker(CHAT_STICKERS[0]);
    expect(chat.stickerBusy).toBeFalse(); expect(chat.emojiPickerOpen).toBeTrue(); expect(chat.replyTo?.id).toBe(5);
  });

  it('does not insert a delayed sticker into a different conversation or send twice', () => {
    chat.selectGroup(group);
    const response = new Subject<any>(); service.sendSticker.and.returnValue(response);
    chat.sendSticker(CHAT_STICKERS[0]); chat.sendSticker(CHAT_STICKERS[1]);
    chat.selectGroup(offline); response.next({id:20, messageType:'STICKER', sentAt:'now'}); response.complete();
    expect(service.sendSticker).toHaveBeenCalledTimes(1); expect(chat.messages).toEqual([]);
  });

  it('blocks stickers for read-only announcement users and unknown sticker ids', () => {
    chat.selectedGroup = {...group, type:'ANNOUNCEMENT'}; chat.sendSticker(CHAT_STICKERS[0]);
    chat.selectedGroup = group; chat.sendSticker({id:'invalid', label:'invalid', src:'invalid'});
    expect(service.sendSticker).not.toHaveBeenCalled();
  });

  it('does not overflow the message limit with an emoji', () => {
    chat.messageInput = 'x'.repeat(3999); chat.insertEmoji('😂'); expect(chat.messageInput.length).toBe(3999);
  });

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

  it('lets current announcement admins moderate messages but never delete the channel', () => {
    users.next({ username: 'Demo', role: 'ADMIN' });
    chat.selectedGroup = { ...group, type: 'ANNOUNCEMENT', currentUserRole: 'ADMIN' };
    expect(chat.canManageChat()).toBeTrue();
    expect(chat.canDeleteMessage({ senderUsername: "Other" } as any)).toBeTrue();
    expect(chat.canDeleteChat()).toBeFalse();
    users.next({ username: 'Demo', role: 'NAS_USER' });
    expect(chat.canManageChat()).toBeFalse();
    expect(chat.canDeleteMessage({ senderUsername: "Other" } as any)).toBeFalse();
  });

  it('deletes only the confirmed announcement and keeps replies without the removed quote', () => {
    users.next({ username: 'Demo', role: 'ADMIN' });
    chat.selectedGroup = { ...group, type: 'ANNOUNCEMENT', currentUserRole: 'ADMIN' };
    const original = { id: 8, content: 'Notice', senderUsername: 'Other' } as any;
    chat.messages = [original, { id: 9, replyToId: 8, replyToContent: 'Notice' } as any];
    service.deleteMessage.and.returnValue(of(undefined));
    chat.confirmDeleteMessage(original); chat.executeMessageDelete();
    expect(service.deleteMessage).toHaveBeenCalledOnceWith(group.id, 8);
    expect(chat.messages.map(m => m.id)).toEqual([9]);
    expect(chat.messages[0].replyToId).toBeUndefined();
    expect(chat.messageToDelete).toBeNull();
  });

  it('does not send a delete request if administrator access is revoked after confirmation', () => {
    users.next({ username: 'Demo', role: 'ADMIN' });
    chat.selectedGroup = { ...group, type: 'ANNOUNCEMENT', currentUserRole: 'ADMIN' };
    chat.confirmDeleteMessage({ id: 8 } as any);
    users.next({ username: 'Demo', role: 'NAS_USER' });
    chat.executeMessageDelete();
    expect(service.deleteMessage).not.toHaveBeenCalled();
    chat.cancelChatAction();
    expect(chat.messageToDelete).toBeNull();
  });

  it('updates a full message page after a middle message disappears even if the latest id is unchanged', () => {
    chat.selectGroup(online);
    const message = (id: number) => ({ id, content: 'Notice', senderUsername: 'Other' } as any);
    chat.messages = [message(2), message(3), message(4)];
    const callback = service.startPolling.calls.mostRecent().args[1];
    callback([message(1), message(3), message(4)]);
    expect(chat.messages.map(m => m.id)).toEqual([1, 3, 4]);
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

  it('keeps clear confirmation open while pending and removes stale search and reply state on success', () => {
    const pending = new Subject<void>();
    service.clearMessages.and.returnValue(pending);
    chat.selectGroup(online);
    chat.messages = [{ id: 8, content: 'Old message' } as any];
    chat.searchResults = [...chat.messages];
    chat.replyTo = chat.messages[0];
    chat.confirmClear(); chat.executeClear(); chat.executeClear();
    expect(service.clearMessages).toHaveBeenCalledOnceWith(online.id);
    expect(chat.showClearConfirm).toBeTrue();
    expect(chat.chatActionBusy).toBeTrue();
    chat.cancelChatAction();
    expect(chat.showClearConfirm).toBeTrue();
    pending.next(); pending.complete();
    expect(chat.showClearConfirm).toBeFalse();
    expect(chat.chatActionBusy).toBeFalse();
    expect(chat.displayMessages).toEqual([]);
    expect(chat.replyTo).toBeNull();
  });

  it('keeps existing messages and an actionable confirmation after a failed clear', () => {
    service.clearMessages.and.returnValue(throwError(() => new Error('Offline')));
    chat.selectGroup(online);
    chat.messages = [{ id: 8 } as any];
    chat.confirmClear(); chat.executeClear();
    expect(chat.showClearConfirm).toBeTrue();
    expect(chat.chatActionBusy).toBeFalse();
    expect(chat.chatActionError).toBe('CHAT.CLEAR_ERROR');
    expect(chat.messages.length).toBe(1);
    chat.cancelChatAction();
    expect(chat.showClearConfirm).toBeFalse();
    expect(chat.chatActionError).toBe('');
  });

  it('requires confirmation and permission before any destructive request', () => {
    chat.selectGroup(online);
    chat.executeClear(); chat.executeDelete();
    chat.selectedGroup = { ...group, currentUserRole: 'MEMBER' };
    chat.confirmClear(); chat.confirmDelete();
    chat.executeClear(); chat.executeDelete();
    expect(service.clearMessages).not.toHaveBeenCalled();
    expect(service.deleteGroup).not.toHaveBeenCalled();
  });

  it('does not erase another conversation when an earlier clear completes late', () => {
    const pending = new Subject<void>();
    service.clearMessages.and.returnValue(pending);
    chat.selectGroup(online); chat.confirmClear(); chat.executeClear();
    chat.selectGroup(offline);
    chat.messages = [{ id: 42, content: 'Other conversation' } as any];
    pending.next(); pending.complete();
    expect(chat.selectedGroup?.id).toBe(offline.id);
    expect(chat.messages[0].id).toBe(42);
  });

  it('keeps delete confirmation on failure and does not stop another XP window polling', () => {
    chat.embedded = true;
    chat.desktopConversation = online;
    chat.selectedGroup = online;
    service.deleteGroup.and.returnValue(throwError(() => new Error('Offline')));
    chat.confirmDelete(); chat.executeDelete();
    expect(chat.showDeleteConfirm).toBeTrue();
    expect(chat.chatActionError).toBe('CHAT.DELETE_ERROR');
    expect(chat.selectedGroup?.id).toBe(online.id);
    service.deleteGroup.and.returnValue(of(undefined));
    chat.executeDelete();
    expect(chat.selectedGroup).toBeNull();
    expect(chat.showDeleteConfirm).toBeFalse();
    expect(service.stopPolling).not.toHaveBeenCalled();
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
  it('removes deleted messages from an active XP search on the next poll', fakeAsync(() => {
    const chat = open(1); tick(0);
    chat.searchMode = true; chat.searchQuery = 'Chat'; chat.runSearch();
    expect(chat.displayMessages.length).toBe(1);
    service.getMessages.and.returnValue(of([])); tick(5000);
    expect(chat.displayMessages).toEqual([]);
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
