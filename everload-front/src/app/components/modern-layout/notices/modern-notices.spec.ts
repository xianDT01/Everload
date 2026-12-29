import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { MusicService } from '../../../services/music.service';
import { NotificationService } from '../../../services/notification.service';
import { ModernStateService } from '../modern-state.service';
import { ModernNoticesComponent } from './modern-notices.component';
import { ModernNoticesService } from './modern-notices.service';

describe('Modern notices', () => {
  let music: any, notices: ModernNoticesService, newId: number;
  const song = (path: string): any => ({ path, name: path, title: path.toUpperCase(), artist: 'Ana', album: 'D', source: 'nas' });
  const now = () => notices.notice$.value;
  const refused = () => throwError(() => ({ error: {} }));

  beforeEach(() => {
    newId = 100;
    music = { favoriteChanges$: new Subject(), queueSnapshot: { tracks: [] }, getPlaybackCoverUrl: (t: any) => `c/${t.path}`, getCoverUrlWithCache: (id: number, path: string) => `${id}/${path}` };
    for (const name of ['removeTrackFromPlaylist', 'orderPlaylistTracks', 'toggleFavorite', 'removeFromQueue']) music[name] = jasmine.createSpy(name).and.callFake(() => of({}));
    music.addTrackToPlaylist = jasmine.createSpy().and.callFake((_: number, t: any) => of({ id: newId++, trackPath: t.path }));
    music.enqueue = jasmine.createSpy().and.callFake((t: any) => { const item = { ...t }; music.queueSnapshot.tracks.push(item); return item; });
    notices = new ModernNoticesService(music);
  });
  afterEach(() => notices.close());

  it('joins the songs added one after another and undoes them together', () => {
    const list: any = { id: 7, name: 'Mix', tracks: [] };
    notices.addToPlaylist(list, song('a'), 3);
    expect(now()).toEqual(jasmine.objectContaining({ title: 'NOTICE.ADDED', detail: 'A · Ana', cover: 'c/a', open: 7 }));
    notices.addToPlaylist(list, song('b'), 3);
    expect([now()!.title, now()!.params!['count'], now()!.detail]).toEqual(['NOTICE.ADDED_MANY', 2, 'A, B']);
    expect(list.tracks.length).toBe(2);
    notices.undo();
    expect(music.removeTrackFromPlaylist.calls.allArgs()).toEqual([[7, 100], [7, 101]]);
    expect([list.tracks, now()!.title, now()!.detail]).toEqual([[], 'NOTICE.UNDONE', 'A, B']);
    notices.addToPlaylist({ id: 8, name: 'Otra' }, song('c'), 3);
    expect(now()!.title).toBe('NOTICE.ADDED');
  });

  it('never offers to undo a song that was already there', () => {
    music.addTrackToPlaylist.and.returnValue(of({ id: 1 }));
    notices.addToPlaylist({ id: 7, name: 'Mix', tracks: [{ id: 1 }] }, song('a'), 3, false);
    expect([now()!.title, now()!.undo, now()!.open]).toEqual(['NOTICE.ALREADY', undefined, undefined]);
  });

  it('says what failed and tries again', () => {
    music.addTrackToPlaylist.and.returnValue(throwError(() => ({ error: { error: 'Llena' } })));
    notices.addToPlaylist({ id: 7, name: 'Mix' }, song('a'), 3);
    expect([now()!.title, now()!.detail]).toEqual(['NOTICE.ADD_FAILED', 'Llena']);
    music.addTrackToPlaylist.and.returnValue(of({ id: 1 }));
    notices.retry();
    expect(now()!.title).toBe('NOTICE.ADDED');
  });

  it('puts removed songs back in their places', () => {
    const list = { id: 7, name: 'Mix' };
    const row = (id: number) => ({ id, trackPath: `t${id}`, title: `T${id}`, nasPathId: 3, durationSeconds: 9 });
    notices.removeFromPlaylist(list, row(2), [1, 2, 3, 4]);
    notices.removeFromPlaylist(list, row(3), [1, 3, 4]);
    expect([now()!.title, now()!.cover]).toEqual(['NOTICE.REMOVED_MANY', '3/t3']);
    music.orderPlaylistTracks.and.returnValue(refused());
    notices.undo();
    expect(now()!.title).toBe('NOTICE.UNDO_FAILED');
    music.orderPlaylistTracks.and.returnValue(of({})); newId = 100;
    let changed = 0; notices.playlistChanged$.subscribe(id => changed = id);
    notices.retry();
    expect(music.addTrackToPlaylist.calls.mostRecent().args).toEqual([7, jasmine.objectContaining({ path: 't3', duration: 9 }), 3]);
    expect(music.orderPlaylistTracks).toHaveBeenCalledWith(7, [1, 100, 101, 4]);
    expect([changed, now()!.title]).toEqual([7, 'NOTICE.UNDONE']);
    music.removeTrackFromPlaylist.and.returnValue(refused());
    notices.removeFromPlaylist(list, row(4), [4]);
    expect(now()!.title).toBe('NOTICE.REMOVE_FAILED');
  });

  it('finds the place of a queued song before taking it off its playlist', () => {
    const queued = { ...song('b'), playlistTrackId: 2, playlist: { id: 7, name: 'Mix' } };
    music.getPlaylist = () => of({ tracks: [{ id: 1 }, { id: 2, title: 'Dos', trackPath: 'b' }] });
    notices.removeQueuedFromPlaylist(song('x'));
    expect(music.removeTrackFromPlaylist).not.toHaveBeenCalled();
    notices.removeQueuedFromPlaylist(queued);
    expect([now()!.detail, now()!.entries![0].data.order]).toEqual(['Dos', [1, 2]]);
    music.getPlaylist = refused;
    notices.close(); notices.removeQueuedFromPlaylist(queued); notices.undo();
    expect(music.orderPlaylistTracks).not.toHaveBeenCalled();
    expect(now()!.title).toBe('NOTICE.UNDONE');
  });

  it('takes back what was queued, and leaves rooms alone', () => {
    music.queueSnapshot.tracks = [song('a')];
    notices.enqueue(song('a'), 3, 'last'); notices.enqueue(song('a'), 3, 'last');
    expect([now()!.title, now()!.params!['count']]).toEqual(['NOTICE.QUEUED_MANY', 2]);
    notices.undo();
    expect(music.removeFromQueue.calls.allArgs()).toEqual([[1], [2]]);
    notices.enqueue(song('b'), 3, 'next');
    expect(now()!.title).toBe('NOTICE.NEXT');
    notices.close(); music.remote = {};
    notices.enqueue(song('b'), 3, 'next');
    expect(now()).toBeNull();
  });

  it('only speaks of a favourite when it is lost', () => {
    const change = (trackPath: string, isFavorite: boolean, nasPathId = 3) => ({ trackPath, nasPathId, isFavorite, title: trackPath, artist: 'Ana' });
    music.favoriteChanges$.next(change('a', true));
    expect(now()).toBeNull();
    music.favoriteChanges$.next(change('a', false));
    expect(now()!.cover).toBe('3/a');
    music.favoriteChanges$.next(change('a', true));
    expect(now()).toBeNull();
    music.favoriteChanges$.next(change('v', false, -20));
    expect(now()!.cover).toContain('ytimg.com/vi/v/');
    music.toggleFavorite.and.returnValue(refused()); notices.undo();
    music.toggleFavorite.and.returnValue(of({})); notices.retry();
    expect(music.toggleFavorite).toHaveBeenCalledWith('v', 'v', 'Ana', '', -20);
    expect(now()!.title).toBe('NOTICE.UNDONE');
  });

  it('goes by itself unless the pointer is on it, and tells when it is gone', fakeAsync(() => {
    const done = jasmine.createSpy();
    notices.show({ kind: 'removed', title: 'x', done });
    notices.hold(); tick(20000);
    expect(now()).not.toBeNull();
    notices.release(); tick(6000);
    expect(now()).toBeNull();
    expect(done).toHaveBeenCalledTimes(1);
    notices.show({ kind: 'removed', title: 'x', done }); notices.show({ kind: 'removed', title: 'y' });
    expect(done).toHaveBeenCalledTimes(2);
    notices.show({ kind: 'done', title: 'z' }, 2500); notices.hold(); tick(2500);
    expect(now()).withContext('nothing left to do in it').toBeNull();
    notices.close();
  }));

  it('shows the actions and opens the playlist, the room or the chat', () => {
    const toasts = { toasts$: new BehaviorSubject<any[]>([{ id: 'r', type: 'info', title: 'Sala', roomId: 'x' }, { id: 'c', type: 'info', title: 'Chat', chatGroupId: 4, avatarUrl: 'data:,' }]), dismissToast: jasmine.createSpy() };
    const router = { navigate: jasmine.createSpy() }, state = { closeFullscreen: jasmine.createSpy() };
    TestBed.configureTestingModule({ declarations: [ModernNoticesComponent], imports: [CommonModule, MatIconModule, TranslateModule.forRoot()], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: MusicService, useValue: music }, { provide: ModernNoticesService, useValue: notices }, { provide: NotificationService, useValue: toasts },
        { provide: Router, useValue: router }, { provide: ModernStateService, useValue: state }] });
    const fixture = TestBed.createComponent(ModernNoticesComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelectorAll<HTMLButtonElement>('.toast .main').forEach(button => button.click());
    expect(router.navigate.calls.allArgs().map(args => args[0][0])).toEqual(['/modern/rooms', '/chat']);
    root.querySelector<HTMLButtonElement>('.close')!.click();
    expect(toasts.dismissToast).toHaveBeenCalledTimes(3);
    music.favoriteChanges$.next({ trackPath: 'a', nasPathId: 1, isFavorite: false }); fixture.detectChanges();
    expect(root.querySelectorAll('.notice button').length).toBe(1);
    notices.addToPlaylist({ id: 7, name: 'Mix' }, song('a'), 3); fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.notice .main')!.click();
    expect(router.navigate.calls.mostRecent().args[1]).toEqual({ queryParams: { playlist: 7 } });
    expect(state.closeFullscreen).toHaveBeenCalled();
    fixture.destroy();
  });
});
