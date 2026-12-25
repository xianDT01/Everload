import { of, throwError } from 'rxjs';
import { AppComponent } from './app.component';

describe('AppComponent account role heartbeat', () => {
  let app: AppComponent;
  let http: any;
  let auth: any;

  beforeEach(() => {
    http = jasmine.createSpyObj('HttpClient', ['post']);
    auth = jasmine.createSpyObj('AuthService', ['synchronizeAccountRole']);
    app = new AppComponent(auth, { BASE: '' } as any, {} as any, {} as any,
      {} as any, {} as any, {} as any, http, { events: of() } as any, {} as any,
      { start: () => undefined, stop: () => undefined } as any);
  });

  it('uses the existing heartbeat to refresh account permissions', () => {
    http.post.and.returnValue(of({ username: 'listener', role: 'NAS_USER' }));
    (app as any).sendHeartbeat();
    expect(http.post).toHaveBeenCalledOnceWith('/api/presence/heartbeat', {});
    expect(auth.synchronizeAccountRole).toHaveBeenCalledOnceWith('listener', 'NAS_USER');
  });

  it('remains compatible with an older backend that returns an empty body', () => {
    http.post.and.returnValue(of(null));
    (app as any).sendHeartbeat();
    expect(auth.synchronizeAccountRole).not.toHaveBeenCalled();
  });

  it('does not change account permissions on a failed heartbeat', () => {
    http.post.and.returnValue(throwError(() => new Error('offline')));
    (app as any).sendHeartbeat();
    expect(auth.synchronizeAccountRole).not.toHaveBeenCalled();
  });
});
