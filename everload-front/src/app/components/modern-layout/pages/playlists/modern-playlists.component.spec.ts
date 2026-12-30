import { ModernPlaylistsComponent } from './modern-playlists.component';
import { fakeAsync, tick } from '@angular/core/testing';
import { ElementRef } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';

describe('ModernPlaylistsComponent playlist playback', () => {
  let component: ModernPlaylistsComponent;
  let music: jasmine.SpyObj<any>;

  beforeEach(() => {
    music = jasmine.createSpyObj('MusicService', ['setQueue']);
    component = Object.create(ModernPlaylistsComponent.prototype);
    (component as any).mix = { isOn: () => false };
    Object.assign(component, {
      music,
      state: { pathId: 9 },
      playlists: [{ id: 4 }], sharedPlaylists: [], auth: { getCurrentUser: () => null },
      selectedPlaylist: {
        id: 4, name: 'Mix',
        tracks: [
          { title: 'Missing', trackPath: 'missing.mp3', available: false },
          { title: 'First', trackPath: 'first.mp3', nasPathId: 3, available: true },
          { title: 'Second', trackPath: 'second.mp3', nasPathId: 8, available: true },
        ]
      }
    });
  });

  it('omits unavailable tracks and starts at the selected playable track NAS', () => {
    component.playFrom(2);

    const [pathId, queue, index] = music.setQueue.calls.mostRecent().args;
    expect(pathId).toBe(8);
    expect(index).toBe(1);
    expect(queue.map((track: any) => track.path)).toEqual(['first.mp3', 'second.mp3']);
    expect(queue[0].playlist).toEqual({ id: 4, name: 'Mix' });
    component.playlists = [];
    component.playFrom(2);
    expect(music.setQueue.calls.mostRecent().args[1][0].playlist).toBeUndefined();
  });

  it('ignores a direct play request for a track marked unavailable', () => {
    component.playFrom(0);

    expect(music.setQueue).not.toHaveBeenCalled();
  });
  it('opens playlist detail at the top of its own scroll container', () => {
    const scroller = document.createElement('div'); scroller.className = 'ml-main';
    const button = document.createElement('button'); scroller.appendChild(button);
    Object.defineProperty(scroller, 'scrollTop', { value: 250, writable: true });
    component.selectedPlaylist.id = 4;
    component.detailStart = new ElementRef(button);
    expect(scroller.scrollTop).toBe(0);
    scroller.scrollTop = 250;
    component.detailStart = new ElementRef(button); // a song was removed
    expect(scroller.scrollTop).toBe(250);
    component.selectedPlaylist = { id: 5 };
    component.detailStart = new ElementRef(button);
    expect(scroller.scrollTop).toBe(0);
    scroller.scrollTop = 250;
    component.detailStart = undefined;
    component.detailStart = new ElementRef(button); // opened again
    expect(scroller.scrollTop).toBe(0);
    component.detailStart = undefined;
    expect(music.setQueue).not.toHaveBeenCalled();
  });

  it('mixes the song that sounds with another one of the list', () => {
    const event = { stopPropagation: jasmine.createSpy('stopPropagation') } as any;
    const mix = { choice: jasmine.createSpy('choice').and.returnValue('pick'), mixWith: jasmine.createSpy('mixWith'), hear: jasmine.createSpy('hear') };
    (component as any).mix = mix;
    music.mainPlayer = { state: { currentTrack: { path: 'first.mp3', mixList: '4' } } };
    const tracks = component.selectedPlaylist.tracks;
    expect(tracks.map((track: any) => component.mixChoice(track))).toEqual([null, 'pick', 'pick']);
    expect(component.mixChoice({ ...tracks[1], source: 'ytmusic' })).toBeNull();
    component.mixWith(2, event);
    expect(mix.mixWith.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ path: 'second.mp3', mixList: '4' }));
    expect(mix.mixWith.calls.mostRecent().args[1]).toBe(8);
    mix.choice.and.returnValue('next');
    component.mixWith(2, event);
    expect(mix.hear).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(2);
    music.mainPlayer.state.currentTrack = null;
    expect(component.mixChoice(tracks[1])).toBeNull();
  });

  it('changes the name of a playlist', () => {
    const list: any = { id: 4, name: 'Mix', tracks: [] };
    component.selectedPlaylist = list;
    component.playlists = [{ ...list }];
    music.renamePlaylist = jasmine.createSpy('renamePlaylist').and.returnValue(of({}));
    component.renaming = '  ';
    component.rename();
    component.renaming = 'Mix';
    component.rename();
    expect(music.renamePlaylist).not.toHaveBeenCalled();
    expect(component.renaming).toBeNull();
    component.renaming = ' Party ';
    component.rename();
    expect(music.renamePlaylist).toHaveBeenCalledOnceWith(4, 'Party');
    expect([list.name, component.playlists[0].name, component.renaming]).toEqual(['Party', 'Party', null]);
    music.renamePlaylist.and.returnValue(throwError(() => new Error()));
    component.renaming = 'Other';
    component.rename();
    expect([list.name, component.renaming, component.actionBusy, component.actionError]).toEqual(['Party', 'Other', false, 'PLAYLISTS.ACTION_ERROR']);
  });

  it('does nothing when the playlist has no playable tracks', () => {
    component.selectedPlaylist = { tracks: [{ title: 'Missing', available: false }] };

    (component as any).playFromPlaylist(component.selectedPlaylist, 0);

    expect(music.setQueue).not.toHaveBeenCalled();
  });

  it('clamps a stale selected index to the final playable track', () => {
    (component as any).playFromPlaylist(component.selectedPlaylist, 99);

    const [, queue, index] = music.setQueue.calls.mostRecent().args;
    expect(index).toBe(1);
    expect(queue).toHaveSize(2);
  });
});

