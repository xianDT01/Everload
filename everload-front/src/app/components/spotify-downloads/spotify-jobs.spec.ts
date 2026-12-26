import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { SpotifyDownloadsComponent } from './spotify-downloads.component';

describe('Spotify list downloads', () => {
  let http: any;
  let toast: jasmine.Spy;
  let page: SpotifyDownloadsComponent;
  let polls: any[];
  let file: any;
  let saved: string[];
  const track = (url: string | null = 'https://youtube.com/watch?v=abc'): any => ({ title: 'T', youtubeUrl: url, status: 'idle', progress: 0 });

  beforeEach(() => {
    saved = []; polls = [];
    file = of(new HttpResponse({ body: new Blob(['x']), headers: new HttpHeaders({ 'content-disposition': "attachment; filename*=UTF-8''A%20song.mp3" }) }));
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { saved.push(this.download); });
    toast = jasmine.createSpy();
    http = {
      post: jasmine.createSpy().and.returnValue(of({ jobId: 'j', progress: 5 })),
      get: jasmine.createSpy().and.callFake((url: string) => url.endsWith('/file') ? file : polls.length > 1 ? polls.shift() : polls[0])
    };
    page = new SpotifyDownloadsComponent(http, { run: (f: () => void) => f() } as any, { instant: (k: string) => k } as any,
      { hasNasAccess: () => true } as any, { backendUrl: '' } as any, { showToast: toast } as any);
  });

  it('waits for the server and saves the song with its name', fakeAsync(() => {
    polls = [of({ status: 'RUNNING', progress: 99 }), of({ status: 'DONE', jobId: 'j', progress: 100 })];
    const t = track();
    page.descargarCancion(t);
    expect([t.status, t.progress]).toEqual(['downloading', 94]);
    tick(2500);
    expect([t.status, t.progress, t.filename]).toEqual(['completed', 100, 'A song.mp3']);
    expect(saved).toEqual(['A song.mp3']);
    tick(10000);
    expect(http.get).toHaveBeenCalledTimes(3);
  }));

  it('explains each failure and can try again', fakeAsync(() => {
    const t = track();
    http.post.and.returnValue(throwError(() => ({ error: { error: 'Busy' } })));
    page.descargarCancion(t);
    expect([t.status, t.error]).toEqual(['failed', 'Busy']);

    http.post.and.returnValue(of({ jobId: 'j' }));
    polls = [of({ status: 'RUNNING' }), of({ status: 'ERROR', error: 'No audio' })];
    page.reintentarCancion(t);
    tick(2500);
    expect(t.error).toBe('No audio');

    polls = [throwError(() => ({ status: 404 }))];
    page.reintentarCancion(t);
    tick(2500);
    expect(t.status).toBe('downloading');
    tick(2500);
    expect(t.error).toContain('reinició');

    polls = [of({ status: 'RUNNING' }), of({ status: 'DONE', jobId: 'j' })];
    file = throwError(() => ({ status: 410 }));
    page.reintentarCancion(t);
    tick(2500);
    expect(t.error).toContain('410');
    expect(toast).toHaveBeenCalledTimes(4);
  }));

  it('gives up on a download that never ends', fakeAsync(() => {
    polls = [of({ status: 'RUNNING' })];
    const t = track();
    page.descargarCancion(t);
    tick(480 * 2500);
    expect(t.error).toContain('demasiado');
  }));

  it('skips songs without a video', () => {
    page.descargarCancion(track(null)); page.descargarCancion(track('nonsense')); page.descargarCancion(track('https://youtube.com/'));
    expect(http.post).not.toHaveBeenCalled();
    expect(page.hasNasAccess).toBeTrue();
    expect(page.resultado).toBe(page.tracks);
  });
});
