import { fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AutoMixService } from './auto-mix.service';

describe('AutoMixService', () => {
  let music: any;
  let player: any;
  let next: any;
  const song = (path: string, extra: object = {}) => ({ path, mixList: '7', duration: 200, ...extra });
  const state = (extra: object) => { player.state = { ...player.state, ...extra }; player.state$.next(player.state); };

  beforeEach(() => {
    localStorage.removeItem('ev_auto_mix');
    const first = { currentTrack: song('a.mp3'), pathId: 1, currentTime: 10, duration: 200, playing: true };
    player = { state: first, state$: new BehaviorSubject(first), mixing$: new BehaviorSubject(false), canMix: true,
      readyMix: jasmine.createSpy('readyMix'), prepareMix: jasmine.createSpy('prepareMix'), cancelMix: jasmine.createSpy('cancelMix'),
      startMix: jasmine.createSpy('startMix').and.returnValue(true) };
    next = song('b.mp3');
    music = { mainPlayer: player, remote: null, interceptTrackEnd: null, repeat: 'none', peekNextTrack: () => next && { track: next, pathId: 2 },
      shouldUseHls: () => false, mixedInto: jasmine.createSpy('mixedInto'), getMixPoints: jasmine.createSpy('getMixPoints').and.returnValue(throwError(() => new Error())) };
  });
  afterEach(() => ['ev_auto_mix', 'ev_auto_mix_whole'].forEach(key => localStorage.removeItem(key)));

  it('mixes only the playlists that have it on, and remembers them', () => {
    const mix = new AutoMixService(music);
    expect(music.mixes()).toBeFalse();
    mix.toggle(7);
    expect([mix.isOn(7), mix.isOn('7'), mix.isOn(8), mix.isOn(null), music.mixes()]).toEqual([true, true, false, false, true]);
    expect(new AutoMixService({ mainPlayer: { ...player, state: {}, state$: of({}) } } as any).isOn(7)).toBeTrue();
    mix.toggle('7');
    expect([mix.isOn(7), music.mixes()]).toEqual([false, false]);
    localStorage.setItem('ev_auto_mix', '{bad');
    expect(new AutoMixService(music).isOn(7)).toBeFalse();
  });

  it('leaves alone what cannot or should not be mixed', () => {
    new AutoMixService(music).toggle(7);
    const without = (change: () => void, back: () => void) => { change(); expect(music.mixes()).toBeFalse(); back(); expect(music.mixes()).toBeTrue(); };
    without(() => music.remote = {}, () => music.remote = null);
    without(() => music.interceptTrackEnd = () => true, () => music.interceptTrackEnd = null);
    without(() => music.repeat = 'one', () => music.repeat = 'none');
    without(() => music.shouldUseHls = () => true, () => music.shouldUseHls = () => false);
    without(() => player.canMix = false, () => player.canMix = true);
    for (const other of [null, song('a.mp3'), song('v', { source: 'ytmusic' }), song('b.mp3', { mixList: undefined }), song('b.mp3', { available: false })]) {
      without(() => next = other, () => next = song('b.mp3'));
    }
  });

  it('prepares the next song in time and starts at the exact moment', fakeAsync(() => {
    new AutoMixService(music).toggle(7);
    expect(music.getMixPoints.calls.allArgs()).toEqual([[1, 'a.mp3'], [2, 'b.mp3']]);
    state({ currentTime: 100 });
    expect(player.prepareMix).not.toHaveBeenCalled();
    state({ currentTime: 180 });
    expect(player.prepareMix).toHaveBeenCalledWith(next, 2, 0);
    expect(player.startMix).not.toHaveBeenCalled();
    state({ currentTime: 193.3 });
    tick(300);
    expect(player.startMix).not.toHaveBeenCalled();
    tick(150);
    expect(player.startMix.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ kind: 'blend', start: 193.7 }));
    player.startMix.calls.mostRecent().args[1]();
    expect(music.mixedInto).toHaveBeenCalledWith(next);
  }));

  it('says what comes next and jumps to just before the mix', () => {
    player.seek = jasmine.createSpy('seek');
    player.play = jasmine.createSpy('play');
    const mix = new AutoMixService(music);
    mix.hear();
    expect([mix.next, player.seek.calls.count()]).toEqual([null, 0]);
    mix.toggle(7);
    expect(mix.next?.track).toBe(next);
    state({ playing: false });
    mix.hear();
    expect(player.seek.calls.mostRecent().args[0]).toBeCloseTo(mix.next!.mix!.start - 7, 1);
    expect(player.play).toHaveBeenCalled();
    next = null;
    expect(mix.next).toBeNull();
  });

  it('leaves songs at their best moment unless they are wanted whole', () => {
    music.getMixPoints.and.returnValue(of({ startAt: 0.4, endAt: 196, bpm: 120, headBpm: 120, headBar: 0.5, tailBpm: 120, tailBar: 150, riseBpm: 120, riseAt: 30, fallBpm: 120, fallAt: 110 }));
    const mix = new AutoMixService(music);
    mix.toggle(7);
    state({ currentTime: 11 });
    expect(mix.next!.mix!.start).toBe(102);
    mix.setWhole(true);
    state({ currentTime: 12 });
    expect(mix.next!.mix!.start).toBeGreaterThan(180);
    expect(new AutoMixService(music).whole).toBeTrue();
  });

  it('asks for exact copies of the songs it mixes and lets the one that arrives settle by itself', () => {
    const mix = new AutoMixService(music);
    expect(music.exact(song('a.mp3'))).toBeFalse();
    mix.toggle(7);
    expect([music.exact(song('a.mp3')), music.exact(song('a.wma')), music.exact(song('a.mp3', { mixList: '8' }))]).toEqual([true, false, false]);
    const arrived = next;
    next = song('c.mp3');
    state({ currentTrack: arrived, currentTime: 40 });
    expect(player.cancelMix).not.toHaveBeenCalled();
  });

  it('mixes a queue made before Auto-Mix when it knows its playlist', () => {
    const old = (path: string) => song(path, { mixList: undefined, playlist: { id: 7, name: 'L' } });
    next = old('b.mp3');
    const mix = new AutoMixService(music);
    state({ currentTrack: old('a.mp3') });
    mix.toggle(7);
    expect([music.mixes(), mix.mixes(player.state.currentTrack), mix.mixes(null)]).toEqual([true, true, false]);
  });

  it('finds out the tempo of the songs it can, one by one, and goes on after a failure', () => {
    music.getMixPoints.and.callFake((_: number, path: string) => path === 'bad.mp3' ? throwError(() => new Error()) : of({ bpm: 123.6 }));
    const mix = new AutoMixService(music);
    const tracks = [{ trackPath: 'bad.mp3', nasPathId: 1 }, { trackPath: 'v', source: 'ytmusic' }, { trackPath: 'gone.mp3', available: false },
      { trackPath: 'set.mp3', durationSeconds: 4000 }, { trackPath: 'c.mp3', nasPathId: 1 }];
    mix.listen(tracks);
    expect(music.getMixPoints.calls.allArgs()).toEqual([[1, 'bad.mp3'], [1, 'c.mp3']]);
    expect([mix.bpm(1, 'c.mp3'), mix.bpm(1, 'bad.mp3'), mix.bpm(null, 'v')]).toEqual([124, 0, 0]);
    mix.listen([tracks[4]]);
    expect(music.getMixPoints).toHaveBeenCalledTimes(2);
  });

  it('waits while paused, stops trying after a few times and forgets a song that is no longer next', fakeAsync(() => {
    const points = { startAt: 0.4, endAt: 196, bpm: 120, headBpm: 120, headBar: 0.5, tailBpm: 120, tailBar: 150 };
    music.getMixPoints.and.returnValue(of(points));
    player.startMix.and.returnValue(false);
    new AutoMixService(music).toggle(7);
    state({ currentTime: 186.5, playing: false });
    tick(1000);
    expect(player.startMix).not.toHaveBeenCalled();
    expect(player.prepareMix.calls.mostRecent().args[2]).toBeGreaterThanOrEqual(0);
    for (let time = 186.5; time < 200; time += 0.25) { state({ currentTime: time, playing: true }); tick(250); }
    expect(player.startMix).toHaveBeenCalledTimes(3);
    next = song('c.mp3');
    state({ currentTime: 199 });
    expect(player.cancelMix).toHaveBeenCalled();
    player.mixing$.next(true);
    state({ currentTime: 199.2 });
    tick(1000);
    expect(player.startMix).toHaveBeenCalledTimes(3);
  }));
});
