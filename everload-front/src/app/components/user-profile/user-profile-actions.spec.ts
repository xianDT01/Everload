import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { UserProfileComponent } from './user-profile.component';

describe('UserProfileComponent actions', () => {
  let http: any;
  let auth: any;
  let music: any;
  let page: UserProfileComponent;
  const down = () => throwError(() => new Error('down'));
  const data = (extra: object = {}) => ({ id: 1, username: 'ana maria', email: 'a@example.com', role: 'ADMIN', avatarUrl: '/api/a.png', ...extra });

  beforeEach(() => {
    http = { get: jasmine.createSpy().and.returnValue(of(data())), put: jasmine.createSpy() };
    auth = { uploadAvatar: jasmine.createSpy(), removeAvatar: jasmine.createSpy(), updateStoredUser: jasmine.createSpy(), updateToken: jasmine.createSpy() };
    music = { favoriteChanges$: new Subject(), mainPlayer: { state$: new BehaviorSubject<any>({ currentTrack: null, pathId: null }), seek: jasmine.createSpy(), setVolume: jasmine.createSpy() },
      checkFavorite: jasmine.createSpy().and.returnValue(of({ isFavorite: true })), toggleFavorite: jasmine.createSpy(),
      hasCoverToShow: () => true, getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}` };
    page = new UserProfileComponent(http, auth, { backendUrl: 'http://back' } as any, { navigate: jasmine.createSpy() } as any, { instant: (k: string) => k } as any,
      { accept: () => undefined, style$: { value: null } } as any, music);
    page.ngOnInit();
  });
  afterEach(() => page.ngOnDestroy());

  it('draws the initials, the picture and the badge', () => {
    expect([page.initials, page.avatarUrl, page.getRoleBadge()] as any[]).toEqual(['AM', 'http://back/api/a.png', 'badge-admin']);
    page.profile = data({ username: 'leo', avatarUrl: 'https://img/x.png', role: 'NAS_USER' }) as any;
    expect([page.initials, page.avatarUrl, page.getRoleBadge()] as any[]).toEqual(['LE', 'https://img/x.png', 'badge-nas']);
    page.profile = null;
    expect([page.initials, page.avatarUrl, page.getRoleBadge()] as any[]).toEqual(['?', null, 'badge-basic']);
    http.get.and.returnValue(down());
    page.loadProfile();
    expect(page.profileError).toBe('PROFILE.ERROR_LOAD');
    page.scrollTo('datos');
    expect(page.activeSection).toBe('datos');
    page.goBack();
    expect((page as any).router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('previews the song that plays and marks it, not the next one', () => {
    expect([page.trackTitle, page.trackArtist, page.coverUrl] as any[]).toEqual(['Everload', 'PROFILE.NO_PLAYBACK', null]);
    page.likePreview();
    expect(music.toggleFavorite).not.toHaveBeenCalled();
    music.mainPlayer.state$.next({ currentTrack: { path: 'a', name: 'A' }, pathId: 2 });
    expect([page.trackTitle, page.trackArtist, page.coverUrl, page.previewLiked] as any[]).toEqual(['A', 'MUSIC.UNKNOWN_ARTIST', '2/a', true]);
    const answer = new Subject<any>();
    music.toggleFavorite.and.returnValue(answer);
    page.likePreview(); page.likePreview();
    expect(music.toggleFavorite).toHaveBeenCalledOnceWith('a', 'A', '', '', 2);
    music.checkFavorite.and.returnValue(down());
    music.mainPlayer.state$.next({ currentTrack: { path: 'b' }, pathId: 2 });
    answer.next({ isFavorite: true });
    expect([page.previewLiked, page.liking]).toEqual([false, false]);
    music.toggleFavorite.and.returnValue(down());
    page.likePreview();
    expect(page.playbackError).toBe('PROFILE.PLAYBACK_ERROR');
    page.seekPreview({ target: { value: '9' } } as any); page.volumePreview({ target: { value: '0.2' } } as any);
    expect(music.mainPlayer.seek).toHaveBeenCalledWith(9);
    expect(music.mainPlayer.setVolume).toHaveBeenCalledWith(0.2);
    expect(page.previewTime(65)).toBe('1:05');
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