describe('ModernPlaylistsComponent track search', () => {
  let component: ModernPlaylistsComponent;
  let search: jasmine.Spy;

  beforeEach(() => {
    search = jasmine.createSpy('search');
    component = Object.create(ModernPlaylistsComponent.prototype);
    (component as any).mix = { isOn: () => false };
    Object.assign(component, { music: { search }, state: { pathId: 9 },
      searchQuery: '', searchResults: [], searching: false });
  });

  afterEach(() => component.ngOnDestroy());

  it('cancels stale results immediately, including during the debounce interval', fakeAsync(() => {
    const oldResults = new Subject<any[]>();
    const newResults = new Subject<any[]>();
    search.and.returnValues(oldResults, newResults);
    component.searchQuery = 'old';
    component.doSearch();
    component.searchQuery = '  Tacata  ';
    component.onSearchInput();
    oldResults.next([{ path: 'old.mp3' }]);
    expect(component.searchResults).toEqual([]);
    tick(249);
    expect(search).toHaveBeenCalledTimes(1);
    tick(1);
    expect(search).toHaveBeenCalledWith(9, undefined, 'Tacata', 50);
    newResults.next([{ path: 'tacata.mp3' }]);
    expect(component.searchResults[0].path).toBe('tacata.mp3');
    expect(component.searching).toBeFalse();
  }));

  it('clearing the input cancels pending work and removes the loading state', fakeAsync(() => {
    component.searchQuery = 'Tacata';
    component.onSearchInput();
    component.searchQuery = ' ';
    component.onSearchInput();
    tick(500);
    expect(search).not.toHaveBeenCalled();
    expect(component.searchResults).toEqual([]);
    expect(component.searching).toBeFalse();
  }));

  it('switching playlists cancels requests from the previous playlist', () => {
    const results = new Subject<any[]>();
    search.and.returnValue(results);
    component.searchQuery = 'Tacata';
    component.doSearch();
    component.openPlaylist({ id: 2, tracks: [] });
    results.next([{ path: 'stale.mp3' }]);
    expect(component.searchResults).toEqual([]);
    expect(component.searching).toBeFalse();
  });
});
