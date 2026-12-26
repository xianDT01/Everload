import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { MusicService } from '../../services/music.service';
import { NasService } from '../../services/nas.service';
import { Side } from './bpm-mix';
import { song } from './now-playing-harness.spec';
import { XpBpmComponent } from './xp-bpm.component';

const quiet = { playing: false, currentTime: 0, duration: 0, volume: 1, currentTrack: null, pathId: null, loading: false, error: null, playbackRate: 1, loopActive: false, loopStart: 0, loopEnd: 0 };

/** A player that follows orders without making a sound. */
class FakePlayer {
  readonly state$ = new BehaviorSubject<any>({ ...quiet });
  onTrackEnded?: () => void;
  eq: number[] = [0, 0, 0, 0, 0];
  get state() { return this.state$.value; }
  set(change: object) { this.state$.next({ ...this.state, ...change }); }
  async load(track: any, pathId: number) { this.set({ currentTrack: track, pathId, currentTime: 0, duration: 0, playing: false }); this.set({ duration: 200 }); }
  play() { this.set({ playing: true }); }
  pause() { this.set({ playing: false }); }
  seek(currentTime: number) { this.set({ currentTime }); }
  setVolume(volume: number) { this.set({ volume }); }
  setPlaybackRate(playbackRate: number) { this.set({ playbackRate }); }
  setEqBand(band: number, value: number) { this.eq[band] = value; }
  setLoop(loopStart: number, loopEnd: number, loopActive: boolean) { this.set({ loopStart, loopEnd, loopActive }); }
  followLoop = jasmine.createSpy('followLoop');
  disableLoop() { this.set({ loopActive: false }); }
  getTimeDomainData() { return new Uint8Array(16).fill(192); }
}

