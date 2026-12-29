import { fakeAsync, tick } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ModernYtMusicComponent } from './modern-ytmusic.component';
import { YtCatalogService, YtLabelPipe, detailFromParams, detailParams } from './yt-catalog.service';
import { YtImageDirective } from './yt-image.directive';
import { YtDetailComponent } from './yt-detail.component';
import { YtShelfComponent } from './yt-shelf.component';
import { YtTracksComponent } from './yt-tracks.component';

const queue = (tracks: any[]) => (tracks || []).map(t => ({ path: t.videoId, title: t.title, source: 'ytmusic', duration: 60 }));

describe('Modern YouTube Music', () => {
  let page: ModernYtMusicComponent, music: any, router: any, params: BehaviorSubject<any>, address: Record<string, string>;
  let auth: any, changes: Subject<any>;

  beforeEach(() => {
    address = {};
    changes = new Subject();
    auth = { currentUser$: new BehaviorSubject<any>({ username: 'ana' }) };
    params = new BehaviorSubject(convertToParamMap({}));
    // Behaves like the router: applies the query params and publishes the address.
    router = { navigate: jasmine.createSpy().and.callFake((_: any, extras: any) => {
      const next = { ...(extras.queryParamsHandling === 'merge' ? address : {}), ...extras.queryParams };
      address = Object.fromEntries(Object.entries(next).filter(([, v]) => v != null)) as any;
      params.next(convertToParamMap(address));
    }) };
    music = {
      mainPlayer: { state$: of({ currentTrack: null }), state: {}, togglePlay: jasmine.createSpy() }, toYtMusicQueue: queue, setQueue: jasmine.createSpy(),
      favoriteChanges$: changes, getFavorites: jasmine.createSpy().and.returnValue(of([{ trackPath: 'a', nasPathId: -20 }, { trackPath: 'b', nasPathId: 1 }])),
      toggleFavorite: jasmine.createSpy(),
      getYtMusicHistory: () => [{ path: 'old' }], clearYtMusicHistory: jasmine.createSpy(),
      discoverYtMusicMoods: jasmine.createSpy().and.returnValue(of({ shelves: [{ title: 'Genres', items: [{ type: 'MOOD', title: 'Rock', moodParams: 'p1' }] }] })),
      getYtMusicMoodCategory: jasmine.createSpy().and.returnValue(of({ shelves: [] })),
      suggestYtMusic: () => of({ items: ['quevedo live'] }),
      searchYtMusic: jasmine.createSpy().and.returnValue(of({ items: [{ videoId: 's1', title: 'Song' }] })),
      resolveYtMusicArtist: jasmine.createSpy().and.returnValue(of({ channelId: 'UC1' })),
      getYtMusicArtist: jasmine.createSpy().and.returnValue(of({ channelId: 'UC1', name: 'Quevedo', topSongs: [], albums: [{ browseId: 'M1', title: 'Album' }] }))
    };
    page = new ModernYtMusicComponent(music, new YtCatalogService(music, auth), { queryParamMap: params } as any, router);
    page.ngOnInit();
  });
  afterEach(() => page.ngOnDestroy());

  const type = (text: string) => { page.query = text; page.onSearchInput(); };

  it('starts with recent songs and genres', () => {
    expect(page.history.length).toBe(1);
    expect(page.genres.length).toBe(1);
    expect(music.searchYtMusic).not.toHaveBeenCalled();
  });

  it('searches once the typing pauses and leaves a single step to go back', fakeAsync(() => {
    type('que'); tick(200); type('quevedo'); tick(500);
    expect(music.searchYtMusic).toHaveBeenCalledOnceWith('quevedo');
    expect(address).toEqual({ q: 'quevedo' });
    expect(router.navigate.calls.mostRecent().args[1].replaceUrl).toBeFalse();
    type('quevedo b'); tick(500);
    expect(router.navigate.calls.mostRecent().args[1].replaceUrl).toBeTrue();
  }));

  it('shows the artist only when it is the one that was typed', () => {
    page.submit('Quevedo'); expect(page.artist?.name).toBe('Quevedo'); expect(page.artistAlbums[0].browseId).toBe('M1');
    page.submit('rock 80'); expect(page.artist).toBeNull(); expect(page.artistAlbums).toEqual([]); expect(page.results.length).toBe(1);
  });

  it('returns from an artist to the same results without searching again', () => {
    page.submit('quevedo');
    page.go({ kind: 'artist', id: 'UC1' });
    expect(page.detail).toEqual({ kind: 'artist', id: 'UC1' });
    params.next(convertToParamMap({ q: 'quevedo' }));
    expect(page.detail).toBeNull(); expect(page.results.length).toBe(1);
    expect(music.searchYtMusic).toHaveBeenCalledTimes(1);
  });

  it('opens a genre from its address and goes back to the start', () => {
    page.openMood(page.genres[0].items[0]);
    expect(page.mood).toEqual({ params: 'p1', id: '', title: 'Rock' });
    expect(music.getYtMusicMoodCategory).toHaveBeenCalledOnceWith('p1', undefined);
    page.closeMood(); expect(page.mood).toBeNull();
  });

  it('offers to retry a failed search', () => {
    music.searchYtMusic.and.returnValue(throwError(() => new Error('Offline')));
    page.submit('quevedo'); expect(page.searchError).toBeTrue();
    music.searchYtMusic.and.returnValue(of({ items: [{ videoId: 's1' }] }));
    page.submit('quevedo'); expect(page.searchError).toBeFalse(); expect(page.results.length).toBe(1);
  });

  it('clearing the box returns to the start', () => {
    page.submit('quevedo'); page.clear();
    expect(address).toEqual({}); expect(page.searched).toBe(''); expect(page.results).toEqual([]);
  });

  describe('details', () => {
    let detail: YtDetailComponent, location: any;
    beforeEach(() => {
      location = { back: jasmine.createSpy() };
      detail = new YtDetailComponent(music, new YtCatalogService(music, auth), router, {} as any, location);
      detail.kind = 'artist'; detail.id = 'UC1';
    });
    afterEach(() => detail.ngOnDestroy());

    it('keeps an artist already read when coming back from an album', () => {
      music.getYtMusicAlbum = jasmine.createSpy().and.returnValue(of({ title: 'Album', tracks: [{ videoId: 'a' }, { videoId: 'b' }] }));
      detail.ngOnChanges(); expect(detail.view?.albums[0].browseId).toBe('M1');
      detail.kind = 'album'; detail.id = 'M1'; detail.ngOnChanges();
      expect(detail.view?.title).toBe('Album'); expect(detail.minutes).toBe(2);
      detail.kind = 'artist'; detail.id = 'UC1'; detail.ngOnChanges();
      expect(detail.view?.title).toBe('Quevedo'); expect(music.getYtMusicArtist).toHaveBeenCalledTimes(1);
      detail.kind = 'album'; detail.id = 'M1'; detail.ngOnChanges();
      detail.shuffle();
      expect(music.setQueue.calls.mostRecent().args[1].map((t: any) => t.path).sort()).toEqual(['a', 'b']);
    });

    it('goes back in history, or closes in place on a page opened directly', () => {
      const state = history.state;
      history.replaceState({ navigationId: 4 }, ''); detail.back(); expect(location.back).toHaveBeenCalledTimes(1);
      history.replaceState({ navigationId: 1 }, ''); detail.back();
      expect(location.back).toHaveBeenCalledTimes(1);
      expect(router.navigate.calls.mostRecent().args[1]).toEqual(jasmine.objectContaining({ queryParams: { playlist: null, album: null, artist: null }, replaceUrl: true }));
      history.replaceState(state, '');
    });
  });

  it('reads and writes the address of a detail', () => {
    expect(detailFromParams(convertToParamMap({ album: 'M1' }))).toEqual({ kind: 'album', id: 'M1' });
    expect(detailFromParams(convertToParamMap({ q: 'x' }))).toBeNull();
    expect(detailParams({ kind: 'album', id: 'M1' })).toEqual({ playlist: null, album: 'M1', artist: null });
  });

  it('plays a song tile with the rest of its shelf', () => {
    const items: any[] = [{ type: 'SONG', track: { videoId: 'a' } }, { type: 'ALBUM' }, { type: 'SONG', track: { videoId: 'b' } }];
    page.open(items[2], items);
    expect(music.setQueue.calls.mostRecent().args[1].map((t: any) => t.path)).toEqual(['a', 'b']);
    expect(music.setQueue.calls.mostRecent().args[2]).toBe(1);
  });

  it('queues the whole list from a shortened one and pauses the current song', () => {
    const list = new YtTracksComponent(music, new YtCatalogService(music, auth), music);
    list.tracks = queue([{ videoId: 'a' }, { videoId: 'b' }, { videoId: 'c' }]) as any; list.limit = 2;
    expect(list.shown.length).toBe(2);
    list.play(1); expect(music.setQueue.calls.mostRecent().args[1].length).toBe(3);
    music.mainPlayer.state.currentTrack = { source: 'ytmusic', path: 'b' };
    list.play(1); expect(music.mainPlayer.togglePlay).toHaveBeenCalledTimes(1); expect(music.setQueue).toHaveBeenCalledTimes(1);
  });

  it('asks again for a refused cover and gives up after three attempts', fakeAsync(() => {
    const image: any = { src: '', hidden: false }, directive = new YtImageDirective({ nativeElement: image });
    directive.ytSrc = 'cover.jpg'; directive.ngOnChanges();
    directive.failed(); expect(image.hidden).toBeTrue(); image.src = 'broken';
    tick(1500); expect(image.src).toBe('cover.jpg');
    directive.loaded(); expect(image.hidden).toBeFalse();
    directive.failed(); tick(3000); directive.failed(); tick(6000); image.src = 'broken';
    directive.failed(); tick(60000); expect(image.src).toBe('broken');
  }));

  it('shows likes, saves one tap once and forgets them when the account changes', () => {
    const catalog = new YtCatalogService(music, auth), [a, b] = queue([{ videoId: 'a' }, { videoId: 'b', title: 'B' }]) as any[];
    catalog.loadLikes(); catalog.loadLikes();
    expect(music.getFavorites).toHaveBeenCalledTimes(1);
    expect(catalog.isLiked(a)).toBeTrue(); expect(catalog.isLiked(b)).toBeFalse(); // Same path in a NAS folder.
    const answer = new Subject<any>(); music.toggleFavorite.and.returnValue(answer);
    catalog.toggleLike(b); catalog.toggleLike(b);
    expect(music.toggleFavorite).toHaveBeenCalledOnceWith('b', 'B', '', '', -20);
    changes.next({ trackPath: 'b', nasPathId: -20, isFavorite: true }); answer.next({}); 
    expect(catalog.isLiked(b)).toBeTrue();
    auth.currentUser$.next(null); expect(catalog.isLiked(a)).toBeFalse();
    music.getFavorites.and.returnValue(of([{ trackPath: 'c', nasPathId: -20 }]));
    auth.currentUser$.next({ username: 'beto' });
    expect(catalog.isLiked(a)).toBeFalse(); expect(catalog.isLiked({ path: 'c' } as any)).toBeTrue();
  });

  it('fills whole rows of a shelf until it is opened', () => {
    const shelf = new YtShelfComponent({ run: (f: any) => f() } as any);
    shelf.items = Array.from({ length: 24 }, (_, i) => ({ type: 'ALBUM', title: 'A' + i, browseId: 'M' + i }));
    expect(shelf.columnsFor(876)).toBe(5); expect(shelf.columnsFor(290)).toBe(2);
    shelf.columns = 5; shelf.rows = 2; expect(shelf.visible.length).toBe(10);
    shelf.columns = 2; shelf.rows = 1; expect(shelf.visible.length).toBe(4);
    shelf.expanded = true; expect(shelf.visible.length).toBe(24);
  });

  it('translates the fixed words of the provider and nothing else', () => {
    const words: any = { 'YTLABEL.ALBUM': 'Álbum', 'YTLABEL.R_B_SOUL': 'R&B y soul' };
    const pipe = new YtLabelPipe({ instant: (key: string, p: any) => key === 'YTLABEL.COUNT_VIEWS' ? p.count + ' visualizaciones' : words[key] || key } as any);
    expect(pipe.transform('Album • Yubei')).toBe('Álbum • Yubei');
    expect(pipe.transform('Omah Lay • 317M views')).toBe('Omah Lay • 317M visualizaciones');
    expect(pipe.transform('R&B & soul')).toBe('R&B y soul');
    expect(pipe.transform('เพชร')).toBe('เพชร');
    expect(pipe.transform(null)).toBe('');
  });
});
