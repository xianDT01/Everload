import { of } from 'rxjs';
import { RoomCallsService } from './room-calls.service';

describe('RoomCallsService', () => {
  const call = (over = {}) => ({ id: 1, type: 'ROOM', title: 'Jueves', message: 'Empieza', read: false, createdAt: new Date().toISOString(), actionUrl: '/modern/rooms?room=r1', ...over });
  let list: any[];
  let notifications: any;
  let calls: RoomCallsService;

  beforeEach(() => {
    notifications = { getNotifications: () => of(list), markRead: jasmine.createSpy('markRead').and.returnValue(of(null)), showToast: jasmine.createSpy('showToast') };
    calls = new RoomCallsService(notifications, { navigate: () => undefined } as any);
  });

  it('tells about a room once, with the way to enter it', () => {
    list = [call(), call({ id: 2, type: 'SYSTEM' }), call({ id: 3, read: true })];
    calls.check(); calls.check();
    expect(notifications.showToast).toHaveBeenCalledOnceWith('info', 'Jueves', 'Empieza', 30_000, undefined, undefined, 'r1');
    expect(notifications.markRead).toHaveBeenCalledOnceWith(1);
  });

  it('waits while the person does not want invitations', () => {
    list = [call()];
    localStorage.setItem('everload_notices', '{"rooms":false}');
    calls.check();
    expect(notifications.markRead).not.toHaveBeenCalled();
    localStorage.removeItem('everload_notices');
    calls.check();
    expect(notifications.showToast).toHaveBeenCalledTimes(1);
  });

  it('forgets in silence an appointment that is long gone', () => {
    list = [call({ createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString() })];
    calls.check();
    expect(notifications.showToast).not.toHaveBeenCalled();
    expect(notifications.markRead).toHaveBeenCalled();
  });
});
