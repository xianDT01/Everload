import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { UserProfileComponent } from './user-profile.component';
import { AuthService } from '../../services/auth.service';
import { ApiBaseService } from '../../services/api-base.service';
import { PlayerPreferencesService } from '../../services/player-preferences.service';
import { MusicService } from '../../services/music.service';

describe('UserProfileComponent', () => {
  let http: HttpTestingController;
  let preferences: any;
  let auth: any;
  const profile = { id: 1, username: 'demo', email: 'demo@example.test', role: 'NAS_USER', status: 'ACTIVE', floatingPlayerStyle: 'bar', showLastSeen: true };
  beforeEach(async () => {
    preferences = { style$: new BehaviorSubject(null), accept: jasmine.createSpy(), save: jasmine.createSpy() };
    preferences.accept.and.callFake((style: any) => preferences.style$.next(style));
    auth = { getCurrentUser: () => profile, updateStoredUser: jasmine.createSpy(), updateToken: jasmine.createSpy(),
      uploadAvatar: jasmine.createSpy().and.returnValue(of({ avatarUrl: '/avatar.png' })), removeAvatar: jasmine.createSpy().and.returnValue(of({})) };
    await TestBed.configureTestingModule({
      declarations: [UserProfileComponent], imports: [FormsModule, MatIconModule, HttpClientTestingModule, RouterTestingModule, TranslateModule.forRoot()],
      providers: [{ provide: AuthService, useValue: auth }, { provide: ApiBaseService, useValue: { backendUrl: '' } },
        { provide: PlayerPreferencesService, useValue: preferences },
        { provide: MusicService, useValue: { mainPlayer: { state$: of({ currentTrack: null, volume: 1, duration: 0, currentTime: 0 }) } } }]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  function create() {
    const fixture = TestBed.createComponent(UserProfileComponent);
    fixture.detectChanges(); http.expectOne('/api/user/profile').flush({ ...profile }); http.expectOne('/api/user/profile/sessions').flush([]); fixture.detectChanges();
    return fixture;
  }
  const styles = (fixture: any) => [...fixture.nativeElement.querySelectorAll('.player')].map((one: any) => one.getAttribute('aria-pressed'));
  it('opens with everything of the account and the player that was chosen', () => {
    const fixture = create();
    expect(fixture.nativeElement.querySelectorAll('.card').length).toBe(5);
    expect(styles(fixture)).toEqual(['false', 'true']);
    fixture.destroy();
  });
  it('shows each part of the menu', () => {
    const fixture = create();
    const cards = fixture.componentInstance.SECTIONS.map(one => { fixture.componentInstance.open(one.id); fixture.detectChanges(); return fixture.nativeElement.querySelectorAll('.card').length; });
    expect(cards).toEqual([5, 2, 2, 1, 1, 2]);
    fixture.destroy();
  });
  it('saves the player when choosing it, once, and goes back if that fails', () => {
    const fixture = create(); const save = new Subject<any>(); preferences.save.and.returnValue(save);
    const island = fixture.nativeElement.querySelector('.player');
    island.click(); island.click(); fixture.detectChanges();
    expect(preferences.save).toHaveBeenCalledOnceWith('island');
    expect(styles(fixture)).toEqual(['true', 'false']);
    save.error(new Error('Unavailable')); fixture.detectChanges();
    expect(styles(fixture)).toEqual(['false', 'true']);
    expect(fixture.nativeElement.querySelector('.msg-error')).not.toBeNull();
    preferences.save.and.returnValue(of({ user: { floatingPlayerStyle: 'island' } }));
    island.click();
    expect([fixture.componentInstance.profile!.floatingPlayerStyle, fixture.componentInstance.playbackError] as any[]).toEqual(['island', '']);
    fixture.destroy();
  });
  it('retains account editing and token renewal', () => {
    const fixture = create(); const component = fixture.componentInstance;
    component.edit(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[autocomplete="email"]')).not.toBeNull();
    component.editUsername = 'newdemo'; component.saveProfile();
    const request = http.expectOne('/api/user/profile');
    expect(request.request.body).toEqual({ username: 'newdemo', email: 'demo@example.test' });
    request.flush({ user: { ...profile, username: 'newdemo' }, newToken: 'test-token' });
    expect(auth.updateToken).toHaveBeenCalledWith('test-token'); fixture.destroy();
  });
  it('saves at once who can see the last connection, and goes back if that fails', () => {
    const fixture = create(); const component = fixture.componentInstance;
    component.setLastSeen(false); component.setLastSeen(true);
    const request = http.expectOne('/api/user/profile'); expect(request.request.body).toEqual({ showLastSeen: false });
    request.flush({}, { status: 500, statusText: 'Failed' });
    expect([component.privacyError !== '', component.showLastSeen]).toEqual([true, true]);
    component.setLastSeen(false); http.expectOne('/api/user/profile').flush({});
    expect([component.privacyError, component.showLastSeen] as any[]).toEqual(['', false]); fixture.destroy();
  });
  it('keeps password changes and avatar uploads available', () => {
    const fixture = create(); const component = fixture.componentInstance;
    component.open('seguridad'); component.currentPassword = 'old-test'; component.newPassword = component.confirmPassword = 'new-test';
    component.changePassword(); http.expectOne('/api/user/profile/password').flush({});
    expect(component.currentPassword).toBe('');
    component.onAvatarFileSelected({ target: { files: [new File(['test'], 'photo.png', { type: 'image/png' })], value: 'photo.png' } } as any);
    expect(component.profile?.avatarUrl).toBe('/avatar.png'); fixture.destroy();
  });
});
