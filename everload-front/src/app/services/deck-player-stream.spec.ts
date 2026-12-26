import { fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DeckPlayer, MusicMetadataDto, PlaybackRemote } from './music.service';

/** The element never reaches the network: its source, position and length are plain values. */
function quietAudio(player: DeckPlayer): any {
  const audio = (player as any).audio;
  for (const [name, value] of Object.entries({ src: '', currentTime: 0, duration: 200, playbackRate: 1 })) {
    Object.defineProperty(audio, name, { value, writable: true, configurable: true });
  }
  spyOn(audio, 'load');
  spyOn(audio, 'pause');
  spyOn(audio, 'play').and.resolveTo();
  return audio;
}

class FakeHls {
  static readonly Events = { MEDIA_ATTACHED: 'attached', MANIFEST_PARSED: 'parsed', ERROR: 'error' };
  static supported = true;
  static last: FakeHls;
  static isSupported() { return FakeHls.supported; }
  readonly handlers: Record<string, (event?: any, data?: any) => void> = {};
  readonly loadSource = jasmine.createSpy('loadSource');
  readonly attachMedia = jasmine.createSpy('attachMedia');
  readonly destroy = jasmine.createSpy('destroy');
  constructor(readonly options: any) { FakeHls.last = this; }
  on(name: string, handler: (event?: any, data?: any) => void) { this.handlers[name] = handler; }
}

const track = (path: string, extra: Partial<MusicMetadataDto> = {}) => ({ path, name: path, source: 'nas', ...extra } as MusicMetadataDto);

