import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

export interface MenuEntry {
  /** A translation key, or a text as it is with `plain`. A line without label separates. */
  label?: string; plain?: boolean; run?: () => void; off?: boolean; checked?: boolean; keys?: string; items?: MenuEntry[]; strong?: boolean;
}

/** The menus of the players: under a menu bar or where the pointer is. */
@Component({
  selector: 'app-player-menu', standalone: true, imports: [CommonModule, TranslateModule],
  template: `<ng-container *ngFor="let entry of items">
    <hr *ngIf="!entry.label">
    <div class="line" *ngIf="entry.label" (mouseenter)="open = entry.items ? entry : null">
      <button type="button" role="menuitem" [disabled]="entry.off" [class.strong]="entry.strong" [attr.aria-haspopup]="entry.items ? 'menu' : null" [attr.aria-expanded]="entry.items ? open === entry : null" (click)="choose(entry)">
        <i aria-hidden="true">{{ entry.checked ? '✓' : '' }}</i><span>{{ entry.plain ? entry.label : (entry.label | translate) }}</span><small>{{ entry.keys }}</small><b aria-hidden="true">{{ entry.items ? '▸' : '' }}</b></button>
      <app-player-menu *ngIf="open === entry && entry.items" [items]="entry.items" [nested]="true" (closed)="closed.emit()"></app-player-menu>
    </div></ng-container>`,
  host: { role: 'menu', '[class.nested]': 'nested', '(click)': '$event.stopPropagation()', '(mousedown)': '$event.stopPropagation()', '(contextmenu)': '$event.preventDefault(); $event.stopPropagation()' },
  styles: [`
    :host{position:fixed;z-index:20;min-width:170px;max-width:300px;max-height:calc(100vh - 40px);padding:var(--menu-pad,2px);border:1px solid var(--menu-line,#aca899);border-radius:var(--menu-round,0);background:var(--menu-back,#fff);box-shadow:2px 2px 4px #0006;color:var(--menu-ink,#000);font:var(--menu-font,11px Tahoma,sans-serif)}
    :host(.nested){position:absolute;top:-3px;left:calc(100% - 3px);max-height:300px;overflow-y:auto} :host(.nested.left){left:auto;right:calc(100% - 3px)}
    .line{position:relative} hr{height:1px;margin:3px 2px;border:0;background:var(--menu-rule,#d6d3ce)}
    button{display:flex;align-items:center;width:100%;min-height:var(--menu-row,20px);padding:2px 8px 2px 2px;border:0;border-radius:var(--menu-item-round,0);background:none;color:inherit;font:inherit;text-align:left;cursor:default}
    button:hover:not(:disabled),button:focus-visible{outline:0;background:var(--menu-hot,#316ac5);color:#fff} button:disabled{opacity:.45} .strong{font-weight:bold}
    i{width:18px;font-style:normal;text-align:center} span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} small{margin-left:18px;font-size:inherit;opacity:.75} b{width:10px;font-weight:normal;text-align:right}`]
})
export class PlayerMenuComponent implements AfterViewInit, OnDestroy {
  @Input() items: MenuEntry[] = [];
  @Input() nested = false;
  @Output() closed = new EventEmitter<void>();
  open: MenuEntry | null = null;
  constructor(private readonly host: ElementRef<HTMLElement>) {}

  ngAfterViewInit(): void {
    const own = this.host.nativeElement, box = own.getBoundingClientRect();
    if (this.nested) {
      if (box.right > innerWidth) own.classList.add('left');
      if (box.bottom > innerHeight - 34) own.style.top = `${Math.min(0, innerHeight - 40 - box.bottom)}px`;
      return;
    }
    own.style.left = `${Math.max(2, Math.min(box.left, innerWidth - box.width - 4))}px`;
    own.style.top = `${Math.max(2, Math.min(box.top, innerHeight - box.height - 34))}px`;
    own.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', this.outside, true); window.addEventListener('blur', this.leave);
  }
  ngOnDestroy(): void { document.removeEventListener('pointerdown', this.outside, true); window.removeEventListener('blur', this.leave); }
  /** The windows keep their clicks to themselves, so this listens before them. The button that opened the menu closes it on its own. */
  private readonly outside = (event: Event): void => {
    const target = event.target as Element, own = this.host.nativeElement;
    if (own.contains(target) || target.closest?.('[aria-haspopup]') && own.parentElement?.contains(target)) return;
    this.closed.emit();
  };
  private readonly leave = (): void => this.closed.emit();
  choose(entry: MenuEntry): void {
    if (entry.items) { this.open = entry; return; }
    this.closed.emit(); entry.run?.();
  }

  @HostListener('keydown', ['$event']) key(event: KeyboardEvent): void {
    const menu = this.host.nativeElement, all = Array.from(menu.querySelectorAll<HTMLButtonElement>(':scope > .line > button:not(:disabled)'));
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const go = (index: number) => all[(index + all.length) % all.length]?.focus();
    if (event.key === 'ArrowDown') go(at + 1); else if (event.key === 'ArrowUp') go(at < 0 ? -1 : at - 1); else if (event.key === 'Home') go(0); else if (event.key === 'End') go(-1);
    else if (event.key === 'ArrowRight' && at >= 0 && all[at].getAttribute('aria-haspopup')) { all[at].click(); setTimeout(() => all[at].parentElement?.querySelector<HTMLButtonElement>('app-player-menu button:not(:disabled)')?.focus()); }
    else if (event.key === 'ArrowLeft' && this.nested) menu.parentElement?.querySelector('button')?.focus();
    else if (event.key === 'Escape' || event.key === 'Tab') this.closed.emit();
    else if (event.key !== 'Enter' && event.key !== ' ') return;
    else { event.stopPropagation(); return; }
    event.preventDefault(); event.stopPropagation();
  }
}
