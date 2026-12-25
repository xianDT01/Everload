import { Subject, of } from 'rxjs';
import { ModernFavoritesComponent } from './modern-favorites.component';

describe('Modern favourites', () => {
  it('plays YouTube Music likes as such, with their cover, next to NAS songs', () => {
    const changes = new Subject<any>();
    const music: any = {
      favoriteChanges$: changes, setQueue: jasmine.createSpy(), getCoverUrlWithCache: () => '/nas-cover',
      toYtMusicTrack: (t: any) => ({ path: t.videoId, title: t.title, artist: t.artist, thumbnailUrl: t.thumbnailUrl, source: 'ytmusic' }),
      getFavorites: jasmine.createSpy().and.returnValue(of([{ trackPath: 'vid1', title: 'YT', nasPathId: -20 }, { trackPath: 'a/b.mp3', title: 'NAS', nasPathId: 2 }]))
    };
    const page = new ModernFavoritesComponent(music, { pathId: 2 } as any);
    page.ngOnInit();
    expect(page.tracks.map(t => t.source)).toEqual(['ytmusic', 'nas']);
    expect(page.cover(page.tracks[0])).toBe('https://i.ytimg.com/vi/vid1/mqdefault.jpg');
    expect(page.cover(page.tracks[1])).toBe('/nas-cover');
    page.play(0);
    expect(music.setQueue).toHaveBeenCalledOnceWith(-20, page.tracks, 0);
    changes.next({});
    expect(music.getFavorites).toHaveBeenCalledTimes(2);
    page.ngOnDestroy();
  });
});