describe('DeckPlayer streams', () => {
  let player: DeckPlayer;
  let audio: any;
  let music: any;

  beforeEach(() => {
    FakeHls.supported = true;
    spyOn<any>(DeckPlayer.prototype, 'setupAudioNodes').and.stub();
    music = {
      remote: null,
      getStreamUrl: (id: number, path: string) => `direct:${id}:${path}`,
      getHlsPlaylistUrl: (id: number, path: string) => `playlist:${id}:${path}`,
      shouldUseHls: jasmine.createSpy('shouldUseHls').and.returnValue(false),
      prepareHls: jasmine.createSpy('prepareHls').and.returnValue(of({ ready: true, eligible: true, status: 'READY' })),
      getHlsStatus: jasmine.createSpy('getHlsStatus').and.returnValue(of({ ready: false, eligible: true, status: 'RUNNING' })),
    };
    player = new DeckPlayer(music, 'main');
    audio = quietAudio(player);
    (player as any).hlsCtorPromise = Promise.resolve(FakeHls);
    spyOn(audio, 'canPlayType').and.returnValue('');
  });

  afterEach(() => (player as any).stopAll());

  it('plays a library song straight from its own library', async () => {
    await player.load(track('a.mp3', { nasPathId: 9 }), 2);
    expect(audio.src).toBe('direct:9:a.mp3');
    expect(player.state).toEqual(jasmine.objectContaining({ pathId: 9, loading: true, playing: false }));
    player.play();
    expect(audio.play).toHaveBeenCalled();
  });

  it('plays a file of this computer from its own address', async () => {
    await player.load(track('blob:here', { source: 'local' }), 0);
    expect(audio.src).toBe('blob:here');
    expect(music.shouldUseHls).not.toHaveBeenCalled();
  });

  it('follows what the audio element reports', async () => {
    await player.load(track('a.mp3'), 1);
    audio.dispatchEvent(new Event('loadedmetadata'));
    expect(player.state).toEqual(jasmine.objectContaining({ duration: 200, loading: false }));
    audio.dispatchEvent(new Event('playing'));
    expect(player.state.playing).toBeTrue();
    audio.currentTime = 12;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(player.state.currentTime).toBe(12);
    for (const name of ['waiting', 'stalled', 'seeking']) {
      audio.dispatchEvent(new Event('canplay'));
      expect(player.state.loading).toBeFalse();
      audio.dispatchEvent(new Event(name));
      expect(player.state.loading).withContext(name).toBeTrue();
    }
    audio.dispatchEvent(new Event('seeked'));
    expect(player.state.loading).toBeFalse();
    audio.dispatchEvent(new Event('pause'));
    expect(player.state.playing).toBeFalse();
  });

  it('tells when a song ends', async () => {
    const ended = player.onTrackEnded = jasmine.createSpy('ended');
    await player.load(track('a.mp3'), 1);
    audio.dispatchEvent(new Event('ended'));
    expect(ended).toHaveBeenCalledTimes(1);
    expect(player.state.currentTime).toBe(0);
  });

  it('shows a failed stream, but not the error of an empty player', async () => {
    audio.dispatchEvent(new Event('error'));
    expect(player.state.error).toBeNull();
    await player.load(track('a.mp3'), 1);
    audio.dispatchEvent(new Event('error'));
    expect(player.state.error).toBe('Error de reproduccion');
  });

  it('explains why the browser refused to play', async () => {
    await player.load(track('a.mp3'), 1);
    audio.play.and.rejectWith(new Error('bloqueado'));
    player.play();
    await new Promise(resolve => setTimeout(resolve));
    expect(player.state.error).toBe('No se pudo reproducir: bloqueado');
  });

  it('keeps seeks, volume and speed inside their limits', async () => {
    await player.load(track('a.mp3'), 1);
    audio.dispatchEvent(new Event('loadedmetadata'));
    player.seek(999);
    expect(audio.currentTime).toBe(200);
    player.seek(-4);
    expect(audio.currentTime).toBe(0);
    player.seek(NaN);
    expect(audio.currentTime).toBe(0);
    player.setVolume(3);
    expect(player.state.volume).toBe(1);
    player.setPlaybackRate(9);
    expect(audio.playbackRate).toBe(4);
    player.setPlaybackRate(0);
    expect(player.state.playbackRate).toBe(0.1);
  });

  it('goes back to the start of a loop and leaves it when asked', async () => {
    await player.load(track('a.mp3'), 1);
    audio.dispatchEvent(new Event('loadedmetadata'));
    player.setLoop(10, 20, true);
    expect(audio.currentTime).toBe(10);
    audio.currentTime = 21;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(audio.currentTime).toBe(10);
    player.disableLoop();
    audio.currentTime = 30;
    audio.dispatchEvent(new Event('timeupdate'));
    expect(audio.currentTime).toBe(30);
  });

  it('returns to the start and stops when cueing', async () => {
    await player.load(track('a.mp3'), 1);
    audio.dispatchEvent(new Event('play'));
    audio.pause.calls.reset();
    player.cue();
    expect(audio.currentTime).toBe(0);
    expect(audio.pause).toHaveBeenCalled();
  });

  it('leaves a song ready without loading it and starts where it was left', async () => {
    const song = track('later.mp3', { duration: 90 });
    player.prepare(song, 4, 30);
    expect(audio.src).toBe('');
    expect(player.state).toEqual(jasmine.objectContaining({ currentTrack: song, currentTime: 30, duration: 90, loading: false }));
    player.seek(45);
    expect(player.state.currentTime).toBe(45);
    player.play();
    await new Promise(resolve => setTimeout(resolve));
    expect(audio.src).toBe('direct:4:later.mp3');
    audio.dispatchEvent(new Event('loadedmetadata'));
    expect(audio.currentTime).toBe(45);
    expect(audio.play).toHaveBeenCalled();
  });

  it('hands every command to the room while listening together', async () => {
    const remote = jasmine.createSpyObj<PlaybackRemote>('remote', ['play', 'pause', 'pauseHere', 'seek', 'next', 'add', 'pick', 'remove']);
    music.remote = remote;
    const song = track('a.mp3', { nasPathId: 3 });
    await player.load(song, 1);
    player.play();
    player.pause();
    player.seek(5);
    player.setLoop(1, 2, true);
    expect(remote.add).toHaveBeenCalledOnceWith(song, 3);
    expect(remote.play).toHaveBeenCalled();
    expect(remote.pause).toHaveBeenCalled();
    expect(remote.seek).toHaveBeenCalledOnceWith(5);
    expect(player.state.loopActive).toBeFalse();
    expect(audio.src).toBe('');
    player.drive(() => player.seek(7));
    expect(audio.currentTime).toBe(7);
  });

  describe('of long songs', () => {
    beforeEach(() => music.shouldUseHls.and.returnValue(true));

    it('uses the prepared playlist', async () => {
      await player.load(track('set.mp3'), 1);
      const hls = FakeHls.last;
      expect(hls.attachMedia).toHaveBeenCalledWith(audio);
      hls.handlers['attached']();
      expect(hls.loadSource).toHaveBeenCalledWith('playlist:1:set.mp3');
      hls.handlers['parsed']();
      expect(player.state.loading).toBeFalse();
    });

    it('uses the direct file when the browser cannot play playlists or preparing fails', async () => {
      FakeHls.supported = false;
      await player.load(track('set.mp3'), 1);
      expect(audio.src).toBe('direct:1:set.mp3');
      expect(music.prepareHls).not.toHaveBeenCalled();
      FakeHls.supported = true;
      music.prepareHls.and.returnValue(throwError(() => new Error('500')));
      await player.load(track('other.mp3'), 1);
      expect(audio.src).toBe('direct:1:other.mp3');
    });

    it('goes back to the direct file at the same second after a fatal error', async () => {
      await player.load(track('set.mp3'), 1);
      const hls = FakeHls.last;
      hls.handlers['parsed']();
      audio.dispatchEvent(new Event('playing'));
      audio.currentTime = 70;
      hls.handlers['error'](null, { fatal: false });
      expect(hls.destroy).not.toHaveBeenCalled();
      hls.handlers['error'](null, { fatal: true });
      expect(hls.destroy).toHaveBeenCalled();
      expect(audio.src).toBe('direct:1:set.mp3');
      expect(audio.currentTime).toBe(70);
      expect(audio.play).toHaveBeenCalled();
    });

    it('lets a browser with its own support open the playlist', async () => {
      audio.canPlayType.and.returnValue('maybe');
      await player.load(track('set.mp3'), 1);
      expect(audio.src).toBe('playlist:1:set.mp3');
      audio.dispatchEvent(new Event('loadedmetadata'));
      expect(player.state.loading).toBeFalse();
    });

    it('starts with the direct file and changes to the playlist when it is ready', fakeAsync(() => {
      music.prepareHls.and.returnValue(of({ ready: false, eligible: true, status: 'RUNNING' }));
      void player.load(track('set.mp3'), 1);
      tick();
      expect(audio.src).toBe('direct:1:set.mp3');
      audio.dispatchEvent(new Event('playing'));
      audio.currentTime = 6;
      audio.dispatchEvent(new Event('timeupdate'));
      tick(2500);
      expect(music.getHlsStatus).toHaveBeenCalledTimes(1);
      music.getHlsStatus.and.returnValue(of({ ready: true, eligible: true, status: 'READY' }));
      tick(2500);
      tick();
      expect(FakeHls.last.options.startPosition).toBe(6);
      FakeHls.last.handlers['parsed']();
      expect(audio.currentTime).toBe(6);
      expect(audio.play).toHaveBeenCalled();
    }));

    it('stops asking when the playlist failed or another song was chosen', fakeAsync(() => {
      music.prepareHls.and.returnValue(of({ ready: false, eligible: true, status: 'RUNNING' }));
      music.getHlsStatus.and.returnValue(of({ ready: false, eligible: true, status: 'FAILED' }));
      void player.load(track('set.mp3'), 1);
      tick(2500);
      tick(60000);
      expect(music.getHlsStatus).toHaveBeenCalledTimes(1);
      void player.load(track('second.mp3'), 1);
      tick();
      music.shouldUseHls.and.returnValue(false);
      void player.load(track('third.mp3'), 1);
      tick(60000);
      expect(music.getHlsStatus).toHaveBeenCalledTimes(1);
    }));
  });
});

