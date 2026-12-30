import { fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { MixPlan } from './auto-mix-plan';
import { Fader, mixShape } from './mix-channel';
import { DeckPlayer, MusicService } from './music.service';

describe('Automatic mix in the player', () => {
  const plan: MixPlan = { kind: 'beat', start: 100, enter: 2, seconds: 8, rate: 0.97, beat: 0.5 };
  const song = (path: string) => ({ path, name: path, source: 'nas' } as any);
  let player: any;
  let first: any;
  let second: any;
  let swaps: number;

  const quiet = (audio: any, time: number) => {
    let paused = true;
    Object.defineProperty(audio, 'paused', { get: () => paused });
    Object.defineProperty(audio, 'readyState', { value: 4 });
    Object.defineProperty(audio, 'currentTime', { value: time, writable: true });
    Object.defineProperty(audio, 'src', { value: '', writable: true });
    audio.load = () => {};
    audio.play = jasmine.createSpy('play').and.callFake(() => { paused = false; return Promise.resolve(); });
    audio.pause = jasmine.createSpy('pause').and.callFake(() => { paused = true; });
    return audio;
  };

  beforeEach(() => {
    swaps = 0;
    player = new DeckPlayer({ remote: null, getStreamUrl: (id: number, path: string) => `${id}:${path}` } as any, 'main');
    first = quiet(player.audio, 98.8);
    first.play();
    player.activeSource = 'nas';
    player.patch({ currentTrack: song('a'), pathId: 1, playing: true, duration: 110 });
    player.readyMix();
    second = quiet(player.spare.audio, 0);
    player.prepareMix(song('b'), 2, 0.8);
    second.dispatchEvent(new Event('loadedmetadata'));
  });
  afterEach(async () => { player.cancelMix(); await player.audioCtx?.close(); });

  it('changes of song halfway and frees the one that left', fakeAsync(() => {
    expect([second.src, second.currentTime]).toEqual(['2:b', 0.8]);
    expect(player.startMix(plan, () => swaps++)).toBeTrue();
    expect(player.startMix(plan, () => swaps++)).toBeFalse();
    expect([player.mixing$.value, second.paused, player.state.currentTrack.path]).toEqual([true, false, 'a']);
    tick(5100);
    expect(swaps).toBe(0);
    tick(200);
    expect([swaps, player.state.currentTrack.path, player.state.pathId, player.state.playing]).toEqual([1, 'b', 2, true]);
    first.dispatchEvent(new Event('ended')); // Nobody listens to it any more.
    expect(player.state.playing).toBeTrue();
    tick(4000);
    expect([player.mixing$.value, first.paused]).toEqual([false, true]);
    expect(second.playbackRate).toBeLessThan(1);
    tick(16300);
    expect(second.playbackRate).toBe(1);
    expect(player.canMix).toBeTrue();
  }));

  it('keeps only the current song when it is paused or moved', fakeAsync(() => {
    player.startMix(plan, () => swaps++);
    tick(1000);
    player.pause();
    expect([first.paused, second.paused, swaps, player.state.currentTrack.path]).toEqual([true, true, 0, 'a']);
    first.play();
    player.prepareMix(song('b'), 2, 0.8);
    player.startMix(plan, () => swaps++);
    tick(6000);
    player.seek(30);
    expect([first.paused, second.paused, second.currentTime, second.playbackRate]).toEqual([true, false, 30, 1]);
    tick(20000);
    expect(swaps).toBe(1);
  }));

  it('goes back when the browser does not let the other song sound', fakeAsync(() => {
    second.play = () => Promise.reject(new Error('NotAllowedError'));
    player.startMix(plan, () => swaps++);
    tick();
    expect([player.mixing$.value, first.paused, player.state.currentTrack.path]).toEqual([false, false, 'a']);
    tick(10000);
    expect(swaps).toBe(0);
  }));

  it('hands over at once when the song ends before it said', fakeAsync(() => {
    player.onTrackEnded = jasmine.createSpy('ended');
    player.startMix(plan, () => swaps++);
    first.dispatchEvent(new Event('ended'));
    expect([swaps, player.state.currentTrack.path]).toEqual([1, 'b']);
    expect(player.onTrackEnded).not.toHaveBeenCalled();
    player.cancelMix();
  }));

  it('knows where a control is while it moves, also in browsers that do not say it', () => {
    const ctx = { currentTime: 10 };
    const calls: unknown[] = [];
    const param: any = { value: 0, cancelScheduledValues: (time: number) => calls.push(['cancel', time]), setValueAtTime: (value: number, time: number) => calls.push([value, time]),
      linearRampToValueAtTime: (value: number, time: number) => calls.push(['to', value, time]) };
    const fader = new Fader(ctx as any, param, 1);
    fader.follow(x => 1 - x, 12, 8);
    expect(fader.value).toBe(1);
    ctx.currentTime = 16;
    expect(fader.value).toBeCloseTo(0.5, 5);
    calls.length = 0;
    fader.move([[15, 9], [17, 1]]);
    expect(calls).toEqual([['cancel', 16], [fader.value, 16], ['to', 1, 17]]);
    ctx.currentTime = 30;
    expect(fader.value).toBe(1);
  });

  it('changes voices and bass between the songs without leaving a hole', () => {
    const { arrive, leave } = mixShape({ ...plan, seconds: 16 });
    const power = (decibels: number) => 10 ** (decibels / 10);
    for (let x = 0; x <= 1; x += 0.01) {
      const level = (side: typeof arrive, band: 'bass' | 'voice') => side.gain(x) ** 2 * power(side[band](x));
      for (const band of ['bass', 'voice'] as const) {
        const total = level(arrive, band) + level(leave, band);
        expect(total).toBeGreaterThan(0.8);
        expect(total).toBeLessThan(1.25);
      }
    }
    expect([arrive.gain(0), leave.gain(1)]).toEqual([0, 0]);
    expect([arrive.bass(0.3), leave.bass(0.6), arrive.bass(0.5), leave.bass(0.3)]).toEqual([-30, -30, 0, 0]);
  });

  it('lets a song with another rhythm go before the next one is heard in full', () => {
    const { arrive, leave } = mixShape({ ...plan, kind: 'blend', beat: 0, rate: 1, seconds: 6, echo: 0.4 });
    expect([arrive.gain(0.25), leave.gain(0.25), leave.gain(0.6), arrive.gain(0.6)]).toEqual([0, 1, 0, 1]);
  });

  it('moves the queue on and counts the song that left as heard', () => {
    const service = new MusicService({} as any, { getToken: () => '', getCurrentUser: () => null } as any, { backendUrl: '' } as any);
    const queue = [song('a'), song('b'), song('a')];
    spyOn(service, 'recordHistory');
    (service.mainPlayer as any).patch({ currentTrack: queue[0], pathId: 1 });
    service.showQueue({ tracks: queue, pathId: 1, index: 0 });
    service.mixedInto(queue[1]);
    expect(service.queueSnapshot.index).toBe(1);
    expect(service.recordHistory).toHaveBeenCalledWith(queue[0], 1);
    (service.mainPlayer as any).stateSubj = new BehaviorSubject({ ...service.mainPlayer.state, currentTrack: queue[1] });
    service.mixedInto(queue[2]);
    expect(service.queueSnapshot.index).toBe(2);
    localStorage.removeItem('ev_queue');
  });
});
