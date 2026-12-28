import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { SetupComponent } from './setup.component';
import { SetupService } from '../../services/setup.service';
import { AuthService } from '../../services/auth.service';

describe('First-run wizard', () => {
  let fixture: ComponentFixture<SetupComponent>;
  let component: SetupComponent;
  let api: any, auth: any, router: any;
  const config = { libraries: [], services: { spotify: false, youtube: false, acoustid: false } };
  const inaccessible = { root: '/app/nas_storage', relativePath: '', readable: false, writable: false, folders: [], songs: 0, moreFolders: false };
  const tested = { problem: null, readable: true, writable: true, songs: 12, folders: 2, complete: true, freeBytes: 1, sample: 'Disco/01 - Mi_canción.mp3', user: 10001 };

  beforeEach(async () => {
    sessionStorage.removeItem('everload_setup_step');
    api = {
      status: jasmine.createSpy().and.returnValue(of({ required: true })),
      configuration: jasmine.createSpy().and.returnValue(of(config)),
      storage: jasmine.createSpy().and.returnValue(of(inaccessible)),
      testStorage: jasmine.createSpy().and.returnValue(of(tested)),
      songUrl: jasmine.createSpy().and.returnValue('data:audio/wav;base64,'),
      library: jasmine.createSpy().and.returnValue(of({ id: 1, name: 'Music', readable: true, writable: false })),
      save: jasmine.createSpy().and.returnValue(of({ status: 'saved' })),
      verify: jasmine.createSpy().and.returnValue(of({ status: 'verified' }))
    };
    auth = {
      currentUser$: new BehaviorSubject(null), isLoggedIn: jasmine.createSpy().and.returnValue(false),
      isAdmin: jasmine.createSpy().and.returnValue(false), getCurrentUser: () => ({ username: 'owner' }), getToken: () => 'token',
      createAdministrator: jasmine.createSpy().and.returnValue(of({ username: 'owner', role: 'ADMIN' }))
    };
    router = { navigateByUrl: jasmine.createSpy().and.returnValue(Promise.resolve(true)) };
    await TestBed.configureTestingModule({
      imports: [SetupComponent, TranslateModule.forRoot()],
      providers: [{ provide: SetupService, useValue: api }, { provide: AuthService, useValue: auth }, { provide: Router, useValue: router }]
    }).compileComponents();
    fixture = TestBed.createComponent(SetupComponent); component = fixture.componentInstance;
  });
  async function start() { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); }
  function validForm() { component.form.setValue({ code: 'one-use-code', username: 'owner', email: 'owner@example.com', password: 'valid-password-123', confirmation: 'valid-password-123' }); }
  afterEach(() => { sessionStorage.removeItem('everload_setup_step'); });

  it('starts with no prefilled administrator credentials', async () => {
    await start(); expect(component.step).toBe(1); expect(component.form.controls.password.value).toBe('');
    component.start(); fixture.detectChanges(); expect(fixture.nativeElement.querySelector('#setup-code')).toBeTruthy();
  });
  it('does not send mismatching passwords', async () => {
    await start(); validForm(); component.form.controls.confirmation.setValue('not-the-same'); await component.createAdmin();
    expect(auth.createAdministrator).not.toHaveBeenCalled(); expect(component.fieldError('confirmation')).toBeTrue();
  });
  it('requires a valid email before creating the account', async () => {
    await start(); validForm();
    for (const email of ['', 'invalid-address']) {
      component.form.controls.email.setValue(email); await component.createAdmin();
      expect(component.fieldError('email')).toBeTrue();
    }
    expect(auth.createAdministrator).not.toHaveBeenCalled();
  });
  it('keeps registration open when the email is already in use', async () => {
    await start(); validForm();
    auth.createAdministrator.and.returnValue(throwError(() => ({ status: 409, error: { error: 'SETUP_EMAIL' } })));
    await component.createAdmin(); expect(component.closed).toBeFalse(); expect(component.error).toBe('SETUP_EMAIL');
  });
  it('opens code instructions without submitting or clearing the form', async () => {
    await start(); component.start(); validForm(); fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('[aria-controls="code-help"]') as HTMLButtonElement;
    expect(button.getAttribute('aria-expanded')).toBe('false'); button.click(); fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.querySelector('#code-help').hidden).toBeFalse();
    expect(fixture.nativeElement.querySelector('#code-help').textContent).toContain('docker compose exec');
    expect(component.form.controls.email.value).toBe('owner@example.com');
    expect(auth.createAdministrator).not.toHaveBeenCalled();
  });
  it('provides independent help and safe official links for all integrations', async () => {
    await start(); component.go(4); fixture.detectChanges();
    for (const service of component.services) {
      const button = fixture.nativeElement.querySelector(`[aria-controls="service-help-${service.id}"]`) as HTMLButtonElement;
      button.click(); fixture.detectChanges();
      const help = fixture.nativeElement.querySelector(`#service-help-${service.id}`) as HTMLElement;
      expect(help.hidden).toBeFalse(); expect(help.querySelectorAll('li').length).toBe(3);
      const links = help.querySelectorAll('a'); expect(links.length).toBe(2);
      links.forEach(link => { expect(link.href).toMatch(/^https:\/\//); expect(link.rel).toContain('noopener'); });
      button.click(); fixture.detectChanges(); expect(help.hidden).toBeTrue();
    }
    expect(api.save).not.toHaveBeenCalled(); expect(api.verify).not.toHaveBeenCalled();
  });
  it('creates the account and proceeds even with no NAS mounted', async () => {
    await start(); validForm(); await component.createAdmin(); fixture.detectChanges();
    await fixture.whenStable(); fixture.detectChanges();
    expect(component.step).toBe(3); expect(component.folder?.readable).toBeFalse();
    expect(component.form.controls.code.value).toBe(''); expect(component.form.controls.password.value).toBe('');
    expect(fixture.nativeElement.querySelector('app-folder-picker .guide')).toBeTruthy();
  });
  it('can finish with neither a library nor API keys', async () => {
    await start(); component.go(4); await component.summary();
    auth.isLoggedIn.and.returnValue(true); component.enter();
    expect(api.library).not.toHaveBeenCalled(); expect(api.save).not.toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  });
  it('never offers EverWave and opens the Home even with an accessible library', async () => {
    await start(); component.libraries = [{ id: 1, name: 'Music', path: '/app/nas_storage', readable: true, writable: true }];
    component.go(5); fixture.detectChanges(); auth.isLoggedIn.and.returnValue(true); component.enter();
    expect(fixture.nativeElement.textContent).not.toContain('EverWave');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  });
  it('cannot go back to first-admin creation after success', async () => {
    await start(); component.go(3); component.go(2); expect(component.step).toBe(3);
  });
  it('closes an already claimed installation in a second tab', async () => {
    api.status.and.returnValue(of({ required: false })); await start(); expect(component.closed).toBeTrue();
    expect(fixture.nativeElement.querySelector('#setup-code')).toBeNull();
  });
  it('resumes optional steps on reload only for the signed-in admin', async () => {
    sessionStorage.setItem('everload_setup_step', '3');
    api.status.and.returnValue(of({ required: false })); auth.isLoggedIn.and.returnValue(true); auth.isAdmin.and.returnValue(true);
    await start(); expect(component.step).toBe(3); expect(component.closed).toBeFalse();
  });
  it('requires login instead of reopening registration when the session is lost', async () => {
    await start(); component.go(3); auth.currentUser$.next(null); fixture.detectChanges();
    expect(component.closed).toBeTrue(); component.enter(); expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
  });
  it('handles another client having claimed the installation before submit', async () => {
    await start(); validForm(); auth.createAdministrator.and.returnValue(throwError(() => ({ status: 409, error: { error: 'SETUP_CLOSED' } })));
    await component.createAdmin(); expect(component.closed).toBeTrue();
  });
  it('ignores duplicate clicks while account creation is pending', async () => {
    await start(); validForm(); const pending = new Subject<any>(); auth.createAdministrator.and.returnValue(pending);
    const first = component.createAdmin(); await component.createAdmin(); expect(auth.createAdministrator).toHaveBeenCalledTimes(1);
    pending.next({}); pending.complete(); await first;
  });
  it('saves the chosen folder under its own name and prepares a first song', async () => {
    await start(); component.go(3);
    component.onFolder({ path: 'Rock', name: 'Rock', readable: true, test: null }); expect(component.name).toBe('Rock');
    await component.saveLibrary();
    expect(api.testStorage).toHaveBeenCalledWith('Rock'); expect(api.library).toHaveBeenCalledWith('Rock', 'Rock');
    expect(component.step).toBe(4); expect(component.songs).toBe(12);
    expect(component.firstSong).toEqual({ pathId: 1, path: 'Disco/01 - Mi_canción.mp3', title: 'Mi canción' });
  });
  it('keeps a name written by hand when another folder is chosen', async () => {
    await start(); component.name = 'La mía'; component.onName();
    component.onFolder({ path: 'Jazz', name: 'Jazz', readable: true, test: null }); expect(component.name).toBe('La mía');
  });
  it('does not save an unreadable folder nor repeat a name', async () => {
    await start(); component.go(3);
    component.onFolder({ path: '', name: 'X', readable: false, test: null }); await component.saveLibrary();
    component.libraries = [{ id: 1, name: 'Rock', path: '/app/nas_storage/Rock', readable: true, writable: true }];
    component.onFolder({ path: 'Rock', name: 'Rock', readable: true, test: null }); await component.saveLibrary();
    expect(component.error).toBe('LIBRARY_NAME_TAKEN');
    api.testStorage.and.returnValue(of({ ...tested, problem: 'NO_READ', readable: false })); component.name = 'Otra'; await component.saveLibrary();
    expect(component.error).toBe('LIBRARY_FAILED'); expect(api.library).not.toHaveBeenCalled();
  });
  it('plays the first song only when asked and stops it on leaving', async () => {
    await start(); component.go(5); component.firstSong = { pathId: 1, path: 'a.mp3', title: 'a' };
    const play = spyOn(HTMLMediaElement.prototype, 'play').and.returnValue(Promise.resolve());
    const pause = spyOn(HTMLMediaElement.prototype, 'pause');
    fixture.detectChanges(); expect(play).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('.needle').click(); await fixture.whenStable();
    expect(play).toHaveBeenCalledTimes(1); expect(component.playing).toBeTruthy();
    component.enter(); expect(pause).toHaveBeenCalled(); expect(component.playing).toBeNull();
    play.and.returnValue(Promise.reject(new Error('no'))); await component.dropNeedle(); expect(component.playFailed).toBeTrue();
  });
  it('suggests a strong password and fills both fields', async () => {
    await start(); component.suggestPassword(); const { password, confirmation } = component.form.getRawValue();
    expect(password).toMatch(/^[a-zA-Z2-9]{5}(-[a-zA-Z2-9]{5}){3}$/); expect(confirmation).toBe(password);
    expect(component.passwordScore).toBe(3); expect(component.form.controls.password.valid).toBeTrue();
    component.form.controls.password.setValue('corta'); expect(component.passwordScore).toBe(1);
    component.form.controls.password.setValue('aaaaaaaaaaaaaaaaaaaa'); expect(component.passwordScore).toBe(1);
  });
  it('applies and remembers the chosen colour', async () => {
    const before = localStorage.getItem('modern_theme');
    await start(); component.setTheme('nord'); fixture.detectChanges();
    expect(fixture.nativeElement.classList).toContain('theme-nord'); expect(localStorage.getItem('modern_theme')).toBe('nord');
    if (before) localStorage.setItem('modern_theme', before); else localStorage.removeItem('modern_theme');
  });
  it('lights a lamp of the turntable for each connected service', async () => {
    api.configuration.and.returnValue(of({ ...config, services: { spotify: true, youtube: false, acoustid: false } }));
    await start(); expect(component.lights.some(light => light.on)).toBeFalse();
    validForm(); await component.createAdmin(); expect(component.lights.filter(light => light.on).map(light => light.name)).toEqual(['Spotify']);
  });
  it('reports saving separately from credential verification', async () => {
    await start(); const service = component.services[0]; service.fields.forEach(field => field.value = 'test-only');
    api.verify.and.returnValue(of({ status: 'failed' })); await component.saveService(service, true);
    expect(service.configured).toBeTrue(); expect(service.state).toBe('failed'); expect(service.fields.every(field => !field.value)).toBeTrue();
    await component.finishServices(); expect(component.step).toBe(5);
  });
  it('does not pretend AcoustID has an isolated key verification', async () => {
    await start(); const service = component.services[2]; service.fields[0].value = 'test-only';
    await component.saveService(service, true); expect(api.verify).not.toHaveBeenCalled(); expect(service.state).toBe('saved');
  });
  it('moves focus to the heading of each new step', fakeAsync(() => {
    fixture.detectChanges(); tick(); fixture.detectChanges();
    component.start(); fixture.detectChanges(); tick();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.setup-card h1'));
  }));
});
