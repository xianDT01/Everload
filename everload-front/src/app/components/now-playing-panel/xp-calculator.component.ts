import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { MenuEntry, PlayerMenuComponent } from './player-menu.component';

type Operation = '+' | '-' | '*' | '/';
const SIGNS: Record<Operation, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };
const GROUPS = 'everload.windows.calcGroups';

/** The standard calculator of Windows XP, with its memory, its keys and its way of doing percentages. */
@Component({
  selector: 'app-xp-calculator', standalone: true, changeDetection: ChangeDetectionStrategy.OnPush, imports: [CommonModule, TranslateModule, PlayerMenuComponent],
  template: `
    <nav role="menubar"><button *ngFor="let name of ['EDIT', 'VIEW']" type="button" role="menuitem" aria-haspopup="menu" [class.on]="menu?.name === name" (click)="bar(name, $event)">{{ (name === 'EDIT' ? 'WINDOWS.MENU_EDIT' : 'WINDOWS.MENU_VIEW') | translate }}</button></nav>
    <output aria-live="polite">{{ failed ? ('CALC.ERROR' | translate) : shown }}</output>
    <div class="top"><span class="kept" [attr.aria-label]="'CALC.MEMORY' | translate">{{ memory ? 'M' : '' }}</span>
      <button type="button" class="red" (click)="press('Backspace')">{{ 'CALC.BACK' | translate }}</button><button type="button" class="red" (click)="press('Delete')">CE</button><button type="button" class="red" (click)="press('Escape')">C</button></div>
    <div class="keys"><button *ngFor="let key of layout" type="button" [class.red]="key.red" (click)="press(key.key)" [attr.aria-label]="key.name ? (key.name | translate) : null">{{ key.text }}</button></div>
    <app-player-menu *ngIf="menu" [items]="menu.items" [style.left.px]="menu.x" [style.top.px]="menu.y" (closed)="menu = null; focus()"></app-player-menu>`,
  host: { tabindex: '0', role: 'group', '(keydown)': 'typed($event)' },
  styles: [`
    :host{display:flex;flex:1;flex-direction:column;gap:7px;box-sizing:border-box;min-height:0;padding:0 9px 10px;outline:0;background:#ece9d8;color:#000;font:11px Tahoma,sans-serif;user-select:none}
    nav{margin:0 -7px} nav button{padding:3px 7px;border:0;background:none;color:#000;font:inherit} nav button:is(:hover,.on){background:#316ac5;color:#fff}
    output{overflow:hidden;padding:3px 5px;border:1px solid #7f9db9;background:#fff;font-size:14px;text-align:right;white-space:nowrap;user-select:text}
    .top{display:grid;grid-template-columns:1fr repeat(3,2fr);gap:5px} .kept{display:grid;place-items:center;border:1px solid;border-color:#aca899 #fff #fff #aca899;font-weight:bold}
    .keys{display:grid;flex:1;grid-template-columns:1fr repeat(5,1fr);gap:5px;min-height:0} .top button,.keys button{min-width:0;min-height:25px;padding:0;border:1px solid #003c74;border-radius:3px;background:linear-gradient(#fff,#f3f2ea 60%,#d8d0c4);color:#0000d8;font:12px Tahoma,sans-serif}
    .top button:hover,.keys button:hover{box-shadow:inset 0 0 0 2px #f8b440} .top button:active,.keys button:active{background:#e2dfd2;box-shadow:inset 1px 1px 2px #0005} .top .red,.keys .red{color:#e00000} button:focus-visible{outline:1px dotted #000;outline-offset:-4px}`]
})
export class XpCalculatorComponent implements OnInit {
  @Output() closed = new EventEmitter<void>();
  text = '0';
  memory = 0;
  failed = false;
  groups = false;
  menu: { name: string; x: number; y: number; items: MenuEntry[] } | null = null;
  readonly layout: { key: string; text: string; red?: boolean; name?: string }[] = [
    ...this.row('MC', '7', '8', '9', '/', 'sqrt'), ...this.row('MR', '4', '5', '6', '*', '%'), ...this.row('MS', '1', '2', '3', '-', '1/x'), ...this.row('M+', '0', '±', ',', '+', '=')];
  private total = 0;
  private operation: Operation | null = null;
  /** The next digit starts a new number. */
  private fresh = true;
  /** There is a second number for the pending operation, typed or worked out. */
  private second = false;
  /** What "=" repeats when it is pressed again. */
  private again: { operation: Operation; value: number } | null = null;

  constructor(private readonly host: ElementRef<HTMLElement>) {}
  ngOnInit(): void { try { this.groups = localStorage.getItem(GROUPS) === '1'; } catch { /* Without groups. */ } setTimeout(() => this.focus()); }
  focus(): void { this.host.nativeElement.focus({ preventScroll: true }); }
  private row(...keys: string[]) { return keys.map(key => ({ key, text: SIGNS[key as Operation] ?? key, red: /^(M.|[-+*/=])$/.test(key), name: key === 'sqrt' ? 'CALC.ROOT' : key === '1/x' ? 'CALC.INVERSE' : undefined })); }

