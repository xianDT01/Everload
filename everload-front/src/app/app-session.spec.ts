import { fakeAsync, tick } from '@angular/core/testing';
import { NavigationEnd } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { AppComponent } from './app.component';

describe('AppComponent session', () => {
  let auth: any;
  let chat: any;
  let music: any;
  let notify: any;
  let http: any;
  let router: any;
  let base: any;
  let calls: any;
  let app: AppComponent;

  beforeEach(() => {
    localStorage.removeItem('everload-install-dismissed');
    auth = { currentUser$: new BehaviorSubject<any>(null), synchronizeAccountRole: jasmine.createSpy(), getToken: jasmine.createSpy().and.returnValue(null) };
    chat = { BASE: '', newMessageAlert$: new Subject(), startGlobalPolling: jasmine.createSpy(), stopGlobalPolling: jasmine.createSpy() };
    music = { playerOpenRequested$: new Subject(), nowPlayingPanelOpen: false };
    notify = { showToast: jasmine.createSpy() };
    http = { post: jasmine.createSpy().and.returnValue(of({ username: 'ana', role: 'ADMIN' })) };
    router = { events: new Subject(), url: '/', navigate: jasmine.createSpy() };
    base = { isNativePlatform: () => true, withBackend: (s: string) => `http://back${s}`, backendUrl: '' };
    calls = { start: jasmine.createSpy(), stop: jasmine.createSpy() };
    app = new AppComponent(auth, chat, music, notify, { checkInitial: () => undefined, maintenance$: of({ active: true, message: 'm' }) } as any,
      { init: () => undefined } as any, base, http, router, { style$: { value: 'island' } } as any, calls);
  });
  afterEach(() => { app.ngOnDestroy(); localStorage.removeItem('everload-install-dismissed'); localStorage.removeItem('mpl_font'); document.documentElement.classList.remove('font-sora'); });

  it('knows which pages have a player of their own', () => {
    const go = (url: string) => { router.events.next(new NavigationEnd(1, url, url)); return [app.isModernRoute, app.isSetupRoute, app.hasPlayerHeader]; };
    expect(go('/modern/home')).toEqual([true, false, false]);
    expect(go('/party/x')).toEqual([false, true, false]);
    expect(go('/chat?group=1')).toEqual([false, false, true]);
  });

  it('starts everything with the session and stops it with it', fakeAsync(() => {
    localStorage.setItem('mpl_font', 'sora');
    app.ngOnInit();
    expect(document.documentElement.classList).toContain('font-sora');
    expect(app.maintenanceState.active).toBeTrue();
    auth.currentUser$.next({ username: 'ana' });
    expect(router.navigate).toHaveBeenCalledWith(['/modern']);
    expect(calls.start).toHaveBeenCalled();
    expect(auth.synchronizeAccountRole).toHaveBeenCalledWith('ana', 'ADMIN');
    http.post.and.returnValue(throwError(() => new Error('down')));
    tick(30000);
    expect(http.post).toHaveBeenCalledTimes(2);
    auth.currentUser$.next(null);
    tick(60000);
    expect(http.post).toHaveBeenCalledTimes(2);
    expect(calls.stop).toHaveBeenCalled();
    chat.newMessageAlert$.next({ isPrivate: true });
    expect(notify.showToast).not.toHaveBeenCalled();
  }));

  it('announces messages, unless the desktop already does', () => {
    app.ngOnInit();
    auth.currentUser$.next({ username: 'ana' });
    chat.newMessageAlert$.next({ isPrivate: true, senderName: 'Leo', content: 'hola', senderAvatarUrl: '/api/leo.png', groupId: 1 });
    chat.newMessageAlert$.next({ groupName: 'G', senderName: 'Leo', content: 'hola', senderAvatarUrl: 'https://img/leo.png', groupId: 2 });
    chat.newMessageAlert$.next({ groupName: 'G', content: 'hola', groupId: 2 });
    expect(notify.showToast.calls.allArgs()).toEqual([
      ['info', '💬 Leo', 'hola', 6000, 'http://back/api/leo.png', 1],
      ['info', '💬 G', 'Leo: hola', 6000, 'https://img/leo.png', 2],
      ['info', '💬 G', 'hola', 6000, undefined, 2]]);
    chat.desktopNotices = () => true;
    chat.newMessageAlert$.next({ groupName: 'G', content: 'x' });
    expect(notify.showToast).toHaveBeenCalledTimes(3);
  });

  it('offers to install the app and remembers a refusal', async () => {
    app.ngOnInit();
    const offer = (outcome: string): any => Object.assign(new Event('beforeinstallprompt'), { prompt: jasmine.createSpy().and.resolveTo(), userChoice: Promise.resolve({ outcome }) });
    await app.installApp();
    const first = offer('accepted');
    window.dispatchEvent(first);
    expect(app.installAvailable).toBeTrue();
    await app.installApp();
    expect(first.prompt).toHaveBeenCalled();
    expect(localStorage.getItem('everload-install-dismissed')).toBeNull();
    window.dispatchEvent(offer('dismissed'));
    await app.installApp();
    expect(localStorage.getItem('everload-install-dismissed')).toBe('1');
    window.dispatchEvent(offer('accepted'));
    expect(app.installAvailable).toBeFalse();
    window.dispatchEvent(new Event('appinstalled'));
    expect(localStorage.getItem('everload-install-dismissed')).toBeNull();
    app.dismissInstall();
    expect(localStorage.getItem('everload-install-dismissed')).toBe('1');
  });

  it('says goodbye to the server when the page closes', () => {
    const send = spyOn(window, 'fetch').and.rejectWith(new Error('closing'));
    app.onBeforeUnload();
    expect(send).not.toHaveBeenCalled();
    auth.getToken.and.returnValue('t');
    app.onBeforeUnload();
    expect(send).toHaveBeenCalledWith('http://back/api/presence/offline', jasmine.objectContaining({ keepalive: true }));
  });
});
