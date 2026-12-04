import { fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { XpMessengerDirectoryComponent, loadMessengerAppearance } from './xp-messenger-directory.component';

describe('XP Messenger directory', () => {
  let directory: XpMessengerDirectoryComponent;
  let service: any;
  const username = 'MessengerSpec';
  beforeEach(() => {
    localStorage.removeItem('everload.windows.messenger.' + username);
    localStorage.removeItem('everload.windows.messenger.favorites.' + username);
    service = jasmine.createSpyObj('ChatService', ['refreshGroups', 'getActiveUsers', 'startPrivateChat']);
    service.groups$ = new BehaviorSubject([]);
    service.getActiveUsers.and.returnValue(of([{ username, online: true }, { username: 'Ada', online: true }, { username: 'Lin', online: false }]));
    service.startPrivateChat.and.returnValue(of({ id: 8, type: 'PRIVATE', privatePartnerUsername: 'Ada' }));
    directory = new XpMessengerDirectoryComponent(service, { getCurrentUser: () => ({ username }), BASE: '' } as any);
  });
  afterEach(() => {
    directory.ngOnDestroy();
    localStorage.removeItem('everload.windows.messenger.' + username);
    localStorage.removeItem('everload.windows.messenger.favorites.' + username);
  });

  it('separates contacts by presence and excludes the current account', fakeAsync(() => {
    directory.ngOnInit(); tick(0);
    expect(directory.sections.find(section => section.id === 'online')!.users.map(user => user.username)).toEqual(['Ada']);
    expect(directory.sections.find(section => section.id === 'offline')!.users.map(user => user.username)).toEqual(['Lin']);
    directory.ngOnDestroy(); tick(15000);
    expect(service.getActiveUsers).toHaveBeenCalledTimes(1);
  }));
  it('persists favorites per account and combines them with search', () => {
    directory.users = [{ username: 'Ada', online: true }, { username: 'Lin', online: false }];
    directory.toggleFavorite(directory.users[0]);
    expect(directory.sections[0].users.length).toBe(1);
    expect(directory.sections[1].users.length).toBe(0);
    directory.search = 'lin';
    expect(directory.sections[0].users.length).toBe(0);
    expect(directory.sections[2].users.length).toBe(1);
    expect(JSON.parse(localStorage.getItem(directory.favoriteKey)!)).toEqual(['Ada']);
  });
  it('reuses an existing private chat without creating another', () => {
    const existing = { id: 3, type: 'PRIVATE', privatePartnerUsername: 'Ada' } as any;
    directory.groups = [existing];
    spyOn(directory.conversation, 'emit');
    directory.open({ username: 'Ada' });
    expect(directory.conversation.emit).toHaveBeenCalledWith(existing);
    expect(service.startPrivateChat).not.toHaveBeenCalled();
  });
  it('blocks duplicate create requests until the first finishes', () => {
    const result = new Subject<any>();
    service.startPrivateChat.and.returnValue(result);
    directory.open({ username: 'Ada' }); directory.open({ username: 'Ada' });
    expect(service.startPrivateChat).toHaveBeenCalledTimes(1);
    result.next({ id: 3 });
    expect(directory.openingUser).toBeNull();
  });
  it('validates stored colors and saves appearance without touching other accounts', () => {
    localStorage.setItem('everload.windows.messenger.' + username, JSON.stringify({ accent: 'url(unsafe)', background: '#fff' }));
    expect(loadMessengerAppearance(username)).toEqual({ accent: '#245db5', background: '#f4f8ff' });
    directory.setAppearance('accent', '#35754e');
    expect(loadMessengerAppearance(username).accent).toBe('#35754e');
    expect(loadMessengerAppearance('DifferentAccount').accent).toBe('#245db5');
  });
});
