import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EverwaveRevealDirective } from './everwave-reveal.directive';

@Component({ template: '<div appEverwaveReveal><button>Album</button></div>' })
class RevealHost {}

describe('EverWave reveal', () => {
  let callback: IntersectionObserverCallback;
  let observe: jasmine.Spy;
  let disconnect: jasmine.Spy;
  let original: typeof IntersectionObserver;
  beforeEach(async () => {
    original = window.IntersectionObserver;
    observe = jasmine.createSpy('observe');
    disconnect = jasmine.createSpy('disconnect');
    window.IntersectionObserver = function (listener: IntersectionObserverCallback) {
      callback = listener;
      return { observe, disconnect };
    } as unknown as typeof IntersectionObserver;
    await TestBed.configureTestingModule({ declarations: [RevealHost], imports: [EverwaveRevealDirective] }).compileComponents();
  });
  afterEach(() => { window.IntersectionObserver = original; });

  it('reveals only when in view and releases the observer', () => {
    const fixture = TestBed.createComponent(RevealHost);
    fixture.detectChanges();
    const group: HTMLElement = fixture.nativeElement.querySelector('div');
    expect(group.classList.contains('ew-awaiting')).toBeTrue();
    callback([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(group.classList.contains('ew-in-view')).toBeFalse();
    callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(group.classList.contains('ew-awaiting')).toBeFalse();
    expect(group.classList.contains('ew-in-view')).toBeTrue();
    expect(disconnect).toHaveBeenCalled();
    fixture.destroy();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });
  it('does not hide content or observe it with reduced motion', () => {
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    const fixture = TestBed.createComponent(RevealHost);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('div').classList.contains('ew-awaiting')).toBeFalse();
    expect(observe).not.toHaveBeenCalled();
  });
  it('leaves content visible when IntersectionObserver is unavailable', () => {
    window.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;
    const fixture = TestBed.createComponent(RevealHost);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('div').classList.contains('ew-awaiting')).toBeFalse();
  });
});
