import { CommonModule } from '@angular/common';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { fakeAsync, TestBed, tick, discardPeriodicTasks } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { MusicService } from '../../../services/music.service';
import { ModernStateService } from '../modern-state.service';
import { ModernQueueComponent } from './modern-queue.component';

describe('ModernQueueComponent', () => {
  let music: any;
  beforeEach(() => {
    const tracks = ['a', 'b', 'c', 'd'].map(name => ({ name, path: name }));
    const queue$ = new BehaviorSubject({ tracks, pathId: 1, index: 0 });
    music = { queue$, shuffle$: of(true), get queueSnapshot() { return queue$.value; }, getPlayOrder: () => [0, 3, 1, 2], getPlaybackCoverUrl: () => '' };
    ['moveInQueue', 'removeFromQueue', 'playQueueIndex', 'clearQueue'].forEach(name => music[name] = jasmine.createSpy(name));
    TestBed.configureTestingModule({ declarations: [ModernQueueComponent], imports: [CommonModule, ScrollingModule, TranslateModule.forRoot()],
      providers: [{ provide: MusicService, useValue: music }, { provide: ModernStateService, useValue: {} }] });
  });

  function create() {
    const fixture = TestBed.createComponent(ModernQueueComponent);
    fixture.nativeElement.style.cssText = 'display:block;height:400px;width:280px';
    fixture.detectChanges(); tick(1); fixture.detectChanges(); tick(50); fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement };
  }

  it('lists songs in playing order and acts on the stored index', fakeAsync(() => {
    const { component } = create();
    expect(component.rows.map(row => row.track.name)).toEqual(['a', 'd', 'b', 'c']);
    component.playAt(component.rows[1]);
    expect(music.playQueueIndex).toHaveBeenCalledOnceWith(3);
    component.remove(component.rows[2], new Event('click'));
    expect(music.removeFromQueue).toHaveBeenCalledOnceWith(1);
    component.onHandleKey(2, new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(music.moveInQueue).toHaveBeenCalledOnceWith(2, 1);
  }));

  it('offers to take the song off its playlist too', fakeAsync(() => {
    const { component, fixture, root } = create();
    const notice = () => { fixture.detectChanges(); return root.querySelector<HTMLButtonElement>('.mq-notice button'); };
    component.remove(component.rows[1], new Event('click'));
    expect(notice()).toBeNull();
    const row = { index: 2, track: { name: 'c', playlistTrackId: 30, playlist: { id: 5, name: 'Mix' } } as any };
    music.removeTrackFromPlaylist = jasmine.createSpy().and.returnValue(throwError(() => new Error()));
    component.remove(row, new Event('click'));
    notice()!.click();
    expect(music.removeTrackFromPlaylist).toHaveBeenCalledOnceWith(5, 30);
    expect(component.removeFailed).toBeTrue();
    music.removeTrackFromPlaylist.and.returnValue(of({}));
    notice()!.click();
    expect(notice()).toBeNull();
    component.remove(row, new Event('click')); tick(10000);
    expect(notice()).toBeNull();
    discardPeriodicTasks();
  }));

  it('lets the current song go unless it is alone or in a room', fakeAsync(() => {
    const { component } = create();
    const current = component.rows[0];
    expect(component.canRemove(current)).toBeTrue();
    music.remote = {};
    expect([component.canRemove(current), component.canRemove(component.rows[1])]).toEqual([false, true]);
    music.remote = null; component.rows = [current];
    expect(component.canRemove(current)).toBeFalse();
  }));

  it('moves a song to where it is dropped, and Escape cancels', fakeAsync(() => {
    const { component, root } = create();
    const top = root.querySelector('.mq-list')!.getBoundingClientRect().top;
    const at = (row: number) => top + row * 52 + 26;
    const down = (row: number) => component.startDrag(row, new PointerEvent('pointerdown', { button: 0, clientY: at(row), cancelable: true }));
    down(1);
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: at(3) + 20 }));
    document.dispatchEvent(new PointerEvent('pointerup'));
    expect(music.moveInQueue).toHaveBeenCalledOnceWith(1, 3);
    down(3);
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: at(0) }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    document.dispatchEvent(new PointerEvent('pointerup'));
    expect(music.moveInQueue).toHaveBeenCalledTimes(1);
    discardPeriodicTasks();
  }));
});
