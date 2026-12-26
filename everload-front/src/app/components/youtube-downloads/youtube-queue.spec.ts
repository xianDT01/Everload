import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { NgZone } from '@angular/core';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { HttpClient, HttpEventType } from '@angular/common/http';
import { DomSanitizer } from '@angular/platform-browser';
import { convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { YoutubeDownloadsComponent } from './youtube-downloads.component';

describe('YouTube downloads: queue, search and sharing', () => {
  const VIDEO = 'dQw4w9WgXcQ';
  let page: YoutubeDownloadsComponent;
  let http: HttpTestingController;
  let chat: any;
  let toast: jasmine.Spy;
  let deliver: jasmine.Spy;
  let alerts: jasmine.Spy;

  const create = (params: Record<string, string> = {}) => {
    const translate = { setDefaultLang: () => {}, use: () => {}, instant: (key: string) => key };
    toast = jasmine.createSpy('toast');
    chat = {
      getGroups: () => of([{ id: 1, name: 'Amigos', type: 'GROUP' }, { id: 2, name: 'Avisos', type: 'ANNOUNCEMENT' }]),
      getActiveUsers: () => of([{ username: 'Ana' }, { username: 'Eva' }]),
      sendYoutubeShare: jasmine.createSpy('share').and.returnValue(of({})),
      startPrivateChat: jasmine.createSpy('private').and.returnValue(of({ id: 9 })),
    };
    const route = { queryParamMap: of(convertToParamMap(params)) };
    page = TestBed.runInInjectionContext(() => new (YoutubeDownloadsComponent as any)(TestBed.inject(HttpClient), TestBed.inject(NgZone), translate,
      TestBed.inject(DomSanitizer), route, { showToast: toast }, chat, { backendUrl: '' }));
    deliver = spyOn<any>(page, 'triggerDownload');
    page.ngOnInit();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    http = TestBed.inject(HttpTestingController);
    alerts = spyOn(window, 'alert');
    create();
  });

  afterEach(() => { (page as any).cancelActiveDownload?.(); http.verify(); });

  const video = () => http.expectOne(request => request.url === '/api/downloadVideo');

  it('downloads videos one after another and says how each one ended', fakeAsync(() => {
    page.videoUrl = `https://youtu.be/${VIDEO}`;
    page.addToQueue('video');
    page.addToQueue('video');
    expect(page.getQueueCount()).toBe(2);
    expect(page.getQueueCount('pending')).toBe(1);
    const first = video();
    first.event({ type: HttpEventType.DownloadProgress, loaded: 5 });
    expect(page.queue[0].progress).toBe(5);
    first.event({ type: HttpEventType.DownloadProgress, loaded: 30, total: 60 });
    expect(page.queue[0].progress).toBe(50);
    first.flush(new Blob(['v']), { headers: { 'content-disposition': 'attachment; filename="Clip.mp4"' } });
    flushMicrotasks();
    expect(page.queue[0]).toEqual(jasmine.objectContaining({ status: 'completed', filename: 'Clip.mp4', progress: 100 }));
    expect(deliver).toHaveBeenCalledOnceWith(jasmine.any(Blob), 'Clip.mp4');
    video().error(new ProgressEvent('error'));
    flushMicrotasks();
    expect(page.queue[1].status).toBe('failed');
    page.retryItem(page.queue[1].id);
    video().flush(new Blob(['v']));
    flushMicrotasks();
    expect(page.queue[1]).toEqual(jasmine.objectContaining({ status: 'completed', filename: `${VIDEO}.webm`, error: undefined }));
    page.clearCompleted();
    expect(page.queue).toEqual([]);
  }));

  it('cancels a waiting item and the one that is downloading', fakeAsync(() => {
    page.videoUrl = `https://youtu.be/${VIDEO}`;
    page.addToQueue('video');
    page.addToQueue('video');
    const active = video();
    page.cancelItem(page.queue[1].id);
    page.cancelItem(page.queue[0].id);
    page.cancelItem('missing');
    page.retryItem('missing');
    flushMicrotasks();
    expect(active.cancelled).toBeTrue();
    expect(page.queue.map(item => item.status)).toEqual(['cancelled', 'cancelled']);
    expect(page.isLoading).toBeFalse();
  }));

  it('says why a song could not be started or followed', fakeAsync(() => {
    const start = () => http.expectOne(request => request.method === 'POST' && request.url === '/api/downloadMusic/jobs');
    page.videoUrl = `https://youtu.be/${VIDEO}`;
    page.addToQueue('music');
    start().flush({ error: 'Límite' }, { status: 429, statusText: 'Too Many' });
    flushMicrotasks();
    expect(page.queue[0].error).toBe('Límite');
    page.retryItem(page.queue[0].id);
    start().flush({ jobId: 'j', status: 'QUEUED', progress: 0 });
    for (let attempt = 0; attempt < 3; attempt++) {
      http.expectOne('/api/downloadMusic/jobs/j').flush(null, { status: 404, statusText: 'Not Found' });
      tick(2500);
    }
    expect(page.queue[0].error).toContain('interrumpida');
  }));

  it('opens the video of a chat link', () => {
    create({ v: VIDEO });
    expect(page.videoUrl).toBe(`https://www.youtube.com/watch?v=${VIDEO}`);
    expect(page.embedUrl).not.toBeNull();
  });

  it('searches and says when nothing was found', () => {
    const answer = () => http.expectOne(request => request.url === '/api/youtube/search');
    page.searchVideos();
    http.expectNone(request => request.url === '/api/youtube/search');
    page.searchQuery = 'song';
    page.searchVideos(); answer().flush({ items: [{ id: 1 }] });
    expect([page.searchResults.length, page.noResults]).toEqual([1, false]);
    page.searchVideos(); answer().flush({ items: [] });
    expect(page.noResults).toBeTrue();
    page.searchVideos(); answer().error(new ProgressEvent('error'));
    expect(alerts).toHaveBeenCalledOnceWith('ERROR_SEARCHING_YOUTUBE');
    page.searchQuery = ' ';
    page.searchVideos();
    expect(page.searchResults).toEqual([]);
  });

  it('queues the chosen songs of a playlist', fakeAsync(() => {
    page.videoUrl = 'https://www.youtube.com/playlist?list=PL1';
    page.onVideoUrlChange();
    http.expectOne(request => request.url === '/api/playlistVideos').flush([{ id: 'one' }, { id: 'two' }]);
    page.downloadSelectedVideos();
    expect(page.queue).toEqual([]);
    page.toggleSelectAll();
    page.toggleVideo('two');
    expect([...page.selectedVideos]).toEqual(['one']);
    page.toggleVideo('two');
    page.downloadSelectedVideos();
    expect(page.queue.map(item => [item.videoId, item.type])).toEqual([['one', 'music'], ['two', 'music']]);
    page.toggleSelectAll();
    expect(page.selectedVideos.size).toBe(0);
    http.expectOne(request => request.method === 'POST');
    page.cancelItem(page.queue[1].id);
    page.cancelItem(page.queue[0].id);
    flushMicrotasks();
    page.onVideoUrlChange();
    http.expectOne(request => request.url === '/api/playlistVideos').error(new ProgressEvent('error'));
    expect(alerts).toHaveBeenCalledWith('ERROR_LOADING_PLAYLIST');
    page.videoUrl = `https://youtu.be/${VIDEO}`;
    page.onVideoUrlChange();
    expect(page.playlistVideos).toEqual([]);
  }));

  it('names states and times', () => {
    const icons = ['pending', 'downloading', 'completed', 'failed', 'cancelled', 'other'].map(status => page.getStatusIcon(status));
    expect(new Set(icons).size).toBe(6);
    expect(page.formatTime()).toBe('');
    expect(page.formatTime(new Date(2026, 0, 1, 9, 5, 7))).toMatch(/0?9:05:07/);
    expect(page.getVideoId(`https://www.youtube.com/watch?v=${VIDEO}`)).toBe(VIDEO);
    expect(page.getVideoId('nothing')).toBeNull();
  });

  describe('sharing', () => {
    it('needs a video and leaves announcement groups out', () => {
      page.openShareModalFromUrl();
      expect(page.showShareModal).toBeFalse();
      page.videoUrl = `https://youtu.be/${VIDEO}`;
      page.openShareModalFromUrl();
      expect(page.shareGroups.map(group => group.name)).toEqual(['Amigos']);
      expect(page.filteredShareGroups.length).toBe(1);
      page.shareSearch = 'an';
      expect(page.filteredShareUsers.map(user => user.username)).toEqual(['Ana']);
      expect(page.filteredShareGroups).toEqual([]);
    });

    it('sends the video to a group and closes', fakeAsync(() => {
      page.openShareModalFromSearch({ id: { videoId: VIDEO }, snippet: { title: 'T', channelTitle: 'C', thumbnails: { high: { url: 'u' } } } });
      page.shareToGroup({ id: 1, name: 'Amigos' } as any);
      expect(chat.sendYoutubeShare).toHaveBeenCalledOnceWith(1, { videoId: VIDEO, videoTitle: 'T', thumbnailUrl: 'u', channelTitle: 'C' });
      expect(page.shareSent).toBeTrue();
      tick(1200);
      expect(page.showShareModal).toBeFalse();
      page.shareToGroup({ id: 1 } as any);
      page.shareToUser({ username: 'Ana' } as any);
      expect(chat.sendYoutubeShare).toHaveBeenCalledTimes(1);
    }));

    it('opens a private chat to share with a person and tells when it fails', fakeAsync(() => {
      page.openShareModal(VIDEO, 'T', 'u', 'C');
      page.shareToUser({ username: 'Ana' } as any);
      expect(chat.sendYoutubeShare.calls.mostRecent().args[0]).toBe(9);
      tick(1200);
      page.openShareModal(VIDEO, 'T', 'u', 'C');
      chat.sendYoutubeShare.and.returnValue(throwError(() => 0));
      page.shareToUser({ username: 'Ana' } as any);
      page.shareToGroup({ id: 1, name: 'Amigos' } as any);
      chat.startPrivateChat.and.returnValue(throwError(() => 0));
      page.shareToUser({ username: 'Ana' } as any);
      expect(toast.calls.allArgs().filter(args => args[0] === 'error').map(args => args[2]))
        .toEqual(['No se pudo compartir el vídeo', 'No se pudo compartir el vídeo', 'No se pudo abrir el chat']);
      expect(page.showShareModal).toBeTrue();
    }));
  });
});
