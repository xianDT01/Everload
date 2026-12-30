import { fakeAsync, tick } from '@angular/core/testing';
import { NavigationEnd } from '@angular/router';
import { BehaviorSubject, NEVER, of, Subject, throwError } from 'rxjs';
import { ModernHomeComponent } from './modern-home.component';

const song = (path: string, extra: object = {}): any =>
  ({ path, name: path, title: path, artist: 'Artist', album: `Album ${path}`, source: 'nas', ...extra });

describe('ModernHomeComponent page', () => {
  let music: any;
  let state: any;
  let router: any;
  let home: ModernHomeComponent;

  beforeEach(() => {
    localStorage.removeItem('modern_home_sections');
    localStorage.removeItem('modern_home_listen_style');
    localStorage.removeItem('modern_home_featured_seen');
    music = {
      BASE: 'http://backend', coverReady$: NEVER,
      mainPlayer: { state: { currentTrack: null }, load: jasmine.createSpy().and.resolveTo(), play: jasmine.createSpy() },
      getHistory: jasmine.createSpy().and.returnValue(of([])), getRecentTracks: () => of([]), getArtistProfiles: () => of([]), getTopArtists: () => of([]),
      getFavorites: () => of([]), getCommunityDiscover: () => of({ topArtists: [], topTracks: [] }),
      discoverYtMusicHome: jasmine.createSpy().and.returnValue(of({ shelves: [] })), checkFavorite: jasmine.createSpy().and.returnValue(of({ isFavorite: true })),
      toggleFavorite: jasmine.createSpy(), getRandomTracks: jasmine.createSpy(), getArtistTracks: jasmine.createSpy(),
      setQueue: jasmine.createSpy(), fetchCoverIfNeeded: jasmine.createSpy(), resolveArtistImages: jasmine.createSpy(),
      clearArtistImageCacheFailed: jasmine.createSpy(), getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}`
    };
    state = { pathId$: new BehaviorSubject<number | null>(1), getOverview: () => of({ tracks: [], indexing: false }) };
    router = { url: '/modern/home', events: new Subject(), navigate: jasmine.createSpy(), navigateByUrl: jasmine.createSpy() };
    home = new ModernHomeComponent(music, state, router, { getCurrentUser: () => null } as any, {} as any);
  });

  afterEach(() => {
    home.ngOnDestroy();
    localStorage.removeItem('modern_home_sections');
    localStorage.removeItem('modern_home_listen_style');
    localStorage.removeItem('modern_home_featured_seen');
  });

  it('remembers which sections are shown, their order and the list style', () => {
    home.ngOnInit();
    home.toggleSection('explore');
    home.toggleSection('nothing');
    home.moveSection('listen_now', -1);
    home.moveSection('listen_now', -1);
    home.toggleListenNowStyle();

    const again = new ModernHomeComponent(music, state, router, { getCurrentUser: () => null } as any, {} as any);
    again.ngOnInit();
    expect(again.isEnabled('explore')).toBeFalse();
    expect(again.isEnabled('featured')).toBeTrue();
    expect(again.sectionOrder('listen_now')).toBe(0);
    expect(again.listenNowStyle).toBe('list');
    again.resetSections();
    expect(again.isEnabled('explore')).toBeTrue();
    expect(again.sectionOrder('featured')).toBe(0);
    again.toggleListenNowStyle();
    expect(again.listenNowStyle).toBe('cards');
    again.ngOnDestroy();
    expect(home.sectionLabelKey('explore')).toBe('MUSIC.MODERN_EXPLORE');
    expect(home.sectionLabelKey('other')).toBe('other');
  });

  it('drops unknown saved sections, adds the new ones and survives a damaged setting', () => {
    localStorage.setItem('modern_home_sections', JSON.stringify([{ key: 'explore', enabled: false }, { key: 'old', enabled: true }]));
    home.ngOnInit();
    expect(home.homeSections.map(s => s.key)).toEqual(['featured', 'listen_now', 'top_artists', 'recently_added', 'explore', 'my_lists', 'made_for_you', 'yt_playlists']);
    localStorage.setItem('modern_home_sections', '{');
    home.ngOnInit();
    expect(home.homeSections.length).toBe(8);
    const own = ['yt_playlists', 'featured', 'explore', 'top_artists', 'listen_now', 'recently_added'];
    localStorage.setItem('modern_home_sections', JSON.stringify(own.map(key => ({ key, enabled: true }))));
    home.ngOnInit();
    expect(home.homeSections.map(s => s.key)).toEqual(['yt_playlists', 'featured', 'explore', 'my_lists', 'made_for_you', 'top_artists', 'listen_now', 'recently_added']);
  });

  it('knows when it is the flow page and opens its links', () => {
    home.ngOnInit();
    expect(home.isFlow).toBeFalse();
    router.events.next(new NavigationEnd(1, '/modern/flow', '/modern/flow'));
    expect(home.isFlow).toBeTrue();
    home.openFlowLink('/modern/library');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/modern/library');
  });

  it('shows each album once in the flow', () => {
    const card = (album: string): any => ({ album, artist: 'A', pathId: 1, tracks: [] });
    home.listenNow = [card('One')];
    home.newReleases = [card('ONE'), card('Two')];
    home.recentlyAdded = [card('Two'), card('Three')];
    expect(home.flowCards.map(c => c.album)).toEqual(['One', 'Two', 'Three']);
  });

  it('rotates the featured album and stops when the library goes away', fakeAsync(() => {
    state.getOverview = () => of({ tracks: [song('a'), song('b')], indexing: false });
    home.ngOnInit();
    const first = home.featured;
    expect(home.featuredPool.length).toBe(2);
    expect(home.featuredFav).toBeTrue();
    router.events.next(new NavigationEnd(1, '/modern/playlists', '/modern/playlists'));
    const shown = home.featured;
    tick(16000);
    expect(home.featured).toBe(shown);
    router.events.next(new NavigationEnd(1, '/modern', '/modern'));
    tick(8000);
    expect(home.featured).toBe(home.featuredPool[1]);
    tick(8000);
    expect(home.featured).toBe(first);
    state.pathId$.next(null);
    expect(home.featured).toBeNull();
    expect(home.topArtists).toEqual([]);
    tick(8000);
    expect(home.featured).toBeNull();
    home.ngOnDestroy();
  }));

  it('keeps the album on screen when the rest of the library arrives, and goes on changing', fakeAsync(() => {
    const full = new Subject<any>();
    state.getOverview = (_id: number, limit?: number) => limit ? of({ tracks: [song('a', { artist: 'a' })] }) : full;
    home.ngOnInit();
    const shown = home.featured;
    expect(shown?.track.path).toBe('a');
    full.next({ tracks: ['a', 'b', 'c'].map(name => song(name, { artist: name })) });
    expect(home.featured).toBe(shown);
    expect(home.featuredPool.length).toBe(3);
    tick(8000);
    expect(home.featured).not.toBe(shown);
    home.ngOnDestroy();
  }));

  it('groups artists, uses the manual profile and retries the photos that failed', fakeAsync(() => {
    state.getOverview = () => of({ tracks: [song('a', { artist: 'Uno feat. Dos' }), song('b', { artist: 'Alias' }), song('b', { artist: 'Uno' })] });
    music.getArtistProfiles = () => of([
      { id: 1, name: 'Tres', aliases: 'Alias', imageUrl: '/tres.jpg' },
      { id: 2, name: 'Cuatro', imageUrl: 'https://img/cuatro.jpg' }]);
    home.ngOnInit();
    const by = (name: string) => home.topArtists.find(a => a.artist === name)!;
    expect(by('Uno').tracks.map(t => t.path)).toEqual(['a', 'b']);
    expect(by('Tres').imageUrl).toBe('http://backend/tres.jpg');
    expect(by('Tres').tracks.length).toBe(1);
    expect(by('Cuatro').imageUrl).toBe('https://img/cuatro.jpg');
    tick(12000);
    expect(music.clearArtistImageCacheFailed).toHaveBeenCalled();
    expect(music.resolveArtistImages.calls.mostRecent().args[0].map((a: any) => a.artist)).toEqual(jasmine.arrayWithExactContents(['Uno', 'Dos']));
    home.ngOnDestroy();
  }));

  it('falls back to random songs when the home cannot be loaded', () => {
    music.getHistory.and.returnValue(throwError(() => new Error('down')));
    music.getRandomTracks.and.returnValue(of([song('a'), song('b', { album: 'Album a' })]));
    music.getArtistProfiles = () => of([{ id: 1, name: 'Tres' }]);
    home.ngOnInit();
    expect(home.featured?.track.path).toBe('a');
    expect(home.listenNow.length).toBe(1);
    expect(home.topArtists.map(a => a.artist)).toEqual(['Tres']);
    expect(home.loading).toBeFalse();

    music.getRandomTracks.and.returnValue(throwError(() => new Error('down')));
    state.pathId$.next(2);
    expect(home.loading).toBeFalse();
  });

  it('lists the songs of an artist, including the aliases', () => {
    const artist: any = { artist: 'Uno', pathId: 3, tracks: [], track: song('x'), profile: { aliases: 'One, El Uno' } };
    music.getArtistTracks.and.returnValue(of([song('a', { artist: 'One & Two' }), song('b', { artist: 'Other' })]));
    home.openArtist(artist);
    expect(music.getArtistTracks).toHaveBeenCalledWith(3, 'Uno', ['One', 'El Uno'], 1000);
    expect(home.selectedArtistTracks.map(t => t.path)).toEqual(['a']);
    home.playArtistAll();
    home.playArtistTrack(0);
    home.playArtistTrack(5);
    expect(music.setQueue).toHaveBeenCalledTimes(2);

    music.getArtistTracks.and.returnValue(of([]));
    home.openArtist(artist);
    expect(home.selectedArtistTracks.map(t => t.path)).toEqual(['x']);
    music.getArtistTracks.and.returnValue(throwError(() => new Error('down')));
    home.openArtist({ ...artist, tracks: [song('own')] });
    expect(home.selectedArtistTracks.map(t => t.path)).toEqual(['own']);
    expect(home.artistError).toBeTruthy();
    home.closeArtist();
    music.setQueue.calls.reset();
    home.playArtistAll();
    home.playArtistTrack(0);
    expect(music.setQueue).not.toHaveBeenCalled();
  });

  it('ignores the slow songs of the artist opened before', () => {
    const slow = new Subject<any>();
    music.getArtistTracks.and.returnValues(slow, of([song('b', { artist: 'Dos' })]));
    home.openArtist({ artist: 'Uno', pathId: 1, tracks: [], track: song('a') });
    home.openArtist({ artist: 'Dos', pathId: 1, tracks: [], track: song('b') });
    slow.next([song('a', { artist: 'Uno' })]);
    expect(home.selectedArtistTracks.map(t => t.path)).toEqual(['b']);
  });

  it('marks the featured song, but not the next one when the answer is late', () => {
    home.toggleFavFeatured();
    expect(music.toggleFavorite).not.toHaveBeenCalled();
    const answer = new Subject<any>();
    music.toggleFavorite.and.returnValue(answer);
    home.featured = { track: song('a'), pathId: 1 };
    home.toggleFavFeatured();
    answer.next({ isFavorite: true });
    expect(home.featuredFav).toBeTrue();
    home.featuredFav = false;
    home.featured = { track: song('b'), pathId: 1 };
    answer.next({ isFavorite: true });
    expect(home.featuredFav).toBeFalse();
  });

  it('plays albums and the featured song', async () => {
    home.playFeatured();
    expect(music.mainPlayer.load).not.toHaveBeenCalled();
    home.featured = { track: song('a'), pathId: 4 };
    home.playAmbient();
    await Promise.resolve();
    await Promise.resolve();
    expect(music.mainPlayer.load).toHaveBeenCalledWith(home.featured.track, 4);
    expect(music.mainPlayer.play).toHaveBeenCalled();
    home.playAlbum({ album: 'x', artist: 'y', track: song('a'), pathId: 4, tracks: [song('a')] });
    expect(music.setQueue).toHaveBeenCalledWith(4, [jasmine.objectContaining({ path: 'a' })], 0);
    expect(home.coverFor(song('a'), 4)).toBe('4/a');
  });

  it('offers each YouTube Music playlist once', () => {
    const list = { type: 'PLAYLIST', playlistId: 'p1' };
    music.discoverYtMusicHome.and.returnValue(of({ shelves: [{ items: [list, { type: 'SONG' }] }, { items: [list] }, {}] }));
    home.ngOnInit();
    expect(home.ytPlaylists.length).toBe(1);
    home.openYtPlaylist(home.ytPlaylists[0]);
    home.openYtPlaylist({} as any);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/modern/ytmusic'], { queryParams: { playlist: 'p1' } });
    music.discoverYtMusicHome.and.returnValue(throwError(() => new Error('down')));
    home.ngOnInit();
    expect(home.ytPlaylists).toEqual([]);
  });

  it('scrolls each row and paints the same colours for the same title', () => {
    const row = () => ({ nativeElement: { scrollBy: jasmine.createSpy() } }) as any;
    home.scrollArtists(1);
    const rows = [home.artistsRowRef = row(), home.recentRowRef = row(), home.exploreRowRef = row(), home.ytPlaylistsRowRef = row()];
    home.scrollArtists(1); home.scrollRecent(-1); home.scrollExplore(1); home.scrollYtPlaylists(-1);
    expect(rows.map((r: any) => Math.sign(r.nativeElement.scrollBy.calls.mostRecent().args[0].left))).toEqual([1, -1, 1, -1]);
    expect(home.coverFallbackStyle('A', 'B')).toEqual(home.coverFallbackStyle('A', 'B'));
    expect(home.coverFallbackStyle('A', 'B')).not.toEqual(home.coverFallbackStyle('C', 'B'));
  });
});
