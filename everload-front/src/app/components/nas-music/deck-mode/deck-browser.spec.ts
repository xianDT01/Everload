import { ElementRef, NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { MusicMetadataDto } from '../../../services/music.service';
import { DeckModeComponent } from './deck-mode.component';

const track = (path: string, extra: Partial<MusicMetadataDto> = {}) => ({
  name: path, path, directory: false, size: 0, lastModified: '', title: '', artist: '', album: '', duration: 0, format: '', bpm: 0, hasCover: false, source: 'nas', ...extra
}) as MusicMetadataDto;
const value = (number: number) => ({ target: { value: String(number) } }) as any;

function newPlayer() {
  return {
    state$: new BehaviorSubject<any>({ currentTrack: null, playing: false, currentTime: 0, duration: 0, volume: 1, pathId: null }),
    ...jasmine.createSpyObj('player', ['setVolume', 'setEq', 'setPlaybackRate', 'setComboFilter', 'setDelayFX', 'seek', 'setLoop', 'disableLoop', 'load', 'pause', 'togglePlay', 'cue', 'resumeAudioContext']),
    getTimeDomainData: jasmine.createSpy('samples').and.returnValue(null)
  };
}

/** A folder of the File System Access API. */
const folder = (name: string, ...entries: any[]) => ({ kind: 'directory', name, async *values() { yield* entries; } });
const file = (name: string) => ({ kind: 'file', name, getFile: async () => new File(['x'], name) });
const uploaded = (path: string) => Object.defineProperty(new File(['x'], path.split('/').pop()!), 'webkitRelativePath', { value: path });

describe('DJ decks: browser, queue and controls', () => {
  let a: ReturnType<typeof newPlayer>, b: ReturnType<typeof newPlayer>, dj: DeckModeComponent, music: any, http: any, midi: any;

  const playing = (deck: typeof a, extra: object) => deck.state$.next({ currentTrack: track('x'), playing: true, currentTime: 10, duration: 100, volume: 1, pathId: 1, ...extra });

  beforeEach(() => {
    jasmine.clock().install();
    localStorage.removeItem('ev_dj_deck_height_pct');
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()] });
    a = newPlayer(); b = newPlayer();
    music = {
      deckAPlayer: a, deckBPlayer: b, getCoverUrl: (id: number, path: string) => `cover/${id}/${path}`,
      ...jasmine.createSpyObj('music', { browse: of({ items: [track('rock', { directory: true }), track('uno'), track('dos')] }), search: of([]) })
    };
    http = jasmine.createSpyObj('http', { get: of({ items: [{ id: { videoId: 'v1' }, snippet: { title: 'Uno', channelTitle: 'Ana' } }, { id: 'v2' }] }) });
    midi = {
      devices$: new BehaviorSubject<any[]>([]), activeDeviceId$: new BehaviorSubject<string | null>(null), isLearning$: new BehaviorSubject(false),
      action$: new Subject<any>(), autoDetected$: new Subject<any>(),
      ...jasmine.createSpyObj('midi', ['requestAccess', 'setActiveDevice', 'startLearning', 'stopLearning', 'clearMapping', 'resetToPreset'])
    };
    dj = TestBed.runInInjectionContext(() => new DeckModeComponent(music, { getPaths: () => of([{ id: 1, name: 'Música' }, { id: 2, name: 'Otra' }]) } as any,
      http, {} as any, midi, TestBed.inject(NgZone)));
    dj.ngOnInit();
  });
  afterEach(() => { dj.ngOnDestroy(); jasmine.clock().uninstall(); localStorage.removeItem('ev_dj_deck_height_pct'); });

  it('mixes both decks with equal power', () => {
    dj.onCrossfade(value(-1));
    expect(a.setVolume.calls.mostRecent().args[0]).toBeCloseTo(1);
    expect(b.setVolume.calls.mostRecent().args[0]).toBeCloseTo(0);
    expect([dj.crossPctA(), dj.crossPctB()]).toEqual([100, 0]);
    dj.onCrossfade(value(0)); dj.onVolA(value(0.5)); dj.onVolB(value(1)); dj.toggleMute('B');
    expect(a.setVolume.calls.mostRecent().args[0]).toBeCloseTo(0.3536, 3);
    expect(b.setVolume.calls.mostRecent().args[0]).toBe(0);
    dj.toggleMute('A');
    expect(a.setVolume.calls.mostRecent().args[0]).toBe(0);
  });

  for (const deck of ['A', 'B'] as const) {
    it(`sends every control of deck ${deck} to its own player`, () => {
      const [own, other] = deck === 'A' ? [a, b] : [b, a];
      dj.onEqChange(deck, 'mid', value(4)); dj.resetEq(deck, 'mid');
      expect(own.setEq.calls.allArgs()).toEqual([['mid', 4], ['mid', 0]]);
      dj.onFilterChange(deck, value(30)); dj.resetFilter(deck);
      expect(own.setComboFilter.calls.allArgs()).toEqual([[30], [0]]);
      dj.onFxChange(deck, 'level', value(0.7));
      expect(own.setDelayFX).toHaveBeenCalledOnceWith(0.7, 0.5, 0.5);
      dj.setPitchValue(deck, 9);
      expect(own.setPlaybackRate).toHaveBeenCalledOnceWith(1.1);
      expect(dj.getPitchPct(deck)).toBe('+10.0%');
      dj.setPitchValue(deck, NaN); dj.resetPitch(deck);
      expect(dj.getPitchPct(deck)).toBe('0.0%');
      dj.togglePlay(deck); dj.cue(deck); dj.onSeek(deck, value(12)); dj.resetTrack(deck);
      expect(own.togglePlay).toHaveBeenCalledTimes(1);
      expect(own.cue).toHaveBeenCalledTimes(1);
      expect(own.seek.calls.allArgs()).toEqual([[12], [0]]);
      dj.loadYoutube(deck, { id: 'v2' });
      dj.ytDirectUrl = 'https://www.youtube.com/watch?v=abcdefghijk'; dj.loadDirectUrl(deck); dj.loadDirectUrl(deck);
      dj.ytDirectUrl = 'https://example.com'; dj.loadDirectUrl(deck);
      expect(own.load.calls.allArgs().map((args: any) => args[0].path)).toEqual(['v2', 'abcdefghijk']);
      for (const name of ['setEq', 'setComboFilter', 'setDelayFX', 'setPlaybackRate', 'togglePlay', 'cue', 'seek', 'load']) expect(other[name]).withContext(name).not.toHaveBeenCalled();
    });

    it(`obeys the controller for deck ${deck}`, () => {
      const own = deck === 'A' ? a : b;
      playing(a, { currentTrack: track('uno', { bpm: 120 }) }); playing(b, { currentTrack: track('uno', { bpm: 120 }), currentTime: 50 });
      const send = (id: string, normalizedValue = 1) => midi.action$.next({ actionId: `${id}_${deck}`, normalizedValue, rawValue: 127, pressed: true });
      for (const id of ['VOL', 'PLAY', 'CUE', 'SYNC', 'NEXT', 'PREV', 'RESET', 'EQ_LOW', 'EQ_MID', 'EQ_HIGH', 'PITCH', 'MUTE', 'LOOP_4', 'JUMP_BACK', 'JUMP_FORWARD', 'TAP', 'LOOP_HALF', 'LOOP_DOUBLE']) send(id);
      expect(own.setEq.calls.allArgs()).toEqual([['low', 15], ['mid', 15], ['high', 15]]);
      expect(own.setPlaybackRate).toHaveBeenCalledOnceWith(1.1);
      expect(own.togglePlay).toHaveBeenCalledTimes(1);
      expect(own.cue).toHaveBeenCalledTimes(1);
      expect(own.load.calls.allArgs().map((args: any) => args[0].path)).toEqual(['dos', 'uno']);
      expect(own.setLoop).toHaveBeenCalledTimes(1);
      expect(own.setVolume.calls.mostRecent().args[0]).withContext('muted').toBe(0);
      midi.action$.next({ actionId: `PLAY_${deck}`, normalizedValue: 0, rawValue: 0 });
      expect(own.togglePlay).withContext('releasing the button').toHaveBeenCalledTimes(1);
      midi.action$.next({ actionId: 'CROSSFADER', normalizedValue: 0.5, rawValue: 64 });
      expect(dj.crossValue).toBe(0);
    });
  }

  it('leaves YouTube songs without effects', () => {
    playing(a, { currentTrack: track('v', { source: 'youtube' }) });
    dj.setEqValue('A', 'low', 3); dj.onFilterChange('A', value(3)); dj.onFxChange('A', 'time', value(1)); dj.setPitchValue('A', 0.1);
    expect([a.setEq, a.setComboFilter, a.setDelayFX, a.setPlaybackRate].some(spy => spy.calls.any())).toBeFalse();
    expect(dj.coverUrl(dj.stateA)).toContain('/v/hqdefault.jpg');
    expect(dj.browserCover(dj.stateA!.currentTrack!)).toContain('/v/mqdefault.jpg');
    expect(dj.hasCoverToShow(dj.stateA)).toBeTrue();
  });

  it('shows covers and times', () => {
    expect([dj.coverUrl(null), dj.hasCoverToShow(null), dj.remaining(null), dj.progressPct(null)]).toEqual(['', false, '0:00', 0]);
    playing(a, { currentTrack: track('uno', { hasCover: true }) });
    expect([dj.coverUrl(dj.stateA), dj.hasCoverToShow(dj.stateA), dj.remaining(dj.stateA), dj.progressPct(dj.stateA)]).toEqual(['cover/1/uno', true, '1:30', 10]);
    expect(dj.browserCover(track('sin'))).toBe('');
    dj.coverOverrideMap.set('uno', 'otra.jpg');
    expect([dj.coverUrl(dj.stateA), dj.browserCover(track('uno')), dj.hasCoverToShow(dj.stateA)]).toEqual(['otra.jpg', 'otra.jpg', true]);
  });

  it('aligns one deck with the other', () => {
    expect(dj.canSync('A')).toBeFalse();
    dj.sync('A');
    playing(a, {}); playing(b, { currentTime: 50, duration: 200 });
    dj.sync('A'); dj.sync('B');
    expect(a.seek).toHaveBeenCalledOnceWith(25);
    expect(b.seek).toHaveBeenCalledOnceWith(20);
    dj.syncBpm('A');
    expect(a.setPlaybackRate).withContext('unknown tempo').not.toHaveBeenCalled();
  });

  it('remembers cues until they are cleared', () => {
    dj.jumpToHotCue('B', 0); dj.setHotCue('B', 0);
    expect(b.seek).not.toHaveBeenCalled();
    playing(b, { currentTime: 33 });
    dj.setHotCue('B', 0); dj.jumpToHotCue('B', 0);
    expect(b.seek).toHaveBeenCalledOnceWith(33);
    dj.clearHotCue('B', 0, { stopPropagation: () => {} } as Event); dj.jumpToHotCue('B', 0);
    expect(b.seek).toHaveBeenCalledTimes(1);
  });

  it('plays the queue from the library each song came from', () => {
    dj.addToQueue('A', track('cola', { title: 'Cola' }), 1); dj.addToQueue('A', track('v', { source: 'youtube' })); dj.addToQueue('A', track('blob:x', { source: 'local' }));
    dj.addToQueue('B', track('z')); dj.addToQueue('B', track('y'));
    expect(dj.queueTrackLabel(dj.queueA[0])).toBe('Cola');
    dj.selectPath(2);
    playing(a, { currentTime: 50 }); a.state$.next({ ...a.state$.value, playing: false });
    expect(a.load).withContext('a pause is not the end').not.toHaveBeenCalled();
    const finish = () => { playing(a, { currentTime: 99 }); a.state$.next({ ...a.state$.value, playing: false }); };
    finish();
    expect(a.load.calls.mostRecent().args).toEqual([jasmine.objectContaining({ path: 'cola' }), 1]);
    finish();
    expect(a.load.calls.mostRecent().args).toEqual([jasmine.objectContaining({ path: 'v', source: 'youtube' }), -1]);
    finish();
    expect(dj.queueA).toEqual([]);
    dj.removeFromQueue('B', 0);
    expect(dj.queueB.map(item => item.track.path)).toEqual(['y']);
    dj.clearQueue('B'); dj.clearQueue('A');
    expect(dj.queueB).toEqual([]);
  });

  it('writes in the history what was really listened to', () => {
    playing(a, {});
    jasmine.clock().tick(5000);
    a.state$.next({ ...a.state$.value, playing: false });
    jasmine.clock().tick(20000);
    expect(dj.sessionHistory).toEqual([]);
    playing(a, {}); jasmine.clock().tick(16000);
    a.state$.next({ ...a.state$.value, playing: false }); playing(a, {}); jasmine.clock().tick(16000);
    expect(dj.sessionHistory.map(item => item.path)).toEqual(['x']);
    dj.browserTab = 'history'; dj.selectedIndex = 0;
    expect([dj.galleryTracks.length, dj.selectedBrowserTrack?.path]).toEqual([1, 'x']);
    dj.clearHistory();
    expect(dj.selectedBrowserTrack).toBeNull();
  });

  it('browses the NAS by folders, breadcrumbs and search', () => {
    expect([dj.isRoot, dj.folders.length, dj.tracks.length]).toEqual([true, 1, 2]);
    dj.navigate(dj.tracks[0]); dj.navigate(dj.folders[0]);
    expect(dj.breadcrumbs).toEqual([{ label: 'Música', subPath: '' }, { label: 'rock', subPath: 'rock' }]);
    dj.goUp(); dj.navigateToBreadcrumb({ label: 'x', subPath: 'rock/80s' });
    expect(dj.treeSelectedKey).toBe('nas:1:rock/80s');
    dj.navigateToBreadcrumb({ label: 'x', subPath: '' });
    expect(dj.treeSelectedKey).toBe('nas:1:');
    music.search.and.returnValue(of([track('hallada')]));
    dj.nasSearchQuery = 'ha'; dj.onNasSearchChange(); dj.onNasSearchChange(); jasmine.clock().tick(400);
    expect(music.search).toHaveBeenCalledOnceWith(1, undefined, 'ha');
    expect(dj.galleryTracks.map(item => item.path)).toEqual(['hallada']);
    music.search.and.returnValue(throwError(() => 0)); dj.onNasSearchChange(); jasmine.clock().tick(400);
    expect(dj.nasSearchLoading).toBeFalse();
    dj.nasSearchQuery = ' '; dj.onNasSearchChange();
    expect(dj.nasSearchResults).toBeNull();
  });

  it('opens and closes the folder tree', () => {
    const [root] = dj.treeRoots;
    dj.toggleTreeNode(root);
    expect(dj.visibleTreeNodes.map(node => node.name)).toEqual(['Música', 'rock', 'Otra']);
    dj.selectTreeFolder(root.children[0]);
    expect([dj.currentSubPath, dj.treeSelectedKey]).toEqual(['rock', 'nas:1:rock']);
    music.browse.calls.reset();
    dj.toggleTreeNode(root); dj.toggleTreeNode(root);
    expect(dj.visibleTreeNodes.length).toBe(3);
    expect(music.browse).withContext('children are kept').not.toHaveBeenCalled();
  });

  it('searches YouTube and loads into the free deck', () => {
    dj.searchYouTube();
    expect(http.get).not.toHaveBeenCalled();
    dj.ytSearchQuery = 'ana'; dj.searchYouTube();
    expect(dj.ytSearchResults.length).toBe(2);
    expect(dj.getYtThumbnail({ snippet: { thumbnails: { default: { url: 't.jpg' } } } })).toBe('t.jpg');
    expect(dj.getYtThumbnail({})).toBe('');
    dj.loadYoutubeToIdleDeck(dj.ytSearchResults[0]);
    expect(a.load.calls.mostRecent().args[0].title).toBe('Uno');
    playing(a, {}); dj.loadToIdleDeck(track('uno')); dj.loadToIdleDeck(track('v', { source: 'youtube' }));
    expect(b.load.calls.allArgs().map((args: any) => args[1])).toEqual([1, -1]);
    playing(a, { currentTrack: track('v1', { source: 'youtube' }) }); dj.browserTab = 'youtube'; dj.nextTrack('A');
    expect(a.load.calls.mostRecent().args[0].path).toBe('v2');
    http.get.and.returnValue(throwError(() => 0)); dj.searchYouTube();
    expect(dj.ytSearching).toBeFalse();
  });

  it('moves with the keyboard, except while typing', () => {
    const press = (key: string, extra: object = {}) => dj.handleKeyboardEvent({ key, preventDefault: () => {}, target: document.body, ...extra } as any);
    press('ArrowDown', { target: document.createElement('input') });
    expect(dj.selectedIndex).toBe(-1);
    press('ArrowDown'); press('ArrowDown'); press('ArrowDown');
    expect(dj.selectedBrowserTrack?.path).toBe('dos');
    press('Enter'); press('ArrowUp'); press('Enter', { shiftKey: true });
    expect([a.load.calls.mostRecent().args[0].path, b.load.calls.mostRecent().args[0].path]).toEqual(['dos', 'uno']);
    dj.navigate(dj.folders[0]); press('Backspace');
    expect(dj.isRoot).toBeTrue();
    dj.browserTab = 'youtube'; dj.ytSearchResults = [{ id: 'v9' }]; dj.selectedIndex = 0; press('Enter');
    expect(a.load.calls.mostRecent().args[0].path).toBe('v9');
    dj.browserTab = 'midi'; press('ArrowUp');
    expect(dj.selectedIndex).toBe(-1);
  });

  it('reads a local folder with its subfolders', async () => {
    const live = folder('live', file('c.flac'));
    const root = folder('Discos', file('b.mp3'), file('a.MP3'), file('foto.jpg'), live);
    (dj as any).localFsApiSupported = true;
    (window as any).showDirectoryPicker = async () => root;
    try { await dj.openLocalFolder(); } finally { delete (window as any).showDirectoryPicker; }
    expect(dj.localItems.map(item => item.name)).toEqual(['live', 'a.MP3', 'b.mp3']);
    dj.browserTab = 'local';
    expect(dj.galleryTracks.length).toBe(2);
    const node = dj.treeRoots[dj.treeRoots.length - 1];
    dj.toggleTreeNode(node); for (let turn = 0; turn < 40; turn++) await Promise.resolve();
    expect(node.children.map(child => child.name)).toEqual(['live']);
    await dj.navigateLocal(dj.localItems[1]);
    await dj.navigateLocal(dj.localItems[0]);
    expect([dj.localCurrentPathStr, dj.isLocalRoot, dj.localTracks.length]).toEqual(['Discos/live', false, 1]);
    await dj.goUpLocal(); await dj.goUpLocal();
    expect([dj.localCurrentPathStr, dj.localFolders.length]).toEqual(['Discos', 1]);
    await dj.loadLocalTrack('A', dj.localTracks[0]);
    expect(a.load.calls.mostRecent().args[0].path).toContain('blob:');
    await dj.loadAllFromDir('B', dj.localFolders[0]);
    expect(b.load.calls.mostRecent().args[0].name).toBe('c.flac');
    dj.selectTreeFolder(node.children[0]);
    expect(dj.localCurrentPathStr).toBe('live');
    const failed = spyOn(console, 'error');
    await dj.loadLocalTrack('A', track('x', { localHandle: {} } as any)); await dj.loadLocalDir({});
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it('reads the files chosen where folders cannot be opened', async () => {
    const pick = (...paths: string[]) => dj.onLocalFilesSelected({ target: { files: paths.map(uploaded), value: '' } } as any);
    pick(); pick('Discos/foto.jpg');
    expect(dj.localItems).toEqual([]);
    pick('Discos/b.mp3', 'Discos/live/c.mp3', 'Discos/live/a.mp3', 'Discos/foto.jpg');
    expect(dj.localItems.map(item => item.name)).toEqual(['live', 'b.mp3']);
    await dj.navigateLocal(dj.localItems[0]);
    expect(dj.localTracks.map(item => item.name)).toEqual(['a.mp3', 'c.mp3']);
    await dj.goUpLocal();
    expect(dj.localCurrentPathStr).toBe('Discos');
    await dj.loadAllFromDir('A', dj.localFolders[0]);
    expect(a.load.calls.mostRecent().args[0].name).toBe('a.mp3');
    const node = dj.treeRoots[dj.treeRoots.length - 1];
    dj.toggleTreeNode(node); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(node.children.map(child => child.localVirtualPath)).toEqual(['Discos/live']);
    dj.selectTreeFolder(node.children[0]);
    expect([dj.isLocalRoot, dj.localTracks.length]).toEqual([false, 2]);
    const click = jasmine.createSpy('click');
    (dj as any).localFsApiSupported = false; dj.localFileInputRef = { nativeElement: { click } } as any;
    await dj.openLocalFolder();
    expect(click).toHaveBeenCalled();
  });

  it('resizes the decks and the tree and keeps the height', () => {
    dj.vdjLayoutRef = new ElementRef({ offsetHeight: 1000 } as HTMLElement);
    const move = (clientX: number, clientY: number) => document.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }));
    dj.onResizeStart(new MouseEvent('mousedown', { clientY: 0 }));
    move(0, 100);
    expect(dj.deckHeightPct).toBe(56);
    move(0, 5000);
    document.dispatchEvent(new MouseEvent('mouseup'));
    move(0, 0);
    expect(dj.deckHeightPct).toBe(80);
    expect(localStorage.getItem('ev_dj_deck_height_pct')).toBe('80');
    dj.startTreeResize(new MouseEvent('mousedown', { clientX: 0 }));
    move(50, 0);
    document.dispatchEvent(new MouseEvent('mouseup'));
    move(500, 0);
    expect(dj.treeWidth).toBe(260);
  });

  it('draws the waves of what is playing', () => {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:120px;height:60px';
    document.body.appendChild(canvas);
    try {
      dj.waveMonitor = new ElementRef(canvas);
      dj.meterA = new ElementRef(document.createElement('i'));
      dj.masterMeter = new ElementRef(document.createElement('meter'));
      (dj as any).drawMonitor();
      expect(dj.masterMeter.nativeElement.value).toBe(0);
      playing(a, {});
      a.getTimeDomainData.and.returnValue(new Uint8Array(256).map((_, index) => index % 2 ? 200 : 56));
      (dj as any).drawMonitor();
      expect(dj.masterMeter.nativeElement.value).toBeGreaterThan(0);
      expect(dj.meterA.nativeElement.style.transform).toContain('scaleY');
    } finally { canvas.remove(); }
  });

  it('manages the MIDI controller', () => {
    midi.devices$.next([{ id: 'm1', name: 'Mesa' }]);
    expect(dj.activeMidiDeviceId).toBe('m1');
    midi.autoDetected$.next({ deviceName: 'Mesa', presetName: 'DDJ' }); midi.autoDetected$.next({ deviceName: 'Mesa', presetName: 'DDJ' });
    expect(dj.midiAutoDetectMsg).toBeTruthy();
    jasmine.clock().tick(5000);
    expect(dj.midiAutoDetectMsg).toBe('');
    dj.enableMidi(); dj.selectMidiDevice({ target: { value: '' } } as any); dj.learnMidi('PLAY_A'); dj.cancelLearnMidi(); dj.clearMidiMapping('PLAY_A'); dj.resetMidiToPreset();
    expect(midi.setActiveDevice).toHaveBeenCalledOnceWith(null);
    expect(midi.startLearning).toHaveBeenCalledOnceWith('PLAY_A');
    expect(midi.clearMapping).toHaveBeenCalledOnceWith('PLAY_A');
    for (const name of ['requestAccess', 'stopLearning', 'resetToPreset']) expect(midi[name]).withContext(name).toHaveBeenCalledTimes(1);
  });
});
