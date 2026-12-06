import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, Renderer2 } from '@angular/core';

@Directive({ selector: '[appEverwaveReveal]', standalone: true, host: { class: 'ew-motion-group' } })
export class EverwaveRevealDirective implements AfterViewInit, OnDestroy {
  private observer?: IntersectionObserver;

  constructor(private host: ElementRef<HTMLElement>, private renderer: Renderer2, private zone: NgZone) {}

  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.zone.runOutsideAngular(() => {
      this.observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        this.renderer.removeClass(this.host.nativeElement, 'ew-awaiting');
        this.renderer.addClass(this.host.nativeElement, 'ew-in-view');
        this.observer?.disconnect();
      }, { threshold: 0, rootMargin: '0px 0px -24px 0px' });
      this.renderer.addClass(this.host.nativeElement, 'ew-awaiting');
      this.observer.observe(this.host.nativeElement);
    });
  }

  ngOnDestroy(): void { this.observer?.disconnect(); }
}