  get shown(): string {
    const [, sign, whole, rest = '', power = ''] = /^(-?)(\d+)(\.\d*)?(e.*)?$/.exec(this.text) ?? ['', '', this.text];
    return sign + (this.groups ? whole.replace(/\B(?=(\d{3})+$)/g, '.') : whole) + (rest ? rest.replace('.', ',') : power ? '' : ',') + power;
  }

  press(key: string): void {
    if (this.failed && !['Escape', 'Delete'].includes(key)) return;
    const value = Number(this.text);
    if (!/^(C|M[CS+]|Backspace|Escape)$/.test(key) && !(key in SIGNS)) this.second = true;
    if (/^\d$/.test(key)) {
      if (this.fresh) this.text = key; else if (this.text.replace(/\D/g, '').length < 16) this.text = this.text === '0' ? key : this.text + key;
      this.fresh = false;
    } else if (key === ',') {
      if (this.fresh) this.text = '0.'; else if (!this.text.includes('.')) this.text += '.';
      this.fresh = false;
    }
    else if (key in SIGNS) {
      if (this.operation && this.second) this.put(this.solve(this.total, this.operation, value));
      this.total = Number(this.text); this.operation = key as Operation; this.again = null; this.fresh = true; this.second = false;
    } else if (key === '=') {
      if (this.operation) { this.again = { operation: this.operation, value }; this.put(this.solve(this.total, this.operation, value)); this.operation = null; }
      else if (this.again) this.put(this.solve(value, this.again.operation, this.again.value));
    }
    // 200 + 10 % is 10 % of the 200.
    else if (key === '%') { this.put(this.operation ? this.total * value / 100 : 0); }
    else if (key === 'sqrt') this.put(Math.sqrt(value)); else if (key === '1/x') this.put(1 / value);
    else if (key === '±') { if (value) this.text = this.text.startsWith('-') ? this.text.slice(1) : '-' + this.text; }
    else if (key === 'Backspace') { if (!this.fresh) this.text = /^-?\d$/.test(this.text) ? '0' : this.text.slice(0, -1); }
    else if (key === 'Delete') { this.text = '0'; this.fresh = true; this.failed = false; }
    else if (key === 'Escape') { this.text = '0'; this.total = 0; this.operation = this.again = null; this.fresh = true; this.failed = false; }
    else if (key === 'MC') this.memory = 0; else if (key === 'MR') this.put(this.memory);
    else if (key === 'MS') { this.memory = value; this.fresh = true; } else if (key === 'M+') { this.memory += value; this.fresh = true; }
  }
  private solve(a: number, operation: Operation, b: number): number { return operation === '+' ? a + b : operation === '-' ? a - b : operation === '*' ? a * b : a / b; }
  private put(value: number): void { this.failed = !Number.isFinite(value); this.text = this.failed ? '0' : String(Number(value.toPrecision(15))); this.fresh = true; }

  typed(event: KeyboardEvent): void {
    const { key } = event;
    if (event.ctrlKey || event.metaKey) {
      if (key.toLowerCase() === 'c') this.copy(); else if (key.toLowerCase() === 'v') void this.paste(); else return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const known: Record<string, string> = { Enter: '=', '.': ',', F9: '±', '@': 'sqrt', r: '1/x' }, wanted = known[key] ?? key;
    if (event.altKey || !/^(\d|[-+*/=,%±]|sqrt|1\/x|Backspace|Delete|Escape)$/.test(wanted)) return;
    event.preventDefault(); event.stopPropagation(); this.press(wanted);
  }
  bar(name: string, event: MouseEvent): void {
    event.stopPropagation();
    if (this.menu?.name === name) { this.menu = null; return; }
    const { left, bottom } = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu = { name, x: left, y: bottom, items: name === 'EDIT' ? [{ label: 'CALC.COPY', keys: 'Ctrl+C', run: () => this.copy() }, { label: 'CALC.PASTE', keys: 'Ctrl+V', run: () => void this.paste() }]
      : [{ label: 'CALC.GROUPS', checked: this.groups, run: () => { this.groups = !this.groups; try { localStorage.setItem(GROUPS, this.groups ? '1' : '0'); } catch { /* Not remembered. */ } } }, {}, { label: 'XPM.CLOSE', run: () => this.closed.emit() }] };
  }
  copy(): void { void navigator.clipboard?.writeText(this.text.replace('.', ',')).catch(() => {}); }
  async paste(): Promise<void> {
    try {
      const text = (await navigator.clipboard.readText()).trim(), plain = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
      if (/^-?\d+(\.\d+)?$/.test(plain)) { this.put(Number(plain)); this.second = true; }
    } catch { /* The browser may not allow reading what was copied. */ }
  }
}
