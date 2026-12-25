import { ModernLyricControlsComponent } from '../lyric-controls/modern-lyric-controls.component';
import { CommonModule } from '@angular/common';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { MusicService } from '../../../services/music.service';
import { activeLyricAt, parseLrc } from '../modern-lyrics';
import { ModernNowPlayingExtrasComponent } from './modern-now-playing-extras.component';

describe('ModernNowPlayingExtrasComponent', () => {
  let saved: string | null;
  let state: BehaviorSubject<any>;
  let music: any;
  const playing = (path: string, currentTime = 0) => ({ currentTrack: { path, title: path }, pathId: 1, currentTime });

  beforeEach(() => {
    saved = localStorage.getItem('modern_now_playing_tab');
    localStorage.removeItem('modern_now_playing_tab');
    state = new BehaviorSubject<any>({ currentTrack: null, currentTime: 0 });
    music = {
      mainPlayer: { state$: state, get state() { return state.value; }, seek: jasmine.createSpy() },
      queue$: of({}), shuffle$: of(false), repeat$: of('none'),
      getLyrics: jasmine.createSpy().and.returnValue(of({ source: 'x', lrc: '[00:01.00]Uno\n[00:05.00]Dos' })),
      getUpcoming: jasmine.createSpy().and.returnValue([{ index: 3, track: { path: 'n.mp3', title: 'Next' } }]),
      getHistory: jasmine.createSpy().and.returnValue(of([
        { trackPath: 'a.mp3', title: 'A', nasPathId: 7 }, { trackPath: 'a.mp3', title: 'A', nasPathId: 7 },
        { trackPath: 'gone.mp3', title: 'Gone', nasPathId: 7, available: false }, { trackPath: 'b.mp3', title: 'B', nasPathId: 8 }])),
      playQueueIndex: jasmine.createSpy(), setQueue: jasmine.createSpy(), getPlaybackCoverUrl: () => '',
    };
    TestBed.configureTestingModule({ declarations: [ModernNowPlayingExtrasComponent, ModernLyricControlsComponent],
      imports: [CommonModule, TranslateModule.forRoot()], providers: [{ provide: MusicService, useValue: music }] });
  });
  afterEach(() => saved === null ? localStorage.removeItem('modern_now_playing_tab') : localStorage.setItem('modern_now_playing_tab', saved));

  function create() {
    const fixture = TestBed.createComponent(ModernNowPlayingExtrasComponent);
    fixture.detectChanges(); tick(1); fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  it('offers available recent songs once each while nothing plays', fakeAsync(() => {
    const { root } = create();
    const songs = root.querySelectorAll<HTMLElement>('.mne-song');
    expect(songs.length).toBe(2);
    songs[1].click();
    expect(music.setQueue).toHaveBeenCalledOnceWith(8, jasmine.any(Array), 1);
    expect(music.getLyrics).not.toHaveBeenCalled();
  }));

  it('follows synced lyrics and seeks to the clicked line', fakeAsync(() => {
    state.next(playing('s.mp3'));
    const { fixture, root } = create();
    state.next(playing('s.mp3', 6)); fixture.detectChanges(); tick(20);
    expect(root.querySelector('.mne-line.active')!.textContent).toBe('Dos');
    expect(music.getLyrics).toHaveBeenCalledTimes(1);
    root.querySelector<HTMLElement>('.mne-line')!.click();
    expect(music.mainPlayer.seek).toHaveBeenCalledOnceWith(1);
  }));

  it('applies the timing correction of the song without waiting for playback', fakeAsync(() => {
    const saved = localStorage.getItem('modern_lyrics_offsets');
    state.next(playing('s.mp3', 4));
    const { component } = create();
    state.next(playing('s.mp3', 4));
    expect(component.activeLine).toBe(0);
    component.lyricsSettings.setOffset('s.mp3', 1.5);
    expect(component.activeLine).toBe(1);
    component.seek(component.lines[1]);
    expect(music.mainPlayer.seek).toHaveBeenCalledOnceWith(3.5);
    component.lyricsSettings.setOffset('s.mp3', 0);
    tick(20);
    saved === null ? localStorage.removeItem('modern_lyrics_offsets') : localStorage.setItem('modern_lyrics_offsets', saved);
  }));

  it('shows upcoming songs when there are no lyrics, unless lyrics are requested', fakeAsync(() => {
    music.getLyrics.and.returnValue(of({ source: 'none' }));
    state.next(playing('s.mp3'));
    const { fixture, component, root } = create();
    expect(component.tab).toBe('next');
    root.querySelector<HTMLElement>('.mne-song')!.click();
    expect(music.playQueueIndex).toHaveBeenCalledOnceWith(3);
    component.select('lyrics'); fixture.detectChanges();
    expect(component.tab).toBe('lyrics');
    expect(root.querySelector('.mne-empty')).not.toBeNull();
  }));

  it('ignores late lyrics from the previous song', fakeAsync(() => {
    const first = new Subject<any>();
    music.getLyrics.and.returnValues(first, of({ source: 'x', plain: 'Second' }));
    state.next(playing('1.mp3'));
    const { component } = create();
    state.next(playing('2.mp3'));
    first.next({ source: 'x', plain: 'First' });
    tick(1);
    expect(component.plain).toBe('Second');
  }));

  it('does not request lyrics while the other tab is preferred', fakeAsync(() => {
    localStorage.setItem('modern_now_playing_tab', 'next');
    state.next(playing('s.mp3'));
    const { component } = create();
    expect(music.getLyrics).not.toHaveBeenCalled();
    component.select('lyrics');
    expect(music.getLyrics).toHaveBeenCalledTimes(1);
  }));

  it('parses timestamps in order', () => {
    const lines = parseLrc('[ar:X]\n[01:02.50]B\n[00:01.00]A\n[00:02.00]');
    expect(lines).toEqual([{ time: 1, text: 'A' }, { time: 62.5, text: 'B' }]);
    expect([0, 1, 70].map(time => activeLyricAt(lines, time))).toEqual([-1, 0, 1]);
  });
});
