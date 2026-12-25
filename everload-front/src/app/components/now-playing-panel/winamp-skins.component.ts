import { Component, EventEmitter, HostListener, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { importSkin, listSkins, removeSkin, WinampSkin } from './winamp-skin';

/** Choose, import and delete Winamp skins. */
@Component({
  selector: 'app-winamp-skins', standalone: true, imports: [CommonModule, A11yModule, MatIconModule, TranslateModule],
  template: `
    <div class="back" (click)="closed.emit()">
      <section role="dialog" aria-modal="true" aria-labelledby="wa-skins-title" cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (click)="$event.stopPropagation()">
        <header><mat-icon>palette</mat-icon><strong id="wa-skins-title">{{ 'WINAMP.SKINS' | translate }}</strong>
          <button type="button" class="x" (click)="closed.emit()" [title]="'COMMON.CLOSE' | translate" [attr.aria-label]="'COMMON.CLOSE' | translate">×</button></header>
        <p>{{ 'WINAMP.SKINS_HINT' | translate }}</p>
        <ul>
          <li><button type="button" [class.on]="!current" (click)="chosen.emit(null)">{{ 'WINAMP.SKIN_BASE' | translate }}</button></li>
          <li *ngFor="let name of names"><button type="button" [class.on]="current === name" (click)="chosen.emit(name)">{{ name }}</button>
            <button type="button" class="bin" (click)="remove(name)" [title]="'WINAMP.SKIN_DELETE' | translate" [attr.aria-label]="('WINAMP.SKIN_DELETE' | translate) + ': ' + name"><mat-icon>delete_outline</mat-icon></button></li>
        </ul>
        <p class="error" role="alert" *ngIf="error">{{ error | translate }}</p>
        <footer>
          <a href="https://skins.webamp.org/" target="_blank" rel="noopener noreferrer">{{ 'WINAMP.SKIN_FIND' | translate }}</a>
          <button type="button" (click)="file.click()" [disabled]="busy">{{ 'WINAMP.SKIN_IMPORT' | translate }}</button>
          <input #file type="file" accept=".wsz,.zip" multiple hidden (change)="add(file.files); file.value = ''" />
        </footer>
      </section>
    </div>`,
  styles: [`
    .back{position:fixed;inset:0;z-index:13000;display:grid;place-items:center;background:#0004}
    section{display:flex;flex-direction:column;width:min(380px,92vw);max-height:80vh;border:3px solid #0755df;border-top-width:1px;border-radius:7px 7px 0 0;background:#ece9d8;color:#000;font:11px/1.4 Tahoma,Verdana,sans-serif;box-shadow:2px 3px 8px #0006}
    header{display:flex;align-items:center;gap:6px;padding:4px 4px 4px 7px;background:linear-gradient(#4196ff,#0861ef 14%,#0755dc 70%,#0348bc);color:#fff;font-size:13px}
    header strong{flex:1} mat-icon{width:16px;height:16px;font-size:16px;line-height:16px}
    p{margin:9px 10px 6px} .error{color:#a40000}
    ul{flex:1;min-height:90px;margin:0 10px;padding:2px;overflow:auto;list-style:none;background:#fff;border:1px solid #7f9db9}
    li{display:flex} button{font:inherit;color:inherit;cursor:pointer}
    li button{flex:1;min-width:0;padding:5px 7px;border:0;background:none;text-align:left;overflow-wrap:anywhere}
    li button:hover{background:#e3ebf8} li button.on{background:#316ac5;color:#fff} li .bin{flex:none}
    footer{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px} a{color:#0033aa}
    footer button{padding:4px 12px;border:1px solid #003c74;border-radius:3px;background:linear-gradient(#fff,#ecebe5 85%,#d8d0c4)}
    .x{width:21px;height:21px;padding:0;border:1px solid #fff;border-radius:3px;background:linear-gradient(135deg,#ffcaab,#e96742 45%,#c33018);color:#fff;font-weight:bold}
    button:focus-visible,a:focus-visible{outline:1px dotted #000;outline-offset:-3px}`]
})
export class WinampSkinsComponent implements OnInit {
  @Input() owner = '';
  @Input() current = '';
  /** Files dropped on the desktop. */
  @Input() set files(value: FileList | null) { if (value?.length) void this.add(value); }
  @Output() chosen = new EventEmitter<string | null>();
  @Output() imported = new EventEmitter<WinampSkin>();
  @Output() closed = new EventEmitter<void>();
  names: string[] = [];
  busy = false;
  error = '';
  ngOnInit(): void { void this.refresh(); }
  @HostListener('keydown.escape', ['$event']) escape(event: Event): void { event.stopPropagation(); this.closed.emit(); }

  async add(files: FileList | null): Promise<void> {
    if (!files?.length || this.busy) return;
    this.busy = true; this.error = '';
    let last: WinampSkin | null = null;
    for (const file of Array.from(files).slice(0, 30)) {
      try { const skin = await importSkin(this.owner, file); last?.dispose(); last = skin; }
      catch (error) { this.error = 'WINAMP.' + (['SKIN_SIZE', 'SKIN_STORAGE'].includes((error as Error).message) ? (error as Error).message : 'SKIN_FORMAT'); }
    }
    this.busy = false;
    if (last) this.imported.emit(last);
    await this.refresh();
  }
  async remove(name: string): Promise<void> {
    try { await removeSkin(this.owner, name); if (this.current === name) this.chosen.emit(null); } catch { this.error = 'WINAMP.SKIN_STORAGE'; }
    await this.refresh();
  }
  private async refresh(): Promise<void> { try { this.names = await listSkins(this.owner); } catch { this.error = 'WINAMP.SKIN_STORAGE'; } }
}
