import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AuthService } from '../../../services/auth.service';
import { MusicService } from '../../../services/music.service';
import { NotificationService } from '../../../services/notification.service';
import { RoomsService } from '../../../services/rooms.service';
import { ModernAppearanceService } from '../modern-appearance.service';
import { ModernStateService } from '../modern-state.service';
import { SleepTimerService } from '../sleep-timer.service';
import { matches, QuickFindComponent } from './quick-find.component';

describe('QuickFindComponent', () => {
  let fixture: ComponentFixture<QuickFindComponent>, find: QuickFindComponent, music: any, router: any, closed: number;
  const press = (key: string, more = {}) => fixture.nativeElement.querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
  const type = (query: string) => { find.query = query; find.search$.next(query); tick(250); fixture.detectChanges(); };

  beforeEach(() => {
    music = jasmine.createSpyObj('music', ['getPlaylists', 'search', 'searchYtMusic', 'toYtMusicQueue', 'getPlaybackCoverUrl', 'setQueue', 'enqueue']);
    music.getPlaylists.and.returnValue(of([{ id: 7, name: 'Ruta', tracks: [1, 2] }]));
    music.search.and.returnValue(of([{ path: 'a.mp3', name: 'a', title: 'Verbena', artist: 'X' }]));
    music.searchYtMusic.and.returnValue(of({ items: [] }));
    music.toYtMusicQueue.and.returnValue([]);
    router = jasmine.createSpyObj('router', ['navigate', 'navigateByUrl']);
    TestBed.configureTestingModule({ imports: [QuickFindComponent, TranslateModule.forRoot()], providers: [
      { provide: MusicService, useValue: music }, { provide: Router, useValue: router }, { provide: AuthService, useValue: { canManageNas: () => false } },
      { provide: RoomsService, useValue: { view: null, list: () => of([]) } }, { provide: ModernStateService, useValue: { pathId: 3 } },
      { provide: ModernAppearanceService, useValue: { themes: [] } }, { provide: SleepTimerService, useValue: { state: { mode: 'off' } } },
      { provide: NotificationService, useValue: { showToast: () => undefined } }] });
    fixture = TestBed.createComponent(QuickFindComponent);
    find = fixture.componentInstance;
    closed = 0;
    find.closed.subscribe(() => closed++);
    fixture.detectChanges();
  });

  it('ignores accents and capitals, and wants every word', () => {
    expect(matches('Álbumes de Verano', 'alb ver')).toBeTrue();
    expect(matches('Álbumes de Verano', 'alb otoño')).toBeFalse();
    expect(matches('Preálbum', 'alb')).toBeFalse();
  });

  it('opens a playlist with the keyboard', fakeAsync(() => {
    type('ruta');
    press('Enter');
    expect(router.navigate).toHaveBeenCalledWith(['/modern/playlists'], { queryParams: { playlist: 7 } });
    expect(closed).toBe(1);
  }));

  it('plays a song, or queues it with shift', fakeAsync(() => {
    type('verbena');
    expect(find.entries.map(entry => entry.name)).toEqual(['Verbena']);
    press('Enter', { shiftKey: true });
    expect(music.enqueue).toHaveBeenCalledWith(jasmine.objectContaining({ path: 'a.mp3' }), 3, 'last');
    expect(music.setQueue).not.toHaveBeenCalled();
    press('Enter');
    expect(music.setQueue).toHaveBeenCalledWith(3, [jasmine.objectContaining({ path: 'a.mp3' })], 0);
  }));

  it('goes round the list and does not offer the cleaning to who cannot do it', fakeAsync(() => {
    expect(find.entries.some(entry => entry.name === 'CARE.TITLE')).toBeFalse();
    press('ArrowUp');
    expect(find.chosen).toBe(find.entries.length - 1);
    press('ArrowDown');
    expect(find.chosen).toBe(0);
    tick();
    press('Escape');
    expect(closed).toBe(1);
  }));
});
