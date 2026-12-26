import { HttpHeaders, HttpResponse } from '@angular/common/http';
import { of, Subject, throwError } from 'rxjs';
import { AudioToolsComponent } from './audio-tools.component';

describe('AudioToolsComponent', () => {
  let http: any;
  let page: AudioToolsComponent;
  let audio: any;
  let saved: string[];
  const file = (name: string, size?: number) => {
    const f = new File(['x'], name);
    if (size) Object.defineProperty(f, 'size', { value: size });
    return f;
  };
  const pick = (f?: File) => ({ target: { files: f ? [f] : [], value: 'x' } }) as any;
  const drop = (f?: File) => ({ preventDefault: () => undefined, dataTransfer: { files: f ? [f] : [] } }) as any;
  const value = (v: string) => ({ target: { value: v } }) as any;
  const answer = (disposition?: string) => of(new HttpResponse({ body: new Blob(['x']), headers: new HttpHeaders(disposition ? { 'Content-Disposition': disposition } : {}) }));

  beforeEach(() => {
    saved = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) { saved.push(this.download); });
    http = { post: jasmine.createSpy().and.returnValue(of({ durationSeconds: 3 })) };
    page = new AudioToolsComponent(http, { instant: (k: string) => k, setDefaultLang: () => undefined, use: () => undefined } as any, {} as any, { navigate: jasmine.createSpy() } as any);
    audio = { duration: 100, currentTime: 0, play: jasmine.createSpy().and.resolveTo(), pause: jasmine.createSpy() };
  });
  afterEach(() => page.ngOnDestroy());

  it('converts the chosen file and saves it with the name of the server', () => {
    page.convertAudio();
    expect(http.post).not.toHaveBeenCalled();
    const event = pick(file('Song.WAV'));
    page.onConvertFileSelected(event);
    expect(event.target.value).toBe('');
    expect(page.convertInfo?.durationSeconds).toBe(3);
    http.post.and.returnValue(answer('attachment; filename="My%20song.mp3"'));
    page.convertAudio();
    const sent: FormData = http.post.calls.mostRecent().args[1];
    expect([sent.get('format'), sent.get('bitrate')]).toEqual(['mp3', '192k']);
    page.targetFormat = 'flac';
    http.post.and.returnValue(answer());
    page.convertAudio();
    expect(http.post.calls.mostRecent().args[1].has('bitrate')).toBeFalse();
    http.post.and.returnValue(answer('attachment; filename="100%.mp3"'));
    page.convertAudio();
    expect(saved).toEqual(['My song.mp3', 'Song_converted.flac', '100%.mp3']);
    http.post.and.returnValue(throwError(() => new Error('down')));
    page.convertAudio();
    expect(page.convertError).toBe('AUDIO.CONVERT_ERROR');
    expect(page.converting).toBeFalse();
  });

  it('refuses what is not audio or is too big, in each tab', () => {
    page.onConvertDrop(drop(file('a.txt')));
    expect(page.convertError).toBe('AUDIO.ERROR_INVALID_FORMAT');
    page.onConvertDrop(drop(file('a.mp3', 600 * 1024 * 1024)));
    expect(page.convertError).toBe('AUDIO.ERROR_TOO_LARGE');
    page.setTab('trim');
    page.onTrimDrop(drop(file('noextension')));
    expect(page.trimError).toBe('AUDIO.ERROR_INVALID_FORMAT');
    page.onTrimFileSelected(pick(file('a.mp3', 600 * 1024 * 1024)));
    expect(page.trimError).toBe('AUDIO.ERROR_TOO_LARGE');
    expect(page.convertFile).toBeNull();
    expect(page.trimFile).toBeNull();
  });

  it('lights the drop area only while dragging and works without the file details', () => {
    page.onConvertDragOver(drop()); page.onTrimDragOver(drop());
    expect([page.convertDragOver, page.trimDragOver]).toEqual([true, true]);
    page.onConvertDragLeave(); page.onTrimDragLeave();
    page.onConvertDrop(drop()); page.onTrimDrop(drop());
    expect([page.convertDragOver, page.trimDragOver]).toEqual([false, false]);
    http.post.and.returnValue(throwError(() => new Error('down')));
    page.onConvertDrop(drop(file('a.mp3')));
    expect(page.loadingInfo).toBeFalse();
    expect(page.convertFile?.name).toBe('a.mp3');
  });

  it('does nothing in the player before it exists', () => {
    page.onAudioLoaded(); page.onTimeUpdate(); page.togglePlay(); page.previewFromStart(); page.seekFromProgress({} as any); page.trimAudio();
    expect([page.trimStartPct, page.trimEndPct, page.currentTimePct]).toEqual([0, 100, 0]);
    expect(http.post).not.toHaveBeenCalled();
  });

  describe('trimming', () => {
    beforeEach(() => {
      page.setTab('trim');
      page.onTrimFileSelected(pick(file('Song.ogg')));
      page.audioPlayerRef = { nativeElement: audio };
      page.onAudioLoaded();
    });

    it('keeps the start before the end, by hand or typed', () => {
      expect([page.trimEnd, page.trimEndDisplay, page.trimLoading] as any[]).toEqual([100, '1:40', false]);
      page.onTrimStartRange(value('20')); page.onTrimEndRange(value('10'));
      expect(page.trimEnd).toBeCloseTo(20.1);
      page.onTrimEndInput(value('1:00')); page.onTrimStartInput(value('0:30'));
      expect([page.trimStart, page.trimEnd]).toEqual([30, 60]);
      page.onTrimStartInput(value('2:00')); page.onTrimEndInput(value('9:00')); page.onTrimEndInput(value('x'));
      expect([page.trimStart, page.trimEnd]).toEqual([30, 60]);
      expect([page.trimWidthPct, page.trimResultDuration, page.trimStartDisplay] as any[]).toEqual([30, 30, '0:30']);
      page.onTrimStartRange(value('90'));
      expect(page.trimStart).toBeCloseTo(59.9);
    });

    it('plays only the chosen part', async () => {
      page.onTrimStartInput(value('0:30')); page.onTrimEndInput(value('1:00'));
      const key = (tagName: string) => ({ code: 'Space', target: { tagName }, preventDefault: () => undefined }) as any;
      page.onKeyDown(key('INPUT'));
      expect(audio.play).not.toHaveBeenCalled();
      page.onKeyDown(key('DIV'));
      await Promise.resolve();
      expect(audio.currentTime).toBe(30);
      expect(page.isPlaying).toBeTrue();
      audio.currentTime = 60; page.onTimeUpdate();
      expect(page.isPlaying).toBeFalse();
      expect(page.currentTimePct).toBe(60);
      page.previewFromStart();
      await Promise.resolve();
      expect(audio.currentTime).toBe(30);
      page.togglePlay();
      expect(page.isPlaying).toBeFalse();
      page.seekFromProgress({ clientX: 60, currentTarget: { getBoundingClientRect: () => ({ left: 10, width: 100 }) } } as any);
      expect(audio.currentTime).toBe(50);
    });

    it('sends the cut once and saves it', () => {
      const slow = new Subject<any>();
      http.post.and.returnValue(slow);
      page.onTrimStartInput(value('0:30'));
      page.trimAudio(); page.trimAudio();
      expect(http.post).toHaveBeenCalledTimes(1);
      expect(http.post.calls.mostRecent().args[1].get('start')).toBe('30');
      slow.next(new HttpResponse({ body: new Blob(['x']) }));
      expect(saved).toEqual(['Song_trim.ogg']);
      http.post.and.returnValue(throwError(() => new Error('down')));
      page.trimAudio();
      expect(page.trimError).toBe('AUDIO.TRIM_ERROR');
      page.trimEnd = 0;
      page.trimAudio();
      expect(page.trimError).toBe('AUDIO.TRIM_INVALID_RANGE');
    });
  });

  it('writes times and sizes', () => {
    expect([page.formatTime(-1), page.formatTime(61), page.formatBytes(0), page.formatBytes(2048), page.formatBytes(3 * 1024 * 1024)])
      .toEqual(['0:00', '1:01', '', '2 KB', '3.0 MB']);
    page.goHome();
    expect((page as any).router.navigate).toHaveBeenCalledWith(['/']);
  });
});
