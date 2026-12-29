import { HTTP_INTERCEPTORS, HttpClient, HttpEventType } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { DomSanitizer } from '@angular/platform-browser';
import { AdminGuard } from '../guards/admin.guard';
import { AuthGuard } from '../guards/auth.guard';
import { ApiUrlInterceptor } from '../interceptors/api-url.interceptor';
import { AuthInterceptor } from '../interceptors/auth.interceptor';
import { MentionHighlightPipe } from '../pipes/mention-highlight.pipe';
import { ApiBaseService } from './api-base.service';
import { AuthResponse, AuthService } from './auth.service';
import { NasService } from './nas.service';
import { NotificationService, ToastNotification } from './notification.service';

const jwt = (seconds: number) => `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + seconds }))}.s`;
const user = (extra: Partial<AuthResponse> = {}): AuthResponse =>
  ({ token: jwt(600), username: 'ana', email: 'a@example.com', role: 'NAS_USER', status: 'ACTIVE', ...extra });
const clean = () => { localStorage.removeItem('auth_user'); localStorage.removeItem('auth_token'); };

describe('Session', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let router: any;
  let base: any;

  beforeEach(() => {
    clean();
    base = { backendUrl: 'http://back', withBackend: (url: string) => url.startsWith('/api/') ? `http://back${url}` : url };
    router = { navigate: jasmine.createSpy(), parseUrl: () => ({ queryParams: { playlist: '12' } }) };
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule], providers: [
      { provide: ApiBaseService, useValue: base }, { provide: Router, useValue: router },
      { provide: HTTP_INTERCEPTORS, useClass: ApiUrlInterceptor, multi: true },
      { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }] });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });
  afterEach(() => { http.verify(); clean(); });

  const signIn = (extra: Partial<AuthResponse> = {}) => {
    auth.login({ username: 'ana', password: 'x' }).subscribe();
    http.expectOne('http://back/api/auth/login').flush(user(extra));
  };

  it('signs in, renews the session and signs out telling the server', () => {
    expect(auth.isLoggedIn()).toBeFalse();
    signIn();
    expect(auth.isLoggedIn()).toBeTrue();
    expect(auth.canManageNas()).toBeTrue();
    auth.refreshToken().subscribe();
    http.expectOne('http://back/api/auth/refresh').flush(user({ role: 'ADMIN' }));
    expect(auth.isAdmin()).toBeTrue();
    auth.logout();
    http.expectOne('http://back/api/auth/logout').flush(null, { status: 500, statusText: 'x' });
    expect(auth.getCurrentUser()).toBeNull();
    expect(localStorage.getItem('auth_token')).toBeNull();
    auth.logout();
  });

  it('creates accounts, and the first administrator enters at once', () => {
    auth.register({ username: 'b', email: 'b@example.com', password: 'x' }).subscribe();
    http.expectOne('http://back/api/auth/register').flush(user());
    expect(auth.getCurrentUser()).toBeNull();
    auth.createAdministrator({ code: '1', username: 'a', email: 'a@example.com', password: 'x', confirmation: 'x' }).subscribe();
    http.expectOne('http://back/api/setup/admin').flush(user({ role: 'ADMIN' }));
    expect(auth.isAdmin()).toBeTrue();
  });

  it('changes the picture everywhere and can remove it', () => {
    expect(auth.getAvatarUrl()).toBeNull();
    signIn();
    auth.uploadAvatar(new File(['x'], 'a.png')).subscribe();
    http.expectOne('http://back/api/user/avatar').flush({ avatarUrl: '/api/a.png' });
    expect(auth.getAvatarUrl()).toBe('http://back/api/a.png');
    auth.updateStoredUser({ avatarUrl: 'https://img/a.png' });
    expect(auth.getAvatarUrl()).toBe('https://img/a.png');
    auth.removeAvatar().subscribe();
    http.expectOne({ method: 'DELETE', url: 'http://back/api/user/avatar' }).flush({});
    expect(auth.getAvatarUrl()).toBeNull();
    clean();
  });

  it('treats a broken token or a broken stored user as signed out', () => {
    auth.updateToken('nonsense');
    expect(auth.isTokenExpired()).toBeTrue();
    localStorage.setItem('auth_user', '{');
    expect(new AuthService(TestBed.inject(HttpClient), base).getCurrentUser()).toBeNull();
    auth.updateStoredUser({ role: 'ADMIN' });
    expect(auth.getCurrentUser()).toBeNull();
    expect(auth.isPending()).toBeFalse();
  });

  it('sends the session only to our own server', () => {
    signIn();
    const client = TestBed.inject(HttpClient);
    client.get('/api/x').subscribe();
    expect(http.expectOne('http://back/api/x').request.headers.get('Authorization')).toBe(`Bearer ${auth.getToken()}`);
    client.get('https://radio.example/x').subscribe({ error: () => undefined });
    const other = http.expectOne('https://radio.example/x');
    expect(other.request.headers.has('Authorization')).toBeFalse();
    other.flush(null, { status: 401, statusText: 'x' });
    client.get('/api/party/1').subscribe({ error: () => undefined });
    http.expectOne('http://back/api/party/1').flush(null, { status: 401, statusText: 'x' });
    expect(router.navigate).not.toHaveBeenCalled();
    expect(auth.isLoggedIn()).toBeTrue();
  });

  it('goes to the sign-in page when the session ends, before or during a request', () => {
    signIn();
    const client = TestBed.inject(HttpClient);
    const failures: unknown[] = [];
    client.get('/api/x').subscribe({ error: e => failures.push(e) });
    http.expectOne('http://back/api/x').flush(null, { status: 401, statusText: 'x' });
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
    http.match(() => true);
    auth.updateToken(jwt(-10));
    client.get('/api/y').subscribe({ error: e => failures.push(e) });
    http.expectNone('http://back/api/y');
    expect(failures.length).toBe(2);
    expect(auth.getToken()).toBeNull();
    http.match(() => true);
  });

  it('opens each page only to who may see it', () => {
    const guard = TestBed.inject(AuthGuard);
    const admin = TestBed.inject(AdminGuard);
    sessionStorage.removeItem('everload_playlist_link');
    expect(guard.canActivate()).toBeFalse();
    expect(admin.canActivate()).toBeFalse();
    expect(guard.canActivate(undefined, { url: '/modern/playlists?playlist=12' } as any)).toBeFalse();
    expect(sessionStorage.getItem('everload_playlist_link')).toBe('12');
    sessionStorage.removeItem('everload_playlist_link');
    signIn({ status: 'PENDING' });
    expect(guard.canActivate()).toBeFalse();
    expect(router.navigate).toHaveBeenCalledWith(['/pending-approval']);
    signIn();
    expect(guard.canActivate()).toBeTrue();
    expect(admin.canActivate()).toBeFalse();
    expect(router.navigate).toHaveBeenCalledWith(['/']);
    signIn({ role: 'ADMIN' });
    expect(admin.canActivate()).toBeTrue();
  });

  it('asks the library for folders, changes and files', () => {
    const nas = TestBed.inject(NasService);
    const file = new File(['x'], 'a.png');
    const sent = (method: string, url: string, params: Record<string, string> = {}) => {
      const { request } = http.expectOne(r => r.method === method && r.url === `http://back${url}`);
      expect(Object.fromEntries(request.params.keys().map(k => [k, request.params.get(k)]))).toEqual(params);
      return request;
    };
    nas.getPaths().subscribe(); sent('GET', '/api/nas/paths');
    nas.createPath({ name: 'x' }).subscribe(); sent('POST', '/api/nas/paths');
    nas.deletePath(1).subscribe(); sent('DELETE', '/api/nas/paths/1');
    nas.browse(1).subscribe(); sent('GET', '/api/nas/browse/1');
    nas.browse(1, 'a & b').subscribe(); sent('GET', '/api/nas/browse/1', { subPath: 'a & b' });
    nas.mkdir(1, 'n', 's').subscribe(); sent('POST', '/api/nas/browse/1/mkdir', { folderName: 'n', subPath: 's' });
    nas.deleteFile(1, 'f').subscribe(); sent('DELETE', '/api/nas/browse/1/delete', { relativePath: 'f' });
    nas.trashItems().subscribe(); sent('GET', '/api/nas/trash');
    nas.trashFile(1, 'f').subscribe(); sent('POST', '/api/nas/trash/1', { relativePath: 'f' });
    nas.restoreTrash(1, 't').subscribe(); sent('POST', '/api/nas/trash/1/t/restore');
    nas.purgeTrash(1, 't').subscribe(); sent('DELETE', '/api/nas/trash/1/t');
    nas.rename(1, 'f', 'g').subscribe(); sent('PUT', '/api/nas/browse/1/rename', { relativePath: 'f', newName: 'g' });
    nas.move(1, 'f', '').subscribe(); sent('PUT', '/api/nas/browse/1/move', { sourcePath: 'f' });
    nas.move(1, 'f', 'd').subscribe(); sent('PUT', '/api/nas/browse/1/move', { sourcePath: 'f', targetFolderPath: 'd' });
    nas.updateMetadata(1, 'f', 't', 'a', 'b', '2020').subscribe();
    expect(sent('PUT', '/api/music/metadata').body).toEqual({ pathId: 1, relativePath: 'f', title: 't', artist: 'a', album: 'b', year: '2020' });
    nas.uploadTrackCover(1, 'f', file).subscribe();
    expect(sent('POST', '/api/music/cover', { pathId: '1', subPath: 'f' }).body.get('image').name).toBe('a.png');
    nas.uploadFolderCover(1, 'd', file).subscribe(); sent('POST', '/api/nas/browse/1/cover', { folderPath: 'd' });
    const events: number[] = [];
    nas.uploadFiles(1, 's', [file, file], ['x/a.png']).subscribe(e => events.push(e.type));
    const upload = sent('POST', '/api/nas/browse/1/upload', { subPath: 's' });
    expect(upload.body.getAll('files').length).toBe(2);
    expect(upload.body.getAll('paths')).toEqual(['x/a.png']);
    expect(events).toEqual([HttpEventType.Sent]);
    nas.downloadFile(1, 'f').subscribe(); sent('GET', '/api/nas/browse/1/download', { relativePath: 'f' });
    nas.downloadFolderZip(1, 'd').subscribe(); sent('GET', '/api/nas/browse/1/download-zip', { relativePath: 'd' });
    nas.copyFile(1, 'f', 2, 'g').subscribe(); sent('POST', '/api/nas/copy', { sourcePathId: '1', sourcePath: 'f', destPathId: '2', destPath: 'g' });
  });

  it('shows at most four notices and removes them in time', fakeAsync(() => {
    const notices = TestBed.inject(NotificationService);
    let shown: ToastNotification[] = [];
    notices.toasts$.subscribe(list => shown = list);
    for (let i = 0; i < 5; i++) notices.showToast('info', `t${i}`, 'm', 1000);
    expect(shown.map(t => t.title)).toEqual(['t1', 't2', 't3', 't4']);
    tick(500);
    expect(shown[0].progress).toBe(50);
    notices.dismissToast(shown[0].id);
    expect(shown.length).toBe(3);
    tick(500);
    expect(shown).toEqual([]);
  }));

  it('reads and marks the notices of the server', () => {
    const notices = TestBed.inject(NotificationService);
    notices.getNotifications().subscribe(); http.expectOne('http://back/api/notifications');
    notices.getUnreadCount().subscribe(); http.expectOne('http://back/api/notifications/unread-count');
    notices.markAllRead().subscribe(); http.expectOne('http://back/api/notifications/mark-all-read');
    notices.markRead(3).subscribe(); expect(http.expectOne('http://back/api/notifications/3/read').request.method).toBe('POST');
  });

  it('opens the addresses of a message without the punctuation around them', () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const html = sanitizer.sanitize(1, new MentionHighlightPipe(sanitizer).transform('mira (https://www.a.test/x?a=1&b="><b>), @leo', 'ana'))!;
    expect(html).toContain('<a href="https://www.a.test/x?a=1&amp;b=" target="_blank" rel="noopener noreferrer">a.test/x?a=1&amp;b=</a>&quot;&gt;&lt;b&gt;)');
    expect(html).toContain('<span class="mention">@leo</span>');
    expect(new MentionHighlightPipe(sanitizer).transform('javascript:alert(1)').toString()).not.toContain('<a ');
  });

  it('highlights mentions without letting a message write HTML', () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const html = new MentionHighlightPipe(sanitizer).transform('<img onerror=x> & @ana @leo', 'ana');
    expect(sanitizer.sanitize(1, html)).toBe('&lt;img onerror=x&gt; &amp; <span class="mention mention-self">@ana</span> <span class="mention">@leo</span>');
  });
});
