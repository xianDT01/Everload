import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';
import { MusicService } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { RoomPlayed } from '../../../../services/rooms.model';
import { RoomsService } from '../../../../services/rooms.service';
import { RoomSummaryComponent } from './room-summary.component';

describe('RoomSummaryComponent', () => {
  const played = (title: string, over: Partial<RoomPlayed> = {}): RoomPlayed => ({ track: { path: title, title, duration: 10.4, source: 'nas', nasPathId: 3 }, addedBy: 'ana', votes: 0, reactions: 0, skipped: false, at: 0, ...over });

  it('highlights the evening and saves it once as a playlist', () => {
    const music = { getPlaybackCoverUrl: () => '', savePlaylist: jasmine.createSpy('savePlaylist').and.returnValue(of({})) };
    TestBed.configureTestingModule({ imports: [RoomSummaryComponent, TranslateModule.forRoot()], providers: [
      { provide: MusicService, useValue: music }, { provide: NotificationService, useValue: {} }, { provide: RoomsService, useValue: { summary$: new BehaviorSubject(null) } }] });
    const fixture = TestBed.createComponent(RoomSummaryComponent), component = fixture.componentInstance;
    component.summary = { name: 'R', emoji: '🎧', since: 0, until: 600_000, people: [], points: { ana: 1, bea: 4 }, messages: 0,
      songs: [played('a', { votes: 1 }), played('b', { votes: 3, skipped: true }), played('c', { track: { path: 'vid', title: 'c', duration: 5, source: 'ytmusic', nasPathId: null } })] };
    component.ngOnChanges();
    fixture.detectChanges();
    expect(component.minutes).toBe(10);
    expect(component.highlights.map(item => [item.label, item.song.track.title])).toEqual([['ROOMS.SUM_VOTED', 'b'], ['ROOMS.SUM_SKIPPED', 'b']]);
    expect(component.ranking.map(row => row.name)).toEqual(['bea', 'ana']);
    component.save(); component.save();
    expect(music.savePlaylist).toHaveBeenCalledTimes(1);
    expect(music.savePlaylist.calls.mostRecent().args[1].map((track: any) => [track.nasPathId, track.durationSeconds])).toEqual([[3, 10], [3, 10], [-20, 5]]);
  });
});
