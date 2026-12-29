import { of, throwError } from 'rxjs';
import { clearDesktopStorage, desktopHarness, DesktopHarness, song } from './now-playing-harness.spec';

const click = () => jasmine.createSpyObj<Event>('event', ['stopPropagation', 'preventDefault']);
const failure = (error?: string) => throwError(() => ({ error: { error } }));

describe('Windows desktop: music manager', () => {
  let h: DesktopHarness;
  beforeEach(() => {
    clearDesktopStorage();
    spyOnProperty(window, 'innerWidth', 'get').and.returnValue(1440);
    spyOnProperty(window, 'innerHeight', 'get').and.returnValue(900);
    h = desktopHarness();
    h.desktop.ngOnInit();
    h.player$.next({ currentTrack: song('a.mp3', { title: 'Uno', artist: 'Ana' }), playing: true, currentTime: 65, duration: 200, volume: 0.5, pathId: 1 });
  });
  afterEach(() => { h.desktop.ngOnDestroy(); clearDesktopStorage(); });

  it('likes at once and undoes it when the server refuses', () => {
    const track = song('a.mp3');
    h.desktop.toggleLike(click(), track);
    expect(h.desktop.isLiked(track)).toBeTrue();
    h.music.toggleFavorite.and.returnValue(failure());
    h.desktop.toggleLike(click(), track);
    expect(h.desktop.isLiked(track)).toBeTrue();
    h.music.toggleFavorite.and.returnValue(of({ isFavorite: false }));
    h.desktop.toggleLike(click(), track);
    expect(h.desktop.isLiked(track)).toBeFalse();
    h.desktop.toggleLike(click(), track);
    expect(h.desktop.isLiked(track)).withContext('the server has the last word').toBeFalse();
    h.music.toggleFavorite.and.returnValue(failure());
    h.desktop.toggleLike(click(), track);
    expect(h.desktop.isLiked(track)).toBeFalse();
  });

  it('cannot like without knowing the library', () => {
    h.player$.next({ currentTrack: null, pathId: null });
    h.desktop.toggleLike(click(), song('a.mp3'));
    expect(h.music.toggleFavorite).not.toHaveBeenCalled();
    expect(h.desktop.isLiked(song('a.mp3'))).toBeFalse();
  });

  it('loads what each tab shows', () => {
    h.music.getHistory.and.returnValue(of([{ title: 'x' }]));
    h.desktop.openMusicManager('history');
    expect(h.desktop.historyItems.length).toBe(1);
    h.desktop.openMusicManager('stats');
    expect(h.desktop.statsData?.totalPlays).toBe(3);
    h.desktop.openMusicManager('playlists');
    h.desktop.openMusicManager('review');
    expect(h.desktop.metadataReviewStatus).toContain('No hay');
    h.desktop.openMusicManager('artists');
    expect(h.desktop.artistReviewStatus).toContain('No hay');
    expect(h.desktop.activeDesktopWindow).toBe('manager');
    h.desktop.closeMusicManager();
    expect(h.desktop.musicManagerOpen).toBeFalse();
    expect(h.desktop.activeDesktopWindow).not.toBe('manager');
  });

  it('leaves the lists usable when loading fails', () => {
    for (const name of ['getHistory', 'getListeningStats', 'getPlaylists', 'getLibraryOverview', 'getArtistProfiles']) h.music[name].and.returnValue(failure());
    h.desktop.loadMusicHistory(); h.desktop.loadStats(); h.desktop.loadPlaylists(); h.desktop.loadMetadataReview(); h.desktop.loadArtistReview();
    expect(h.desktop.historyItems).toEqual([]);
    expect([h.desktop.statsLoading, h.desktop.playlistsLoading, h.desktop.metadataReviewLoading, h.desktop.artistReviewLoading]).toEqual([false, false, false, false]);
    expect(h.desktop.metadataReviewStatus).toContain('No se pudo');
    expect(h.desktop.artistReviewStatus).toContain('No se pudo');
  });

  it('keeps the manager for those who may edit the library', () => {
    h.auth.canManageNas.and.returnValue(false);
    h.desktop.openMusicManager();
    expect(h.desktop.musicManagerOpen).toBeFalse();
    h.desktop.loadMetadataReview(); h.desktop.loadArtistReview();
    expect(h.desktop.metadataReviewStatus).toContain('permisos');
    expect(h.desktop.artistReviewStatus).toContain('permisos');
    h.desktop.saveMetadata();
    expect(h.nas.updateMetadata).not.toHaveBeenCalled();
  });

  it('asks for a library before reviewing', () => {
    h.player$.next({ currentTrack: null, pathId: null });
    h.queue$.next({ tracks: [], pathId: 0, index: -1 });
    h.desktop.loadMetadataReview(); h.desktop.loadArtistReview();
    expect(h.desktop.metadataReviewStatus).toContain('Selecciona');
    expect(h.desktop.artistReviewStatus).toContain('Selecciona');
  });

  it('reviews incomplete songs, one suggestion at a time', () => {
    h.music.getLibraryOverview.and.returnValue(of({ tracks: [
      song('bien.mp3', { title: 'Bien', artist: 'Ana', album: 'Disco' }), song('mal.mp3', { title: 'mal.mp3', artist: 'AnaVEVO official' })
    ] }));
    h.desktop.loadMetadataReview();
    const [item] = h.desktop.metadataReviewItems;
    expect(h.desktop.metadataReviewItems.length).toBe(1);
    expect(item.reason).toContain('título, artista, álbum');
    h.desktop.acceptReviewMetadata(item);
    expect(h.nas.updateMetadata).not.toHaveBeenCalled();
    h.desktop.previewReviewMetadata(item);
    expect(item.status).toBe('error');
    h.music.fetchYoutubeMetadata.and.returnValue(failure());
    h.desktop.previewReviewMetadata(item);
    expect(item.status).toBe('error');
    h.music.fetchYoutubeMetadata.and.returnValue(of({ found: true, title: 'Mal', artist: 'Ana' }));
    h.desktop.previewReviewMetadata(item);
    expect(item.status).toBe('suggested');
    h.nas.updateMetadata.and.returnValue(failure());
    h.desktop.acceptReviewMetadata(item);
    expect(item.status).toBe('error');
    h.nas.updateMetadata.and.returnValue(of({}));
    h.desktop.acceptReviewMetadata(item);
    expect(item.track.title).toBe('Mal');
    expect(item.status).toBe('saved');
    h.desktop.rejectReviewMetadata(item);
    expect(item.suggestion).toBeUndefined();
  });

  it('finds artists without a picture and stores the accepted one', () => {
    h.music.getLibraryOverview.and.returnValue(of({ tracks: [
      song('1', { artist: 'Ana feat. Beto' }), song('2', { artist: 'Ana' }), song('3', { artist: 'Con Foto' }), song('4', { artist: 'Unknown' })
    ] }));
    h.music.getArtistProfiles.and.returnValue(of([{ id: 5, name: 'Con Foto', imageUrl: '/foto.jpg' }, { id: 6, name: 'Beto', aliases: 'B, Betito' }]));
    h.desktop.loadArtistReview();
    expect(h.desktop.artistReviewItems.map(item => [item.artist, item.tracks.length])).toEqual([['Ana', 2], ['Beto', 1]]);
    const [ana, beto] = h.desktop.artistReviewItems;
    h.desktop.acceptArtistImage(ana);
    expect(h.music.createArtistProfile).not.toHaveBeenCalled();
    h.desktop.previewArtistImage(ana);
    expect(ana.status).toBe('error');
    h.music.getArtistImage.and.returnValue(failure());
    h.desktop.previewArtistImage(ana);
    expect(ana.status).toBe('error');
    h.music.getArtistImage.and.returnValue(of({ found: true, imageUrl: 'http://img/a.jpg' }));
    h.desktop.previewArtistImage(ana); h.desktop.previewArtistImage(beto);
    h.music.createArtistProfile.and.returnValue(failure());
    h.desktop.acceptArtistImage(ana);
    expect(ana.status).toBe('error');
    h.music.createArtistProfile.and.returnValue(of({ id: 9, name: 'Ana' }));
    h.music.uploadArtistImageFromUrl.and.returnValue(of({ id: 9, name: 'Ana', imageUrl: '/a.jpg' }));
    h.desktop.acceptArtistImage(ana);
    expect(ana.imageUrl).toBe('http://back/a.jpg');
    h.music.uploadArtistImageFromUrl.and.returnValue(failure());
    h.desktop.acceptArtistImage(beto);
    expect(beto.status).toBe('error');
    h.desktop.rejectArtistImage(beto);
    h.desktop.loadArtistReview();
    expect(h.desktop.artistReviewItems.map(item => item.artist)).toEqual(['Ana']);
  });

  it('creates, renames and deletes playlists', () => {
    h.desktop.createPlaylist();
    expect(h.music.createPlaylist).not.toHaveBeenCalled();
    h.music.createPlaylist.and.returnValue(of({ id: 1, name: 'Fiesta', tracks: [] }));
    h.desktop.newPlaylistName = ' Fiesta ';
    h.desktop.createPlaylist();
    expect(h.music.createPlaylist).toHaveBeenCalledOnceWith('Fiesta');
    expect(h.desktop.newPlaylistName).toBe('');
    h.desktop.startRenamePlaylist(h.desktop.playlists[0], click());
    h.desktop.renamingPlaylistName = '  ';
    h.desktop.confirmRenamePlaylist(h.desktop.playlists[0]);
    expect(h.music.renamePlaylist).not.toHaveBeenCalled();
    h.desktop.renamingPlaylistName = 'Calma';
    h.music.renamePlaylist.and.returnValue(of({ id: 1, name: 'Calma' }));
    h.desktop.confirmRenamePlaylist(h.desktop.playlists[0]);
    expect(h.desktop.playlists[0].name).toBe('Calma');
    expect(h.desktop.renamingPlaylistId).toBeNull();
    h.desktop.deletePlaylist(1, click());
    expect(h.desktop.playlists).toEqual([]);
  });

  it('plays a playlist skipping what is no longer there', () => {
    const list = { id: 1, tracks: [
      { trackPath: 'x', available: false, nasPathId: 2 }, { trackPath: 'y', title: 'Y', nasPathId: 2, durationSeconds: 9 }, { trackPath: 'z', nasPathId: 3 }
    ] };
    h.desktop.playSelectedPlaylist(); h.desktop.playPlaylistTrack(0); h.desktop.playPlaylist({ tracks: [] });
    h.desktop.playPlaylist({ tracks: [{ trackPath: 'x', available: false }] });
    expect(h.music.setQueue).not.toHaveBeenCalled();
    h.desktop.selectPlaylist(list);
    h.desktop.playPlaylistTrack(0);
    expect(h.music.setQueue).not.toHaveBeenCalled();
    h.desktop.playSelectedPlaylist();
    expect(h.music.setQueue.calls.mostRecent().args[1].map((track: any) => track.path)).toEqual(['y', 'z']);
    h.desktop.playPlaylistTrack(2);
    expect(h.music.setQueue.calls.mostRecent().args[0]).toBe(3);
    expect(h.music.setQueue.calls.mostRecent().args[2]).toBe(1);
  });

  it('adds each song once and refreshes the chosen playlist', () => {
    h.music.getPlaylists.and.returnValue(of([{ id: 1, tracks: [{ id: 4, trackPath: 'd.mp3' }] }, { id: 2, tracks: [{ trackPath: 'a.mp3', nasPathId: 1 }] }]));
    h.desktop.loadPlaylists();
    expect(h.desktop.selectedPlaylist.id).toBe(1);
    expect(h.desktop.isCurrentTrackInPlaylist(h.desktop.playlists[1])).toBeTrue();
    h.desktop.addCurrentTrackToPlaylist(2);
    expect(h.music.addTrackToPlaylist).not.toHaveBeenCalled();
    h.desktop.addCurrentTrackToPlaylist(1);
    h.desktop.addTrackToSelectedPlaylist(song('b.mp3'), click());
    expect(h.music.addTrackToPlaylist).toHaveBeenCalledTimes(2);
    h.desktop.removeSelectedPlaylistTrack(99); h.desktop.removeSelectedPlaylistTrack(4, click());
    expect(h.music.removeTrackFromPlaylist).toHaveBeenCalledOnceWith(1, 4);
    h.desktop.selectPlaylist(h.desktop.playlists[1]);
    h.desktop.addTrackToSelectedPlaylist(song('a.mp3'));
    expect(h.music.addTrackToPlaylist).toHaveBeenCalledTimes(2);
    h.music.getPlaylists.and.returnValue(of(null));
    h.desktop.loadPlaylists();
    expect(h.desktop.selectedPlaylist).toBeNull();
    h.desktop.addTrackToSelectedPlaylist(song('c')); h.desktop.removeSelectedPlaylistTrack(1);
    expect(h.music.removeTrackFromPlaylist).toHaveBeenCalledTimes(1);
  });

  it('looks for songs to add, by text or from the whole library', () => {
    const found = [song('carpeta', { directory: true }), song('b.mp3')];
    h.music.getLibraryOverview.and.returnValue(of({ tracks: found }));
    h.desktop.searchTracksForPlaylist();
    expect(h.desktop.playlistLibraryTracks.map(track => track.path)).toEqual(['b.mp3']);
    h.desktop.playlistSearchQuery = ' b ';
    h.music.search.and.returnValue(of(found));
    h.desktop.searchTracksForPlaylist();
    expect(h.music.search).toHaveBeenCalledWith(1, undefined, 'b', 80);
    h.music.search.and.returnValue(failure());
    h.desktop.searchTracksForPlaylist();
    expect(h.desktop.playlistLibraryTracks).toEqual([]);
    h.desktop.playlistSearchQuery = '';
    h.music.getLibraryOverview.and.returnValue(failure());
    h.desktop.searchTracksForPlaylist();
    expect(h.desktop.playlistLibraryLoading).toBeFalse();
  });

  it('follows timed lyrics and falls back to plain text', () => {
    h.music.getLyrics.and.returnValue(of({ source: 'lrclib', lrc: '[01:10.50]Dos\n[00:05.1]Uno' }));
    h.player$.next({ currentTrack: song('l1'), pathId: 1, currentTime: 65 });
    expect(h.desktop.lyricsLines).toEqual([{ time: 5.1, text: 'Uno' }, { time: 70.5, text: 'Dos' }]);
    expect(h.desktop.currentLyricIndex).toBe(0);
    h.music.getLyrics.and.returnValue(of({ source: 'lrclib_plain', plain: 'texto' }));
    h.player$.next({ currentTrack: song('l2'), pathId: 1, currentTime: 0 });
    expect(h.desktop.lyricsPlain).toBe('texto');
    expect(h.desktop.currentLyricIndex).toBe(-1);
    h.desktop.loadLyricsForTrack();
    expect(h.music.getLyrics).withContext('the same song is not asked twice').toHaveBeenCalledTimes(3);
    h.music.getLyrics.and.returnValue(failure());
    h.player$.next({ currentTrack: song('l3'), pathId: 1 });
    expect(h.desktop.lyricsLoading).toBeFalse();
    h.player$.next({ currentTrack: song('yt', { source: 'youtube' }), pathId: 1 });
    expect(h.desktop.lyricsSource).toBe('none');
  });

  it('reorders the queue without losing the song that plays', () => {
    h.queue$.next({ tracks: [song('z', { artist: 'Zoe' }), song('a.mp3', { artist: 'Ana', duration: 65 }), song('m', { artist: 'Mia' })], pathId: 1, index: 1 });
    const last = () => h.music.updateQueue.calls.mostRecent().args;
    expect(h.desktop.queueDurationLabel).toBe('1:05');
    h.desktop.playQueueTrack(9);
    expect(h.music.setQueue).not.toHaveBeenCalled();
    h.desktop.playQueueTrack(2);
    expect(h.music.setQueue.calls.mostRecent().args[2]).toBe(2);
    h.desktop.moveQueueTrack(0, -1);
    expect(h.music.updateQueue).not.toHaveBeenCalled();
    h.desktop.moveQueueTrack(1, -1);
    expect([last()[1].map((track: any) => track.path), last()[2]]).toEqual([['a.mp3', 'z', 'm'], 0]);
    h.desktop.removeQueueTrack(0);
    expect([last()[1].length, last()[2]]).toEqual([2, 0]);
    h.desktop.sortWaQueue();
    expect([last()[1].map((track: any) => track.path), last()[2]]).toEqual([['a.mp3', 'm', 'z'], 0]);
    h.desktop.removeWaQueueSelection();
    h.desktop.toggleWaQueueSelection(0, click()); h.desktop.toggleWaQueueSelection(2, click()); h.desktop.toggleWaQueueSelection(2, click());
    h.desktop.removeWaQueueSelection();
    expect([last()[1].length, last()[2]]).toEqual([2, 0]);
    h.desktop.selectAllWaQueue();
    expect(h.desktop.waQueueSelection.size).toBe(3);
    h.desktop.selectAllWaQueue();
    expect(h.desktop.waQueueSelection.size).toBe(0);
    h.desktop.clearQueue();
    expect(last()).toEqual([1, [], -1]);
  });

  it('plays from the history when the song still exists', () => {
    h.desktop.playHistoryItem({ available: false, trackPath: 'x' });
    h.desktop.playHistoryItem({});
    expect(h.music.setQueue).not.toHaveBeenCalled();
    h.desktop.playHistoryItem({ trackPath: 'disco/x.mp3', nasPathId: 4 });
    expect(h.music.setQueue.calls.mostRecent().args[0]).toBe(4);
    expect(h.music.setQueue.calls.mostRecent().args[1][0].name).toBe('x.mp3');
  });

  it('exports the metadata as JSON and CSV', async () => {
    const files: Blob[] = [];
    spyOn(URL, 'createObjectURL').and.callFake(blob => { files.push(blob as Blob); return 'blob:x'; });
    spyOn(URL, 'revokeObjectURL');
    const link = spyOn(HTMLAnchorElement.prototype, 'click');
    h.desktop.downloadQueueMetadata();
    expect(link).not.toHaveBeenCalled();
    h.desktop.downloadCurrentMetadata();
    h.desktop.historyItems = [{ title: 'Con "comillas"', trackPath: 'p' }];
    h.desktop.downloadHistoryMetadata('csv');
    expect(JSON.parse(await files[0].text())[0].path).toBe('a.mp3');
    const csv = (await files[1].text()).split('\n');
    expect(csv[0]).toBe('title,artist,album,path,duration,playedAt,nasPathId');
    expect(csv[1]).toContain('"Con ""comillas"""');
  });

  it('edits the metadata of the current song', () => {
    const track = h.player$.value.currentTrack;
    h.desktop.openMetadataEdit();
    expect([h.desktop.metaTitle, h.desktop.metaArtist]).toEqual(['Uno', 'Ana']);
    h.desktop.metaTitle = 'Otro';
    h.nas.updateMetadata.and.returnValue(failure());
    spyOn(console, 'error');
    h.desktop.saveMetadata();
    expect(h.desktop.musicManagerStatus).toContain('ERROR');
    expect(track.title).toBe('Uno');
    h.nas.updateMetadata.and.returnValue(of({}));
    h.desktop.saveMetadata();
    expect(track.title).toBe('Otro');
    expect(h.desktop.metadataEditing).toBeFalse();
    h.desktop.openMetadataEdit(); h.desktop.cancelMetadataEdit();
    expect(h.desktop.metadataEditing).toBeFalse();
    h.desktop.refreshCoverForCurrentTrack();
    expect(h.music.fetchCoverIfNeeded).toHaveBeenCalledWith(track, true);
  });

  it('saves on the song that was being edited even if another one starts', () => {
    const track = h.player$.value.currentTrack;
    h.nas.updateMetadata.and.returnValue(of({}));
    h.nas.uploadTrackCover.and.returnValue(of({}));
    h.desktop.openMetadataEdit();
    h.desktop.metaTitle = 'Otro';
    const next = song('siguiente.mp3', { title: 'Siguiente' });
    h.player$.next({ ...h.player$.value, currentTrack: next });
    h.desktop.coverFile = new File(['x'], 'c.png', { type: 'image/png' });
    h.desktop.uploadTrackCover();
    h.desktop.saveMetadata();
    expect(h.nas.uploadTrackCover.calls.mostRecent().args[1]).toBe(track.path);
    expect(h.nas.updateMetadata.calls.mostRecent().args[1]).toBe(track.path);
    expect([track.title, next.title]).toEqual(['Otro', 'Siguiente']);
    h.desktop.openMetadataEdit();
    expect(h.desktop.metaTitle).toBe('Siguiente');
  });

  it('proposes metadata from the web and lets it be rejected', () => {
    h.desktop.fetchYoutubeMetadata();
    expect(h.desktop.musicManagerStatus).toContain('NOT_FOUND');
    h.music.fetchYoutubeMetadata.and.returnValue(failure());
    h.desktop.fetchYoutubeMetadata();
    expect(h.desktop.metadataYtLoading).toBeFalse();
    h.music.fetchYoutubeMetadata.and.returnValue(of({ found: true, title: 'Nuevo' }));
    h.desktop.fetchYoutubeMetadata(); h.desktop.rejectMetadataSuggestion();
    expect(h.desktop.metadataSuggestion).toBeNull();
    h.desktop.openMetadataEdit(); h.desktop.fetchYoutubeMetadata(); h.desktop.applyMetadataSuggestion();
    expect([h.desktop.metaTitle, h.desktop.metaArtist]).toEqual(['Nuevo', 'Ana']);
  });

  it('accepts only pictures of a reasonable size as cover', () => {
    const pick = (file?: File) => h.desktop.onCoverFileSelected({ target: { files: file ? [file] : [], value: 'x' } } as any);
    pick();
    pick(new File(['x'], 'a.txt', { type: 'text/plain' }));
    expect(h.desktop.musicManagerStatus).toContain('INVALID');
    h.desktop.uploadTrackCover();
    expect(h.nas.uploadTrackCover).not.toHaveBeenCalled();
    pick(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(h.desktop.coverPreviewUrl).toContain('blob:');
    h.nas.uploadTrackCover.and.returnValue(failure('Sin espacio'));
    h.desktop.uploadTrackCover();
    expect(h.desktop.musicManagerStatus).toBe('Sin espacio');
    h.nas.uploadTrackCover.and.returnValue(of({}));
    h.desktop.uploadTrackCover();
    expect(h.desktop.musicManagerStatus).toContain('SAVED');
    expect(h.desktop.coverPreviewUrl).toBe('');
  });

  it('seeks and changes the volume within bounds', () => {
    const bar = { getBoundingClientRect: () => ({ left: 100, width: 200 }) };
    h.desktop.onSeek({ currentTarget: bar, clientX: 200 } as any);
    expect(h.player.seek).toHaveBeenCalledWith(100);
    h.desktop.seekWa(999);
    expect(h.player.seek).toHaveBeenCalledWith(200);
    h.desktop.setDesktopVolume('150');
    expect(h.player.setVolume).toHaveBeenCalledWith(1);
    h.desktop.nudgeDesktopVolume(-10);
    expect(h.player.setVolume).toHaveBeenCalledWith(0.4);
    h.desktop.toggleDesktopMute();
    expect(h.player.setVolume).toHaveBeenCalledWith(0);
    h.player$.next({ ...h.player$.value, volume: 0 });
    h.desktop.toggleDesktopMute();
    expect(h.player.setVolume.calls.mostRecent().args).toEqual([0.5]);
  });

  it('describes the song in the labels of the desktop', () => {
    expect(h.desktop.currentTrackSizeLabel).toBe('2.0 KB');
    expect(h.desktop.messengerPersonalMessage).toBe('♫ Uno - Ana');
    expect(h.desktop.waTimeLabel).toBe('1:05');
    h.desktop.waRemainingTime = true;
    expect(h.desktop.waTimeLabel).toBe('-2:15');
    expect(h.desktop.playerHasCover()).toBeTrue();
    expect(h.desktop.fmt(0)).toBe('—');
    h.player$.next({ currentTrack: null, playing: false });
    expect(h.desktop.currentTrackSizeLabel).toBe('-');
    expect(h.desktop.messengerPersonalMessage).toBe('EverLoad');
  });

  it('sets the equaliser and the channels', () => {
    h.desktop.setChannelMode('mono');
    expect(h.music.deckBPlayer.setChannelMode).toHaveBeenCalledWith('mono');
    h.desktop.applyEqPreset([1, 2, 3, 4, 5]);
    expect(h.desktop.eqBands).toEqual([1, 2, 3, 4, 5]);
    h.desktop.resetEq();
    expect(h.desktop.eqBands).toEqual([0, 0, 0, 0, 0]);
    h.desktop.applyWaEqPreset('import-3');
    expect(h.desktop.waEqPreset).toBe('flat');
    h.desktop.waImportedPresets = [{ name: 'Mío', bands: new Array(10).fill(2), preamp: 1 }];
    h.desktop.applyWaEqPreset('import-0');
    expect([h.desktop.waPreamp, h.desktop.waEqBands[4]]).toEqual([1, 2]);
    h.desktop.setWaBalance('-500');
    expect(h.player.setBalance).toHaveBeenCalledOnceWith(-1);
  });

  for (const mode of ['bars', 'wave', 'scope'] as const) {
    it(`draws the ${mode} with and without signal`, () => {
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'display:block;width:160px;height:80px';
      document.body.appendChild(canvas);
      const frame = spyOn(window, 'requestAnimationFrame').and.returnValue(7);
      const painted = () => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0);
      try {
        h.desktop.startViz();
        expect(frame).withContext('waits for the canvas').toHaveBeenCalledTimes(1);
        h.desktop.panelCanvas = { nativeElement: canvas };
        h.desktop.vizMode = mode;
        h.desktop.startViz();
        expect(painted()).toBeTrue();
        h.player.getFrequencyData.and.returnValue(new Uint8Array(256).fill(200));
        h.player.getTimeDomainData.and.returnValue(new Uint8Array(256).map((_, index) => index));
        h.desktop.startViz();
        expect(painted()).toBeTrue();
      } finally { canvas.remove(); }
    });
  }
});
