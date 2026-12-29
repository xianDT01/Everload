import { of } from 'rxjs';
import { ChatGroupDto, ChatService, NewMessageAlert } from './chat.service';

describe('Chat notifications by sender', () => {
  let service: ChatService;
  let http: any;
  let alerts: NewMessageAlert[];
  let unread: number;
  const id = 52001;
  function group(sender: string, time: string, content = 'Hello'): ChatGroupDto {
    return { id, name: 'Test', type: 'PRIVATE', memberCount: 2, createdAt: '', lastMessage: sender + ': ' + content, lastMessageTime: time };
  }
  function refresh(value: ChatGroupDto): void { http.get.and.returnValue(of([value])); service.refreshGroups(); }
  beforeEach(() => {
    localStorage.removeItem(`chat_seen_${id}`);
    localStorage.removeItem(`chat_muted_${id}`);
    http = jasmine.createSpyObj('HttpClient', ['get']);
    service = new ChatService(http, { backendUrl: '' } as any, { getCurrentUser: () => ({ username: 'CurrentUser' }) } as any);
    alerts = []; unread = 0;
    service.newMessageAlert$.subscribe(alert => alerts.push(alert));
    service.unreadCount$.subscribe(value => unread = value);
    refresh(group('OtherUser', '2026-12-03T10:00:00'));
  });
  afterEach(() => {
    service.ngOnDestroy();
    localStorage.removeItem(`chat_seen_${id}`);
    localStorage.removeItem(`chat_muted_${id}`);
  });
  it('does not notify or add unread badges for a message sent by the current account', () => {
    const own = group('CurrentUser', '2026-12-03T10:00:01');
    refresh(own);
    expect(alerts).toEqual([]);
    expect(unread).toBe(0);
    expect(service.isGroupUnread(own)).toBeFalse();
  });
  it('counts the unread messages that the server gives', () => {
    const waiting = { ...group('OtherUser', '2026-12-03T10:00:02'), unreadCount: 3 };
    refresh(waiting);
    expect([unread, service.isGroupUnread(waiting), service.isGroupUnread({ ...waiting, unreadCount: 0 })] as any[]).toEqual([3, true, false]);
  });
  it('asks for the older messages, corrections, reactions and songs', () => {
    for (const name of ['put', 'post']) http[name] = jasmine.createSpy(name).and.returnValue(of({}));
    http.get.calls.reset();
    service.getOlderMessages(4, 90); service.editMessage(4, 9, 'x'); service.react(4, 9, '🔥');
    expect(http.get).toHaveBeenCalledOnceWith('/api/chat/groups/4/messages', { params: { before: 90 } });
    expect(http.put).toHaveBeenCalledOnceWith('/api/chat/groups/4/messages/9', { content: 'x' });
    expect(http.post).toHaveBeenCalledOnceWith('/api/chat/groups/4/messages/9/reactions', { emoji: '🔥' });
    service.sendSong(4, { path: 'a.mp3', title: 'A', artist: 'B', duration: 60.6, source: 'nas', nasPathId: 2 } as any);
    expect(http.post.calls.mostRecent().args[1]).toEqual(jasmine.objectContaining({ messageType: 'SONG', content: 'a.mp3', videoId: '2', durationSeconds: 61 }));
  });
  it('does not notify the sender of their own buzz', () => {
    refresh(group('CurrentUser', '2026-12-03T10:00:01', 'Zumbido'));
    expect(alerts).toEqual([]);
  });
  it('continues notifying messages and buzzes from another account after an own message', () => {
    refresh(group('CurrentUser', '2026-12-03T10:00:01'));
    refresh(group('OtherUser', '2026-12-03T10:00:02'));
    refresh(group('OtherUser', '2026-12-03T10:00:03', 'Zumbido'));
    expect(alerts.map(alert => alert.content)).toEqual(['Hello', 'Zumbido']);
    expect(unread).toBe(1);
  });
  it('does not mistake the account name inside the message for its sender', () => {
    refresh(group('OtherUser', '2026-12-03T10:00:01', 'CurrentUser: Hello'));
    expect(alerts[0].senderName).toBe('OtherUser');
  });
  it('still respects mute preferences and active classic conversations', () => {
    service.muteGroup(id, 'forever');
    refresh(group('OtherUser', '2026-12-03T10:00:01'));
    expect(alerts).toEqual([]);
    service.unmuteGroup(id);
    service.currentPollGroupId = id;
    refresh(group('OtherUser', '2026-12-03T10:00:02'));
    expect(alerts).toEqual([]);
    expect(unread).toBe(0);
  });
});
