import { BehaviorSubject } from 'rxjs';
import { PlaylistMixComponent } from './playlist-mix.component';

describe('PlaylistMixComponent', () => {
  it('says what Auto-Mix is about to do', () => {
    const state$ = new BehaviorSubject<any>({ currentTrack: null, currentTime: 0 });
    const mixing$ = new BehaviorSubject(false);
    const mix: any = { next: null };
    const panel = new PlaylistMixComponent(mix, { mainPlayer: { state$, mixing$ } } as any);
    panel.list = 7;
    let view: any;
    panel.view$.subscribe(value => view = value);
    const at = (currentTime: number, mixList = '7') => { state$.next({ currentTrack: { title: 'A', mixList }, currentTime }); return view; };
    expect(view).toEqual({ key: 'PRESS_PLAY' });
    expect(at(10, '8')).toEqual({ key: 'PRESS_PLAY' });
    expect(at(10)).toEqual({ key: 'NOT_NEXT', title: 'A' });
    mix.next = { track: { name: 'b.mp3' }, mix: null };
    expect(at(10)).toEqual({ key: 'PREPARING', title: 'A → b.mp3' });
    mix.next.mix = { start: 135 };
    expect(at(10)).toEqual({ key: 'SOON', title: 'A → b.mp3', time: '2:05', near: false });
    expect(at(128)).toEqual(jasmine.objectContaining({ time: '0:07', near: true }));
    mixing$.next(true);
    expect(at(136)).toEqual({ key: 'NOW', title: 'A' });
  });
});
