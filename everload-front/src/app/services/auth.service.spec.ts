import { HttpClient } from '@angular/common/http';
import { AuthService } from './auth.service';
import { ApiBaseService } from './api-base.service';

describe('AuthService live account role', () => {
  let auth: AuthService;

  beforeEach(() => {
    localStorage.removeItem('auth_token');
    localStorage.setItem('auth_user', JSON.stringify({ username: 'listener', role: 'ADMIN', status: 'ACTIVE', token: '' }));
    auth = new AuthService({} as HttpClient, {} as ApiBaseService);
  });
  afterEach(() => { localStorage.removeItem('auth_user'); localStorage.removeItem('auth_token'); });

  it('updates the stored role and notifies the menu after a demotion', () => {
    const roles: string[] = [];
    const sub = auth.currentUser$.subscribe(user => { if (user) roles.push(user.role); });
    auth.synchronizeAccountRole('listener', 'NAS_USER');
    expect(auth.isAdmin()).toBeFalse();
    expect(auth.hasNasAccess()).toBeTrue();
    expect(JSON.parse(localStorage.getItem('auth_user')!).role).toBe('NAS_USER');
    expect(roles).toEqual(['ADMIN', 'NAS_USER']);
    sub.unsubscribe();
  });

  it('handles promotion and BASIC_USER without keeping administrator UI', () => {
    auth.synchronizeAccountRole('listener', 'BASIC_USER');
    expect(auth.hasNasAccess()).toBeFalse();
    auth.synchronizeAccountRole('listener', 'ADMIN');
    expect(auth.isAdmin()).toBeTrue();
  });

  it('does not emit for unchanged or invalid roles', () => {
    let emissions = 0;
    const sub = auth.currentUser$.subscribe(() => emissions++);
    auth.synchronizeAccountRole('listener', 'ADMIN');
    auth.synchronizeAccountRole('listener', 'UNKNOWN');
    expect(emissions).toBe(1);
    sub.unsubscribe();
  });

  it('ignores a delayed response for a different account', () => {
    auth.synchronizeAccountRole('other-user', 'NAS_USER');
    expect(auth.isAdmin()).toBeTrue();
  });

  it('does not restore a logged-out session from a delayed heartbeat', () => {
    auth.logout();
    auth.synchronizeAccountRole('listener', 'ADMIN');
    expect(auth.getCurrentUser()).toBeNull();
  });
});
