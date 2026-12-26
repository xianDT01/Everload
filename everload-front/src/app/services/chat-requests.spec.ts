import { HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { Observable } from 'rxjs';
import { ChatService } from './chat.service';

describe('Chat requests', () => {
  let chat: ChatService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
    chat = new ChatService(TestBed.inject(HttpClient), { backendUrl: '' } as any, { getCurrentUser: () => ({ username: 'ana' }) } as any);
  });

  afterEach(() => { chat.ngOnDestroy(); http.verify(); localStorage.clear(); });

  const file = new File(['x'], 'g.png');
  const share = { videoId: 'v', videoTitle: 't', thumbnailUrl: 'u', channelTitle: 'c' };
  const calls: [string, () => Observable<unknown>, string, string, unknown?][] = [
    ['create a group', () => chat.createGroup({ name: 'n', type: 'GROUP', memberUsernames: [] }), 'POST', 'groups', { name: 'n', type: 'GROUP', memberUsernames: [] }],
    ['send', () => chat.sendMessage(1, 'hi'), 'POST', 'groups/1/messages', { content: 'hi' }],
    ['answer', () => chat.sendMessage(1, 'hi', 4), 'POST', 'groups/1/messages', { content: 'hi', replyToMessageId: 4 }],
    ['share a video', () => chat.sendYoutubeShare(1, share), 'POST', 'groups/1/messages', { content: '', messageType: 'YOUTUBE_SHARE', ...share }],
    ['buzz', () => chat.sendBuzz(1), 'POST', 'groups/1/messages', { content: 'Zumbido', messageType: 'BUZZ' }],
    ['send a sticker', () => chat.sendSticker(1, 's', 2), 'POST', 'groups/1/messages', { content: 's', messageType: 'STICKER', replyToMessageId: 2 }],
    ['save a sticker', () => chat.saveReceivedSticker(5), 'POST', 'stickers/from-message/5', {}],
    ['look at its pack', () => chat.getStickerPackOffer(5), 'GET', 'stickers/from-message/5/pack'],
    ['save its pack', () => chat.saveReceivedStickerPack(5), 'POST', 'stickers/from-message/5/pack', {}],
    ['members', () => chat.getMembers(1), 'GET', 'groups/1/members'],
    ['private chat', () => chat.startPrivateChat('eva'), 'POST', 'private/eva', {}],
    ['people', () => chat.getActiveUsers(), 'GET', 'users'],
    ['search', () => chat.searchMessages(1, 'a b'), 'GET', 'groups/1/messages/search?q=a%20b'],
    ['clear', () => chat.clearMessages(1), 'DELETE', 'groups/1/messages'],
    ['delete a message', () => chat.deleteMessage(1, 2), 'DELETE', 'groups/1/messages/2'],
    ['mark as read', () => chat.markRead(1), 'POST', 'groups/1/mark-read', {}],
    ['read status', () => chat.getReadStatus(1), 'GET', 'groups/1/read-status'],
    ['delete a group', () => chat.deleteGroup(1), 'DELETE', 'groups/1'],
    ['edit a group', () => chat.updateGroupInfo(1, 'n', 'd'), 'PUT', 'groups/1/info', { name: 'n', description: 'd' }],
    ['change a role', () => chat.updateMemberRole(1, 'eva', 'ADMIN'), 'PUT', 'groups/1/members/eva/role', { role: 'ADMIN' }],
    ['remove a member', () => chat.kickMember(1, 'eva'), 'DELETE', 'groups/1/members/eva'],
    ['add a member', () => chat.addMember(1, 'eva'), 'POST', 'groups/1/members', { username: 'eva' }],
    ['leave', () => chat.leaveGroup(1), 'POST', 'groups/1/leave', {}],
  ];

  calls.forEach(([name, run, method, path, body]) => it(`asks the server to: ${name}`, () => {
    run().subscribe();
    const request = http.expectOne(item => item.urlWithParams === `/api/chat/${path}`);
    expect(request.request.method).toBe(method);
    if (body) expect(request.request.body).toEqual(body);
    request.flush({});
  }));

  it('uploads the picture of a group', () => {
    chat.updateGroupAvatar(1, file).subscribe();
    const request = http.expectOne('/api/chat/groups/1/avatar');
    expect((request.request.body as FormData).get('file')).toEqual(file);
    request.flush({});
  });

  it('stops asking while the page is hidden and catches up when it comes back', fakeAsync(() => {
    let hidden = false;
    spyOnProperty(document, 'hidden').and.callFake(() => hidden);
    const show = (visible: boolean) => { hidden = !visible; document.dispatchEvent(new Event('visibilitychange')); };
    const answer = () => {
      const groups = http.match('/api/chat/groups');
      groups.forEach(request => request.flush([]));
      const messages = http.match('/api/chat/groups/7/messages');
      messages.forEach(request => request.flush([]));
      return [groups.length, messages.length];
    };
    const received = jasmine.createSpy('received');
    chat.startGlobalPolling(); chat.startGlobalPolling();
    chat.startGroupsPolling();
    chat.startPolling(7, received);
    expect(answer()).toEqual([1, 0]);
    tick(5000);
    expect(answer()).toEqual([2, 2]);
    show(false); tick(60000);
    expect(answer()).toEqual([0, 0]);
    show(true);
    expect(answer()).toEqual([2, 1]);
    tick(2000);
    expect(answer()).toEqual([0, 1]);
    expect(received).toHaveBeenCalledTimes(4);
    chat.stopPolling(); chat.stopGroupsPolling(); chat.stopGlobalPolling();
    tick(20000);
    expect(answer()).toEqual([0, 0]);
    discardPeriodicTasks();
  }));

  it('mutes for a while or for ever', () => {
    expect([chat.isGroupMuted(1), chat.getMuteLabel(1)]).toEqual([false, '']);
    chat.muteGroup(1, 'forever');
    expect([chat.isGroupMuted(1), chat.getMuteLabel(1)]).toEqual([true, '∞']);
    chat.muteGroup(1, 8 * 3600_000);
    expect([chat.isGroupMuted(1), chat.getMuteLabel(1)]).toEqual([true, '8h']);
    chat.muteGroup(1, 48 * 3600_000);
    expect(chat.getMuteLabel(1)).toBe('2d');
    chat.muteGroup(1, -1000);
    expect([chat.getMuteLabel(1), chat.isGroupMuted(1)]).toEqual(['', false]);
    expect(localStorage.getItem('chat_muted_1')).toBeNull();
  });
});
