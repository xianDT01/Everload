import { discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AutoMixService } from './auto-mix.service';
import { MixTasteService } from './mix-taste.service';

describe('AutoMixService', () => {
  let music: any;
  let player: any;
  let next: any;
  let taste: any;
  const pair = '1:a.mp3>2:b.mp3';
  const song = (path: string, extra: object = {}) => ({ path, mixList: '7', duration: 200, ...extra });
  const state = (extra: object) => { player.state = { ...player.state, ...extra }; player.state$.next(player.state); };

  beforeEach(() => {
    localStorage.removeItem('ev_auto_mix');
    taste = new MixTasteService({ get: () => of([]), put: () => of(null) } as any, {} as any, { currentUser$: of({ username: 'ana' }) } as any);
    const first = { currentTrack: song('a.mp3'), pathId: 1, currentTime: 10, duration: 200, playing: true };
    player = { state: first, state$: new BehaviorSubject(first), mixing$: new BehaviorSubject(false), canMix: true,
      readyMix: jasmine.createSpy('readyMix'), prepareMix: jasmine.createSpy('prepareMix'), cancelMix: jasmine.createSpy('cancelMix'),
      startMix: jasmine.createSpy('startMix').and.returnValue(true) };
    next = song('b.mp3');
    music = { queue$: new Subject(), queueSnapshot: { tracks: [], pathId: 1, index: -1 }, shuffle: false, mainPlayer: player, remote: null, interceptTrackEnd: null, repeat: 'none', peekNextTrack: () => next && { track: next, pathId: 2 },
      shouldUseHls: () => false, mixedInto: jasmine.createSpy('mixedInto'), getMixPoints: jasmine.createSpy('getMixPoints').and.returnValue(throwError(() => new Error())) };
  });
  afterEach(() => ['ev_auto_mix', 'ev_auto_mix_whole', 'ev_auto_mix_smart'].forEach(key => localStorage.removeItem(key)));

  it('mixes only the playlists that have it on, and remembers them', () => {
    const mix = new AutoMixService(music, taste);
    expect(music.mixes()).toBeFalse();
    mix.toggle(7);
    expect([mix.isOn(7), mix.isOn('7'), mix.isOn(8), mix.isOn(null), music.mixes()]).toEqual([true, true, false, false, true]);
    expect(new AutoMixService({ queue$: of(), mainPlayer: { ...player, state: {}, state$: of({}) } } as any, taste).isOn(7)).toBeTrue();
    mix.toggle('7');
    expect([mix.isOn(7), music.mixes()]).toEqual([false, false]);
    localStorage.setItem('ev_auto_mix', '{bad');
    expect(new AutoMixService(music, taste).isOn(7)).toBeFalse();
  });

  it('leaves alone what cannot or should not be mixed', () => {
    new AutoMixService(music, taste).toggle(7);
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
    new AutoMixService(music, taste).toggle(7);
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
    const mix = new AutoMixService(music, taste);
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
    music.getMixPoints.and.returnValue(of({ startAt: 0.4, endAt: 196, bpm: 120, headBpm: 120, headBar: 0.5, tailBpm: 120, tailBar: 150, rises: [{ bpm: 120, at: 30, strength: 9, notes: '900050070000' }], falls: [{ bpm: 120, at: 110, strength: 9, notes: '900050070000' }] }));
    const mix = new AutoMixService(music, taste);
    mix.toggle(7);
    state({ currentTime: 11 });
    expect(mix.next!.mix!.start).toBe(102);
    mix.setWhole(true);
    state({ currentTime: 12 });
    expect(mix.next!.mix!.start).toBeGreaterThan(180);
    expect(new AutoMixService(music, taste).whole).toBeTrue();
  });

  it('asks for exact copies of the songs it mixes and lets the one that arrives settle by itself', () => {
    const mix = new AutoMixService(music, taste);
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
    const mix = new AutoMixService(music, taste);
    state({ currentTrack: old('a.mp3') });
    mix.toggle(7);
    expect([music.mixes(), mix.mixes(player.state.currentTrack), mix.mixes(null)]).toEqual([true, true, false]);
  });

  it('finds out the tempo of the songs it can, one by one, and goes on after a failure', () => {
    music.getMixPoints.and.callFake((_: number, path: string) => path === 'bad.mp3' ? throwError(() => new Error()) : of({ bpm: 123.6 }));
    const mix = new AutoMixService(music, taste);
    const tracks = [{ trackPath: 'bad.mp3', nasPathId: 1 }, { trackPath: 'v', source: 'ytmusic' }, { trackPath: 'gone.mp3', available: false },
      { trackPath: 'set.mp3', durationSeconds: 4000 }, { trackPath: 'c.mp3', nasPathId: 1 }];
    mix.listen(tracks);
    expect(music.getMixPoints.calls.allArgs()).toEqual([[1, 'bad.mp3'], [1, 'c.mp3']]);
    expect([mix.bpm(1, 'c.mp3'), mix.bpm(1, 'bad.mp3'), mix.bpm(null, 'v')]).toEqual([124, 0, 0]);
    mix.listen([tracks[4]]);
    expect(music.getMixPoints).toHaveBeenCalledTimes(2);
  });

  const moment = (at: number) => ({ bpm: 120, at, strength: 9, notes: '900050070000' });
  const cuts = { startAt: 0.4, endAt: 196, bpm: 120, headBpm: 120, headBar: 0.5, tailBpm: 120, tailBar: 150, rises: [moment(30)], falls: [moment(110), moment(140)] };

  /** Plays until the next mix, which arrives in `next`. */
  const mixNow = (service: AutoMixService) => {
    const from = player.state.currentTrack;
    state({ currentTime: service.next!.mix!.start - 3.1 });
    tick(500);
    player.startMix.calls.mostRecent().args[1]();
    return from;
  };

  it('asks about the last mix and lets another one be heard when it was not liked', fakeAsync(() => {
    music.getMixPoints.and.returnValue(of(cuts));
    music.setQueue = jasmine.createSpy('setQueue');
    player.seek = jasmine.createSpy('seek');
    const mix = new AutoMixService(music, taste);
    mix.toggle(7);
    state({ currentTime: 11 });
    const first = mix.next!.mix!.id!;
    mix.judge(false);
    expect([mix.recent, taste.of(pair).disliked]).toEqual([null, []]);
    const from = mixNow(mix);
    expect(mix.recent).toBe('fresh');
    mix.judge(false);
    expect([mix.recent, taste.of(pair).disliked]).toEqual(['disliked', [{ id: first, style: 'long' }]]);
    music.queueSnapshot = { tracks: [from, next], pathId: 1, index: 1 };
    mix.replay();
    expect(music.setQueue).toHaveBeenCalledWith(1, [from, next], 0);
    expect(mix.recent).toBeNull();
    state({ currentTrack: next, currentTime: 5 });
    expect(player.seek).not.toHaveBeenCalled();
    state({ currentTrack: from, currentTime: 0.1 });
    expect(player.seek).toHaveBeenCalled();
    expect(mix.next!.mix!.id).not.toBe(first);
    discardPeriodicTasks();
  }));

  it('repeats a mix that was liked but sometimes tries something new', fakeAsync(() => {
    const luck = spyOn(Math, 'random').and.returnValue(0.9);
    music.getMixPoints.and.returnValue(of(cuts));
    const mix = new AutoMixService(music, taste);
    mix.toggle(7);
    state({ currentTime: 11 });
    const liked = { ...mix.next!.mix! };
    expect(mix.coming).toBeNull();
    const from = mixNow(mix);
    mix.judge(true);
    expect(mix.recent).toBe('liked');

    const again = (currentTime = 11) => { state({ currentTrack: song('z.mp3') }); state({ currentTrack: from, currentTime }); return mix.next!.mix!; };
    expect([again().id, mix.coming]).toEqual([liked.id, 'liked']);
    luck.and.returnValue(0.1);
    const other = again().id;
    expect([other === liked.id, mix.coming]).toEqual([false, 'new']);
    state({ currentTime: 60 }); // moving inside the song does not change what was decided
    expect(mix.next!.mix!.id).toBe(other);
    // Another one only this time: it is not an opinion.
    mix.other();
    expect([other, liked.id]).not.toContain(mix.next!.mix!.id);
    expect(taste.of(pair).disliked).toEqual([]);
    luck.and.returnValue(0.9);
    expect(again(liked.start + 5).id).not.toBe(liked.id);
    mix.setWhole(true);
    expect(again().id).toContain('end');
    discardPeriodicTasks();
  }));

  it('mixes the song that sounds with the one the person chooses', () => {
    const tracks = ['c.mp3', 'a.mp3', 'b.mp3', 'd.mp3'].map(path => song(path, { nasPathId: 1 }) as any);
    music.queueSnapshot = { tracks, pathId: 1, index: 1 };
    music.getPlayOrder = () => [0, 1, 2, 3];
    music.moveInQueue = jasmine.createSpy('moveInQueue');
    music.enqueue = jasmine.createSpy('enqueue');
    next = tracks[2];
    music.peekNextTrack = () => ({ track: next, pathId: 1 });
    const mix = new AutoMixService(music, taste);
    expect(mix.choice(1, 'd.mp3')).toBeNull();
    mix.toggle(7);
    state({ currentTrack: tracks[1] });
    expect(['a.mp3', 'b.mp3', 'd.mp3'].map(path => mix.choice(1, path))).toEqual([null, 'next', 'pick']);
    mix.mixWith(tracks[2], 1);
    expect(music.moveInQueue).not.toHaveBeenCalled();
    mix.mixWith({ ...tracks[3] }, 1);
    expect(music.moveInQueue.calls.mostRecent().args).toEqual([3, 2]);
    mix.mixWith({ ...tracks[0] }, 1);
    expect(music.moveInQueue.calls.mostRecent().args).toEqual([0, 1]);
    // Taken off the queue before.
    const gone = song('e.mp3', { nasPathId: 1 }) as any;
    mix.mixWith(gone, 1);
    expect(music.enqueue).toHaveBeenCalledWith(gone, 1, 'next');
    player.mixing$.next(true);
    expect(mix.choice(1, 'd.mp3')).toBeNull();
  });

  it('changes with the taste of the person and waits for it', () => {
    music.getMixPoints.and.returnValue(of(cuts));
    const mix = new AutoMixService(music, taste);
    mix.toggle(7);
    state({ currentTime: 11 });
    expect(mix.next!.mix!.seconds).toBe(16);
    taste.lean = (plan: any) => plan.seconds === 8 ? 0.9 : 0;
    taste.changed$.next();
    expect(mix.next!.mix!.seconds).toBe(8);
  });

  it('plays the queue in the order that mixes best and puts it back', fakeAsync(() => {
    const bpm: Record<string, number> = { 'a.mp3': 120, 'b.mp3': 90, 'c.mp3': 122, 'd.mp3': 91 };
    music.getMixPoints.and.callFake((_: number, path: string) => of({ ...cuts, rises: null, falls: null, headBpm: bpm[path], tailBpm: bpm[path] }));
    const queue = (index: number) => { music.queueSnapshot = { tracks: Object.keys(bpm).map(path => song(path, { nasPathId: 1 })), pathId: 1, index }; };
    const names = () => music.queueSnapshot.tracks.map((track: any) => track.path[0]).join('');
    music.updateQueue = (pathId: number, tracks: any[], index: number) => { music.queueSnapshot = { tracks, pathId, index }; };
    music.toggleShuffle = () => music.shuffle = !music.shuffle;
    music.shuffle = true;
    queue(0);
    const mix = new AutoMixService(music, taste);
    mix.toggle(7);
    mix.setSmart(true);
    tick();
    expect([names(), music.shuffle, mix.waiting]).toEqual(['acbd', false, 0]);
    mix.setSmart(false);
    expect([names(), music.queueSnapshot.tracks[0].mixPlace]).toEqual(['abcd', undefined]);

    // Put to play from another song, the whole list follows it.
    mix.setSmart(true);
    queue(2);
    music.queue$.next(music.queueSnapshot);
    expect(names()).toBe('abcd');
    tick();
    expect([names(), music.queueSnapshot.index]).toEqual(['cabd', 0]);
    // The ones already heard do not come back, nor while a song is arriving does the order change.
    queue(0);
    state({ currentTrack: music.queueSnapshot.tracks[0] });
    music.queueSnapshot.index = 1;
    player.mixing$.next(true);
    music.queue$.next(music.queueSnapshot);
    tick();
    expect(names()).toBe('abcd');
    player.mixing$.next(false);
    tick(1000);
    expect([names(), music.queueSnapshot.index]).toEqual(['abdc', 1]);
    music.remote = {};
    mix.setSmart(false);
    expect(names()).toBe('abdc');
  }));

  it('waits while paused, stops trying after a few times and forgets a song that is no longer next', fakeAsync(() => {
    const points = { startAt: 0.4, endAt: 196, bpm: 120, headBpm: 120, headBar: 0.5, tailBpm: 120, tailBar: 150 };
    music.getMixPoints.and.returnValue(of(points));
    player.startMix.and.returnValue(false);
    new AutoMixService(music, taste).toggle(7);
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
