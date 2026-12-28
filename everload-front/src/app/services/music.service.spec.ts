import { of } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

import { MusicService } from './music.service';
import { AuthService } from './auth.service';
import { ApiBaseService } from './api-base.service';

/**
 * Covers the streaming-quality preference, stream URL construction, social
 * "save to NAS" (yt-dlp) requests and the shareReplay-based caches added to
 * MusicService this session.
 */
describe('MusicService', () => {
  const BACKEND = 'http://test-backend';

  let service: MusicService;
  let httpMock: HttpTestingController;
  let authSpy: jasmine.SpyObj<AuthService>;

  beforeEach(() => {
    localStorage.clear();

    authSpy = jasmine.createSpyObj<AuthService>('AuthService', ['getToken', 'getCurrentUser']);
    authSpy.getToken.and.returnValue('test-token');
    authSpy.getCurrentUser.and.returnValue(null);

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        MusicService,
        { provide: AuthService, useValue: authSpy },
        { provide: ApiBaseService, useValue: { backendUrl: BACKEND } as ApiBaseService },
      ],
    });

    service = TestBed.inject(MusicService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  describe('existing artwork only during playback and browsing', () => {
    it('uses the track NAS path ahead of the queue path and probes existing artwork despite stale flags', () => {
      const cover = service.getPlaybackCoverUrl({ path: 'music/a b.mp3', source: 'nas', nasPathId: 7, hasCover: false } as any, 3);
      expect(cover).toContain('pathId=7&');
      expect(cover).toContain('subPath=music%2Fa%20b.mp3');
      httpMock.expectNone(() => true);
    });

    it('resolves YouTube without a NAS path and restores YouTube Music artwork from track metadata', () => {
      expect(service.getPlaybackCoverUrl({ path: 'video123', source: 'youtube' } as any, null))
        .toBe('https://img.youtube.com/vi/video123/hqdefault.jpg');
      expect(service.getPlaybackCoverUrl({ path: 'video123', source: 'ytmusic', thumbnailUrl: 'https://example.test/known.jpg' } as any, 7))
        .toBe('https://example.test/known.jpg');
    });

    it('never sends a local audio blob or a missing NAS path to the cover API', () => {
      expect(service.getPlaybackCoverUrl({ path: 'blob:local-audio', source: 'local' } as any, 7)).toBe('');
      expect(service.getPlaybackCoverUrl({ path: 'missing.mp3', source: 'nas' } as any, null)).toBe('');
      expect(service.getPlaybackCoverUrl({ path: 'video123', source: 'ytmusic' } as any, null)).toBe('');
    });

    it('uses the refreshed authentication token and cache version for playback artwork', () => {
      const track = { path: 'song.mp3', hasCover: true } as any;
      const before = service.getPlaybackCoverUrl(track, 7);
      authSpy.getToken.and.returnValue('refreshed-token');
      service.invalidateTrackCover(7, track.path);
      const after = service.getPlaybackCoverUrl(track, 7);
      expect(after).toContain('token=refreshed-token');
      expect(after).toContain('&v=');
      expect(after).not.toBe(before);
    });
    it('does not search online for songs without embedded artwork', () => {
      const fetchSpy = spyOn(window, 'fetch');
      service.fetchCoverIfNeeded({ path: 'song.mp3', title: 'Song', artist: 'Artist', album: 'Album', hasCover: false } as any);
      expect(fetchSpy).not.toHaveBeenCalled();
      httpMock.expectNone(request => request.url.includes('album-cover'));
      expect(service.coverOverrideMap.size).toBe(0);
    });

    it('does not restore legacy Internet artwork into the NAS cover cache', () => {
      localStorage.setItem('ev_covers_v2', JSON.stringify({ 'song.mp3': 'https://example.com/old-cover.jpg' }));
      const fresh = new MusicService({} as any, authSpy, { backendUrl: BACKEND } as ApiBaseService);
      expect(fresh.coverOverrideMap.has('song.mp3')).toBeFalse();
      expect(fresh.getCoverUrlWithCache(7, 'song.mp3', 'nas')).toContain('/api/music/cover?');
    });

    it('keeps the original YouTube thumbnail URL', () => {
      expect(service.getCoverUrlWithCache(7, 'video123', 'youtube')).toBe('https://img.youtube.com/vi/video123/hqdefault.jpg');
    });
  });

  describe('complete library', () => {
    it('loads every page beyond 5000 tracks and retains indexing status from earlier pages', () => {
      let result: any;
      service.getFullLibraryOverview(7).subscribe(value => result = value);
      for (let page = 0; page < 6; page++) {
        const count = page === 5 ? 182 : 1000;
        httpMock.expectOne(`${BACKEND}/api/music/library-tracks?pathId=7&page=${page}&size=1000`).flush({
          tracks: Array.from({ length: count }, (_, i) => ({ path: `${page * 1000 + i}.mp3` })),
          hasMore: page < 5, page, indexing: page === 0
        });
      }
      expect(result.tracks.length).toBe(5182);
      expect(result.indexing).toBeTrue();
    });

    it('continues after an empty page and deduplicates paths across pages', () => {
      let result: any;
      service.getFullLibraryOverview(7).subscribe(value => result = value);
      [[], [{ path: 'song.mp3' }], [{ path: 'song.mp3' }]].forEach((tracks, page) => {
        httpMock.expectOne(`${BACKEND}/api/music/library-tracks?pathId=7&page=${page}&size=1000`).flush({
          tracks, hasMore: page < 2, page, indexing: false
        });
      });
      expect(result.tracks.length).toBe(1);
      expect(result.indexing).toBeFalse();
    });
  });

  describe('stream quality preference', () => {
    it('exposes the four quality presets with their bitrate metadata', () => {
      const values = MusicService.QUALITY_OPTIONS.map(o => o.value);
      expect(values).toEqual(['low', 'normal', 'high', 'original']);
      expect(MusicService.QUALITY_OPTIONS.find(o => o.value === 'original')?.kbps).toBe(0);
    });

    it('defaults to "original" when nothing is stored yet', () => {
      expect(service.getStreamQuality()).toBe('original');
    });

    it('persists the chosen quality to localStorage and reads it back', () => {
      service.setStreamQuality('low');

      expect(localStorage.getItem('streamQuality')).toBe('low');
      expect(service.getStreamQuality()).toBe('low');
    });
  });

  describe('getStreamUrl', () => {
    it('builds a URL carrying the auth token, encoded subPath and current quality', () => {
      service.setStreamQuality('high');

      const url = service.getStreamUrl(7, 'Artist/My Song.mp3');

      expect(url).toBe(
        `${BACKEND}/api/music/stream?pathId=7&subPath=${encodeURIComponent('Artist/My Song.mp3')}&token=test-token&quality=high`
      );
    });

    it('falls back to "original" quality in the URL when no preference is stored', () => {
      const url = service.getStreamUrl(1, 'song.mp3');

      expect(url).toContain('&quality=original');
    });

    it('requests compatible transcoding for formats that tablets cannot play reliably', () => {
      const url = service.getStreamUrl(1, 'Album/old-track.wma');

      expect(url).toContain('&quality=normal');
    });
  });

  describe('queue playback across NAS paths', () => {
    it('loads each queued track using its own NAS path id', () => {
      const load = spyOn(service.mainPlayer, 'load').and.returnValue(Promise.resolve());
      spyOn(service.mainPlayer, 'play');
      const tracks: any[] = [
        { path: 'one.mp3', nasPathId: 3, source: 'nas' },
        { path: 'two.mp3', nasPathId: 8, source: 'nas' },
      ];

      service.setQueue(3, tracks, 0);
      service.playNextMain();

      expect(load.calls.allArgs().map(args => args[1])).toEqual([3, 8]);
    });

    it('keeps the originating NAS path when advancing directly to a queued track', () => {
      const load = spyOn(service.mainPlayer, 'load').and.returnValue(Promise.resolve());
      spyOn(service.mainPlayer, 'play');
      spyOn<any>(service, 'scheduleNextPreload').and.stub();
      const tracks: any[] = [
        { path: 'one.mp3', nasPathId: 3, source: 'nas' },
        { path: 'two.mp3', nasPathId: 8, source: 'nas' }
      ];

      (service as any).advanceToTrack(3, tracks, 1);

      expect(load).toHaveBeenCalledWith(tracks[1], 8);
    });

    it('preloads the next track using that track NAS path, falling back to the queue path', () => {
      const tracks: any[] = [
        { path: 'one.mp3', nasPathId: 3 },
        { path: 'two.mp3', nasPathId: 8 },
        { path: 'three.mp3' }
      ];
      (service as any).queueSubj.next({ tracks, pathId: 3, index: 0 });

      expect((service as any).peekNextTrack()).toEqual({ track: tracks[1], pathId: 8 });
      (service as any).queueSubj.next({ tracks, pathId: 3, index: 1 });
      expect((service as any).peekNextTrack()).toEqual({ track: tracks[2], pathId: 3 });
    });

    it('restores the repeat mode itself, not only its button', () => {
      const saved = localStorage.getItem('ev_repeat');
      try {
        for (const [stored, mode] of [['one', 'one'], ['all', 'all'], ['nonsense', 'none']] as const) {
          localStorage.setItem('ev_repeat', stored);
          (service as any)._repeat = 'none';
          (service as any).repeatSubj.next('none');
          (service as any).loadPersistedState();
          let shown = ''; service.repeat$.subscribe(value => shown = value).unsubscribe();
          expect([service.repeat, shown]).toEqual([mode, mode]);
        }
      } finally { if (saved === null) localStorage.removeItem('ev_repeat'); else localStorage.setItem('ev_repeat', saved); (service as any)._repeat = 'none'; }
    });
    it('repeats the current track on its own NAS path and wraps repeat-all queues', () => {
      const tracks: any[] = [
        { path: 'one.mp3', nasPathId: 3 },
        { path: 'two.mp3', nasPathId: 8 }
      ];
      (service as any).queueSubj.next({ tracks, pathId: 3, index: 1 });
      (service as any)._repeat = 'one';
      expect((service as any).peekNextTrack()).toEqual({ track: tracks[1], pathId: 8 });

      (service as any)._repeat = 'all';
      (service as any).queueSubj.next({ tracks, pathId: 3, index: 1 });
      expect((service as any).peekNextTrack()).toEqual({ track: tracks[0], pathId: 3 });
      (service as any)._repeat = 'none';
      expect((service as any).peekNextTrack()).toBeNull();
    });

    it('lists upcoming songs in playing order and jumps without reshuffling', () => {
      const tracks = ['a', 'b', 'c'].map(name => ({ name, path: name + '.mp3' })) as any[];
      const inner = service as any;
      inner.queueSubj.next({ tracks, pathId: 1, index: 1 });
      const indexes = () => service.getUpcoming(10).map(item => item.index);
      inner._shuffle = false;
      inner._repeat = 'none';
      expect(indexes()).toEqual([2]);
      inner._repeat = 'all';
      expect(indexes()).toEqual([2, 0]);
      inner._shuffle = true;
      inner.shuffleOrder = [1, 0, 2];
      expect(indexes()).toEqual([0, 2]);
      const advance = spyOn(inner, 'advanceToTrack');
      service.playQueueIndex(2);
      service.playQueueIndex(9);
      expect(advance).toHaveBeenCalledOnceWith(1, tracks, 2);
      expect(inner.shuffleOrder).toEqual([1, 0, 2]);
    });

    describe('editing the queue', () => {
      let inner: any;
      const names = () => service.queueSnapshot.tracks.map(track => track.name).join('');
      const playing = () => service.queueSnapshot.tracks[service.queueSnapshot.index]?.name;
      const played = () => service.getPlayOrder().map(index => service.queueSnapshot.tracks[index].name).join('');
      const song = (name: string, extra = {}) => ({ name, path: name, ...extra }) as any;
      beforeEach(() => {
        inner = service as any;
        spyOn(inner, 'scheduleNextPreload');
        inner._shuffle = false;
        inner.queueSubj.next({ tracks: ['a', 'b', 'c', 'd'].map(name => song(name)), pathId: 1, index: 1 });
      });

      it('adds, moves, removes and clears around the current song', () => {
        service.enqueue(song('x'), 7, 'next');
        service.enqueue(song('y', { nasPathId: 9 }), 7, 'last');
        expect([names(), playing()]).toEqual(['abxcdy', 'b']);
        expect(service.queueSnapshot.pathId).toBe(1);
        expect([2, 5].map(i => service.queueSnapshot.tracks[i].nasPathId)).toEqual([7, 9]);
        service.moveInQueue(5, 0);
        expect([names(), playing()]).toEqual(['yabxcd', 'b']);
        service.moveInQueue(2, 4);
        expect([names(), playing()]).toEqual(['yaxcbd', 'b']);
        service.removeFromQueue(0);
        expect([names(), playing()]).toEqual(['axcbd', 'b']);
        service.clearQueue();
        expect([names(), playing()]).toEqual(['b', 'b']);
      });

      it('moves on when the current song is taken off', () => {
        spyOn(inner.mainPlayer, 'play');
        const load = spyOn(inner.mainPlayer, 'load').and.returnValue(Promise.resolve());
        inner.mainPlayer.patch({ playing: true });
        service.removeFromQueue(1);
        expect([names(), playing()]).toEqual(['acd', 'c']);
        expect(load).toHaveBeenCalledTimes(1);
      });

      it('keeps the shuffled order while editing', () => {
        inner._shuffle = true;
        inner.shuffleOrder = [1, 3, 0, 2]; // b d a c
        service.enqueue(song('x'), 1, 'next');
        expect([played(), playing()]).toEqual(['bxdac', 'b']);
        service.moveInQueue(4, 1);
        expect(played()).toBe('bcxda');
        service.removeFromQueue(service.queueSnapshot.tracks.findIndex(track => track.name === 'd'));
        expect([played(), playing()]).toEqual(['bcxa', 'b']);
        expect(service.getUpcoming(9).map(item => item.track.name).join('')).toBe('cxa');
      });

      describe('when a song is taken off the playlist it came from', () => {
        let advance: jasmine.Spy;
        const remove = (id: number) => service.removeTrackFromPlaylist(5, id).subscribe();
        beforeEach(() => {
          spyOn(inner.http, 'delete').and.returnValue(of({}));
          advance = spyOn(inner.mainPlayer, 'load').and.returnValue(Promise.resolve());
          spyOn(inner.mainPlayer, 'play');
          inner.queueSubj.next({ tracks: ['a', 'b', 'c', 'd'].map((name, i) => song(name, { playlistTrackId: i + 1 })), pathId: 1, index: 1 });
        });

        it('does not play it later, and leaves other queues alone', () => {
          const told: number[] = [];
          service.playlistTrackRemoved$.subscribe(id => told.push(id));
          remove(3); remove(99);
          expect([names(), playing(), told]).toEqual(['abd', 'b', [3, 99]] as any);
          expect(advance).not.toHaveBeenCalled();
        });

        it('moves on when it is the song that is playing', () => {
          inner.mainPlayer.patch({ playing: true });
          remove(2);
          expect([names(), playing()]).toEqual(['acd', 'c']);
          inner._shuffle = true; inner.shuffleOrder = [2, 1, 0]; // d c a
          inner.queueSubj.next({ ...service.queueSnapshot, index: 2 });
          remove(4);
          expect([names(), playing(), played()]).toEqual(['ac', 'c', 'ca']);
          expect(advance.calls.allArgs().map(([track]) => track.name)).toEqual(['c', 'c']);
        });

        it('stays paused, goes back to the start after the last song and keeps the only one', () => {
          const prepare = spyOn(inner.mainPlayer, 'prepare');
          remove(2);
          expect(prepare).toHaveBeenCalledOnceWith(jasmine.objectContaining({ name: 'c' }), 1, 0);
          remove(4); inner.mainPlayer.patch({ playing: true }); remove(3);
          expect([names(), playing()]).toEqual(['a', 'a']);
          remove(1);
          expect(names()).toBe('a');
          expect(prepare.calls.allArgs().map((args: any[]) => args[0].name)).toEqual(['c', 'a']);
          expect(advance).not.toHaveBeenCalled();
        });

        it('changes nothing in a listening room', () => {
          service.remote = {} as any;
          remove(3);
          service.remote = null;
          expect(names()).toBe('abcd');
        });
      });

      it('starts playing when the queue is empty', () => {
        inner.queueSubj.next({ tracks: [], pathId: 0, index: -1 });
        const setQueue = spyOn(service, 'setQueue');
        service.enqueue(song('x'), 7, 'last');
        expect(setQueue).toHaveBeenCalledOnceWith(7, [jasmine.objectContaining({ name: 'x' })], 0);
      });

      it('lets the sleep timer hold the end of a song', () => {
        const next = spyOn(service, 'playNextMain');
        spyOn(service, 'recordHistory');
        service.interceptTrackEnd = () => true;
        inner.mainPlayer.onTrackEnded();
        expect(next).not.toHaveBeenCalled();
        service.interceptTrackEnd = null;
        inner.mainPlayer.onTrackEnded();
        expect(next).toHaveBeenCalledTimes(1);
      });
    });

    it('follows shuffle order and wraps it only when repeat-all is enabled', () => {
      const tracks: any[] = [
        { path: 'one.mp3', nasPathId: 3 },
        { path: 'two.mp3', nasPathId: 8 },
        { path: 'three.mp3', nasPathId: 12 }
      ];
      (service as any).queueSubj.next({ tracks, pathId: 3, index: 1 });
      (service as any)._shuffle = true;
      (service as any).shuffleOrder = [1, 2, 0];

      expect((service as any).peekNextTrack()).toEqual({ track: tracks[2], pathId: 12 });
      (service as any).queueSubj.next({ tracks, pathId: 3, index: 0 });
      expect((service as any).peekNextTrack()).toBeNull();
      (service as any)._repeat = 'all';
      expect((service as any).peekNextTrack()).toEqual({ track: tracks[1], pathId: 8 });
    });
  });

  describe('yt-dlp social "save to NAS" requests', () => {
    it('queues a social media URL via POST with url/title/nasPathId/subPath as query params', () => {
      const expectedQuery = new URLSearchParams({
        url: 'https://www.facebook.com/reel/1',
        title: 'Mi video',
        nasPathId: '5',
        subPath: 'Reels',
      }).toString();

      service.ytDlpQueueUrl('https://www.facebook.com/reel/1', 'Mi video', 5, 'Reels')
        .subscribe(res => expect(res.jobId).toBe('job-123'));

      const req = httpMock.expectOne(`${BACKEND}/api/nas/ytdlp/queue-url?${expectedQuery}`);
      expect(req.request.method).toBe('POST');
      req.flush({ jobId: 'job-123' });
    });

    it('fetches job status by id', () => {
      service.ytDlpJobStatus('job-123').subscribe(job => expect(job.status).toBe('RUNNING'));

      const req = httpMock.expectOne(`${BACKEND}/api/nas/ytdlp/status/job-123`);
      expect(req.request.method).toBe('GET');
      req.flush({ jobId: 'job-123', status: 'RUNNING' });
    });
  });

  describe('getTopArtists cache', () => {
    const url = `${BACKEND}/api/library/top-artists?limit=20`;

    it('shares a single in-flight HTTP request across concurrent subscribers', () => {
      const payload = [{ artist: 'A', playCount: 3 }];
      let first: any;
      let second: any;

      service.getTopArtists().subscribe(res => first = res);
      service.getTopArtists().subscribe(res => second = res);

      httpMock.expectOne(url).flush(payload);

      expect(first).toEqual(payload);
      expect(second).toEqual(payload);
    });

    it('reuses the cached observable on a later call instead of issuing a new request', () => {
      const first = [{ artist: 'A', playCount: 3 }];
      let secondResult: any;

      service.getTopArtists().subscribe();
      httpMock.expectOne(url).flush(first);

      service.getTopArtists().subscribe(res => secondResult = res);
      httpMock.expectNone(url);

      expect(secondResult).toEqual(first);
    });

    it('issues a fresh request after invalidateTopArtistsCache()', () => {
      service.getTopArtists().subscribe();
      httpMock.expectOne(url).flush([{ artist: 'A', playCount: 1 }]);

      service.invalidateTopArtistsCache();

      let refetched: any;
      service.getTopArtists().subscribe(res => refetched = res);
      httpMock.expectOne(url).flush([{ artist: 'B', playCount: 2 }]);

      expect(refetched).toEqual([{ artist: 'B', playCount: 2 }]);
    });

    it('does not reuse one account\'s artists after switching users', () => {
      authSpy.getCurrentUser.and.returnValue({ username: 'first' } as any);
      service.getTopArtists().subscribe();
      httpMock.expectOne(url).flush([{ artist: 'First user', playCount: 4 }]);

      authSpy.getCurrentUser.and.returnValue({ username: 'second' } as any);
      let secondUser: any;
      service.getTopArtists().subscribe(result => secondUser = result);
      httpMock.expectOne(url).flush([{ artist: 'Second user', playCount: 2 }]);

      expect(secondUser).toEqual([{ artist: 'Second user', playCount: 2 }]);
    });

    it('uses a separate cache entry for each requested limit', () => {
      service.getTopArtists(20).subscribe();
      httpMock.expectOne(url).flush([]);

      service.getTopArtists(50).subscribe();
      const request = httpMock.expectOne(`${BACKEND}/api/library/top-artists?limit=50`);
      expect(request.request.method).toBe('GET');
      request.flush([]);
    });
  });

  describe('getArtistProfiles cache', () => {
    const url = `${BACKEND}/api/artists`;

    it('reuses the cached observable across calls until invalidated', () => {
      const cached = [{ id: 1, name: 'Cached Artist' }];
      let secondResult: any;
      let thirdResult: any;

      service.getArtistProfiles().subscribe();
      httpMock.expectOne(url).flush(cached);

      service.getArtistProfiles().subscribe(res => secondResult = res);
      httpMock.expectNone(url);
      expect(secondResult).toEqual(cached as any);

      service.invalidateArtistProfilesCache();

      const fresh = [{ id: 2, name: 'Fresh Artist' }];
      service.getArtistProfiles().subscribe(res => thirdResult = res);
      httpMock.expectOne(url).flush(fresh);
      expect(thirdResult).toEqual(fresh as any);
    });
  });
});
