import { fakeAsync, tick } from '@angular/core/testing';
import { NavigationEnd } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { YTMUSIC_PATH_ID } from '../../../../services/music.service';
import { HomeListsComponent } from './home-lists.component';

describe('HomeListsComponent', () => {
  let music: any;
  let router: any;
  const click = { stopPropagation: () => {} } as Event;
  const song = (id: number, extra: object = {}) => ({ id, trackPath: `${id}.mp3`, title: `S${id}`, nasPathId: 3, ...extra });
  const mix = (id: string, detail?: string) => ({ id, detail, tracks: [{ trackPath: 'm.mp3', title: 'M', nasPathId: 3, source: 'nas' }] });

  beforeEach(() => {
    music = {
      getPlaylists: jasmine.createSpy().and.returnValue(of([{ id: 77, name: 'Mix 1', tracks: [song(1, { available: false }), song(2)] }, { id: 78, name: 'Empty' }])),
      getFavorites: jasmine.createSpy().and.returnValue(of([song(8), song(9, { nasPathId: YTMUSIC_PATH_ID })])),
      getAutoPlaylists: jasmine.createSpy().and.returnValue(of([mix('nights'), mix('new'), mix('artist', 'Inna'), mix('most')])),
      getCoverUrlWithCache: (...args: unknown[]) => args.join('|'), setQueue: jasmine.createSpy()
    };
    router = { events: new Subject(), navigate: jasmine.createSpy() };
  });

  function create(kind: 'mine' | 'auto') {
    const lists = new HomeListsComponent(music, { pathId: 3 } as any, router, { instant: (key: string, extra: any) => `${key} ${extra.artist ?? ''}`.trim() } as any);
    lists.kind = kind;
    lists.ngOnInit();
    return lists;
  }

  it('plays a playlist without the missing songs, and favourites without tying them to one', () => {
    const lists = create('mine');
    lists.play(lists.lists[0], click);
    let [pathId, tracks, index] = music.setQueue.calls.mostRecent().args;
    expect([pathId, index, tracks.length]).toEqual([3, 0, 1]);
    expect(tracks[0]).toEqual(jasmine.objectContaining({ path: '2.mp3', playlistTrackId: 2, playlist: { id: 77, name: 'Mix 1' } }));
    lists.play(lists.favorites, click);
    [pathId, tracks, index] = music.setQueue.calls.mostRecent().args;
    expect(tracks.map((t: any) => [t.source, t.playlistTrackId, t.playlist])).toEqual([['nas', undefined, undefined], ['ytmusic', undefined, undefined]]);
    lists.play(lists.lists[1], click);
    expect(music.setQueue).toHaveBeenCalledTimes(2);
    lists.ngOnDestroy();
  });

  it('opens each list in its page', () => {
    const lists = create('mine');
    lists.open(lists.lists[0]); lists.open(lists.favorites); lists.openAll();
    const mixes = create('auto');
    mixes.open(mixes.lists[0]); mixes.openAll();
    expect(router.navigate.calls.allArgs()).toEqual([
      [['/modern/playlists'], { queryParams: { playlist: 77 } }], [['/modern/favorites']], [['/modern/playlists'], { queryParams: {} }],
      [['/modern/playlists'], { queryParams: { auto: 'auto:most:' } }], [['/modern/playlists'], { queryParams: { auto: 'all' } }]
    ]);
    lists.ngOnDestroy(); mixes.ngOnDestroy();
  });

  it('puts the best known mixes first', () => {
    const mixes = create('auto');
    expect(mixes.lists.map(list => list.name)).toEqual(['AUTO.MOST', 'AUTO.NEW', 'AUTO.NIGHTS', 'AUTO.ARTIST Inna']);
    expect(mixes.cover(mixes.lists[0])).toBe('3|m.mp3|nas');
    expect(mixes.hue(mixes.lists[0])).not.toBe(mixes.hue(mixes.lists[1]));
    mixes.ngOnDestroy();
  });

  it('tries the next songs of a mix when one has no artwork', () => {
    music.getAutoPlaylists.and.returnValue(of([{ id: 'new', tracks: [1, 2].map(id => song(id)) }]));
    const mixes = create('auto');
    const [list] = mixes.lists;
    mixes.coverFailed(mixes.cover(list));
    expect(mixes.cover(list)).toBe('3|2.mp3|nas');
    mixes.coverFailed(mixes.cover(list));
    expect(mixes.cover(list)).toBe('');
    mixes.ngOnDestroy();
  });

  it('catches up when coming back, keeps what it had on errors and hides when there is nothing', fakeAsync(() => {
    const go = (url: string) => router.events.next(new NavigationEnd(1, url, url));
    const lists = create('mine');
    const mixes = create('auto');
    go('/modern/playlists');
    expect(music.getPlaylists).toHaveBeenCalledTimes(1);
    music.getPlaylists.and.returnValue(throwError(() => new Error()));
    go('/modern');
    expect([music.getPlaylists.calls.count(), music.getAutoPlaylists.calls.count(), lists.lists.length]).toEqual([2, 1, 2]);
    tick(31 * 60 * 1000);
    go('/modern');
    expect(music.getAutoPlaylists).toHaveBeenCalledTimes(2);
    music.getPlaylists.and.returnValue(of([])); music.getFavorites.and.returnValue(of([]));
    expect(lists.empty).toBeFalse();
    go('/modern');
    expect(lists.empty).toBeTrue();
    lists.ngOnDestroy(); mixes.ngOnDestroy();
  }));
});
