import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, Renderer2 } from '@angular/core';
import { ModernAppearanceService } from './modern-appearance.service';

@Directive({ selector: '[appModernReveal]', standalone: true, host: { class: 'ml-motion-group' } })
export class ModernRevealDirective implements AfterViewInit, OnDestroy {
  private observer?: IntersectionObserver;
  private revealed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private listeners: (() => void)[] = [];
  private items: HTMLElement[] = [];
  constructor(private readonly host: ElementRef<HTMLElement>, private readonly renderer: Renderer2,
    private readonly zone: NgZone, private readonly appearance: ModernAppearanceService) {}

  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined' || this.appearance.value.reducedMotion
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.zone.runOutsideAngular(() => {
      this.observer = new IntersectionObserver(entries => {
        if (this.revealed || !entries.some(entry => entry.isIntersecting)) return;
        this.revealed = true;
        this.renderer.addClass(this.host.nativeElement, 'ml-in-view');
        this.observer?.disconnect();
        // Animate a snapshot, not every child added by later data refreshes.
        this.items = Array.from(this.host.nativeElement.children).slice(0, 24) as HTMLElement[];
        this.items.forEach((item, index) => {
          this.renderer.setStyle(item, '--ml-reveal-delay', `${(index % 8) * 30}ms`);
          this.renderer.addClass(item, 'ml-reveal-item');
        });
        const finished = (event: AnimationEvent) => {
          const item = event.target as HTMLElement;
          if (event.animationName.endsWith('modern-card-in') && this.items.includes(item)) this.clearItem(item);
        };
        this.listeners = ['animationend', 'animationcancel'].map(name =>
          this.renderer.listen(this.host.nativeElement, name, finished));
        this.timer = setTimeout(() => this.clearAnimation(), 800);
      }, { threshold: 0, rootMargin: '0px 0px -24px 0px' });
      this.observer.observe(this.host.nativeElement);
    });
  }

  private clearItem(item: HTMLElement): void {
    this.renderer.removeClass(item, 'ml-reveal-item');
    this.renderer.removeStyle(item, '--ml-reveal-delay');
  }

  private clearAnimation(): void {
    this.items.forEach(item => this.clearItem(item));
    this.items = [];
    this.listeners.forEach(unlisten => unlisten());
    this.listeners = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  ngOnDestroy(): void {
    this.revealed = true;
    this.observer?.disconnect();
    this.clearAnimation();
  }
}
