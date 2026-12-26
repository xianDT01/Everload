import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { ModernFullscreenComponent } from './modern-fullscreen.component';

describe('ModernFullscreenComponent', () => {
  let player$: BehaviorSubject<any>;
  let music: any;
  let shell: any;
  let view: ModernFullscreenComponent;
  const playing = (path: string, extra: object = {}) =>
    ({ currentTrack: { path, title: path, artist: 'A' }, pathId: 2, playing: true, currentTime: 0, duration: 200, volume: 0.5, playbackRate: 1, ...extra });
  const value = (v: number) => ({ target: { value: String(v) } }) as any;

  beforeEach(() => {
    player$ = new BehaviorSubject<any>(null);
    const actions = (...names: string[]) => jasmine.createSpyObj('x', names);
    music = {
      ...actions('playPrevMain', 'playNextMain', 'toggleShuffle', 'toggleRepeat', 'getLyrics', 'getHistory'),
      mainPlayer: { ...actions('togglePlay', 'setPlaybackRate', 'seek', 'setVolume'), state$: player$ },
      shuffle$: new BehaviorSubject(true), repeat$: new BehaviorSubject('all'),
      getPlaybackCoverUrl: (t: any, id: number) => `${id}/${t.path}`
    };
    music.getHistory.and.returnValue(of([{ trackPath: 'h', title: 'H', artist: 'A', album: 'B', nasPathId: 1, other: 1 }]));
    shell = { closeFullscreen: jasmine.createSpy() };
    view = new ModernFullscreenComponent(music, shell, { offset: () => 1, changes$: new Subject() } as any);
  });
  afterEach(() => { view.ngOnDestroy(); delete (window as any).Capacitor; });

  it('has quiet values when nothing plays', () => {
    view.ngOnInit();
    expect([view.track, view.playing, view.currentTime, view.duration, view.volume, view.playbackRate, view.progress, view.coverUrl] as any[])
      .toEqual([null, false, 0, 0, 1, 1, 0, '']);
    view.selectTab('lyrics');
    expect(music.getLyrics).not.toHaveBeenCalled();
    expect(view.shuffle).toBeTrue();
    expect(view.repeat).toBe('all');
    expect(view.history).toEqual([{ trackPath: 'h', title: 'H', artist: 'A', album: 'B', nasPathId: 1 }]);
    expect(view.fmt(Number.NaN)).toBe('0:00');
    expect(view.fmt(65)).toBe('1:05');
  });

  it('drives the player', () => {
    view.ngOnInit();
    player$.next(playing('a', { currentTime: 50 }));
    expect(view.progress).toBe(25);
    expect(view.coverUrl).toBe('2/a');
    view.toggle(); view.prev(); view.next(); view.toggleShuffle(); view.toggleRepeat(); view.setPlaybackRate(1.5);
    view.onSeek(value(50));
    expect(music.mainPlayer.seek).toHaveBeenCalledWith(100);
    expect(music.mainPlayer.togglePlay).toHaveBeenCalled();
    expect(music.playPrevMain).toHaveBeenCalled();
    expect(music.playNextMain).toHaveBeenCalled();
    expect(music.toggleShuffle).toHaveBeenCalled();
    expect(music.toggleRepeat).toHaveBeenCalled();
    expect(music.mainPlayer.setPlaybackRate).toHaveBeenCalledWith(1.5);
  });

  it('gives back the volume from before muting', () => {
    view.ngOnInit();
    player$.next(playing('a', { volume: 0.3 }));
    view.onMuteToggle();
    player$.next(playing('a', { volume: 0 }));
    view.onMuteToggle();
    expect(music.mainPlayer.setVolume.calls.allArgs()).toEqual([[0], [0.3]]);
    view.onVolume(value(80));
    view.onVolume(value(0));
    view.onMuteToggle();
    expect(music.mainPlayer.setVolume.calls.mostRecent().args).toEqual([0.8]);
  });

  it('follows the timed lyrics and jumps to a line', () => {
    music.getLyrics.and.returnValue(of({ source: 'x', lrc: '[00:05.00]one\n[00:10.00]two\n[00:15.00]three\n[00:20.00]four' }));
    view.ngOnInit();
    player$.next(playing('a'));
    const line = { scrollIntoView: jasmine.createSpy() };
    view.lyricsScrollRef = { nativeElement: { querySelector: () => line } } as any;
    view.selectTab('lyrics');
    expect(view.lyricClass(0)).toBe('');
    player$.next(playing('a', { currentTime: 9.5 }));
    expect(view.activeLyricIndex).toBe(1);
    expect(line.scrollIntoView).toHaveBeenCalled();
    expect([0, 1, 2, 3].map(i => view.lyricClass(i))).toEqual(['mfs-lyric-near', 'mfs-lyric-active', 'mfs-lyric-near', 'mfs-lyric-mid']);
    view.seekToLyric(view.lrcLines[0]);
    expect(music.mainPlayer.seek).toHaveBeenCalledWith(4);
    view.selectTab('queue');
    view.selectTab('lyrics');
    expect(music.getLyrics).toHaveBeenCalledTimes(1);
  });

  it('never shows the lyrics of the previous song when they arrive late', () => {
    const slow = new Subject<any>();
    music.getLyrics.and.returnValues(slow, of({ source: 'y', plain: 'second' }), throwError(() => new Error('down')));
    view.ngOnInit();
    player$.next(playing('a'));
    view.selectTab('lyrics');
    player$.next(playing('b'));
    slow.next({ source: 'x', plain: 'first' });
    expect(view.plainLyrics).toBe('second');
    player$.next(playing('c'));
    expect(view.plainLyrics).toBe('');
    expect(view.lyricsLoading).toBeFalse();
  });

  it('asks again for the history when it could not be read', () => {
    music.getHistory.and.returnValue(throwError(() => new Error('down')));
    view.ngOnInit();
    expect(view.historyLoading).toBeFalse();
    view.selectTab('history');
    expect(music.getHistory).toHaveBeenCalledTimes(2);
  });

  it('closes by dragging down far enough', () => {
    const panel: any = { style: {}, scrollTop: 0 };
    view.panelRef = { nativeElement: panel };
    const at = (y: number) => ({ touches: [{ clientY: y }] }) as any;
    view.onTouchStart(at(10)); view.onTouchMove({ touches: [] } as any); view.onTouchMove(at(50));
    expect(panel.style.transform).toBe('translateY(18px)');
    view.onTouchEnd();
    expect(panel.style.transform).toBe('');
    expect(shell.closeFullscreen).not.toHaveBeenCalled();
    view.onTouchStart(at(10)); view.onTouchMove(at(150)); view.onTouchEnd();
    expect(shell.closeFullscreen).toHaveBeenCalledTimes(1);
  });

  it('closes with the Android back button and lets go of it afterwards', async () => {
    const handle = { remove: jasmine.createSpy() };
    let back = () => {};
    (window as any).Capacitor = { Plugins: { App: { addListener: (_: string, f: () => void) => { back = f; return Promise.resolve(handle); } } } };
    view.ngOnInit();
    await Promise.resolve();
    back();
    expect(shell.closeFullscreen).toHaveBeenCalled();
    view.ngOnDestroy();
    expect(handle.remove).toHaveBeenCalled();
  });
});
