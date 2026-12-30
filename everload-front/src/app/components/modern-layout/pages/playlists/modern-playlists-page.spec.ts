import { fakeAsync, tick } from '@angular/core/testing';
import { NavigationEnd, convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ModernNoticesService } from '../../notices/modern-notices.service';
import { ModernPlaylistsComponent } from './modern-playlists.component';

describe('Playlists page', () => {
  let page: ModernPlaylistsComponent;
  let music: any;
  let router: any;
  let mix: any;
  let notices: ModernNoticesService;
  let params: BehaviorSubject<any>;
  const event = { stopPropagation: () => {} } as any;
  const list = (id: number, extra: object = {}) => ({ id, name: `L${id}`, tracks: [{ id: 1, trackPath: 'a.mp3', title: 'A' }], ...extra } as any);
  const failure = () => throwError(() => ({ error: {} }));

  beforeEach(() => {
    music = { shuffle: true, playlistTrackRemoved$: new Subject<number>(), favoriteChanges$: new Subject() };
    const answers: Record<string, unknown> = { getPlaylists: [list(1), list(2)], getPublicPlaylists: [list(7)], getSharedPlaylists: [list(5, { collaboratorUsernames: ['ana'] })],
      getAutoPlaylists: [{ id: 'artist', detail: 'Rosalía', tracks: [] }], getPlaylist: list(9), savePlaylist: {}, createPlaylist: {}, deletePlaylist: {}, setPlaylistVisibility: {},
      importPlaylist: { playlist: list(20), skipped: 2, spotifySource: true }, duplicatePlaylist: list(21), searchUsers: ['eva', 'leo'], addPlaylistCollaborator: ['eva'],
      removePlaylistCollaborator: {}, leavePlaylist: {}, removeTrackFromPlaylist: {}, addTrackToPlaylist: {}, search: [] };
    Object.entries(answers).forEach(([name, value]) => music[name] = jasmine.createSpy(name).and.returnValue(of(value)));
    music.setQueue = jasmine.createSpy('setQueue');
    music.toggleShuffle = jasmine.createSpy('toggleShuffle');
    music.getCoverUrlWithCache = (...args: unknown[]) => args.join('|');
    params = new BehaviorSubject(convertToParamMap({}));
    router = { events: new Subject(), url: '/modern/playlists', navigate: jasmine.createSpy(), createUrlTree: (_: unknown, extras: any) => extras.queryParams, serializeUrl: (tree: any) => `/modern/playlists?playlist=${tree.playlist}` };
    music.getPlaybackCoverUrl = () => '';
    notices = new ModernNoticesService(music);
    mix = { on: false, isOn: () => mix.on, toggle: () => mix.on = !mix.on, listen: jasmine.createSpy('listen').and.callFake(() => new Subject().subscribe()) };
    page = new ModernPlaylistsComponent(music, { pathId: 3 } as any, { getCurrentUser: () => ({ username: 'ana' }) } as any, router,
      { queryParamMap: params } as any, { instant: (key: string, extra: any) => `${key} ${extra.artist}` } as any, notices, mix);
    page.ngOnInit();
  });

  afterEach(() => { page.ngOnDestroy(); notices.close(); sessionStorage.removeItem('everload_playlist_link'); });

  it('opens a shared link, also one kept while signing in', () => {
    params.next(convertToParamMap({ playlist: 'x' }));
    expect(page.view).toBe('list');
    params.next(convertToParamMap({ playlist: '9' }));
    expect([page.view, page.selectedPlaylist.id]).toEqual(['detail', 9]);
    page.back();
    expect([page.view, page.selectedPlaylist]).toEqual(['list', null]);
    sessionStorage.setItem('everload_playlist_link', '9');
    params.next(convertToParamMap({}));
    expect(music.getPlaylist).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem('everload_playlist_link')).toBeNull();
    music.getPlaylist.and.returnValue(failure());
    params.next(convertToParamMap({ playlist: '9' }));
    expect(page.actionError).toBe('PLAYLISTS.UNAVAILABLE');
  });

  it('finds out the tempos only while a list with Auto-Mix is open', () => {
    page.openPlaylist(list(1));
    expect(mix.listen).not.toHaveBeenCalled();
    page.toggleMix();
    expect(mix.listen).toHaveBeenCalledTimes(1);
    const asking = mix.listen.calls.mostRecent().returnValue;
    expect(asking.closed).toBeFalse();
    page.back();
    expect(asking.closed).toBeTrue();
    page.openPlaylist(list(1));
    page.toggleMix();
    expect([mix.listen.calls.count(), mix.listen.calls.mostRecent().returnValue.closed]).toEqual([2, true]);
  });

  it('opens an automatic list from a link, or all of them', () => {
    params.next(convertToParamMap({ auto: 'auto:artist:Rosalía' }));
    expect([page.tab, page.view, page.selectedPlaylist.name]).toEqual(['auto', 'detail', 'AUTO.ARTIST Rosalía']);
    page.back();
    expect(router.navigate.calls.mostRecent().args[1].queryParams).toEqual({ playlist: null, auto: null });
    params.next(convertToParamMap({ auto: 'all' }));
    expect([page.tab, page.view]).toEqual(['auto', 'list']);
    router.navigate.calls.reset();
    page.switchTab('mine');
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('drops a song deleted from the queue', () => {
    page.playlists = [list(1, { tracks: [{ id: 1 }, { id: 2 }] })];
    page.openPlaylist(page.playlists[0]);
    music.playlistTrackRemoved$.next(1);
    expect(page.selectedPlaylist.tracks).toEqual([{ id: 2 }]);
    expect(page.playlists[0].tracks).toEqual([{ id: 2 }]);
  });

  it('loads each tab when opened and refreshes the visible one when coming back', () => {
    page.switchTab('community'); page.switchTab('shared'); page.switchTab('community');
    expect([music.getPublicPlaylists.calls.count(), music.getSharedPlaylists.calls.count()]).toEqual([1, 1]);
    router.events.next(new NavigationEnd(1, '', ''));
    expect(music.getPublicPlaylists).toHaveBeenCalledTimes(2);
    page.switchTab('shared'); router.events.next(new NavigationEnd(1, '', ''));
    expect(music.getSharedPlaylists).toHaveBeenCalledTimes(2);
    page.switchTab('auto'); router.events.next(new NavigationEnd(1, '', ''));
    expect(music.getAutoPlaylists).toHaveBeenCalledTimes(2);
    router.url = '/modern/home'; music.getPlaylists.calls.reset();
    router.events.next(new NavigationEnd(1, '', ''));
    expect(music.getPlaylists).not.toHaveBeenCalled();
    for (const name of ['getPlaylists', 'getPublicPlaylists', 'getSharedPlaylists', 'getAutoPlaylists']) music[name].and.returnValue(failure());
    page.load(); page.loadPublic(); page.loadShared(); page.loadAuto();
    expect([page.loading, page.loadingPublic, page.loadingShared, page.loadingAuto]).toEqual([false, false, false, false]);
  });

  it('saves an automatic list once', () => {
    page.switchTab('auto');
    const auto = page.autoPlaylists[0];
    expect(auto).toEqual(jasmine.objectContaining({ id: 'auto:artist:Rosalía', name: 'AUTO.ARTIST Rosalía' }));
    page.openPlaylist(auto);
    music.savePlaylist.and.returnValue(failure()); page.saveAuto();
    expect([page.saving, page.actionError]).toEqual([false, 'PLAYLISTS.ACTION_ERROR']);
    music.savePlaylist.and.returnValue(of({})); page.saveAuto(); page.saveAuto();
    expect(music.savePlaylist).toHaveBeenCalledTimes(2);
    page.openPlaylist(list(1)); page.saveAuto();
    expect(music.savePlaylist).toHaveBeenCalledTimes(2);
  });

  it('creates lists', () => {
    page.create();
    page.newName = ' Nueva '; page.create();
    expect(music.createPlaylist).toHaveBeenCalledOnceWith('Nueva');
    expect(page.newName).toBe('');
    page.newName = 'x'; music.createPlaylist.and.returnValue(failure()); page.create();
    expect([page.creating, page.newName]).toEqual([false, 'x']);
  });

  it('gives time to bring back a deleted list', fakeAsync(() => {
    const names = () => page.playlists.map(pl => pl.id);
    page.delete(99); page.delete(1); page.load();
    expect([names(), page.deleted.name]).toEqual([[2], 'L1']);
    notices.undo(); tick(9000);
    expect([names(), page.deleted]).toEqual([[1, 2], null]);
    expect(music.deletePlaylist).not.toHaveBeenCalled();
    page.delete(1); page.delete(2);
    expect(music.deletePlaylist).toHaveBeenCalledOnceWith(1);
    music.deletePlaylist.and.returnValue(failure()); tick(8000);
    expect(music.deletePlaylist).toHaveBeenCalledWith(2);
    expect([names(), page.actionError]).toEqual([[1, 2], 'PLAYLISTS.ACTION_ERROR']);
    music.deletePlaylist.and.returnValue(of({}));
    page.delete(1); page.ngOnDestroy(); tick(9000);
    expect(music.deletePlaylist).toHaveBeenCalledTimes(3);
  }));

  it('imports and copies lists and opens the new one', () => {
    page.importPlaylist();
    page.importUrl = 'http://list'; page.importName = 'Mía';
    music.importPlaylist.and.returnValue(failure()); page.importPlaylist();
    expect([page.importing, page.actionError, page.importUrl]).toEqual([false, 'PLAYLISTS.IMPORT_ERROR', 'http://list']);
    music.importPlaylist.and.returnValue(of({ playlist: list(20), skipped: 2, spotifySource: true })); page.importPlaylist();
    expect(page.importResult).toEqual({ count: 1, skipped: 2, spotify: true });
    expect(page.selectedPlaylist.id).toBe(20);
    page.duplicate();
    expect([page.playlists[0].id, page.selectedPlaylist.id, page.tab]).toEqual([21, 21, 'mine']);
    music.duplicatePlaylist.and.returnValue(failure()); page.duplicate();
    expect([page.actionBusy, page.actionError]).toEqual([false, 'PLAYLISTS.ACTION_ERROR']);
  });

  it('gives a link even when the browser does not let it be copied', async () => {
    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    await page.copyLink();
    expect(write).not.toHaveBeenCalled();
    page.openPlaylist(list(4)); await page.copyLink();
    expect([page.shareLink, page.linkCopied]).toEqual([`${location.origin}/modern/playlists?playlist=4`, true]);
    write.and.rejectWith(new Error('denied')); await page.copyLink();
    expect(page.linkCopied).toBeFalse();
  });

  it('plays a smart mix without the ordinary shuffle', () => {
    page.playSmart();
    expect(music.toggleShuffle).not.toHaveBeenCalled();
    page.openPlaylist(list(1, { tracks: [{ trackPath: 'a', title: 'A', artist: 'X' }, { trackPath: 'b', title: 'B', artist: 'Y', nasPathId: 8 }] }));
    page.playSmart();
    expect(music.toggleShuffle).toHaveBeenCalledTimes(1);
    expect(music.setQueue.calls.mostRecent().args[1].map((track: any) => track.path).sort()).toEqual(['a', 'b']);
    page.play(page.selectedPlaylist);
    expect(music.setQueue.calls.mostRecent().args[1].map((track: any) => track.nasPathId)).toEqual([3, 8]);
  });

  it('lets owners and collaborators change the songs', () => {
    page.switchTab('shared');
    expect([list(1), page.sharedPlaylists[0], list(30), null].map(item => page.canEditTracks(item))).toEqual([true, true, false, false]);
    page.openPlaylist(page.sharedPlaylists[0]);
    music.getSharedPlaylists.and.returnValue(of([list(5, { name: 'Al día' })]));
    page.removeTrack(1);
    expect([page.selectedPlaylist.name, page.selectedPlaylist.tracks]).toEqual(['L5', []]);
    music.removeTrackFromPlaylist.and.returnValue(failure());
    page.selectedPlaylist.tracks = [{ id: 1, trackPath: 'a.mp3', title: 'A' }];
    page.removeTrack(1); page.removeTrack(77);
    expect(page.selectedPlaylist.name).toBe('Al día');
    page.switchTab('mine'); page.openPlaylist(list(1));
    music.getPlaylists.and.returnValue(of([list(1, { name: 'Fresca' })]));
    page.addTrack({ path: 'z.mp3', nasPathId: 6 } as any);
    expect(music.addTrackToPlaylist).toHaveBeenCalledOnceWith(1, jasmine.objectContaining({ path: 'z.mp3' }), 6);
    expect(page.selectedPlaylist.name).toBe('Fresca');
    page.toggleVisibility(list(1, { isPublic: true }), event);
    expect(music.setPlaylistVisibility).toHaveBeenCalledOnceWith(1, false);
  });

  it('shares with people who are not in the list yet', fakeAsync(() => {
    page.openPlaylist(list(1, { collaboratorUsernames: ['leo'] }));
    page.openShareDialog();
    page.shareUsername = 'e'; page.onShareUsernameInput(); page.onShareUsernameInput(); tick(250);
    expect(music.searchUsers).toHaveBeenCalledTimes(1);
    expect(page.userSuggestions).toEqual(['eva']);
    page.selectUserSuggestion('eva'); page.addCollaborator();
    expect([page.selectedPlaylist.collaboratorUsernames, page.shareUsername]).toEqual([['eva'], '']);
    page.addCollaborator();
    page.shareUsername = 'nadie'; music.addPlaylistCollaborator.and.returnValue(failure()); page.addCollaborator();
    expect([page.shareError, page.sharingBusy]).toEqual(['No se pudo añadir al colaborador', false]);
    page.removeCollaborator('eva');
    expect(page.selectedPlaylist.collaboratorUsernames).toEqual([]);
    music.searchUsers.and.returnValue(failure()); page.onShareUsernameInput(); tick(250);
    page.shareUsername = ' '; page.onShareUsernameInput(); page.closeShareDialog();
    expect([page.userSuggestions, page.showShareDialog]).toEqual([[], false]);
  }));

  it('leaves a shared list after confirming', () => {
    page.switchTab('shared');
    const shared = page.sharedPlaylists[0];
    const ask = spyOn(window, 'confirm').and.returnValue(false);
    page.openPlaylist(shared); page.leavePlaylist(shared, event);
    expect(page.sharedPlaylists.length).toBe(1);
    ask.and.returnValue(true); page.leavePlaylist(shared, event);
    expect([page.sharedPlaylists.length, page.view]).toEqual([0, 'list']);
  });

  it('shows covers and lengths', () => {
    page.openPlaylist(list(1));
    expect(page.isInPlaylist({ path: 'a.mp3' } as any)).toBeTrue();
    expect(page.trackCoverUrl({ trackPath: 'a' })).toBe('3|a|nas');
    expect(page.searchCoverUrl({ path: 'a', nasPathId: 5, source: 'nas' } as any)).toBe('5|a|nas');
    const lasting = (...seconds: any[]) => page.totalTime({ tracks: seconds.map(durationSeconds => ({ durationSeconds })) });
    expect([page.totalTime({}), lasting(null), lasting(150, 60), lasting(3600), lasting(3600, 3600, 1980)]).toEqual(['', '', '4 min', '1 h', '2 h 33 min']);
    expect([page.fmtDur(0), page.fmtDur(125)]).toEqual(['', '2:05']);
  });
});
