import { TestBed } from '@angular/core/testing';
import { ModernCoverComponent } from './modern-cover.component';
import { ModernAppearanceService } from './modern-appearance.service';

describe('ModernCoverComponent', () => {
  let component: ModernCoverComponent;
  let preference: { reducedMotion: boolean };
  beforeEach(() => {
    preference = { reducedMotion: false };
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    component = new ModernCoverComponent({ value: preference } as ModernAppearanceService);
  });
  function change(src: string) {
    component.src = src;
    component.ngOnChanges();
    return component.frames[0];
  }
  it('retains the decoded cover until the next cover finishes its entrance', () => {
    const first = change('first'); component.loaded(first);
    const next = change('next');
    expect(component.previous).toBe(first);
    expect(component.loadedId).toBe(0);
    component.loaded(next);
    expect(component.previous).toBe(first);
    component.finished(next);
    expect(component.previous).toBeUndefined();
  });
  it('ignores stale load, error and animation events during rapid changes', () => {
    const first = change('first'); component.loaded(first);
    const skipped = change('skipped');
    const next = change('next');
    component.loaded(skipped); component.errored(skipped); component.finished(first);
    expect(component.previous).toBe(first);
    expect(component.failed).toBeFalse();
    expect(component.loadedId).toBe(0);
    component.loaded(next); component.finished(skipped);
    expect(component.previous).toBe(first);
  });
  it('clears stale artwork on failure and recovers on the next source', () => {
    const first = change('first'); component.loaded(first);
    const failed = change('missing'); component.errored(failed);
    expect(component.failed).toBeTrue();
    expect(component.previous).toBeUndefined();
    const next = change('next'); component.loaded(next);
    expect(component.failed).toBeFalse();
    expect(component.previous).toBeUndefined();
    expect(component.loadedId).toBe(next.id);
  });
  it('clears both frames when playback has no cover', () => {
    component.loaded(change('first')); change('');
    expect(component.frames).toEqual([]);
    expect(component.previous).toBeUndefined();
    change('next'); expect(component.previous).toBeUndefined();
  });
  for (const setting of ['app', 'system']) {
    it(`skips the crossfade for the ${setting} reduced-motion preference`, () => {
      component.loaded(change('first'));
      const next = change('next');
      if (setting === 'app') preference.reducedMotion = true;
      else (window.matchMedia as jasmine.Spy).and.returnValue({ matches: true });
      component.loaded(next);
      expect(component.previous).toBeUndefined();
    });
  }
  it('renders only the pending frame and the previous decoded frame', async () => {
    await TestBed.configureTestingModule({ imports: [ModernCoverComponent], providers: [
      { provide: ModernAppearanceService, useValue: { value: preference } }
    ] }).compileComponents();
    const fixture = TestBed.createComponent(ModernCoverComponent);
    fixture.componentRef.setInput('src', 'first'); fixture.detectChanges();
    fixture.nativeElement.querySelector('.mc-current').dispatchEvent(new Event('load'));
    fixture.componentRef.setInput('src', 'next'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(2);
    fixture.nativeElement.querySelector('.mc-current').dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.mc-current').classList.contains('mc-ready')).toBeTrue();
    fixture.nativeElement.querySelector('.mc-current').dispatchEvent(new Event('animationend'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('img').length).toBe(1);
  });
});
