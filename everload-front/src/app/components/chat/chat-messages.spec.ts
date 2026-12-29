import { SimpleChange } from '@angular/core';
import { fakeAsync, tick } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ChatGroupDto, ChatMessageDto } from '../../services/chat.service';
import { ChatComponent } from './chat.component';
import { GroupInfoModalComponent } from './group-info-modal/group-info-modal.component';

const friends = { id: 3, name: 'Amigos', type: 'GROUP', memberCount: 4, createdByUsername: 'Demo' } as ChatGroupDto;
const lucia = { id: 2, name: 'x', type: 'PRIVATE', privatePartnerUsername: 'Lucia', privatePartnerAvatarUrl: '/l.png' } as ChatGroupDto;
const message = (id: number, extra: Partial<ChatMessageDto> = {}) =>
  ({ id, groupId: 3, senderUsername: 'Lucia', content: 'Hola', messageType: 'TEXT', sentAt: '2026-01-01T10:00:00', edited: false, ...extra } as ChatMessageDto);

describe('Chat messages', () => {
  let chat: ChatComponent;
  let service: any;
  let toast: jasmine.Spy;
  let navigate: jasmine.Spy;
  let groups: BehaviorSubject<ChatGroupDto[]>;

  beforeEach(() => {
    localStorage.removeItem('chat_theme');
    groups = new BehaviorSubject([friends, lucia].map(group => ({ ...group })));
    toast = jasmine.createSpy('toast');
    navigate = jasmine.createSpy('navigate');
    const names = ['refreshGroups', 'startGroupsPolling', 'stopGroupsPolling', 'stopPolling', 'startPolling', 'markGroupRead', 'muteGroup', 'unmuteGroup'];
    service = { groups$: groups };
    names.forEach(name => service[name] = jasmine.createSpy(name));
    const answers: Record<string, unknown> = { markRead: {}, getMessages: [], getReadStatus: {}, getMembers: [], getGroups: [], getActiveUsers: [],
      sendMessage: message(50, { senderUsername: 'Demo' }), sendYoutubeShare: message(51), startPrivateChat: lucia, isGroupMuted: null, getMuteLabel: null };
    Object.entries(answers).forEach(([name, value]) => service[name] = jasmine.createSpy(name).and.returnValue(of(value)));
    service.isGroupMuted.and.returnValue(true);
    service.getMuteLabel.and.returnValue('8h');
    chat = new ChatComponent(service, { showToast: toast } as any,
      { currentUser$: of({ username: 'Demo', role: 'NAS_USER' }), BASE: 'http://host' } as any, { navigate } as any,
      { queryParamMap: of(convertToParamMap({})) } as any,
      { instant: (key: string, params?: object) => params ? `${key} ${Object.values(params).join(' ')}` : key, currentLang: 'es' } as any, {} as any, {} as any);
    chat.ngOnInit();
  });

  afterEach(() => { chat.ngOnDestroy(); localStorage.removeItem('chat_theme'); localStorage.removeItem('chat_drafts_Demo'); });

  /** A real text box with the caret at the end, as the template gives it. */
  const textarea = (value: string) => {
    const box = document.createElement('textarea');
    box.value = chat.messageInput = value;
    box.setSelectionRange(value.length, value.length);
    chat.messageTextarea = { nativeElement: box };
    return box;
  };

  it('sends a message with its reply and moves the conversation to the top', () => {
    chat.selectGroup(groups.value[1]);
    const sent = spyOn(chat.messageSent, 'emit');
    chat.messageInput = '  Hola  '; chat.replyTo = message(9);
    chat.sendMessage();
    expect(service.sendMessage).toHaveBeenCalledOnceWith(2, 'Hola', 9);
    expect(chat.messages.map(item => item.id)).toEqual([50]);
    expect(chat.groups.map(group => group.id)).toEqual([2, 3]);
    expect(chat.groups[0].lastMessage).toBe('Demo: Hola');
    expect(chat.replyTo).toBeNull();
    expect(sent).toHaveBeenCalled();
    chat.messageInput = '   '; chat.sendMessage();
    expect(service.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('does not show a slow message in the conversation opened meanwhile', () => {
    const answer = new Subject<ChatMessageDto>();
    service.sendMessage.and.returnValue(answer);
    service.sendYoutubeShare.and.returnValue(answer);
    chat.selectGroup(groups.value[0]);
    chat.messageInput = 'Hola'; chat.sendMessage();
    chat.shareYoutubeCardToCurrentGroup(message(1, { videoId: 'v' }));
    chat.selectGroup(groups.value[1]);
    answer.next(message(50));
    expect(chat.messages).toEqual([]);
    expect(groups.value[0].lastMessage).toBe('Demo: Hola');
  });

  it('gives the text back when it could not be sent', () => {
    chat.selectGroup(groups.value[0]);
    service.sendMessage.and.returnValue(throwError(() => 0));
    chat.messageInput = 'Hola'; chat.sendMessage();
    expect(chat.messageInput).toBe('Hola');
    expect(toast).toHaveBeenCalledOnceWith('error', 'CHAT.ERROR', 'CHAT.ERROR_SEND_MESSAGE');
  });

  it('completes the name of a member after an at sign', fakeAsync(() => {
    service.getMembers.and.returnValue(of([{ username: 'Demo' }, { username: 'Lucia' }, { username: 'Luis' }]));
    chat.selectGroup(groups.value[0]);
    chat.onInput({ target: textarea('Hola @lu') } as any);
    expect(chat.mentionSuggestions.map(member => member.username)).toEqual(['Lucia', 'Luis']);
    const press = (key: string, shiftKey = false) => chat.onKeyDown({ key, shiftKey, preventDefault: () => {} } as any);
    press('Enter');
    tick();
    expect(chat.messageInput).toBe('Hola @Lucia ');
    expect(service.sendMessage).not.toHaveBeenCalled();
    chat.onInput({ target: textarea('@l') } as any);
    press('Escape');
    expect(chat.showMentionDropdown).toBeFalse();
    chat.onInput({ target: textarea('@l') } as any);
    chat.onTextareaBlur(); tick(150);
    expect(chat.showMentionDropdown).toBeFalse();
    chat.onInput({ target: textarea('plain') } as any);
    expect(chat.mentionSuggestions).toEqual([]);
    press('Enter', true);
    expect(service.sendMessage).not.toHaveBeenCalled();
    press('Enter');
    expect(service.sendMessage).toHaveBeenCalledTimes(1);
  }));

  it('offers the other person of a private chat as a mention', () => {
    chat.selectGroup(groups.value[1]);
    chat.onInput({ target: textarea('@') } as any);
    expect(chat.mentionSuggestions.map(member => member.username)).toEqual(['Lucia']);
  });

  it('puts the emoji where the caret is', fakeAsync(() => {
    const box = textarea('ab');
    box.setSelectionRange(1, 1);
    chat.insertEmoji('🙂'); tick();
    expect(chat.messageInput).toBe('a🙂b');
    chat.messageTextarea = undefined as any;
    chat.insertEmoji('!');
    expect(chat.messageInput).toBe('a🙂b!');
  }));

  it('closes the open panels when clicking outside them', () => {
    const inside = document.createElement('i');
    const ref = () => { const nativeElement = document.createElement('div'); return { nativeElement }; };
    chat.emojiPickerRef = ref(); chat.emojiBtnRef = ref(); chat.chatOptionsPanelRef = ref(); chat.chatOptionsBtnRef = ref();
    chat.emojiPickerRef.nativeElement.append(inside);
    chat.toggleEmojiPicker(); chat.toggleChatOptions();
    chat.onDocumentClick({ target: inside } as any);
    expect([chat.emojiPickerOpen, chat.showChatOptions]).toEqual([true, false]);
    chat.onDocumentClick({ target: document.body } as any);
    expect(chat.emojiPickerOpen).toBeFalse();
  });

  it('opens only one of the menus at a time', () => {
    chat.toggleMutePicker(); chat.toggleChatOptions();
    expect([chat.showMutePicker, chat.showChatOptions]).toEqual([false, true]);
    chat.toggleMutePicker();
    expect([chat.showMutePicker, chat.showChatOptions]).toEqual([true, false]);
  });

  it('keeps what was being written in each conversation', () => {
    chat.selectGroup(groups.value[0]); chat.messageInput = 'a medias';
    chat.selectGroup(groups.value[1]);
    expect(chat.messageInput).toBe('');
    expect(Object.values(JSON.parse(localStorage.getItem('chat_drafts_Demo')!))).toEqual(['a medias']);
    chat.selectGroup(groups.value[0]);
    expect(chat.messageInput).toBe('a medias');
  });

  it('brings the older messages when going up, only once', () => {
    const page = Array.from({ length: 100 }, (_, i) => message(101 + i));
    service.getOlderMessages = jasmine.createSpy('older').and.returnValue(of([message(1), message(2)]));
    chat.selectGroup(groups.value[0]);
    service.startPolling.calls.mostRecent().args[1](page);
    const top = { target: { scrollTop: 0, scrollHeight: 900, clientHeight: 300 } } as any;
    chat.onMessagesScroll(top); chat.onMessagesScroll(top);
    expect(service.getOlderMessages).toHaveBeenCalledOnceWith(3, 101);
    expect([chat.messages.length, chat.messages[0].id]).toEqual([102, 1]);
    service.startPolling.calls.mostRecent().args[1]([...page.slice(1), message(201)]);
    expect([chat.messages.length, chat.newBelow]).toEqual([103, 1]);
  });

  it('mutes the open conversation', () => {
    chat.muteGroup('forever'); chat.unmuteGroup();
    expect(service.muteGroup).not.toHaveBeenCalled();
    chat.selectGroup(groups.value[0]);
    chat.muteGroup(1000); chat.unmuteGroup();
    expect(service.muteGroup).toHaveBeenCalledOnceWith(3, 1000);
    expect(service.unmuteGroup).toHaveBeenCalledOnceWith(3);
    expect([chat.isGroupMuted(friends), chat.getMuteLabel(friends)]).toEqual([true, '8h']);
  });

  it('searches the messages and shows all of them again', () => {
    chat.selectGroup(groups.value[0]);
    chat.messages = [message(1, { content: 'Uno' }), message(2, { content: 'dos', videoTitle: 'Unión' }), message(3, { content: 'tres' })];
    chat.toggleSearch(); chat.searchQuery = 'un'; chat.runSearch();
    expect(chat.displayMessages.map(item => item.id)).toEqual([1, 2]);
    chat.toggleSearch();
    expect(chat.displayMessages.length).toBe(3);
  });

  it('groups messages by sender and separates the days', () => {
    const today = new Date(), yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    chat.messages = [message(1, { sentAt: yesterday.toISOString() }), message(2, { sentAt: today.toISOString() }), message(3, { senderUsername: 'Demo', sentAt: today.toISOString() })];
    expect([0, 1, 2].map(i => chat.isFirstInGroup(i))).toEqual([true, false, true]);
    expect([0, 1, 2].map(i => chat.isLastInGroup(i))).toEqual([false, true, true]);
    expect([0, 1, 2].map(i => chat.shouldShowDateSeparator(i))).toEqual([true, true, false]);
    expect(chat.getDateLabel(today.toISOString())).toBe('CHAT.TODAY');
    expect(chat.getDateLabel(yesterday.toISOString())).toBe('CHAT.YESTERDAY');
    expect(chat.getDateLabel('2020-03-05T10:00:00')).toContain('2020');
  });

  it('marks own private messages as read when the other person has seen them', () => {
    const own = message(1, { senderUsername: 'Demo' });
    chat.selectGroup(groups.value[0]);
    expect(chat.getTickStatus(own)).toBeNull();
    chat.selectGroup(groups.value[1]);
    expect(chat.getTickStatus(message(2))).toBeNull();
    expect(chat.getTickStatus(own)).toBe('sent');
    chat.readStatus = { Lucia: '2026-01-01T11:00:00' };
    expect(chat.getTickStatus(own)).toBe('read');
  });

  it('describes presence and dates', () => {
    const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
    expect(chat.getPresenceSubtitle({ ...lucia, partnerOnline: true })).toBe('CHAT.ONLINE');
    expect(chat.getPresenceSubtitle({ ...lucia, partnerLastSeen: ago(130) })).toBe('CHAT.LAST_SEEN CHAT.MINUTES_AGO 2');
    expect(chat.getPresenceSubtitle(lucia)).toBe('CHAT.OFFLINE');
    expect(chat.getPresenceSubtitle({ ...friends, onlineCount: 2 })).toBe('CHAT.MEMBERS_ONLINE 4 2');
    expect(chat.getPresenceSubtitle(friends)).toBe('CHAT.MEMBER_COUNT 4');
    expect([chat.formatLastSeen(), chat.formatLastSeen(ago(1)), chat.formatLastSeen(ago(7300))]).toEqual(['', 'CHAT.JUST_NOW', 'CHAT.HOURS_AGO 2']);
    expect(chat.formatLastSeen('2020-03-05T10:00:00')).toContain('05');
    expect([chat.formatTime(), chat.formatMessageTime()]).toEqual(['', '']);
    expect(chat.formatTime(ago(1))).toMatch(/\d\d:\d\d/);
    expect(chat.formatTime('2020-03-05T10:00:00')).toContain('05');
    expect(chat.formatMessageTime('2020-03-05T10:07:00')).toBe('10:07');
  });

  it('chooses the name and picture of each conversation', () => {
    expect([chat.getGroupDisplayName(lucia), chat.getGroupDisplayName(friends)]).toEqual(['Lucia', 'Amigos']);
    expect(chat.getGroupAvatarUrl(lucia)).toBe('http://host/l.png');
    expect(chat.getGroupAvatarUrl({ ...friends, imageFilename: 'g.png' })).toBe('http://host/api/user/avatar/img/g.png');
    expect(chat.getGroupAvatarUrl(friends)).toBeNull();
    expect(chat.resolveAvatarUrl('http://x/a.png')).toBe('http://x/a.png');
    expect(new Set(['PRIVATE', 'GROUP', 'ANNOUNCEMENT'].map(type => chat.getGroupIcon({ type } as any))).size).toBe(3);
    expect([chat.getInitials('ana'), chat.isAnnouncementGroup(friends), chat.canSendMessage()]).toEqual(['A', false, false]);
    expect([chat.trackByMessageId(0, message(4)), chat.trackByGroupId(0, friends)]).toEqual([4, 3]);
  });

  it('previews what is being answered', () => {
    expect(chat.replyPreview(message(1, { messageType: 'BUZZ' }))).toBe('Zumbido');
    expect(chat.replyPreview(message(1, { messageType: 'YOUTUBE_SHARE', videoTitle: 'V' }))).toContain('V');
    expect(chat.replyPreview(message(1, { messageType: 'STICKER', content: 'temazo' }))).toContain('CHAT.STICKER');
    expect(chat.replyPreview(message(1, { content: 'x'.repeat(90) })).length).toBe(81);
    chat.setReply(message(1)); expect(chat.replyTo?.id).toBe(1);
    chat.cancelReply(); expect(chat.replyTo).toBeNull();
  });

  it('copies the text, or the address of a shared video', async () => {
    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    chat.copyMessage(message(1));
    chat.copyMessage(message(2, { messageType: 'YOUTUBE_SHARE', videoId: 'v', videoTitle: 'V' }));
    await Promise.resolve();
    expect(write.calls.allArgs().map(args => args[0])).toEqual(['Hola', 'V — https://www.youtube.com/watch?v=v']);
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('opens and shares videos', () => {
    const open = spyOn(window, 'open');
    const shared = message(1, { messageType: 'YOUTUBE_SHARE', videoId: 'v' });
    expect([chat.isYoutubeShare(shared), chat.isBuzz(shared)]).toEqual([true, false]);
    chat.openInYoutube('v');
    expect(open).toHaveBeenCalledOnceWith('https://www.youtube.com/watch?v=v', '_blank');
    chat.downloadFromChat('v', 'music');
    expect(navigate).toHaveBeenCalledOnceWith(['/youtube-downloads'], { queryParams: { v: 'v', type: 'music' } });
    chat.selectGroup(groups.value[0]);
    chat.shareYoutubeCardToCurrentGroup(message(1));
    chat.shareYoutubeCardToCurrentGroup(shared);
    expect(service.sendYoutubeShare).toHaveBeenCalledOnceWith(3, { videoId: 'v', videoTitle: 'v', thumbnailUrl: 'https://img.youtube.com/vi/v/hqdefault.jpg', channelTitle: '' });
    expect(chat.messages.length).toBe(1);
    chat.goHome();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });

  it('starts private chats and groups', fakeAsync(() => {
    service.getActiveUsers.and.returnValue(of([{ username: 'Lucia' }, { username: 'Ana' }]));
    chat.openPrivateChatModal();
    expect(chat.filteredActiveUsers.length).toBe(2);
    chat.userSearch = 'an';
    expect(chat.filteredActiveUsers.map(user => user.username)).toEqual(['Ana']);
    chat.startPrivateChat('Lucia'); tick(300);
    expect([chat.showPrivateChatModal, chat.selectedGroup?.id]).toEqual([false, 2]);
    chat.openCreateGroup(); chat.onGroupCreated(friends); tick(300);
    expect([chat.showCreateGroupModal, chat.selectedGroup?.id]).toEqual([false, 3]);
    service.getActiveUsers.and.returnValue(throwError(() => 0)); chat.openPrivateChatModal();
    service.startPrivateChat.and.returnValue(throwError(() => 0)); chat.startPrivateChat('Lucia');
    expect(toast.calls.allArgs().map(args => args[2])).toEqual(['CHAT.ERROR_LOAD_USERS', 'CHAT.ERROR_START_CHAT']);
  }));

  it('keeps the conversation up to date after changing the group, and closes it after leaving', () => {
    chat.selectGroup(groups.value[1]); chat.openGroupInfo();
    expect(chat.showGroupInfoModal).toBeFalse();
    chat.selectGroup(groups.value[0]); chat.openGroupInfo();
    expect(chat.showGroupInfoModal).toBeTrue();
    service.getGroups.and.returnValue(of([{ ...friends, name: 'Nuevo' }])); chat.onGroupInfoUpdated();
    expect(chat.selectedGroup?.name).toBe('Nuevo');
    service.getGroups.and.returnValue(of([])); chat.onGroupInfoUpdated();
    expect([chat.selectedGroup, chat.sidebarVisible, chat.showGroupInfoModal]).toEqual([null, true, false]);
  });

  it('corrects a message of one\'s own, and gives the text back if that fails', fakeAsync(() => {
    chat.selectGroup(groups.value[0]);
    const own = message(7, { senderUsername: 'Demo', content: 'Ola' });
    chat.messages = [message(6), own];
    chat.startEdit(message(6));
    expect(chat.editing).toBeNull();
    chat.startEdit(own); tick();
    expect(chat.messageInput).toBe('Ola');
    service.editMessage = jasmine.createSpy('edit').and.returnValue(throwError(() => 0));
    chat.messageInput = 'Hola a todos'; chat.sendMessage(); tick();
    expect([chat.editing?.id, chat.messageInput]).toEqual([7, 'Hola a todos']);
    service.editMessage.and.returnValue(of({ ...own, content: 'Hola a todos', edited: true }));
    chat.sendMessage();
    expect(service.editMessage).toHaveBeenCalledWith(3, 7, 'Hola a todos');
    expect([chat.messages[1].content, chat.editing, chat.messageInput] as any[]).toEqual(['Hola a todos', null, '']);
    expect(service.sendMessage).not.toHaveBeenCalled();
  }));

  it('reacts to a message', () => {
    chat.selectGroup(groups.value[0]);
    chat.messages = [message(6)];
    service.react = jasmine.createSpy('react').and.returnValue(of(message(6, { reactions: [{ emoji: '🔥', users: ['Demo'], mine: true }] })));
    chat.react(chat.messages[0], '🔥');
    expect(service.react).toHaveBeenCalledOnceWith(3, 6, '🔥');
    expect(chat.messages[0].reactions?.[0].users).toEqual(['Demo']);
    service.react.and.returnValue(throwError(() => 0));
    chat.react(chat.messages[0], '🔥');
    expect(toast).toHaveBeenCalledOnceWith('error', 'CHAT.ERROR', 'CHAT.REACT_ERROR');
  });

  it('sends the song that is playing, not the files of this device', () => {
    chat.selectGroup(groups.value[0]);
    chat.sendSong();
    expect(toast).toHaveBeenCalledOnceWith('info', 'CHAT.SEND_SONG', 'CHAT.SONG_NONE');
    chat.musicService = { mainPlayer: { state: { currentTrack: { name: 'a.mp3', path: 'a.mp3', title: 'A', artist: 'B' }, pathId: 2, duration: 61 } } } as any;
    service.sendSong = jasmine.createSpy('song').and.returnValue(of(message(60, { senderUsername: 'Demo', messageType: 'SONG' })));
    chat.sendSong();
    const [group, song] = service.sendSong.calls.mostRecent().args;
    expect([group, song.path, song.nasPathId, song.duration]).toEqual([3, 'a.mp3', 2, 61]);
    expect(chat.messages.map(item => item.id)).toEqual([60]);
  });

  it('stays where the person is reading, and goes down when they are at the end', () => {
    const el = { scrollTop: 0, scrollHeight: 900, clientHeight: 300 };
    chat.messagesContainer = { nativeElement: el };
    chat.selectGroup(groups.value[0]); chat.ngAfterViewChecked();
    expect(el.scrollTop).toBe(900);
    el.scrollTop = 0; chat.onMessagesScroll({ target: el } as any);
    const poll = service.startPolling.calls.mostRecent().args[1];
    const buzz = spyOn(chat.buzzReceived, 'emit');
    service.markRead.calls.reset();
    poll([message(1, { messageType: 'BUZZ' })]); chat.ngAfterViewChecked();
    expect([el.scrollTop, service.markRead.calls.count(), buzz.calls.count()]).toEqual([0, 0, 1]);
    el.scrollTop = 600; chat.onMessagesScroll({ target: el } as any);
    poll([message(1), message(2)]); chat.ngAfterViewChecked();
    expect([el.scrollTop, service.markRead.calls.count()]).toEqual([900, 2]);
    chat.backToSidebar();
    expect(chat.sidebarVisible).toBeTrue();
  });

  it('follows the conversation that its desktop window shows', () => {
    chat.desktopConversation = groups.value[0]; chat.conversationActive = false;
    const change = { desktopConversation: new SimpleChange(null, friends, false) };
    chat.ngOnChanges(change);
    expect(chat.selectedGroup?.id).toBe(3);
    chat.desktopConversation = { ...friends, name: 'Otro' }; chat.ngOnChanges(change);
    expect(chat.selectedGroup?.name).toBe('Otro');
    expect(service.startPolling).not.toHaveBeenCalled();
  });
});

describe('Group information', () => {
  let modal: GroupInfoModalComponent;
  let service: any;
  let toast: jasmine.Spy;
  let updated: jasmine.Spy;
  let ask: jasmine.Spy;
  const members = [{ username: 'zoe', role: 'MEMBER' }, { username: 'ana', role: 'MEMBER' }, { username: 'eva', role: 'ADMIN' }, { username: 'Demo', role: 'ADMIN' }] as any[];

  beforeEach(() => {
    toast = jasmine.createSpy('toast');
    ask = spyOn(window, 'confirm').and.returnValue(true);
    service = { getMembers: jasmine.createSpy('getMembers').and.returnValue(of(members)) };
    ['updateGroupInfo', 'updateGroupAvatar', 'updateMemberRole', 'kickMember', 'addMember', 'leaveGroup'].forEach(name =>
      service[name] = jasmine.createSpy(name).and.returnValue(of({ imageFilename: 'n.png' })));
    modal = new GroupInfoModalComponent(service, { getCurrentUser: () => ({ username: 'Demo' }), BASE: 'http://host' } as any, { showToast: toast } as any);
    modal.group = { ...friends };
    updated = spyOn(modal.groupUpdated, 'emit');
    modal.ngOnInit();
  });

  it('lists the creator first, then the administrators', () => {
    expect(modal.members.map(member => member.username)).toEqual(['Demo', 'eva', 'ana', 'zoe']);
    expect([modal.isCreator, modal.isAdmin]).toEqual([true, true]);
    modal.ngOnChanges({ group: new SimpleChange(friends, { ...friends }, false) });
    expect(service.getMembers).toHaveBeenCalledTimes(1);
    modal.ngOnChanges({ group: new SimpleChange(friends, lucia, false) });
    expect(service.getMembers).toHaveBeenCalledTimes(2);
  });

  it('lets an administrator remove members, but not other administrators', () => {
    modal.group = { ...friends, createdByUsername: 'ana' };
    expect(modal.members.filter(member => modal.canManageUser(member)).map(member => member.username)).toEqual(['zoe']);
    modal.setRole('zoe', 'ADMIN');
    expect(service.updateMemberRole).not.toHaveBeenCalled();
    modal.group = { ...friends, type: 'ANNOUNCEMENT' };
    expect(modal.canManageUser(members[0])).toBeFalse();
  });

  it('edits the name, the picture and the members', () => {
    modal.enableEditInfo();
    modal.editName = ' Nuevo '; modal.saveInfo();
    expect(service.updateGroupInfo).toHaveBeenCalledOnceWith(3, 'Nuevo', '');
    const input = { files: [new File(['x'], 'g.png')], value: 'g.png' };
    modal.onImageSelected({ target: input } as any);
    expect([input.value, modal.getAvatarUrl()]).toEqual(['', 'http://host/api/user/avatar/img/n.png']);
    modal.setRole('ana', 'ADMIN'); modal.setRole('ana', 'MEMBER');
    modal.kickUser('zoe');
    modal.openAddMember(); modal.confirmAddMember();
    modal.newMemberUsername = ' leo '; modal.confirmAddMember();
    expect(service.addMember).toHaveBeenCalledOnceWith(3, 'leo');
    expect(modal.addMemberMode).toBeFalse();
    expect(updated).toHaveBeenCalledTimes(6);
    expect(toast.calls.allArgs().every(args => args[0] === 'success')).toBeTrue();
  });

  it('tells why an action failed', () => {
    const failed = (body: object) => throwError(() => ({ error: body }));
    service.updateGroupInfo.and.returnValue(failed({ message: 'A' }));
    service.updateGroupAvatar.and.returnValue(failed({ error: 'B' }));
    for (const name of ['updateMemberRole', 'kickMember', 'addMember', 'leaveGroup', 'getMembers']) service[name].and.returnValue(failed({}));
    modal.editName = 'x'; modal.saveInfo();
    modal.onImageSelected({ target: { files: [new File([], 'x')] } } as any);
    modal.setRole('ana', 'ADMIN'); modal.kickUser('ana'); modal.newMemberUsername = 'x'; modal.confirmAddMember(); modal.leaveGroup(); modal.loadMembers();
    expect(toast.calls.allArgs().map(args => args[2])).toEqual(['A', 'B', 'Error al cambiar el rol', 'Error al expulsar al miembro',
      'No se pudo añadir al usuario', 'Error al salir del grupo', 'No se pudieron cargar los participantes']);
    expect([modal.actionLoading, modal.addMemberLoading, modal.loading]).toEqual([false, false, false]);
    expect(updated).not.toHaveBeenCalled();
  });

  it('asks before leaving and closes menus before the dialog', () => {
    const closed = spyOn(modal.closed, 'emit');
    ask.and.returnValue(false);
    modal.leaveGroup(); modal.kickUser('ana');
    expect(service.leaveGroup).not.toHaveBeenCalled();
    expect(service.kickMember).not.toHaveBeenCalled();
    const event = { stopPropagation: () => {} } as any;
    modal.toggleMenu(event, 'ana'); modal.onEscape();
    expect([modal.openMenuForUser, closed.calls.count()]).toEqual([null, 0]);
    modal.toggleMenu(event, 'ana'); modal.toggleMenu(event, 'ana'); modal.onModalClick();
    modal.onEscape();
    expect(closed).toHaveBeenCalledTimes(1);
    ask.and.returnValue(true); modal.leaveGroup();
    expect(closed).toHaveBeenCalledTimes(2);
    expect([modal.getInitials(), modal.getUserInitials('ana'), modal.getUserAvatar(members[0])]).toEqual(['AM', 'AN', '']);
  });
});
