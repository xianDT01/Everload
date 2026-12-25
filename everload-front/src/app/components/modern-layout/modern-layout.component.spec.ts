import { BehaviorSubject, of, Subject } from 'rxjs';
import { ModernLayoutComponent, THEMES } from './modern-layout.component';
import { ModernAppearanceService } from './modern-appearance.service';
import { DEFAULT_APPEARANCE } from './modern-appearance.service';

describe('ModernLayoutComponent notification click', () => {
  it('matches native controls to every theme without changing the document scheme', () => {
    const component = new ModernLayoutComponent({} as any, {} as any, { themes: THEMES } as any, {} as any);
    for (const theme of THEMES) {
      component.currentTheme = theme.id;
      expect(component.colorScheme).withContext(theme.id).toBe(theme.dark ? 'dark' : 'light');
    }
    component.currentTheme = 'unknown';
    expect(component.colorScheme).toBe('dark');
  });
  it('opens the desktop ambient queue only on entry, not on every appearance change', () => {
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    const preferences = new BehaviorSubject({ ...DEFAULT_APPEARANCE });
    const state: any = { showQueue$: of(false), showNowPlaying$: of(false), showFullscreen$: of(false), showQueue: false, toggleQueue: jasmine.createSpy() };
    const appearance: any = { changes$: preferences, theme$: of('ambient-amber') };
    const component = new ModernLayoutComponent({ playerOpenRequested$: of() } as any, state, appearance, { resume: () => {} } as any);
    component.ngOnInit();
    preferences.next({ ...DEFAULT_APPEARANCE, skin: 'ambient' });
    preferences.next({ ...DEFAULT_APPEARANCE, skin: 'ambient', backgroundIntensity: 80 });
    expect(state.toggleQueue).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
    preferences.next({ ...DEFAULT_APPEARANCE });
    preferences.next({ ...DEFAULT_APPEARANCE, skin: 'ambient' });
    expect(state.toggleQueue).toHaveBeenCalledTimes(1);
  });
  it('opens the full player once and stops listening when the layout is destroyed', () => {
    const requested = new Subject<void>();
    const fullscreen = new BehaviorSubject(false);
    const state: any = { showQueue$: of(false), showNowPlaying$: of(false), showFullscreen$: fullscreen,
      get showFullscreen() { return fullscreen.value; },
      toggleFullscreen: jasmine.createSpy().and.callFake(() => fullscreen.next(!fullscreen.value)) };
    const component = new ModernLayoutComponent({ playerOpenRequested$: requested } as any, state, new ModernAppearanceService(), { resume: () => {} } as any);
    component.ngOnInit();
    requested.next();
    requested.next();
    expect(component.showFullscreen).toBeTrue();
    expect(state.toggleFullscreen).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
    fullscreen.next(false);
    requested.next();
    expect(state.toggleFullscreen).toHaveBeenCalledTimes(1);
  });
});