describe('XpBpmComponent', () => {
  let fixture: ComponentFixture<XpBpmComponent>;
  let bpm: XpBpmComponent;
  let a: FakePlayer;
  let b: FakePlayer;
  let main: FakePlayer;
  let music: any;
  let nas: any;
  const track = (path: string, beats = 120) => song(path, { bpm: beats, duration: 200 });
  const item = (path: string, beats = 120) => ({ track: track(path, beats), pathId: 1 });
  const names = (side: Side) => bpm.lists[side].songs.map(entry => entry.track.path).join('');
  const root = () => fixture.nativeElement as HTMLElement;
  const forget = () => { localStorage.removeItem('everload.bpm'); localStorage.removeItem('everload.windows.bpm.dj'); };

  function open(): void {
    fixture = TestBed.createComponent(XpBpmComponent);
    fixture.componentRef.setInput('owner', 'dj');
    bpm = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    forget();
    spyOn(window, 'fetch').and.rejectWith(new Error('no network in tests'));
    a = new FakePlayer(); b = new FakePlayer(); main = new FakePlayer();
    music = {
      deckAPlayer: a, deckBPlayer: b, mainPlayer: main, remote: null, getStreamUrl: () => 'stream', shouldUseHls: () => false,
      browse: jasmine.createSpy().and.callFake((_: number, folder: string | undefined, page: number) => of({
        items: page ? [track('z')] : [song('dir', { directory: true, path: (folder ? folder + '/' : '') + 'dir' }), track('x'), track('y', 128)], totalTracks: 3
      })),
      search: jasmine.createSpy().and.returnValue(of([track('found')]))
    };
    nas = { getPaths: () => of([{ id: 1, name: 'Music' }, { id: 2, name: 'Other' }]) };
    TestBed.configureTestingModule({ imports: [XpBpmComponent, TranslateModule.forRoot()], providers: [{ provide: MusicService, useValue: music }, { provide: NasService, useValue: nas }] });
  });
  afterEach(() => { fixture.destroy(); forget(); });

  it('plays on each player, mixes with the crossfader and quiets the normal player', fakeAsync(() => {
    open(); tick();
    const playing: boolean[] = [];
    bpm.playingChange.subscribe(value => playing.push(value));
    main.set({ playing: true });
    void bpm.load('A', item('x'), true); flushMicrotasks();
    expect([a.state.playing, main.state.playing, a.state.currentTrack.path]).toEqual([true, false, 'x']);
    bpm.setCross(-1); expect(a.state.volume).toBe(1); expect(b.state.volume).toBeCloseTo(0);
    bpm.setCross(1); expect(a.state.volume).toBeCloseTo(0); expect(b.state.volume).toBe(1);
    bpm.setCross(0.01); expect(bpm.cross).toBe(0);
    bpm.setVolume('A', 0.5); expect(a.state.volume).toBeCloseTo(0.5 * Math.SQRT1_2);
    bpm.setVolume('M', 0.5); expect(a.state.volume).toBeCloseTo(0.25 * Math.SQRT1_2);
    bpm.toggleMute('A'); expect(a.state.volume).toBe(0); bpm.toggleMute('A'); expect(a.state.volume).toBeGreaterThan(0);
    bpm.setEq('A', 0, -12); bpm.setEq('A', 2, 0.2); expect(a.eq).toEqual([-12, 0, 0, 0, 0]);
    // The real filters are born flat when the song first sounds.
    a.eq = [0, 0, 0, 0, 0]; bpm.play('A'); expect(a.eq[0]).toBe(-12);
    bpm.flatEq('A'); expect(a.eq[0]).toBe(0);
    bpm.toggle('A'); expect(a.state.playing).toBeFalse();
    expect(playing).toEqual([true, false]);
    // In a shared room only this computer goes quiet.
    music.remote = { pauseHere: jasmine.createSpy() }; main.set({ playing: true });
    bpm.toggle('A');
    expect(music.remote.pauseHere).toHaveBeenCalled(); expect(main.state.playing).toBeTrue();
  }));

  it('matches the tempo, bends it for a moment and keeps it for the next song', fakeAsync(() => {
    open(); tick();
    void bpm.load('A', item('x', 126)); void bpm.load('B', item('y', 120)); flushMicrotasks();
    expect(bpm.canSync('B')).toBeTrue();
    bpm.sync('B');
    expect(b.state.playbackRate).toBeCloseTo(1.05); expect(bpm.tempo(bpm.decks.B)).toBeCloseTo(126);
    bpm.setBend('B', 0.04); expect(b.state.playbackRate).toBeCloseTo(1.09);
    bpm.release(); expect(b.state.playbackRate).toBeCloseTo(1.05);
    const speed = spyOn(b, 'setPlaybackRate').and.callThrough();
    void bpm.load('B', item('z', 90)); flushMicrotasks();
    expect(speed).toHaveBeenCalledWith(jasmine.anything()); expect(speed.calls.mostRecent().args[0]).toBeCloseTo(1.05);
    expect(bpm.canSync('B')).toBeFalse();
    bpm.setPitch('B', 1); expect(bpm.decks.B.pitch).toBe(0.08);
    bpm.toggleRange(); bpm.setPitch('B', -1); expect(bpm.decks.B.pitch).toBe(-0.16);
    bpm.toggleRange(); expect(bpm.decks.B.pitch).toBe(-0.08);
  }));

  it('counts beats by hand, corrects half time and remembers it', fakeAsync(() => {
    open(); tick();
    bpm.tap('A', 0);
    void bpm.load('A', item('x', 0)); flushMicrotasks();
    [0, 500, 1000, 1500].forEach(now => bpm.tap('A', now));
    expect(bpm.decks.A.bpm).toBe(120);
    bpm.scaleBpm('A', 0.5); bpm.scaleBpm('A', 0.5);
    expect(bpm.decks.A.bpm).toBe(60);
    expect(bpm.bpmOf(item('x', 0))).toBe(60);
    void bpm.load('B', item('x', 0)); flushMicrotasks();
    expect(bpm.decks.B.bpm).toBe(60);
  }));

  it('loops by beats, keeps a cue point and jumps on the waveform', fakeAsync(() => {
    open(); tick();
    bpm.cue('A'); bpm.toggleLoop('A', 4);
    void bpm.load('A', item('x')); flushMicrotasks();
    a.seek(10); bpm.toggleLoop('A', 4);
    expect([a.state.loopStart, a.state.loopEnd, bpm.decks.A.loop]).toEqual([10, 12, 4]);
    bpm.toggleLoop('A', 8); expect(a.state.loopEnd).toBe(14);
    bpm.toggleLoop('A', 8); expect([a.state.loopActive, bpm.decks.A.loop]).toEqual([false, 0]);
    a.seek(30); bpm.cue('A'); bpm.toggle('A'); a.seek(50); bpm.cue('A');
    expect([a.state.currentTime, a.state.playing]).toEqual([30, false]);
    const currentTarget = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) };
    bpm.seekWave('A', { currentTarget, clientX: 25 } as any); expect(a.state.currentTime).toBe(50);
    // Paused, the strip moves a hundredth of a second for each point.
    bpm.jogStart('A', { currentTarget, clientX: 100, preventDefault() {} } as any);
    bpm.jogMove({ clientX: 145 } as any); expect(a.state.currentTime).toBeCloseTo(50.45);
    bpm.toggle('A'); bpm.jogMove({ clientX: 245 } as any);
    expect(bpm.decks.A.bend).toBe(0.12); tick(150); expect(bpm.decks.A.bend).toBe(0);
    expect(bpm.decks.A.push).toBe(36); bpm.release(); expect(bpm.decks.A.push).toBe(0);
    a.followLoop.calls.reset(); bpm.toggleLoop('A', 1); tick(20); expect(a.followLoop).toHaveBeenCalled();
    bpm.toggleLoop('A', 1); a.followLoop.calls.reset(); tick(50); expect(a.followLoop).not.toHaveBeenCalled();
    bpm.cup('A'); expect([a.state.playing, a.state.currentTime]).toEqual([true, 30]);
    bpm.search('A', 1); tick(300); bpm.release(); tick(1000); expect(a.state.currentTime).toBe(36);
    bpm.search('A', -1); bpm.release(); expect(a.state.currentTime).toBe(34);
    bpm.stop('A'); expect([a.state.playing, a.state.currentTime]).toEqual([false, 0]);
    bpm.cup('A'); expect(a.state.playing).toBeTrue(); bpm.cup('B'); expect(b.state.playing).toBeFalse();
  }));

  it('goes on with its list and moves back and forth', fakeAsync(() => {
    open(); tick();
    ['1', '2', '3'].forEach(name => bpm.add('A', item(name)));
    bpm.play('A'); flushMicrotasks();
    expect(a.state.currentTrack.path).toBe('1');
    a.pause(); a.onTrackEnded!(); flushMicrotasks();
    expect([a.state.currentTrack.path, a.state.playing]).toEqual(['2', true]);
    bpm.skip('A', 1); flushMicrotasks(); bpm.skip('A', 1); flushMicrotasks();
    expect(a.state.currentTrack.path).toBe('3');
    a.seek(20); bpm.skip('A', -1); expect([a.state.currentTrack.path, a.state.currentTime]).toEqual(['3', 0]);
    bpm.skip('A', -1); flushMicrotasks(); expect(a.state.currentTrack.path).toBe('2');
    bpm.play('B'); flushMicrotasks(); expect(b.state.currentTrack.path).toBe('3');
  }));

  it('blends the end of each song on its own', fakeAsync(() => {
    let now = 1000; spyOn(performance, 'now').and.callFake(() => now);
    const pass = (ms: number) => { for (let i = 0; i < ms; i += 50) { now += 50; tick(50); } };
    open(); tick();
    bpm.add('A', item('1')); bpm.add('B', item('2')); bpm.add('A', item('3'));
    bpm.setFade(4); bpm.toggleAuto(); flushMicrotasks();
    expect([a.state.currentTrack.path, a.state.playing, bpm.cross]).toEqual(['1', true, -1]);
    a.seek(195); expect(b.state.playing).toBeFalse();
    a.seek(196.5); flushMicrotasks();
    expect([b.state.currentTrack.path, b.state.playing, bpm.fadingTo]).toEqual(['2', true, 'B']);
    a.seek(197); pass(2000); expect(bpm.cross).toBeCloseTo(0, 1);
    pass(2100);
    expect([bpm.cross, a.state.playing, bpm.fadingTo]).toEqual([1, false, null]);
    b.pause(); b.onTrackEnded!(); flushMicrotasks(); pass(4100);
    expect([a.state.currentTrack.path, a.state.playing, bpm.cross]).toEqual(['3', true, -1]);
    a.onTrackEnded!(); flushMicrotasks(); expect(bpm.fadingTo).toBeNull();
  }));

  it('lets the hand stop a fade', fakeAsync(() => {
    let now = 0; spyOn(performance, 'now').and.callFake(() => now);
    open(); tick();
    bpm.fadeTo('B'); expect(bpm.fadingTo).toBeNull();
    void bpm.load('B', item('x')); flushMicrotasks();
    bpm.fadeTo('B'); now = 1000; tick(50);
    expect(bpm.cross).toBeGreaterThan(0); expect(b.state.playing).toBeTrue();
    bpm.setCross(0.5); now = 9000; tick(100);
    expect([bpm.cross, bpm.fadingTo]).toEqual([0.5, null]);
  }));

  it('walks folders, searches and fills the free player', fakeAsync(() => {
    open(); tick(); fixture.detectChanges();
    expect([root().querySelectorAll('.bs-files .bs-rows .bs-item').length, root().querySelectorAll('.bs-folder').length]).toEqual([2, 3]);
    expect(bpm.hasMore).toBeTrue();
    bpm.refresh(true); tick(); expect(bpm.items.map(i => i.path)).toEqual(['x', 'y', 'z']); expect(bpm.hasMore).toBeFalse();
    bpm.openItem(bpm.folders[0]); tick(); expect(bpm.folder).toBe('dir');
    bpm.openFolder('a/b'); tick(); bpm.up(); tick(); expect(bpm.folder).toBe('a');
    bpm.query = 'f'; bpm.onQuery(); tick(100); bpm.query = 'fo'; bpm.onQuery(); tick(300);
    expect(music.search).toHaveBeenCalledOnceWith(1, undefined, 'fo', 200);
    bpm.openItem(bpm.items[0]); flushMicrotasks(); expect(a.state.currentTrack.path).toBe('found');
    a.play(); bpm.openItem(track('w')); flushMicrotasks(); expect([a.state.currentTrack.path, b.state.currentTrack.path]).toEqual(['found', 'w']);
    music.browse.and.returnValue(throwError(() => new Error('down')));
    bpm.openPath(2); tick(); fixture.detectChanges();
    expect(root().querySelector('[role=alert]')).not.toBeNull();
    music.browse.and.returnValue(of({ items: [track('ok')], totalTracks: 1 })); bpm.refresh(); tick();
    expect([bpm.failed, bpm.items.length]).toEqual([false, 1]);
    bpm.addFolder('B'); expect(names('B')).toBe('ok');
  }));

  it('moves songs by dragging and remembers the lists', fakeAsync(() => {
    open(); tick();
    const event = () => ({ preventDefault() {}, stopPropagation() {}, dataTransfer: { setData() {} } }) as any;
    ['1', '2', '3'].forEach(name => bpm.add('A', item(name)));
    bpm.dragStart(event(), bpm.lists.A.songs[2], 'A', 2); bpm.dragOver(event(), 'A'); expect(bpm.dropSide).toBe('A');
    bpm.drop(event(), 'A', 0); expect(names('A')).toBe('312');
    bpm.dragStart(event(), bpm.lists.A.songs[0], 'A', 0); bpm.drop(event(), 'B'); expect([names('A'), names('B')]).toEqual(['12', '3']);
    bpm.dragStart(event(), item('new')); bpm.dropOnDeck(event(), 'B'); flushMicrotasks(); expect(b.state.currentTrack.path).toBe('new');
    bpm.dragStart(event(), bpm.lists.A.songs[1], 'A', 1); bpm.dropOnDeck(event(), 'A'); flushMicrotasks();
    expect([a.state.currentTrack.path, bpm.lists.A.index]).toEqual(['2', 1]);
    bpm.drop(event(), 'B'); bpm.dragOver(event(), 'B'); expect(names('B')).toBe('3');
    expect(bpm.length('A')).toBe('0:06');
    fixture.destroy(); open(); tick();
    expect([names('A'), names('B'), bpm.lists.A.index]).toEqual(['12', '3', -1]);
    bpm.shuffle('A'); expect([...names('A')].sort().join('')).toBe('12'); if (names('A') === '21') bpm.lists.A = { songs: bpm.lists.A.songs.reverse(), index: -1 };
    bpm.remove('A', 0); bpm.clear('B'); expect([names('A'), names('B')]).toEqual(['2', '']);
  }));

  it('warns when both sound at different speeds', fakeAsync(() => {
    open(); tick();
    void bpm.load('A', item('x', 126), true); void bpm.load('B', item('y', 120), true); flushMicrotasks();
    expect(bpm.clash()).toBeTrue(); bpm.sync('B'); expect(bpm.clash()).toBeFalse();
  }));

  it('lights the key of the effect while it sounds and folds the mixer', fakeAsync(() => {
    open(); tick();
    let ended = () => {};
    const play = spyOn(bpm.sampler, 'play').and.callFake((_, done) => { ended = done!; });
    bpm.playEffect('HORN'); expect(play).toHaveBeenCalled(); expect(bpm.lastEffect).toBe('HORN');
    const first = ended; bpm.playEffect('BOOM'); first(); expect(bpm.lastEffect).toBe('BOOM');
    ended(); expect(bpm.lastEffect).toBeNull();
    fixture.detectChanges(); expect(root().querySelector('.bs-bottom')).not.toBeNull();
    bpm.toggleMixer(); fixture.destroy(); open(); tick(); fixture.detectChanges();
    expect(root().querySelector('.bs-bottom')).toBeNull();
  }));

  it('leaves the shared players as they were', fakeAsync(() => {
    open(); tick();
    void bpm.load('A', item('x'), true); flushMicrotasks();
    bpm.setPitch('A', 0.05); bpm.setEq('A', 4, 6);
    fixture.destroy();
    expect([a.state.playing, a.state.playbackRate, a.eq[4], a.onTrackEnded]).toEqual([false, 1, 0, undefined]);
  }));

  it('draws the time, the level and the position', async () => {
    open();
    await bpm.load('A', item('x'), true);
    a.seek(65.4); bpm.decks.A.peaks = [0.2, 1]; bpm.decks.A.stamp = 1000;
    fixture.detectChanges();
    (bpm as any).paint(1000);
    expect(root().querySelector('[data-deck=A] .bs-time')!.textContent).toBe('01:05.4');
    const meter = (id: string) => Number(root().querySelector<HTMLElement>(`[data-meter=${id}]`)!.style.getPropertyValue('--level'));
    expect(meter('A')).toBeGreaterThan(0.7); expect(meter('B')).toBe(0);
    expect(meter('M')).toBe(meter('A'));
    expect(bpm.place('A')).toBe('--');
    // Without an analysed wave it is drawn with what is heard.
    bpm.decks.A.peaks = []; (bpm as any).paint(1000);
    expect(bpm.decks.A.heard[Math.floor(65.4 / 200 * 400)]).toBeGreaterThan(0.5);
    expect(root().querySelector<HTMLElement>('[data-deck=A]')!.style.getPropertyValue('--turn')).toContain('px');
    bpm.decks.A.remain = true; (bpm as any).paint(1000);
    expect(root().querySelector('[data-deck=A] .bs-time')!.textContent).toBe('02:14.6');
  });
});
