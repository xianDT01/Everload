import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Observable } from 'rxjs';
import { MusicMetadataDto, MusicService, PlaybackRemote } from './music.service';
import { AuthService } from './auth.service';
import { ApiBaseService } from './api-base.service';

const HOST = 'http://test-backend';
const song = (path: string, extra: Partial<MusicMetadataDto> = {}) => ({ path, name: path, source: 'nas', ...extra } as MusicMetadataDto);
type Call = [name: string, run: (s: MusicService) => Observable<any>, method: string, url: string, body?: unknown];

describe('MusicService requests and queue', () => {
  let service: MusicService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: AuthService, useValue: { getToken: () => 'tok', getCurrentUser: () => ({ username: 'ana' }) } },
        { provide: ApiBaseService, useValue: { backendUrl: HOST } },
      ],
    });
    service = TestBed.inject(MusicService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    (service as any).releasePreloadAudio(true);
    http.verify();
    localStorage.clear();
  });

  const calls: Call[] = [
    ['random songs', s => s.getRandomTracks(), 'GET', '/api/music/random?count=3'],
    ['search', s => s.search(1, 'a b', 'x&y', 5), 'GET', '/api/music/search?pathId=1&query=x%26y&limit=5&subPath=a%20b'],
    ['library overview', s => s.getLibraryOverview(1), 'GET', '/api/music/library-overview?pathId=1&limit=5000'],
    ['recent songs', s => s.getRecentTracks(1), 'GET', '/api/music/recent?pathId=1&limit=40'],
    ['library index', s => s.startLibraryIndex(1), 'POST', '/api/music/library-index?pathId=1', {}],
    ['songs of an artist', s => s.getArtistTracks(1, 'A', ['B', '']), 'GET', '/api/music/artist-tracks?pathId=1&artist=A&limit=500&aliases=B'],
    ['HLS preparation', s => s.prepareHls(1, 'a.mp3'), 'POST', '/api/music/hls/prepare?pathId=1&subPath=a.mp3', {}],
    ['HLS status', s => s.getHlsStatus(1, 'a.mp3'), 'GET', '/api/music/hls/status?pathId=1&subPath=a.mp3'],
    ['fingerprint', s => s.fingerprintTrack(1, 'a.mp3'), 'POST', '/api/music/fingerprint?pathId=1&subPath=a.mp3', {}],
    ['YouTube data', s => s.fetchYoutubeMetadata('q'), 'GET', '/api/music/youtube-metadata?query=q'],
    ['YouTube data of a folder', s => s.fillYoutubeMetadataBulk(1), 'POST', '/api/music/youtube-metadata/bulk?pathId=1&subPath=&limit=50&onlyMissing=true', {}],
    ['YouTube search', s => s.searchYouTube('q'), 'GET', '/api/youtube/search?query=q&maxResults=8'],
    ['save a video', s => s.ytDlpQueue('v', 't', 1, 'd', 'mp3'), 'POST', '/api/nas/ytdlp/queue?videoId=v&title=t&nasPathId=1&subPath=d&format=mp3', {}],
    ['running downloads', s => s.ytDlpActiveJobs(), 'GET', '/api/nas/ytdlp/active'],
    ['YT Music search', s => s.searchYtMusic('q'), 'GET', '/api/ytmusic/search?query=q'],
    ['YT Music suggestions', s => s.suggestYtMusic('q'), 'GET', '/api/ytmusic/suggestions?query=q'],
    ['YT Music artist by name', s => s.resolveYtMusicArtist('A B'), 'GET', '/api/ytmusic/artist/resolve?name=A%20B'],
    ['YT Music home', s => s.discoverYtMusicHome(), 'GET', '/api/ytmusic/discover/home'],
    ['more YT Music home', s => s.discoverYtMusicContinuation('t'), 'GET', '/api/ytmusic/discover/continuation?token=t'],
    ['new releases', s => s.discoverYtMusicNewReleases(), 'GET', '/api/ytmusic/discover/new-releases'],
    ['charts', s => s.discoverYtMusicCharts(), 'GET', '/api/ytmusic/discover/charts'],
    ['moods', s => s.discoverYtMusicMoods(), 'GET', '/api/ytmusic/discover/moods'],
    ['a mood', s => s.getYtMusicMoodCategory('p', 'b'), 'GET', '/api/ytmusic/discover/moods/category?params=p&browseId=b'],
    ['an album', s => s.getYtMusicAlbum('b'), 'GET', '/api/ytmusic/album/b'],
    ['an artist', s => s.getYtMusicArtist('c'), 'GET', '/api/ytmusic/artist/c'],
    ['a playlist', s => s.getYtMusicPlaylist('p'), 'GET', '/api/ytmusic/playlist/p'],
    ['a stream', s => s.getYtMusicStream('v'), 'GET', '/api/ytmusic/stream/v'],
    ['regional music', s => s.getRegionalDiscovery('ES'), 'GET', '/api/ytmusic/discover/regional?country=ES'],
    ['likes', s => s.getFavorites(), 'GET', '/api/library/favorites'],
    ['one like', s => s.checkFavorite('a b', 1), 'GET', '/api/library/favorites/check?trackPath=a%20b&nasPathId=1'],
    ['history', s => s.getHistory(), 'GET', '/api/library/history?limit=50'],
    ['community music', s => s.getCommunityDiscover(), 'GET', '/api/library/community-discover?limit=40'],
    ['community chart', s => s.getCommunityChart('week'), 'GET', '/api/library/discovery?period=week'],
    ['listening figures', s => s.getListeningStats(), 'GET', '/api/library/stats?topLimit=10'],
    ['latest recap', s => s.getRecap(), 'GET', '/api/library/recap'],
    ['recap of a year', s => s.getRecap(2025), 'GET', '/api/library/recap?year=2025'],
    ['library care', s => s.inspectLibrary(1), 'GET', '/api/library/care/1'],
    ['keep one copy', s => s.keepCopy(1, 'a', ['b']), 'POST', '/api/library/care/1/duplicates', { keep: 'a', remove: ['b'] }],
    ['playlists', s => s.getPlaylists(), 'GET', '/api/playlists'],
    ['a playlist of the person', s => s.getPlaylist(2), 'GET', '/api/playlists/2'],
    ['copy a playlist', s => s.duplicatePlaylist(2), 'POST', '/api/playlists/2/duplicate', {}],
    ['import a playlist', s => s.importPlaylist('u', 'n'), 'POST', '/api/playlists/import', { url: 'u', name: 'n' }],
    ['create a playlist', s => s.createPlaylist('n'), 'POST', '/api/playlists', { name: 'n' }],
    ['automatic playlists', s => s.getAutoPlaylists(), 'GET', '/api/playlists/auto'],
    ['save a playlist', s => s.savePlaylist('n', []), 'POST', '/api/playlists/save', { name: 'n', tracks: [] }],
    ['rename a playlist', s => s.renamePlaylist(2, 'n'), 'PUT', '/api/playlists/2', { name: 'n' }],
    ['delete a playlist', s => s.deletePlaylist(2), 'DELETE', '/api/playlists/2'],
    ['remove a song', s => s.removeTrackFromPlaylist(2, 5), 'DELETE', '/api/playlists/2/tracks/5'],
    ['public playlists', s => s.getPublicPlaylists(), 'GET', '/api/playlists/public'],
    ['playlist visibility', s => s.setPlaylistVisibility(2, true), 'PATCH', '/api/playlists/2/visibility', { isPublic: true }],
    ['shared playlists', s => s.getSharedPlaylists(), 'GET', '/api/playlists/shared'],
    ['people', s => s.searchUsers('an'), 'GET', '/api/playlists/users/search?q=an'],
    ['collaborators', s => s.getPlaylistCollaborators(2), 'GET', '/api/playlists/2/collaborators'],
    ['add a collaborator', s => s.addPlaylistCollaborator(2, 'eva'), 'POST', '/api/playlists/2/collaborators', { username: 'eva' }],
    ['remove a collaborator', s => s.removePlaylistCollaborator(2, 'a b'), 'DELETE', '/api/playlists/2/collaborators/a%20b'],
    ['leave a playlist', s => s.leavePlaylist(2), 'POST', '/api/playlists/2/leave', {}],
    ['create an artist', s => s.createArtistProfile('A'), 'POST', '/api/artists', { name: 'A', aliases: '', description: '' }],
    ['change an artist', s => s.updateArtistProfile(3, 'A', 'B', 'C'), 'PUT', '/api/artists/3', { name: 'A', aliases: 'B', description: 'C' }],
    ['delete an artist', s => s.deleteArtistProfile(3), 'DELETE', '/api/artists/3'],
    ['artist image by address', s => s.uploadArtistImageFromUrl(3, 'u'), 'POST', '/api/artists/3/image-url', { imageUrl: 'u' }],
    ['remove an artist image', s => s.removeArtistImage(3), 'DELETE', '/api/artists/3/image'],
    ['lyrics', s => s.getLyrics(1, 'a.mp3', 'T', 'A', 61.6, 'nas'), 'GET', '/api/music/lyrics?pathId=1&subPath=a.mp3&title=T&artist=A&duration=62&source=nas'],
  ];

  calls.forEach(([name, run, method, url, body]) => it(`asks for ${name}`, () => {
    let answer: unknown;
    run(service).subscribe(value => answer = value);
    const request = http.expectOne(r => r.urlWithParams === HOST + url);
    expect(request.request.method).toBe(method);
    if (body !== undefined) expect(request.request.body).toEqual(body);
    request.flush({ ok: true });
    expect(answer).toEqual({ ok: true });
  }));

  it('sends the file of an artist image', () => {
    const image = new File(['x'], 'a.png');
    service.uploadArtistImage(3, image).subscribe();
    const request = http.expectOne(`${HOST}/api/artists/3/image`);
    expect((request.request.body as FormData).get('image')).toEqual(image);
    request.flush({});
  });

  it('adds a song to a playlist with what is known about it', () => {
    service.addTrackToPlaylist(2, song('a.mp3', { source: undefined }), 7).subscribe();
    const request = http.expectOne(`${HOST}/api/playlists/2/tracks`);
    expect(request.request.body).toEqual({ trackPath: 'a.mp3', source: 'nas', title: 'a.mp3', artist: '', album: '', nasPathId: 7, durationSeconds: 0 });
    request.flush({});
  });

  it('tells every screen about a like', () => {
    const seen: unknown[] = [];
    service.favoriteChanges$.subscribe(change => seen.push(change));
    service.toggleFavorite('a', 't', 'ar', 'al', 1).subscribe();
    http.expectOne(`${HOST}/api/library/favorites/toggle`).flush({ isFavorite: true });
    expect(seen).toEqual([{ trackPath: 'a', nasPathId: 1, isFavorite: true, title: 't', artist: 'ar', album: 'al' }]);
  });

  it('remembers a folder for a moment and forgets only the one that changed', () => {
    const url = (sub: string) => `${HOST}/api/music/metadata?pathId=1&page=0&size=50&subPath=${sub}`;
    const open = (sub: string) => service.browse(1, sub).subscribe();
    open('a'); http.expectOne(url('a')).flush({ content: [] });
    open('b'); http.expectOne(url('b')).flush({ content: [] });
    open('a'); http.expectNone(url('a'));
    service.invalidateBrowseCache(1, 'a');
    open('a'); http.expectOne(url('a')).flush({ content: [] });
    open('b'); http.expectNone(url('b'));
    service.invalidateBrowseCache();
    open('b'); http.expectOne(url('b')).flush({ content: [] });
  });

  describe('artist images', () => {
    const image = (name: string) => `${HOST}/api/music/artist-image?artist=${name}`;

    it('asks once for each artist, whatever the accents, and remembers the ones found', () => {
      const artists: { artist: string; imageUrl?: string; autoImageUrl?: string }[] =
        [{ artist: 'Rosalía' }, { artist: 'Own', imageUrl: 'mine' }];
      service.resolveArtistImages(artists);
      http.expectOne(image(encodeURIComponent('Rosalía'))).flush({ found: true, imageUrl: 'r.jpg' });
      expect(artists.map(a => a.autoImageUrl)).toEqual(['r.jpg', undefined]);
      const again: typeof artists = [{ artist: 'ROSALIA' }];
      service.resolveArtistImages(again);
      expect(again[0].autoImageUrl).toBe('r.jpg');
      expect(JSON.parse(localStorage.getItem('ev_artist_images_v2')!)).toEqual({ rosalia: 'r.jpg' });
    });

    it('takes every saved photo in one request and tells which artists are unknown', () => {
      const artists: { artist: string; autoImageUrl?: string }[] = [{ artist: 'Rosalía' }, { artist: 'Marimba' }, { artist: 'New' }];
      let unknown: string[] = [];
      service.loadSavedArtistImages(artists).subscribe(list => unknown = list.map(a => a.artist));
      const request = http.expectOne(`${HOST}/api/music/saved-artist-images`);
      expect(request.request.body).toEqual(['Rosalía', 'Marimba', 'New']);
      request.flush({ 'Rosalía': 'r.jpg', Marimba: '' });
      expect(unknown).toEqual(['New']);
      expect(artists.map(a => a.autoImageUrl)).toEqual(['r.jpg', undefined, undefined]);
      expect(JSON.parse(localStorage.getItem('ev_artist_images_v2')!)).toEqual({ rosalia: 'r.jpg' });
      service.loadSavedArtistImages([]).subscribe(list => unknown = list as any);
      expect(unknown).toEqual([]);
    });

    it('asks again for the ones that were not found', () => {
      service.getArtistImage('Nobody').subscribe();
      http.expectOne(image('Nobody')).flush({ found: false });
      service.clearArtistImageCacheFailed();
      service.getArtistImage('Nobody').subscribe();
      http.expectOne(image('Nobody')).flush({ found: false });
      let empty: unknown;
      service.getArtistImage(' ').subscribe(value => empty = value);
      expect(empty).toEqual({ found: false });
    });
  });

  describe('covers and addresses', () => {
    it('asks for a new copy only of the cover that changed', () => {
      expect(service.getCoverUrl(1, 'a')).not.toContain('&v=');
      service.invalidateTrackCover(1, 'a');
      expect(service.getCoverUrl(1, 'a')).toContain('&v=');
      expect(service.getCoverUrl(1, 'b')).not.toContain('&v=');
      service.invalidateFolderCover(1, 'dir');
      expect(service.getFolderCoverUrl(1, 'dir')).toContain('&v=');
      expect(service.getFolderCoverUrl(1, 'other')).not.toContain('&v=');
    });

    it('builds the addresses of playlists and YT Music audio with the session', () => {
      expect(service.getHlsPlaylistUrl(1, 'a.mp3')).toBe(`${HOST}/api/music/hls/playlist?pathId=1&subPath=a.mp3&token=tok`);
      expect(service.getYtMusicAudioUrl('v')).toBe(`${HOST}/api/ytmusic/stream/v/audio?token=tok`);
    });

    it('uses playlists only for long or heavy library songs', () => {
      expect(service.shouldUseHls(song('a', { duration: 1200 }))).toBeTrue();
      expect(service.shouldUseHls(song('a', { size: 90 * 1024 * 1024 }))).toBeTrue();
      expect(service.shouldUseHls(song('a', { duration: 200, size: 5 }))).toBeFalse();
      expect(service.shouldUseHls(song('a', { duration: 5000, source: 'ytmusic' }))).toBeFalse();
    });

    const settled = () => new Promise(resolve => setTimeout(resolve, 10));
    /** The whole search is a chain of answers: a busy computer needs more than a fixed wait. */
    const until = async (done: () => boolean) => { for (let tries = 0; tries < 200 && !done(); tries++) await settled(); };
    const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

    it('looks for a cover on the Internet only when asked and keeps the large one', async () => {
      const fetchSpy = spyOn(window, 'fetch').and.callFake(() => answer({ results: [{ artworkUrl100: 'http://art/100x100bb.jpg' }] }));
      const track = song('a.mp3', { title: 'Song', artist: 'Ana' });
      service.fetchCoverIfNeeded(track);
      expect(fetchSpy).not.toHaveBeenCalled();
      service.fetchCoverIfNeeded(track, true);
      await settled();
      expect(service.hasCoverToShow(track)).toBeTrue();
      expect(service.getCoverUrlWithCache(1, 'a.mp3')).toBe('http://art/600x600bb.jpg');
      service.fetchCoverIfNeeded(track, true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('tries the album last and remembers a song without cover', async () => {
      const fetchSpy = spyOn(window, 'fetch').and.callFake(input =>
        answer(String(input).includes('album-cover') ? { found: false } : { results: [] }));
      service.fetchCoverIfNeeded(song('a.mp3', { title: 'Ana - Song live', album: 'Disc' }), true);
      await until(() => !!localStorage.getItem('ev_covers_nf_v1'));
      expect(String(fetchSpy.calls.mostRecent().args[0])).toBe(`${HOST}/api/music/album-cover?album=Disc&artist=Ana`);
      expect(JSON.parse(localStorage.getItem('ev_covers_nf_v1')!)).toEqual(['a.mp3']);
    });

    it('uses the cover of the album when the song has none', async () => {
      spyOn(window, 'fetch').and.callFake(input =>
        answer(String(input).includes('album-cover') ? { found: true, imageUrl: '/c.jpg' } : { results: [] }));
      service.fetchCoverIfNeeded(song('a.mp3', { title: 'S', artist: 'A', album: 'D' }), true);
      await until(() => service.coverOverrideMap.has('a.mp3'));
      expect(service.coverOverrideMap.get('a.mp3')).toBe(`${HOST}/c.jpg`);
    });

    it('tries again later when the search is busy', async () => {
      const fetchSpy = spyOn(window, 'fetch').and.callFake(() => answer({}, 429));
      const track = song('a.mp3', { title: 'S', artist: 'A' });
      service.fetchCoverIfNeeded(track, true);
      await settled();
      service.fetchCoverIfNeeded(track, true);
      await settled();
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem('ev_covers_nf_v1')).toBeNull();
    });
  });

  describe('history', () => {
    it('sends the song that ended with its library', () => {
      service.recordHistory(song('a.mp3', { title: 'T', duration: 9 }), 4);
      const request = http.expectOne(`${HOST}/api/library/history`);
      expect(request.request.body).toEqual(jasmine.objectContaining({ trackPath: 'a.mp3', title: 'T', nasPathId: 4, durationSeconds: 9, completed: true }));
      request.flush({});
      service.recordHistory(null, 4);
      service.recordHistory(song('blob:x', { source: 'local' }), -1);
      expect(service.getYtMusicHistory()).toEqual([]);
    });

    it('keeps the YT Music songs of this device, the last one first and only once', () => {
      const [one, two] = service.toYtMusicQueue([
        { videoId: 'one', title: 'One', artists: ['A', 'B'], thumbnailUrl: 'one.jpg' }, { videoId: 'two' }, { title: 'no id' }] as any);
      expect(one.artist).toBe('A, B');
      expect(two.title).toBe('two');
      [one, two, one].forEach(track => service.recordHistory(track, null));
      http.match(`${HOST}/api/library/history`).forEach(request => request.flush({}));
      expect(service.getYtMusicHistory().map(track => track.path)).toEqual(['one', 'two']);
      service.clearYtMusicHistory();
      expect(service.getYtMusicHistory()).toEqual([]);
      localStorage.setItem('ev_ytmusic_history', '{broken');
      expect(service.getYtMusicHistory()).toEqual([]);
    });
  });

  describe('queue', () => {
    let load: jasmine.Spy;
    let play: jasmine.Spy;
    let seek: jasmine.Spy;
    const songs = ['a', 'b', 'c'].map(path => song(path));
    const loaded = () => load.calls.mostRecent().args[0].path;

    beforeEach(() => {
      const player = service.mainPlayer as any;
      load = spyOn(service.mainPlayer, 'load').and.callFake(async (track, pathId) => player.patch({ currentTrack: track, pathId, currentTime: 0 }));
      play = spyOn(service.mainPlayer, 'play');
      seek = spyOn(service.mainPlayer, 'seek');
      spyOn(service as any, 'doPreload');
    });

    it('goes back to the start of the song first, then to the previous one', async () => {
      service.setQueue(1, songs, 1);
      (service.mainPlayer as any).patch({ currentTime: 10 });
      service.playPrevMain();
      expect(seek).toHaveBeenCalledOnceWith(0);
      service.backBehavior = 'always-prev';
      service.playPrevMain();
      expect(loaded()).toBe('a');
      service.playPrevMain();
      expect(seek).toHaveBeenCalledTimes(2);
    });

    it('goes back over the shuffled order', () => {
      service.setQueue(1, songs, 0);
      service.toggleShuffle();
      const order = service.getPlayOrder();
      service.playNextMain();
      expect(loaded()).toBe(songs[order[1]].path);
      service.playPrevMain();
      expect(loaded()).toBe('a');
      service.playPrevMain();
      expect(seek).toHaveBeenCalledWith(0);
    });

    it('stops at the end, or starts again when repeating', () => {
      service.setQueue(1, songs, 2);
      load.calls.reset();
      service.playNextMain();
      expect(load).not.toHaveBeenCalled();
      service.toggleRepeat();
      service.playNextMain();
      expect(seek).toHaveBeenCalledWith(0);
      service.toggleRepeat();
      service.playNextMain();
      expect(loaded()).toBe('a');
      service.toggleRepeat();
      expect(service.repeat).toBe('none');
    });

    it('records the song that ended and plays the next one', () => {
      service.setQueue(1, songs, 0);
      service.mainPlayer.onTrackEnded!();
      http.expectOne(`${HOST}/api/library/history`).flush({});
      expect(loaded()).toBe('b');
    });

    it('goes on with similar YT Music songs when the queue ends', async () => {
      const video = (id: string) => service.toYtMusicTrack({ videoId: id, title: id } as any);
      service.setQueue(-20, [video('v1')], 0);
      await Promise.resolve();
      http.expectOne(`${HOST}/api/ytmusic/mix/v1`).flush({ items: [{ videoId: 'v1' }, { videoId: 'v2' }] });
      expect(service.queueSnapshot.tracks.map(track => track.path)).toEqual(['v1', 'v2']);
      expect(service.queueSnapshot.index).toBe(0);
    });

    it('does not look for similar songs when that is turned off', async () => {
      service.toggleYtMusicAutomix();
      expect(service.ytMusicAutomix).toBeFalse();
      service.setQueue(-20, [service.toYtMusicTrack({ videoId: 'v1' } as any)], 0);
      await Promise.resolve();
      expect(play).toHaveBeenCalled();
      service.toggleYtMusicAutomix();
      http.expectOne(`${HOST}/api/ytmusic/mix/v1`).error(new ProgressEvent('error'));
      expect(service.queueSnapshot.tracks.length).toBe(1);
    });

    it('fades the end of a song and the start of the next one', () => {
      const fadeIn = spyOn(service.mainPlayer, 'scheduleFadeIn');
      const fadeOut = spyOn(service.mainPlayer, 'scheduleFadeOut');
      service.crossfadeDuration = 8;
      service.showQueue({ tracks: songs, pathId: 1, index: 0 });
      const patch = (state: object) => (service.mainPlayer as any).patch(state);
      patch({ currentTrack: songs[0], pathId: 1, duration: 100, currentTime: 1, playing: true });
      expect(fadeIn).toHaveBeenCalledOnceWith(5);
      expect(fadeOut).not.toHaveBeenCalled();
      patch({ currentTime: 92 });
      expect(fadeOut).toHaveBeenCalledOnceWith(8);
      expect((service as any).doPreload).toHaveBeenCalledOnceWith(songs[1], 1);
    });

    it('mixes both decks with the crossfader', () => {
      const a = spyOn(service.deckAPlayer, 'setVolume');
      const b = spyOn(service.deckBPlayer, 'setVolume');
      service.crossfade(-1);
      expect(a.calls.mostRecent().args[0]).toBeCloseTo(1);
      expect(b.calls.mostRecent().args[0]).toBeCloseTo(0);
      service.crossfade(0);
      expect(a.calls.mostRecent().args[0]).toBeCloseTo(b.calls.mostRecent().args[0]);
    });

    it('leaves the queue in the hands of the room', () => {
      const remote = jasmine.createSpyObj<PlaybackRemote>('remote', ['play', 'pause', 'pauseHere', 'seek', 'next', 'add', 'pick', 'remove']);
      service.showQueue({ tracks: songs, pathId: 1, index: 0 });
      const own = localStorage.getItem('ev_queue');
      service.remote = remote;
      service.showQueue({ tracks: [songs[2]], pathId: 1, index: 0 });
      service.setQueue(1, songs, 1);
      service.enqueue(song('d', { nasPathId: 6 }), 1, 'last');
      service.playQueueIndex(2);
      service.removeFromQueue(1);
      service.playNextMain();
      service.playPrevMain();
      service.pauseHere();
      service.moveInQueue(0, 1);
      service.clearQueue();
      service.updateQueue(1, [], 0);
      expect(remote.add.calls.allArgs().map(args => [args[0].path, args[1]])).toEqual([['b', 1], ['d', 6]]);
      expect(remote.pick).toHaveBeenCalledOnceWith(2);
      expect(remote.remove).toHaveBeenCalledOnceWith(1);
      expect(remote.next).toHaveBeenCalledTimes(1);
      expect(remote.seek).toHaveBeenCalledOnceWith(0);
      expect(remote.pauseHere).toHaveBeenCalledTimes(1);
      expect(service.queueSnapshot.tracks).toEqual([songs[2]]);
      expect(localStorage.getItem('ev_queue')).toBe(own);
      expect(load).not.toHaveBeenCalled();
      service.mainPlayer.onTrackEnded!();
      expect(remote.next).toHaveBeenCalledTimes(1);
    });
  });
});
