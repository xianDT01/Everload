import { ModernTrackMenuService } from './modern-track-menu.service';

describe('ModernTrackMenuService', () => {
  let music: any, notify: any, menu: ModernTrackMenuService;
  beforeEach(() => {
    music = { enqueue: jasmine.createSpy(), toYtMusicTrack: (row: any) => ({ path: row.videoId, source: 'ytmusic' }) };
    notify = { showToast: jasmine.createSpy() };
    menu = new ModernTrackMenuService(music, notify, { instant: (key: string) => key } as any);
  });

  it('queues library, playlist and YouTube Music rows', () => {
    menu.open({ path: 'a.mp3', name: 'A' }, 3, 0, 0);
    menu.enqueue('next');
    expect(music.enqueue.calls.mostRecent().args).toEqual([jasmine.objectContaining({ path: 'a.mp3' }), 3, 'next']);
    menu.open({ trackPath: 'b.mp3', title: 'B', nasPathId: 9 }, 3, 0, 0);
    menu.enqueue('last');
    expect(music.enqueue.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ path: 'b.mp3', nasPathId: 9, source: 'nas' }));
    menu.open({ videoId: 'v' }, -20, 0, 0);
    menu.enqueue('last');
    expect(music.enqueue.calls.mostRecent().args[0].path).toBe('v');
    expect(menu.menu$.value).toBeNull();
    expect(notify.showToast).toHaveBeenCalledTimes(3);
  });

  it('does not open for unavailable songs', () => {
    expect(menu.open({ trackPath: 'x', available: false }, 1, 0, 0)).toBeFalse();
    expect(menu.menu$.value).toBeNull();
  });
});
