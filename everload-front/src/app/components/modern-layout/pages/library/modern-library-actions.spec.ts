import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { ModernLibraryComponent } from './modern-library.component';

describe('ModernLibraryComponent actions', () => {
  let music: any;
  let nas: any;
  let state: any;
  let notify: any;
  let library: ModernLibraryComponent;
  let tracks: any[];
  const event: any = { stopPropagation: () => undefined };

  beforeEach(() => {
    localStorage.removeItem('modern_library_view');
    tracks = [
      { path: 'b', name: 'b.mp3', title: 'Beta', artist: 'Ana', album: 'Z', duration: 10 },
      { path: 'a', name: 'alfa.mp3', artist: 'Leo', album: 'Y', duration: 30, nasPathId: 7 },
      { path: 'c', name: 'c.mp3', title: 'Cala', artist: 'Leo' }];
    music = { setQueue: jasmine.createSpy(), enqueue: jasmine.createSpy(), getPlaylists: jasmine.createSpy().and.returnValue(of([])), addTrackToPlaylist: jasmine.createSpy().and.returnValue(of({})),
      fingerprintTrack: jasmine.createSpy(), coverOverrideMap: new Map([['b', 'x']]), invalidateTrackCover: jasmine.createSpy(),
      getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}`, mainPlayer: { state: { currentTrack: { path: 'b' } } } };
    nas = { updateMetadata: jasmine.createSpy().and.returnValue(of({})) };
    state = { pathId$: new BehaviorSubject<number | null>(1), getOverview: () => of({ tracks, indexing: false }), invalidateOverview: jasmine.createSpy() };
    notify = { showToast: jasmine.createSpy() };
    library = new ModernLibraryComponent(music, state, nas, { canManageNas: () => true } as any, notify, { instant: (k: string) => k } as any,
      { enqueue: music.enqueue, addToPlaylist: (list: any, song: any, pathId: number) => music.addTrackToPlaylist(list.id, song, pathId) } as any);
    library.ngOnInit();
  });
  afterEach(() => library.ngOnDestroy());

  const order = () => library.tracks.map(t => t.path);

  it('sorts by each column in both directions and filters by any text', () => {
    library.sortBy('title'); expect(order()).toEqual(['a', 'b', 'c']);
    library.sortBy('title'); expect(order()).toEqual(['c', 'b', 'a']);
    library.sortBy('artist'); expect(order()).toEqual(['b', 'a', 'c']);
    library.sortBy('album'); expect(order()).toEqual(['c', 'a', 'b']);
    library.sortBy('duration'); expect(order()).toEqual(['c', 'b', 'a']);
    jasmine.clock().install();
    try { library.query = ' LEO '; library.onSearch(); library.onSearch(); jasmine.clock().tick(80); } finally { jasmine.clock().uninstall(); }
    expect(order()).toEqual(['c', 'a']);
  });

  it('plays what is on screen', () => {
    library.play(1); library.playAll(); library.appendTrack(tracks[0]); library.shuffle();
    expect(music.setQueue.calls.allArgs().slice(0, 2)).toEqual([[1, library.tracks, 1], [1, library.tracks, 0]]);
    expect(music.setQueue.calls.mostRecent().args[1]).toEqual(jasmine.arrayWithExactContents(tracks));
    expect(music.enqueue).toHaveBeenCalledWith(tracks[0], 1, 'last');
    expect(library.isPlaying(tracks[0])).toBeTrue();
    expect([library.cover(tracks[0]), library.cover(tracks[1])]).toEqual(['1/b', '7/a']);
    expect([library.fmt(0), library.fmt(61), library.trackByPath(0, tracks[0])]).toEqual(['', '1:01', 'b']);
    music.setQueue.calls.reset();
    state.pathId$.next(null);
    library.play(0); library.playAll(); library.shuffle(); library.appendTrack(tracks[0]);
    expect(music.setQueue).not.toHaveBeenCalled();
  });

  it('adds a song to a playlist only once', () => {
    const list = { id: 4, tracks: [{ trackPath: 'a', nasPathId: 7 }] };
    library.addToPlaylist(list);
    library.openPlaylistPicker(tracks[1], event);
    expect(library.isTrackInPlaylist(list)).toBeTrue();
    library.addToPlaylist(list);
    expect(music.addTrackToPlaylist).not.toHaveBeenCalled();
    library.openPlaylistPicker(tracks[0], event);
    library.addToPlaylist(list);
    expect(music.addTrackToPlaylist).toHaveBeenCalledWith(4, tracks[0], 1);
    expect(library.playlistPickerTrack).toBeNull();
    expect(library.isTrackInPlaylist(null)).toBeFalse();
  });

  it('selects songs one by one or all together', () => {
    library.toggleSelected(tracks[0], event);
    expect(library.isSelected(tracks[0])).toBeTrue();
    expect(library.visibleSelectionComplete).toBeFalse();
    library.toggleSelected(tracks[0], event);
    library.toggleVisibleSelection({ target: { checked: true } } as any);
    expect(library.visibleSelectionComplete).toBeTrue();
    expect(library.selectedTracks.length).toBe(3);
    library.toggleVisibleSelection({ target: { checked: false } } as any);
    expect(library.selectedTracks).toEqual([]);
  });

  it('changes only the chosen fields of several songs and counts the failures', () => {
    library.toggleVisibleSelection({ target: { checked: true } } as any);
    library.openMetadataEditor();
    library.saveBulkMetadata();
    library.bulkFields.album = true;
    library.saveBulkMetadata();
    expect(nas.updateMetadata).not.toHaveBeenCalled();
    library.bulkValues.album = ' New ';
    nas.updateMetadata.and.returnValues(of({}), throwError(() => new Error('down')), of({}));
    library.saveBulkMetadata();
    expect(nas.updateMetadata.calls.allArgs()).toEqual([[1, 'b', 'Beta', 'Ana', 'New'], [7, 'a', 'alfa.mp3', 'Leo', 'New'], [1, 'c', 'Cala', 'Leo', 'New']]);
    expect(library.metadataError).toContain('2 pistas; 1 fallaron');
    expect([library.metadataEditorOpen, library.metadataSaving, library.selectedPaths.size] as any[]).toEqual([false, false, 0]);
  });

  it('keeps writing in the library where the change began', () => {
    const first = new Subject<any>();
    nas.updateMetadata.and.returnValues(first, of({}));
    library.toggleSelected(tracks[0], event); library.toggleSelected(tracks[2], event);
    library.openMetadataEditor();
    library.bulkFields.artist = true; library.bulkValues.artist = 'Eva';
    library.saveBulkMetadata();
    state.pathId$.next(2);
    first.next({}); first.complete();
    expect(nas.updateMetadata.calls.allArgs().map((args: any[]) => args[0])).toEqual([1, 1]);
  });

  it('identifies a song by its sound and tells the result', () => {
    const slow = new Subject<any>();
    music.fingerprintTrack.and.returnValue(slow);
    library.identify(tracks[0], event); library.identify(tracks[0], event);
    expect(music.fingerprintTrack).toHaveBeenCalledOnceWith(1, 'b');
    slow.next({ found: true, title: 'Real', artist: 'R', album: 'A', coverEmbedded: true, tagsUpdated: true }); slow.complete();
    expect(tracks[0]).toEqual(jasmine.objectContaining({ title: 'Real', artist: 'R', album: 'A', hasCover: true }));
    expect(music.coverOverrideMap.has('b')).toBeFalse();
    expect(notify.showToast).toHaveBeenCalledWith('success', 'Real', 'NAS.FINGERPRINT_UPDATED, NAS.FINGERPRINT_COVER_ADDED');
    music.fingerprintTrack.and.returnValue(of({ found: false }));
    library.identify(tracks[1], event);
    expect(notify.showToast.calls.mostRecent().args).toEqual(['warning', 'alfa.mp3', 'NAS.FINGERPRINT_NOT_FOUND']);
    music.fingerprintTrack.and.returnValue(of({ found: true }));
    library.identify(tracks[1], event);
    expect(notify.showToast.calls.mostRecent().args[2]).toBe('NAS.FINGERPRINT_IDENTIFIED');
    music.fingerprintTrack.and.returnValue(throwError(() => ({})));
    library.identify(tracks[1], event);
    expect(notify.showToast.calls.mostRecent().args[0]).toBe('error');
    expect(library.identifyingPaths.size).toBe(0);
  });
});
