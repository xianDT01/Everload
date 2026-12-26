import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ModernBottombarComponent } from './modern-bottombar.component';

describe('Modern bottom bar', () => {
  let bar: ModernBottombarComponent;
  let music: any;
  let player: any;
  let nas: any;
  let layout: any;
  let toast: jasmine.Spy;
  let navigate: jasmine.Spy;
  let mayEdit: boolean;
  const track = (path: string, extra: object = {}) => ({ path, name: path, title: path.toUpperCase(), artist: 'Ana', album: 'Disco', source: 'nas', ...extra } as any);
  const range = (value: number) => ({ target: { value: String(value) } } as any);
  const playing = (extra: object) => player.state$.next({ ...player.state$.value, ...extra });

  beforeEach(() => {
    localStorage.clear();
    mayEdit = true;
    player = { state$: new BehaviorSubject<any>({ currentTrack: track('a'), pathId: 4, volume: 0.5, duration: 200, currentTime: 50, playing: true }), channelMode: 'mono' };
    ['setVolume', 'seek', 'togglePlay', 'setChannelMode', 'setLoop', 'disableLoop'].forEach(name => player[name] = jasmine.createSpy(name));
    player.setVolume.and.callFake((volume: number) => playing({ volume }));
    music = { mainPlayer: player, favoriteChanges$: new Subject(), shuffle$: of(true), repeat$: of('all'), crossfadeDuration: 3, coverOverrideMap: new Map([['a', 'old']]),
      getPlaybackCoverUrl: (t: any, pathId: number) => `${pathId}/${t.path}` };
    ['setNormalize', 'playPrevMain', 'playNextMain', 'toggleShuffle', 'toggleRepeat', 'invalidateTrackCover'].forEach(name => music[name] = jasmine.createSpy(name));
    music.checkFavorite = jasmine.createSpy().and.returnValue(of({ isFavorite: true }));
    music.toggleFavorite = jasmine.createSpy().and.returnValue(of({}));
    music.getPlaylists = jasmine.createSpy().and.returnValue(of([{ id: 1, name: 'Mía', tracks: [{ trackPath: 'a' }] }, { id: 2, name: 'Otra' }]));
    music.addTrackToPlaylist = jasmine.createSpy().and.returnValue(of({}));
    nas = { updateMetadata: jasmine.createSpy().and.returnValue(of({})), uploadTrackCover: jasmine.createSpy().and.returnValue(of({})) };
    layout = { showQueue$: of(true), showNowPlaying$: of(false) };
    ['selectArtist', 'invalidateOverview', 'toggleFullscreen', 'toggleQueue'].forEach(name => layout[name] = jasmine.createSpy(name));
    toast = jasmine.createSpy('toast');
    navigate = jasmine.createSpy('navigate');
    bar = new ModernBottombarComponent(music, layout, { navigate } as any, { showToast: toast } as any, nas, { canManageNas: () => mayEdit } as any,
      { value: { reducedMotion: false }, update: jasmine.createSpy('update') } as any, { apply: jasmine.createSpy(), leave: jasmine.createSpy() } as any);
  });

  afterEach(() => { bar.ngOnDestroy(); localStorage.clear(); });

  it('starts with what the person chose the last time', () => {
    Object.entries({ mpl_normalize: 'true', mpl_vol_scroll_step: '10', mpl_channel_mode: 'swap', mpl_volume: '0.3' }).forEach(([key, value]) => localStorage.setItem(key, value));
    bar.ngOnInit();
    expect(music.setNormalize).toHaveBeenCalledOnceWith(true);
    expect(player.setChannelMode).toHaveBeenCalledOnceWith('swap');
    expect(player.setVolume).toHaveBeenCalledOnceWith(0.3);
    expect([bar.crossfade, bar.shuffle, bar.repeat, bar.showQueue]).toEqual([3, true, 'all', true]);
    bar.onVolumeWheel({ deltaY: -1, preventDefault: () => {} } as any);
    expect(bar.volume).toBeCloseTo(0.4);
    bar.onVolumeWheel({ deltaY: 1, preventDefault: () => {} } as any);
    expect(bar.volume).toBeCloseTo(0.3);
  });

  it('mutes and comes back to the same volume', () => {
    bar.ngOnInit();
    expect(bar.channelMode).toBe('mono');
    bar.onVolume(range(70));
    bar.onMuteToggle();
    expect([bar.volume, localStorage.getItem('mpl_volume')]).toEqual([0, '0']);
    bar.onMuteToggle();
    expect(bar.volume).toBe(0.7);
  });

  it('shows and moves through the song', () => {
    expect([bar.track, bar.playing, bar.volume, bar.coverUrl, bar.progress]).toEqual([null, false, 1, '', 0]);
    bar.ngOnInit();
    expect([bar.progress, bar.coverUrl, bar.percent(400)]).toEqual([25, '4/a', 100]);
    expect([bar.fmt(NaN), bar.fmt(65)]).toEqual(['0:00', '1:05']);
    bar.onSeek(range(50));
    expect(player.seek).toHaveBeenCalledOnceWith(100);
    bar.toggle(); bar.prev(); bar.next(); bar.toggleShuffle(); bar.toggleRepeat(); bar.openFullscreen(); bar.toggleQueuePanel();
    [player.togglePlay, music.playPrevMain, music.playNextMain, music.toggleShuffle, music.toggleRepeat, layout.toggleFullscreen, layout.toggleQueue]
      .forEach(spy => expect(spy).toHaveBeenCalledTimes(1));
  });

  it('forgets the marked part when the song changes', async () => {
    bar.ngOnInit();
    await Promise.resolve();
    bar.markLoop();
    expect([bar.loopFrom, bar.loopLabelKey]).toEqual([50, 'MUSIC.LOOP_AB_END']);
    playing({ currentTrack: track('b') });
    await Promise.resolve();
    expect([bar.loopFrom, bar.loopLabelKey]).toEqual([null, 'MUSIC.LOOP_AB_START']);
    playing({ loopActive: true });
    expect(bar.loopLabelKey).toBe('MUSIC.LOOP_AB_OFF');
  });

  it('paints the heart from any screen, only for the current song', () => {
    bar.ngOnInit();
    expect(bar.isFav).toBeTrue();
    music.favoriteChanges$.next({ trackPath: 'other', nasPathId: 4, isFavorite: false });
    expect(bar.isFav).toBeTrue();
    music.favoriteChanges$.next({ trackPath: 'a', nasPathId: 4, isFavorite: false });
    expect(bar.isFav).toBeFalse();
    bar.toggleFav();
    expect(music.toggleFavorite).toHaveBeenCalledOnceWith('a', 'A', 'Ana', 'Disco', 4);
    playing({ currentTrack: null });
    bar.toggleFav();
    expect(music.toggleFavorite).toHaveBeenCalledTimes(1);
  });

  it('adds the song to a playlist once', () => {
    bar.ngOnInit();
    bar.togglePlaylistMenu();
    const [mine, other] = bar.playlists;
    bar.addCurrentToPlaylist(mine);
    expect(music.addTrackToPlaylist).not.toHaveBeenCalled();
    bar.addCurrentToPlaylist(other);
    expect(music.addTrackToPlaylist).toHaveBeenCalledOnceWith(2, jasmine.objectContaining({ path: 'a' }), 4);
    expect([bar.trackInPlaylist(other), bar.showPlaylistMenu]).toEqual([true, false]);
    music.addTrackToPlaylist.and.returnValue(throwError(() => ({ error: { error: 'Llena' } })));
    bar.addCurrentToPlaylist({ id: 3, name: 'X' });
    expect(toast.calls.allArgs().map(args => args[0])).toEqual(['info', 'success', 'error']);
    expect(toast.calls.mostRecent().args[2]).toBe('Llena');
    music.getPlaylists.and.returnValue(throwError(() => 0));
    bar.playlists = []; bar.togglePlaylistMenu();
    expect(bar.playlistMenuLoading).toBeFalse();
    bar.closePlaylistMenu();
    expect(bar.showPlaylistMenu).toBeFalse();
  });

  it('says where the song comes from and opens its artist', () => {
    bar.ngOnInit();
    const labels = ['nas', 'ytmusic', 'youtube', 'local'].map(source => { playing({ currentTrack: track('s', { source }) }); return bar.sourceLabelKey; });
    expect(new Set(labels).size).toBe(4);
    bar.openCurrentArtist();
    expect(layout.selectArtist).toHaveBeenCalledOnceWith('Ana');
    playing({ currentTrack: track('s', { artist: ' ' }) });
    bar.openCurrentArtist();
    expect(navigate).toHaveBeenCalledOnceWith(['/modern/artists']);
  });

  it('keeps the sound choices', () => {
    bar.toggleEq(); bar.onCrossfade(range(6)); bar.onChannelMode('left'); bar.toggleNormalize(); bar.toggleReduceAnimations();
    expect([bar.showEq, music.crossfadeDuration, bar.channelModeLabelKey('left'), bar.normalize]).toEqual([true, 6, 'MUSIC.MODERN_CHANNEL_LEFT', true]);
    expect(['mpl_crossfade_seconds', 'mpl_channel_mode', 'mpl_normalize'].map(key => localStorage.getItem(key))).toEqual(['6', 'left', 'true']);
    expect((bar as any).appearance.update).toHaveBeenCalledOnceWith({ reducedMotion: true });
  });

  describe('editor', () => {
    const image = (name = 'c.png', type = 'image/png') => ({ target: { files: [new File(['x'], name, { type })], value: name } } as any);

    beforeEach(() => bar.ngOnInit());

    it('writes on the song it was opened for, even if another one starts', () => {
      const first = bar.track!;
      bar.openMetadataEditor();
      bar.setMetadataField('title', ' Nuevo ');
      const next = track('b', { source: 'youtube' });
      playing({ currentTrack: next, pathId: 9 });
      expect(bar.editTarget?.track).toBe(first);
      expect(bar.editCoverUrl).toBe('4/a');
      bar.onCoverFileSelected(image());
      bar.uploadTrackCover();
      expect(nas.uploadTrackCover).toHaveBeenCalledOnceWith(4, 'a', jasmine.any(File));
      expect([music.coverOverrideMap.has('a'), bar.coverFile]).toEqual([false, null]);
      bar.saveMetadata();
      expect(nas.updateMetadata).toHaveBeenCalledOnceWith(4, 'a', 'Nuevo', 'Ana', 'Disco', '');
      expect([first.title, next.title, bar.showMetadataEditor, bar.editTarget]).toEqual(['Nuevo', 'B', false, null]);
    });

    it('is only for people who may change the library', () => {
      bar.openMetadataEditor();
      mayEdit = false;
      expect(bar.editTarget).toBeNull();
      expect(bar.editCoverUrl).toBe('');
      bar.onCoverFileSelected(image()); bar.uploadTrackCover(); bar.saveMetadata();
      expect(bar.coverFile).toBeNull();
      expect(nas.updateMetadata).not.toHaveBeenCalled();
    });

    it('refuses files that are not pictures and stays open after a failure', () => {
      bar.openMetadataEditor();
      bar.onCoverFileSelected({ target: { files: [] } } as any);
      bar.onCoverFileSelected(image('c.gif', 'image/gif'));
      expect(bar.metadataError).toBe('WINDOWS.MANAGER_COVER_INVALID');
      bar.onCoverFileSelected(image());
      expect([bar.metadataError, bar.coverPreviewUrl.startsWith('blob:')]).toEqual(['', true]);
      nas.uploadTrackCover.and.returnValue(throwError(() => 0)); bar.uploadTrackCover();
      expect(bar.metadataError).toBe('WINDOWS.MANAGER_COVER_ERROR');
      nas.updateMetadata.and.returnValue(throwError(() => ({ error: { error: 'Ocupado' } }))); bar.saveMetadata();
      expect([bar.metadataError, bar.showMetadataEditor]).toEqual(['Ocupado', true]);
      bar.metadataSaving = true; bar.closeMetadataEditor();
      expect(bar.showMetadataEditor).toBeTrue();
      bar.metadataSaving = false; bar.closeMetadataEditor();
      expect([bar.showMetadataEditor, bar.coverPreviewUrl]).toEqual([false, '']);
    });
  });
});
