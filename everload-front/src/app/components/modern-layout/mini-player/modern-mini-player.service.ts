import { ApplicationRef, ComponentRef, createComponent, EnvironmentInjector, Injectable, NgZone } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';
import { ModernAppearanceService } from '../modern-appearance.service';
import { ModernMiniPlayerComponent } from './modern-mini-player.component';

const VARIABLES = ['--ml-bg', '--ml-text', '--ml-muted', '--ml-accent'];

/** Always-on-top window (Document Picture-in-Picture: desktop Chrome, Edge and Opera, only over HTTPS or localhost). */
@Injectable({ providedIn: 'root' })
export class ModernMiniPlayerService {
  private readonly openState = new BehaviorSubject(false);
  readonly open$ = this.openState.asObservable();
  private window?: Window;

  constructor(private readonly app: ApplicationRef, private readonly injector: EnvironmentInjector, private readonly zone: NgZone,
    private readonly appearance: ModernAppearanceService) {}

  get supported(): boolean { return 'documentPictureInPicture' in window; }

  async toggle(): Promise<void> {
    if (this.window) { this.window.close(); return; }
    if (!this.supported) return;
    let mini: Window;
    try {
      mini = await (window as any).documentPictureInPicture.requestWindow({ width: 340, height: 150 });
    } catch { return; } // Refused by the browser: nothing was opened.
    this.zone.run(() => this.fill(mini));
  }

  private fill(mini: Window): void {
    this.window = mini;
    const ref: ComponentRef<ModernMiniPlayerComponent> = createComponent(ModernMiniPlayerComponent, { environmentInjector: this.injector });
    this.app.attachView(ref.hostView);
    // Component styles live in the head of the main page.
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach(node => mini.document.head.appendChild(node.cloneNode(true)));
    mini.document.title = 'Everload';
    mini.document.documentElement.lang = document.documentElement.lang;
    mini.document.body.style.cssText = 'margin:0;height:100vh;overflow:hidden';
    mini.document.body.appendChild(ref.location.nativeElement);

    const paint = () => {
      const shell = document.querySelector('.ml-shell');
      if (!shell || mini.closed) return;
      const colours = getComputedStyle(shell);
      VARIABLES.forEach(name => mini.document.body.style.setProperty(name, colours.getPropertyValue(name)));
      mini.document.body.style.fontFamily = colours.fontFamily;
    };
    paint();
    // The class of the shell changes after the theme is announced.
    const theme: Subscription = this.appearance.theme$.subscribe(() => requestAnimationFrame(paint));
    this.openState.next(true);

    mini.addEventListener('pagehide', () => this.zone.run(() => {
      theme.unsubscribe();
      this.app.detachView(ref.hostView);
      ref.destroy();
      this.window = undefined;
      this.openState.next(false);
    }), { once: true });
  }
}
