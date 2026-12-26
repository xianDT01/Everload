import { Directive, ElementRef, HostListener, Input, OnChanges, OnDestroy } from '@angular/core';

/** Google refuses covers for a moment when many are asked at once: try again before leaving the gap. */
@Directive({ selector: 'img[ytSrc]', standalone: true })
export class YtImageDirective implements OnChanges, OnDestroy {
  @Input() ytSrc = '';
  private tries = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly image: ElementRef<HTMLImageElement>) {}

  ngOnChanges(): void { clearTimeout(this.timer); this.tries = 0; this.image.nativeElement.src = this.ytSrc; }
  ngOnDestroy(): void { clearTimeout(this.timer); }

  @HostListener('load') loaded(): void { this.image.nativeElement.hidden = false; }

  @HostListener('error') failed(): void {
    const image = this.image.nativeElement;
    image.hidden = true;
    if (this.tries >= 3) return;
    this.timer = setTimeout(() => {
      image.loading = 'eager'; // A hidden lazy image would never be asked for.
      image.src = '';
      image.src = this.ytSrc;
    }, 1500 * 2 ** this.tries++);
  }
}
