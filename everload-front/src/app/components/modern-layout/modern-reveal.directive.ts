import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, Renderer2 } from '@angular/core';
import { ModernAppearanceService } from './modern-appearance.service';

@Directive({ selector: '[appModernReveal]', standalone: true, host: { class: 'ml-motion-group' } })
export class ModernRevealDirective implements AfterViewInit, OnDestroy {
  private observer?: IntersectionObserver;
  constructor(private host: ElementRef<HTMLElement>, private renderer: Renderer2,
    private zone: NgZone, private appearance: ModernAppearanceService) {}

  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined' || this.appearance.value.reducedMotion
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.zone.runOutsideAngular(() => {
      this.observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        this.renderer.addClass(this.host.nativeElement, 'ml-in-view');
        this.observer?.disconnect();
      }, { threshold: 0, rootMargin: '0px 0px -24px 0px' });
      this.observer.observe(this.host.nativeElement);
    });
  }

  ngOnDestroy(): void { this.observer?.disconnect(); }
}
