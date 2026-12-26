import { BehaviorSubject, of, throwError } from 'rxjs';
import { HomeComponent } from './home.component';

describe('HomeComponent actions', () => {
  let auth: any;
  let music: any;
  let router: any;
  let translate: any;
  let home: HomeComponent;

  beforeEach(() => {
    auth = { currentUser$: new BehaviorSubject({ role: 'ADMIN' }), getAvatarUrl: () => 'a.png', isAdmin: () => true, hasNasAccess: () => true,
      logout: jasmine.createSpy(), uploadAvatar: jasmine.createSpy().and.returnValue(of({})), removeAvatar: jasmine.createSpy().and.returnValue(of({})) };
    music = { getRandomTracks: () => of([{ path: 'x' }]), nowPlayingPanelOpen: false };
    router = { navigate: jasmine.createSpy() };
    translate = { instant: (k: string) => k, use: jasmine.createSpy() };
    home = new HomeComponent(translate, auth, router, { unreadCount$: of(4) } as any, music);
  });
  afterEach(() => home.ngOnDestroy());

  it('shows some songs of the library, and nothing if they fail', () => {
    home.ngOnInit();
    expect(home.randomTracks.length).toBe(1);
    expect(home.unreadCount).toBe(4);
    music.getRandomTracks = () => throwError(() => new Error('down'));
    expect(() => home.ngOnInit()).not.toThrow();
  });

  it('knows the badge of each role', () => {
    expect([home.isAdmin, home.getRoleBadgeClass()] as any[]).toEqual([true, 'badge-admin']);
    auth.currentUser$.next({ role: 'NAS_USER' });
    expect(home.getRoleBadgeClass()).toBe('badge-nas');
    auth.currentUser$.next(null);
    expect(home.getRoleBadgeClass()).toBe('badge-basic');
  });

  it('opens the Windows desktop only on a big enough screen', () => {
    const alert = spyOn(window, 'alert');
    const width = spyOnProperty(window, 'innerWidth').and.returnValue(500);
    home.openWindowsMode();
    expect(alert).toHaveBeenCalled();
    expect(music.nowPlayingPanelOpen).toBeFalse();
    width.and.returnValue(1400);
    home.openWindowsMode();
    expect(music.nowPlayingPanelOpen).toBeTrue();
  });

  it('changes the language and leaves the session', () => {
    const before = localStorage.getItem('language');
    home.changeLanguage('en');
    expect(localStorage.getItem('language')).toBe('en');
    if (before === null) localStorage.removeItem('language'); else localStorage.setItem('language', before);
    home.logout();
    expect(auth.logout).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
    home.toggleMenu(); home.onEscape();
    expect(home.menuOpen).toBeFalse();
  });

  it('accepts only small pictures and explains the rest', () => {
    const pick = (type?: string, size = 1) => {
      const file = new File(['x'], 'a', { type });
      Object.defineProperty(file, 'size', { value: size });
      home.onAvatarFileSelected({ target: { files: type ? [file] : [], value: 'x' } } as any);
    };
    pick();
    pick('text/plain');
    expect(home.avatarError).toBe('HOME.AVATAR_ERROR_TYPE');
    pick('image/png', 6 * 1024 * 1024);
    expect(home.avatarError).toBe('HOME.AVATAR_ERROR_SIZE');
    expect(auth.uploadAvatar).not.toHaveBeenCalled();
    pick('image/png');
    expect([home.avatarError, home.avatarLoading] as any[]).toEqual(['', false]);
    auth.uploadAvatar.and.returnValue(throwError(() => ({})));
    pick('image/png');
    expect(home.avatarError).toBe('HOME.AVATAR_ERROR_UPLOAD');
    const click = jasmine.createSpy();
    home.avatarInput = { nativeElement: { click } } as any;
    home.openAvatarPicker();
    expect(click).toHaveBeenCalled();
  });

  it('removes the picture when confirmed', () => {
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    home.removeAvatar();
    expect(auth.removeAvatar).not.toHaveBeenCalled();
    ask.and.returnValue(true);
    home.removeAvatar();
    auth.removeAvatar.and.returnValue(throwError(() => new Error('down')));
    home.removeAvatar();
    expect(home.avatarLoading).toBeFalse();
    const image = document.createElement('img');
    home.onCoverLoaded({ target: image } as any); home.onCoverError({ target: image } as any);
    expect([image.className, image.style.display]).toEqual(['loaded', 'none']);
  });
});