describe('DeckPlayer sound', () => {
  let player: DeckPlayer;
  const inner = () => player as any;

  beforeEach(() => {
    player = new DeckPlayer({ remote: null } as any, 'main');
    quietAudio(player);
  });

  afterEach(async () => {
    player.setNormalize(false);
    await inner().audioCtx?.close();
  });

  it('gives the visualisers the sound that is playing', () => {
    expect(player.supportsAudioEffects).toBeTrue();
    expect(player.visualizationAudio?.context).toBe(inner().audioCtx);
    expect(player.getFrequencyData()?.length).toBe(1024);
    expect(player.getTimeDomainData()?.length).toBe(2048);
  });

  it('sets each band of the equalisers', () => {
    player.setEq('low', 3);
    player.setEq('mid', -2);
    player.setEq('high', 5);
    expect(inner().filterBands.map((band: BiquadFilterNode) => band.gain.value)).toEqual([3, 0, -2, 0, 5]);
    player.setStudio([1, 2, 3, 4, 5], 0, 'none');
    expect(inner().filterBands.map((band: BiquadFilterNode) => band.gain.value)).toEqual([1, 2, 3, 4, 5]);
    player.setStudio(Array(12).fill(2), 0, 'none');
    expect(inner().filterBands.map((band: BiquadFilterNode) => band.gain.value)).toEqual([0, 0, 0, 0, 0]);
  });

  it('turns the filter knob into a low or a high pass', () => {
    player.setComboFilter(-50);
    expect(inner().comboFilter.type).toBe('lowpass');
    player.setComboFilter(50);
    expect(inner().comboFilter.type).toBe('highpass');
    player.setComboFilter(0);
    expect(inner().comboFilter.type).toBe('allpass');
  });

  it('never lets the echo feed itself for ever', () => {
    const delay = spyOn(inner().delayNode.delayTime, 'setTargetAtTime');
    player.setDelayFX(0.5, 4, 0);
    expect(inner().delayGain.gain.value).toBeCloseTo(0.9);
    expect(delay.calls.mostRecent().args[0]).toBe(0.01);
  });

  it('fades out, fades in and comes back to full volume', () => {
    const gain = inner().masterGain.gain;
    const ramp = spyOn(gain, 'linearRampToValueAtTime');
    const set = spyOn(gain, 'setValueAtTime');
    player.scheduleFadeOut(3);
    expect(ramp.calls.mostRecent().args[0]).toBe(0);
    player.scheduleFadeIn(3);
    expect(ramp.calls.mostRecent().args[0]).toBe(1);
    player.resetMasterGain();
    expect(set.calls.mostRecent().args[0]).toBe(1);
  });

  it('raises quiet songs and lowers loud ones only while something plays', () => {
    player.setNormalize(true);
    const makeup = spyOn(inner().normalizeMakeup.gain, 'setTargetAtTime');
    let level = 0.02;
    spyOn(inner().analyserNode, 'getFloatTimeDomainData').and.callFake((data: Float32Array) => { data.fill(level); });
    inner().updateNormalizeGain();
    expect(makeup).not.toHaveBeenCalled();
    inner().patch({ playing: true });
    inner().updateNormalizeGain();
    expect(makeup.calls.mostRecent().args[0]).toBeGreaterThan(1);
    level = 0.9;
    inner().updateNormalizeGain();
    expect(makeup.calls.mostRecent().args[0]).toBeLessThan(1);
    makeup.calls.reset();
    level = 0;
    inner().updateNormalizeGain();
    expect(makeup).not.toHaveBeenCalled();
    player.setNormalize(false);
    expect(inner().normalizeFrame).toBeNull();
  });
});
