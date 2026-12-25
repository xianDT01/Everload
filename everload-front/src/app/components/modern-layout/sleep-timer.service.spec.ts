import { fakeAsync, tick } from '@angular/core/testing';
import { SleepTimerService } from './sleep-timer.service';

describe('SleepTimerService', () => {
  let music: any;
  let timer: SleepTimerService;
  beforeEach(() => {
    music = { interceptTrackEnd: null, mainPlayer: jasmine.createSpyObj('player', ['pause', 'scheduleFadeOut', 'resetMasterGain']), pauseHere: () => music.mainPlayer.pause() };
    timer = new SleepTimerService(music);
  });

  it('fades out and pauses when the time is over, restoring the volume', fakeAsync(() => {
    timer.startMinutes(5);
    expect(timer.remaining$.value).toBe(300);
    tick(294_000);
    expect(music.mainPlayer.scheduleFadeOut).not.toHaveBeenCalled();
    tick(5_000);
    expect(music.mainPlayer.scheduleFadeOut).toHaveBeenCalledTimes(1);
    expect(music.mainPlayer.pause).not.toHaveBeenCalled();
    tick(1_000);
    expect(music.mainPlayer.pause).toHaveBeenCalledTimes(1);
    expect(music.mainPlayer.resetMasterGain).toHaveBeenCalledTimes(1);
    expect(timer.state.mode).toBe('off');
  }));

  it('does nothing after being cancelled', fakeAsync(() => {
    timer.startMinutes(5);
    timer.cancel();
    tick(400_000);
    expect(music.mainPlayer.pause).not.toHaveBeenCalled();
    expect(timer.remaining$.value).toBeNull();
  }));

  it('stops once at the end of the song', () => {
    timer.stopAfterTrack();
    expect(music.interceptTrackEnd()).toBeTrue();
    expect(music.interceptTrackEnd).toBeNull();
    expect(timer.state.mode).toBe('off');
  });

  it('replaces the end-of-song mode with minutes', fakeAsync(() => {
    timer.stopAfterTrack();
    timer.startMinutes(10);
    expect(music.interceptTrackEnd).toBeNull();
    timer.cancel();
  }));
});
