import { CommonModule } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';
import { MusicService } from '../../../services/music.service';
import { ModernStateService } from '../modern-state.service';
import { ModernNowPlayingComponent } from './modern-now-playing.component';
import { ModernMiniPlayerService } from '../mini-player/modern-mini-player.service';

describe('ModernNowPlayingComponent', () => {
  const keys = ['modern_now_playing_viz', 'modern_now_playing'];
  let saved: (string | null)[];
  let state: BehaviorSubject<any>;
  let music: any;
  let mini: any;

  beforeEach(async () => {
    saved = keys.map(key => localStorage.getItem(key));
    keys.forEach(key => localStorage.removeItem(key));
    mini = { supported: false, open$: of(false), toggle: jasmine.createSpy() };
    state = new BehaviorSubject<any>({ currentTrack: null, playing: false, currentTime: 0, duration: 0, volume: 1 });
    music = {
      mainPlayer: { state$: state },
      getPlaybackCoverUrl: () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
    };
    await TestBed.configureTestingModule({
      declarations: [ModernNowPlayingComponent], imports: [CommonModule, TranslateModule.forRoot()],
      providers: [{ provide: MusicService, useValue: music }, { provide: ModernMiniPlayerService, useValue: mini },
        { provide: ModernStateService, useValue: { toggleNowPlaying: jasmine.createSpy() } }]
    }).compileComponents();
  });

  afterEach(() => keys.forEach((key, i) =>
    saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]!)));

  function create() {
    const fixture = TestBed.createComponent(ModernNowPlayingComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the track but leaves playback controls to the bottom bar', () => {
    const fixture = create();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.mnp-idle')).not.toBeNull();

    state.next({ currentTrack: { title: 'Song', path: 'a.mp3' }, playing: true, currentTime: 50, duration: 200, volume: 1 });
    fixture.detectChanges();
    expect(root.querySelector('.mnp-track')!.textContent).toBe('Song');
    expect(root.querySelector('input')).toBeNull();
    expect(Array.from(root.querySelectorAll('button')).map(button => button.classList[1])).toEqual(['mnp-viz', 'mnp-close']);
  });

  it('offers the floating mini player only where the browser has it', () => {
    mini.supported = true;
    const root: HTMLElement = create().nativeElement;
    (root.querySelectorAll('.mnp-box')[1] as HTMLButtonElement).click();
    expect(mini.toggle).toHaveBeenCalledTimes(1);
  });

  it('toggles the visualizer from the title bar and remembers it', () => {
    const fixture = create();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = root.querySelector('.mnp-viz') as HTMLButtonElement;
    expect(root.querySelector('.mnp-visualizer')).not.toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    fixture.detectChanges();
    expect(root.querySelector('.mnp-visualizer')).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(create().componentInstance.showVisualizer).toBeFalse();
  });

  it('falls back when the cover fails and retries for a different cover', () => {
    const fixture = create();
    state.next({ ...state.value, currentTrack: { title: 'Song' } });
    const component = fixture.componentInstance;
    component.coverFailed(component.coverUrl);
    expect(component.coverUrl).toBe('');
    music.getPlaybackCoverUrl = () => 'other';
    expect(component.coverUrl).toBe('other');
  });

  it('remembers whether the panel was closed', () => {
    localStorage.setItem('modern_now_playing', 'true');
    const service = () => new ModernStateService({ getPaths: () => of([]) } as any, {} as any);
    const first = service();
    let visible = false;
    first.showNowPlaying$.subscribe(value => visible = value);
    expect(visible).toBeTrue();
    first.toggleNowPlaying();
    expect(visible).toBeFalse();
    service().showNowPlaying$.subscribe(value => visible = value);
    expect(visible).toBeFalse();
  });
});
