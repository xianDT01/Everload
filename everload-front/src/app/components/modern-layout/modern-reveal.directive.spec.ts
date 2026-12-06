import { ElementRef, NgZone } from '@angular/core';
import { ModernRevealDirective } from './modern-reveal.directive';

describe('ModernRevealDirective', () => {
  let callback: IntersectionObserverCallback;
  let observer: { observe: jasmine.Spy; disconnect: jasmine.Spy };
  let element: HTMLElement;
  let reduced: boolean;
  let directive: ModernRevealDirective;
  const original = window.IntersectionObserver;
  beforeEach(() => {
    reduced = false;
    element = document.createElement('div');
    observer = { observe: jasmine.createSpy(), disconnect: jasmine.createSpy() };
    window.IntersectionObserver = function(cb: IntersectionObserverCallback) {
      callback = cb; return observer;
    } as any;
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    directive = new ModernRevealDirective(new ElementRef(element),
      { addClass: (el: HTMLElement, name: string) => el.classList.add(name) } as any,
      new NgZone({}), { get value() { return { reducedMotion: reduced }; } } as any);
  });
  afterEach(() => { directive.ngOnDestroy(); window.IntersectionObserver = original; });
  it('reveals each group once, outside the Angular zone, without hiding content', () => {
    directive.ngAfterViewInit();
    expect(observer.observe).toHaveBeenCalledWith(element);
    expect(element.className).toBe('');
    callback([{ isIntersecting: false }] as any, observer as any);
    expect(element.className).toBe('');
    callback([{ isIntersecting: true }] as any, observer as any);
    expect(element.classList.contains('ml-in-view')).toBeTrue();
    expect(observer.disconnect).toHaveBeenCalled();
  });
  it('does not observe when motion is reduced', () => {
    reduced = true; directive.ngAfterViewInit();
    expect(observer.observe).not.toHaveBeenCalled();
  });
  it('leaves content available without IntersectionObserver', () => {
    window.IntersectionObserver = undefined as any;
    directive.ngAfterViewInit();
    expect(element.className).toBe('');
  });
  it('disconnects on destruction', () => {
    directive.ngAfterViewInit(); directive.ngOnDestroy();
    expect(observer.disconnect).toHaveBeenCalled();
  });
});
