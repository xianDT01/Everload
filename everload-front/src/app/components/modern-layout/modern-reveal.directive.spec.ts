import { ElementRef, NgZone } from '@angular/core';
import { fakeAsync, tick } from '@angular/core/testing';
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
      { addClass: (el: HTMLElement, name: string) => el.classList.add(name),
        removeClass: (el: HTMLElement, name: string) => el.classList.remove(name),
        setStyle: (el: HTMLElement, name: string, value: string) => el.style.setProperty(name, value),
        removeStyle: (el: HTMLElement, name: string) => el.style.removeProperty(name),
        listen: (el: HTMLElement, name: string, listener: EventListener) => {
          el.addEventListener(name, listener); return () => el.removeEventListener(name, listener);
        } } as any,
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
  it('animates only the first snapshot, even if data or observer events arrive again', fakeAsync(() => {
    element.innerHTML = '<button>First</button>';
    directive.ngAfterViewInit();
    callback([{ isIntersecting: true }] as any, observer as any);
    const first = element.firstElementChild!;
    expect(first.classList.contains('ml-reveal-item')).toBeTrue();
    const replacement = document.createElement('button');
    element.replaceChildren(replacement);
    callback([{ isIntersecting: true }] as any, observer as any);
    expect(replacement.classList.contains('ml-reveal-item')).toBeFalse();
    tick(800);
    expect(first.classList.contains('ml-reveal-item')).toBeFalse();
    expect((first as HTMLElement).style.getPropertyValue('--ml-reveal-delay')).toBe('');
  }));
  it('clears finished animations so reattaching a cached page cannot replay them', () => {
    element.innerHTML = '<button>First</button>';
    directive.ngAfterViewInit();
    callback([{ isIntersecting: true }] as any, observer as any);
    const item = element.firstElementChild!;
    item.dispatchEvent(new AnimationEvent('animationend', {bubbles:true, animationName:'scoped_modern-card-in'}));
    expect(item.classList.contains('ml-reveal-item')).toBeFalse();
  });
  it('limits the animation to 24 children and ignores late events after destruction', () => {
    for (let i=0; i<30; i++) element.appendChild(document.createElement('button'));
    directive.ngAfterViewInit();
    callback([{ isIntersecting: true }] as any, observer as any);
    expect(element.querySelectorAll('.ml-reveal-item').length).toBe(24);
    directive.ngOnDestroy();
    callback([{ isIntersecting: true }] as any, observer as any);
    expect(element.querySelectorAll('.ml-reveal-item').length).toBe(0);
  });
});
