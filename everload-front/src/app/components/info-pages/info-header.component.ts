import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

/** Header of the pages that tell about Everload, with its languages. */
@Component({
  selector: 'app-info-header', standalone: true, imports: [CommonModule, RouterModule, TranslateModule],
  template: `
    <a class="brand" routerLink="/">Everload<span></span></a>
    <nav [attr.aria-label]="'CHAT.NAVIGATION' | translate">
      <a routerLink="/modern">{{ 'CHAT.MUSIC' | translate }}</a><a routerLink="/chat">Chat</a><a routerLink="/youtube-downloads">{{ 'CHAT.DOWNLOADS' | translate }}</a>
    </nav>
    <div class="langs" role="group" [attr.aria-label]="'INFO.LANGUAGE' | translate">
      <button type="button" *ngFor="let one of LANGS" [class.on]="current === one.id" [attr.aria-pressed]="current === one.id"
              [attr.aria-label]="one.name" [title]="one.name" (click)="use(one.id)">{{ one.id | uppercase }}</button>
    </div>`,
  styles: [`
    :host { display: flex; align-items: center; gap: 30px; height: 64px; padding: 0 26px; border-bottom: 1px solid #ffffff12; }
    a { color: #a3a5ab; font-size: 15px; text-decoration: none; }
    a:hover { color: #fff; }
    .brand { display: flex; align-items: center; gap: 3px; color: #f5f6f7; font-size: 22px; font-weight: 750; letter-spacing: -.5px; }
    .brand span { width: 5px; height: 5px; margin-bottom: 7px; align-self: flex-end; border-radius: 50%; background: #7be0d3; }
    nav { display: flex; gap: 30px; }
    .langs { display: flex; gap: 4px; margin-left: auto; padding: 4px; border-radius: 99px; background: #17181b; }
    .langs button { min-width: 42px; min-height: 32px; margin: 0; padding: 0 10px; border: 0; border-radius: 99px; background: none; box-shadow: none; color: #a3a5ab; font: inherit; font-size: 13px; cursor: pointer; }
    .langs button:hover { color: #fff; transform: none; filter: none; }
    .langs button.on { background: #1d2a2b; color: #7be0d3; font-weight: 650; }
    :is(a, button):focus-visible { outline: 2px solid #7be0d3; outline-offset: 2px; }
    @media (max-width: 700px) { :host { height: 56px; padding: 0 16px; } nav { display: none; } }
  `]
})
export class InfoHeaderComponent {
  readonly LANGS = [{ id: 'es', name: 'Español' }, { id: 'gl', name: 'Galego' }, { id: 'en', name: 'English' }];

  constructor(private readonly translate: TranslateService) {}

  get current(): string { return this.translate.currentLang || this.translate.defaultLang; }

  use(lang: string): void {
    this.translate.use(lang);
    localStorage.setItem('lang', lang);
  }
}
