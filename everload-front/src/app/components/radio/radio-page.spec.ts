import { HttpParams } from '@angular/common/http';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { RadioComponent } from './radio.component';

describe('RadioComponent page', () => {
  let http: any;
  let music: any;
  let playback: any;
  let page: RadioComponent;
  const last = (): HttpParams => http.get.calls.mostRecent().args[1].params;

  beforeEach(() => {
    http = { get: jasmine.createSpy().and.returnValue(of([])) };
    music = { pauseHere: jasmine.createSpy() };
    playback = { state$: new BehaviorSubject<any>({ selectedStation: null, playing: false, buffering: false, error: '', volume: 0.5 }),
      ...jasmine.createSpyObj('p', ['playStation', 'playDirect', 'pause', 'stop', 'setVolume']) };
    page = new RadioComponent(http, { navigate: jasmine.createSpy() } as any, music, { instant: (k: string) => k } as any, playback);
    page.ngOnInit();
  });
  afterEach(() => page.ngOnDestroy());

  it('searches by name, country and style', () => {
    expect(last().get('countrycode')).toBe('ES');
    expect(page.stations.length).toBeGreaterThan(5);
    page.searchPreset('Rock FM');
    expect([last().get('name'), last().get('tag'), page.activePreset]).toEqual(['Rock FM', null, 'Rock FM']);
    expect(page.stations.map(s => s.name)).toEqual(['Rock FM']);
    page.setTag('jazz');
    expect([last().get('tag'), page.activePreset]).toEqual(['jazz', '']);
    page.setScope('WORLD');
    expect(last().has('countrycode')).toBeFalse();
    expect(page.stations).toEqual([]);
    expect(page.error).toContain('RADIO.ERROR_TRY_DIRECT');
  });

  it('falls back to the saved stations, filtered, when nothing answers', () => {
    http.get.and.returnValue(throwError(() => new Error('down')));
    page.setTag('news');
    expect(page.stations.every(s => s.tags.includes('news'))).toBeTrue();
    expect(page.error).toBe('RADIO.ERROR_CATALOG_FALLBACK');
    page.searchQuery = 'nothing like this';
    page.searchStations();
    expect(page.stations).toBe(page.fallbackStations);
    expect(page.error).toContain('RADIO.ERROR_NOT_SAVED');
  });

  it('gives way to the radio when it starts and pauses it with the same button', () => {
    const station = page.fallbackStations[0];
    page.tune(station);
    expect(music.pauseHere).toHaveBeenCalled();
    expect(playback.playStation).toHaveBeenCalledWith(station);
    playback.state$.next({ selectedStation: station, playing: true, buffering: false, error: '', volume: 0.5 });
    expect(page.isActive(station)).toBeTrue();
    page.tune(station);
    expect(playback.pause).toHaveBeenCalled();
    page.tuneDirect();
    expect(playback.playDirect).not.toHaveBeenCalled();
    page.directUrl = ' https://radio.example/live ';
    page.tuneDirect();
    expect(playback.playDirect).toHaveBeenCalledWith('https://radio.example/live');
    page.stop(); page.setVolume({ target: { value: '0.3' } } as any);
    expect(playback.stop).toHaveBeenCalled();
    expect(playback.setVolume).toHaveBeenCalledWith(0.3);
  });

  it('describes each station and forgets a logo that fails', () => {
    const station = page.fallbackStations[0];
    expect(page.stationMeta(station)).toBe('ES · MP3 · 192 kbps');
    expect(page.stationMeta({ country: 'Spain' } as any)).toBe('Spain');
    expect(page.stationTags(station)).toEqual(['verbena', 'fiesta', 'orquestas']);
    expect(page.stationTags({} as any)).toEqual([]);
    const image = document.createElement('img');
    page.onLogoError({ target: image } as any, station);
    expect(page.logoBroken(station)).toBeTrue();
    expect(image.style.display).toBe('none');
    page.goHome();
    expect((page as any).router.navigate).toHaveBeenCalledWith(['/']);
  });
});
