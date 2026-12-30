import { Component, EventEmitter, Input, NO_ERRORS_SCHEMA, Output } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { HttpEventType } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { MusicService } from '../services/music.service';
import { AndroidAppComponent, noteGroups } from './android-app/android-app.component';
import { InfoHeaderComponent } from './info-pages/info-header.component';
import { stickerPlayer } from './chat/sticker-player';
import { ModernMiniPlayerComponent } from './modern-layout/mini-player/modern-mini-player.component';
import { ModernMiniPlayerService } from './modern-layout/mini-player/modern-mini-player.service';
import { ModernAppearanceService } from './modern-layout/modern-appearance.service';
import { ModernReuseStrategy } from './modern-layout/modern-reuse-strategy';
import { ModernTrackMenuService } from './modern-layout/modern-track-menu.service';
import { ModernActivityComponent } from './modern-layout/pages/activity/modern-activity.component';
import { ModernSearchComponent } from './modern-layout/pages/search/modern-search.component';
import { ModernTrackMenuComponent } from './modern-layout/track-menu/modern-track-menu.component';
import { NasBrowserComponent } from './nas-browser/nas-browser.component';
import { NasMusicComponent } from './nas-music/nas-music.component';
import { NotificationCenterComponent } from './notification-center/notification-center.component';
import { NotificationToastComponent } from './notification-toast/notification-toast.component';
import { LazyMountComponent } from './now-playing-panel/lazy-mount.component';
import { OfflineBannerComponent } from './offline-banner/offline-banner.component';
import { PendingApprovalComponent } from './pending-approval/pending-approval.component';
import { PwaUpdateBannerComponent } from './pwa-update-banner/pwa-update-banner.component';

const translate: any = { instant: (key: string) => key };
const down = (message?: string) => throwError(() => ({ error: { error: message } }));

