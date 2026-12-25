import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { MusicService } from '../../../../services/music.service';
import { NotificationService } from '../../../../services/notification.service';
import { ModernStateService } from '../../modern-state.service';
import { LibraryCareComponent } from './library-care.component';

describe('LibraryCareComponent', () => {
  const song = (path: string, size = 1e6) => ({ path, title: 't', artist: 'a', duration: 10, format: 'mp3', size });
  let music: any, notify: any, care: LibraryCareComponent;

  beforeEach(() => {
    music = jasmine.createSpyObj('music', ['inspectLibrary', 'keepCopy', 'fingerprintTrack', 'invalidateTrackCover', 'setQueue']);
    music.inspectLibrary.and.returnValue(of({ songs: 5, duplicates: [[song('a'), song('b', 2e6)], [song('c'), song('d'), song('e')]], reclaimable: 0,
      untagged: [{ ...song('x'), title: '', artist: '' }], withoutCover: [], totalUntagged: 1, totalWithoutCover: 0 }));
    notify = jasmine.createSpyObj('notify', ['showToast']);
    TestBed.configureTestingModule({ imports: [LibraryCareComponent, RouterTestingModule, TranslateModule.forRoot()], providers: [
      { provide: MusicService, useValue: music }, { provide: NotificationService, useValue: notify },
      { provide: ModernStateService, useValue: { pathId$: new BehaviorSubject(3), paths: [{ id: 3, name: 'M' }], invalidateOverview: () => undefined } }] });
    const fixture = TestBed.createComponent(LibraryCareComponent);
    fixture.detectChanges();
    care = fixture.componentInstance;
  });

  it('keeps the chosen copy of each group and sends only the others away', () => {
    music.keepCopy.and.callFake((_: number, __: string, remove: string[]) => of({ trashed: remove.length }));
    care.groups[0].keep = 'b';
    expect(care.files(care.groups)).toBe(3);
    care.clean();
    expect(music.keepCopy).not.toHaveBeenCalled(); // Nobody said yes.
    care.asking = care.groups;
    care.clean();
    expect(music.keepCopy.calls.allArgs()).toEqual([[3, 'b', ['a']], [3, 'c', ['d', 'e']]]);
    expect(care.groups).toEqual([]);
    expect(notify.showToast.calls.mostRecent().args[0]).toBe('success');
  });

  it('checks again when some copy could not be moved', () => {
    music.keepCopy.and.returnValue(throwError(() => new Error()));
    care.asking = [care.groups[0]];
    care.clean();
    expect(music.inspectLibrary).toHaveBeenCalledTimes(2);
    expect(care.groups.length).toBe(2);
    expect(notify.showToast.calls.mostRecent().args[0]).toBe('warning');
  });

  it('takes a song off the list once it is recognised', () => {
    care.section = 'UNTAGGED';
    music.fingerprintTrack.and.returnValue(of({ found: true, title: 'T', artist: 'A' }));
    care.identify(care.list[0]);
    expect(care.list).toEqual([]);
    expect(care.total).toBe(0);
  });
});
