import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { UserProfileComponent } from './user-profile.component';

describe('UserProfileComponent actions', () => {
  let http: any;
  let auth: any;
  let music: any;
  let page: UserProfileComponent;
  const down = () => throwError(() => new Error('down'));
  const data = (extra: object = {}) => ({ id: 1, username: 'ana maria', email: 'a@example.com', role: 'ADMIN', avatarUrl: '/api/a.png', ...extra });

  const session = (id: number, current = false) => ({ id, device: 'okhttp/4', createdAt: '', lastUsedAt: new Date().toISOString(), current });
  let sessions: any[];
  let translate: any;

  beforeEach(() => {
    localStorage.removeItem('everload_notices');
    sessions = [session(2), session(1, true), session(3)];
    http = { get: jasmine.createSpy().and.callFake((url: string) => of(url.endsWith('/sessions') ? sessions : data())), put: jasmine.createSpy(), delete: jasmine.createSpy() };
    auth = { uploadAvatar: jasmine.createSpy(), removeAvatar: jasmine.createSpy(), updateStoredUser: jasmine.createSpy(), updateToken: jasmine.createSpy() };
    music = { mainPlayer: { state$: new BehaviorSubject<any>({ currentTrack: null, pathId: null }) }, hasCoverToShow: () => true, getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}` };
    translate = { instant: (k: string) => k, use: jasmine.createSpy() };
    page = new UserProfileComponent(http, auth, { backendUrl: 'http://back' } as any, translate, { accept: () => undefined, style$: { value: null } } as any, music);
    page.ngOnInit();
  });
  afterEach(() => { page.ngOnDestroy(); localStorage.removeItem('everload_notices'); localStorage.removeItem('chat_theme'); localStorage.removeItem('language'); });

  it('draws the initials, the picture, the role and since when', () => {
    expect([page.initials, page.avatarUrl, page.roleLabel, page.since] as any[]).toEqual(['AM', 'http://back/api/a.png', 'PROFILE.ROLE_ADMIN', '']);
    page.language = 'es';
    page.profile = data({ username: 'leo', avatarUrl: 'https://img/x.png', role: 'NAS_USER', createdAt: '2026-03-04T10:00:00' }) as any;
    expect([page.initials, page.avatarUrl, page.roleLabel, page.since] as any[]).toEqual(['LE', 'https://img/x.png', 'PROFILE.ROLE_NAS', 'marzo de 2026']);
    page.profile = null;
    expect([page.initials, page.avatarUrl, page.roleLabel] as any[]).toEqual(['?', null, 'PROFILE.ROLE_BASIC']);
    http.get.and.returnValue(down());
    page.loadProfile();
    expect(page.profileError).toBe('PROFILE.ERROR_LOAD');
  });

  it('shows the song that plays', () => {
    expect([page.trackTitle, page.trackArtist, page.coverUrl] as any[]).toEqual(['Everload', 'PROFILE.NO_PLAYBACK', null]);
    page.coverFailed = true;
    music.mainPlayer.state$.next({ currentTrack: { path: 'a', name: 'A' }, pathId: 2 });
    expect([page.trackTitle, page.trackArtist, page.coverUrl] as any[]).toEqual(['A', 'MUSIC.UNKNOWN_ARTIST', '2/a']);
  });

  it('lists the open sessions, this one first, and closes them', () => {
    expect(page.sessions!.map(one => one.id)).toEqual([1, 2, 3]);
    const answer = new Subject<any>();
    http.delete.and.returnValue(answer);
    page.closeSession(page.sessions![1]); page.closeSession(page.sessions![2]);
    expect(http.delete).toHaveBeenCalledOnceWith('http://back/api/user/profile/sessions/2');
    answer.next(null);
    expect(page.sessions!.map(one => one.id)).toEqual([1, 3]);
    http.delete.and.returnValue(of(null));
    page.closeSession();
    expect(http.delete).toHaveBeenCalledWith('http://back/api/user/profile/sessions');
    expect([page.sessions!.length, page.hasOthers]).toEqual([1, false]);
    http.delete.and.returnValue(down());
    page.closeSession();
    expect([page.sessionsError, page.closing, page.sessions!.length] as any[]).toEqual([true, false, 3]);
    http.get.and.returnValue(down()); page.loadSessions();
    expect(page.sessions).toEqual([]);
  });

  it('describes each session', () => {
    page.language = 'es';
    const ago = (minutes: number) => page.lastUsed({ ...session(1), lastUsedAt: new Date(Date.now() - minutes * 60_000).toISOString() });
    expect([ago(3), ago(20), ago(130), ago(2900)]).toEqual(['PROFILE.JUST_NOW', 'hace 20 minutos', 'hace 2 horas', 'hace 2 días']);
    expect([page.deviceName(session(1)), page.deviceIcon(session(1))]).toEqual(['PROFILE.DEVICE_APP', 'smartphone']);
    expect([page.deviceName({ ...session(1), device: 'Windows Chrome/1' }), page.deviceName({ ...session(1), device: null }), page.deviceIcon({ ...session(1), device: null })])
      .toEqual(['PROFILE.DEVICE_ON', 'PROFILE.DEVICE_UNKNOWN', 'desktop_windows']);
  });

  it('keeps the language, the colour of the chat and the notices of this device', () => {
    page.setLanguage('gl'); page.setColor('discord'); page.toggleNotice('chat', false); page.setNotice({ from: '22:00' });
    expect(translate.use).toHaveBeenCalledOnceWith('gl');
    expect([localStorage.getItem('language'), localStorage.getItem('chat_theme'), page.color.id]).toEqual(['gl', 'discord', 'discord']);
    expect(JSON.parse(localStorage.getItem('everload_notices')!)).toEqual(jasmine.objectContaining({ chat: false, rooms: true, from: '22:00' }));
  });

  it('leaves the changes that were not saved', () => {
    page.edit(); page.editUsername = 'x'; page.edit(); page.edit();
    expect([page.editing, page.editUsername] as any[]).toEqual([true, 'ana maria']);
    page.open('seguridad');
    expect([page.editing, page.activeSection] as any[]).toEqual([false, 'seguridad']);
  });

  it('checks the details before saving them', () => {
    page.editUsername = ' ';
    page.saveProfile();
    expect(page.profileError).toBe('PROFILE.ERROR_USERNAME_EMAIL_REQUIRED');
    expect(http.put).not.toHaveBeenCalled();
    page.editUsername = 'new';
    http.put.and.returnValue(down());
    page.saveProfile();
    expect([page.profileError, page.savingProfile] as any[]).toEqual(['PROFILE.ERROR_UPDATE', false]);
  });

  it('checks the password before changing it', () => {
    const attempt = (current: string, next: string, again: string) => {
      page.currentPassword = current; page.newPassword = next; page.confirmPassword = again; page.changePassword(); return page.passwordError;
    };
    expect(attempt('', 'x', 'x')).toBe('PROFILE.ERROR_ALL_FIELDS_REQUIRED');
    expect(attempt('a', 'abcdef', 'other')).toBe('PROFILE.ERROR_PASSWORDS_MISMATCH');
    expect(attempt('a', 'abc', 'abc')).toBe('PROFILE.ERROR_PASSWORD_MIN_LENGTH');
    expect(http.put).not.toHaveBeenCalled();
    http.put.and.returnValue(down());
    expect(attempt('a', 'abcdef', 'abcdef')).toBe('PROFILE.ERROR_PASSWORD_UPDATE');
    http.put.and.returnValue(of({}));
    expect(attempt('a', 'abcdef', 'abcdef')).toBe('');
    expect(page.newPassword).toBe('');
  });

  it('changes and removes the picture', () => {
    const input: any = { files: [], value: 'x', click: jasmine.createSpy() };
    page.avatarInput = { nativeElement: input };
    page.openAvatarPicker();
    expect(input.click).toHaveBeenCalled();
    page.onAvatarFileSelected({ target: input } as any);
    expect(auth.uploadAvatar).not.toHaveBeenCalled();
    input.files = [new File(['x'], 'a.png')];
    auth.uploadAvatar.and.returnValue(of({ avatarUrl: 'https://img/n.png' }));
    page.onAvatarFileSelected({ target: input } as any);
    expect([page.avatarUrl, input.value]).toEqual(['https://img/n.png', '']);
    auth.uploadAvatar.and.returnValue(down());
    page.onAvatarFileSelected({ target: input } as any);
    expect(page.avatarError).toBe('PROFILE.ERROR_AVATAR_UPLOAD');
    auth.removeAvatar.and.returnValue(of({}));
    page.removeAvatar();
    expect(page.avatarUrl).toBeNull();
    auth.removeAvatar.and.returnValue(down());
    page.removeAvatar();
    expect([page.avatarError, page.avatarLoading] as any[]).toEqual(['PROFILE.ERROR_AVATAR_REMOVE', false]);
  });
});