describe('Small pages', () => {
  it('leaves the waiting page signing out, and the music page to the start', () => {
    const router: any = { navigate: jasmine.createSpy() };
    const auth: any = { logout: jasmine.createSpy() };
    new PendingApprovalComponent(auth, router).logout();
    new NasMusicComponent(router).goBack();
    expect(auth.logout).toHaveBeenCalled();
    expect(router.navigate.calls.allArgs()).toEqual([[['/login']], [['/']]]);
  });

  it('tells when the connection is lost and when it returns', fakeAsync(() => {
    const banner = new OfflineBannerComponent();
    banner.ngOnInit();
    expect(banner.offline).toBeFalse();
    banner.onOffline();
    expect(banner.offline).toBeTrue();
    banner.onOnline();
    expect(banner.showingReconnected).toBeTrue();
    banner.onOffline();
    tick(3000);
    expect(banner.offline).toBeTrue();
    banner.onOnline();
    tick(2500);
    expect(banner.offline).toBeFalse();
    banner.onOnline();
    banner.ngOnDestroy();
  }));

  it('offers the new version', () => {
    const updates: any = { updatePrompt$: new BehaviorSubject(null), applyUpdate: jasmine.createSpy(), dismiss: jasmine.createSpy() };
    const banner = new PwaUpdateBannerComponent(updates);
    banner.ngOnInit();
    updates.updatePrompt$.next({ type: 'web' });
    expect(banner.prompt?.type).toBe('web');
    banner.reload(); banner.dismiss(); banner.ngOnDestroy();
    updates.updatePrompt$.next(null);
    expect(banner.prompt?.type).toBe('web');
    expect(updates.applyUpdate).toHaveBeenCalled();
    expect(updates.dismiss).toHaveBeenCalled();
  });

  it('shows the listening figures, or nothing when they cannot be read', () => {
    const music: any = { getListeningStats: () => of({ total: 3 }) };
    const page = new ModernActivityComponent(music);
    page.ngOnInit();
    expect(page.stats.total).toBe(3);
    music.getListeningStats = () => down();
    page.load();
    expect(page.loading).toBeFalse();
  });

  it('downloads the Android app telling how much is left, and explains the failures', () => {
    const file = new Subject<any>();
    const releases: any = { getRelease: () => down(), downloadApk: jasmine.createSpy().and.returnValue(file) };
    const page = new AndroidAppComponent(releases);
    page.ngOnInit();
    expect(page.error).toBe('ANDROID.LOAD_ERROR');
    expect(page.qr).toContain('h1v1h-1z');
    page.download();
    expect(releases.downloadApk).not.toHaveBeenCalled();
    releases.getRelease = () => of({ available: true, fileName: 'app.apk', sizeBytes: 200, minAndroidVersion: 'Android 9+', releaseNotes: 'New:\r\n- One\r\n- Two' });
    page.loadRelease();
    expect([page.error, page.minAndroid]).toEqual(['', '9']);
    expect(page.notes).toEqual([{ title: 'New:', lines: ['One', 'Two'] }]);
    let name = '';
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { name = this.download; });
    page.download(); page.download();
    expect(releases.downloadApk).toHaveBeenCalledTimes(1);
    file.next({ type: HttpEventType.DownloadProgress, loaded: 50 });
    expect(page.percent).toBe(25);
    file.next({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
    expect([page.percent, page.downloading]).toEqual([50, true]);
    file.next({ type: HttpEventType.Response, body: new Blob(['x']) });
    expect([name, page.downloading]).toEqual(['app.apk', false]);
    releases.downloadApk.and.returnValue(down());
    page.download();
    expect([page.error, page.downloading]).toEqual(['ANDROID.DOWNLOAD_ERROR', false]);
    page.ngOnDestroy();
  });

  it('reads release notes with and without titles', () => {
    expect(noteGroups('- One\n\nFixes:\n• Two')).toEqual([{ title: '', lines: ['One'] }, { title: 'Fixes:', lines: ['Two'] }]);
    expect(noteGroups(null)).toEqual([]);
  });

  it('changes the language of the information pages and remembers it', () => {
    const before = localStorage.getItem('lang');
    const service: any = { currentLang: '', defaultLang: 'es', use(lang: string) { this.currentLang = lang; } };
    const header = new InfoHeaderComponent(service);
    expect(header.current).toBe('es');
    header.use('gl');
    expect([header.current, localStorage.getItem('lang')]).toEqual(['gl', 'gl']);
    if (before) localStorage.setItem('lang', before); else localStorage.removeItem('lang');
  });
});

describe('Search page', () => {
  it('searches the library, forgets old answers and plays the list', fakeAsync(() => {
    const slow = new Subject<any>();
    const music: any = { search: jasmine.createSpy().and.returnValues(slow, of([{ path: 'a' }]), down(), slow),
      setQueue: jasmine.createSpy(), getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}` };
    const pathId$ = new BehaviorSubject<number | null>(null);
    const page = new ModernSearchComponent(music, { pathId$ } as any);
    page.ngOnInit();
    page.query = 'x';
    page.doSearch(); page.play(0);
    expect(music.search).not.toHaveBeenCalled();
    pathId$.next(4);
    page.onInput(); tick(200);
    page.onInput(); tick(200);
    slow.next([]);
    expect(page.results.length).toBe(1);
    page.play(0);
    expect(music.setQueue).toHaveBeenCalledWith(4, page.results, 0);
    expect(page.cover(page.results[0])).toBe('4/a');
    page.doSearch();
    expect(page.loading).toBeFalse();
    page.doSearch();
    page.query = ''; page.onInput();
    slow.next([{ path: 'late' }]);
    expect(page.results).toEqual([]);
    expect([page.fmt(0), page.fmt(75), page.vListHeight(1), page.vListHeight(1000)] as any[]).toEqual(['', '1:15', 72, 680]);
    page.ngOnDestroy();
  }));
});

describe('Folder browser', () => {
  let nas: any;
  let browser: NasBrowserComponent;
  const root: any = { id: 5, name: 'Music' };

  beforeEach(() => {
    nas = jasmine.createSpyObj('NasService', ['getPaths', 'browse', 'mkdir', 'deleteFile']);
    nas.getPaths.and.returnValue(of([root]));
    nas.browse.and.returnValue(of([{ name: 'a' }]));
    browser = new NasBrowserComponent(nas, translate);
    browser.ngOnInit();
  });

  it('walks up and down', () => {
    browser.browseDir(); browser.selectDestination(); browser.goUp();
    expect(nas.browse).not.toHaveBeenCalled();
    browser.selectRoot(root);
    browser.enterFolder({ path: 'x', directory: false } as any);
    browser.enterFolder({ path: 'a/b/c', directory: true } as any);
    expect(browser.breadcrumbs).toEqual(['a', 'b', 'c']);
    browser.goUp();
    expect(browser.currentSubPath).toBe('a/b');
    browser.navigateBreadcrumb(0);
    expect(nas.browse.calls.mostRecent().args).toEqual([5, 'a']);
    browser.browseDir('z');
    expect(browser.breadcrumbs).toEqual(['z']);
    const chosen = jasmine.createSpy();
    const closed = jasmine.createSpy();
    browser.pathSelected.subscribe(chosen); browser.closed.subscribe(closed);
    browser.selectDestination(); browser.close();
    expect(chosen).toHaveBeenCalledWith({ pathId: 5, subPath: 'z' });
    expect(closed).toHaveBeenCalled();
    expect([0, 10, 2048, 3 * 1024 * 1024].map(size => browser.formatSize(size))).toEqual(['', '10 B', '2.0 KB', '3.0 MB']);
  });

  it('shows the files of the last folder opened', () => {
    const slow = new Subject<any>();
    nas.browse.and.returnValues(slow, of([{ name: 'second' }]));
    browser.selectRoot(root);
    browser.browseDir('b');
    slow.next([{ name: 'first' }]);
    expect(browser.files.map(f => f.name)).toEqual(['second']);
  });

  it('creates and deletes, and says what went wrong', () => {
    browser.createFolder(); browser.deleteItem({ name: 'x' } as any);
    browser.selectRoot(root);
    browser.newFolderName = 'n';
    nas.mkdir.and.returnValue(of({}));
    browser.createFolder();
    expect(browser.newFolderName).toBe('');
    browser.newFolderName = 'n';
    nas.mkdir.and.returnValue(down('Exists'));
    browser.createFolder();
    expect(browser.error).toBe('Exists');
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    browser.deleteItem({ name: 'x', path: 'x' } as any);
    expect(nas.deleteFile).not.toHaveBeenCalled();
    ask.and.returnValue(true);
    nas.deleteFile.and.returnValue(of({}));
    browser.deleteItem({ name: 'x', path: 'x' } as any);
    nas.deleteFile.and.returnValue(down());
    browser.deleteItem({ name: 'x', path: 'x' } as any);
    expect(browser.error).toBe('NAS.ERROR_DELETE');
    nas.browse.and.returnValue(down());
    browser.browseDir();
    expect(browser.error).toBe('NAS.ERROR_LIST_FILES');
    nas.getPaths.and.returnValue(down());
    browser.loadPaths();
    expect(browser.error).toBe('NAS.ERROR_LOAD_PATHS');
  });
});

describe('Notices', () => {
  it('counts, lists and marks them, and calls attention to those of the administrator once', fakeAsync(() => {
    const notice = { id: 1, type: 'admin_notice', title: 'T', message: 'M', read: false } as any;
    const service: any = { getUnreadCount: jasmine.createSpy().and.returnValue(of({ count: 1 })), getNotifications: () => of([notice, { id: 2, read: true }]),
      showToast: jasmine.createSpy(), markAllRead: () => of(undefined), markRead: jasmine.createSpy().and.returnValue(of(undefined)) };
    const center = new NotificationCenterComponent(service);
    center.ngOnInit();
    service.getUnreadCount.and.returnValue(of({ count: 2 }));
    tick(30000);
    expect(service.showToast).toHaveBeenCalledTimes(1);
    center.toggle();
    expect(center.notifications.length).toBe(2);
    center.markRead(notice);
    center.markRead(notice);
    expect(service.markRead).toHaveBeenCalledTimes(1);
    expect(center.unreadCount).toBe(1);
    center.markAllRead();
    expect(center.unreadCount).toBe(0);
    center.onDocumentClick({ target: document.body } as any);
    expect(center.isOpen).toBeFalse();
    service.getUnreadCount = service.getNotifications = service.markAllRead = service.markRead = () => down();
    center.unreadCount = 5;
    tick(30000); center.toggle(); center.markAllRead(); center.markRead({ read: false } as any);
    expect(center.unreadCount).toBe(5);
    center.ngOnDestroy();
    expect(['download_complete', 'download_failed', 'chat_message', 'group_invite', 'admin_notice', 'x'].map(t => center.getTypeIcon(t)))
      .toEqual(['✅', '❌', '💬', '👥', '📢', '🔔']);
    const ago = (seconds: number) => center.timeAgo(new Date(Date.now() - seconds * 1000).toISOString());
    expect([center.timeAgo(''), ago(5), ago(120), ago(7200), ago(172800)]).toEqual(['', 'hace 5s', 'hace 2min', 'hace 2h', 'hace 2d']);
  }));

  it('goes from a toast to its room or chat', () => {
    const service: any = { toasts$: new BehaviorSubject([{ id: 'a' }]), dismissToast: jasmine.createSpy() };
    const router: any = { navigate: jasmine.createSpy() };
    const toast = new NotificationToastComponent(service, router, {} as any);
    toast.ngOnInit();
    expect(toast.toasts.length).toBe(1);
    toast.dismiss('a'); toast.enterRoom('r', 'a'); toast.replyToChat(3, 'a');
    expect(service.dismissToast).toHaveBeenCalledTimes(3);
    expect(router.navigate.calls.allArgs()).toEqual([[['/modern/rooms'], { queryParams: { room: 'r' } }], [['/chat'], { queryParams: { group: 3 } }]]);
    expect([{ type: 'success' }, { type: 'x' }, { type: 'info', chatGroupId: 1 }, { type: 'info', roomId: 'r' }].map(t => toast.icon(t as any))).toEqual(['check', 'notifications', 'chat_bubble', 'headphones']);
    toast.ngOnDestroy();
  });
});

describe('Song menu', () => {
  it('stays inside the window and returns the focus when it closes', fakeAsync(() => {
    const music: any = { enqueue: jasmine.createSpy(), toYtMusicTrack: () => ({ path: 'yt' }) };
    const service = new ModernTrackMenuService(music, music);
    const menu = new ModernTrackMenuComponent(service);
    menu.first = { nativeElement: { focus: jasmine.createSpy() } } as any;
    menu.ngOnInit();
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    expect(service.open({ available: false, path: 'x' }, 1, 0, 0)).toBeFalse();
    expect(service.open({}, 1, 0, 0)).toBeFalse();
    expect(service.open({ path: 'x', name: 'X' }, 1, 99999, -5)).toBeTrue();
    tick();
    expect(menu.first!.nativeElement.focus).toHaveBeenCalled();
    expect(menu.left).toBeLessThanOrEqual(Math.max(8, window.innerWidth - 228));
    expect(menu.top).toBe(8);
    const focus = spyOn(opener, 'focus');
    menu.close();
    expect(menu.menu).toBeNull();
    expect(focus).toHaveBeenCalled();
    service.enqueue('next');
    expect(music.enqueue).not.toHaveBeenCalled();
    service.open({ trackPath: 'p', title: 'P', durationSeconds: 9 }, null, 1, 1);
    service.enqueue('last');
    expect(music.enqueue).toHaveBeenCalledWith(jasmine.objectContaining({ path: 'p', duration: 9, source: 'nas' }), 0, 'last');
    service.open({ videoId: 'v' }, 2, 1, 1);
    service.enqueue('next');
    expect(music.enqueue.calls.mostRecent().args).toEqual([{ path: 'yt' }, 2, 'next']);
    tick();
    menu.ngOnDestroy();
    opener.remove();
  }));
});

describe('Always-on-top player', () => {
  it('controls the main player and hides a cover that fails', () => {
    const player: any = { state$: of(null), state: { currentTrack: null, duration: 200 }, seek: jasmine.createSpy(), togglePlay: jasmine.createSpy() };
    const mini = new ModernMiniPlayerComponent({ mainPlayer: player, getPlaybackCoverUrl: () => 'cover' } as any);
    expect(mini.cover()).toBe('');
    player.state.currentTrack = {};
    expect(mini.cover()).toBe('cover');
    mini.coverFailed('cover');
    expect(mini.cover()).toBe('');
    mini.seek('500');
    expect(player.seek).toHaveBeenCalledWith(100);
    const key = (code: string, tagName: string) => ({ code, target: { tagName }, preventDefault: jasmine.createSpy() }) as any;
    mini.onKey(key('Space', 'BUTTON')); mini.onKey(key('KeyA', 'DIV')); mini.onKey(key('Space', 'DIV'));
    expect(player.togglePlay).toHaveBeenCalledTimes(1);
  });

  it('opens in its own window with the colours of the page and closes cleanly', async () => {
    const before = Object.getOwnPropertyDescriptor(window, 'documentPictureInPicture');
    const frame = document.body.appendChild(document.createElement('iframe'));
    const shell = document.body.appendChild(document.createElement('div'));
    shell.className = 'ml-shell'; shell.style.setProperty('--ml-bg', 'rgb(1, 2, 3)');
    const mini: any = frame.contentWindow;
    const request = jasmine.createSpy().and.rejectWith(new Error('refused'));
    Object.defineProperty(window, 'documentPictureInPicture', { configurable: true, value: { requestWindow: request } });
    TestBed.configureTestingModule({ declarations: [ModernMiniPlayerComponent], schemas: [NO_ERRORS_SCHEMA], providers: [
      { provide: MusicService, useValue: { mainPlayer: { state$: of(null), state: {} } } }, { provide: ModernAppearanceService, useValue: { theme$: of('x') } }] });
    TestBed.overrideComponent(ModernMiniPlayerComponent, { set: { template: '<p>mini</p>', styleUrls: [], providers: [] } });
    try {
      const service = TestBed.inject(ModernMiniPlayerService);
      const states: boolean[] = [];
      service.open$.subscribe(open => states.push(open));
      expect(service.supported).toBeTrue();
      await service.toggle();
      expect(states).toEqual([false]);
      request.and.resolveTo(mini);
      const close = spyOn(mini, 'close').and.callFake(() => mini.dispatchEvent(new Event('pagehide')));
      await service.toggle();
      expect(mini.document.title).toBe('Everload');
      expect(mini.document.body.style.getPropertyValue('--ml-bg').trim()).toBe('rgb(1, 2, 3)');
      await service.toggle();
      expect(close).toHaveBeenCalled();
      expect(states).toEqual([false, true, false]);
    } finally {
      if (before) Object.defineProperty(window, 'documentPictureInPicture', before); else delete (window as any).documentPictureInPicture;
      frame.remove(); shell.remove();
    }
  });
});

describe('Pages kept alive', () => {
  it('keeps only the pages of the modern player', () => {
    const strategy = new ModernReuseStrategy();
    const route = (path: string, children: unknown[] = []): any => {
      const self: any = { url: path.split('/').map(p => ({ path: p })).filter(s => s.path), children, routeConfig: { path } };
      self.pathFromRoot = [self];
      return self;
    };
    const page = route('modern/albums');
    expect(strategy.shouldDetach(page)).toBeTrue();
    expect(strategy.shouldDetach(route('chat'))).toBeFalse();
    expect(strategy.shouldDetach(route('modern', [1]))).toBeFalse();
    expect(strategy.shouldAttach(page)).toBeFalse();
    expect(strategy.retrieve(page)).toBeNull();
    strategy.store(page, null);
    expect(strategy.shouldAttach(page)).toBeFalse();
    strategy.store(page, {} as any);
    expect(strategy.shouldAttach(page)).toBeTrue();
    expect(strategy.retrieve(page)).not.toBeNull();
    expect(strategy.shouldReuseRoute(page, page)).toBeTrue();
    expect(strategy.shouldReuseRoute(page, route('x'))).toBeFalse();
  });
});

describe('Sticker sounds', () => {
  it('plays one at a time and stops with the same button', async () => {
    const play = spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    const pause = spyOn(HTMLMediaElement.prototype, 'pause');
    stickerPlayer.toggle('a', 'data:,');
    expect(stickerPlayer.playing).toBe('a');
    stickerPlayer.toggle('b', 'data:,');
    expect(stickerPlayer.playing).toBe('b');
    expect(pause).toHaveBeenCalledTimes(1);
    stickerPlayer.toggle('b', 'data:,');
    expect(stickerPlayer.playing).toBeNull();
    play.and.rejectWith(new Error('blocked'));
    stickerPlayer.toggle('c', 'data:,');
    await new Promise(resolve => setTimeout(resolve));
    expect(stickerPlayer.playing).toBeNull();
  });
});

@Component({ standalone: true, template: '{{ name }}' })
class LateComponent { @Input() name = ''; @Input() other = ''; @Output() done = new EventEmitter<string>(); }

describe('Components downloaded when needed', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [LazyMountComponent, TranslateModule.forRoot()] }));
  const settle = async (fixture: any) => { await fixture.whenStable(); fixture.detectChanges(); };

  it('passes the inputs, the changes and the events', async () => {
    const fixture = TestBed.createComponent(LazyMountComponent);
    const done = jasmine.createSpy();
    fixture.componentRef.setInput('load', () => Promise.resolve(LateComponent));
    fixture.componentRef.setInput('inputs', { name: 'one', other: 'x' });
    fixture.componentRef.setInput('outputs', { done });
    fixture.detectChanges();
    await settle(fixture);
    expect(fixture.nativeElement.textContent).toContain('one');
    fixture.componentRef.setInput('inputs', { name: 'two', other: 'x' });
    await settle(fixture);
    expect(fixture.nativeElement.textContent).toContain('two');
    (fixture.componentInstance as any).view.instance.done.emit('ok');
    expect(done).toHaveBeenCalledWith('ok');
    await fixture.componentInstance.mount();
    expect(fixture.nativeElement.textContent.match(/two/g).length).toBe(1);
    fixture.destroy();
  });

  it('offers to try again when the download fails', async () => {
    const fixture = TestBed.createComponent(LazyMountComponent);
    const load = jasmine.createSpy().and.rejectWith(new Error('offline'));
    fixture.componentRef.setInput('load', load);
    fixture.detectChanges();
    await settle(fixture);
    load.and.resolveTo(LateComponent);
    fixture.nativeElement.querySelector('button').click();
    await settle(fixture);
    expect(fixture.componentInstance.failed).toBeFalse();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
