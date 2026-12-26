import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { MusicService } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { ModernRecapComponent } from './modern-recap.component';

describe('ModernRecapComponent', () => {
  beforeEach(() => localStorage.removeItem('everload.recap.seen'));
  afterEach(() => localStorage.removeItem('everload.recap.seen'));

  it('tells the year and keeps its songs as a playlist, wherever they come from', () => {
    const song = (trackPath: string, nasPathId: number) => ({ trackPath, title: trackPath, artist: '', album: '', nasPathId, plays: 2 });
    const hours = Array(24).fill(0), months = Array(12).fill(0), weekdays = Array(7).fill(0);
    hours[23] = 4; months[2] = 4; months[3] = 1; weekdays[4] = 3;
    const music = jasmine.createSpyObj('music', { getRecap: of({ year: 2026, years: [2026, 2025], plays: 4, minutes: 9, songs: 2, artists: 0, newArtists: 0, topSongs: [song('a.mp3', 3), song('vid', -20)],
      topArtists: [], topAlbums: [], months, hours, weekdays, busiestDay: { date: '2026-03-06', plays: 3 }, streak: 1, activeDays: 1, first: song('a.mp3', 3) }),
      getCoverUrl: 'https://x/y.jpg', getPlaybackCoverUrl: '', savePlaylist: of({}), setQueue: undefined });
    TestBed.configureTestingModule({ imports: [ModernRecapComponent, RouterTestingModule, TranslateModule.forRoot()],
      providers: [{ provide: MusicService, useValue: music }, { provide: NotificationService, useValue: {} }] });
    const fixture = TestBed.createComponent(ModernRecapComponent), recap = fixture.componentInstance;
    fixture.detectChanges();
    expect(recap.story).toBeFalse(); // Too little music to begin by itself.
    expect(fixture.nativeElement.querySelector('.rc-play')).not.toBeNull();
    expect(recap.moment).toBe('RECAP.EVENING');
    expect(recap.weekday).toMatch(/fri|vier|venr/i);
    expect(recap.months[2]).toEqual(jasmine.objectContaining({ height: 100, best: true }));
    expect(recap.months[3].height).toBe(25);
    expect(fixture.nativeElement.querySelectorAll('.rc-chart li').length).toBe(19);
    expect(fixture.nativeElement.querySelectorAll('.rc-clock li:not(.rc-hour)').length).toBe(24);
    expect(recap.hour?.name).toBe('23:00');
    fixture.nativeElement.querySelector('.rc-clock li').dispatchEvent(new Event('mouseenter')); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.rc-hour b').textContent).toBe('0:00');
    expect(fixture.nativeElement.querySelectorAll('.rc-podium li').length).toBe(2);
    recap.save(); recap.save();
    expect(music.savePlaylist).toHaveBeenCalledTimes(1);
    expect(music.savePlaylist.calls.mostRecent().args[1].map((track: any) => [track.source, track.nasPathId])).toEqual([['nas', 3], ['ytmusic', -20]]);
    recap.play(1);
    expect(music.setQueue).toHaveBeenCalledWith(-20, jasmine.any(Array), 1);
  });

  it('begins with the story only the first time', () => {
    const flat = (size: number) => Array(size).fill(1);
    const music = { getRecap: () => of({ year: 2026, years: [2026], plays: 50, minutes: 9, songs: 0, artists: 0, newArtists: 0, topSongs: [], topArtists: [], topAlbums: [],
      months: flat(12), hours: flat(24), weekdays: flat(7), busiestDay: null, streak: 1, activeDays: 1, first: null }), remote: null, mainPlayer: { state: { playing: false, volume: 1 } } };
    TestBed.configureTestingModule({ imports: [ModernRecapComponent, RouterTestingModule, TranslateModule.forRoot()],
      providers: [{ provide: MusicService, useValue: music }, { provide: NotificationService, useValue: {} }] });
    const open = () => { const fixture = TestBed.createComponent(ModernRecapComponent); fixture.detectChanges(); const story = fixture.componentInstance.story; fixture.destroy(); return story; };
    expect(open()).toBeTrue();
    expect(open()).toBeFalse();
  });
});
